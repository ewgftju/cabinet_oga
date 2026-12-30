import {useState} from 'react';
import {useCabinet} from '../context';
import type {CabinetDocument} from '../types';
import {reviewRecommendation} from './commission';
import {now,today} from './domain';
import {change} from './store';

export function RecommendationReview({doc}:{doc:CabinetDocument}){
  const {notify,refresh}=useCabinet();
  const [busy,setBusy]=useState(false);
  if(doc.action?.pending||doc.action?.closed||!doc.replies.length)return null;
  const update=async()=>{
    setBusy(true);
    try{
      const at=now();
      await change(s=>reviewRecommendation(s,doc.id,at,today(at)));
      await refresh();
      notify(doc.rework?'Исполнение принято':'Поступило письмо о возврате');
    }catch(e){notify((e as Error).message)}finally{setBusy(false)}
  };
  return <div className="audit-section audit-row"><p>Ответ направлен. На учебном стенде решение ДАВГА поступает при обновлении статуса.</p>
    <button className="button outline" onClick={update} disabled={busy}>Обновить статус</button></div>;
}
