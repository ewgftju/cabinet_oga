import { dictionaries, requestLang, type Lang } from "./i18n";
import type {
  Cabinet, Catalog, ComplaintDraft, ComplaintPayload, Complaints, FeedPage, Methods, Receipt, SubmittedComplaint,
} from "./types";

export class ApiError extends Error {
  constructor(public status: number, message: string, public code = "") {
    super(message);
  }
}

const text = () => dictionaries[requestLang()];

async function request(path: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, {
      credentials: "same-origin",
      ...init,
      headers: { "X-Language": requestLang(), ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError(0, text().offline);
  }
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}));
    throw new ApiError(response.status, problem.error || text().loadFailed, problem.code || "");
  }
  return response;
}

const json = async <T>(path: string, init?: RequestInit) => (await request(path, init)).json() as Promise<T>;
const send = <T>(path: string, method: string, body?: unknown) =>
  json<T>(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });

export const methods = () => json<Methods>("/api/auth/methods");
export const catalog = () => json<Catalog>("/api/catalog");
/** Без аргумента — на языке интерфейса; с языком — названия для печатной формы жалобы на другом языке. */
export const cabinet = (lang?: Lang) =>
  json<Cabinet>("/api/cabinet", lang ? { headers: { "X-Language": lang } } : undefined);
export const acknowledge = (id: string) => send<Receipt>(`/api/documents/${encodeURIComponent(id)}/acknowledge`, "POST");
export const logout = () => send<{ redirectTo: string }>("/api/auth/logout", "POST");
export const loginUrl = (target: string) => "/api/auth/keycloak/login?redirect_to=" + encodeURIComponent(target);
export const attachmentUrl = (id: string) => `/api/attachments/${encodeURIComponent(id)}`;
export const documentAttachmentUrl = (id: string) => `/api/documents/attachments/${encodeURIComponent(id)}`;

export const sendReply = (id: string, form: FormData) =>
  json<{ id: string }>(`/api/documents/${encodeURIComponent(id)}/replies`, { method: "POST", body: form });

/** Вложение своего ответа — для просмотра в форме. */
export const attachmentBlob = async (id: string) => (await request(attachmentUrl(id))).blob();
/** Печатная форма исполнения рекомендации в Word по значениям формы. */
export const executionWord = async (id: string, body: unknown) =>
  (await request(`/api/documents/${encodeURIComponent(id)}/execution-word`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  })).blob();

/** Жалобы объекта: черновики и поданные. */
export const complaints = () => json<Complaints>("/api/complaints");
export const complaintFileUrl = (id: string) => `/api/complaints/files/${encodeURIComponent(id)}`;
export const complaintOriginalUrl = (id: string, download = false) =>
  `/api/complaints/${encodeURIComponent(id)}/original${download ? "?download" : ""}`;

function complaintBody(action: "draft" | "submit", payload: ComplaintPayload, files: Map<string, File[]>): FormData {
  const body = new FormData();
  body.set("action", action);
  body.set("payload", JSON.stringify(payload));
  // Новые файлы пункта — части с именем files:<id пункта формы>; сохранённые перечислены в keep
  for (const [groundId, list] of files) for (const file of list) body.append("files:" + groundId, file, file.name);
  return body;
}

const complaintPath = (documentId: string) => `/api/documents/${encodeURIComponent(documentId)}/complaint`;

/** Черновик жалобы по версии документа: допускается неполное заполнение. */
export const saveComplaintDraft = (documentId: string, payload: ComplaintPayload, files: Map<string, File[]>) =>
  json<{ draft: ComplaintDraft }>(complaintPath(documentId), { method: "POST", body: complaintBody("draft", payload, files) });

/** Подписание ЭЦП и подача жалобы в Апелляционную комиссию. */
export const submitComplaint = (documentId: string, payload: ComplaintPayload, files: Map<string, File[]>) =>
  json<{ complaint: SubmittedComplaint }>(complaintPath(documentId), { method: "POST", body: complaintBody("submit", payload, files) });

/** Лента уведомлений SAQ объекта (все системы). 503 — сервис уведомлений выключен или недоступен. */
export const notificationCount = () => json<{ unread: number }>("/api/notifications/count/");
export const notificationFeed = (pageSize: number, bell: boolean) =>
  json<FeedPage>(`/api/notifications/?tab=all&page_size=${pageSize}${bell ? "&bell=1" : ""}`);
export const markNotification = (id: string) => send(`/api/notifications/${encodeURIComponent(id)}/`, "PATCH", { is_read: true });
export const markAllNotifications = () => send("/api/notifications/read-all/", "POST");

/** Печатная форма как blob: URL. Отметку об ознакомлении не создаёт; каждый запрос сервер пишет в журнал открытий. */
export async function pdf(id: string): Promise<string> {
  const response = await request(`/api/documents/${encodeURIComponent(id)}/pdf`).catch((error) => {
    throw error instanceof ApiError && error.status === 404 ? error : new ApiError(0, text().printUnavailable);
  });
  if (!response.headers.get("content-type")?.includes("application/pdf")) throw new ApiError(0, text().printUnavailable);
  const blob = await response.blob();
  if ((await blob.slice(0, 5).text()) !== "%PDF-") throw new ApiError(0, text().printBroken);
  return URL.createObjectURL(blob);
}
