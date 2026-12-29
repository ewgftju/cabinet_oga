import { useState, type FormEvent } from "react";
import * as api from "../api";
import { canRespond, findDocument, nextUnansweredPoint, useCabinet } from "../context";
import { dateText, localDay, stampText } from "../format";
import { Icon } from "../icons";
import type { Reply } from "../types";
import { DateInput } from "./DateInput";
import "./dateInput.css";
import { Dialog, DialogHeader } from "./Dialog";

const MAX_FILE = 8 * 1024 * 1024;
const MAX_FILES = 10;
const MAX_TOTAL = 25 * 1024 * 1024;
// Решения, для которых объект обязан изложить доводы
const NEEDS_TEXT = new Set(["sign-with-objections", "refuse", "refusal", "answer"]);

/** Идентификатор попытки: повтор после сбоя вернёт ту же запись. randomUUID есть только в secure context. */
function requestId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Ответ объекта по документу: по пунктам (меры, дата, подтверждения), на запрос (ответ или отказ)
 *  или решение по документу (подписание, возражения, отказ). Вид ответа задаёт модуль-источник. */
export function ResponseDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, catalog, open, refresh, notify, t, lang } = useCabinet();
  const found = findDocument(data, id);
  const [attemptId, setAttemptId] = useState(requestId);
  // Пусто — первый пункт без ответа по текущим данным
  const [pointId, setPointId] = useState("");
  const [choice, setChoice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [completed, setCompleted] = useState("");
  if (!found || !canRespond(found) || !found.d.action) return null;
  const { c, d } = found;
  const action = d.action!;
  const point = action.type === "points"
    ? d.points.find((p) => p.id === (pointId || nextUnansweredPoint(found)?.id)) ?? d.points[0]
    : undefined;
  const choices = action.type === "decision" ? action.options
    : action.type === "reply" ? (action.allowRefusal ? ["answer", "refusal"] : ["answer"]) : [];
  const selected = choice || (choices.length === 1 ? choices[0] : "");
  const labelOf = (value: string) => catalog.decisions[value] ?? catalog.replyDecisions[value] ?? value;
  // По запросу и решению новый ответ — только если прежний возвращён; по пунктам дополнения допустимы всегда
  const canSend = action.type === "points" || action.pending;
  const last = d.replies.at(-1);
  const textRequired = action.type === "points" || NEEDS_TEXT.has(selected);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const target = e.currentTarget;
    const fields = target.elements as unknown as Record<string, HTMLInputElement>;
    const files = Array.from(fields.files.files ?? []);
    const text = fields.text.value.trim();
    if (choices.length && !selected) return setError(action.type === "decision" ? t.decisionRequired : t.replyKindRequired);
    if (textRequired && !text) return setError(action.type === "points" ? t.measuresRequired : t.textRequired);
    if (action.type === "points" && (!fields.completed.value || fields.completed.value > localDay())) {
      fields.completed.focus();
      return setError(t.completedInvalid);
    }
    if (action.type === "points" && !files.length) return setError(t.fileRequired);
    if (files.some((f) => !f.size || f.size > MAX_FILE)) return setError(t.fileRequired);
    if (files.length > MAX_FILES || files.reduce((n, f) => n + f.size, 0) > MAX_TOTAL) return setError(t.filesInvalid);
    const body = new FormData();
    body.set("requestId", attemptId);
    body.set("text", text);
    if (point) body.set("pointId", point.id);
    if (action.type === "points") body.set("completed", fields.completed.value);
    if (selected) body.set("decision", selected);
    for (const file of files) body.append("files", file, file.name);
    setBusy(true);
    setError(null);
    try {
      await api.sendReply(d.id, body);
      await refresh();
      target.reset();
      setCompleted("");
      setAttemptId(requestId());
      setPointId("");
      setChoice("");
      notify(action.type === "points" ? t.replyDone : t.replySent);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog className="response-modal" onClose={onClose}>
      <DialogHeader title={catalog.actions[action.type]} sub={`${c.number} · ${d.title} № ${d.number}`} onClose={onClose} />
      <div className="response-body">
        {action.deadline && action.pending && <p className="reply-note">{t.answerBy(dateText(action.deadline, lang))}</p>}
        {!canSend && last && (
          <p className="reply-note">{last.status === "accepted" ? t.acceptedNote : t.awaitingReview}</p>
        )}
        {canSend && last?.status === "returned" && last.reviewReason && (
          <p className="reply-note returned">{t.returnedReason(last.reviewReason)}</p>
        )}
        {canSend && (
          <form onSubmit={submit} noValidate>
            {point && (
              <>
                <label>
                  {t.point}
                  <select name="point" value={point.id} onChange={(e) => setPointId(e.target.value)}>
                    {d.points.map((p, index) => <option key={p.id} value={p.id}>{t.pointN(String(index + 1))}</option>)}
                  </select>
                </label>
                <div className="point-context">
                  {point.text}
                  <small>{t.deadline} · {dateText(point.deadline, lang)}</small>
                </div>
              </>
            )}
            {choices.length > 1 && (
              <fieldset className="reply-choices">
                <legend>{action.type === "decision" ? t.decision : t.replyKind}</legend>
                {choices.map((value) => (
                  <label key={value}>
                    <input type="radio" name="decision" value={value} checked={selected === value}
                      onChange={() => setChoice(value)} />
                    {labelOf(value)}
                  </label>
                ))}
              </fieldset>
            )}
            <label>
              {action.type === "points" ? t.measures : action.type === "reply" ? t.answerText : t.arguments}
              <textarea name="text" maxLength={8000} rows={3} required={textRequired} />
            </label>
            {action.type === "points" && (
              <label>
                {t.completed}
                <DateInput value={completed} max={localDay()} onChange={setCompleted} />
                <input type="hidden" name="completed" value={completed} />
              </label>
            )}
            <label>
              {action.type === "points" ? t.proof : t.attachments} <small>{t.attachmentsHint}</small>
              <input type="file" name="files" multiple required={action.type === "points"} />
            </label>
            <div className="form-error" role="alert" hidden={!error}>{error}</div>
            <div className="actions">
              <button type="button" className="button outline" onClick={() => open({ kind: "document", id: d.id })}>{t.toPrint}</button>
              <button className="button primary" type="submit" disabled={busy}>{t.sendReply}</button>
            </div>
          </form>
        )}
        {d.replies.length > 0 && (
          <div className="reply-history">
            <h3>{t.sentReplies}</h3>
            {[...d.replies].reverse().map((r) => (
              <ReplyRow key={r.id} reply={r} labelOf={labelOf} pointNumber={d.points.findIndex((p) => p.id === r.pointId) + 1} />
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}

function ReplyRow({ reply: r, labelOf, pointNumber }: { reply: Reply; labelOf: (value: string) => string; pointNumber: number }) {
  const { catalog, t, lang } = useCabinet();
  const heading = r.pointId ? t.pointN(pointNumber > 0 ? String(pointNumber) : r.pointId)
    : r.decision ? labelOf(r.decision) : catalog.actions[r.type];
  return (
    <div className="response-row">
      <b>{heading} · {stampText(r.at, lang)} <span className={"reply-status " + r.status}>{catalog.replyStatuses[r.status]}</span></b>
      {r.text && <p>{r.text}</p>}
      <small>{r.actor}{r.completed ? " · " + t.done(dateText(r.completed, lang)) : ""}</small>
      {r.status === "returned" && r.reviewReason && <small className="returned-chip">{t.returnedReason(r.reviewReason)}</small>}
      <span className="reply-files">
        {r.attachments.map((a) => (
          <a key={a.id} className="text-button" href={api.attachmentUrl(a.id)} download={a.filename}>
            <Icon name="download" size={14} /> {a.filename}
          </a>
        ))}
      </span>
    </div>
  );
}
