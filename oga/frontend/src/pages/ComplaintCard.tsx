import type { KeyboardEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import * as api from "../api";
import { ComplaintStatusTag, Empty } from "../components/common";
import { ComplaintPreview } from "../components/ComplaintPaper";
import { ReviewPanel } from "../components/ReviewDocuments";
import { appealDue, appealStage, baseFilters, findComplaint, reviewCaseOf, useCabinet } from "../context";
import { dateText } from "../format";
import { Icon } from "../icons";
import type { Inspection } from "../types";

type Tab = "review" | "complaint";

/** Карточка направленной жалобы: /complaints/:complaintId. */
export function ComplaintCardPage() {
  const { complaintId } = useParams();
  return <ComplaintCard complaintId={complaintId ?? ""} />;
}

function BackToComplaints() {
  const { setFilters, t } = useCabinet();
  return (
    <div className="detail-top">
      <Link to="/checks" className="complaint-back text-button reply-link"
        onClick={() => setFilters({ ...baseFilters(), source: "objections" })}>
        <Icon name="back" size={14} />{t.complaint.backToComplaints}
      </Link>
    </div>
  );
}

/** Карточка обращения, которое зарегистрировал рабочий орган (подано не из кабинета): реквизиты обращения и документы
 *  по рассмотрению с теми же действиями, что у жалобы из кабинета. Подписанной жалобы в кабинете нет — вкладки нет. */
export function RegisteredAppealCard({ c }: { c: Inspection }) {
  const { lang, t } = useCabinet();
  const r = t.review;
  const due = appealDue(c);
  return (
    <div className="complaint-page">
      <div className="complaint-screen">
        <BackToComplaints />
        <section className="panel complaint-summary" aria-labelledby="complaint-details-title">
          <header className="panel-heading">
            <div>
              <p className="complaint-summary-number">№ {c.number}</p>
              <h2 id="complaint-details-title">{c.title}</h2>
            </div>
            <ComplaintStatusTag status={appealStage(c)} />
          </header>
          <dl className="facts">
            <div><dt>{r.registeredOn}</dt><dd>{dateText(c.start, lang)}</dd></div>
            {c.applicant && <div><dt>{r.reviewDeadline}</dt><dd>{due ? r.due(dateText(due, lang)) : "—"}</dd></div>}
          </dl>
        </section>
      </div>
      <ReviewPanel reviewCase={c} />
    </div>
  );
}

export function ComplaintCard({ complaintId }: { complaintId: string }) {
  const [params, setParams] = useSearchParams();
  const { data, complaints, lang, t } = useCabinet();
  const k = t.complaint;
  const r = t.review;
  if (!complaints) return <Empty title={k.readError} detail={k.unavailableHint} back />;
  const complaint = findComplaint(complaints, complaintId);
  if (!complaint) return <Empty title={k.missing} detail={k.unavailableHint} back />;
  const tab: Tab = params.get("tab") === "complaint" ? "complaint" : "review";
  const reviewCase = reviewCaseOf(data, complaint);
  const target = complaint.target;

  function select(next: Tab) {
    const query = new URLSearchParams(params);
    if (next === "complaint") query.set("tab", next);
    else query.delete("tab");
    setParams(query, { replace: true });
  }

  function tabKey(event: KeyboardEvent<HTMLElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next: Tab = event.key === "Home" ? "review" : event.key === "End" || tab === "review" ? "complaint" : "review";
    select(next);
    document.getElementById(`complaint-card-tab-${next}`)?.focus();
  }

  return (
    <div className="complaint-page">
      <div className="complaint-screen">
        <BackToComplaints />
        <section className="panel complaint-summary" aria-labelledby="complaint-details-title">
          <header className="panel-heading">
            <div>
              <p className="complaint-summary-number">№ {complaint.number}</p>
              <h2 id="complaint-details-title">{k.headings[target.kind]}</h2>
            </div>
            <ComplaintStatusTag status={complaint.status} />
          </header>
          <dl className="facts">
            <div>
              <dt>{k.document}</dt>
              <dd>
                {/* Открывается именно та версия, которая вошла в подписанный пакет */}
                <Link className="text-button reply-link complaint-target" to={`/checks/${target.caseId}?document=${target.documentId}`} title={target.title}>
                  <Icon name="file" size={15} />№ {target.number}
                </Link>
                <small className="case-sub">
                  {target.issuedOn && <span>{dateText(target.issuedOn, lang)}</span>}
                  <span>{target.caseNumber}</span>
                </small>
              </dd>
            </div>
            <div><dt>{k.filedOn}</dt><dd>{dateText(complaint.submittedAt, lang)}</dd></div>
            <div><dt>{r.registeredOn}</dt><dd>{complaint.registeredOn ? dateText(complaint.registeredOn, lang) : "—"}</dd></div>
            <div><dt>{r.reviewDeadline}</dt><dd>{complaint.dueOn ? r.due(dateText(complaint.dueOn, lang)) : "—"}</dd></div>
          </dl>
        </section>
      </div>
      <nav className="case-tabs complaint-card-tabs complaint-screen" role="tablist" aria-label={r.complaintSections} onKeyDown={tabKey}>
        <button id="complaint-card-tab-review" type="button" role="tab" aria-selected={tab === "review"} tabIndex={tab === "review" ? 0 : -1}
          aria-controls="complaint-card-review" onClick={() => select("review")}>
          {r.reviewDocuments} <span className="counter">{reviewCase?.documents.length ?? 0}</span>
        </button>
        <button id="complaint-card-tab-complaint" type="button" role="tab" aria-selected={tab === "complaint"}
          tabIndex={tab === "complaint" ? 0 : -1} aria-controls="complaint-card-complaint" onClick={() => select("complaint")}>
          {r.submittedComplaint}
        </button>
      </nav>
      <div id="complaint-card-review" role="tabpanel" aria-labelledby="complaint-card-tab-review" hidden={tab !== "review"}>
        {tab === "review" && <ReviewPanel reviewCase={reviewCase} />}
      </div>
      <div id="complaint-card-complaint" role="tabpanel" aria-labelledby="complaint-card-tab-complaint" hidden={tab !== "complaint"}>
        {tab === "complaint" && (
          <ComplaintPreview content={complaint} submitted={complaint} actions={
            <a className="button outline" href={api.complaintOriginalUrl(complaint.id, true)} download>
              <Icon name="download" size={16} />{k.downloadSigned}
            </a>
          } />
        )}
      </div>
    </div>
  );
}
