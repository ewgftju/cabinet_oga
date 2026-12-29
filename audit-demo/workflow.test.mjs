import {test} from "node:test";
import assert from "node:assert/strict";
import {acknowledge,seed,blank,lookup,current,dispatch,recordParty,today} from "./src/audit/domain.ts";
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
 assert.equal(current(r).stage,"registered");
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
