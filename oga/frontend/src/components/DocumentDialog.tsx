import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import * as api from "../api";
import { canRespond, findComplaint, findDocument, isComplaintCase, isRecommendation, needsReceipt, reviewState, useCabinet } from "../context";
import { localDay, stampText } from "../format";
import { Icon } from "../icons";
import { Dialog, DialogHeader } from "./Dialog";
import { RecommendationAction } from "./Recommendations";
import { DocumentFiles } from "./ReviewDocuments";

const fileName = (caseNumber: string, number: string, version: number) =>
  `${caseNumber}_${number.replaceAll("/", "-")}_v${version}.pdf`;

export function DocumentDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, complaints, open, setReceipt, notify, t, lang } = useCabinet();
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
      {/* Письмо о возврате не заменяет рекомендацию — предупреждения о новой версии нет */}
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
        ) : navigator.pdfViewerEnabled === false ? (
          <div className="pdf-fallback">
            <Icon name="file" size={34} />
            <p>{t.printReady}</p>
          </div>
        ) : (
          <iframe title={t.printTitle + " · " + d.title} src={url + "#view=FitH"} />
        )}
      </div>
      {!!d.attachments?.length && (
        <div className="version-strip document-files-strip">
          <span>{t.review.documentFiles}:</span>
          <DocumentFiles files={d.attachments} />
        </div>
      )}
      <div className="form-error" role="alert" hidden={!error}>{error}</div>
      <div className="doc-footer">
        {url && !latest && (
          <>
            {d.receipt ? (
              <span className="receipt done">
                <Icon name="checkCircle" size={18} />
                <span><b>{t.acknowledged}</b><small>{d.receipt.actor} · {stampText(d.receipt.at, lang)}</small></span>
              </span>
            ) : needsReceipt(found) ? (
              <span className="receipt waiting"><Icon name="clock" size={17} />{t.waitingAck}</span>
            ) : <span />}
            <div className="actions">
              {isRecommendation(d) ? <RecommendationAction item={found} /> : review ? (
                <>
                  {review.canAct && (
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
              ) : canRespond(found) && d.action?.type === "points" ? (
                <Link className="button outline" to={`/checks/${c.id}?tab=execution`} onClick={onClose}>
                  <Icon name="reply" size={16} />
                  {d.action.pending ? t.actionOpen[d.action.type] : t.actionDone[d.action.type]}
                </Link>
              ) : canRespond(found) && (
                <button type="button" className="button outline" onClick={() => open({ kind: "response", id: d.id })}>
                  <Icon name="reply" size={16} />
                  {d.action && (d.action.pending ? t.actionOpen[d.action.type] : t.actionDone[d.action.type])}
                  {d.replies.length ? ` (${d.replies.length})` : ""}
                </button>
              )}
              {needsReceipt(found) && (
                <button type="button" className="button primary" disabled={busy} onClick={acknowledge}>
                  <Icon name="check" size={16} />{t.confirmAck}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
