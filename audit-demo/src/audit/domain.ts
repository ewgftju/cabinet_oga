import type {CabinetDocument, DocumentAction, Inspection, Profile, Receipt, FeedItem, Reply, Complaints} from '../types';

export type Line = {id:string; text:string; refused?:boolean; files:File[]; note:string; date?:string; outcome?:string};
export type Packet = {text:string; files:File[]; rows:Line[]; choice?:string; points?:string[]};
export type Stage = 'delivered'|'partial'|'registered'|'draft'|'signed'|'sent'|'returned'|'accepted'|'closed';
export type Answer = Packet & {id:string; stage:Stage; version:number; at:string; signedAt?:string; sentAt?:string; reason?:string; reviewedAt?:string};
export type Party = {id:string; name:string; bin:string; date:string; ids:string[]; files:File[];
  received?:{date:string;files:File[]}; reply?:{date:string;files:File[];text:string}};
export type AuditDoc = CabinetDocument & {basis:string; detail:string; history:Record<string,Answer[]>; hidden?:boolean};
export type AuditCase = Omit<Inspection,"documents"> & {documents:AuditDoc[]; check?:string; cross:boolean; parties:Party[]; none?:string; issues:string[]};
export type Event = {id:string; at:string; caseId:string; label:string; docId?:string; who:string};
export type State = {revision?:number; complaints?:Complaints; files?:Record<string,File>; profile:Profile; cases:AuditCase[]; log:Event[]; feed:FeedItem[]};
export const blank = ():Packet=>({text:'',files:[],rows:[]});
export const current = (doc:AuditDoc,key='reply')=>doc.history[key]?.at(-1);
export const now = ()=>new Date().toISOString();
export const today = (at=now())=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Almaty'}).format(new Date(at));
export const uid = ()=>crypto.randomUUID();
export const stateLabels = {delivered:'Направлен в СВА',partial:'Принято частично',registered:'Отказ зарегистрирован',draft:'Черновик',signed:'Подписан',sent:'На рассмотрении',returned:'Возвращён на доработку',accepted:'Принят',closed:'Снят с контроля'};
const names:Record<string,string>={
  instruction:'Поручение',additional:'Дополнительное поручение',request:'Требование о предоставлении сведений',
  obstruction:'Акт о воспрепятствовании',report:'Аудиторский отчёт',measurement:'Акт контрольного обмера',
  conclusion:'Аудиторское заключение',prescription:'Предписание об устранении нарушений',
  result:'Решение по возражениям',inspection:'Акт обследования',act:'Акт встречного аудита',
  registry:'Реестр нарушений'
};
const issues=['Расхождение в учёте оборудования на сумму 240 000 тенге','Отсутствие подписанного акта сверки по договору № 14'];
const evidence=['Оборотно-сальдовая ведомость по счёту 2410 за III квартал 2026 года','Договор № 14 и подписанный акт приёмки оборудования'];
const measures=['Сверить данные инвентаризации и скорректировать учёт оборудования','Оформить акт сверки взаиморасчётов по договору № 14'];
export const rec:Profile = {id:'000000001001',idType:'bin',name:'ГУ «Управление городской инфраструктуры»',sector:'state',region:'г. Астана',category:null,actor:'Айжан Сәрсенова',directions:['vga','sva','objections']};
export const lookup=(s:State,id:string)=>{
  const c=s.cases.find(a=>a.documents.some(d=>d.id===id && !d.hidden));
  const d=c?.documents.find(x=>x.id===id);
  if(!c||!d) throw Error('Документ недоступен в этом кабинете.');
  return {c,d};
};
export function addLog(s:State,c:AuditCase,label:string,d?:AuditDoc,who=s.profile.actor,at=now()){
  s.log.unshift({caseId:c.id,docId:d?.id,label,who,at,id:uid()});
}
export function notify(s:State,c:AuditCase,d:AuditDoc,title:string,at=now()){
  s.feed.unshift({id:uid(),title,message:c.number+' · '+d.title+' № '+d.number,sender:c.issuer,
    target_url:'/checks/'+c.id+'?document='+d.id,created_at:at,is_read:false,event_type:'document'});
}
export function deliver(s:State,c:AuditCase,d:AuditDoc,at=now()){
  d.hidden=false; d.sentAt=at;
  addLog(s,c,'Документ поступил в кабинет',d,c.issuer,at);
  notify(s,c,d,'Поступил документ',at);
}
// Keep newly reset demos usable after the original training dates. Saved deliveries retain their deadlines.
export function trainingDeadline(index=0){
  const original=index?'2027-01-29':'2027-01-22';
  const relative=new Date(Date.now()+(index?21:14)*86400000).toISOString().slice(0,10);
  return original>relative?original:relative;
}
export function inspection(source:'vga'|'sva',mode:'start'|'main'|'cross'|'history',variant?:{number:number;title:string}):AuditCase{
  const v=source==='vga', cross=mode==='cross', start=mode==='start', old=mode==='history';
  const num=variant?.number??({start:41,main:37,cross:28,history:19})[mode]+(v?1:0);
  const id=source+'-'+num, month=old?'10':cross?'11':'12', from=start?'23':v?'02':'01';
  const when=(day:number)=>'2026-'+month+'-'+String(day).padStart(2,'0')+'T05:00:00.000Z';
  const number=(v?'ВГА':'СВА')+'-2026-0'+num;
  const title=variant?.title??(start?(v?'Аудит закупок коммунальной техники':'Аудит расходов на содержание зданий'):
    cross?'Встречная проверка по договору № 14':old?'Исполнение решений по итогам аудита закупок':
    v?'Аудит соответствия при закупке оборудования':'Аудит финансовой отчётности за 2026 год');
  const c:AuditCase={id,applicant:true,number,title,cross,category:null,source,issuer:v?'ДВГА по городу Астана':'Служба внутреннего аудита',
    start:'2026-'+month+'-'+from,end:when(start?31:27).slice(0,10),status:old?'closed':start||cross?'active':'execution',
    documents:[],parties:[],issues:cross?[]:issues};
  function doc(type:string,day:number,basis:string,detail:string,opts:{read?:boolean;hide?:boolean;items?:string[];version?:number;sourceId?:string}={}){
    const idx=c.documents.length+1, sentAt=when(day), src=opts.sourceId||type;
    const item:AuditDoc={id:id+'-'+src+'-'+(opts.version||1),sourceId:src,kind:type,title:names[type],basis,detail,history:{},
      number:'0'+num+'/'+String(idx).padStart(2,'0'),version:opts.version||1,sentAt,hidden:opts.hide,
      points:(opts.items||[]).map((text,i)=>({text,id:src+'-'+(i+1),deadline:trainingDeadline(i)})),
      replies:[],receipt:opts.read||old?{at:sentAt.replace('05:00','08:30'),actor:rec.actor}:null,action:null};
    if(type==='prescription')item.title='Предписание на устранение нарушений';
    if(type==='obstruction'&&cross)item.title='Акт об отказе в доступе по встречной проверке';
    if(type==='act'&&!v)item.title='Акт встречной проверки';
    if(cross&&v&&type==='inspection')item.title='Акт осмотра по встречному аудиту';
    if(cross&&v&&type==='obstruction')item.title='Акт по факту воспрепятствования по встречному аудиту';
    if(cross&&type==='instruction')item.title=v?'Поручение на проведение встречного аудита':'Поручение на проведение встречной проверки';
    if(cross&&type==='additional')item.title=v?'Дополнительное поручение по встречному аудиту':'Дополнительное поручение по встречной проверке';
    if(cross&&type==='request')item.title=v?'Требование по предоставлению сведений по встречному аудиту':'Требование по предоставлению сведений по встречной проверке';
    const action=(t:DocumentAction['type']):DocumentAction=>({type:t,deadline:t==='decision'?null:trainingDeadline(),
      options:t==='decision'?['sign','sign-with-objections']:[],allowRefusal:type==='request',pending:!old});
    if(type==='report'||type==='act')item.action=action('decision');
    if(type==='request'||type==='conclusion')item.action=action('reply');
    if(type==='prescription')item.action=action('points');
    c.documents.push(item);return item;
  }
  doc('instruction',+from,cross?'Учётная карточка встречной проверки зарегистрирована в ЕР СОП.':'Подтверждено КВГА. Учётная карточка зарегистрирована в ЕР СОП.',
    'Поручено провести мероприятие «'+title+'». Объекту необходимо подтвердить ознакомление с поручением.',{read:!start&&!cross});
  doc('additional',start?24:4,'Дополнительное поручение зарегистрировано в ЕР СОП.',
    'В состав группы включён специалист по бухгалтерскому учёту. Остальные условия поручения сохранены.',{hide:start});
  if(start||cross){
    doc('request',start?25:6,cross?'Требование направлено в рамках встречной проверки. Предоставьте сведения или мотивированный отказ.':'Требование подписано и направлено аудитором.','Представьте подтверждающие материалы по перечисленным пунктам.',
      {items:cross?[evidence[1]]:evidence,hide:start});
    doc('obstruction',start?26:8,'Акт составлен и направлен аудитором.',cross?'Зафиксирован отказ в доступе к документам по договору № 14.':'Аудитор зафиксировал непредоставление затребованных сведений.',{hide:start});
    if(cross){
      if(v)doc('inspection',9,'Акт направлен аудитором по результатам обследования.','Подтверждено наличие оборудования в помещении склада.');
      doc('act',12,'Документ утверждён и направлен проверяемой организации.','Проведено сопоставление первичных документов поставщика и покупателя по договору № 14.');
    }
    return c;
  }
  doc('obstruction',6,'Акт утверждён и направлен аудитором.','По первоначальному требованию в установленный срок не представлены сведения по договору № 11.');
  doc('measurement',8,'Направлен подписанный акт контрольного обмера.','Проверено наличие 12 единиц оборудования. Фактически установлено 11 единиц.');
  if(!old){
    doc('request',9,'Получена первая редакция требования.','Представьте оборотно-сальдовую ведомость.',{items:[evidence[0]],read:true});
    doc('request',10,'Подписана уточнённая редакция.','Представьте документы по каждому пункту требования.',{version:2,items:evidence});
  }
  const report=doc('report',12,'Аудиторский отчёт утверждён и направлен объекту.','По итогам проверки установлены следующие нарушения.\n'+issues.map((s,i)=>(i+1)+'. '+s).join('\n'));
  doc('result',16,'Руководитель апелляции направил решение после рассмотрения возражений.','Возражения рассмотрены. Доводы по указанным пунктам приняты к сведению. Решение направлено объекту для ознакомления.',{hide:!old});
  const basis='Талон-уведомление зарегистрирован в ЕР СОП.';
  const conclusion=doc('conclusion',19,basis,'По результатам аудита требуется устранить расхождения в учёте и представить ответ о принятых мерах с подтверждающими материалами.');
  const order=doc('prescription',20,basis,'По каждому пункту сообщите о принятых мерах и приложите подтверждающие документы.',{items:measures});
  if(old){
    const finished=(text:string,day:number,stage:Stage='accepted'):Answer=>({...blank(),id:uid(),text,stage,version:1,at:when(day),signedAt:when(day),sentAt:when(day),reviewedAt:when(day+1)});
    report.history.reply=[{...finished('К отчёту приложены пояснения по расхождениям в учёте.',13),choice:'object'}];
    report.history.appeal=[{...finished('Просим учесть повторную инвентаризацию оборудования.',14),points:['0']}];
    conclusion.history.measures=[finished('Корректировки проведены. Стороны подписали акт сверки.',23)];
    order.points.forEach(p=>order.history[p.id]=[finished('Мероприятие исполнено. Аудитор подтвердил исполнение.',24,'closed')]);
    c.none='Права других лиц не затронуты.';
  }
  return c;
}
export function upgradeAudits(s:State){
  // Keep v1 drafts, signatures, received files and user-visible links when applying the new catalogue.
  for(const c of s.cases){
    if(c.source!=='vga'&&c.source!=='sva')continue;
    c.applicant=true;
    const fresh=inspection(c.source,c.cross?'cross':c.status==='closed'?'history':c.status==='active'?'start':'main');
    for(const d of c.documents){
      const model=fresh.documents.find(x=>x.id===d.id);
      if(!model)continue;
      d.title=model.title;d.basis=model.basis;
      if(c.cross&&d.kind==='act'&&!d.action)d.action=model.action;
    }
    // The register is an appendix to the report, not a separate addressable delivery.
    const old=c.documents.find(d=>d.kind==='registry');
    if(old){
      const report=c.documents.find(d=>d.kind==='report');
      if(report){
        old.hidden=true;
        s.feed=s.feed.filter(e=>!e.target_url.includes('document='+old.id));
      }
    }
  }
}
// A training delivery is accepted once for a single synthetic recipient, case and revision.
export function receiveCase(s:State,recipient:string,c:AuditCase){
  check(s.profile.id===recipient && s.profile.directions.includes(c.source) && c.category===s.profile.category,
    'Направление или получатель не соответствует карточке объекта.');
  if(s.cases.some(existing=>existing.id===c.id))return false;
  check(new Set(c.documents.map(d=>d.sourceId+'@'+d.version)).size===c.documents.length,'Повтор версии.');
  s.cases.push(c);
  for(const d of c.documents)if(!d.hidden){
    addLog(s,c,'Документ поступил в кабинет',d,c.issuer,d.sentAt);
    if(d.receipt)addLog(s,c,'Подтверждено ознакомление',d,d.receipt.actor,d.receipt.at);
    else if(!c.documents.some(a=>!a.hidden&&a.sourceId===d.sourceId&&a.version>d.version))notify(s,c,d,'Поступил документ',d.sentAt);
  }
  return true;
}

