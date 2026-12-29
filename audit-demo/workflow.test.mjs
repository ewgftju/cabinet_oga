import {test} from "node:test";
import assert from "node:assert/strict";
import {acknowledge,seed,blank,lookup,current,dispatch,recordParty,today,upgradeAudits,requestTimeout} from "./src/audit/domain.ts";
import {provision,answerCommission,dueOn} from "./src/audit/commission.ts";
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
 const send=()=>answerCommission(s,d.id,answer,at,day);
 assert.deepEqual(send(),send());assert.equal(c.documents.length,2);assert.equal(d.replies.length,1);
 assert.equal(d.replies[0].attachments.length,1);
 const draft=c.documents[1];assert.equal(draft.action.deadline,'2027-01-05');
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
