import {StepStatus,TaskButton} from "./NextStep";
import {useEffect,useState} from 'react';
import {useCabinet} from '../context';
import {Picker, Upload, Downloads, labelFor} from './Actions';
import {db, change,reset} from './store';
import {recordParty, today,current,nextTask,type Event,type Party,type AuditCase} from './domain';
import {dateText,stampText} from '../format';
import type {Inspection} from '../types';

export function Timeline({item}:{item:Inspection}){
  const [all,setAll]=useState<Event[]>([]);
  useEffect(()=>{let live=true;db().then(s=>{if(live)setAll(s.log.filter(x=>x.caseId===item.id))});return()=>{live=false}},[item]);
  return <section className="panel"><div className="panel-heading"><h2>История дела</h2></div>
  {all.map(event=>{
    const doc=item.documents.flatMap(d=>[d,...d.previous??[]]).find(x=>x.id===event.docId);
    return <div className="audit-section" key={event.id}><strong>{event.label}</strong>
      {doc&&<p>{doc.title} № {doc.number} · версия {doc.version}</p>}
      <small>{stampText(event.at,'ru')} · {event.who}</small></div>
  })}</section>
}
export function Outgoing({item}:{item:Inspection}){
  const c=item as AuditCase,{open}=useCabinet();
  const report=c.documents.find(x=>x.kind==='report'), conclusion=c.documents.find(x=>x.kind==='conclusion');
  const order=c.documents.find(x=>x.kind==='prescription'&&current(x,'respond'));
  const appeal=report&&current(report,'appeal');
  const rows=c.documents.filter(x=>x.kind==='request'&&current(x));
  const reportTask=report&&nextTask(c,report), measuresTask=conclusion&&nextTask(c,conclusion);
  return <section className="panel"><div className="panel-heading"><h2>Ответы и возражения</h2></div>
    {report&&<div className="audit-section audit-row"><div><strong>Возражения к аудиторскому отчёту</strong>
      <p>{appeal||reportTask?<StepStatus item={{c,d:report}}/>:current(report)?'Отчёт подписан без возражений.':'Проект будет создан при подписании отчёта с возражениями.'}</p></div>
      {reportTask?<TaskButton item={{c,d:report}} task={reportTask}/>:
        <button className="button outline" onClick={()=>open({kind:appeal?'response':'document',id:report.id})}>{appeal?'Открыть возражения':'Открыть отчёт'}</button>}</div>}
    {conclusion&&<div className="audit-section audit-row"><div><strong>Ответ о принятых мерах</strong><p><StepStatus item={{c,d:conclusion}}/></p></div>
      {measuresTask?<TaskButton item={{c,d:conclusion}} task={measuresTask}/>:
        <button className="button outline" onClick={()=>open({kind:conclusion.receipt?'response':'document',id:conclusion.id})}>{conclusion.receipt?'Открыть ответ':'Ознакомиться с основанием'}</button>}</div>}
    {order&&<div className="audit-section audit-row"><div><strong>Ответ на предписание СВА № {order.number}</strong><p>{current(order,'respond')!.stage==='draft'?'Черновик ответа в СВА':'Ответ направлен в СВА'}</p></div>
      <button className="button outline" onClick={()=>open({kind:'response',id:order.id,taskKey:'respond'})}>Открыть ответ на предписание</button></div>}
    {rows.map(d=>{
      const task=nextTask(c,d);
      return <div key={d.id} className="audit-section audit-row"><div><strong>Ответ на требование № {d.number}</strong><p><StepStatus item={{c,d}}/></p></div>
        {task?<TaskButton item={{c,d}} task={task}/>:
          <button className="button outline" onClick={()=>open({kind:'response',id:d.id})}>{labelFor(d)}</button>}</div>
    })}
  </section>
}
export function ThirdParties({item}:{item:Inspection}){
  const c=item as AuditCase,{open,refresh,notify}=useCabinet(),report=c.documents.find(x=>x.kind==='report')!;
  const initial=():Party=>({id:'',name:'',bin:'',ids:[],files:[],date:today()});
  const [p,set]=useState<Party>(initial),[reason,explain]=useState(''),[error,fail]=useState(''),[busy,wait]=useState(false);
  type Mode='add'|'none'|'receipt'|'position';
  const [mode,select]=useState<Mode|null>(null);
  const choose=(next:Mode|null,id='')=>{fail('');select(next);explain('');set({...initial(),id})};
  const save=async()=>{
    if(!mode||busy)return;wait(true);fail('');
    try{
      await change(s=>recordParty(s,report.id,mode,p,reason));await refresh();choose(null);notify('Сведения сохранены.');
    }catch(e){fail((e as Error).message)}finally{wait(false)}
  };
  return <section className="panel"><div className="panel-heading"><h2>Третьи лица</h2></div>
    {!report.receipt?<div className="audit-section"><p>Раздел доступен после ознакомления с аудиторским отчётом.</p>
      <button className="button outline" onClick={()=>open({kind:'document',id:report.id})}>Открыть отчёт</button></div>:<>
      {c.none&&<div className="audit-section"><strong>Подтверждено отсутствие третьих лиц</strong><p>{c.none}</p></div>}
      {c.parties.map(row=><div className="audit-section" key={row.id}>
        <strong>{row.name} {row.bin}</strong><p>Уведомление от {dateText(row.date,'ru')} · Пункты {row.ids.map(i=>+i+1).join(', ')}</p><Downloads files={row.files}/>
        {row.received&&<><p>Получено {dateText(row.received.date,'ru')}</p><Downloads files={row.received.files}/></>}
        {row.reply?<><p>Позиция от {dateText(row.reply.date,'ru')} — {row.reply.text}</p><Downloads files={row.reply.files}/></>:
          !mode&&c.status!=='closed'&&<button className="button outline" onClick={()=>choose(row.received?'position':'receipt',row.id)}>
            {row.received?'Зарегистрировать позицию':'Зарегистрировать получение'}</button>}
      </div>)}
      {c.status!=='closed'&&(!mode?<div className="audit-section actions">
        <button className="button primary" onClick={()=>choose('add')}>Зарегистрировать уведомление</button>
        {!c.none&&!c.parties.length&&<button className="button outline" onClick={()=>choose('none')}>Третьих лиц нет</button>}</div>:
        <div className="audit-form">
          <h3>{({none:'Подтверждение отсутствия третьих лиц',add:'Регистрация уведомления',receipt:'Получение уведомления',position:'Позиция третьего лица'})[mode]}</h3>
          {mode==='add'&&<>
            <label>Наименование или ФИО *<input value={p.name} onChange={e=>set({...p,name:e.target.value})}/></label>
            <label>БИН / ИИН<input inputMode="numeric" maxLength={12} value={p.bin} onChange={e=>set({...p,bin:e.target.value})}/></label>
            <Picker c={c} value={p.ids} set={ids=>set({...p,ids})}/>
          </>}
          {(mode==='none'||mode==='position')&&<label>{mode==='none'?'Обоснование *':'Позиция третьего лица *'}<textarea value={reason} onChange={e=>explain(e.target.value)}/></label>}
          {mode!=='none'&&<>
            <label>Дата события *<input type="date" value={p.date} max={today()} min={today(report.receipt.at)} onChange={e=>set({...p,date:e.target.value})}/></label>
            <Upload label="Подтверждающий документ *" files={p.files} set={files=>set({...p,files})}/>
          </>}
          {error&&<div role="alert" className="audit-error">{error}</div>}
          <div className="actions"><button className="button outline" onClick={()=>choose(null)}>Отмена</button>
            <button className="button primary" disabled={busy} onClick={save}>{mode==='none'?'Подтвердить':'Зарегистрировать'}</button></div>
        </div>)}
    </>}
  </section>
}
export function DemoSettings(){
  const [confirm,ask]=useState(false);
  return <section className="panel"><div className="audit-section">
    <strong>Учебный кабинет ОГА</strong>
    <p>Дела, подписи и ответы сохраняются в этом браузере. Сведения не отправляются в рабочие системы. Используйте вымышленные данные и тестовые файлы.</p>
    {confirm?<><p>Вернуть начальные документы и удалить учебные ответы и вложения только выбранного объекта?</p>
      <div className="actions"><button className="button outline" onClick={()=>ask(false)}>Отмена</button>
      <button className="button primary" onClick={reset}>Сбросить учебные данные</button></div></>:
    <button className="button outline" onClick={()=>ask(true)}>Начать показ заново</button>}
  </div></section>
}
