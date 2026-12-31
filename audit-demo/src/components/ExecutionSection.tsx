import { useId, useRef, useState, type FormEvent } from "react";
import * as api from "../api";
import { allReplies, executionDocuments, pointProgress, useCabinet, type PointProgress } from "../context";
import { dateText, filesFit, localDay, newId, stampText } from "../format";
import { Icon } from "../icons";
import type { CabinetDocument, Inspection, Point, PointAction, Reply } from "../types";
import { DateInput } from "./DateInput";
import "./dateInput.css";
import "./executionPanel.css";

const MAX_FILE = 8 * 1024 * 1024;
const REMOVAL: PointAction = "remove_point";
const EXTENSION: PointAction = "extend_deadline";

/** Раздел «Исполнение»: карточки пунктов предписания со сроком, статусом и историей ответов.
 *  По делам профконтроля объект направляет запрос на снятие пункта с контроля или продление срока,
 *  по делам других модулей — сведения о принятых мерах с датой исполнения и подтверждением. */
export function ExecutionSection({ c }: { c: Inspection }) {
  const { t } = useCabinet();
  const documents = executionDocuments(c);
  return (
    <>
      {documents.map((d) => <ExecutionPanel key={d.id} c={c} d={d} />)}
      {!documents.length && (
        <section className="panel"><p className="execution-empty">{t.executionNone}</p></section>
      )}
    </>
  );
}

const comparable = (text: string) => text.trim().replace(/\s+/gu, " ").replace(/№\s+(?=\d)/gu, "№");

/** Формулировка предписания и текст нарушения. Формулировку передаёт профконтроль в сведениях для жалобы;
 *  в прежних отправках она шла последней строкой описания («Предписание: …»). */
function pointCopy(d: CabinetDocument, point: Point): { title: string; body: string } {
  const known = d.complaint?.points.find((p) => p.id === "prescription:" + point.id || p.id === point.id);
  const text = (known?.detail || point.text || "").trim();
  const instruction = /(?:^|\n)[ \t]*(?:Предписание|Нұсқама)[ \t]*:[ \t]*([^\r\n]+)$/iu.exec(text);
  const title = known?.title?.trim() || instruction?.[1].trim() || "";
  const repeated = instruction && comparable(instruction[1]) === comparable(title);
  const body = repeated ? text.slice(0, instruction.index).trimEnd() : text;
  return { title, body: comparable(body) === comparable(title) ? "" : body };
}

/** Действующий срок пункта: из последней версии предписания, а если одобренное продление позже — оно. */
const effectiveDeadline = (point: Point, progress: PointProgress) =>
  progress.approvedDeadline && progress.approvedDeadline > (point.deadline || "") ? progress.approvedDeadline : point.deadline;

function ExecutionPanel({ c, d }: { c: Inspection; d: CabinetDocument }) {
  const { open, t } = useCabinet();
  const replies = allReplies(d);
  const requests = c.source === "prof";
  const items = d.points.map((point) => ({
    point,
    progress: pointProgress(replies, point.id),
    replies: replies.filter((r) => r.pointId === point.id),
  }));
  const accepted = items.filter((item) => item.progress.state === "accepted").length;
  const submitted = items.filter((item) => item.progress.state === "submitted").length;
  const titleId = useId();
  return (
    <section className="panel execution-panel" aria-labelledby={titleId}>
      <header className="prescription-header">
        <div className="prescription-intro">
          <span className="prescription-label">{t.executionEyebrow}</span>
          <h2 id={titleId}>
            <button type="button" className="text-button prescription-document" onClick={() => open({ kind: "document", id: d.id })}>
              {d.title} <span>№ {d.number}<Icon name="next" size={16} /></span>
            </button>
          </h2>
          <p>{requests ? t.executionLeadRequests : t.executionLead}</p>
        </div>
        <dl className="prescription-summary">
          <Count state="awaiting" label={t.pointsNeedReply} value={items.length - accepted - submitted} />
          <Count state="submitted" label={t.pointStates.submitted} value={submitted} />
          <Count state="accepted" label={t.pointsAccepted} value={accepted} />
        </dl>
      </header>
      <ol className="prescription-items" role="list">
        {items.map((item, index) => (
          <ExecutionPoint key={item.point.id} d={d} {...item} number={index + 1} requests={requests} closed={c.status === "closed"} />
        ))}
      </ol>
    </section>
  );
}

function Count({ state, label, value }: { state: string; label: string; value: number }) {
  return <div className="prescription-count" data-state={state}><dt>{label}</dt><dd>{value}</dd></div>;
}