export function seed():State{
  const s:State={profile:rec,cases:[],log:[],feed:[]};
  for(const source of ['vga','sva'] as const)for(const mode of ['start','main','cross','history'] as const){
    receiveCase(s,rec.id,inspection(source,mode));
  }
  s.log.sort((a,b)=>b.at.localeCompare(a.at));s.feed.sort((a,b)=>b.created_at.localeCompare(a.created_at));return s;
}
export function actionable(s:State,id:string){
  const {c,d}=lookup(s,id);
  if(c.status==='closed'||c.documents.some(x=>!x.hidden&&x.sourceId===d.sourceId&&x.version>d.version))throw Error('Версия доступна только для просмотра.');
  return {c,d};
}
export function setAppealWindow(d:AuditDoc,day:string){
  if(!d.complaint)return;
  const date=new Date(day+'T00:00:00Z');
  const end=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+7,0));
  end.setUTCDate(Math.min(date.getUTCDate(),end.getUTCDate()));
  d.complaint.knownOn=day;
  d.complaint.deadline=end.toISOString().slice(0,10);
  d.complaint.available=d.complaint.deadline>=today() && d.complaint.points.length>0;
}
export function acknowledge(s:State,id:string):Receipt{
  const {c,d}=actionable(s,id);
  check(c.source!=='objections'&&!directRequest(c,d),'Для этого документа отдельное ознакомление не требуется.');
  if(d.receipt)return d.receipt;
  d.receipt={at:now(),actor:s.profile.actor};
  addLog(s,c,'Подтверждено ознакомление',d);
  if(c.source==='prof' && d.complaint) setAppealWindow(d,today(d.receipt.at));
  if(c.source==='prof'&&d.kind==='notice')for(const item of c.documents)if(item.hidden)deliver(s,c,item);
  if(d.kind==='instruction')for(const x of c.documents)if(x.hidden&&['additional','request'].includes(x.kind))deliver(s,c,x);
  return d.receipt;
}

