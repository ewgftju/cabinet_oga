import { dictionaries, LANGS, type Lang } from "../i18n";

const LABELS: Record<Lang, string> = { ru: "Рус", kk: "Қаз" };

export function LangSwitch({ lang, onChange }: { lang: Lang; onChange: (lang: Lang) => void }) {
  return (
    <div className="lang-switch" role="group" aria-label={dictionaries[lang].language}>
      {LANGS.map((code) => (
        <button key={code} type="button" lang={code} aria-pressed={code === lang} onClick={() => onChange(code)}>
          {LABELS[code]}
        </button>
      ))}
    </div>
  );
}
