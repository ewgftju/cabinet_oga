export type Direction = "vga" | "sva" | "prof" | "objections";
export type ActionType = "points" | "reply" | "decision";
export type ReplyStatus = "submitted" | "accepted" | "returned";
export type CaseStatus = "active" | "execution" | "closed";
export type PointAction = "remove_point" | "extend_deadline";

export interface Profile {
  id: string;
  idType: "bin" | "iin";
  sector: "state" | "quasi" | "private";
  category: string | null;
  name: string;
  region: string | null;
  directions: Direction[];
  actor: string;
}

export interface Receipt {
  actor: string;
  at: string;
}

export interface Point {
  id: string;
  text: string;
  deadline: string;
}

export interface Attachment {
  id: string;
  filename: string;
  size: number;
}

export interface Reply {
  id: string;
  type: ActionType;
  pointId: string | null;
  decision: string | null;
  text: string;
  completed: string | null;
  actor: string;
  at: string;
  status: ReplyStatus;
  reviewReason: string | null;
  reviewedAt: string | null;
  attachments: Attachment[];
  /** Запрос по пункту предписания профконтроля: снятие с контроля или продление срока. */
  pointAction?: PointAction | null;
  requestedDeadline?: string | null;
  /** Ответ подписан ЭЦП представителя (ответ на запрос комиссии, замечания к проекту решения). */
  signed?: boolean;
  registrationNumber?: string | null;
  /** Руководитель объекта - подпись письма комиссии. */
  leader?: string;
  leaderPosition?: string;
  registeredOn?: string | null;
  /** Результат исполнения рекомендации: код из справочника executionResults. */
  executionResult?: string | null;
}

export interface DocumentAction {
  type: ActionType;
  deadline: string | null;
  options: string[];
  allowRefusal: boolean;
  pending: boolean;
  /** Ответ больше не принимается: истёк срок замечаний или получен окончательный ответ. */
  closed?: boolean;
}

export type ComplaintPointKind = "act-point" | "violation" | "prescription-point";

export interface ComplaintPoint {
  id: string;
  kind: ComplaintPointKind;
  number: string;
  title: string;
  detail: string;
  code: string;
}

export interface RelatedAct {
  number: string;
  issuedOn: string | null;
}

/** Сведения для подачи жалобы по акту или предписанию профконтроля. */
export interface DocumentComplaint {
  knownOn: string | null;
  /** Срок подачи (ознакомление + 6 месяцев); null — подача недоступна. */
  deadline: string | null;
  /** Можно начать новую жалобу: срок есть и не истёк, версия актуальна. */
  available: boolean;
  relatedAct: RelatedAct | null;
  points: ComplaintPoint[];
}

export interface CabinetDocument {
  id: string;
  sourceId: string;
  version: number;
  kind: string;
  title: string;
  number: string;
  sentAt: string;
  /** Дата документа; в строке документа показывается она, иначе дата направления. */
  issuedOn?: string | null;
  /** Текст запроса комиссии или проекта решения. */
  body?: string;
  /** Когда документ поступил в кабинет. */
  receivedAt?: string;
  /** Приложения к документу (файлы к запросу Апелляционной комиссии). */
  attachments?: Attachment[];
  complaint?: DocumentComplaint | null;
  points: Point[];
  action: DocumentAction | null;
  /** Рекомендация ДАВГА: версия — письмо о возврате исполнения; дата принятия исполнения. */
  rework?: boolean;
  executedOn?: string | null;
  receipt: Receipt | null;
  replies: Reply[];
  /** Прежние версии того же документа, новые сверху. В списках виден только последний вариант документа. */
  previous?: CabinetDocument[];
}

export interface Inspection {
  id: string;
  source: Direction;
  category: string | null;
  number: string;
  title: string;
  issuer: string;
  start: string;
  end: string | null;
  status: CaseStatus;
  /** Дело направления objections — рассмотрение жалобы, поданной из кабинета. */
  complaintId?: string | null;
  /** false — обращение подал не этот объект: ему направлен только запрос. */
  applicant: boolean;
  documents: CabinetDocument[];
}

export interface Cabinet {
  profile: Profile;
  cases: Inspection[];
}

export type ComplaintKind = "result-act" | "prescription";
export type ComplaintStatus = "filed" | "reviewing" | "finalReceived";
/** Обращение в «Моих жалобах»; последние три — объект не заявитель и видит только ход своего ответа на запрос. */
export type AppealStatus = ComplaintStatus | "awaitingReply" | "replySent" | "received";
export type ComplaintLang = "ru" | "kk";

export interface ComplaintTarget {
  kind: ComplaintKind;
  title: string;
  number: string;
  issuedOn: string;
  deadline: string;
  /** Версия документа в кабинете, по которой оформлена жалоба. */
  documentId: string;
  version: number;
  caseId: string;
  caseNumber: string;
  issuer: string;
  relatedAct: RelatedAct | null;
}

export type FileRef = Attachment;

export interface ComplaintDraft {
  id: string;
  revision: number;
  documentId: string;
  lang: ComplaintLang;
  postalAddress: string;
  leader: string;
  leaderPosition: string;
  other: string;
  updatedAt: string;
  target: ComplaintTarget;
  grounds: { id: string; pointId: string; circumstances: string; files: FileRef[] }[];
}

export interface ComplaintApplicant {
  id: string;
  idType: "bin" | "iin";
  name: string;
}

export interface ComplaintGround {
  point: ComplaintPoint | null;
  circumstances: string;
  attachments: FileRef[];
}

/** Содержание жалобы для печатной формы: из электронной формы или из подписанной жалобы. */
export interface ComplaintContent {
  lang: ComplaintLang;
  target: ComplaintTarget;
  applicant: ComplaintApplicant;
  postalAddress: string;
  leader: string;
  leaderPosition: string;
  other: string;
  grounds: ComplaintGround[];
}

export interface SubmittedComplaint extends ComplaintContent {
  id: string;
  number: string;
  submittedAt: string;
  registeredOn: string | null;
  dueOn: string | null;
  status: ComplaintStatus;
  /** Дело в cases[] с документами по рассмотрению; null — документов ещё нет. */
  reviewCaseId: string | null;
  signature: { actor: string; at: string };
}

export interface Complaints {
  drafts: ComplaintDraft[];
  submitted: SubmittedComplaint[];
}

/** Поле payload при сохранении черновика и подаче жалобы. */
export interface ComplaintPayload {
  id: string;
  revision: number;
  lang: ComplaintLang;
  postalAddress: string;
  leader: string;
  leaderPosition: string;
  other: string;
  grounds: { id: string; pointId: string; circumstances: string; keep: string[] }[];
}

export interface Catalog {
  directions: Record<Direction, { short: string; name: string }>;
  sectors: Record<string, string>;
  professions: Record<string, string>;
  caseStatuses: Record<CaseStatus, string>;
  kinds: Record<Direction, Record<string, string>>;
  actions: Record<ActionType, string>;
  replyDecisions: Record<string, string>;
  decisions: Record<string, string>;
  replyStatuses: Record<ReplyStatus, string>;
  executionResults: Record<string, string>;
}

export interface Methods {
  keycloak: boolean;
}

export interface FeedItem {
  id: string;
  event_type: string;
  sender: string;
  title: string;
  message: string;
  target_url: string;
  created_at: string;
  is_read: boolean;
}

export interface FeedPage {
  count: number;
  results: FeedItem[];
}

export interface Located {
  c: Inspection;
  d: CabinetDocument;
  /** Актуальная версия документа, если `d` — одна из прежних. */
  latest?: CabinetDocument;
}
