import {allReplies,pointProgress} from "./audit/domain";
export {allReplies,pointProgress,type PointProgress,type PointState} from "./audit/domain";
import {directRequest,nextTask} from "./audit/domain";
import { createContext, useContext } from "react";
import type { Dict, Lang } from "./i18n";
import type {
  AppealStatus, Cabinet, CabinetDocument, Catalog, Complaints, Inspection, Located, Methods, Receipt, Reply,
  SubmittedComplaint,
} from "./types";
import { localDay } from "./format";

export type Modal =
  | { kind: "document"; id: string }
  | { kind: "response"; id: string; taskKey?:string }
  /** Ответ на запрос комиссии или замечания к проекту решения по жалобе. */
  | { kind: "reviewRespond"; id: string }
  /** Просмотр направленного ответа или замечаний. */
  | { kind: "reviewReply"; id: string }
  | { kind: "execution"; id: string }
  | { kind: "executionReply"; id: string; replyId: string }
  | null;

export interface Filters {
  q: string;
  source: string;
  year: string;
  status: string;
}

export const baseFilters = (): Filters => ({ q: "", source: "all", year: "all", status: "all" });

export interface CabinetContextValue {
  data: Cabinet;
  /** Жалобы объекта; null — список не удалось загрузить. */
  complaints: Complaints | null;
  catalog: Catalog;
  methods: Methods;
  refresh: () => Promise<void>;
  setReceipt: (documentId: string, receipt: Receipt) => void;
  open: (modal: Modal) => void;
  notify: (message: string) => void;
  filters: Filters;
  setFilters: (filters: Filters) => void;
  lang: Lang;
  t: Dict;
  setLang: (lang: Lang) => void;
}

export const CabinetContext = createContext<CabinetContextValue | null>(null);

export function useCabinet(): CabinetContextValue {
  const value = useContext(CabinetContext);
  if (!value) throw new Error("CabinetContext is missing");
  return value;
}

export function findDocument(data: Cabinet, id: string): Located | undefined {
  for (const c of data.cases) {
    for (const d of c.documents) {
      if (d.id === id) return { c, d };
      const older = d.previous?.find((doc) => doc.id === id);
      if (older) return { c, d: older, latest: d };
    }
  }
}

/** Модуль направляет каждую правку документа новой версией. Объект видит один документ — последнюю версию,
 *  прежние доступны из её окна. Счётчики «на ознакомление» и «для ответа» считаются только по актуальным версиям. */
export function latestVersions(data: Cabinet): Cabinet {
  return {
    ...data,
    cases: data.cases.map((c) => {
      const bySource = new Map<string, CabinetDocument[]>();
      for (const d of c.documents) bySource.set(d.sourceId, [...(bySource.get(d.sourceId) ?? []), d]);
      const documents = [...bySource.values()].map((versions) => {
        const [latest, ...previous] = [...versions].sort((a, b) => b.version - a.version || b.sentAt.localeCompare(a.sentAt));
        return { ...latest, previous };
      });
      return { ...c, documents };
    }),
  };
}

/** Вкладка «Исполнение» нужна делу, в котором есть предписание с ответом по пунктам. */
export const executionDocuments = (c: Inspection) => c.documents.filter((d) => d.action?.type === "points");

/** Число пунктов дела, по которым от объекта ждут запроса или дополнения. */
export const awaitingPoints = (c: Inspection) =>
  executionDocuments(c).reduce((n, d) => {
    const replies = allReplies(d);
    return n + d.points.filter((p) => ["awaiting", "returned"].includes(pointProgress(replies, p.id).state)).length;
  }, 0);

/** Ждёт ли источник ответа объекта по документу (пункты, запрос или решение). */
export const canRespond = ({ d }: Located) => d.action !== null;
export const isPending = ({c,d}:Located) => !!nextTask(c,d);
const active = (status: string) => status === "submitted" || status === "accepted";
/** Первый пункт без направленного или принятого ответа (возвращённый ответ снова открывает пункт). */
export const nextUnansweredPoint = ({ d }: Located) =>
  d.points.find((point) => !d.replies.some((reply) => reply.pointId === point.id && active(reply.status)));

