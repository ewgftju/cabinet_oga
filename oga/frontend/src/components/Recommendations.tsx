import { useRef, useState, type FormEvent } from "react";
import * as api from "../api";
import { allReplies, findDocument, useCabinet } from "../context";
import { dateText, localDay, newId, sizeText, stampText } from "../format";
import { Icon } from "../icons";
import type { Attachment, CabinetDocument, Located, Reply } from "../types";
import { Dialog, DialogHeader } from "./Dialog";
import { DocumentFiles, FileCards } from "./ReviewDocuments";

const MAX_FILE = 2 * 1024 * 1024;
const EXTENSIONS = ".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.txt";
/** Что браузер показывает сам; тип задаётся по расширению, а не по данным файла. */
const VIEWABLE: Record<string, string> = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", txt: "text/plain;charset=utf-8",
};
const extension = (name: string) => name.split(".").pop()!.toLowerCase();
// Печатка заказчика — на казахском при любом языке кабинета
const ADDRESSEE = "Қазақстан Республикасының Қаржы министрлігінің Ішкі мемлекеттік аудит жөніндегі апелляция департаменті";
const BLANK = "________";

/** Рекомендация и письма о возврате — версии одного документа; исходная рекомендация — первая не-возврат сверху. */
const original = (d: CabinetDocument) => [d, ...(d.previous ?? [])].find((version) => !version.rework) ?? d;

/** Статус рекомендации и внутренний статус объекта (постановка 28.12.2026, табл. 19 и 20). */
function useRecommendation({ d }: Located) {
  const { t } = useCabinet();
  const r = t.recommendation;
  const last = d.replies.at(-1);
  const returned = last?.status === "returned" ? last : undefined;
  const answered = !!last && !returned;
  const [tone, status, internal] = d.executedOn ? ["active", r.executed, r.executed]
    : answered ? ["info", r.answerSent, r.answerSent]
    : d.rework ? ["execution", r.rework, r.inProgress]
    : ["info", r.inProgress, r.inProgress];
  return { tone, status, internal, returned, canAct: !!d.action?.pending && !d.action.closed,
    action: d.rework ? r.revise : r.respond };
}

/** Строка рекомендации ДАВГА во «Входящих документах»: печатная форма, письмо о возврате, файлы, статусы, исполнение. */
export function RecommendationLine({ item }: { item: Located }) {
  const { open, t, lang } = useCabinet();
  const r = t.recommendation;
  const { d } = item;
  const { tone, status, internal, returned, canAct, action } = useRecommendation(item);
  const letter = original(d);
  return (
    <article className="doc-line">
      <span className="pdf-mark" aria-hidden="true">PDF</span>
      <div className="doc-text">
        <button type="button" className="text-button doc-name" onClick={() => open({ kind: "document", id: letter.id })}>
          {d.title}
        </button>
        <div className="minor">
          <span>{r.sender}</span>
          <span>№ {letter.number}</span>
          <span>{dateText(letter.sentAt, lang)}</span>
          {d.action?.deadline && <span>{r.due(dateText(d.action.deadline, lang))}</span>}
        </div>
        <Files files={letter.attachments} />
        {d.rework && (
          <div className="doc-attachments">
            <button type="button" className="text-button" onClick={() => open({ kind: "document", id: d.id })}>
              {r.returnLetter(d.number)}
            </button>
            <p className="returned-reason">{r.reason(d.body ?? "")}</p>
            <Files files={d.attachments} />
          </div>
        )}
        {returned?.reviewReason && <p className="returned-reason">{t.review.returnedReason(returned.reviewReason)}</p>}
        <div className="reply-line">
          {canAct && (
            <button type="button" className="text-button reply-link" onClick={() => open({ kind: "execution", id: d.id })}>
              <Icon name="reply" size={14} />{action}
            </button>
          )}
          {allReplies(d).filter((reply) => reply.status !== "returned").map((reply) => (
            <button key={reply.id} type="button" className="text-button reply-link"
              onClick={() => open({ kind: "executionReply", id: d.id, replyId: reply.id })}>
              <Icon name="file" size={14} />{r.answerNumber(reply.registrationNumber ?? "")}
            </button>
          ))}
        </div>
      </div>
      <dl className="doc-statuses">
        <div><dt>{r.statusLabel}</dt><dd className={"tag status " + tone}><span />{status}</dd></div>
        <div><dt>{r.internalLabel}</dt><dd className={"tag status " + tone}><span />{internal}</dd></div>
      </dl>
    </article>
  );
}

