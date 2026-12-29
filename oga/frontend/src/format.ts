import { needsReceipt } from "./context";
import { dictionaries, type Lang } from "./i18n";
import type { Inspection, Profile } from "./types";

const zone = "Asia/Almaty";
// Числовые даты в Казахстане — ДД.ММ.ГГГГ на обоих языках; kk-KZ в части браузеров даёт ГГГГ-ММ-ДД
const locales: Record<Lang, string> = { ru: "ru-RU", kk: "ru-RU" };
const cache = new Map<string, Intl.DateTimeFormat>();

function formatter(lang: Lang, withTime: boolean): Intl.DateTimeFormat {
  const key = lang + withTime;
  let value = cache.get(key);
  if (!value) {
    value = new Intl.DateTimeFormat(locales[lang], {
      day: "2-digit", month: "2-digit", year: "numeric", timeZone: zone,
      ...(withTime ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } : {}),
    });
    cache.set(key, value);
  }
  return value;
}

const day = new Intl.DateTimeFormat("sv-SE", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });

/** Календарная дата (ДД.ММ.ГГГГ). Значение без времени — это уже дата, её не сдвигает часовой пояс. */
export const dateText = (value: string, lang: Lang) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split("-").reverse().join(".") : formatter(lang, false).format(new Date(value));
export const stampText = (value: string, lang: Lang) => formatter(lang, true).format(new Date(value));
/** Календарная дата по времени Казахстана: сегодня или день указанного момента. */
export const localDay = (at: Date = new Date()) => day.format(at);
export const periodText = (c: Inspection, lang: Lang) =>
  c.end ? dateText(c.start, lang) + " – " + dateText(c.end, lang) : dictionaries[lang].sinceDate(dateText(c.start, lang));
export const idLabel = (p: Pick<Profile, "idType">, lang: Lang) =>
  p.idType === "iin" ? (lang === "kk" ? "ЖСН" : "ИИН") : lang === "kk" ? "БСН" : "БИН";
export const pendingCount = (c: Inspection) => c.documents.filter((d) => needsReceipt({ c, d })).length;
export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("");
export const byStart = (a: Inspection, b: Inspection) => b.start.localeCompare(a.start) || b.number.localeCompare(a.number);

/** Размер файла: «240 КБ», «1,2 МБ». */
export const sizeText = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} КБ` : `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} МБ`;

const MAX_FILE = 8 * 1024 * 1024;
const MAX_FILES = 10;
const MAX_TOTAL = 25 * 1024 * 1024;

/** Ограничения вложений кабинета: до 10 непустых файлов, каждый до 8 МБ, всего до 25 МБ. */
export const filesFit = (files: { size: number }[]) =>
  files.length <= MAX_FILES && files.every((f) => f.size > 0 && f.size <= MAX_FILE)
  && files.reduce((total, f) => total + f.size, 0) <= MAX_TOTAL;

/** Идентификатор попытки: повтор после сбоя вернёт ту же запись. randomUUID есть только в secure context. */
export function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
