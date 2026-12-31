/** Учебные обращения, поступившие от рабочего органа. Существующие возражения по отчётам
 * остаются в деле аудита. Реальных запросов к АК и к сервису подписания здесь нет. */
import type { AuditCase, AuditDoc, State } from './domain';
import type { Attachment, Reply } from '../types';

const daysOff = new Set<string>([
  "2024-01-01",
  "2024-01-02",
  "2024-01-07",
  "2024-03-08",
  "2024-03-21",
  "2024-03-22",
  "2024-03-23",
  "2024-03-25",
  "2024-05-01",
  "2024-05-07",
  "2024-05-09",
  "2024-06-16",
  "2024-07-06",
  "2024-07-08",
  "2024-08-30",
  "2024-10-25",
  "2024-12-16",
  "2025-01-01",
  "2025-01-02",
  "2025-01-07",
  "2025-03-08",
  "2025-03-10",
  "2025-03-21",
  "2025-03-22",
  "2025-03-23",
  "2025-03-24",
  "2025-03-25",
  "2025-05-01",
  "2025-05-07",
  "2025-05-09",
  "2025-06-06",
  "2025-07-06",
  "2025-07-07",
  "2025-08-30",
  "2025-09-01",
  "2025-10-25",
  "2025-10-27",
  "2025-12-16",
  "2026-01-01",
  "2026-01-02",
  "2026-01-07",
  "2026-03-08",
  "2026-03-09",
  "2026-03-21",
  "2026-03-22",
  "2026-03-23",
  "2026-03-24",
  "2026-03-25",
  "2026-05-01",
  "2026-05-07",
  "2026-05-09",
  "2026-05-11",
  "2026-05-27",
  "2026-07-06",
  "2026-08-30",
  "2026-08-31",
  "2026-10-25",
  "2026-10-26",
  "2026-12-16",
  "2027-01-01",
  "2027-01-02",
  "2027-01-04",
  "2027-01-07",
  "2027-03-08",
  "2027-03-21",
  "2027-03-22",
  "2027-03-23",
  "2027-03-24",
  "2027-05-01",
  "2027-05-03",
  "2027-05-07",
  "2027-05-09",
  "2027-05-10",
  "2027-05-16",
  "2027-07-06",
  "2027-08-30",
  "2027-10-25",
  "2027-12-16"
]);

// Аналог nth_working_day(..., 2) из ОГА. Расчёт начинается в день поступления.
export function dueOn(start: string, count = 2) {
  const d = new Date(start+'T00:00:00Z');
  for (;;) {
    const iso = d.toISOString().slice(0,10);
    if (d.getUTCDay() % 6 && !daysOff.has(iso) && --count === 0) return iso;
    d.setUTCDate(d.getUTCDate()+1);
  }
}
export function saveFile(s: State, f: File): Attachment {
  const id = crypto.randomUUID();
  (s.files ??= {})[id] = f;
  return {id, filename:f.name, size:f.size};
}
export function append(s: State,c: AuditCase,at: string,day: string,kind: string,title: string,body: string) {
  const request=kind==='commission-request', final=kind==='final-answer';
  const d: AuditDoc={
    id:c.id+'-'+kind,sourceId:kind,kind,title,number:c.number+'/'+(c.documents.length+1),
    version:1,receivedAt:at,sentAt:at,issuedOn:day,body,detail:body,basis:'Рабочий орган Апелляционной комиссии',
    history:{},points:[],receipt:null,replies:[],
    action:final?null:{type:'reply',allowRefusal:false,options:[],pending:true,deadline:dueOn(day,request?5:2)},
  };
  if(request&&!c.complaintId)d.attachments=[saveFile(s,new File(['\uFEFFУчебный перечень к запросу № '+d.number+'\n1. Реквизиты акта приёмки.\n2. Дата и объём поставки.'], 'Перечень сведений.txt',{type:'text/plain;charset=utf-8'}))];
  c.documents.push(d);
  s.feed.unshift({id:crypto.randomUUID(),title:'Поступил документ',message:c.number+' · '+title,sender:c.issuer,
    target_url:'/checks/'+c.id+'?document='+d.id,created_at:at,is_read:false,event_type:'document'});
  return d;
}

