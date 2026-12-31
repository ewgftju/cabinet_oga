import { ExecutionDialog, ExecutionReplyDialog } from "./components/Recommendations";
import {taskHeading} from "./audit/NextStep";
import { useCallback, useEffect, useRef, useState } from "react";
import { Navigate, Route, Routes, useLocation, useMatch, useSearchParams } from "react-router-dom";
import * as api from "./api";
import { Empty } from "./components/common";
import { DocumentDialog } from "./components/DocumentDialog";
import { LoginScreen } from "./components/LoginScreen";
import { AuditDialog } from "./audit/Actions";
import { ReviewReplyDialog, ReviewRespondDialog } from "./components/ReviewDocuments";
import { Shell } from "./components/Shell";
import { baseFilters, CabinetContext, findDocument, latestVersions, type Filters, type Modal } from "./context";
import { dictionaries, initialLang, type Lang, rememberLang, setRequestLang } from "./i18n";
import { Icon } from "./icons";
import { CaseDetail } from "./pages/CaseDetail";
import { ComplaintCardPage } from "./pages/ComplaintCard";
import { ComplaintFormPage } from "./pages/ComplaintForm";
import { Inbox } from "./pages/Inbox";
import { ProfilePage } from "./pages/ProfilePage";
import { Registry } from "./pages/Registry";
import type { Cabinet, Catalog, Complaints, Methods, Receipt } from "./types";

type State =
  | { phase: "loading" }
  | { phase: "redirecting" }
  | { phase: "login"; methods: Methods; message: string }
  | { phase: "error"; message: string }
  | { phase: "ready"; methods: Methods; catalog: Catalog; data: Cabinet; complaints: Complaints | null };

function takeAuthError(): string | null {
  const url = new URL(window.location.href);
  const code = url.searchParams.get("auth_error");
  if (!code) return null;
  url.searchParams.delete("auth_error");
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  return code;
}

const startLang = initialLang();
setRequestLang(startLang);
rememberLang(startLang);

