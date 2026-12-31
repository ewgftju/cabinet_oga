import { useCabinet } from '../context';
import { profiles } from './training';

export const sources=['all','vga','sva','prof','objections'] as const;
export const sourceLabel=(value:string,t:ReturnType<typeof useCabinet>['t'],catalog:ReturnType<typeof useCabinet>['catalog'])=>
  value==='all'?t.allDirections:value==='vga'?t.vgaShort:value==='prof'?t.profShort:
    value==='objections'?catalog.directions.objections.name:catalog.directions.sva.short;

// Only the demo changes profiles. A reload also clears any open document and in-memory file URLs.
export function switchFor(source:string,sector:string,path:string){
  if((source==='prof'&&sector!=='private')||(['vga','sva'].includes(source)&&sector==='private')){
    location.assign(path+'?source='+source);
    return true;
  }
  return false;
}
export function TrainingPicker({inbox=false}:{inbox?:boolean}){
  const {data:{profile},catalog,lang}=useCabinet();
  const label=lang==='kk'?'Оқу объектісі':'Учебный объект';
  return <label className="training-picker">
    <span>{label}</span>
    <select aria-label={label} value={Object.keys(profiles).find(k=>profiles[k].id===profile.id)}
      onChange={e=>location.assign((inbox?'/inbox':'/checks')+'?object='+e.target.value)}>
      {Object.entries(profiles).map(([key,p])=><option key={key} value={key}>
        {p.category?'ПК · '+p.category+' — '+catalog.professions[p.category]:catalog.sectors[p.sector]}
      </option>)}
    </select>
  </label>;
}
