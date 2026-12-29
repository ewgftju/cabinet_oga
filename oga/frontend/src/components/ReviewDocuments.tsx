import { useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import * as api from "../api";
import { findComplaint, findDocument, reviewDocuments, reviewState, useCabinet } from "../context";
import { dateText, filesFit, localDay, newId, stampText } from "../format";
import { Icon } from "../icons";
import type { CabinetDocument, Inspection, Located, SubmittedComplaint } from "../types";
import { Dialog, DialogHeader } from "./Dialog";

const hasFinal = (c: Inspection, complaint?: SubmittedComplaint) =>
  complaint?.status === "finalReceived" || c.documents.some((d) => d.kind === "final-answer");

/** Состояние документа по рассмотрению жалобы и подписи к нему. */
function useReview({ c, d }: Located) {
  const { complaints, t, lang } = useCabinet();
  const r = t.review;
  const complaint = findComplaint(complaints, c.complaintId);
  const state = reviewState(d, hasFinal(c, complaint), localDay());
  const deadline = d.action?.deadline ?? null;
  return {
    ...state,
    complaint,
    title: r.kinds[d.kind] ?? d.title,
    replyTitle: state.isRequest ? r.requestReply : r.remarksReply,
    due: deadline ? (state.isRequest ? r.requestDue : r.remarksDue)(dateText(deadline, lang)) : null,
    /** Почему ответить нельзя. */
    blocked: state.reply ? r.alreadySent : state.expired ? r.remarksExpired : state.finalReceived ? r.closedFinal : r.unavailable,
  };
}

/** Строка входящего документа Апелляционной комиссии: запрос, проект решения или окончательный ответ. */
export function ReviewDocLine({ item, showCase = false }: { item: Located; showCase?: boolean }) {
  const { open, t, lang } = useCabinet();
  const r = t.review;
  const { c, d } = item;
  const review = useReview(item);
  const { isRequest, reply, expired, canAct, complaint } = review;
  const waiting = expired || (isRequest && canAct);
  const stateLabel = reply ? (isRequest ? r.answerSent : r.remarksSent)
    : expired ? r.remarksExpired : isRequest && canAct ? r.requestPending : r.received;
  return (
    <article className="doc-line">
      <span className="pdf-mark" aria-hidden="true"><Icon name="file" size={18} /></span>
      <div className="doc-text">
        <button type="button" className="text-button doc-name" onClick={() => open({ kind: "document", id: d.id })}>
          {review.title}
        </button>
        <div className="minor">
          <span>№ {d.number}</span>
          <span>{r.receivedOn(stampText(d.receivedAt ?? d.sentAt, lang))}</span>
        </div>
        {showCase && c.complaintId && (
          <Link className="case-ref" to={"/complaints/" + c.complaintId}>
            {complaint ? `${t.complaint.complaintNumber(complaint.number)} · ${t.complaint.headings[complaint.target.kind]}`
              : `${c.number} · ${c.title}`}
          </Link>
        )}
        {canAct && (
          <div className="reply-line">
            <button type="button" className="text-button reply-link" onClick={() => open({ kind: "reviewRespond", id: d.id })}>
              <Icon name="reply" size={14} />{isRequest ? r.answer : r.sendRemarks}
            </button>
            {review.due && <small className="pending-text">{review.due}</small>}
          </div>
        )}
        {reply && (
          <div className="reply-line">
            <button type="button" className="text-button reply-link" onClick={() => open({ kind: "reviewReply", id: d.id })}>
              <Icon name="file" size={14} />{review.replyTitle}
            </button>
            <small>{stampText(reply.at, lang)}</small>
          </div>
        )}
      </div>
      <div className={"doc-state " + (waiting ? "waiting" : "done")}>
        <Icon name={waiting ? "clock" : "checkCircle"} size={15} />
        <span>{stateLabel}</span>
      </div>
    </article>
  );
}

/** Вкладка «Документы по рассмотрению» карточки жалобы. */
export function ReviewPanel({ complaint }: { complaint: SubmittedComplaint }) {
  const { data, t } = useCabinet();
  const documents = reviewDocuments(data, complaint);
  const reviewCase = data.cases.find((c) => c.documents.some((d) => d.id === documents[0]?.id));
  return (
    <section className="panel complaint-screen">
      <div className="panel-heading">
        <div className="inline"><h2>{t.review.reviewDocuments}</h2><span className="counter">{documents.length}</span></div>
      </div>
      {(!documents.length || !reviewCase) && <p className="complaint-loading">{t.review.emptyDocuments}</p>}
      {reviewCase && documents.map((d) => <ReviewDocLine key={d.id} item={{ c: reviewCase, d }} />)}
    </section>
  );
}

const requisites = (d: CabinetDocument, number: (n: string, date: string) => string, lang: "ru" | "kk") =>
  number(d.number, dateText(d.issuedOn ?? d.receivedAt ?? d.sentAt, lang));

/** Ответ на запрос комиссии или замечания к проекту решения: текст, файлы, подписание ЭЦП и отправка. */
export function ReviewRespondDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data } = useCabinet();
  const found = findDocument(data, id);
  if (!found || !found.c.complaintId) return null;
  return <RespondForm item={found} onClose={onClose} />;
}

