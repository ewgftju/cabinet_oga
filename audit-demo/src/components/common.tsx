import {mayRespond,directRequest,requestTimeout} from "../audit/domain";
import { labelFor,statusFor } from "../audit/Actions";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { canRespond, isComplaintCase, useCabinet } from "../context";
import { dateText, idLabel } from "../format";
import { Icon } from "../icons";
import type { AppealStatus, CaseStatus, Direction, Located } from "../types";
import { ReviewDocLine } from "./ReviewDocuments";

export function Tag({ source }: { source: Direction }) {
  const { catalog } = useCabinet();
  return <span className={"tag direction " + source}><span />{catalog.directions[source].short}</span>;
}

export function Status({ value }: { value: CaseStatus }) {
  const { catalog } = useCabinet();
  return <span className={"tag status " + value}><span />{catalog.caseStatuses[value]}</span>;
}

export type ComplaintStage = "draft" | AppealStatus;

const stageTone: Record<ComplaintStage, string> = { draft: "execution", filed: "active", reviewing: "execution", finalReceived: "active",
  awaitingReply: "execution", replySent: "active", received: "active" };

/** Общий статус обращения: черновик, направлена, на рассмотрении, получен окончательный ответ. */
export function ComplaintStatusTag({ status }: { status: ComplaintStage }) {
  const { t } = useCabinet();
  const labels: Record<ComplaintStage, string> = {
    draft: t.complaint.draft, filed: t.complaint.filed, reviewing: t.review.reviewing, finalReceived: t.review.finalReceived,
    awaitingReply: t.review.awaitingReply, replySent: t.review.replySent, received: t.review.documentReceived,
  };
  return <span className={`tag status complaint-status ${stageTone[status]}`}><span />{labels[status]}</span>;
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

/** Строка документа. `badges` — метки рядом с названием (поданные жалобы), `metadataAction` — действие
 *  во второй строке после номера, даты и версии («Направить жалобу»). */
export function DocLine({ item, showCase = false, badges, metadataAction }:
  { item: Located; showCase?: boolean; badges?: ReactNode; metadataAction?: ReactNode }) {
  const { open, t, lang } = useCabinet();
  const { c, d } = item;
  // Документы по рассмотрению жалобы показываются со своими действиями и ведут в карточку жалобы
  if (isComplaintCase(c)) return <ReviewDocLine item={item} showCase={showCase} />;
  const versioned = d.version > 1 || !!d.previous?.length;
  const action = canRespond(item) ? d.action : null;
  const label = action && labelFor(d);
  const expired=requestTimeout(c,d);
  return (
    <article className="doc-line">
      <span className="pdf-mark" aria-hidden="true">PDF</span>
      <div className="doc-text">
        <div className="doc-heading">
          <button type="button" className="text-button doc-name" onClick={() => open({ kind: "document", id: d.id })}>
            {d.title}
          </button>
          {badges}
        </div>
        <div className="minor">
          <span>№ {d.number}</span>
          <span>{dateText(d.issuedOn ?? d.sentAt, lang)}</span>
          {versioned && <span>{t.version(d.version)}</span>}
          {metadataAction}
        </div>
        {showCase && <Link className="case-ref" to={"/checks/" + c.id}>{c.number} · {c.title}</Link>}
        {expired&&<div className="reply-line"><small className="pending-text">{expired}</small></div>}
        {action && mayRespond(c,d) && (!expired||statusFor(d)) && (
          <div className="reply-line">
            {/* Ответы по пунктам предписания — в разделе «Исполнение» дела, остальные действия — в окне ответа */}
            {action.type === "points" ? (
              <Link className="text-button reply-link" to={`/checks/${c.id}?tab=execution`}>
                <Icon name="reply" size={14} />{label}
              </Link>
            ) : (
              <button type="button" className="text-button reply-link" onClick={() => open({ kind: "response", id: d.id })}>
                <Icon name="reply" size={14} />{expired?"Просмотреть черновик":label}
              </button>
            )}
            {statusFor(d) && <small>{statusFor(d)}</small>}
            {!expired && action.pending && action.deadline && (
              <small className="pending-text">{t.answerBy(dateText(action.deadline, lang))}</small>
            )}
            {action.pending && d.replies.at(-1)?.status === "returned" && (
              <small className="returned-chip">{t.returnedChip}</small>
            )}
          </div>
        )}
      </div>
      <div className={"doc-state " + (d.receipt || (directRequest(c,d)&&!action?.pending) ? "done" : "waiting")}>
        <Icon name={d.receipt || (directRequest(c,d)&&!action?.pending) ? "checkCircle" : "clock"} size={15} />
        <span>{expired?'Срок истёк':directRequest(c,d) ? statusFor(d)||'Ожидает ответа' : d.receipt ? t.acknowledged : t.awaiting}</span>
      </div>
    </article>
  );
}