function Files({ files }: { files?: Attachment[] }) {
  return files?.length ? <div className="doc-attachments"><DocumentFiles files={files} /></div> : null;
}

/** «Направить исполнение» / «Доработать исполнение» в окне документа. */
export function RecommendationAction({ item }: { item: Located }) {
  const { open } = useCabinet();
  const { canAct, action } = useRecommendation(item);
  return canAct ? (
    <button type="button" className="button primary" onClick={() => open({ kind: "execution", id: item.d.id })}>
      <Icon name="reply" size={16} />{action}
    </button>
  ) : null;
}

interface PaperData {
  number?: string | null;
  date?: string | null;
  text: string;
  position: string;
  leader: string;
  executor: string;
  stamp?: string;
}

function Paper({ number, date, text, position, leader, executor, stamp }: PaperData) {
  const { data } = useCabinet();
  return (
    <article className="complaint-paper reply-paper" lang="kk">
      <p><b>{date || BLANK}&nbsp;&nbsp;№&nbsp;{number || BLANK}</b></p>
      <p className="reply-paper-to">{ADDRESSEE}</p>
      <div className="complaint-paper-text">{text}</div>
      <footer className="complaint-paper-signature">
        <strong>{[position, data.profile.name].filter(Boolean).join(", ")}</strong>
        <strong>{leader}</strong>
        {stamp && <p><span className="reply-paper-stamp">{stamp}</span></p>}
      </footer>
      {/* Телефона представителя у кабинета нет — «—» по правилу печатки */}
      <p className="reply-paper-executor"><b>Орын.: {executor}<br />Тел.: —</b></p>
    </article>
  );
}

const PrintButton = () => (
  <button type="button" className="button outline" onClick={() => window.print()}>
    <Icon name="print" size={16} />{useCabinet().t.complaint.print}
  </button>
);

/** Окно «Исполнение рекомендации»: электронная форма и печатная, с которой ответ подписывают и направляют. */
export function ExecutionDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data } = useCabinet();
  const found = findDocument(data, id);
  return found ? <ExecutionForm item={found} onClose={onClose} /> : null;
}

function lastLeader(replies: Reply[]) {
  const reply = [...replies].filter((x) => x.leader).sort((a, b) => b.at.localeCompare(a.at))[0];
  return { leader: reply?.leader ?? "", leaderPosition: reply?.leaderPosition ?? "" };
}

