import { Fragment } from "react";
import { useNavigate } from "react-router-dom";
import { Banner, Empty, Status, Tag, useDirections } from "../components/common";
import { baseFilters, useCabinet } from "../context";
import { byStart, pendingCount, periodText } from "../format";
import { Icon, type IconName } from "../icons";

function Stat(props: { icon: IconName; label: string; value: number; tone: string; picked?: boolean; onClick: () => void }) {
  return (
    <button type="button" className={"stat " + props.tone + (props.picked ? " picked" : "")} onClick={props.onClick}>
      <span className="stat-ico"><Icon name={props.icon} size={20} /></span>
      <span><small>{props.label}</small><b>{props.value}</b></span>
      <span className="stat-arrow"><Icon name="next" size={14} /></span>
    </button>
  );
}

export function Registry() {
  const { data, catalog, filters, setFilters, t, lang } = useCabinet();
  const navigate = useNavigate();
  const directions = useDirections();
  const cases = data.cases;
  const q = filters.q.toLocaleLowerCase("ru").trim();
  const filtered = cases
    .filter(
      (c) =>
        (filters.source === "all" || filters.source === c.source) &&
        (filters.year === "all" || c.start.startsWith(filters.year)) &&
        (filters.status === "all" || (filters.status === "open" ? c.status !== "closed" : c.status === filters.status)) &&
        (!q || (c.number + " " + c.title).toLocaleLowerCase("ru").includes(q)),
    )
    .sort(byStart);
  const years = [...new Set(cases.map((c) => c.start.slice(0, 4)))].sort().reverse();
  const set = (patch: Partial<typeof filters>) => setFilters({ ...filters, ...patch });

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>{t.checks}</h1>
          <p>{t.checksLead}</p>
        </div>
      </div>
      <Banner />
      <section className="stats" aria-label={t.summary}>
        <Stat icon="folders" label={t.totalChecks} value={cases.length} tone="blue" onClick={() => setFilters(baseFilters())} />
        <Stat
          icon="active"
          label={t.activeChecks}
          value={cases.filter((c) => c.status !== "closed").length}
          tone="teal"
          picked={filters.status === "open"}
          onClick={() => setFilters({ ...baseFilters(), status: "open" })}
        />
        <Stat
          icon="inbox"
          label={t.pendingDocs}
          value={cases.reduce((n, c) => n + pendingCount(c), 0)}
          tone="amber"
          onClick={() => navigate("/inbox?filter=pending")}
        />
      </section>
      <section className="panel registry">
        <div className="panel-heading">
          <div className="inline">
            <h2>{t.registry}</h2>
            <span className="counter">{filtered.length}</span>
          </div>
        </div>
        <div className="filters">
          <label className="search">
            <Icon name="search" size={17} />
            <input
              type="search"
              autoComplete="off"
              aria-label={t.search}
              placeholder={t.search}
              value={filters.q}
              onChange={(e) => set({ q: e.target.value })}
            />
          </label>
          <label className="select-wrap">
            <Icon name="calendar" size={15} />
            <select aria-label={t.year} value={filters.year} onChange={(e) => set({ year: e.target.value })}>
              <option value="all">{t.allYears}</option>
              {years.map((y) => <option key={y}>{y}</option>)}
            </select>
            <Icon name="down" size={13} />
          </label>
          <label className="select-wrap">
            <Icon name="sliders" size={15} />
            <select aria-label={t.status} value={filters.status} onChange={(e) => set({ status: e.target.value })}>
              <option value="all">{t.allStatuses}</option>
              <option value="open">{t.activeChecks}</option>
              {Object.entries(catalog.caseStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <Icon name="down" size={13} />
          </label>
        </div>
        <div className="direction-tabs" aria-label={t.direction}>
          {["all", ...directions].map((k) => (
            <button key={k} type="button" aria-pressed={filters.source === k} className={filters.source === k ? "on" : ""}
              onClick={() => set({ source: k })}>
              {k === "all" ? t.allDirections : k === "prof" ? t.profShort : k === "objections"
                ? catalog.directions.objections.name : catalog.directions[k as "vga"].short}
            </button>
          ))}
        </div>
        {filtered.length === 0 ? (
          <>
            <Empty
              title={cases.length ? t.noMatches : t.noChecks}
              detail={cases.length ? t.noMatchesHint : t.noChecksHint}
            />
            {cases.length > 0 && (
              <div className="empty-reset">
                <button type="button" className="button outline" onClick={() => setFilters(baseFilters())}>{t.resetFilters}</button>
              </div>
            )}
          </>
        ) : (
          <div className="table-wrap">
            <table className="case-table">
              <thead>
                <tr><th>{t.colEvent}</th><th>{t.colDirection}</th><th>{t.colStatus}</th><th>{t.colDocuments}</th><th><span className="sr">{t.open}</span></th></tr>
              </thead>
              <tbody>
                {filtered.map((c, idx) => {
                  const pending = pendingCount(c);
                  const year = c.start.slice(0, 4);
                  const group = idx === 0 || filtered[idx - 1].start.slice(0, 4) !== year;
                  return (
                    <Fragment key={c.id}>
                      {group && <tr className="year-row"><th colSpan={5}>{year}</th></tr>}
                      <tr className="case-row" onClick={() => !window.getSelection()?.toString() && navigate("/checks/" + c.id)}>
                        <td>
                          <a className="case-name" href={"/checks/" + c.id}
                            onClick={(e) => { e.preventDefault(); e.stopPropagation(); navigate("/checks/" + c.id); }}>
                            {c.title}
                          </a>
                          <small className="case-sub"><span>{c.number}</span><span>{periodText(c, lang)}</span></small>
                        </td>
                        <td data-label={t.colDirection}><Tag source={c.source} /></td>
                        <td data-label={t.colStatus}><Status value={c.status} /></td>
                        <td data-label={t.colDocuments}>
                          <span className="doc-count"><Icon name="file" size={14} /> {c.documents.length}</span>
                          {pending ? <small className="pending-text">{t.pendingCount(pending)}</small>
                            : <small className="read-text">{t.allRead}</small>}
                        </td>
                        <td className="row-go"><Icon name="next" size={15} /></td>
                      </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