function ExecutionPoint({ d, point, number, progress, replies, requests, closed }: {
  d: CabinetDocument;
  point: Point;
  number: number;
  progress: PointProgress;
  replies: Reply[];
  /** Дело профконтроля: запрос на снятие или продление вместо ответа о принятых мерах. */
  requests: boolean;
  closed: boolean;
}) {
  const { t, lang } = useCabinet();
  const [editing, setEditing] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const headingId = useId();
  const formId = useId();
  const { title, body } = pointCopy(d, point);
  const { state, removed, approvedDeadline } = progress;
  const deadline = effectiveDeadline(point, progress);
  const stateLabel = removed ? t.pointRemoved : state === "awaiting" && approvedDeadline ? t.pointExtended : t.pointStates[state];
  const canReply = !closed && state !== "accepted" && (!requests || state !== "submitted");
  const overdue = !!deadline && state !== "accepted" && deadline < localDay();

  function closeForm() {
    setEditing(false);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }

  return (
    <li className="prescription-item" aria-labelledby={headingId}>
      <div className="point-overview">
        <div className="point-copy">
          <div className="point-kicker">
            <h3 id={headingId}>{t.pointN(String(number))}</h3>
            <span className="point-status" data-state={state}>{stateLabel}</span>
          </div>
          {title && <p className="point-instruction">{title}</p>}
          {body && <p className={title ? "point-description" : "point-description standalone"}>{body}</p>}
        </div>
        <div className="point-tools">
          <div className="point-due" data-overdue={overdue || undefined}>
            <Icon name="calendar" size={19} />
            <div>
              <span>{overdue ? t.pointOverdue : t.deadline}</span>
              {deadline ? <time dateTime={deadline}>{dateText(deadline, lang)}</time> : <span className="point-no-date">—</span>}
            </div>
          </div>
          {canReply && !editing && (
            <button type="button" className="button primary point-answer" ref={trigger}
              aria-controls={formId} aria-describedby={headingId} onClick={() => setEditing(true)}>
              <Icon name="reply" size={16} />
              {replies.length && state !== "awaiting" ? t.addToPoint : t.answerPoint}
            </button>
          )}
        </div>
      </div>
      <div id={formId} hidden={!canReply || !editing}>
        {canReply && editing && (requests
          ? <PointRequestForm d={d} point={point} onDone={closeForm} />
          : <PointMeasuresForm d={d} point={point} onDone={closeForm} />)}
      </div>
      {replies.length > 0 && <ReplyHistory replies={replies} />}
    </li>
  );
}

/** «Направленные ответы»: последняя запись видна сразу, остальные — под «Предыдущие ответы». */
function ReplyHistory({ replies }: { replies: Reply[] }) {
  const { t } = useCabinet();
  const latest = replies[replies.length - 1];
  const earlier = replies.slice(0, -1).reverse();
  return (
    <section className="point-history">
      <h4>{t.sentReplies}</h4>
      <ReplyRecord reply={latest} />
      {earlier.length > 0 && (
        <details className="point-earlier">
          <summary>{t.earlierReplies} ({earlier.length})</summary>
          {earlier.map((reply) => <ReplyRecord key={reply.id} reply={reply} />)}
        </details>
      )}
    </section>
  );
}

