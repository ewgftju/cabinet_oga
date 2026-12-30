import {StepStatus,TaskButton} from './NextStep';
import {useState} from 'react';
import {Dialog, DialogHeader} from '../components/Dialog';
import {findDocument, useCabinet} from '../context';
import type {CabinetDocument,Inspection} from '../types';
import {dateText, stampText} from '../format';
import {nextTask,requestTimeout,missingBasis,mayRespond,blank, current, dispatch, routeName, stateLabels, today, type Answer,type AuditCase,type AuditDoc, type Line,type Packet} from './domain';
import {change} from './store';

export function labelFor(item:CabinetDocument){
  const d=item as AuditDoc;
  const a=current(d), appeal=current(d,'appeal');
  if(d.kind==='prescription')return 'Исполнение пунктов';
  if(d.kind==='conclusion')return 'Ответ о принятых мерах';
  if(d.kind==='request')return a&&a.stage!=='draft'?'Открыть ответ':'Предоставить сведения или отказать';
  if(appeal)return 'Открыть возражения';
  if(a)return 'Посмотреть решение о подписании';
  return d.kind==='report'?'Подписать отчёт':'Подписать акт';
}
export function Downloads({files}:{files:File[]}){
  return <div className="audit-files">{files.map((f,i)=><button key={i} type="button" className="text-button" onClick={()=>{
    const a=document.createElement('a');a.href=URL.createObjectURL(f);a.download=f.name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
  }}>{f.name} · {Math.max(1,Math.round(f.size/1024))} КБ</button>)}</div>
}
export function Upload({files,set,label='Подтверждающие документы'}:{files:File[];set:(v:File[])=>void;label?:string}){
  return <div><label>{label}<span className="file-pick">Выбрать файлы<input type="file" multiple onChange={e=>{set([...files,...Array.from(e.target.files??[])]); e.target.value=''}}/></span></label>
    {files.map((f,i)=><div key={i} className="audit-file">{f.name}<button type="button" className="text-button" onClick={()=>set(files.filter((_,idx)=>i!==idx))}>Убрать</button></div>)}</div>
}
export function Picker({c,value,set}:{c:AuditCase;value:string[];set:(v:string[])=>void}){
  return <fieldset><legend>Пункты реестра нарушений *</legend>{c.issues.map((text,i)=><label className="audit-option" key={text}>
    <input type="checkbox" checked={value.includes(String(i))} onChange={e=>set(e.target.checked?[...value,String(i)]:value.filter(x=>x!==String(i)))}/>{i+1}. {text}</label>)}</fieldset>
}
function Summary({a,c}:{a:Answer;c:AuditCase}){
  return <div className="audit-summary">
    <div className="audit-row"><b>{a.choice?(a.choice==='sign'?'Подписано без возражений':'Подписано с возражениями'):stateLabels[a.stage]}</b><small>Версия {a.version} · {stampText(a.at,'ru')}</small></div>
    {a.points?.map(x=><p key={x}>{Number(x)+1}. {c.issues[+x]}</p>)}
    {a.text&&<p>{a.text}</p>}
    <Downloads files={a.files}/>
    {a.rows.map(r=><div key={r.id}><b>{r.text}</b>{r.date&&<p>Дата исполнения — {dateText(r.date,'ru')}</p>}
      <p>{r.refused?'Отказ — ':''}{r.note}</p><Downloads files={r.files}/>{r.outcome&&<small>{r.outcome}</small>}</div>)}
    {a.signedAt&&<small>Учебная подпись · {stampText(a.signedAt,'ru')}</small>}
    {a.sentAt&&!a.choice&&<small>Направлено · {stampText(a.sentAt,'ru')}</small>}
    {a.reason&&<div className="audit-note">{a.reason}</div>}
  </div>
}
export function AuditDialog({id,onClose,taskKey}:{id:string;onClose:()=>void;taskKey?:string}){
  const {data}=useCabinet(), found=findDocument(data,id);
  if(!found||found.latest)return null;
  const d=found.d as AuditDoc,c=found.c as AuditCase;
  const key=taskKey??(d.kind==='conclusion'?'measures':current(d,'appeal')?'appeal':'reply');
  return <Work key={id+key+(current(d,key)?.id??'')+(current(d,key)?.stage??'')} d={d} c={c} name={key} onClose={onClose}/>;
}
function Work({c,d,name,onClose}:{c:AuditCase;d:AuditDoc;name:string;onClose:()=>void}){
  const {refresh,open,notify}=useCabinet();
  const a=current(d,name), prior=d.history[name]??[], point=d.points.find(p=>p.id===name);
  const decide=d.action?.type==='decision'&&name==='reply', appeal=name==='appeal', measures=name==='measures';
  const direct=name==='respond'&&c.source==='sva'&&d.kind==='prescription';
  const blocked=direct?undefined:measures?missingBasis(c):!mayRespond(c,d)?d:undefined;
  const expired=requestTimeout(c,d);
  const request=d.kind==='request', editable=!expired&&c.status!=='closed'&&(!a||a.stage==='draft'||(direct&&a.stage==='delivered')||(a.stage==='returned'&&!request));
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [p,setP]=useState<Packet>(()=>direct&&a?.stage==='delivered'?blank():a??{...blank(),rows:(request?d.points:point?[point]:[]).map(x=>({id:x.id,text:x.text,note:'',files:[],date:point?today():undefined}))});
  const patch=(part:Partial<Packet>)=>{setError('');setP({...p,...part})};
  const row=(id:string,v:Partial<Line>)=>patch({rows:p.rows.map(r=>r.id===id?{...r,...v}:r)});
  const save=async(what:'draft'|'sign'|'send'|'review'|'reopen')=>{
    if(busy)return;
    setBusy(true);setError('');
    try{
      await change(s=>dispatch(s,d.id,name,what,p,a?.id));
      await refresh();
      notify(what==='reopen'?'Создана новая редакция ответа':what==='review'?'Получен результат рассмотрения':what==='draft'?'Черновик сохранён':
        what==='sign'?decide&&p.choice==='object'&&d.kind==='report'?'Создан проект возражений':'Документ подписан в учебном режиме':appeal?'Возражения направлены в АК':'Отправлено аудитору');
      if(what==='draft'||(direct&&what==='send')||(decide&&what==='sign'&&p.choice==='sign'))onClose();
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  };
  return <Dialog className="audit-dialog" onClose={onClose}>
    <DialogHeader title={routeName(name,d)} sub={c.number+' · '+d.title+' № '+d.number} onClose={onClose}/>
    <div className="audit-form">
      {blocked?<div className="audit-note">Сначала подтвердите ознакомление с документом «{blocked.title}» № {blocked.number}.</div>:<>
        {appeal&&<div className="audit-note">Отчёт подписан с возражениями. Получатель — Апелляционная комиссия.
          <details><summary>Решение по отчёту</summary><Summary a={current(d)!} c={c}/></details></div>}
        {direct&&<div className="audit-note">В СВА можно направить текст или файл по предписанию. Сведения по пунктам и подписанный ответ о принятых мерах оформляются отдельно.</div>}
        {measures&&<div className="audit-note">Получатель — {c.issuer}. Основания — {c.documents.filter(x=>['conclusion','prescription'].includes(x.kind)).map(x=>x.title+' № '+x.number+' (версия '+x.version+')').join(', ')}. Сведения по отдельным пунктам доступны на вкладке «Исполнение».</div>}
        {point&&<div className="audit-note">{point.text}. Срок до {dateText(point.deadline,'ru')}.</div>}
        {expired&&<div className="audit-note">{expired}</div>}
        {prior.filter(x=>expired||x.stage!=='draft').map(x=><Summary c={c} a={x} key={x.id}/>)}
        {editable&&<>
          {decide&&<fieldset><legend>Вариант подписания *</legend>
            {['sign','object'].map((value,i)=><label key={value} className="audit-option">
              <input type="radio" name="decision" value={value} checked={p.choice===value} onChange={()=>patch({choice:value})}/>
              {i?'Подписать с возражениями':'Подписать без возражений'}</label>)}
            <small>После подписания изменить решение нельзя.</small></fieldset>}
          {appeal&&<Picker c={c} value={p.points??[]} set={points=>patch({points})}/>}
          {request&&p.rows.map((r,i)=><fieldset key={r.id}><legend>{i+1}. {r.text}</legend>
            <div className="audit-options">{[false,true].map(flag=><label key={String(flag)} className="audit-option">
              <input type="radio" name={r.id} checked={!!r.refused===flag} onChange={()=>row(r.id,{refused:flag,note:'',files:[]})}/>
              {flag?'Отказать':'Предоставить сведения'}</label>)}</div>
            <label>{r.refused?'Обоснование отказа *':c.cross?'Сведения или вложение *':'Комментарий'}
              <textarea rows={2} value={r.note} onChange={e=>row(r.id,{note:e.target.value})}/></label>
            {!r.refused&&<Upload label={c.cross?'Документы':'Документы по пункту *'} files={r.files} set={files=>row(r.id,{files})}/>}
          </fieldset>)}
          {!request&&<>
            <label>{direct?'Текст ответа':decide?(p.choice==='object'?'Обоснование *':'Комментарий'):appeal?'Доводы по оспариваемым пунктам *':'Принятые меры *'}
              <textarea rows={4} value={p.text} onChange={e=>patch({text:e.target.value})}/></label>
            {point&&<label>Дата исполнения *<input type="date" max={today()} min={d.sentAt.slice(0,10)} value={p.rows[0]?.date??''} onChange={e=>row(point.id,{date:e.target.value})}/></label>}
            {(!decide||p.choice==='object')&&<Upload label={'Подтверждающие документы'+(point?' *':'')} files={p.files} set={files=>patch({files})}/>}
          </>}
          <small>До 10 файлов по 8 МБ, всего до 25 МБ. Используйте только учебные материалы.</small>
          {(decide||appeal||measures)&&<small>Учебное подписание без ЭЦП. Отправка выполняется только внутри этого стенда.</small>}
        </>}
        {request&&c.cross&&editable&&<div className="audit-note">По встречному требованию достаточно текста или файла. Для отказа укажите обоснование.</div>}
        {a?.stage==='sent'&&<div className="audit-note">Документ направлен. При обновлении статуса стенд имитирует ответ {appeal?'Апелляционной комиссии':'аудитора'}.</div>}
        {a?.stage==='signed'&&<div className="audit-note">Подписанная редакция готова к отправке. {measures?'Для изменений создайте новую редакцию и подпишите её повторно.':'Изменение содержания недоступно.'}</div>}
      </>}
    </div>
    <footer className="audit-footer">
      {error&&<div className="audit-error" role="alert">{error}</div>}
      <button type="button" className="button outline" onClick={onClose}>Закрыть</button>
      {measures&&a?.stage==='signed'&&!blocked&&<button className="button outline" disabled={busy} onClick={()=>save('reopen')}>Редактировать</button>}
      {blocked?<button className="button primary" onClick={()=>open({kind:'document',id:blocked.id})}>Открыть документ</button>:
        editable?<>{!decide&&<button className="button outline" disabled={busy} onClick={()=>save('draft')}>Сохранить черновик</button>}
          <button className="button primary" disabled={busy} onClick={()=>save(decide||measures||appeal?'sign':'send')}>
            {decide||measures||appeal?'Подписать':direct?'Направить в СВА':request?'Направить ответ':'Направить аудитору'}</button></>:
        a?.stage==='signed'?<button disabled={busy} className="button primary" onClick={()=>save('send')}>{appeal?'Направить в АК':'Направить аудитору'}</button>:
        a?.stage==='sent'?<button className="button primary" disabled={busy} onClick={()=>save('review')}>Обновить статус</button>:null}
    </footer>
  </Dialog>
}
export function AuditExecution({item}:{item:Inspection}){
  const c=item as AuditCase,{open}=useCabinet();
  const d=c.documents.find(x=>x.kind==='prescription')!, conclusion=c.documents.find(x=>x.kind==='conclusion');
  const measuresTask=conclusion&&nextTask(c,conclusion);
  return <section className="panel"><div className="panel-heading"><h2>{d.title} № {d.number}</h2></div>
    {c.source==='sva'&&(c.status!=='closed'||current(d,'respond'))&&<div className="audit-section audit-row">
      <div><strong>Ответ на предписание СВА</strong><p>{current(d,'respond')?stateLabels[current(d,'respond')!.stage]:'Текст или файл по предписанию в целом'}</p></div>
      <button className="button outline" onClick={()=>open({kind:'response',id:d.id,taskKey:'respond'})}>{current(d,'respond')?'Открыть ответ на предписание':'Предоставить ответ'}</button>
    </div>}
    {!d.receipt&&<div className="audit-section"><button className="button primary" onClick={()=>open({kind:'document',id:d.id})}>Ознакомиться с документом</button></div>}
    {d.points.map((p,i)=>{
      const a=current(d,p.id);
      return <div key={p.id} className="audit-section audit-row"><div><strong>Пункт {i+1}. {p.text}</strong>
        <p>Срок до {dateText(p.deadline,'ru')} · {a?stateLabels[a.stage]:'Ожидается ответ'}</p>
        {a?.reason&&<div className="audit-note">{a.reason}</div>}</div>
        <button className={a?.stage==='returned'?'button primary':'button outline'} disabled={!d.receipt} onClick={()=>open({kind:'response',id:d.id,taskKey:p.id})}>
        {a?.stage==='returned'?'Исправить сведения':a?.stage==='draft'?'Продолжить ответ':a?'Открыть ответ':'Сообщить о мерах'}</button></div>
    })}
    {conclusion&&<div className="audit-section audit-row"><div><strong>Ответ о принятых мерах по делу</strong>
      <p><StepStatus item={{c,d:conclusion}}/></p></div>
      {measuresTask?<TaskButton item={{c,d:conclusion}} task={measuresTask}/>:
        <button className="button outline" onClick={()=>open({kind:conclusion.receipt?'response':'document',id:conclusion.id})}>{conclusion.receipt?'Открыть ответ':'Ознакомиться с основанием'}</button>}</div>}
  </section>
}
