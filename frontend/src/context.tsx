import { createContext, useContext } from "react";
import type { Dict, Lang } from "./i18n";
import type { Cabinet, Catalog, Located, Methods, Receipt } from "./types";

export type Modal = { kind: "document"; id: string } | { kind: "response"; id: string } | null;

export interface Filters {
  q: string;
  source: string;
  year: string;
  status: string;
}

export const baseFilters = (): Filters => ({ q: "", source: "all", year: "all", status: "all" });

export interface CabinetContextValue {
  data: Cabinet;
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
    const d = c.documents.find((doc) => doc.id === id);
    if (d) return { c, d };
  }
}

/** Направления объекта и направления уже поступивших дел (историческое дело после смены категории). */
export function allDirections(data: Cabinet): string[] {
  return [...new Set([...data.profile.directions, ...data.cases.map((c) => c.source)])];
}

/** Ждёт ли источник ответа объекта по документу (пункты, запрос или решение). */
export const canRespond = ({ d }: Located) => d.action !== null;
export const isPending = ({ d }: Located) => !!d.action?.pending;
const active = (status: string) => status === "submitted" || status === "accepted";
/** Первый пункт без направленного или принятого ответа (возвращённый ответ снова открывает пункт). */
export const nextUnansweredPoint = ({ d }: Located) =>
  d.points.find((point) => !d.replies.some((reply) => reply.pointId === point.id && active(reply.status)));
