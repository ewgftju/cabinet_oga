import { dictionaries, requestLang } from "./i18n";
import type { Cabinet, Catalog, FeedPage, Methods, Receipt } from "./types";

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
export const cabinet = () => json<Cabinet>("/api/cabinet");
export const acknowledge = (id: string) => send<Receipt>(`/api/documents/${encodeURIComponent(id)}/acknowledge`, "POST");
export const logout = () => send<{ redirectTo: string }>("/api/auth/logout", "POST");
export const loginUrl = (target: string) => "/api/auth/keycloak/login?redirect_to=" + encodeURIComponent(target);
export const attachmentUrl = (id: string) => `/api/attachments/${encodeURIComponent(id)}`;

export const sendReply = (id: string, form: FormData) =>
  json<{ id: string }>(`/api/documents/${encodeURIComponent(id)}/replies`, { method: "POST", body: form });

/** Лента уведомлений SAQ объекта (все системы). 503 — сервис уведомлений выключен или недоступен. */
export const notificationCount = () => json<{ unread: number }>("/api/notifications/count/");
export const notificationFeed = (pageSize: number, bell: boolean) =>
  json<FeedPage>(`/api/notifications/?tab=all&page_size=${pageSize}${bell ? "&bell=1" : ""}`);
export const markNotification = (id: string) => send(`/api/notifications/${encodeURIComponent(id)}/`, "PATCH", { is_read: true });
export const markAllNotifications = () => send("/api/notifications/read-all/", "POST");

/** Печатная форма как blob: URL. Просмотр и скачивание не создают отметку об ознакомлении. */
export async function pdf(id: string): Promise<string> {
  const response = await request(`/api/documents/${encodeURIComponent(id)}/pdf`).catch((error) => {
    throw error instanceof ApiError && error.status === 404 ? error : new ApiError(0, text().printUnavailable);
  });
  if (!response.headers.get("content-type")?.includes("application/pdf")) throw new ApiError(0, text().printUnavailable);
  const blob = await response.blob();
  if ((await blob.slice(0, 5).text()) !== "%PDF-") throw new ApiError(0, text().printBroken);
  return URL.createObjectURL(blob);
}
