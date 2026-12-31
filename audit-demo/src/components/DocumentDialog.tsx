import { RecommendationAction } from "./Recommendations";
import { StepStatus, TaskButton } from "../audit/NextStep";
import {requestTimeout,nextTask,current,mayRespond,type AuditCase} from "../audit/domain";
import type { AuditDoc } from "../audit/domain";
import { labelFor } from "../audit/Actions";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import * as api from "../api";
import { canRespond, findComplaint, findDocument, isComplaintCase, isRecommendation, needsReceipt, reviewState, useCabinet } from "../context";
import { localDay, stampText } from "../format";
import { Icon } from "../icons";
import { Dialog, DialogHeader } from "./Dialog";
import { DocumentFiles } from "./ReviewDocuments";

const fileName = (caseNumber: string, number: string, version: number) =>
  `${caseNumber}_${number.replaceAll("/", "-")}_v${version}.pdf`;

export function DocumentDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, complaints, open, setReceipt, refresh, notify, t, lang } = useCabinet();
  const found = findDocument(data, id);
  const [url, setUrl] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    let created: string | null = null;
    setUrl(null);
    setLoadError(null);
    api.pdf(id).then(
      (value) => {
        created = value;
        if (alive) setUrl(value);
        else URL.revokeObjectURL(value);
      },
      (e: Error) => alive && setLoadError(e.message),
    );
    return () => {
      alive = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [id, attempt]);

  if (!found) return null;
  const { c, d, latest } = found;
  const expired=requestTimeout(c,d);
  const task=nextTask(c,d);
  // Документ по рассмотрению обращения: ответ и замечания — в своём окне, окончательный ответ — только просмотр
  const review = isComplaintCase(c) && !isRecommendation(d)
    ? reviewState(d, findComplaint(complaints, c.complaintId)?.status === "finalReceived"
      || c.documents.some((doc) => doc.kind === "final-answer"), localDay())
    : null;

  async function acknowledge() {
    setBusy(true);
    setError(null);
    try {
      setReceipt(d.id, await api.acknowledge(d.id));
      await refresh();
      notify(t.ackDone);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog className="document-modal" onClose={onClose}>
      <DialogHeader title={d.rework ? t.recommendation.returnLetter("") : d.title} sub={`${c.number} · № ${d.number}${isRecommendation(d) ? "" : ` · ${t.version(d.version)}`}`} onClose={onClose} />
      <div className="viewer-strip">
        <span><Icon name="calendar" size={15} /> {t.sent(stampText(d.sentAt, lang))}</span>
        <div>
          {url && (
            <>
              <a href={url} target="_blank" rel="noopener"><Icon name="external" size={14} /><span>{t.newTab}</span></a>
              <a href={url} download={fileName(c.number, d.number, d.version)}>
                <Icon name="download" size={15} /><span>{t.downloadPdf}</span>
              </a>
            </>
          )}
        </div>
      </div>
      {isRecommendation(d) ? null : latest ? (
        <div className="version-strip superseded">
          <Icon name="info" size={15} />
          <span>{t.supersededVersion(latest.version)}</span>
          <button type="button" className="text-button" onClick={() => open({ kind: "document", id: latest.id })}>
            {t.openLatest}
          </button>
        </div>
      ) : d.previous?.length ? (
        <div className="version-strip">
          <span>{t.previousVersions}:</span>
          {d.previous.map((p) => (
            <button key={p.id} type="button" className="text-button" onClick={() => open({ kind: "document", id: p.id })}>
              {t.version(p.version)} · {stampText(p.sentAt, lang)}
            </button>
          ))}
        </div>
      ) : null}
      <div className="pdf-pane" aria-live="polite">
        {loadError ? (
          <div className="pdf-fallback">
            <p>{loadError}</p>
            <button type="button" className="button outline" onClick={() => setAttempt((n) => n + 1)}>{t.retryLoad}</button>
          </div>
        ) : !url ? (
          <div className="loading-print">{t.loadingPrint}</div>
        ) : navigator.pdfViewerEnabled === false || window.matchMedia("(max-width: 700px)").matches ? (
          <div className="audit-paper-scroll">
            <article className="audit-paper">
              <div>SAQ · {c.number} · Учебный документ</div>
              <h3>{c.issuer}</h3><h2>{d.title}</h2>
              <div style={{textAlign:"center"}}>№ {d.number} от {stampText(d.issuedOn??d.sentAt,lang).slice(0,10)} · {t.version(d.version)}</div>
              <p>Получатель — {data.profile.name}, {data.profile.idType==="iin"?"ИИН":"БИН"} {data.profile.id}</p>
              <p>{c.title}</p>{(c as AuditCase).check&&<p>{(c as AuditCase).check}</p>}
              <p>{(d as AuditDoc).detail}</p>
              {d.points.map((p,i)=><p key={p.id}>{i+1}. {p.text}. Срок до {(d.kind==="request"?d.action?.deadline:p.deadline)?.split("-").reverse().join(".")}.</p>)}
              <p>{(d as AuditDoc).basis}</p>
            </article>
          </div>
        ) : (
          <iframe title={t.printTitle + " · " + d.title} src={url + "#view=FitH"} />
        )}
      </div>
      {!!d.attachments?.length && (
        <div className="version-strip document-files-strip">
          <span>{c.source==="objections"?t.review.documentFiles:"Приложения к отчёту"}:</span>
          <DocumentFiles files={d.attachments} />
        </div>
      )}
      <div className="form-error" role="alert" hidden={!error}>{error}</div>
      <div className="doc-footer">
        {url && !latest && (
          <>
            {!isRecommendation(d) && !review && (d.receipt || !needsReceipt(found)) ? (
              <span className="receipt status-receipt"><span>
                <StepStatus item={found}/>
                {d.receipt && <small>{d.action && t.acknowledged+" · "}{d.receipt.actor} · {stampText(d.receipt.at, lang)}</small>}
              </span></span>
            ) : d.receipt ? (
              <span className="receipt done">
                <Icon name="checkCircle" size={18} />
                <span><b>{t.acknowledged}</b><small>{d.receipt.actor} · {stampText(d.receipt.at, lang)}</small></span>
              </span>
            ) : needsReceipt(found) ? (
              <span className="receipt waiting"><Icon name="clock" size={17} />{t.waitingAck}</span>
            ) : <span />}
            <div className="actions">
              {d.complaint?.available && <Link className="button outline" onClick={onClose} to={`/checks/${c.id}/complaint/${d.id}`}>
                {complaints?.drafts.some(x=>x.documentId===d.id)?t.complaint.continueEditing:t.complaint.action}
              </Link>}
              {isRecommendation(d) ? <RecommendationAction item={found}/> : expired?<span className="pending-text">{expired}</span>:review ? (
                <>
                  {review.canAct && (task==='commission'?<TaskButton item={found} task={task}/>:
                    <button type="button" className="button outline" onClick={() => open({ kind: "reviewRespond", id: d.id })}>
                      <Icon name="reply" size={16} />{review.isRequest ? t.review.answer : t.review.sendRemarks}
                    </button>
                  )}
                  {review.reply && (
                    <button type="button" className="button outline" onClick={() => open({ kind: "reviewReply", id: d.id })}>
                      <Icon name="file" size={16} />{review.isRequest ? t.review.requestReply : t.review.remarksReply}
                    </button>
                  )}
                </>
              ) : task ? <TaskButton item={found} task={task} onClose={onClose}/>
                : mayRespond(c,d) && canRespond(found) && d.action?.type === "points" ? (
                <Link className="button outline" to={`/checks/${c.id}?tab=execution`} onClick={onClose}>
                  <Icon name="reply" size={16} />
                  {labelFor(d)}
                </Link>
              ) : mayRespond(c,d) && canRespond(found) && (
                <button type="button" className="button outline" onClick={() => open({ kind: "response", id: d.id })}>
                  <Icon name="reply" size={16} />
                  {labelFor(d)}
                  {d.replies.length ? ` (${d.replies.length})` : ""}
                </button>
              )}
              {task!=='svaDraft'&&c.source==='sva'&&d.kind==='prescription'&&(c.status!=='closed'||current(d as AuditDoc,'respond'))&&(
                <button type="button" className="button outline" onClick={()=>open({kind:'response',id:d.id,taskKey:'respond'})}>
                  {current(d as AuditDoc,'respond')?'Открыть ответ на предписание':'Предоставить ответ'}
                </button>
              )}
              {needsReceipt(found) && (
                <button type="button" className="button primary" disabled={busy} onClick={acknowledge}>
                  <Icon name="check" size={16} />{d.kind==='instruction'&&!(c as AuditCase).cross&&lang==='ru'?'Подписать ознакомление':t.confirmAck}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
