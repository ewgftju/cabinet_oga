import article from './article-155.ru.json';
import {get,set,update} from 'idb-keyval';
import {answerCommission,executionResults} from './commission';
import {today,lookup,addLog,acknowledge,now,type State} from './domain';
import type {Catalog,Complaints,Methods,ComplaintPayload,ComplaintDraft,SubmittedComplaint,Cabinet} from '../types';
import {requestLang} from '../i18n';

import {initialState,profileKey,professions,upgrade} from './training';
import {filing,sendPoint} from './professional';

const selection='saq-oga-demo-profile';
const active=profileKey(new URL(location.href),sessionStorage.getItem(selection));
sessionStorage.setItem(selection,active);
const key='saq-oga-personal-demo-v1'+(active==='state'?'':'-'+active);
export async function change<T>(mutate:(db:State)=>T):Promise<T>{
  let result!:T;
  await update<State>(key, existing=>{
    const state=upgrade(existing??initialState(active),active);
    result=mutate(state);
    return state;
  });
  return result;
}
export async function db():Promise<State>{const s=await get<State>(key);return s?.revision===4?s:change(s=>s)}
export async function reset(){await set(key,upgrade(initialState(active),active));location.assign('/checks?object='+active)}
export const methods=async():Promise<Methods>=>({keycloak:false});
export async function catalog():Promise<Catalog>{
  const kk=requestLang()==='kk';
  return {executionResults:executionResults[kk?"kk":"ru"],directions:{
    vga:{name:kk?'Ішкі мемлекеттік аудит':'Внутренний государственный аудит',short:kk?'ІМА':'ВГА'},
    sva:{name:kk?'Ішкі аудит қызметі':'Служба внутреннего аудита',short:kk?'ІАҚ':'СВА'},
    prof:{name:kk?'Профилактикалық бақылау':'Профилактический контроль',short:'ПК'},
    objections:{name:kk?'Апелляциялық комиссия':'Апелляционная комиссия',short:'АК'}},
    sectors:{state:kk?'Мемлекеттік сектор':'Государственный сектор',
      quasi:kk?'Квазимемлекеттік сектор':'Квазигосударственный сектор',private:kk?'Жеке сектор':'Частный сектор'},professions:professions(kk),
    caseStatuses:kk?{active:'Жұмыста',execution:'Орындауда',closed:'Аяқталды'}:{active:'В работе',execution:'На исполнении',closed:'Завершена'},
    kinds:{vga:{},sva:{},prof:{},objections:{}},actions:{points:'Ответ по пунктам',reply:'Ответ',decision:'Подписание'},
    replyDecisions:{answer:'Ответ',refusal:'Отказ'},decisions:{sign:'Подписать без возражений','sign-with-objections':'Подписать с возражениями'},
    replyStatuses:{submitted:'Направлен',returned:'Возвращён',accepted:'Принят'}};
}
const urls=new Map<string,string>();
function syncFiles(db:State){
  for (const [id,url] of urls)if(!db.files?.[id]){URL.revokeObjectURL(url);urls.delete(id)}
  for (const [id,file] of Object.entries(db.files??{}))if(!urls.has(id))urls.set(id,URL.createObjectURL(file));
}
function includeArticle(d:{kind:string;detail:string}){
  if(d.kind==='article-155')d.detail=[article.title,...article.paragraphs.map(p=>p.text)].join('\n');
}
export async function cabinet(_lang?:string):Promise<Cabinet>{
  const s=await db();
  syncFiles(s);
  for(const c of s.cases)for(const d of c.documents)includeArticle(d);
  for(const c of s.cases)for(const d of c.documents)if(d.complaint){
    d.complaint.available=!!d.complaint.deadline&&d.complaint.deadline>=today()&&c.status!=='closed'&&
      !c.documents.some(x=>!x.hidden&&x.sourceId===d.sourceId&&x.version>d.version);
  }
  return {profile:s.profile,cases:s.cases.map(c=>({...c,documents:c.documents.filter(d=>!d.hidden)}))};
}
export const receipt=(id:string)=>change(s=>acknowledge(s,id));
export const notifications=async()=>({unread:(await db()).feed.filter(x=>!x.is_read).length});
export async function feed(count:number,_bell:boolean){
  const list=(await db()).feed;
  return {count:list.length,results:list.slice(0,count).map(x=>({...x,target_url:new URL(x.target_url,location.origin).href}))};
}
export const read=(id?:string)=>change(s=>{for(const row of s.feed)if(!id||id===row.id)row.is_read=true});
export async function pdf(id:string){
  const s=await db(),{c,d}=lookup(s,id);
  const print=await import('./print');
  includeArticle(d);
  const url=await print.pdf(c,d,s.profile);
  await change(s=>{const info=lookup(s,id);const prev=s.log[0];if(prev?.docId!==id||prev?.label!=='Открыта печатная форма'||Date.parse(now())-Date.parse(prev.at)>900)addLog(s,info.c,'Открыта печатная форма',info.d)});
  return url;
}
export class ApiError extends Error{status=0;code=""}
const originals=new Map<string,string>();
export async function complaints():Promise<Complaints>{
  const s=await db();
  const list=s.complaints??{submitted:[],drafts:[]};
  for(const record of list.submitted){
    if(!originals.has(record.id)){
      const {c,d}=lookup(s,record.target.documentId);
      const print=await import('./print');
      originals.set(record.id,await print.pdf(c,d,s.profile,record));
    }
  }
  return list;
}
export const loginUrl=(_target:string)=>'/checks';
export const logout=async()=>({redirectTo:'/checks'});
export const attachmentUrl=(id:string)=>urls.get(id)??'#';
export const documentAttachmentUrl=attachmentUrl;
export const complaintOriginalUrl=(id:string,_download?:boolean)=>originals.get(id)??'#';
export const complaintFileUrl=attachmentUrl;
export const saveComplaintDraft=async(_id:string,_data:ComplaintPayload,_files:Map<string,File[]>):Promise<{draft:ComplaintDraft}>=>change(s=>({draft:filing(s,_id,_data,_files,false)}));
export const submitComplaint=async(_id:string,_data:ComplaintPayload,_files:Map<string,File[]>):Promise<{complaint:SubmittedComplaint}>=>change(s=>({complaint:filing(s,_id,_data,_files,true)}));
export const sendReply=async(id:string,form:FormData)=>{
  const value=(name:string)=>String(form.get(name)??'');
  const at=now();
  return change(s=>{
    if(lookup(s,id).c.source==='prof')return sendPoint(s,id,form);
    return answerCommission(s,id,{
    result:value('executionResult'),kept:form.getAll('keepFiles').map(String),
    requestId:value('requestId'),text:value('text'),leader:value('leader'),position:value('leaderPosition'),
    files:form.getAll('files').filter((entry):entry is File=>entry instanceof File)
  },at,today(at));
  });
};
export {receipt as acknowledge,notifications as notificationCount,feed as notificationFeed,read as markAllNotifications,read as markNotification};

