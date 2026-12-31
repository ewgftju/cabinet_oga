import { RecommendationReview } from "../audit/RecommendationReview";
import { taskHeading } from "../audit/NextStep";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { DocLine, Empty, Status, Tag } from "../components/common";
import { AuditExecution } from "../audit/Actions";
import { Timeline, ThirdParties, Outgoing } from "../audit/Sections";
import { current, nextTask, type AuditDoc, type AuditCase } from "../audit/domain";
import {ProfExecution} from "../audit/ProfExecution";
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
  if (isComplaintCase(c)) return <>
    <RegisteredAppealCard c={c} />
    {c.id==="ak-53" && c.documents.map(d=><RecommendationReview key={d.id} doc={d}/>)}
  </>;
  // В списке — только последняя версия каждого документа (прежние — в окне документа)
  const docs = [...c.documents].sort((a, b) => b.sentAt.localeCompare(a.sentAt) || b.version - a.version);
  const unread = pendingCount(c);
  const tasks=docs.filter(d=>nextTask(c,d));
  const onlyTasks=params.get("filter")==="actions";
  const visible=onlyTasks?tasks:docs;
  const execution = executionDocuments(c);
  const waiting=c.source==='prof'?awaitingPoints(c):execution.flatMap(d=>d.points.filter(p=>['draft','returned'].includes(current(d as AuditDoc,p.id)?.stage??'draft'))).length;
  const report=docs.some(d=>d.kind==='report');
  const tabs=[
    {id:'documents',label:t.caseDocuments,count:docs.length},
    ...(report||docs.some(d=>d.kind==='request'&&current(d as AuditDoc))?[{id:'outgoing',label:'Ответы и возражения',count:0}]:[]),
    ...(execution.length?[{id:'execution',label:t.execution,count:waiting}]:[]),
    ...(report?[{id:'parties',label:'Третьи лица',count:0}]:[]),
    {id:'history',label:'История',count:0},
  ];
  const tab=tabs.find(x=>x.id===params.get("tab"))?.id??'documents';
  const select=(next:string)=>setParams(next==='documents'?{}:{tab:next},{replace:true});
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
        {(c as AuditCase).check && <Fact label={lang==="kk"?"Тексеру түрі":"Вид проверки"} value={(c as AuditCase).check!} />}
        {c.category && <Fact label={t.subjectCategory} value={catalog.professions[c.category] || c.category} />}
      </dl>
      <nav className="case-tabs" role="tablist" aria-label={t.caseSections}>
        {tabs.map(x=><button type="button" key={x.id} role="tab" aria-selected={tab===x.id} onClick={()=>select(x.id)}>
          {x.label}{x.count>0&&<span className="counter">{x.count}</span>}
        </button>)}
      </nav>
      {tab==='execution'?(c.source==='prof'?<ProfExecution c={c}/>:<AuditExecution item={c}/>):tab==='parties'?<ThirdParties item={c}/>:
        tab==='outgoing'?<Outgoing item={c}/>:tab==='history'?<Timeline item={c}/>:(
        <section className="panel">
          <div className="panel-heading task-heading">
            <div className="inline"><h2>{t.caseDocuments}</h2><span className="counter">{docs.length}</span></div>
            <div className="task-filters">
              {unread > 0 && <span className="pending-text">{t.pendingCount(unread)}</span>}
              {(tasks.length>0 || onlyTasks) && <button type="button" className="task-filter" aria-pressed={onlyTasks}
                onClick={()=>setParams(onlyTasks?{}:{filter:"actions"},{replace:true})}>
                {taskHeading(lang)} <b>{tasks.length}</b>
                {onlyTasks && <span>{lang==="kk"?"Барлығын көрсету":"Показать все"}</span>}
              </button>}
            </div>
          </div>
          {visible.length ? visible.map((d) => <CaseDocument key={d.id} c={c} d={d} />)
            : onlyTasks ? <div className="task-empty" role="status">
                {lang==="kk"?"Қосымша әрекеттер қажет емес":"Дополнительных действий не требуется"}
                <button type="button" className="text-button" onClick={()=>select("documents")}>
                  {lang==="kk"?"Барлық құжаттар":"Все документы"}
                </button>
              </div>
            : <Empty title={t.noDocs} detail={t.noDocsHint} />}
        </section>
      )}
    </>
  );
}

/** Строка документа дела: у акта и предписания профконтроля — «Направить жалобу» и метки поданных жалоб. */
export function CaseDocument({ c, d, showCase }: { c: Inspection; d: CabinetDocument; showCase?:boolean }) {
  const { complaints, t } = useCabinet();
  const k = t.complaint;
  const versions = new Set([d.id, ...(d.previous ?? []).map((p) => p.id)]);
  const filed = (complaints?.submitted ?? []).filter(({ target }) => target.caseId === c.id && versions.has(target.documentId));
  // Черновик по этой версии открывает сохранённую форму, даже если новая подача уже недоступна
  const draft = complaints?.drafts.some((item) => item.target.documentId === d.id || item.documentId === d.id);
  const canComplain = !!d.complaint?.available || !!draft;
  return (
    <DocLine
      item={{ c, d }} showCase={showCase}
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
          <Icon name="file" size={14} />{draft?k.continueEditing:k.action}
        </Link>
      )}
    />
  );
}
