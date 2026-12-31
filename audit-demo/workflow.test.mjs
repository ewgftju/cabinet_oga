import {test} from "node:test";
import assert from "node:assert/strict";
import {acknowledge,seed,blank,lookup,current,dispatch,recordParty,today,upgradeAudits,requestTimeout,nextTask,openPoints} from "./src/audit/domain.ts";
import {provision,answerCommission,dueOn,provisionRecommendation,reviewRecommendation} from "./src/audit/commission.ts";
const file=new File(["test"],"file.pdf",{type:"application/pdf"});
function scenario(id="vga-38"){
 const s=seed(), c=s.cases.find(x=>x.id===id);
 const doc=kind=>c.documents.filter(d=>d.kind===kind&&!d.hidden).at(-1);
 const ack=d=>acknowledge(s,d.id);
 const act=(d,key,task,p={},expected=current(d,key)?.id)=>dispatch(s,d.id,key,task,{...blank(),...p},expected);
 return {s,c,doc,ack,act};
}
for(const id of ["vga-42","sva-41"])test(id+" — до ознакомления доступно только поручение",()=>{
 const {c,doc,s,ack}=scenario(id);
 assert.equal(c.documents.filter(x=>!x.hidden).length,1);
 assert.throws(()=>lookup(s,c.documents.find(d=>d.kind==="request").id));
 const a=ack(doc("instruction"));assert.deepEqual(ack(doc("instruction")),a);
 assert.equal(c.documents.filter(x=>!x.hidden).length,3);
 assert.equal(s.log.filter(x=>x.caseId===c.id&&x.label.includes("Подтверждено")).length,1);
});
test("Устаревшая редакция и закрытое дело доступны только для чтения",()=>{
 const {c,ack}=scenario();assert.throws(()=>ack(c.documents.find(x=>x.kind==="request")));
 const closed=scenario("sva-19");assert.throws(()=>closed.ack(closed.doc("report")));
});
test("Решение по отчёту однократно, отказ фиксирует аудитор",()=>{
 const {ack,act,doc}=scenario(),r=doc("report");
 assert.throws(()=>act(r,"reply","sign",{choice:"sign"}));
 ack(r);
 assert.throws(()=>act(r,"reply","sign",{choice:"refuse"}));
 assert.throws(()=>act(r,"reply","sign",{choice:"object",text:"  "}));
 act(r,"reply","sign",{choice:"sign"});assert.equal(current(r,"appeal"),undefined);
 assert.throws(()=>act(r,"reply","sign",{choice:"object",text:"Обоснование"}));
});
test("Проект возражений, проверка, подпись, отправка в АК и входящее решение",()=>{
 const {ack,act,doc}=scenario(),r=doc("report");ack(r);
 act(r,"reply","sign",{choice:"object",text:"Довод"});assert.equal(current(r,"appeal").stage,"draft");
 assert.throws(()=>act(r,"appeal","send"));
 act(r,"appeal","sign",{points:["0"],text:"Поставка подтверждена"});
 assert.throws(()=>act(r,"appeal","draft"));act(r,"appeal","send",{text:"Подмена"});
 assert.equal(current(r,"appeal").text,"Поставка подтверждена");
 assert.equal(doc("result"),undefined);act(r,"appeal","review");assert.equal(doc("result").receipt,null);
});
test("По каждому пункту требуется файл или мотивированный отказ",()=>{
 const {ack,act,doc}=scenario(),r=doc("request");ack(r);
 const rows=r.points.map(p=>({...p,files:[file],note:""}));rows[1].refused=true;rows[1].files=[];
 assert.throws(()=>act(r,"reply","send",{rows}));rows[1].note="Нет полномочий";
 act(r,"reply","send",{rows});assert.throws(()=>act(r,"reply","send",{rows}));act(r,"reply","review");
 assert.equal(current(r).stage,"partial");
 assert.deepEqual(current(r).rows.map(x=>x.outcome),["Сведения приняты","Отказ зафиксирован"]);
 assert.match(doc("obstruction").detail,/Нет полномочий/);
});
test("Новое требование относится только к недостающему пункту",()=>{
 const {ack,act,doc}=scenario("sva-37"),r=doc("request");
 const fill=d=>{ack(d);act(d,"reply","send",{rows:d.points.map(p=>({...p,files:[file],note:""}))});act(d,"reply","review")};
 fill(r);assert.equal(current(r).stage,"returned");const next=doc("request");
 assert.notEqual(next.sourceId,r.sourceId);assert.equal(next.points.length,1);
 fill(next);assert.equal(current(next).stage,"accepted");assert.equal(doc("request"),next);
});
test("Один ответ о мерах на дело. Возврат сохраняет подписанную версию",()=>{
 const {ack,act,doc}=scenario("sva-37"),r=doc("conclusion");ack(r);ack(doc("prescription"));
 assert.throws(()=>act(doc("prescription"),"measures","sign",{text:"Вторая форма"}));
 for(const value of ["Справка","Приказ № 1"]){
   act(r,"measures","sign",{text:value});act(r,"measures","send");act(r,"measures","review");
 }
 assert.equal(r.history.measures[0].stage,"returned");assert.ok(r.history.measures[0].reason);
 assert.equal(current(r,"measures").stage,"accepted");assert.equal(current(r,"measures").version,2);
});
test("Снятие с контроля происходит только по решению источника и по одному пункту",()=>{
 const {ack,act,doc}=scenario(),r=doc("prescription");ack(r);
 const key=r.points[0].id, data={text:"Исполнено",rows:[{id:key,date:today(),files:[]}]};
 assert.throws(()=>act(r,key,"send",data));act(r,key,"send",{...data,files:[file]});
 assert.equal(current(r,key).stage,"sent");act(r,key,"review");
 assert.equal(current(r,key).stage,"closed");assert.equal(current(r,r.points[1].id),undefined);
 assert.throws(()=>act(r,key,"send",{...data,files:[file]}));
});
test("Третьи лица связаны с актуальным отчётом и пунктами реестра",()=>{
 const {s,c,doc,ack}=scenario(),r=doc("report");
 const notice={name:"ТОО",bin:"",date:today(),ids:["0"],files:[file]};
 const none=()=>recordParty(s,r.id,"none",notice,"Не затронуты");
 assert.throws(none);ack(r);assert.throws(()=>recordParty(s,r.id,"add",{...notice,bin:"1"},""));
 recordParty(s,r.id,"add",notice,"");assert.throws(none);
 const row=c.parties[0];assert.throws(()=>recordParty(s,r.id,"position",row,"Согласны"));
 recordParty(s,r.id,"receipt",row,"");recordParty(s,r.id,"position",row,"Согласны");assert.equal(row.reply.text,"Согласны");
});
test("Встречные акты ВГА различаются по действиям и не создают возражение к основному отчёту",()=>{
 const {doc,ack,act}=scenario("vga-29");
 assert.equal(doc("inspection").action,null);assert.equal(doc("obstruction").action,null);
 const a=doc("act");ack(a);act(a,"reply","sign",{choice:"object",text:"Довод"});
 assert.equal(current(a,"appeal"),undefined);assert.equal(scenario("sva-28").doc("inspection"),undefined);
});
for (const id of ['sva-28','vga-29'])test(id+' — встречное требование и подписание акта',()=>{
 const {doc,ack,act}=scenario(id), d=doc('request'), a=doc('act');
 const rows=d.points.map(p=>({...p,files:[],note:''}));
 assert.throws(()=>ack(d));assert.throws(()=>act(d,'reply','send',{rows}));
 rows[0].note='Сведения по договору';act(d,'reply','send',{rows});act(d,'reply','review');
 assert.equal(current(d).stage,'accepted');assert.equal(d.receipt,null);
 assert.throws(()=>act(a,'reply','sign',{choice:'sign'}));ack(a);
 act(a,'reply','sign',{choice:'object',text:'Пересчитать объём'});
 assert.equal(current(a).choice,'object');assert.equal(current(a,'appeal'),undefined);
 assert.throws(()=>act(a,'appeal','draft'));
});
test('Отказ по всем пунктам сохраняет причины, без принятия сведений',()=>{
 const {doc,ack,act}=scenario(), d=doc('request');ack(d);
 act(d,'reply','send',{rows:d.points.map(p=>({...p,refused:true,note:'Документы не поступали',files:[]}))});
 act(d,'reply','review');assert.equal(current(d).stage,'registered');
 assert.ok(current(d).rows.every(x=>x.outcome==='Отказ зафиксирован'));
});
test('Для мер нужны обе отметки, изменение до отправки требует новой подписи',()=>{
 const {doc,ack,act}=scenario(), d=doc('conclusion');ack(d);
 const edit=task=>act(d,'measures',task,{text:'Сверка'});
 assert.throws(()=>edit('sign'));ack(doc('prescription'));
 edit('sign');const first=current(d,'measures');edit('reopen');
 assert.equal(current(d,'measures').stage,'draft');assert.throws(()=>edit('send'));
 act(d,'measures','sign',{text:'Уточнено'});edit('send');assert.throws(()=>edit('reopen'));edit('review');
 assert.equal(first.text,'Сверка');assert.equal(first.stage,'signed');
 assert.equal(current(d,'measures').version,2);assert.equal(current(d,'measures').stage,'accepted');
 assert.equal(current(doc('prescription'),doc('prescription').points[0].id),undefined);
});
const day='2026-12-31',at=day+'T06:00:00Z';
const answer={requestId:'id1',text:'Поставка подтверждена',leader:'Руководитель',position:'Директор',files:[file]};
test('АК — проект и срок замечаний, идемпотентность, запрет действия после закрытия',()=>{
 const s=seed();provision(s,at,day);
 const c=s.cases.find(c=>c.id==='ak-51'),d=c.documents[0];
 assert.throws(()=>acknowledge(s,d.id));assert.equal(d.attachments.length,1);
 for(const key of ['leader','position','requestId','text'])assert.throws(()=>answerCommission(s,d.id,{...answer,[key]:' '},at,day));
 assert.equal(nextTask(c,d),'commission');
 const send=()=>answerCommission(s,d.id,answer,at,day);
 assert.deepEqual(send(),send());assert.equal(c.documents.length,2);assert.equal(d.replies.length,1);
 assert.equal(d.replies[0].attachments.length,1);
 const draft=c.documents[1];assert.equal(draft.action.deadline,'2027-01-05');
 assert.equal(nextTask(c,d),undefined);assert.equal(nextTask(c,draft),undefined);
 const remark=date=>answerCommission(s,draft.id,{...answer,requestId:'remark'},at,date);
 assert.throws(()=>remark('2027-01-06'));remark(dueOn(day));
 assert.equal(c.status,'closed');assert.equal(c.documents.at(-1).kind,'final-answer');
 assert.throws(()=>answerCommission(s,draft.id,{...answer,requestId:'new'},at,day));
});
test('АК — адресату запроса по чужому обращению недоступны итог и срок дела',()=>{
 const s=seed();provision(s,at,day);
 const c=s.cases.find(c=>c.id==='ak-52'),d=c.documents[0];
 assert.equal(c.applicant,false);assert.equal(c.end,null);
 answerCommission(s,d.id,answer,at,day);assert.equal(c.documents.length,1);
 assert.throws(()=>answerCommission(s,d.id,{...answer,requestId:'new'},at,day));
});
test('Переход с первой версии сохраняет черновики, не дублирует обращения и приложения',()=>{
 const {s,doc,ack,act,c}=scenario('sva-37'), r=doc('report');ack(r);
 act(r,'reply','sign',{choice:'object',text:'Довод'});const before=structuredClone(r.history);
 c.documents.push({...r,kind:'registry',id:'old-register',sourceId:'registry'});
 for(let i=0;i<2;i++){upgradeAudits(s);provision(s,at,day)}
 assert.equal(s.cases.length,10);assert.equal(doc('registry'),undefined);
 assert.deepEqual(r.history,before);assert.equal(r.attachments.length,1);
 assert.ok(s.files[r.attachments[0].id].size>0);
});
test('Только СВА принимает самостоятельный ответ на предписание без изменения исполнения',()=>{
 const {doc,act}=scenario('sva-37'), d=doc('prescription');
 assert.throws(()=>act(d,'respond','send',{text:' '}));
 act(d,'respond','send',{files:[file]});assert.equal(current(d,'respond').stage,'delivered');
 act(d,'respond','send',{text:'Дополнение'});assert.equal(d.history.respond.length,2);
 assert.ok(d.points.every(p=>!current(d,p.id)));assert.equal(d.receipt,null);
 assert.equal(current(doc('conclusion'),'measures'),undefined);
 const v=scenario('vga-38'), order=v.doc('prescription');v.ack(order);
 assert.throws(()=>v.act(order,'respond','send',{text:'Ответ'}));
});
test('Срок обычного требования учитывается после ознакомления, встречного — сразу',()=>{
 const {c,doc,ack,act}=scenario(), d=doc('request');
 d.action.deadline='2020-01-01';
 assert.equal(requestTimeout(c,d),'');ack(d);
 assert.match(requestTimeout(c,d),/решение аудитора/);assert.throws(()=>act(d,'reply','draft'),/Срок истёк/);
 const cross=scenario('sva-28'), x=cross.doc('request');x.action.deadline='2020-01-01';
 assert.equal(requestTimeout(cross.c,x,Date.parse(x.action.deadline)-1),'');
 assert.match(requestTimeout(cross.c,x),/Отказ зарегистрирован автоматически/);
 assert.throws(()=>cross.act(x,'reply','send',{rows:[{...x.points[0],files:[file],note:''}]}),/Срок истёк/);
});
test('Срок, истёкший после отправки, не отменяет уже полученный ответ',()=>{
 const {doc,c,act}=scenario('vga-29'), d=doc('request');
 act(d,'reply','send',{rows:[{...d.points[0],files:[],note:'Доставлено'}]});
 d.action.deadline='2020-01-01';
 assert.equal(requestTimeout(c,d),'');act(d,'reply','review');assert.equal(current(d).stage,'accepted');
});