function ExecutionForm({ item, onClose }: { item: Located; onClose: () => void }) {
  const { data, catalog, refresh, notify, t, lang } = useCabinet();
  const r = t.recommendation;
  const { d } = item;
  const { canAct, returned } = useRecommendation(item);
  const [attemptId] = useState(newId);
  const [tab, setTab] = useState<"form" | "print">("form");
  // На доработке форма заполнена прошлым ответом
  const [previous] = useState(() => allReplies(d).at(-1));
  const [form, setForm] = useState(() => ({
    result: previous?.executionResult ?? "",
    text: previous?.text ?? "",
    ...lastLeader(previous ? [previous] : data.cases.flatMap((c) => c.documents.flatMap(allReplies))),
  }));
  const [kept, setKept] = useState<Attachment[]>(previous?.attachments ?? []);
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const change = (value: Partial<typeof form>) => { setForm({ ...form, ...value }); setError(null); };

  function problem(): string | null {
    if (!form.result) return r.resultRequired;
    if (!form.text.trim()) return r.answerRequired;
    if (!form.leaderPosition.trim() || !form.leader.trim()) return r.leaderRequired;
    return null;
  }

  function add(list: FileList | null) {
    const added = Array.from(list ?? []);
    const wrong = added.some((f) => !f.size || f.size > MAX_FILE || !EXTENSIONS.split(",").includes("." + extension(f.name)));
    if (wrong) return setError(r.filesInvalid);
    if (kept.length + files.length + added.length > 10) return setError(t.filesInvalid);
    setFiles([...files, ...added]);
    setError(null);
  }

  const next = (event: FormEvent) => {
    event.preventDefault();
    const found = problem();
    setError(found);
    if (!found) setTab("print");
  };

  async function submit() {
    const found = problem();
    if (found) {
      setError(found);
      return setTab("form");
    }
    if (sending.current || !canAct) return;
    const body = new FormData();
    body.set("requestId", attemptId);
    body.set("executionResult", form.result);
    body.set("text", form.text.trim());
    body.set("leader", form.leader.trim());
    body.set("leaderPosition", form.leaderPosition.trim());
    for (const file of kept) body.append("keepFiles", file.id);
    for (const file of files) body.append("files", file, file.name);
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      await api.sendReply(d.id, body);
      onClose();
      notify(r.sent);
      refresh().catch((e: Error) => notify(e.message));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  async function word() {
    setBusy(true);
    setError(null);
    try {
      const body = { text: form.text, leader: form.leader, leaderPosition: form.leaderPosition };
      save(await api.executionWord(d.id, body), "Ұсынымның орындалуы туралы жауап.docx");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog className="response-modal execution-modal" onClose={onClose}>
      <DialogHeader title={r.execution} sub={`${d.title} № ${original(d).number}`} onClose={onClose} />
      <div className="response-body">
        <nav className="case-tabs" role="tablist" aria-label={r.execution}>
          <button type="button" role="tab" aria-selected={tab === "form"} onClick={() => setTab("form")}>{r.formTab}</button>
          <button type="button" role="tab" aria-selected={tab === "print"} onClick={() => setTab("print")}>{r.printTab}</button>
        </nav>
        {!canAct && <p className="reply-note returned" role="status">{t.review.alreadySent}</p>}
        {tab === "form" ? (
          <form onSubmit={next} noValidate>
            {d.action?.deadline && <p className="reply-note">{r.due(dateText(d.action.deadline, lang))}</p>}
            {(d.rework || returned?.reviewReason) && (
              <div className="reply-note returned" role="status">
                {returned?.reviewReason ? t.review.returnedReason(returned.reviewReason) : r.reason(d.body ?? "")}
                {d.rework && <DocumentFiles files={d.attachments} />}
              </div>
            )}
            <label>
              <span>{r.result}<b aria-hidden="true">*</b></span>
              <select value={form.result} required disabled={busy} onChange={(e) => change({ result: e.target.value })}>
                <option value="" disabled>{r.chooseResult}</option>
                {Object.entries(catalog.executionResults).map(([code, label]) => (
                  <option key={code} value={code}>{label}</option>
                ))}
              </select>
            </label>
            <label>
              <span>{r.answer}<b aria-hidden="true">*</b></span>
              <textarea rows={7} maxLength={8000} value={form.text} required disabled={busy}
                onChange={(e) => change({ text: e.target.value })} />
            </label>
            <div className="files-field" role="group" aria-label={r.attach}>
              <input ref={input} type="file" multiple hidden accept={EXTENSIONS}
                onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
              <div className="inline">
                <button type="button" className="button outline" disabled={busy} onClick={() => input.current?.click()}>
                  <Icon name="attachment" size={16} />{r.attach}
                </button>
                <small>{r.attachHint}</small>
              </div>
              {kept.length + files.length > 0 && (
                <ul className="file-cards wide">
                  {kept.map((file) => (
                    <FileRow key={file.id} name={file.filename} size={file.size} disabled={busy} onError={setError}
                      blob={() => api.attachmentBlob(file.id)} onRemove={() => setKept(kept.filter((x) => x !== file))} />
                  ))}
                  {files.map((file, index) => (
                    <FileRow key={file.name + index} name={file.name} size={file.size} disabled={busy} onError={setError}
                      blob={() => Promise.resolve(file)} onRemove={() => setFiles(files.filter((x) => x !== file))} />
                  ))}
                </ul>
              )}
            </div>
            <div className="leader-fields">
              <label>
                <span>{r.leaderPosition}<b aria-hidden="true">*</b></span>
                <input value={form.leaderPosition} maxLength={200} required disabled={busy}
                  onChange={(e) => change({ leaderPosition: e.target.value })} />
              </label>
              <label>
                <span>{r.leader}<b aria-hidden="true">*</b></span>
                <input value={form.leader} maxLength={200} required disabled={busy}
                  onChange={(e) => change({ leader: e.target.value })} />
              </label>
            </div>
            <div className="form-error" role="alert" hidden={!error}>{error}</div>
            <div className="actions">
              <button className="button outline" type="button" disabled={busy} onClick={onClose}>{r.cancel}</button>
              <button className="button primary" type="submit" disabled={busy || !canAct}>{r.toSigning}</button>
            </div>
          </form>
        ) : (
          <>
            <div className="paper-tools">
              <button type="button" className="button outline" disabled={busy} onClick={word}>
                <Icon name="download" size={16} />{r.word}
              </button>
              <PrintButton />
            </div>
            <div className="complaint-print-area review-document-preview">
              <Paper text={form.text} position={form.leaderPosition} leader={form.leader} executor={data.profile.actor} />
            </div>
            <div className="form-error" role="alert" hidden={!error}>{error}</div>
            <div className="actions">
              <button className="button outline" type="button" disabled={busy} onClick={onClose}>{r.cancel}</button>
              <button className="button primary" type="button" disabled={busy || !canAct} onClick={submit}>
                <Icon name="send" size={16} />{busy ? t.review.sending : r.signAndSend}
              </button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Файл формы: просмотр (что умеет браузер), скачивание и удаление. */
function FileRow({ name, size, blob, onRemove, onError, disabled }: {
  name: string; size: number; blob: () => Promise<Blob>; onRemove: () => void; onError: (message: string) => void; disabled: boolean;
}) {
  const { t } = useCabinet();
  const type = VIEWABLE[extension(name)];
  const run = (use: (content: Blob) => void) => blob().then(use).catch((e: Error) => onError(e.message));
  const view = (content: Blob) => {
    const url = URL.createObjectURL(new Blob([content], { type }));
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  return (
    <li className="file-card">
      <Icon name="file" size={18} />
      <span>{name}<small>{sizeText(size)}</small></span>
      <button type="button" className="button outline" onClick={() => run((content) => save(content, name))}>{t.download}</button>
      {type && <button type="button" className="button outline" onClick={() => run(view)}>{t.recommendation.view}</button>}
      <button type="button" className="button outline" disabled={disabled} onClick={onRemove}
        aria-label={`${t.removeFile}: ${name}`}>{t.removeFile}</button>
    </li>
  );
}

/** Направленный ответ: печатная форма с номером и файлы. */
export function ExecutionReplyDialog({ id, replyId, onClose }: { id: string; replyId: string; onClose: () => void }) {
  const { data, catalog, t, lang } = useCabinet();
  const r = t.recommendation;
  const d = findDocument(data, id)?.d;
  const reply = d && allReplies(d).find((x) => x.id === replyId);
  if (!d || !reply) return null;
  return (
    <Dialog className="document-modal" onClose={onClose}>
      <DialogHeader title={r.answerNumber(reply.registrationNumber ?? "")} sub={`${d.title} № ${original(d).number}`} onClose={onClose} />
      <div className="viewer-strip">
        <span>{r.result}: {catalog.executionResults[reply.executionResult ?? ""] ?? "—"}</span>
        <PrintButton />
      </div>
      <div className="pdf-pane complaint-print-area review-document-preview">
        <Paper number={reply.registrationNumber} date={dateText(reply.registeredOn ?? localDay(new Date(reply.at)), lang)}
          text={reply.text} position={reply.leaderPosition ?? ""} leader={reply.leader ?? ""} executor={reply.actor}
          stamp={t.review.signedStamp(reply.actor, stampText(reply.at, lang))} />
        {reply.attachments.length > 0 && (
          <div className="reply-attachments"><FileCards files={reply.attachments} url={api.attachmentUrl} /></div>
        )}
      </div>
    </Dialog>
  );
}
