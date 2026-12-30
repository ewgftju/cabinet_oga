import { useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import * as api from "../api";
import { caseDocuments, findComplaint, findDocument, isComplaintCase, isRecommendation, reviewState, useCabinet } from "../context";
import { dateText, filesFit, localDay, newId, sizeText, stampText } from "../format";
import { Icon } from "../icons";
import type { Attachment, CabinetDocument, Inspection, Located, SubmittedComplaint } from "../types";
import { Dialog, DialogHeader } from "./Dialog";
import { FilesField } from "./FilesField";
import { RecommendationLine } from "./Recommendations";
import { RichText, RichTextEditor } from "./RichText";

const hasFinal = (c: Inspection, complaint?: SubmittedComplaint) =>
  complaint?.status === "finalReceived" || c.documents.some((d) => d.kind === "final-answer");

/** Файлы карточками: название, размер и кнопка «Скачать» (замечание 17.12.2026). */
export function FileCards({ files, url }: { files: Attachment[]; url: (id: string) => string }) {
  const { t } = useCabinet();
  return (
    <ul className="file-cards">
      {files.map((file) => (
        <li key={file.id} className="file-card">
          <Icon name="attachment" size={18} />
          <span>{file.filename}<small>{sizeText(file.size)}</small></span>
          <a className="button outline" href={url(file.id)} download={file.filename} aria-label={`${t.download}: ${file.filename}`}>
            <Icon name="download" size={15} />{t.download}
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Приложения к документу комиссии (файлы к запросу). */
export function DocumentFiles({ files }: { files?: Attachment[] }) {
  return files?.length ? <FileCards files={files} url={api.documentAttachmentUrl} /> : null;
}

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
    /** Обращение в заголовке окна: жалоба из кабинета или обращение, зарегистрированное рабочим органом. */
    appeal: complaint ? t.complaint.complaintNumber(complaint.number) : `№ ${c.number}`,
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
  const { isRequest, reply, returned, expired, canAct, complaint } = review;
  const waiting = expired || (isRequest && canAct) || (!!returned && canAct);
  const stateLabel = reply ? (isRequest ? r.answerSent : r.remarksSent)
    : returned && canAct ? (isRequest ? r.answerReturned : r.remarksReturned)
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
        {showCase && (
          <Link className="case-ref" to={c.complaintId ? "/complaints/" + c.complaintId : "/checks/" + c.id}>
            {complaint ? `${t.complaint.complaintNumber(complaint.number)} · ${t.complaint.headings[complaint.target.kind]}`
              : `${c.number} · ${c.title}`}
          </Link>
        )}
        {!!d.attachments?.length && (
          <div className="doc-attachments">
            <small>{r.documentFiles}</small>
            <DocumentFiles files={d.attachments} />
          </div>
        )}
        {canAct && (
          <div className="reply-line">
            <button type="button" className="text-button reply-link" onClick={() => open({ kind: "reviewRespond", id: d.id })}>
              <Icon name="reply" size={14} />{isRequest ? r.answer : r.sendRemarks}
            </button>
            {review.due && <small className="pending-text">{review.due}</small>}
          </div>
        )}
        {canAct && returned?.reviewReason && (
          <div className="reply-line"><small className="pending-text">{r.returnedReason(returned.reviewReason)}</small></div>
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

/** «Документы по рассмотрению» карточки обращения; reviewCase нет — документы ещё не поступали. */
export function ReviewPanel({ reviewCase }: { reviewCase?: Inspection }) {
  const { t } = useCabinet();
  const documents = caseDocuments(reviewCase);
  return (
    <section className="panel complaint-screen">
      <div className="panel-heading">
        <div className="inline"><h2>{t.review.reviewDocuments}</h2><span className="counter">{documents.length}</span></div>
      </div>
      {!documents.length && <p className="complaint-loading">{t.review.emptyDocuments}</p>}
      {reviewCase && documents.map((d) => {
        const Line = isRecommendation(d) ? RecommendationLine : ReviewDocLine;
        return <Line key={d.id} item={{ c: reviewCase, d }} />;
      })}
    </section>
  );
}

const requisites = (d: CabinetDocument, number: (n: string, date: string) => string, lang: "ru" | "kk") =>
  number(d.number, dateText(d.issuedOn ?? d.receivedAt ?? d.sentAt, lang));

/** Ответ на запрос комиссии или замечания к проекту решения: текст, файлы, подписание ЭЦП и отправка. */
export function ReviewRespondDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data } = useCabinet();
  const found = findDocument(data, id);
  if (!found || !isComplaintCase(found.c)) return null;
  return <RespondForm item={found} onClose={onClose} />;
}

/** Руководитель объекта для подписи: из последнего ответа комиссии, иначе из жалобы, поданной из кабинета. */
function lastLeader(cases: Inspection[], complaint?: SubmittedComplaint) {
  const reply = cases.flatMap((c) => c.documents.flatMap((d) => d.replies)).filter((x) => x.leader)
    .sort((a, b) => b.at.localeCompare(a.at))[0];
  return { name: reply?.leader ?? complaint?.leader ?? "", position: reply?.leaderPosition ?? complaint?.leaderPosition ?? "" };
}

function RespondForm({ item, onClose }: { item: Located; onClose: () => void }) {
  const { data, refresh, notify, t, lang } = useCabinet();
  const r = t.review;
  const [attemptId] = useState(newId);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const review = useReview(item);
  const [leader, setLeader] = useState(() => lastLeader(data.cases, review.complaint));
  const { d } = item;
  const { isRequest, canAct } = review;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || !canAct) return;
    if (!text.trim()) return setError(isRequest ? r.answerRequired : r.remarksRequired);
    if (!leader.name.trim() || !leader.position.trim()) return setError(r.leaderRequired);
    if (!filesFit(files)) return setError(t.filesInvalid);
    const body = new FormData();
    body.set("requestId", attemptId);
    body.set("text", text.trim());
    body.set("leader", leader.name.trim());
    body.set("leaderPosition", leader.position.trim());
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

  const sub = `${review.appeal} · ${review.title} ${requisites(d, t.complaint.documentNumber, lang)}`;
  return (
    <Dialog className="response-modal" onClose={onClose}>
      <DialogHeader title={isRequest ? r.answer : r.sendRemarks} sub={sub} onClose={onClose} />
      <div className="response-body">
        {canAct ? (
          <form onSubmit={submit} noValidate>
            {review.due && <p className="reply-note">{review.due}</p>}
            {review.returned?.reviewReason && (
              <p className="reply-note returned" role="status">{r.returnedReason(review.returned.reviewReason)}</p>
            )}
            {d.body?.trim() && (
              <div className="point-context review-source" role="group" aria-label={isRequest ? r.requestText : r.draftText}>
                <small>{isRequest ? r.requestText : r.draftText}</small>
                <p>{d.body}</p>
              </div>
            )}
            {!!d.attachments?.length && (
              <div className="point-context review-source" role="group" aria-label={r.documentFiles}>
                <small>{r.documentFiles}</small>
                <DocumentFiles files={d.attachments} />
              </div>
            )}
            <div className="editor-field">
              <span>{isRequest ? r.answerBody : r.remarksBody}<b aria-hidden="true">*</b></span>
              <RichTextEditor value={text} rows={7} disabled={busy} ariaLabel={isRequest ? r.answerBody : r.remarksBody}
                onChange={(value) => { setText(value); setError(null); }} />
            </div>
            <div className="leader-fields">
              <label>
                <span>{r.leaderPosition}<b aria-hidden="true">*</b></span>
                <input value={leader.position} maxLength={200} disabled={busy}
                  onChange={(e) => { setLeader({ ...leader, position: e.target.value }); setError(null); }} />
              </label>
              <label>
                <span>{r.leader}<b aria-hidden="true">*</b></span>
                <input value={leader.name} maxLength={200} disabled={busy}
                  onChange={(e) => { setLeader({ ...leader, name: e.target.value }); setError(null); }} />
              </label>
            </div>
            <FilesField label={r.attachments} files={files} disabled={busy}
              onChange={(value) => { setFiles(value); setError(null); }} />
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
  const sub = `${review.appeal} · ${review.title} № ${item.d.number}`;
  const number = reply.registrationNumber || (review.isRequest ? "" : item.d.number);
  return (
    <Dialog className="document-modal" onClose={close}>
      <DialogHeader title={review.replyTitle} sub={sub} onClose={close} />
      <div className="viewer-strip">
        <span><Icon name="calendar" size={15} /> {stampText(reply.at, lang)}</span>
        {reply.signed !== false && <span><Icon name="checkCircle" size={15} /> {r.signed}</span>}
      </div>
      <div className="pdf-pane complaint-print-area review-document-preview">
        <article className="complaint-paper reply-paper">
          {/* Образцы заказчика 18.12.2026: дата и номер, адресат — ДАВГА, текст, должность и ФИО руководителя. Номер —
              ответа, присвоенный комиссией (до регистрации графа пуста), у замечаний — проекта решения */}
          <p className="reply-paper-requisites">
            <span>{dateText(reply.registeredOn ?? localDay(new Date(reply.at)), lang)}</span><span>№</span><span>{number}</span>
          </p>
          <p className="reply-paper-to">{r.addressee}</p>
          <div className="complaint-paper-text"><RichText text={reply.text} /></div>
          <footer className="complaint-paper-signature">
            <strong>{reply.leaderPosition || complaint?.leaderPosition || ""}</strong>
            <strong>{reply.leader || complaint?.leader || reply.actor}</strong>
            <p>
              <span className="reply-paper-stamp">{r.signedStamp(reply.actor, stampText(reply.at, lang))}</span>
            </p>
          </footer>
        </article>
        {reply.attachments.length > 0 && (
          <div className="reply-attachments">
            <small>{r.attachments}</small>
            <FileCards files={reply.attachments} url={api.attachmentUrl} />
          </div>
        )}
      </div>
    </Dialog>
  );
}
