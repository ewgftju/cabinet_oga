import {sources as TABS, sourceLabel, switchFor} from "../audit/TrainingPicker";
import { taskHeading, TaskIcon, taskText } from "../audit/NextStep";
import {current, nextTask, stateLabels, type AuditDoc,type AuditCase} from "../audit/domain";
import { Fragment } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Banner, ComplaintStatusTag, Empty, Status, Tag, type ComplaintStage } from "../components/common";
import {
  appealDue, appealStage, baseFilters, caseDocuments, isComplaintCase, reviewDocuments, reviewState, useCabinet,
} from "../context";
import { byStart, dateText, localDay, pendingCount, periodText } from "../format";
import { Icon, type IconName } from "../icons";
import type { CabinetDocument, ComplaintTarget, Inspection } from "../types";

function Stat(props: { icon: IconName; label: string; value: number; tone: string; picked?: boolean; onClick: () => void }) {
  return (
    <button type="button" className={"stat " + props.tone + (props.picked ? " picked" : "")} onClick={props.onClick}>
      <span className="stat-ico"><Icon name={props.icon} size={20} /></span>
      <span><small>{props.label}</small><b>{props.value}</b></span>
      <span className="stat-arrow"><Icon name="next" size={14} /></span>
    </button>
  );
}

const STAGES: ComplaintStage[] = ["draft", "filed", "reviewing", "finalReceived"];
/** Статусы обращений, где объект — не заявитель: в фильтре — только если такие обращения есть. */
const REQUEST_STAGES: ComplaintStage[] = ["awaitingReply", "replySent", "received"];

/** Строка «Моих жалоб»: черновик, поданная жалоба или обращение, зарегистрированное рабочим органом. */
interface ComplaintRow {
  id: string;
  /** Обжалуемый документ; у обращения, зарегистрированного рабочим органом, кабинет его не знает. */
  target?: ComplaintTarget;
  number?: string;
  /** Дата подачи; у черновика — последнего сохранения, у обращения рабочего органа — регистрации. */
  at: string;
  year: string;
  status: ComplaintStage;
  title: string;
  href: string;
  dueOn?: string | null;
  /** Входящие документы по рассмотрению: сама жалоба и ответы заявителя в них не входят. */
  documents: CabinetDocument[];
}