export function attachRegisters(s:State){
  for(const c of s.cases){
    if(c.source!=='sva'&&c.source!=='vga')continue;
    for (const d of c.documents.filter(d=>d.kind==='report'&&!d.attachments?.length)){
      const text=['Учебное приложение к отчёту № '+d.number,...c.issues.map((x,i)=>(i+1)+'. '+x)].join('\n');
      d.attachments=[saveFile(s,new File(['\uFEFF'+text],'Реестр нарушений.txt',{type:'text/plain;charset=utf-8'}))];
    }
  }
}
export function provision(s: State, at: string, day: string){
  attachRegisters(s);
  for(const applicant of [true,false]){
    const id=applicant?'ak-51':'ak-52';
    if (s.cases.some(c=>c.id===id))continue;
    const c:AuditCase={
      id,applicant,number:applicant?'АК-2026-051':'АК-2026-052',
      title:applicant?'Обращение по результатам проверки поставки оборудования':'Запрос о подтверждении поставки по договору № 14',
      issuer:'Апелляционная комиссия',source:'objections',start:day,end:applicant?dueOn(day,15):null,status:'active',category:null,
      documents:[],parties:[],issues:[],cross:false,
    };
    s.cases.push(c);
    append(s,c,at,day,'commission-request','Запрос Апелляционной комиссии',applicant?
      'Уточните дату приёмки оборудования и укажите реквизиты подтверждающего акта. Перечень сведений приложен.':
      'В рамках рассмотрения обращения другой организации подтвердите сведения о поставке по договору № 14.');
  }
}

export interface CommissionAnswer {
  requestId:string; text:string; leader:string; position:string; files:File[]; result?:string; kept?:string[];
}
export function answerCommission(s:State,id:string,input:CommissionAnswer,at:string,day:string) {
  const c=s.cases.find(c=>c.source==='objections'&&c.documents.some(d=>d.id===id));
  const d=c?.documents.find(d=>d.id===id&&!d.hidden);
  if(!c||!d||!d.action||!['commission-request','draft-decision','recommendation'].includes(d.kind))throw Error('Документ комиссии недоступен.');
  if(!input.requestId.trim())throw Error('Не указан идентификатор ответа.');
  const repeat=d.replies.find(r=>r.id===input.requestId);
  if(repeat)return {id:repeat.id};
  const execution=d.kind==='recommendation';
  if(c.status==='closed'||d.action.closed||d.executedOn||(!execution&&c.documents.some(doc=>doc.kind==='final-answer'))||
    c.documents.some(doc=>doc.sourceId===d.sourceId&&doc.version>d.version))throw Error('Рассмотрение завершено.');
  if(d.kind==='draft-decision'&&d.action.deadline&&day>d.action.deadline)throw Error('Срок представления замечаний истёк.');
  if(d.replies.length&&d.replies.at(-1)?.status!=='returned')throw Error('Ответ уже направлен.');
  if(!input.text.trim()||!input.leader.trim()||!input.position.trim())throw Error('Заполните текст, ФИО и должность руководителя.');
  if(input.files.length>10||input.files.some(f=>!f.size||f.size>8*1024**2)||input.files.reduce((n,f)=>n+f.size,0)>25*1024**2)
    throw Error('Приложите до 10 непустых файлов по 8 МБ, всего до 25 МБ.');
  let kept:Attachment[]=[];
  if(execution){
    if(!input.result||!Object.hasOwn(executionResults.ru,input.result))throw Error('Выберите результат исполнения.');
    const prior=c.documents.filter(doc=>doc.sourceId===d.sourceId&&doc.version<=d.version)
      .flatMap(doc=>doc.replies).at(-1);
    kept=[...new Set(input.kept)].map(id=>{
      const file=prior?.attachments.find(x=>x.id===id);
      if(!file||!s.files?.[id])throw Error('Вложение недоступно для этого исполнения.');
      return file;
    });
    if(kept.length+input.files.length>10||input.files.some(f=>f.size>2*1024**2||!/[.](pdf|png|jpe?g|docx?|xlsx?|txt)$/i.test(f.name)))
      throw Error('Приложите до 10 файлов по 2 МБ в допустимом формате.');
  }
  const reply:Reply={id:input.requestId,type:'reply',decision:'answer',text:input.text.trim(),at,reviewedAt:at,reviewReason:null,
    actor:s.profile.actor,completed:null,pointId:null,leader:input.leader.trim(),leaderPosition:input.position.trim(),
    executionResult:execution?input.result:null,
    signed:true,status:'accepted',attachments:[...kept,...input.files.map(f=>saveFile(s,f))],registeredOn:day,
    registrationNumber:d.number+'-О'};
  d.action.pending=false;
  d.replies.push(reply);
  if(c.applicant&&!execution){
    if(d.kind==='commission-request'){
      append(s,c,at,day,'draft-decision','Проект решения',c.complaintId?'Доводы заявителя рассмотрены. Предлагается уточнить вывод по обжалуемому пункту. При наличии замечаний направьте их в установленный срок.':'Предлагается учесть пояснения по дате поставки. При наличии замечаний направьте их в установленный срок.');
    }else{
      append(s,c,at,day,'final-answer','Окончательный ответ',c.complaintId?'Рассмотрение жалобы завершено. Доводы заявителя учтены частично. Результат направлен в профконтроль.':'Замечания рассмотрены. Сведения о приёмке оборудования учтены при принятии решения.');
      c.status='closed';c.end=day;
      const filing=s.complaints?.submitted.find(x=>x.id===c.complaintId);
      if(filing)filing.status='finalReceived';
    }
  }
  return {id:reply.id};
}