export async function attachmentBlob(id:string){
  const file=(await db()).files?.[id];
  if(!file)throw Error('Файл недоступен.');
  return file;
}

// Fill the same blank DOCX as the cabinet. The training form stays on this device.
export async function executionWord(id:string,body:{text:string;leader:string;leaderPosition:string}){
  const s=await db(),{d}=lookup(s,id);
  if(d.kind!=='recommendation')throw Error('Печатная форма недоступна.');
  const {unzipSync,zipSync,strFromU8,strToU8}=await import('fflate');
  const res=await fetch('/execution.docx');
  if(!res.ok)throw Error('Не удалось загрузить бланк.');
  const docs=unzipSync(new Uint8Array(await res.arrayBuffer()));
  const fields:Record<string,string>={
    date:'________',number:'________',recipient:'Қазақстан Республикасының Қаржы министрлігінің Ішкі мемлекеттік аудит жөніндегі апелляция департаменті',
    body:body.text,position:[body.leaderPosition,s.profile.name].filter(Boolean).join(', '),signer:body.leader,
    executor:s.profile.actor||'—',phone:'—'
  };
  const escape=(v:string)=>v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'')
    .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
    .replace(/\r?\n/g,'</w:t><w:br/><w:t xml:space="preserve">');
  const name='word/document.xml';
  docs[name]=strToU8(strFromU8(docs[name]).replace(/\{(\w+)\}/g,(match,key)=>Object.hasOwn(fields,key)?escape(fields[key]):match));
  return new Blob([new Uint8Array(zipSync(docs))],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
}
