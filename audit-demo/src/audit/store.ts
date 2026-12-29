import {get,set,update} from 'idb-keyval';
import {seed,lookup,addLog,acknowledge,now,type State} from './domain';
import type {Catalog,Complaints,Methods,ComplaintPayload,ComplaintDraft,SubmittedComplaint,Cabinet} from '../types';
import {requestLang} from '../i18n';

const key='saq-oga-personal-demo-v1';
export async function change<T>(mutate:(db:State)=>T):Promise<T>{
  let result!:T;
  await update<State>(key, existing=>{
    const state=existing??seed();
    result=mutate(state);
    return state;
  });
  return result;
}
export async function db():Promise<State>{return (await get<State>(key))??change(s=>s)}
export async function reset(){await set(key,seed());location.assign('/checks')}
export const methods=async():Promise<Methods>=>({keycloak:false});
export async function catalog():Promise<Catalog>{
  const kk=requestLang()==='kk';
  return {directions:{
    vga:{name:kk?'Ішкі мемлекеттік аудит':'Внутренний государственный аудит',short:kk?'ІМА':'ВГА'},
    sva:{name:kk?'Ішкі аудит қызметі':'Служба внутреннего аудита',short:kk?'ІАҚ':'СВА'},
    prof:{name:kk?'Профилактикалық бақылау':'Профилактический контроль',short:'ПК'},
    objections:{name:kk?'Апелляциялық комиссия':'Апелляционная комиссия',short:'АК'}},
    sectors:{state:kk?'Мемлекеттік сектор':'Государственный сектор'},professions:{},
    caseStatuses:kk?{active:'Жұмыста',execution:'Орындауда',closed:'Аяқталды'}:{active:'В работе',execution:'На исполнении',closed:'Завершена'},
    kinds:{vga:{},sva:{},prof:{},objections:{}},actions:{points:'Ответ по пунктам',reply:'Ответ',decision:'Подписание'},
    replyDecisions:{answer:'Ответ',refusal:'Отказ'},decisions:{sign:'Подписать без возражений','sign-with-objections':'Подписать с возражениями'},
    replyStatuses:{submitted:'Направлен',returned:'Возвращён',accepted:'Принят'}};
}
export async function cabinet(_lang?:string):Promise<Cabinet>{
  const s=await db();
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
  const {c,d}=lookup(await db(),id);
  const print=await import('./print');
  const url=await print.pdf(c,d);
  await change(s=>{const info=lookup(s,id);const prev=s.log[0];if(prev?.docId!==id||prev?.label!=='Открыта печатная форма'||Date.parse(now())-Date.parse(prev.at)>900)addLog(s,info.c,'Открыта печатная форма',info.d)});
  return url;
}
// В учебном профиле госсектора нет жалоб частного сектора и внешней авторизации.
export class ApiError extends Error{status=0;code=""}
export const complaints=async():Promise<Complaints>=>({submitted:[],drafts:[]});
const unavailable=():never=>{throw Error('Недоступно для учебного объекта государственного сектора.')};
export const loginUrl=(_target:string)=>'/checks';
export const logout=async()=>({redirectTo:'/checks'});
export const attachmentUrl=(_id:string)=>'#';
export const complaintOriginalUrl=(_id:string,_download?:boolean)=>'#';
export const complaintFileUrl=attachmentUrl;
export const saveComplaintDraft=async(_id:string,_data:ComplaintPayload,_files:Map<string,File[]>):Promise<{draft:ComplaintDraft}>=>unavailable();
export const submitComplaint=async(_id:string,_data:ComplaintPayload,_files:Map<string,File[]>):Promise<{complaint:SubmittedComplaint}>=>unavailable();
export const sendReply=async(_id:string,_data:FormData):Promise<{id:string}>=>unavailable();
export {receipt as acknowledge,notifications as notificationCount,feed as notificationFeed,read as markAllNotifications,read as markNotification};