function check(ok:unknown,message:string):asserts ok {if(!ok)throw Error(message)}
export function files(fs:File[],required=false){
  check(!required||fs.length,'Приложите подтверждающий файл.');
  check(fs.length<=10 && fs.every(f=>f.size>0&&f.size<=8388608)&&fs.reduce((n,f)=>n+f.size,0)<=26214400,
    'Допускается до 10 непустых файлов по 8 МБ, всего до 25 МБ.');
}
function validDay(day:string,from='0001-01-01'){
  const epoch=Date.parse(day);
  check(day>=from&&day<=today()&&Number.isFinite(epoch)&&new Date(epoch).toISOString().slice(0,10)===day,'Проверьте дату события. Она должна быть не раньше предыдущего события и не позже сегодняшнего дня.');
}
export const routeName=(key:string,d:AuditDoc)=>key==='respond'?'Ответ на предписание СВА':key==='appeal'?'Возражения к аудиторскому отчёту':key==='measures'?'Ответ о принятых мерах':
  d.kind==='request'?'Ответ на требование':d.action?.type==='decision'?'Подписание документа':'Исполнение пункта '+(d.points.findIndex(p=>p.id===key)+1);
export function validate(c:AuditCase,d:AuditDoc,key:string,p:Packet){
  files([...p.files,...p.rows.flatMap(r=>r.files)]);
  if(key==='respond'){
    check(p.text.trim()||p.files.length,'Добавьте текст ответа или файл.');
  }else if(key==='appeal'){
    check(p.points?.length && new Set(p.points).size===p.points.length && p.points.every(i=>c.issues[+i]),'Выберите оспариваемый пункт отчёта.');
    check(p.text.trim(),'Изложите доводы по оспариваемым пунктам.');
  }else if(key==='measures'){
    check(p.text.trim(),'Укажите, какие меры приняты по результатам аудита.');
  }else if(d.kind==='request'){
    check(p.rows.length===d.points.length && d.points.every(a=>p.rows.some(r=>r.id===a.id)),'Заполните все пункты требования.');
    for(const row of p.rows){
      if(row.refused)check(row.note.trim(),'Укажите причину отказа по каждому отмеченному пункту.');
      else if(c.cross) check(row.note.trim()||row.files.length,'Добавьте сведения или файл по встречному требованию.');
      else files(row.files,true);
    }
  }else if(d.action?.type==='decision'){
    check(p.choice==='object'||p.choice==='sign','Выберите вариант подписания.');
    if(p.choice==='object')check(p.text.trim(),'Укажите обоснование подписания с возражениями.');
  }else{
    check(p.text.trim(),'Опишите меры по пункту.');
    validDay(p.rows[0]?.date||'',d.sentAt.slice(0,10));files(p.files,true);
  }
}
export const directRequest=(c:Inspection,d:CabinetDocument)=>!!(c as AuditCase).cross&&d.kind==='request';
export const mayRespond=(c:Inspection,d:CabinetDocument)=>!!d.receipt||directRequest(c,d);

