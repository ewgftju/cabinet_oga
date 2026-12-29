import { Link, useParams, useSearchParams } from "react-router-dom";
import { DocLine, Empty, Status, Tag } from "../components/common";
import { ExecutionSection } from "../components/ExecutionSection";
import { awaitingPoints, executionDocuments, isComplaintCase, useCabinet } from "../context";
import { pendingCount, periodText } from "../format";
import { Icon } from "../icons";
import type { CabinetDocument, Inspection } from "../types";
import { ComplaintCard, RegisteredAppealCard } from "./ComplaintCard";

const Fact = ({ label, value }: { label: string; value: string }) => (
  <div><dt>{label}</dt><dd>{value}</dd></div>
);

export function CaseDetail() {
  const { id } = useParams();
  const { data, catalog, t, lang } = useCabinet();
  const [params, setParams] = useSearchParams();
  const c = data.cases.find((item) => item.id === id);
  if (!c) return <Empty title={t.caseNotFound} detail={t.caseNotFoundHint} back />;
  // Дело рассмотрения жалобы открывается её карточкой (сюда ведут ссылки уведомлений о документах комиссии);
  // обращение, зарегистрированное рабочим органом, — такой же карточкой без подписанной жалобы
  if (c.complaintId) return <ComplaintCard complaintId={c.complaintId} />;
  if (isComplaintCase(c)) return <RegisteredAppealCard c={c} />;
  // В списке — только последняя версия каждого документа (прежние — в окне документа)
  const docs = [...c.documents].sort((a, b) => b.sentAt.localeCompare(a.sentAt) || b.version - a.version);
  const unread = pendingCount(c);
  const execution = executionDocuments(c);
  const waiting = awaitingPoints(c);
  const tab = execution.length && params.get("tab") === "execution" ? "execution" : "documents";
  const select = (next: "documents" | "execution") => {
    const query = new URLSearchParams(params);
    if (next === "execution") query.set("tab", "execution");
    else query.delete("tab");
    setParams(query, { replace: true });
  };
  return (
    <>
      <div className="detail-top"><Tag source={c.source} /><b>{c.number}</b><Status value={c.status} /></div>
      <div className="page-heading detail-heading">
        <div><h2>{c.title}</h2></div>
      </div>
      <dl className="facts">
        <Fact label={t.period} value={periodText(c, lang)} />
        <Fact label={t.issuer} value={c.issuer} />
        <Fact label={t.directionLabel} value={catalog.directions[c.source].name} />
        {c.category && <Fact label={t.subjectCategory} value={catalog.professions[c.category] || c.category} />}
      </dl>
      {execution.length > 0 && (
        <nav className="case-tabs" role="tablist" aria-label={t.caseSections}>
          <button type="button" role="tab" aria-selected={tab === "documents"} onClick={() => select("documents")}>
            {t.caseDocuments} <span className="counter">{docs.length}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === "execution"} onClick={() => select("execution")}>
            {t.execution}
            {waiting > 0 && <span className="counter attention">{waiting}</span>}
          </button>
        </nav>
      )}
      {tab === "execution" ? <ExecutionSection c={c} /> : (
        <section className="panel">
          <div className="panel-heading">
            <div className="inline"><h2>{t.caseDocuments}</h2><span className="counter">{docs.length}</span></div>
            {unread > 0 && <span className="pending-text">{t.pendingCount(unread)}</span>}
          </div>
          {docs.length ? docs.map((d) => <CaseDocument key={d.id} c={c} d={d} />)
            : <Empty title={t.noDocs} detail={t.noDocsHint} />}
        </section>
      )}
    </>
  );
}

/** Строка документа дела: у акта и предписания профконтроля — «Направить жалобу» и метки поданных жалоб. */
function CaseDocument({ c, d }: { c: Inspection; d: CabinetDocument }) {
  const { complaints, t } = useCabinet();
  const k = t.complaint;
  const versions = new Set([d.id, ...(d.previous ?? []).map((p) => p.id)]);
  const filed = (complaints?.submitted ?? []).filter(({ target }) => target.caseId === c.id && versions.has(target.documentId));
  // Черновик по этой версии открывает сохранённую форму, даже если новая подача уже недоступна
  const draft = complaints?.drafts.some((item) => item.target.documentId === d.id || item.documentId === d.id);
  const canComplain = !!d.complaint?.available || !!draft;
  return (
    <DocLine
      item={{ c, d }}
      badges={filed.map(({ id, number, target }) => (
        <Link key={id} to={`/complaints/${id}`} className="tag status active doc-complaint-badge">
          <span aria-hidden="true" />
          {k.documentFiled} · {number}
          {/* У жалобы на прежнюю версию — номер обжалованной версии */}
          {target.documentId !== d.id && ` · ${t.version(target.version)}`}
        </Link>
      ))}
      metadataAction={canComplain && (
        <Link to={`/checks/${c.id}/complaint/${d.id}`} className="text-button reply-link">
          <Icon name="file" size={14} />{k.action}
        </Link>
      )}
    />
  );
}
