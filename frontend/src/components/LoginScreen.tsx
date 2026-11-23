import * as api from "../api";
import { dictionaries, type Lang } from "../i18n";
import { Icon } from "../icons";
import type { Methods } from "../types";
import { LangSwitch } from "./LangSwitch";

/** Показывается, только если вход не удался или SAQ ID не настроен; иначе кабинет сразу ведёт в SAQ ID. */
export function LoginScreen(props: { methods: Methods; message: string; lang: Lang; setLang: (lang: Lang) => void;
  onRetry: () => void }) {
  const t = dictionaries[props.lang];
  const target = window.location.pathname + window.location.search;
  return (
    <div className="load-error login-screen">
      <LangSwitch lang={props.lang} onChange={props.setLang} />
      <Icon name="info" size={28} />
      <h1>{t.cabinet}</h1>
      <p>{props.message}</p>
      <div className="actions">
        {props.methods.keycloak && <a className="button primary" href={api.loginUrl(target)}>{t.loginSaq}</a>}
        <button type="button" className="button outline" onClick={props.onRetry}>{t.retry}</button>
      </div>
    </div>
  );
}
