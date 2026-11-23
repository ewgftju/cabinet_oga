import { Link, useParams } from "react-router-dom";
import { DocLine, Empty, Status, Tag } from "../components/common";
import { useCabinet } from "../context";
import { pendingCount, periodText } from "../format";
import { Icon } from "../icons";

const Fact = ({ label, value }: { label: string; value: string }) => (
  <div><dt>{label}</dt><dd>{value}</dd></div>
);

export function CaseDetail() {
  const { id } = useParams();
  const { data, catalog, t, lang } = useCabinet();
  const c = data.cases.find((item) => item.id === id);
  if (!c) return <Empty title={t.caseNotFound} detail={t.caseNotFoundHint} back />;
  const docs = [...c.documents].sort((a, b) => b.sentAt.localeCompare(a.sentAt) || b.version - a.version);
  const unread = pendingCount(c);
  return (
    <>
      <Link className="back" to="/checks"><Icon name="back" size={14} /> {t.backToChecks}</Link>
      <div className="detail-top"><Tag source={c.source} /><b>{c.number}</b><Status value={c.status} /></div>
      <div className="page-heading detail-heading">
        <div><h1>{c.title}</h1><p>{data.profile.name}</p></div>
      </div>
      <dl className="facts">
        <Fact label={t.period} value={periodText(c, lang)} />
        <Fact label={t.issuer} value={c.issuer} />
        <Fact label={t.directionLabel} value={catalog.directions[c.source].name} />
        {c.category && <Fact label={t.subjectCategory} value={catalog.professions[c.category] || c.category} />}
      </dl>
      <section className="panel">
        <div className="panel-heading">
          <div className="inline"><h2>{t.caseDocuments}</h2><span className="counter">{docs.length}</span></div>
          {unread > 0 && <span className="pending-text">{t.pendingCount(unread)}</span>}
        </div>
        {docs.length ? docs.map((d) => <DocLine key={d.id} item={{ c, d }} />)
          : <Empty title={t.noDocs} detail={t.noDocsHint} />}
      </section>
    </>
  );
}