// Only an unanswered request in the waiting phase can expire. Date-only source values use UTC.
export function requestTimeout(c:Inspection,d:CabinetDocument,at=Date.now()){
  if(d.kind!=='request'||!d.action?.deadline||!mayRespond(c,d))return '';
  const a=current(d as AuditDoc);
  if(a&&a.stage!=='draft')return '';
  if(!(at>=Date.parse(d.action.deadline)))return '';
  return directRequest(c,d)?'Срок истёк. Отказ зарегистрирован автоматически.':'Срок истёк. Ожидается решение аудитора.';
}

// Each effective final document has its own receipt. Old deliveries do not block a new response.
export function missingBasis(c:AuditCase){
  return c.documents.find(d=>!d.hidden&&['conclusion','prescription'].includes(d.kind)&&!d.receipt&&
    !c.documents.some(next=>!next.hidden&&next.sourceId===d.sourceId&&next.version>d.version));
}
export function basisFor(c:AuditCase,d:AuditDoc){
  return d.kind==='prescription'?c.documents.find(x=>x.kind==='conclusion'&&!x.hidden)??d:d;
}
export function dispatch(s:State,id:string,key:string,task:'draft'|'sign'|'send'|'review'|'reopen',input:Packet,expected?:string){
  const {c,d}=actionable(s,id), a=current(d,key);
  check(c.source==='vga'||c.source==='sva','Используйте форму запроса своего направления.');
  const expired=requestTimeout(c,d);
  check(!expired,expired);
  const direct=key==='respond'&&c.source==='sva'&&d.kind==='prescription';
  check(direct||mayRespond(c,d),'Сначала подтвердите ознакомление с документом.');
  check(a?.id===expected,'Состояние документа изменилось. Откройте его повторно.');
  const appeal=key==='appeal', measures=key==='measures', decision=key==='reply'&&d.action?.type==='decision';
  const isPoint=d.kind==='prescription'&&d.points.some(x=>x.id===key);
  check((appeal&&d.kind==='report'&&current(d)?.choice==='object')||
    (measures&&basisFor(c,d)===d&&['conclusion','prescription'].includes(d.kind))||decision||isPoint||direct||
    (key==='reply'&&d.kind==='request'),'Действие недоступно для выбранного документа.');
  if(measures&&task!=='review')check(!missingBasis(c),'Сначала ознакомьтесь со всеми итоговыми документами дела.');
  if(decision&&task==='sign'&&input.choice==='sign')input={...input,files:[]};
  const history=d.history[key]??=[], at=now(), name=routeName(key,d);
  if(task==='reopen'){
    check(measures&&a?.stage==='signed','Изменить можно только подписанный ответ о мерах до отправки.');
    history.push({...blank(),id:uid(),version:a.version+1,at,text:a.text,files:a.files.slice(),stage:'draft'});
    addLog(s,c,'Открыта новая редакция ответа о мерах. Требуется повторная подпись',d);
  }else if(task==='review'){
    check(a?.stage==='sent'&&!decision,'Ответ уже рассмотрен или ещё не направлен.');
    // Решение имитирует модуль-источник. Представитель не выбирает результат проверки.
    const refusal=d.kind==='request'&&a.rows.some(x=>x.refused);
    const mixed=refusal&&a.rows.some(x=>!x.refused);
    if(d.kind==='request'&&c.cross&&!refusal)addLog(s,c,'Аудитор начал рассмотрение встречного требования',d,c.issuer);
    const rework=!c.cross&&c.source==='sva'&&a.version===1&&!appeal&&!d.sourceId.endsWith("-retry")&&!refusal&&(!isPoint||d.points[0].id===key);
    a.reviewedAt=at;
    a.stage=mixed?'partial':refusal?'registered':rework?'returned':isPoint?'closed':'accepted';
    if(d.kind==='request')a.rows.forEach((row,i)=>{
      row.outcome=row.refused?'Отказ зафиксирован':rework&&i===a.rows.length-1?'Сведения запрошены повторно':'Сведения приняты';
    });
    if(measures&&a.stage==='accepted')a.reason='Аудитор принял ответ для внутреннего согласования. Пункты остаются на контроле до отдельного решения.';
    if(refusal) {
      const act=c.documents.find(x=>x.hidden&&x.kind==='obstruction');
      if(act)deliver(s,c,act);
      else if(!c.cross){
        const base=c.documents.find(x=>x.kind==='obstruction')!;
        const next={...base,id:d.id+'-act',sourceId:d.sourceId+'-act',number:d.number+'-А',receipt:null,history:{},
          detail:'Зафиксирован отказ по требованию № '+d.number+'. '+a.rows.filter(x=>x.refused).map(x=>x.text+': '+x.note).join(' ')};
        c.documents.push(next);deliver(s,c,next);
      }
      a.reason=mixed?'Представленные материалы приняты. По пунктам с отказом оформлен акт.':c.cross?'По встречному требованию зарегистрирован отказ.':'Отказ зарегистрирован аудитором. По непредоставленным сведениям оформлен акт.';
    }else if(rework){
      a.reason=measures?'Уточните номер и дату распоряжения об устранении нарушений.':
        isPoint?'Приложите подписанную справку о результатах инвентаризации.':'Требуется подписанная копия по последнему пункту. Подготовлено повторное требование.';
      if(d.kind==='request'){
        const p=d.points.at(-1)!;
        const next:AuditDoc={...d,id:d.id+'-retry',sourceId:d.sourceId+'-retry',number:d.number+'-П',receipt:null,history:{},version:1,
          basis:'Новое требование по результатам рассмотрения ответа на № '+d.number+'.',detail:'Повторно представьте подписанные документы.',
          points:[{...p,id:p.id+'-retry'}],action:{...d.action!,deadline:trainingDeadline(),pending:true}};
        c.documents.push(next);deliver(s,c,next);
      }
    }
    if(appeal){
      const decisionDoc=c.documents.find(x=>x.hidden&&x.kind==='result');
      if(decisionDoc)deliver(s,c,decisionDoc);
    }
    const label=name+' · '+stateLabels[a.stage];
    notify(s,c,d,label);addLog(s,c,label+(a.reason?' — '+a.reason:''),d,appeal?'Апелляционная комиссия':c.issuer);
  }else if(a?.stage==='signed'){
    check(task==='send'&&(appeal||measures),'Подписанная редакция недоступна для изменения.');
    a.stage='sent';a.sentAt=at;addLog(s,c,name+(appeal?' направлены в АК':' направлен аудитору'),d);
  }else{
    check(!a||a.stage==='draft'||(direct&&a.stage==='delivered')||(a.stage==='returned'&&d.kind!=='request'),'Повторное действие недоступно.');
    const needsSign=appeal||measures||decision;
    check(task==='draft'||task===(needsSign?'sign':'send'),'Проверьте порядок действий.');
    check(!decision||task==='sign','Выберите решение.');
    files([...input.files,...input.rows.flatMap(r=>r.files)]);
    if(task!=='draft')validate(c,d,key,input);
    const version=a?.stage==='draft'?a.version:history.length+1;
    const clean:Packet={text:input.text,files:input.files,rows:input.rows,choice:input.choice,points:input.points};
    const answer:Answer={...structuredClone(clean),id:uid(),at,version,
      stage:task==='draft'?'draft':direct?'delivered':decision?'accepted':needsSign?'signed':'sent',
      signedAt:task==='sign'?at:undefined,sentAt:task==='send'||decision?at:undefined};
    if(a?.stage==='draft')history.pop();
    history.push(answer);
    if(decision&&input.choice==='object'&&d.kind==='report'){
      d.history.appeal=[{...blank(),id:uid(),text:input.text,files:input.files,at,version:1,stage:'draft'}];
      addLog(s,c,'Создан проект возражений к отчёту',d);
    }
    addLog(s,c,decision?(input.choice==='object'?'Подписано с возражениями':'Подписано без возражений'):
      name+' · '+stateLabels[answer.stage]+' · версия '+version,d);
  }
  const pending=(key:string)=>!current(d,key)||['draft','signed','returned'].includes(current(d,key)!.stage);
  if(d.action)d.action.pending=d.kind==='prescription'?d.points.some(p=>pending(p.id)):
    d.kind==='request'?current(d)?.stage==='draft':decision?!!current(d,'appeal')&&pending('appeal'):pending(key);
}
export function recordParty(s:State,id:string,mode:'none'|'add'|'receipt'|'position',p:Party,reason:string){
  const {c,d}=actionable(s,id);
  check(!c.cross&&d.kind==='report'&&d.receipt,'Сначала ознакомьтесь с аудиторским отчётом.');
  if(mode==='none'){
    check(!c.parties.length&&!c.none&&reason.trim(),'Укажите обоснование отсутствия третьих лиц.'); c.none=reason.trim();
  }else{
    files(p.files,true);
    if(mode==='add'){
      check(p.name.trim()&&p.ids.length&&p.ids.every(x=>c.issues[+x])&&new Set(p.ids).size===p.ids.length,'Укажите третье лицо и выберите пункты реестра.');
      check(!p.bin||/^\d{12}$/.test(p.bin),'БИН или ИИН должен содержать 12 цифр.');
      validDay(p.date,today(d.receipt.at));c.parties.push({...p,id:uid()});delete c.none;
    }else{
      const row=c.parties.find(x=>x.id===p.id);check(row,'Уведомление не найдено.');
      if(mode==='receipt'){
        check(!row.received,'Получение уже зарегистрировано.');validDay(p.date,row.date);row.received={date:p.date,files:p.files};
      }else{
        check(row.received&&!row.reply&&reason.trim(),'Зарегистрируйте получение и укажите позицию третьего лица.');
        validDay(p.date,row.received.date);row.reply={date:p.date,files:p.files,text:reason};
      }
    }
  }
  addLog(s,c,({none:'Подтверждено отсутствие третьих лиц',add:'Зарегистрировано уведомление третьему лицу',receipt:'Подтверждено получение уведомления',position:'Зарегистрирована позиция третьего лица'})[mode],d);
}

