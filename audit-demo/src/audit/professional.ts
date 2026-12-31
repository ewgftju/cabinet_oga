import type {ComplaintDraft,ComplaintPayload,ComplaintTarget,SubmittedComplaint,Reply} from '../types';
import {actionable,addLog,files,notify,now,pointProgress,today,uid,type AuditCase,type AuditDoc,type State} from './domain.ts';
import {append,dueOn,saveFile} from './commission.ts';

function order(s:State,id:string){
  const {c,d}=actionable(s,id);
  if(c.source!=='prof'||d.kind!=='prescription'||!d.receipt||d.action?.type!=='points'||d.action.closed)
    throw Error('Запрос доступен после ознакомления с действующим предписанием профконтроля.');
  const replies=c.documents.filter(v=>v.sourceId===d.sourceId).flatMap(v=>v.replies);
  return {c,d,replies};
}
export function sendPoint(s:State,id:string,body:FormData){
  const {c,d,replies}=order(s,id);
  const field=(name:string)=>String(body.get(name)??'').trim();
  const pointId=field('pointId'),pointAction=field('pointAction'),requestId=field('requestId');
  const p=d.points.find(p=>p.id===pointId);
  if(!p||!requestId||!['remove_point','extend_deadline'].includes(pointAction))throw Error('Выберите пункт и действие.');
  const duplicate=replies.find(r=>r.id===requestId);
  if(duplicate){
    if(duplicate.pointId!==pointId||duplicate.pointAction!==pointAction)throw Error('Идентификатор уже использован.');
    return {id:duplicate.id};
  }
  const progress=pointProgress(replies,pointId);
  if(progress.state==='accepted'||progress.state==='submitted')throw Error('Пункт снят с контроля или запрос находится на рассмотрении.');
  const requested=field('requestedDeadline'),text=field('text');
  const extend=pointAction==='extend_deadline';
  if(!extend&&!text)throw Error('Укажите основание снятия пункта с контроля.');
  if(extend){
    const date=new Date(requested+'T00:00:00Z');
    const due=progress.approvedDeadline && progress.approvedDeadline>p.deadline?progress.approvedDeadline:p.deadline;
    if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==requested||requested<=due)
      throw Error('Выберите дату позже действующего срока пункта.');
  }
  const attached=body.getAll('files').filter((v):v is File=>v instanceof File);
  files(attached);
  const r:Reply={id:requestId,at:now(),type:'points',actor:s.profile.actor,completed:null,decision:null,
    pointId,pointAction:extend?'extend_deadline':'remove_point',text:extend?'':text,requestedDeadline:extend?requested:null,
    attachments:attached.map(f=>saveFile(s,f)),status:'submitted',reviewedAt:null,reviewReason:null};
  d.replies.push(r);
  addLog(s,c,'Пункт '+(d.points.indexOf(p)+1)+' · направлен запрос на '+(extend?'продление срока':'снятие с контроля'),d);
  return {id:r.id};
}

// Only the simulator supplies a decision. Sending a request alone cannot close a point.
export function reviewPoints(s:State,id:string){
  const {c,d,replies}=order(s,id);
  const pending=replies.filter(r=>r.status==='submitted');
  if(!pending.length)throw Error('Нет запросов на рассмотрении.');
  const at=now();
  let changed=false;
  for(const r of pending){
    const n=d.points.findIndex(p=>p.id===r.pointId);
    const returned=c.id==='prof-opi' && n===0 && !replies.some(x=>x.pointId===r.pointId&&x.status==='returned');
    r.status=returned?'returned':'accepted';r.reviewedAt=at;
    r.reviewReason=returned?'Уточните реквизиты финансовой отчётности и приложите подтверждение.':null;
    const extend=r.pointAction==='extend_deadline';
    changed ||= !returned && extend;
    const message='Пункт '+(n+1)+' · '+(returned?'запрос возвращён на доработку':extend?'срок продлён':'снят с контроля');
    addLog(s,c,message,d,c.issuer,at);
    notify(s,c,d,message,at);
  }
  if(changed){
    const version=d.version+1;
    const points=d.points.map(p=>({...p,deadline:pointProgress(replies,p.id).approvedDeadline??p.deadline}));
    const next:AuditDoc={...d,id:c.id+'-prescription-'+version,version,points,sentAt:at,receivedAt:at,replies:[],
      action:{...d.action!,deadline:points.map(p=>p.deadline).sort().at(-1)!,pending:true},
      complaint:structuredClone(d.complaint),basis:'Уточнён срок исполнения. Сохранена отметка об ознакомлении, переданная профконтролем.'};
    // Keep an in-progress draft tied to the current revision of the same points.
    for(const draft of s.complaints?.drafts??[])if(draft.documentId===d.id){
      draft.documentId=next.id;draft.target.documentId=next.id;draft.target.version=version;draft.revision++;
    }
    c.documents.push(next);
    addLog(s,c,'Поступила новая версия предписания с уточнённым сроком',next,c.issuer,at);
    notify(s,c,next,'Срок исполнения обновлён',at);
  }else if(d.points.every(p=>pointProgress(replies,p.id).state==='accepted')){
    d.action!.pending=false;
    d.action!.closed=true;
  }
}