export const executionResults={
  "ru": {
    "quality_control": "Признано соответствующим замечаниям/не соответствующим стандартам государственного аудита по итогу контроля качества второго уровня.",
    "recheck": "Осуществляется перепроверка.",
    "disciplinary": "Дисциплинарная ответственность и иные меры реагирования.",
    "training": "Техническая учеба.",
    "legislation": "Изменения в НПА.",
    "other": "Другое"
  },
  "kk": {
    "quality_control": "Екінші деңгейдегі сапаны бақылау қорытындысы бойынша ескертулерге сәйкес/мемлекеттік аудит стандарттарына сәйкес емес деп танылды.",
    "recheck": "Қайта тексеру жүргізілуде.",
    "disciplinary": "Тәртіптік жауапкершілік және өзге де ден қою шаралары.",
    "training": "Техникалық оқу.",
    "legislation": "НҚА-ға өзгерістер.",
    "other": "Басқа"
  }
};

// Isolated demonstration of the recommendation route. It never changes an audit or a complaint.
export function provisionRecommendation(s:State,at:string,day:string){
  if(s.cases.some(c=>c.id==='ak-53'))return;
  const c:AuditCase={id:'ak-53',number:'АК-2026-053',title:'Рекомендация по результатам рассмотрения обращения',
    source:'objections',issuer:'ДАВГА',start:day,end:null,applicant:false,category:null,status:'active',
    documents:[],cross:false,parties:[],issues:[]};
  s.cases.push(c);
  const d=append(s,c,at,day,'recommendation','Рекомендация','Провести техническую учёбу по оформлению актов приёмки и сообщить о принятых мерах.');
  d.basis='ДАВГА · учебный пример';
  d.action!.deadline=dueOn(day,10);
}

export function reviewRecommendation(s:State,id:string,at:string,day:string){
  const c=s.cases.find(x=>x.id==='ak-53');
  const d=c?.documents.at(-1);
  if(!c||!d||d.id!==id||d.kind!=='recommendation'||!d.action||d.action.pending||d.action.closed||!d.replies.length)
    throw Error('Обновите карточку рекомендации.');
  d.action.closed=true;
  if(d.rework){
    d.executedOn=day;
    c.status='closed';
    c.end=day;
  }else{
    const reason='Уточните дату обучения и укажите номер протокола.';
    c.documents.push({...d,id:d.id+'-2',number:d.number+'-В1',version:2,rework:true,body:reason,detail:reason,
      receivedAt:at,sentAt:at,issuedOn:day,replies:[],action:{...d.action,pending:true,closed:false,deadline:dueOn(day,15)}});
  }
  const latest=c.documents.at(-1)!;
  s.feed.unshift({id:crypto.randomUUID(),sender:c.issuer,title:d.rework?'Исполнение принято':'Исполнение возвращено на доработку',
    message:d.rework?c.number:latest.detail,target_url:'/checks/'+c.id+'?document='+latest.id,
    created_at:at,is_read:false,event_type:'document'});
}
