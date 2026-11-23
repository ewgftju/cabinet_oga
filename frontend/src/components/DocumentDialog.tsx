import { useEffect, useState } from "react";
import * as api from "../api";
import { canRespond, findDocument, useCabinet } from "../context";
import { stampText } from "../format";
import { Icon } from "../icons";
import { Dialog, DialogHeader } from "./Dialog";

const fileName = (caseNumber: string, number: string, version: number) =>
  `${caseNumber}_${number.replaceAll("/", "-")}_v${version}.pdf`;

export function DocumentDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, open, setReceipt, notify, t, lang } = useCabinet();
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
  const { c, d } = found;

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
      <DialogHeader title={d.title} sub={`${c.number} · № ${d.number} · ${t.version(d.version)}`} onClose={onClose} />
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
            <a className="button primary" href={url} target="_blank" rel="noopener">{t.openPdf}</a>
          </div>
        ) : (
          <iframe title={t.printTitle + " · " + d.title} src={url + "#view=FitH"} />
        )}
      </div>
      <div className="form-error" role="alert" hidden={!error}>{error}</div>
      <div className="doc-footer">
        {url && (
          <>
            {d.receipt ? (
              <span className="receipt done">
                <Icon name="checkCircle" size={18} />
                <span><b>{t.acknowledged}</b><small>{d.receipt.actor} · {stampText(d.receipt.at, lang)}</small></span>
              </span>
            ) : (
              <span className="receipt waiting"><Icon name="clock" size={17} />{t.waitingAck}</span>
            )}
            <div className="actions">
              {canRespond(found) && (
                <button type="button" className="button outline" onClick={() => open({ kind: "response", id: d.id })}>
                  <Icon name="reply" size={16} />
                  {d.action && (d.action.pending ? t.actionOpen[d.action.type] : t.actionDone[d.action.type])}
                  {d.replies.length ? ` (${d.replies.length})` : ""}
                </button>
              )}
              {!d.receipt && (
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
