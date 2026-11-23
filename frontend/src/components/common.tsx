import { Link } from "react-router-dom";
import { allDirections, canRespond, useCabinet } from "../context";
import { dateText, idLabel } from "../format";
import { Icon } from "../icons";
import type { CaseStatus, Direction, Located } from "../types";

export function Tag({ source }: { source: Direction }) {
  const { catalog } = useCabinet();
  return <span className={"tag direction " + source}><span />{catalog.directions[source].short}</span>;
}

export function Status({ value }: { value: CaseStatus }) {
  const { catalog } = useCabinet();
  return <span className={"tag status " + value}><span />{catalog.caseStatuses[value]}</span>;
}

export function Empty({ title, detail, back = false }: { title: string; detail: string; back?: boolean }) {
  const { t } = useCabinet();
  return (
    <div className="empty">
      <span><Icon name="folders" size={30} /></span>
      <h3>{title}</h3>
      <p>{detail}</p>
      {back && <Link className="button outline" to="/checks">{t.checks}</Link>}
    </div>
  );
}

export function Banner() {
  const { data, catalog, t, lang } = useCabinet();
  const p = data.profile;
  return (
    <section className="identity">
      <div className="identity-mark"><Icon name={p.idType === "iin" ? "person" : "city"} size={30} /></div>
      <div className="identity-body">
        <div className="sector">
          {catalog.sectors[p.sector]}
          {p.category ? " · " + (p.category === "ОЦ" ? t.appraiser : p.category) : ""}
        </div>
        <h2>{p.name}</h2>
        <div className="identity-meta">
          <span>{idLabel(p, lang)} {p.id}</span>
          {p.region && <span><Icon name="pin" size={13} />{p.region}</span>}
        </div>
      </div>
      <Link className="identity-link" to="/profile" aria-label={t.openProfile} title={t.profile}>
        <Icon name="arrow" size={19} />
      </Link>
    </section>
  );
}

export function DocLine({ item, showCase = false }: { item: Located; showCase?: boolean }) {
  const { open, t, lang } = useCabinet();
  const { c, d } = item;
  const versioned = d.version > 1 || c.documents.some((x) => x.sourceId === d.sourceId && x.id !== d.id);
  return (
    <article className="doc-line">
      <span className="pdf-mark" aria-hidden="true">PDF</span>
      <div className="doc-text">
        <button type="button" className="text-button doc-name" onClick={() => open({ kind: "document", id: d.id })}>
          {d.title}
        </button>
        <div className="minor">
          <span>№ {d.number}</span>
          <span>{dateText(d.sentAt, lang)}</span>
          {versioned && <span>{t.version(d.version)}</span>}
        </div>
        {showCase && <Link className="case-ref" to={"/checks/" + c.id}>{c.number} · {c.title}</Link>}
        {canRespond(item) && d.action && (
          <span className="reply-line">
            <button type="button" className="text-button reply-link" onClick={() => open({ kind: "response", id: d.id })}>
              <Icon name="reply" size={14} />
              {d.action.pending ? t.actionOpen[d.action.type] : t.actionDone[d.action.type]}
            </button>
            {d.action.pending && d.action.deadline && (
              <small className="pending-text">{t.answerBy(dateText(d.action.deadline, lang))}</small>
            )}
            {d.action.pending && d.replies.at(-1)?.status === "returned" && (
              <small className="returned-chip">{t.returnedChip}</small>
            )}
          </span>
        )}
      </div>
      <div className={"doc-state " + (d.receipt ? "done" : "waiting")}>
        <Icon name={d.receipt ? "checkCircle" : "clock"} size={15} />
        <span>{d.receipt ? t.acknowledged : t.awaiting}</span>
      </div>
      <button type="button" className="button outline" onClick={() => open({ kind: "document", id: d.id })}>
        {d.receipt ? t.openPdf : t.familiarize}
      </button>
    </article>
  );
}

export function useDirections() {
  const { data } = useCabinet();
  return allDirections(data);
}