// The receipt is a fact about one version. The task is derived from its answers every time the
// case is opened. Never persist a second "needs signature" flag next to the answer history.
export type NextTask =
  | 'signReport' | 'signAct' | 'appealDraft' | 'sendAppeal'
  | 'answer' | 'requestDraft' | 'measures' | 'measuresDraft' | 'reviseMeasures' | 'sendMeasures'
  | 'points' | 'revisePoints' | 'svaDraft' | 'commission' | 'recommendation' | 'reviseRecommendation';

/** Ответы по документу со всех его версий: пункты предписания сохраняют ответы при новой версии (продление срока). */
export const allReplies = (d: CabinetDocument): Reply[] =>
  [...(d.previous ?? []).flatMap((p) => p.replies), ...d.replies].sort((a, b) => a.at.localeCompare(b.at));

export type PointState = "accepted" | "submitted" | "returned" | "awaiting";

const isDay = (value: string | null | undefined): value is string => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-")) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

export interface PointProgress {
  state: PointState;
  /** Пункт снят с контроля по одобренному запросу. */
  removed: boolean;
  /** Срок из последнего одобренного запроса на продление. */
  approvedDeadline?: string;
}

/** Состояние пункта предписания. Принятый ответ закрывает пункт, кроме одобренного продления срока:
 *  оно оставляет пункт на контроле с новым сроком. Иначе состояние задаёт последний ответ объекта. */