function RespondForm({ item, onClose }: { item: Located; onClose: () => void }) {
  const { refresh, notify, t, lang } = useCabinet();
  const r = t.review;
  const [attemptId] = useState(newId);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const review = useReview(item);
  const { d } = item;
  const { isRequest, canAct, complaint } = review;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || !canAct) return;
    const form = new FormData(event.currentTarget);
    const text = String(form.get("text") ?? "").trim();
    const files = form.getAll("files").filter((f): f is File => f instanceof File && !!f.name);
    if (!text) return setError(isRequest ? r.answerRequired : r.remarksRequired);
    if (!filesFit(files)) return setError(t.filesInvalid);
    const body = new FormData();
    body.set("requestId", attemptId);
    body.set("text", text);
    for (const file of files) body.append("files", file, file.name);
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      await api.sendReply(d.id, body);
      onClose();
      notify(isRequest ? r.answerSent : r.remarksSent);
      refresh().catch((e: Error) => notify(e.message));
    } catch (e) {
      const failure = e as api.ApiError;
      const known: Record<string, string> = {
        remarks_expired: r.remarksExpired, review_closed: r.closedFinal, reply_exists: r.alreadySent,
      };
      setError(known[failure.code] ?? failure.message);
      // Срок истёк или ответ уже есть — строка документа должна показать это состояние
      if (failure.code in known) refresh().catch(() => undefined);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const sub = [
    complaint && t.complaint.complaintNumber(complaint.number),
    `${review.title} ${requisites(d, t.complaint.documentNumber, lang)}`,
  ].filter(Boolean).join(" · ");
  return (
    <Dialog className="response-modal" onClose={onClose}>
      <DialogHeader title={isRequest ? r.answer : r.sendRemarks} sub={sub} onClose={onClose} />
      <div className="response-body">
        {canAct ? (
          <form onSubmit={submit} noValidate>
            {review.due && <p className="reply-note">{review.due}</p>}
            {d.body?.trim() && (
              <div className="point-context review-source" role="group" aria-label={isRequest ? r.requestText : r.draftText}>
                <small>{isRequest ? r.requestText : r.draftText}</small>
                <p>{d.body}</p>
              </div>
            )}
            <label>
              <span>{isRequest ? r.answerBody : r.remarksBody}<b aria-hidden="true">*</b></span>
              <textarea name="text" rows={5} required maxLength={8000} disabled={busy} onChange={() => setError(null)} />
            </label>
            <label>
              <span>{r.attachments} <small>{t.attachmentsHint}</small></span>
              <input type="file" name="files" multiple disabled={busy} onChange={() => setError(null)} />
            </label>
            <div className="form-error" role="alert" hidden={!error}>{error}</div>
            <div className="actions">
              <small>{r.signNote}</small>
              <button className="button primary" type="submit" disabled={busy}>
                <Icon name="send" size={16} />{busy ? r.sending : r.signAndSend}
              </button>
            </div>
          </form>
        ) : (
          <p className={"reply-note returned"} role="status">{error ?? review.blocked}</p>
        )}
      </div>
    </Dialog>
  );
}

/** Просмотр направленного ответа на запрос или замечаний: текст, подписант, время, регистрация и файлы. */
export function ReviewReplyDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data } = useCabinet();
  const found = findDocument(data, id);
  if (!found) return null;
  return <ReplyView item={found} onClose={onClose} />;
}

function ReplyView({ item, onClose: close }: { item: Located; onClose: () => void }) {
  const { t, lang } = useCabinet();
  const r = t.review;
  const review = useReview(item);
  const { reply, complaint } = review;
  if (!reply) return null;
  const sub = [complaint && t.complaint.complaintNumber(complaint.number), `${review.title} № ${item.d.number}`]
    .filter(Boolean).join(" · ");
  return (
    <Dialog className="document-modal" onClose={close}>
      <DialogHeader title={review.replyTitle} sub={sub} onClose={close} />
      <div className="viewer-strip">
        <span><Icon name="calendar" size={15} /> {stampText(reply.at, lang)}</span>
        {reply.signed !== false && <span><Icon name="checkCircle" size={15} /> {r.signed}</span>}
      </div>
      <div className="pdf-pane complaint-print-area review-document-preview">
        <article className="complaint-paper">
          <h3>{review.replyTitle}</h3>
          <p className="complaint-paper-text">{reply.text}</p>
          <dl className="review-reply-facts">
            <div><dt>{r.signer}</dt><dd>{reply.actor}</dd></div>
            <div><dt>{r.signedAt}</dt><dd>{stampText(reply.at, lang)}</dd></div>
            <div><dt>{r.registrationNumber}</dt><dd>{reply.registrationNumber || "—"}</dd></div>
            <div><dt>{r.registeredOn}</dt><dd>{reply.registeredOn ? dateText(reply.registeredOn, lang) : "—"}</dd></div>
          </dl>
          {reply.attachments.length > 0 && (
            <>
              <p><strong>{r.attachments}:</strong></p>
              <ul className="reply-files">
                {reply.attachments.map((file) => (
                  <li key={file.id}>
                    <a href={api.attachmentUrl(file.id)} download={file.filename}>
                      <Icon name="download" size={14} /> {file.filename}
                    </a>
                  </li>
                ))}
              </ul>
            </>
          )}
        </article>
      </div>
    </Dialog>
  );
}