export function filing(s:State,id:string,data:ComplaintPayload,uploads:Map<string,File[]>,submit:false):ComplaintDraft;
export function filing(s:State,id:string,data:ComplaintPayload,uploads:Map<string,File[]>,submit:true):SubmittedComplaint;
export function filing(s:State,id:string,data:ComplaintPayload,uploads:Map<string,File[]>,submit:boolean){
  const {c,d}=actionable(s,id);
  const info=d.complaint;
  if(c.source!=='prof'||(d.kind!=='result-act'&&d.kind!=='prescription')||!d.receipt||!info?.deadline||today()>info.deadline)
    throw Error('Подача жалобы на эту версию недоступна.');
  const list=s.complaints??={drafts:[],submitted:[]};
  if(list.submitted.some(x=>x.id===data.id))throw Error('Жалоба уже направлена.');
  const old=list.drafts.find(x=>x.documentId===id);
  if(!data.id||(old&&old.id!==data.id)||(old?.revision??0)!==data.revision)throw Error('Черновик изменён. Откройте его повторно.');
  const target:ComplaintTarget={caseId:c.id,caseNumber:c.number,documentId:id,version:d.version,kind:d.kind,title:d.title,
    number:d.number,issuedOn:d.issuedOn!,issuer:c.issuer,deadline:info.deadline,relatedAct:info.relatedAct};
  const grounds=data.grounds.map(g=>{
    const kept=g.keep.map(key=>{
      const a=old?.grounds.find(x=>x.id===g.id)?.files.find(a=>a.id===key);
      if(!a||!s.files?.[a.id])throw Error('Приложение недоступно.');
      return a;
    });
    const added=uploads.get(g.id)??[];
    files(added);
    return {id:g.id,pointId:g.pointId,circumstances:g.circumstances,files:[...kept,...added.map(f=>saveFile(s,f))]};
  });
  const at=now(),day=today(at);
  if(submit&&(!data.postalAddress.trim()||!data.leader.trim()||!data.leaderPosition.trim()||!grounds.length||
      grounds.some(g=>!g.files.length||!g.circumstances.trim()||!info.points.some(p=>p.id===g.pointId))||
      new Set(grounds.map(g=>g.pointId)).size!==grounds.length))throw Error('Укажите заявителя, обжалуемые пункты, доводы и подтверждения.');
  list.drafts=list.drafts.filter(x=>x.documentId!==id);
  if(!submit){
    const draft={...data,documentId:id,revision:data.revision+1,updatedAt:at,grounds,target};
    list.drafts.unshift(draft);
    addLog(s,c,'Сохранён черновик жалобы',d);
    return draft;
  }
  const reviewCaseId='review-'+uid(),number='Ж-'+day.slice(0,4)+'-'+String(list.submitted.length+1).padStart(3,'0');
  const complaint:SubmittedComplaint={id:data.id,lang:data.lang,target,postalAddress:data.postalAddress,leader:data.leader,
    leaderPosition:data.leaderPosition,other:data.other,applicant:{id:s.profile.id,idType:s.profile.idType,name:s.profile.name},
    grounds:grounds.map(g=>({circumstances:g.circumstances,point:info.points.find(p=>p.id===g.pointId)!,attachments:g.files})),
    number,submittedAt:at,registeredOn:day,dueOn:dueOn(day,15),status:'reviewing',reviewCaseId,signature:{actor:data.leader,at}};
  list.submitted.unshift(complaint);
  addLog(s,c,'Подписана и направлена жалоба № '+number,d);
  const review:AuditCase={id:reviewCaseId,complaintId:data.id,source:'objections',number,title:'Рассмотрение жалобы № '+number,
    issuer:'Апелляционная комиссия',start:day,end:complaint.dueOn,category:c.category,status:'active',applicant:true,
    documents:[],cross:false,issues:[],parties:[]};
  s.cases.push(review);
  append(s,review,at,day,'commission-request','Запрос Апелляционной комиссии',
    'Уточните доводы по документу № '+d.number+' и укажите реквизиты подтверждающих материалов.');
  return complaint;
}