export function App() {
  const [lang, setLangState] = useState<Lang>(startLang);
  const rawText = dictionaries[lang];
  const t = { ...rawText, filterReply:taskHeading(lang),
    complaint:{...rawText.complaint,
      submitNote:lang==='kk'?'Оқу үлгісі. Деректер браузерде сақталады.':'Учебная жалоба. Используйте вымышленные данные и тестовые файлы.',
      signatureText:lang==='kk'?'ЭЦҚ-сыз оқу режимі.':'Учебная подпись без ЭЦП. Жалоба сохранится в этом браузере без отправки в рабочие системы.',
      signed:lang==='kk'?'Оқу қолтаңбасы':'Учебная подпись'},
    review: {
    ...rawText.review,
    signAndSend: lang==="ru" ? "Подписать и направить" : "Қол қою және жолдау",
    signNote: lang==="ru" ? "Учебное подписание без ЭЦП. Используйте вымышленные данные." : "ЭЦҚ-сыз оқу режимі.",
    signed: lang==="ru" ? "Учебная подпись" : "Оқу қолтаңбасы",
    signedStamp: (actor:string, stamp:string) => [lang==="ru" ? "Учебная подпись" : "Оқу қолтаңбасы", actor, stamp].join(" · ")
  }};
  const [state, setState] = useState<State>({ phase: "loading" });
  const [modal, setModal] = useState<Modal>(null);
  const [filters, setFilters] = useState<Filters>(()=>{const source=new URLSearchParams(window.location.search).get('source')||'all';
    return {...baseFilters(),source:['prof','vga','sva','objections'].includes(source)?source:'all'};
  });
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const loadVersion = useRef(0);
  const authError = useRef(takeAuthError());
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const caseMatch = useMatch({ path: "/checks/:id", end: false });
  const complaintFormMatch = useMatch("/checks/:id/complaint/:documentId");
  const complaintMatch = useMatch("/complaints/:complaintId");

  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    const text = dictionaries[lang];
    let methods: Methods;
    try {
      methods = await api.methods();
    } catch (e) {
      setState({ phase: "error", message: (e as Error).message });
      return;
    }
    try {
      // Список жалоб не должен закрывать кабинет: без него разделы жалоб показывают ошибку загрузки
      const [catalog, data, complaints] = await Promise.all([api.catalog(), api.cabinet(), api.complaints().catch(() => null)]);
      if (version === loadVersion.current) setState({ phase: "ready", methods, catalog, data: latestVersions(data), complaints });
    } catch (e) {
      if (version !== loadVersion.current) return;
      const error = e as api.ApiError;
      if (error.status !== 401 && error.status !== 403) {
        setState({ phase: "error", message: error.message });
        return;
      }
      const reason = authError.current;
      authError.current = null;
      // Без сессии — сразу во вход SAQ ID; экран показывается, только если вход уже не удался
      if (!reason && error.status === 401 && methods.keycloak) {
        setState({ phase: "redirecting" });
        window.location.replace(api.loginUrl(window.location.pathname + window.location.search));
        return;
      }
      const message = reason ? text.authErrors[reason] ?? text.authErrors.failed : error.message;
      setState({ phase: "login", methods, message });
    }
  }, [lang]);

  const refresh = useCallback(async () => {
    const version = ++loadVersion.current;
    const [raw, complaints] = await Promise.all([api.cabinet(), api.complaints().catch(() => null)]);
    const data = latestVersions(raw);
    if (version === loadVersion.current) setState((s) => (s.phase === "ready" ? { ...s, data, complaints } : s));
  }, []);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3900);
  }, []);

  const setReceipt = useCallback((documentId: string, receipt: Receipt) => {
    setState((s) => {
      if (s.phase !== "ready") return s;
      const cases = s.data.cases.map((c) => ({
        ...c,
        documents: c.documents.map((d) => (d.id === documentId ? { ...d, receipt } : d)),
      }));
      return { ...s, data: { ...s.data, cases } };
    });
  }, []);

  const setLang = useCallback((next: Lang) => {
    setRequestLang(next);
    rememberLang(next);
    setLangState(next);
  }, []);

  // Первая загрузка и смена языка: справочники и названия документов приходят на выбранном языке
  useEffect(() => {
    load();
  }, [load]);

  // Переход между разделами закрывает окно и возвращает к началу страницы
  useEffect(() => {
    setModal(null);
    window.scrollTo(0, 0);
  }, [location.pathname]);

  // Ссылка из уведомления: /checks/<дело>?document=<версия> открывает печатную форму
  const linkedDocument = params.get("document");
  useEffect(() => {
    if (state.phase !== "ready" || !linkedDocument) return;
    if (findDocument(state.data, linkedDocument)) setModal({ kind: "document", id: linkedDocument });
    const next = new URLSearchParams(params);
    next.delete("document");
    setParams(next, { replace: true });
  }, [state, linkedDocument, params, setParams]);

  // Возврат на вкладку подтягивает новые отправки, если не открыто окно документа
  useEffect(() => {
    const onVisible = () => {
      if (!document.hidden && state.phase === "ready" && !modal) refresh().catch((e: Error) => notify(e.message));
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [state.phase, modal, refresh, notify]);

  const title =
    state.phase !== "ready" ? t.cabinet
      : location.pathname.startsWith("/inbox") ? t.inbox
      : location.pathname.startsWith("/profile") ? t.profile
      : complaintFormMatch ? t.complaint.formTitle
      : complaintMatch ? t.complaint.complaint
      : caseMatch ? state.data.cases.find((c) => c.id === caseMatch.params.id)?.number || t.checks
      : t.checks;
  const subtitle =
    state.phase !== "ready" ? undefined
      : location.pathname.startsWith("/inbox") ? t.inboxLead
      : location.pathname.startsWith("/profile") ? t.profileLead
      : caseMatch || complaintMatch ? state.data.profile.name
      : t.checksLead;
  useEffect(() => {
    document.title = title === t.cabinet ? `${t.cabinet} · SAQ` : `${title} · ${t.cabinet} · SAQ`;
  }, [title, t]);

  const toastNode = <div id="toast" role="status" aria-live="polite" className={toast ? "show" : ""}>{toast}</div>;

  if (state.phase === "loading" || state.phase === "redirecting") {
    return <div className="loader" role="status">{state.phase === "loading" ? t.loading : t.redirecting}</div>;
  }
  if (state.phase === "error") {
    return (
      <div className="load-error">
        <Icon name="info" size={28} />
        <h1>{t.unavailable}</h1>
        <p>{state.message}</p>
        <div className="actions"><button type="button" className="button primary" onClick={load}>{t.retry}</button></div>
      </div>
    );
  }
  if (state.phase === "login") {
    return (
      <>
        <LoginScreen methods={state.methods} message={state.message} lang={lang} setLang={setLang} onRetry={load} />
        {toastNode}
      </>
    );
  }

  const close = () => setModal(null);
  const context = {
    data: state.data, complaints: state.complaints, catalog: state.catalog, methods: state.methods,
    refresh, setReceipt, open: setModal, notify, filters, setFilters, lang, t, setLang,
  };
  return (
    <CabinetContext.Provider value={context}>
      <a className="skip" href="#main-content"
        onClick={(e) => { e.preventDefault(); document.getElementById("main-content")?.focus(); }}>
        {t.skip}
      </a>
      <Shell title={title} subtitle={subtitle} crumbCase={!!caseMatch || !!complaintMatch}>
        <Routes>
          <Route path="/" element={<Navigate to="/checks" replace />} />
          <Route path="/checks" element={<Registry />} />
          <Route path="/checks/:id" element={<CaseDetail />} />
          <Route path="/checks/:id/complaint/:documentId" element={<ComplaintFormPage />} />
          <Route path="/complaints/:complaintId" element={<ComplaintCardPage />} />
          <Route path="/inbox" element={<Inbox />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="*" element={<Empty title={t.notFoundPage} detail={t.backToRegistry} back />} />
        </Routes>
      </Shell>
      {modal?.kind === "document" && <DocumentDialog key={"d" + modal.id} id={modal.id} onClose={close} />}
      {modal?.kind === "response" && <AuditDialog taskKey={modal.taskKey} key={"r" + modal.id} id={modal.id} onClose={close} />}
      {modal?.kind === "reviewRespond" && <ReviewRespondDialog key={"a" + modal.id} id={modal.id} onClose={close} />}
      {modal?.kind === "reviewReply" && <ReviewReplyDialog key={"v" + modal.id} id={modal.id} onClose={close} />}
      {modal?.kind === "execution" && <ExecutionDialog key={"e" + modal.id} id={modal.id} onClose={close} />}
      {modal?.kind === "executionReply" && (
        <ExecutionReplyDialog key={"w" + modal.replyId} id={modal.id} replyId={modal.replyId} onClose={close} />
      )}
      {toastNode}
    </CabinetContext.Provider>
  );
}
