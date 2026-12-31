import {useState} from 'react';
import {ExecutionSection} from '../components/ExecutionSection';
import {allReplies,executionDocuments,pointProgress,useCabinet} from '../context';
import {reviewPoints} from './professional';
import {change} from './store';
import type {Inspection} from '../types';

export function ProfExecution({c}:{c:Inspection}){
  const {open,notify,refresh,t,lang}=useCabinet();
  const [busy,setBusy]=useState(false);
  async function update(id:string){
    setBusy(true);
    try{await change(s=>reviewPoints(s,id));await refresh();notify(lang==='kk'?'Мәртебе жаңартылды':'Статус обновлён')}
    catch(e){notify((e as Error).message)}finally{setBusy(false)}
  }
  return <>{executionDocuments(c).map(d=>{
    if(!d.receipt&&c.status!=='closed')return <section key={d.id} className="panel audit-section audit-row">
      <strong>{lang==='kk'?'Алдымен нұсқамамен танысыңыз':'Сначала подтвердите ознакомление с предписанием'}</strong>
      <button type="button" className="button primary" onClick={()=>open({kind:'document',id:d.id})}>{t.open}</button>
    </section>;
    const waiting=d.points.some(p=>pointProgress(allReplies(d),p.id).state==='submitted');
    return <div key={d.id}>
      {waiting&&c.status!=='closed'&&<section className="panel audit-section audit-row">
        <strong>{lang==='kk'?'Сұрау қаралуда':'Запрос на рассмотрении у проверяющего'}</strong>
        <button type="button" className="button outline" disabled={busy} onClick={()=>update(d.id)}>
          {lang==='kk'?'Мәртебені жаңарту':'Обновить статус'}
        </button>
      </section>}
      <ExecutionSection c={{...c,documents:[d]}}/>
    </div>;
  })}</>;
}