for(const id of ['vga-38','sva-37'])test(id+' — после повторного входа видна подпись, затем подготовка и отправка возражений',()=>{
  const {c,s,doc,ack,act}=scenario(id), d=doc('report');
  const reload=()=>{const {c,d:report}=lookup(structuredClone(s),d.id);return nextTask(c,report)};
  assert.equal(reload(),undefined);ack(d);assert.equal(reload(),'signReport');
  assert.equal(nextTask(c,doc('instruction')),undefined);
  act(d,'reply','sign',{choice:'object',text:'Замечание'});assert.equal(reload(),'appealDraft');
  act(d,'appeal','sign',{points:['0'],text:'Поставка подтверждена'});assert.equal(reload(),'sendAppeal');
  assert.equal(current(d,'appeal').sentAt,undefined);
  act(d,'appeal','send');assert.equal(reload(),undefined);
  act(d,'appeal','review');assert.equal(reload(),undefined);
  assert.equal(nextTask(c,doc('result')),undefined);
});
test('Подпись без возражений завершает работу с отчётом, акт не порождает проект возражений',()=>{
  const main=scenario(), report=main.doc('report');
  main.ack(report);main.act(report,'reply','sign',{choice:'sign'});
  assert.equal(nextTask(main.c,report),undefined);
  const {c,doc,ack,act}=scenario('sva-28'),d=doc('act');
  assert.equal(nextTask(c,d),undefined);ack(d);assert.equal(nextTask(c,d),'signAct');
  act(d,'reply','sign',{choice:'object',text:'Уточнение'});assert.equal(nextTask(c,d),undefined);
});
test('Требования по актуальной версии, по встречному аудиту и по истечении срока',()=>{
  const {c,doc,ack,act}=scenario(),d=doc('request');
  assert.equal(nextTask(c,c.documents.find(x=>x.kind==='request')),undefined);
  assert.equal(nextTask(c,d),undefined);ack(d);assert.equal(nextTask(c,d),'answer');
  act(d,'reply','draft');assert.equal(nextTask(c,d),'requestDraft');
  d.action.deadline='2001-01-01';assert.equal(nextTask(c,d),undefined);
  const cross=scenario('vga-29'), request=cross.doc('request');
  assert.equal(nextTask(cross.c,request),'answer');
  cross.act(request,'reply','send',{rows:request.points.map(p=>({...p,note:'Сведения',files:[]}))});
  assert.equal(nextTask(cross.c,request),undefined);
});
test('Два основания, подпись, новая редакция, отправка и возврат ответа о мерах',()=>{
  const {c,doc,act,ack}=scenario('sva-37'),d=doc('conclusion'),order=doc('prescription');
  const step=()=>nextTask(c,d),edit=task=>act(d,'measures',task,{text:'Сведения'});
  ack(d);assert.equal(step(),undefined);ack(order);assert.equal(step(),'measures');
  edit('draft');assert.equal(step(),'measuresDraft');
  edit('sign');assert.equal(step(),'sendMeasures');
  edit('send');assert.equal(step(),undefined);
  edit('review');assert.equal(step(),'reviseMeasures');
  edit('sign');assert.equal(step(),'sendMeasures');edit('reopen');assert.equal(step(),'measuresDraft');
  edit('sign');edit('send');edit('review');assert.equal(step(),undefined);
});
test('Один документ учитывается один раз, возврат пункта возобновляет работу',()=>{
  const {c,doc,ack,act}=scenario('sva-37'),d=doc('prescription');
  act(d,'respond','draft',{text:'Черновик'});assert.equal(nextTask(c,d),'svaDraft');
  act(d,'respond','send',{text:'Ответ'});assert.equal(nextTask(c,d),undefined);
  ack(d);assert.equal(nextTask(c,d),'points');assert.equal(openPoints(d).length,2);
  assert.equal(c.documents.filter(x=>nextTask(c,x)).length,1);
  for(const {id} of d.points)act(d,id,'send',{text:'Исполнено',rows:[{id,date:today(),files:[]}],files:[file]});
  assert.equal(nextTask(c,d),undefined);
  act(d,d.points[0].id,'review');assert.equal(nextTask(c,d),'revisePoints');assert.equal(openPoints(d).length,1);
  act(d,'respond','draft',{text:'Дополнение'});assert.equal(nextTask(c,d),'revisePoints');
});
test('Закрытые дела, скрытые документы и недоступные действия не попадают в очередь',()=>{
  for(const id of ['sva-19','vga-20','sva-41','vga-42']){
    const {c}=scenario(id);assert.equal(c.documents.some(d=>nextTask(c,d)),false);
  }
  const {c,doc,ack}=scenario(),d=doc('report');ack(d);
  d.action.closed=true;assert.equal(nextTask(c,d),undefined);
});
test('Рекомендация ДАВГА не меняет дела аудита. Письмо о возврате повторно открывает один документ',()=>{
  const {s,ack,doc,act}=scenario();
  const report=doc('report');ack(report);act(report,'reply','sign',{choice:'object',text:'Сохранить'});
  const history=structuredClone(report.history);provision(s,at,day);
  provisionRecommendation(s,at,day);provisionRecommendation(s,at,day);
  assert.equal(s.cases.length,11);assert.deepEqual(report.history,history);
  const c=s.cases.find(c=>c.id==='ak-53'),d=c.documents[0], form={...answer,result:'training'};
  assert.equal(nextTask(c,d),'recommendation');
  assert.throws(()=>answerCommission(s,d.id,answer,at,day),/результат/);
  assert.throws(()=>answerCommission(s,d.id,{...form,kept:['foreign']},at,day),/недоступно/);
  assert.throws(()=>answerCommission(s,d.id,{...form,files:[new File(['test'],'test.exe')]},at,day));
  answerCommission(s,d.id,form,at,day);answerCommission(s,d.id,form,at,day);
  assert.equal(d.replies.length,1);assert.equal(nextTask(c,d),undefined);
  reviewRecommendation(s,d.id,at,day);
  const second=c.documents[1];
  assert.equal(second.version,2);assert.equal(nextTask(c,d),undefined);assert.equal(nextTask(c,second),'reviseRecommendation');
  assert.throws(()=>reviewRecommendation(s,d.id,at,day));
  const attachment=d.replies[0].attachments[0];
  answerCommission(s,second.id,{...form,files:[],kept:[attachment.id],requestId:'second'},at,day);
  assert.deepEqual(second.replies[0].attachments,[attachment]);
  assert.equal(nextTask(c,second),undefined);reviewRecommendation(s,second.id,at,day);
  assert.equal(second.executedOn,day);assert.equal(c.status,'closed');assert.equal(nextTask(c,second),undefined);
  assert.throws(()=>answerCommission(s,second.id,{...form,requestId:'repeat'},at,day));
});

