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

export const dateText = (value: string, lang: Lang) => formatter(lang, false).format(new Date(value));
export const stampText = (value: string, lang: Lang) => formatter(lang, true).format(new Date(value));
export const localDay = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
export const periodText = (c: Inspection, lang: Lang) =>
  c.end ? dateText(c.start, lang) + " – " + dateText(c.end, lang) : dictionaries[lang].sinceDate(dateText(c.start, lang));
export const idLabel = (p: Pick<Profile, "idType">, lang: Lang) =>
  p.idType === "iin" ? (lang === "kk" ? "ЖСН" : "ИИН") : lang === "kk" ? "БСН" : "БИН";
export const pendingCount = (c: Inspection) => c.documents.filter((d) => !d.receipt).length;
export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("");
export const byStart = (a: Inspection, b: Inspection) => b.start.localeCompare(a.start) || b.number.localeCompare(a.number);