export function Registry() {
  const { data, complaints, catalog, filters, setFilters, t, lang, open } = useCabinet();
  const navigate = useNavigate();
  const k = t.complaint;
  const r = t.review;
  // Обращения в Апелляционную комиссию в общем реестре не показываются: они стоят в «Моих жалобах»
  const cases = data.cases.filter((c) => !isComplaintCase(c));
  const appeals = filters.source === "objections";
  const q = filters.q.toLocaleLowerCase("ru").trim();
  const filtered = cases
    .filter(
      (c) =>
        (filters.source === "all" || filters.source === c.source) &&
        (filters.year === "all" || c.start.startsWith(filters.year)) &&
        (filters.status === "all" || (filters.status === "open" ? c.status !== "closed" : c.status === filters.status)) &&
        (!q || (c.number+" "+c.title+" "+((c as AuditCase).check??"")).toLocaleLowerCase("ru").includes(q)),
    )
    .sort(byStart);

  const objections = cases.flatMap(c=>c.documents.map(doc=>({c,doc,a:current(doc as AuditDoc,"appeal")})))
    .filter(({a,c,doc})=>a&&(filters.year==="all"||a.at.startsWith(filters.year))
      &&(filters.status==="all"||filters.status===({delivered:"filed",partial:"filed",registered:"filed",draft:"draft",signed:"draft",sent:"reviewing",accepted:"finalReceived",returned:"draft",closed:"finalReceived"})[a.stage])
      &&(!q||(c.title+" "+c.number+" "+doc.number+" возражения").toLowerCase().includes(q)));
  const year = (at: string) => localDay(new Date(at)).slice(0, 4);
  const rows: ComplaintRow[] = [
    ...(complaints?.drafts ?? []).map((draft): ComplaintRow => ({
      id: draft.id, target: draft.target, at: draft.updatedAt, year: year(draft.updatedAt), status: "draft",
      title: k.draftTitle, href: `/checks/${draft.target.caseId}/complaint/${draft.target.documentId}`, documents: [],
    })),
    ...(complaints?.submitted ?? []).map((complaint): ComplaintRow => ({
      id: complaint.id, target: complaint.target, number: complaint.number, at: complaint.submittedAt,
      year: year(complaint.submittedAt), status: complaint.status, title: k.headings[complaint.target.kind],
      href: `/complaints/${complaint.id}`, dueOn: complaint.dueOn, documents: reviewDocuments(data, complaint),
    })),
    // Обращение зарегистрировал рабочий орган (подано не из кабинета): та же строка и та же карточка
    ...data.cases.filter((c) => isComplaintCase(c) && !c.complaintId).map((c): ComplaintRow => ({
      id: c.id, number: c.number, at: c.start, year: c.start.slice(0, 4), status: appealStage(c), title: c.title,
      href: `/checks/${c.id}`, dueOn: appealDue(c), documents: caseDocuments(c),
    })),
  ].sort((a, b) => b.at.localeCompare(a.at) || b.title.localeCompare(a.title));
  const shown = rows.filter((row) =>
    (filters.year === "all" || filters.year === row.year) &&
    (filters.status === "all" || filters.status === row.status) &&
    (!q || [row.title, row.number, row.target?.number, row.target?.title, row.target?.caseNumber]
      .some((value) => value?.toLocaleLowerCase(lang).includes(q))));

  const yearsOf = appeals
    ? [...cases.flatMap(c=>c.documents.map(d=>current(d as AuditDoc,"appeal")?.at.slice(0,4)??"")).filter(Boolean),...rows.map((row) => row.year)]
    : cases.map((c) => c.start.slice(0, 4));
  const years = [...new Set(yearsOf)].sort().reverse();
  const stageLabels: Record<ComplaintStage, string> = {
    draft: k.draft, filed: k.filed, reviewing: r.reviewing, finalReceived: r.finalReceived,
    awaitingReply: r.awaitingReply, replySent: r.replySent, received: r.documentReceived,
  };
  const set = (patch: Partial<typeof filters>) => setFilters({ ...filters, ...patch });

  function pickDirection(source: string) {
    if (source === filters.source || switchFor(source,data.profile.sector,"/checks")) return;
    const query = new URLSearchParams(location.search);
    if(source==='all')query.delete('source');else query.set('source',source);
    navigate({pathname:"/checks",search:query.toString()},{replace:true});
    // У жалоб свои годы и статусы: при переходе на вкладку и с неё эти фильтры сбрасываются
    set(source === "objections" || appeals ? { source, year: "all", status: "all" } : { source });
  }

  const reset = (
    <div className="empty-reset">
      <button type="button" className="button outline" onClick={() => setFilters({ ...baseFilters(), source: filters.source })}>
        {t.resetFilters}
      </button>
    </div>
  );

  return (
    <>
      <Banner />
      <section className="stats with-tasks" aria-label={t.summary}>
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
          value={data.cases.reduce((n, c) => n + pendingCount(c), 0)}
          tone="amber"
          onClick={() => navigate("/inbox?filter=pending")}
        />
        <Stat
          icon="reply"
          label={taskHeading(lang)}
          value={data.cases.reduce((n,c)=>n+c.documents.filter(d=>nextTask(c,d)).length,0)}
          tone="tasks"
          onClick={() => navigate("/inbox?filter=reply")}
        />
      </section>
      <section className="panel registry">
        <div className="panel-heading">
          <div className="inline">
            <h2>{appeals ? "Возражения и жалобы" : t.registry}</h2>
            <span className="counter">{appeals ? shown.length+objections.length : filtered.length}</span>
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
            <select aria-label={appeals ? r.appealYear : t.year} value={filters.year} onChange={(e) => set({ year: e.target.value })}>
              <option value="all">{t.allYears}</option>
              {years.map((y) => <option key={y}>{y}</option>)}
            </select>
            <Icon name="down" size={13} />
          </label>
          <label className="select-wrap">
            <Icon name="sliders" size={15} />
            <select aria-label={appeals ? r.appealStatus : t.status} value={filters.status} onChange={(e) => set({ status: e.target.value })}>
              <option value="all">{t.allStatuses}</option>
              {!appeals && <option value="open">{t.activeChecks}</option>}
              {appeals
                ? [...STAGES, ...REQUEST_STAGES.filter((stage) => rows.some((row) => row.status === stage))].map((stage) => <option key={stage} value={stage}>{stageLabels[stage]}</option>)
                : Object.entries(catalog.caseStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <Icon name="down" size={13} />
          </label>
        </div>
        <div className="direction-tabs" aria-label={t.direction}>
          {TABS.map((key) => (
            <button key={key} type="button" aria-pressed={filters.source === key} className={filters.source === key ? "on" : ""}
              onClick={() => pickDirection(key)}>
              {sourceLabel(key,t,catalog)}
            </button>
          ))}
        </div>
        {appeals && objections.map(({c,doc,a})=><div key={doc.id} className="audit-section audit-row">
          <div><strong>Возражения к аудиторскому отчёту № {doc.number}</strong>
            <p><Link to={"/checks/"+c.id+"?tab=outgoing"}>{c.number}</Link> · {dateText(a!.at,lang)} · {stateLabels[a!.stage]}</p>
          </div>
          <button className="button outline" onClick={()=>open({kind:"response",id:doc.id})}>Открыть возражения</button>
        </div>)}
        {appeals ? (
          shown.length ? <ComplaintTable rows={shown} /> : objections.length ? null
            : !complaints ? <Empty title={k.readError} detail={k.unavailableHint} />
            : rows.length ? <><Empty title={k.noMatches} detail={t.noMatchesHint} />{reset}</>
            : <Empty title={k.empty} detail={k.emptyHint} />
        ) : filtered.length === 0 ? (
          <>
            <Empty
              title={cases.length ? t.noMatches : t.noChecks}
              detail={cases.length ? t.noMatchesHint : t.noChecksHint}
            />
            {cases.length > 0 && reset}
          </>
        ) : <CaseTable cases={filtered} />}
      </section>
    </>
  );
}

/** «Мои жалобы»: обращение, срок рассмотрения, статус и входящие документы по рассмотрению. */
function ComplaintTable({ rows }: { rows: ComplaintRow[] }) {
  const { t, lang } = useCabinet();
  const navigate = useNavigate();
  const k = t.complaint;
  const r = t.review;
  const today = localDay();
  return (
    <div className="table-wrap">
      <table className="case-table complaint-table">
        <thead>
          <tr>
            <th>{r.appeal}</th><th>{r.reviewDeadline}</th><th>{t.colStatus}</th><th>{r.reviewDocuments}</th>
            <th><span className="sr">{t.open}</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const { documents } = row;
            const final = row.status === "finalReceived" || documents.some((d) => d.kind === "final-answer");
            const open = documents.map((d) => ({ d, state: reviewState(d, final, today) })).filter(({ state }) => state.canAct);
            const recommendation=documents.find(d=>d.kind==="recommendation"&&d.action?.pending&&!d.action.closed&&!d.executedOn);
            const requestPending = open.some(({ state }) => state.isRequest);
            const remarksDue = open.find(({ d, state }) => !state.isRequest && d.action?.deadline)?.d.action?.deadline;
            return (
              <Fragment key={row.id}>
                {(index === 0 || rows[index - 1].year !== row.year) && <tr className="year-row"><th colSpan={5}>{row.year}</th></tr>}
                <tr className="case-row" onClick={() => !window.getSelection()?.toString() && navigate(row.href)}>
                  <td>
                    <Link className="case-name" to={row.href} aria-label={row.status === "draft" ? `${row.title}. ${k.continueEditing}` : undefined}
                      onClick={(e) => e.stopPropagation()}>
                      {row.title}
                    </Link>
                    <small className="case-sub">
                      {row.number && <span>№ {row.number}</span>}
                      <span>{dateText(localDay(new Date(row.at)), lang)}</span>
                      {row.target && (
                        <Link className="case-ref" to={`/checks/${row.target.caseId}?document=${row.target.documentId}`}
                          onClick={(e) => e.stopPropagation()} title={row.target.title}>
                          {row.target.number}
                        </Link>
                      )}
                    </small>
                  </td>
                  <td className="complaint-deadline" data-label={r.reviewDeadline}>
                    {row.dueOn ? <time dateTime={row.dueOn}>{r.due(dateText(row.dueOn, lang))}</time> : "—"}
                  </td>
                  <td data-label={t.colStatus}><ComplaintStatusTag status={row.status} /></td>
                  <td data-label={r.reviewDocuments}>
                    <span className="doc-count"><Icon name="file" size={14} /> {documents.length}</span>
                    {recommendation && <small className="pending-text">{recommendation.rework?t.recommendation.revise:t.recommendation.respond}</small>}
                    {requestPending && <small className="pending-text">{r.requestPending}</small>}
                    {remarksDue && <small className="pending-text">{r.remarksDue(dateText(remarksDue, lang))}</small>}
                  </td>
                  <td className="row-go"><Icon name="next" size={15} /></td>
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function CaseTable({ cases }: { cases: Inspection[] }) {
  const { t, lang } = useCabinet();
  const navigate = useNavigate();
  return (
    <div className="table-wrap">
      <table className="case-table">
        <thead>
          <tr><th>{t.colEvent}</th><th>{t.colDirection}</th><th>{t.colStatus}</th><th>{t.colDocuments}</th><th><span className="sr">{t.open}</span></th></tr>
        </thead>
        <tbody>
          {cases.map((c, idx) => {
            const pending = pendingCount(c);
            const tasks=c.documents.map(d=>nextTask(c,d)).filter(x=>x!==undefined);
            const year = c.start.slice(0, 4);
            const group = idx === 0 || cases[idx - 1].start.slice(0, 4) !== year;
            return (
              <Fragment key={c.id}>
                {group && <tr className="year-row"><th colSpan={5}>{year}</th></tr>}
                <tr className="case-row" onClick={() => !window.getSelection()?.toString() && navigate("/checks/" + c.id)}>
                  <td>
                    <Link className="case-name" to={"/checks/" + c.id} onClick={(e) => e.stopPropagation()}>{c.title}</Link>
                    <small className="case-sub"><span>{c.number}</span><span>{periodText(c, lang)}</span>{(c as AuditCase).check&&<span>{(c as AuditCase).check}</span>}</small>
                  </td>
                  <td data-label={t.colDirection}><Tag source={c.source} /></td>
                  <td data-label={t.colStatus}><Status value={c.status} /></td>
                  <td data-label={t.colDocuments}>
                    <span className="doc-count"><Icon name="file" size={14} /> {c.documents.length}</span>
                    {pending ? <small className="pending-text">{t.pendingCount(pending)}</small>
                      : !tasks.length && <small className="read-text">{t.allRead}</small>}
                    {tasks.length>0 && (
                      <Link className="case-task-link" to={"/checks/"+c.id+"?filter=actions"} onClick={e=>e.stopPropagation()}
                        title={tasks.map(task=>taskText(task,lang)[1]).join(" · ")}>
                        <TaskIcon task={tasks[0]}/>
                        {tasks.length===1?taskText(tasks[0],lang)[0]:taskHeading(lang)+" · "+tasks.length}
                      </Link>
                    )}
                  </td>
                  <td className="row-go"><Icon name="next" size={15} /></td>
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