export function pointProgress(replies: Reply[], pointId: string): PointProgress {
  const own = replies.filter((r) => r.pointId === pointId);
  // Принятый ответ прежнего вида (меры и дата исполнения) тоже закрывает пункт
  const closing = own.find((r) => r.status === "accepted" && r.pointAction !== "extend_deadline");
  const latest = own.reduce<Reply | null>((last, r) => (!last || r.at >= last.at ? r : last), null);
  const applied = own
    .filter((r) => r.status === "accepted" && r.pointAction === "extend_deadline" && isDay(r.requestedDeadline))
    .reduce<Reply | null>((last, r) => (!last || (r.reviewedAt || r.at) >= (last.reviewedAt || last.at) ? r : last), null);
  const state: PointState = closing ? "accepted"
    : latest?.status === "returned" || latest?.status === "submitted" ? latest.status : "awaiting";
  return { state, removed: closing?.pointAction === "remove_point", approvedDeadline: applied?.requestedDeadline ?? undefined };
}

export function profOpen(d:CabinetDocument){
  const replies=allReplies(d);
  return d.points.filter(p=>['awaiting','returned'].includes(pointProgress(replies,p.id).state));
}

export function openPoints(d:AuditDoc) {
  return d.points.filter(p=>{
    const a=current(d,p.id);
    return !a || a.stage==='returned' || a.stage==='draft';
  });
}

