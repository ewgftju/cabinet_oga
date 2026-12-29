import { dictionaries, type Lang } from "../i18n";

/** RU / ҚАЗ — одной кнопкой, как переключатель языка в шапке ЭВГА. */
export function LangSwitch({ lang, onChange }: { lang: Lang; onChange: (lang: Lang) => void }) {
  const next: Lang = lang === "ru" ? "kk" : "ru";
  return (
    <button type="button" className="language" lang={next} onClick={() => onChange(next)}
      aria-label={dictionaries[lang].language} title={dictionaries[lang].language}>
      {lang === "ru" ? "RU" : "ҚАЗ"}
    </button>
  );
}