function ReplyRecord({ reply }: { reply: Reply }) {
  const { t, lang } = useCabinet();
  return (
    <article className="point-reply">
      <header className="point-reply-meta">
        <time dateTime={reply.at}>{stampText(reply.at, lang)}</time>
        <span className={"reply-status " + reply.status}>{t.replyStates[reply.status]}</span>
      </header>
      <ReplyContents reply={reply} />
      {/* Прежние ответы о принятых мерах сохраняют указанную дату исполнения */}
      <small>{reply.actor}{reply.completed ? " · " + t.done(dateText(reply.completed, lang)) : ""}</small>
      {reply.status === "returned" && reply.reviewReason && (
        <p className="point-review-reason">{t.returnedReason(reply.reviewReason)}</p>
      )}
      {reply.attachments.length > 0 && (
        <ul className="point-files">
          {reply.attachments.map((file) => (
            <li key={file.id}>
              <a href={api.attachmentUrl(file.id)} download={file.filename}>
                <Icon name="download" size={15} />{file.filename}
              </a>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

function ReplyContents({ reply }: { reply: Reply }) {
  const { t, lang } = useCabinet();
  const words = t.pointRequest;
  if (reply.pointAction === REMOVAL) {
    return (
      <>
        <p className="point-request-title">{words.removalRequest}</p>
        <p className="point-reply-text"><strong>{words.reason} · </strong>{reply.text}</p>
      </>
    );
  }
  if (reply.pointAction === EXTENSION) {
    return (
      <>
        <p className="point-request-title">{words.extensionRequest}</p>
        <p className="point-reply-text">
          {words.requestedDate} ·{" "}
          {reply.requestedDeadline
            ? <time dateTime={reply.requestedDeadline}>{dateText(reply.requestedDeadline, lang)}</time> : "—"}
        </p>
      </>
    );
  }
  return reply.text ? <p className="point-reply-text">{reply.text}</p> : null;
}

/** Запрос по пункту предписания профконтроля: снять пункт с контроля (основание) или продлить срок (дата). */
function PointRequestForm({ d, point, onDone }: { d: CabinetDocument; point: Point; onDone: () => void }) {
  const { refresh, notify, t } = useCabinet();
  const words = t.pointRequest;
  const [action, setAction] = useState<PointAction | "">("");
  const [reason, setReason] = useState("");
  const [requestedDate, setRequestedDate] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attemptId] = useState(newId);
  const sending = useRef(false);
  const errorId = useId();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const form = event.currentTarget;
    const focus = (selector: string) => form.querySelector<HTMLElement>(selector)?.focus();
    if (!action) {
      setError(words.selectAction);
      return focus('[name="pointAction"]');
    }
    const text = reason.trim();
    if (action === REMOVAL && !text) {
      setError(words.enterReason);
      return focus('[name="text"]');
    }
    if (action === EXTENSION && !/^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) {
      setError(words.selectDate);
      return focus(".point-request-date input");
    }
    const files = Array.from(form.querySelector<HTMLInputElement>('[name="files"]')?.files ?? []);
    if (files.some((file) => !file.size || file.size > MAX_FILE)) return setError(t.fileRequired);
    if (!filesFit(files)) return setError(t.filesInvalid);
    // В запрос входят только реквизиты выбранного действия
    const body = new FormData();
    body.set("requestId", attemptId);
    body.set("pointId", point.id);
    body.set("pointAction", action);
    if (action === REMOVAL) body.set("text", text);
    else body.set("requestedDeadline", requestedDate);
    for (const file of files) body.append("files", file, file.name);
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      await api.sendReply(d.id, body);
      await refresh();
      notify(words.sent);
      onDone();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const choice = (value: PointAction, label: string, first = false) => (
    <label className="point-request-choice">
      <input type="radio" name="pointAction" value={value} checked={action === value} autoFocus={first}
        required disabled={busy} onChange={() => { setAction(value); setError(""); }} />
      {label}
    </label>
  );

  return (
    <form className="execution-form point-request-form" onSubmit={submit} noValidate aria-describedby={error ? errorId : undefined}>
      <fieldset className="point-request-picker wide">
        <legend>{words.action}</legend>
        <div className="point-request-options">
          {choice(REMOVAL, words.remove, true)}
          {choice(EXTENSION, words.extend)}
        </div>
      </fieldset>
      {action === REMOVAL && (
        <label className="form-field wide">
          <span>{words.reason}</span>
          <textarea name="text" required rows={3} maxLength={8000} disabled={busy} value={reason}
            onChange={(event) => { setReason(event.target.value); setError(""); }} />
        </label>
      )}
      {action === EXTENSION && (
        <div className="form-field wide point-request-date">
          <span>{words.date}</span>
          {/* Общий календарь без границ: допустима любая календарная дата */}
          <DateInput value={requestedDate} disabled={busy} ariaLabel={words.date} placeholder={words.datePlaceholder}
            onChange={(value) => { setRequestedDate(value); setError(""); }} />
        </div>
      )}
      {action && (
        <details className="point-request-files wide">
          <summary>{words.optionalFiles}</summary>
          <label className="form-field">
            <span>{t.attachments} · {t.attachmentsHint}</span>
            <input type="file" name="files" multiple disabled={busy} onChange={() => setError("")} />
          </label>
        </details>
      )}
      {error && <div className="form-error wide" role="alert" id={errorId}>{error}</div>}
      <div className="actions wide">
        <button type="submit" className="button primary" disabled={busy}>{words.send}</button>
        <button type="button" className="button outline" disabled={busy} onClick={onDone}>{t.cancel}</button>
      </div>
    </form>
  );
}

/** Ответ по пункту для дел ЭВГА и СВА: принятые меры, дата исполнения и подтверждающий документ. */
function PointMeasuresForm({ d, point, onDone }: { d: CabinetDocument; point: Point; onDone: () => void }) {
  const { refresh, notify, t } = useCabinet();
  const [attemptId] = useState(newId);
  const [text, setText] = useState("");
  const [completed, setCompleted] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending.current) return;
    if (!text.trim()) return setError(t.measuresRequired);
    if (!completed || completed > localDay()) return setError(t.completedInvalid);
    if (!file || !file.size || file.size > MAX_FILE) return setError(t.fileRequired);
    const body = new FormData();
    body.set("requestId", attemptId);
    body.set("pointId", point.id);
    body.set("text", text.trim());
    body.set("completed", completed);
    body.append("files", file, file.name);
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      await api.sendReply(d.id, body);
      await refresh();
      notify(t.replyDone);
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <form className="execution-form" onSubmit={submit} noValidate>
      <label className="form-field wide">
        <span>{t.measuresTaken}<b aria-hidden="true">*</b></span>
        <textarea name="text" rows={4} maxLength={8000} value={text} placeholder={t.measuresHint} disabled={busy}
          onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="form-field">
        <span>{t.completed}<b aria-hidden="true">*</b></span>
        <DateInput value={completed} max={localDay()} onChange={setCompleted} ariaLabel={t.completed} disabled={busy} />
      </div>
      <label className="form-field">
        <span>{t.proof}<b aria-hidden="true">*</b> <small>{t.upTo8}</small></span>
        <input type="file" name="files" disabled={busy} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      <div className="form-error wide" role="alert" hidden={!error}>{error}</div>
      <div className="actions wide">
        <button type="submit" className="button primary" disabled={busy}>{t.sendReply}</button>
        <button type="button" className="button outline" disabled={busy} onClick={onDone}>{t.cancel}</button>
      </div>
    </form>
  );
}
