import { Banner } from "../components/common";
import { useCabinet } from "../context";
import { idLabel } from "../format";

const Field = ({ label, value }: { label: string; value: string }) => (
  <div><dt>{label}</dt><dd>{value}</dd></div>
);

export function ProfilePage() {
  const { data, catalog, t, lang } = useCabinet();
  const p = data.profile;
  return (
    <>
      <div className="page-heading"><div><h1>{t.profile}</h1></div></div>
      <Banner />
      <section className="panel">
        <div className="panel-heading"><h2>{t.objectInfo}</h2></div>
        <dl className="profile-fields">
          <Field label={t.name} value={p.name} />
          <Field label={idLabel(p, lang)} value={p.id} />
          <Field label={t.sector} value={catalog.sectors[p.sector]} />
          {p.category && <Field label={t.profCategory} value={catalog.professions[p.category]} />}
          {p.region && <Field label={t.region} value={p.region} />}
          <Field label={t.representativeName} value={p.actor} />
          <Field label={t.availableDirections}
            value={p.directions.map((s) => catalog.directions[s].name).join(", ") || t.noDirections} />
        </dl>
      </section>
    </>
  );
}
