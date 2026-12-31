import { Link, useSearchParams } from "react-router-dom";
import { Empty } from "../components/common";
import { isPending, needsReceipt, useCabinet } from "../context";
import { TrainingPicker, sources, sourceLabel, switchFor } from "../audit/TrainingPicker";
import { CaseDocument } from "./CaseDetail";
import type { Located } from "../types";

export function Inbox() {
  const { data, t, catalog, lang } = useCabinet();
  const [params,setParams] = useSearchParams();
  const direction=sources.find(s=>s===params.get("source"))??"all";
  const all: Located[] = data.cases
    .filter(c=>direction==="all"||c.source===direction)
    .flatMap((c) => c.documents.map((d) => ({ c, d })))
    .sort((a, b) => b.d.sentAt.localeCompare(a.d.sentAt) || b.d.version - a.d.version);
  const views = [
    { key: "all", label: t.filterAll, docs: all },
    { key: "pending", label: t.filterPending, docs: all.filter(needsReceipt) },
    { key: "acknowledged", label: t.filterRead, docs: all.filter(({ d }) => d.receipt) },
    { key: "reply", label: t.filterReply, docs: all.filter(isPending) },
  ];
  const current = views.find((view) => view.key === params.get("filter")) || views[0];
  const query=(source:string,filter:string)=>{
    const next=new URLSearchParams();
    if(source!=="all")next.set("source",source);
    if(filter!=="all")next.set("filter",filter);
    return next;
  };
  return (
    <section className="panel inbox-panel">
      <div className="panel-heading training-row">
        <div><h2>{data.profile.name}</h2><small>{data.profile.idType==="iin"?"ИИН":"БИН"} {data.profile.id}</small></div>
        <TrainingPicker inbox/>
      </div>
      <div className="direction-tabs" aria-label={t.direction}>
        {sources.map(s=><button type="button" key={s} className={s===direction?"on":""} aria-pressed={s===direction}
          onClick={()=>{if(!switchFor(s,data.profile.sector,"/inbox"))setParams(query(s,"all"))}}>
          {sourceLabel(s,t,catalog)}
        </button>)}
      </div>
      <nav className="inbox-filters" aria-label={t.inboxFilters}>
        {views.map((view) => (
          <Link key={view.key} to={{pathname:"/inbox",search:query(direction,view.key).toString()}}
            aria-current={view === current ? "page" : undefined}>
            {view.label} <span>{view.docs.length}</span>
          </Link>
        ))}
      </nav>
      {current.docs.length ? current.docs.map(({c,d}) => <CaseDocument key={d.id} c={c} d={d} showCase />)
        : current.key==="reply" ? <Empty title={lang==="kk"?"Қосымша әрекеттер қажет емес":"Дополнительных действий не требуется"} detail={t.filterEmptyHint}/>
        : all.length ? <Empty title={t.filterEmpty} detail={t.filterEmptyHint} />
        : <Empty title={t.inboxEmpty} detail={t.inboxEmptyHint} />}
    </section>
  );
}