/** Дело «Возражений» — обращение в Апелляционную комиссию. В реестре оно стоит в «Моих жалобах»: жалобой, поданной из
 * кабинета, или обращением, которое зарегистрировал рабочий орган (complaintId нет). Документы и действия те же. */
export const isComplaintCase = (c: Inspection) => c.source === "objections";

/** Рекомендация ДАВГА; вид есть только у «Возражений». */
export const isRecommendation = (d: CabinetDocument) => d.kind === "recommendation";

/** Статус обращения, зарегистрированного рабочим органом: рассмотрение завершено или получен окончательный ответ.
 *  Объекту, который не заявитель, — только ход его ответа на запрос, без статусов рассмотрения (замечание 21.12.2026). */
export const appealStage = (c: Inspection): AppealStatus =>
  !c.applicant ? requestStage(c) : c.status === "closed" || c.documents.some((d) => d.kind === "final-answer") ? "finalReceived" : "reviewing";
function requestStage(c: Inspection): AppealStatus {
  const asked = c.documents.filter((d) => d.kind === "commission-request" || isRecommendation(d));
  if (!asked.length) return "received";
  return asked.every((d) => (isRecommendation(d) ? !d.action?.pending : reviewState(d, false, localDay()).reply)) ? "replySent" : "awaitingReply";
}
/** Срок рассмотрения такого обращения: у завершённого дела `end` — уже дата завершения. */
export const appealDue = (c: Inspection) => (c.status === "closed" || !c.applicant ? null : c.end);

/** Запрос Апелляционной комиссии (на него отвечают) и окончательный ответ по жалобе не требуют подтверждения
 * ознакомления. */
export const needsReceipt = ({ c, d }: Located) =>
  // На запрос объект отвечает, к проекту решения направляет замечания — подтверждать их не нужно (замечание 17.12.2026)
  !d.receipt && !directRequest(c,d) && d.kind !== "commission-request" && !(isComplaintCase(c) && ["draft-decision", "final-answer", "recommendation"].includes(d.kind));

export const findComplaint = (complaints: Complaints | null, id: string | null | undefined): SubmittedComplaint | undefined =>
  id ? complaints?.submitted.find((item) => item.id === id) : undefined;

/** Дело с документами по рассмотрению жалобы, поданной из кабинета. */
export const reviewCaseOf = (data: Cabinet, complaint: SubmittedComplaint) =>
  data.cases.find((c) => c.id === complaint.reviewCaseId) ?? data.cases.find((c) => c.complaintId === complaint.id);

/** Документы по рассмотрению обращения (последние версии), в порядке поступления. */
export function caseDocuments(c: Inspection | undefined): CabinetDocument[] {
  const received = (d: CabinetDocument) => d.receivedAt ?? d.sentAt;
  return [...(c?.documents ?? [])].sort((a, b) => received(a).localeCompare(received(b)));
}

export const reviewDocuments = (data: Cabinet, complaint: SubmittedComplaint) => caseDocuments(reviewCaseOf(data, complaint));

export interface ReviewState {
  isRequest: boolean;
  /** Подписанный ответ объекта или замечания (направлен или принят). */
  reply?: Reply;
  /** Последний ответ возвращён на доработку: объект отвечает повторно. */
  returned?: Reply;
  /** Срок замечаний к проекту решения истёк. */
  expired: boolean;
  /** Получен окончательный ответ: ответы и замечания больше не принимаются. */
  finalReceived: boolean;
  canAct: boolean;
}

/** Состояние входящего документа по рассмотрению жалобы (таблицы 13 и 14 постановки). */
export function reviewState(d: CabinetDocument, finalReceived: boolean, today: string): ReviewState {
  const isRequest = d.kind === "commission-request";
  const actionable = isRequest || d.kind === "draft-decision";
  const last = allReplies(d).at(-1);
  const returned = last?.status === "returned" ? last : undefined;
  const reply = returned ? undefined : last;
  const deadline = d.action?.deadline ?? null;
  const expired = d.kind === "draft-decision" && !reply
    && ((!!deadline && deadline < today) || (!!d.action?.closed && !finalReceived));
  const canAct = actionable && !!d.action && !d.action.closed && !reply && !expired && !finalReceived;
  return { isRequest, reply, returned, expired, finalReceived, canAct };
}