import {initialState,profileKey,profiles,upgrade} from './src/audit/training.ts';
import {receiveCase,pointProgress,allReplies,profOpen,setAppealWindow} from './src/audit/domain.ts';
import {filing,sendPoint,reviewPoints} from './src/audit/professional.ts';
const train=key=>upgrade(initialState(key),key);
function latest(c,kind){
  const [d,...previous]=c.documents.filter(x=>x.kind===kind&&!x.hidden).reverse();
  return {...d,previous};
}
const request=(id,pointId,reason,requestedDeadline)=>{
  const b=new FormData();
  b.set('requestId',id);b.set('pointId',pointId);
  b.set('pointAction',requestedDeadline?'extend_deadline':'remove_point');
  if(requestedDeadline)b.set('requestedDeadline',requestedDeadline);
  if(reason)b.set('text',reason);
  return b;
};
test('Учебные объекты раздельны, повтор получения дела не создаёт копий',()=>{
  const state=train('state'),ao=train('ao');
  assert.equal(Object.keys(profiles).length,9);
  assert.throws(()=>receiveCase(state,state.profile.id,ao.cases[0]));
  assert.throws(()=>receiveCase(ao,state.profile.id,ao.cases[0]));
  assert.throws(()=>lookup(state,ao.cases[0].documents[0].id));
  const n=ao.feed.length;
  assert.equal(receiveCase(ao,ao.profile.id,ao.cases[0]),false);
  assert.equal(ao.feed.length,n);
  assert.equal(profileKey(new URL('https://example.org/inbox?source=prof'),'state'),'ao');
  assert.equal(profileKey(new URL('https://example.org/inbox?source=sva'),'ao'),'state');
  assert.equal(profileKey(new URL('https://example.org/checks?object=__proto__'),null),'state');
  assert.equal(profileKey(new URL('https://example.org/checks?object=oc'),null),'oc');
});
test('Данные прошлой версии сохраняются при добавлении проверок и повторном запуске',()=>{
  const s=seed(),c=s.cases.find(x=>x.id==='vga-38'),r=latest(c,'report');
  const ack=acknowledge(s,r.id);s.revision=3;
  upgrade(s,'state');
  assert.deepEqual(lookup(s,r.id).d.receipt,ack);
  assert.equal(nextTask(c,lookup(s,r.id).d),'signReport');
  const n=s.feed.length;upgrade(s,'state');assert.equal(s.feed.length,n);
  for(const source of ['vga','sva']){
    const cases=s.cases.filter(x=>x.source===source);
    for(const kind of ['Основная','Совместная','Параллельная']){
      for(const plan of ['плановая','внеплановая'])assert(cases.some(c=>c.check.startsWith(kind+' · '+plan+' ·')));
    }
    assert(cases.some(c=>c.cross));
    assert(cases.some(c=>c.title.includes('финансовой отчётности')));
    assert(cases.some(c=>c.title.includes('соответствия')));
  }
  assert.equal(train('quasi').cases.length,2);
});
test('ПК охватывает семь категорий, документы для ознакомления и исключения справочника',()=>{
  const kinds=new Set();
  for(const key of Object.keys(profiles).filter(k=>profiles[k].category)){
    const s=train(key);
    assert.equal(s.profile.idType,key==='oc'?'iin':'bin');
    for(const c of s.cases){
      assert.equal(c.category,s.profile.category);assert.equal(c.source,'prof');
      for(const d of c.documents){kinds.add(d.kind);assert(d.detail);if(d.kind!=='prescription')assert.equal(nextTask(c,d),undefined)}
    }
  }
  assert.deepEqual([...kinds].sort(),['notice','appointment-act','checklist','article-155','additional-act','result-act','prescription','refusal-protocol','objection-result'].sort());
  const s=train('ao'),c=s.cases.find(c=>c.id==='prof-ao-start');
  assert.equal(c.documents.filter(d=>!d.hidden).length,1);
  acknowledge(s,c.documents[0].id);acknowledge(s,c.documents[0].id);
  assert.equal(c.documents.filter(d=>!d.hidden).length,4);
  assert(!s.cases.find(c=>c.status==='closed').documents.some(d=>d.kind==='prescription'));
});
test('ПК до регистрации второго пакета только ознакомление, затем один документ с двумя пунктами',()=>{
  const s=train('ao'),c=s.cases[0],d=latest(c,'prescription');
  assert.equal(d.previous[0].action,null);
  assert.throws(()=>acknowledge(s,d.previous[0].id));
  assert.equal(nextTask(c,d),undefined);
  const b=request('a','point-1','Обоснование');
  assert.throws(()=>sendPoint(s,d.id,b));
  acknowledge(s,d.id);assert.equal(nextTask(c,latest(c,'prescription')),'points');
  assert.throws(()=>sendPoint(s,d.id,request('a','point-1','  ')));
  assert.deepEqual(sendPoint(s,d.id,b),sendPoint(s,d.id,b));
  assert.throws(()=>sendPoint(s,d.id,request('b','point-1','Ещё')));
  assert.equal(profOpen(latest(c,'prescription')).length,1);
  assert.throws(()=>sendPoint(s,d.id,request('x','point-2',null,d.points[1].deadline)));
  const extension=(Number(d.points[1].deadline.slice(0,4))+1)+'-02-18';
  sendPoint(s,d.id,request('b','point-2',null,extension));
  assert.equal(nextTask(c,latest(c,'prescription')),undefined);
  reviewPoints(s,d.id);
  const next=latest(c,'prescription');
  assert.equal(next.version,d.version+1);assert.equal(next.points[1].deadline,extension);
  assert.equal(pointProgress(allReplies(next),'point-1').removed,true);
  assert.equal(profOpen(next).length,1);assert.equal(nextTask(c,next),'points');
  assert.throws(()=>sendPoint(s,d.id,b));
  sendPoint(s,next.id,request('c','point-2','Поступил акт'));
  reviewPoints(s,next.id);
  assert.equal(nextTask(c,latest(c,'prescription')),undefined);
  assert.equal(profOpen(latest(c,'prescription')).length,0);
});
test('Возврат проверяющего восстанавливает действие по нужному пункту, повтор сохраняет историю',()=>{
  const s=train('opi'),c=s.cases[0],d=latest(c,'prescription');
  sendPoint(s,d.id,request('a','point-1','Основание'));reviewPoints(s,d.id);
  assert.equal(nextTask(c,d),'revisePoints');assert(d.replies[0].reviewReason);
  sendPoint(s,d.id,request('b','point-1','Дополнение'));reviewPoints(s,d.id);
  assert.equal(d.replies.length,2);assert.equal(nextTask(c,d),'points');
});
test('Жалоба ПК по результатам контроля сохраняет доказательства, регистрацию и связь с АК',()=>{
  const s=train('po'),c=s.cases[0],d=c.documents.find(x=>x.kind==='result-act');
  const payload={id:'complaint-1',revision:0,postalAddress:'Учебный адрес',lang:'ru',leader:'Руководитель',leaderPosition:'Директор',
    other:'',grounds:[{id:'g1',pointId:d.complaint.points[0].id,circumstances:'Проверить документы',keep:[]}]};
  const uploads=new Map([['g1',[file]]]);
  assert.throws(()=>filing(s,d.id,payload,uploads,true));
  acknowledge(s,d.id);assert(d.complaint.available);assert.equal(nextTask(c,d),undefined);
  const draft=filing(s,d.id,payload,uploads,false);
  assert.throws(()=>filing(s,d.id,payload,uploads,true));
  const kept=draft.grounds[0].files[0].id;payload.grounds[0].keep=[kept];payload.revision=draft.revision;
  const record=filing(s,d.id,payload,new Map(),true);
  assert.throws(()=>filing(s,d.id,payload,new Map(),true));
  assert.equal(s.complaints.drafts.length,0);assert.equal(record.grounds[0].attachments[0].id,kept);
  const review=s.cases.find(c=>c.id===record.reviewCaseId);
  assert.equal(nextTask(review,review.documents[0]),'commission');
  for(const kind of ['commission-request','draft-decision']){
    const doc=review.documents.find(x=>x.kind===kind);
    answerCommission(s,doc.id,{requestId:kind,text:'Доводы',leader:'ФИО',position:'Директор',files:[]},new Date().toISOString(),today());
  }
  assert.equal(record.status,'finalReceived');assert.equal(review.documents.at(-1).kind,'final-answer');
  setAppealWindow(d,'2026-08-31');assert.equal(d.complaint.deadline,'2027-02-28');
});