/** One row per current document. Reading and the next executable action are separate queues. */
export function nextTask(c:Inspection, item:CabinetDocument):NextTask | undefined {
  const d=item as AuditDoc;
  if(!d.action || d.action.closed || c.status==='closed' || d.hidden ||
      c.documents.some(x=>!(x as AuditDoc).hidden && x.sourceId===d.sourceId && x.version>d.version))return;
  if(c.source==='objections'){
    if(d.kind==='recommendation'&&d.action.pending&&!d.executedOn)
      return d.rework?'reviseRecommendation':'recommendation';
    // Remarks on a draft decision are optional. Only a direct request requires an answer.
    if(d.kind==='commission-request' && d.action.pending && !c.documents.some(x=>x.kind==='final-answer'))
      return 'commission';
    return;
  }
  if(c.source==='prof'){
    if(!d.receipt || d.action.type!=='points')return;
    const awaiting=profOpen(d);
    if(awaiting.some(p=>pointProgress(allReplies(d),p.id).state==='returned'))return 'revisePoints';
    return awaiting.length?'points':undefined;
  }
  if(c.source!=='vga'&&c.source!=='sva')return;
  const svaDraft=d.kind==='prescription'&&c.source==='sva'&&current(d,'respond')?.stage==='draft';
  if(svaDraft&&!d.receipt)return 'svaDraft';
  if(!mayRespond(c,d)||requestTimeout(c,d))return;
  const a=current(d);
  if(d.action.type==='decision'){
    if(!a)return d.kind==='report'?'signReport':'signAct';
    if(d.kind==='report'&&a.choice==='object'){
      const appeal=current(d,'appeal');
      if(appeal?.stage==='draft')return 'appealDraft';
      if(appeal?.stage==='signed')return 'sendAppeal';
    }
  }
  if(d.kind==='request'){
    if(!a)return 'answer';
    if(a.stage==='draft')return 'requestDraft';
    // A failed review produces another linked request. The earlier reply is immutable.
  }
  if(d.kind==='conclusion'&&!missingBasis(c as AuditCase)){
    const measures=current(d,'measures');
    if(!measures)return 'measures';
    if(measures.stage==='draft')return 'measuresDraft';
    if(measures.stage==='returned')return 'reviseMeasures';
    if(measures.stage==='signed')return 'sendMeasures';
  }
  if(d.kind==='prescription'){
    const points=openPoints(d);
    if(points.some(p=>current(d,p.id)?.stage==='returned'))return 'revisePoints';
    if(svaDraft)return 'svaDraft';
    if(points.length)return 'points';
  }
}
