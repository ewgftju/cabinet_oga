import type {Profile} from '../types';
import {type State,type AuditCase,type AuditDoc,inspection,now,today,trainingDeadline,receiveCase,rec,seed,setAppealWindow,upgradeAudits} from './domain.ts';
import {attachRegisters,provision,provisionRecommendation} from './commission.ts';

// Each entry opens an isolated demo database. No recipient override is sent to an API.
const categories=[
  ['ao','АО','Аудиторская организация','Аудиторлық ұйым','ТОО «Северный аудит»','отчёт о квалификации','сведения об основных показателях деятельности'],
  ['pao','ПАО','Профессиональная аудиторская организация','Кәсіби аудиторлық ұйым','Объединение «Аудиторская практика»','полугодовой отчёт о деятельности','годовой отчёт о внешнем контроле качества'],
  ['opi','ОПИ','Организация публичного интереса','Қоғамдық мүдделі ұйым','АО «Учебные сети»','финансовую отчётность','документы о передаче аудиторского отчёта в депозитарий'],
  ['pob','ПОБ','Профессиональная организация бухгалтеров','Бухгалтерлердің кәсіби ұйымы','Объединение «Бухгалтерская практика»','сведения о составе организации','материалы о соблюдении кодекса этики'],
  ['opsb','ОПСБ','Организация по профессиональной сертификации бухгалтеров','Бухгалтерлерді кәсіби сертификаттау жөніндегі ұйым','Центр «Учебная сертификация»','обновлённые экзаменационные модули','материалы по программам сертификации'],
  ['po','ПО','Палата оценщиков','Бағалаушылар палатасы','Палата «Практика оценки»','сведения о деятельности палаты','материалы по приёму документов на квалификационный экзамен'],
  ['oc','ОЦ','Оценщик','Бағалаушы','Оценщик «Учебный пример»','отчёт об оценке','сведения о членстве в палате'],
];
export const professions=(kk:boolean)=>Object.fromEntries(categories.map(row=>[row[1],row[kk?3:2]]));
export const profiles:Record<string,Profile>={
  state:rec,
  quasi:{...rec,sector:'quasi',id:'000000001002',name:'ГКП «Учебный транспорт»'},
};
categories.forEach(([key,category,,,name],i)=>{
  profiles[key]={...rec,sector:'private',directions:['prof','objections'],id:'00000000200'+(i+1),
    idType:category==='ОЦ'?'iin':'bin',category,name};
});
export function profileKey(url:URL,previous:string|null){
  const explicit=url.searchParams.get('object');
  const selected=explicit&&Object.hasOwn(profiles,explicit)?explicit:
    previous&&Object.hasOwn(profiles,previous)?previous:'state';
  const src=url.searchParams.get('source');
  if(src==='prof' && !profiles[selected].category)return 'ao';
  if((src==='vga'||src==='sva') && profiles[selected].category)return 'state';
  return selected;
}

const titles:Record<string,string>={
  notice:'Уведомление о начале профилактического контроля',
  'appointment-act':'Акт о назначении профилактического контроля',
  checklist:'Проверочный лист',
  'article-155':'Права и обязанности субъекта контроля (статья 155)',
  'additional-act':'Дополнительный акт о продлении срока',
  'refusal-protocol':'Протокол об отказе в принятии акта',
  'result-act':'Акт о результатах профилактического контроля',
  'objection-result':'Результаты рассмотрения возражения',
  prescription:'Предписание об устранении выявленных нарушений',
};
function control(key:string,mode:'main'|'start'|'clean'):AuditCase{
  const profile=profiles[key], category=profile.category!;
  const index=categories.findIndex(row=>row[0]===key);
  const row=categories[index], fields=row.slice(5);
  const initial=mode==='start',closed=mode==='clean';
  const num=String((closed?80:initial?70:60)+index+1).padStart(3,'0');
  const id='prof-'+key+(mode==='main'?'':'-'+mode);
  const day=(n:number)=>'2026-'+(closed?'10':'12')+'-'+String(n).padStart(2,'0');
  const planned=new Date(Date.now()+35*86400000).toISOString().slice(0,10);
  const c:AuditCase={id,applicant:true,number:'ПК-2026-'+num,category,source:'prof',
    title:'Профилактический контроль с посещением · '+category+(initial?' · Начало проверки':closed?' · Без нарушений':''),
    issuer:'ДВГА по городу Астана',start:initial?planned:day(4),end:initial?null:day(closed?18:22),
    status:closed?'closed':initial?'active':'execution',cross:false,parties:[],documents:[],issues:[]};
  const codes=fields.map((_,i)=>category==='ОЦ'?'Пункт '+(i+1):category+'-0'+(i+1));
  const details=fields.map((v,i)=>codes[i]+'. В представленных материалах не удалось подтвердить '+v+'.');
  const doc=(kind:string,n:number,detail:string,read=false)=>{
    const issuedOn=initial?today():kind==='notice'?'2026-'+(closed?'08':'10')+'-26':day(n);
    const sentAt=initial?now():issuedOn+'T04:00:00.000Z';
    const d:AuditDoc={id:id+'-'+kind+'-1',sourceId:kind,kind,title:titles[kind],version:1,hidden:initial&&kind!=='notice',
      number:num+'/'+String(c.documents.length+1).padStart(2,'0'),issuedOn,sentAt,receivedAt:sentAt,
      basis:'Профилактический контроль за II полугодие 2026 года. Категория — '+row[2]+'.',detail,
      receipt:read||closed?{actor:profile.actor,at:issuedOn+'T06:00:00.000Z'}:null,history:{},action:null,points:[],replies:[]};
    c.documents.push(d);return d;
  };
  doc('notice',initial?23:1,'Уведомляем о предстоящем посещении. Подготовьте '+fields.join(' и ')+'.',!initial);

  doc('appointment-act',4,'Назначено проведение профилактического контроля. Проверяемый период — первое полугодие 2026 года.',!initial);
  doc('article-155',4,'Права и обязанности субъекта при проведении контроля.',!initial);
  if(key!=='oc')doc('checklist',5,fields.map((v,i)=>codes[i]+'. Проверить '+v+'.').join('\n'),!initial);
  if(initial)return c;
  if(!closed)doc('additional-act',12,'Срок проведения контроля продлён до 22 декабря 2026 года для изучения дополнительных материалов.');
  if(!closed && key==='pao')doc('refusal-protocol',13,'В учебном примере зафиксирован отказ представителя принять дополнительный акт при вручении.');
  const act=doc('result-act',closed?18:20,closed?'В ходе проверки нарушений не выявлено. Предписание не выносится.':details.join('\n'),key==='ao');
  if(closed)return c;
  act.complaint={knownOn:null,deadline:null,available:false,relatedAct:null,points:[
    {kind:'act-point',id:'act:6',number:'6',code:'',title:'Сведения о результатах профилактического контроля',detail:act.detail},
    ...details.map((detail,i)=>({kind:'violation' as const,id:'finding:'+(i+1),number:String(i+1),title:'Нарушение '+(i+1),code:codes[i],detail}))
  ]};
  if(act.receipt)setAppealWindow(act,today(act.receipt.at));
  if(key==='opi')doc('objection-result',21,'Возражение по результатам контроля рассмотрено. Материалы приобщены к делу. Выводы акта оставлены в силе.');
  const order=doc('prescription',22,'Представьте материалы по каждому пункту. Для снятия пункта с контроля укажите основание, для продления выберите желаемую дату.',key==='opi');
  if(key==='ao'){
    // Registration of package 2 releases the points as a new delivery under the same logical id.
    const previous:AuditDoc={...order,detail:'Предписание направлено для ознакомления. Пункты поступят после регистрации второго пакета в ЕР СОП.',
      basis:'Первичное направление субъекту. Пункты пока не переданы на исполнение.',history:{},replies:[]};
    c.documents.splice(c.documents.indexOf(order),0,previous);
    order.version=2;
    order.id=id+'-prescription-2';
    order.sentAt=order.receivedAt=day(22)+'T07:00:00.000Z';
    order.basis='Пакет № 2 зарегистрирован в ЕР СОП. Пункты переданы на исполнение.';
  }
  order.points=fields.map((v,i)=>({id:'point-'+(i+1),text:'Представить '+v,deadline:trainingDeadline(i)}));
  order.action={type:'points',options:[],allowRefusal:false,deadline:order.points.at(-1)!.deadline,pending:true};
  order.complaint={knownOn:null,deadline:null,available:false,relatedAct:{number:act.number,issuedOn:act.issuedOn!},
    points:order.points.map((p,i)=>({id:'prescription:'+p.id,kind:'prescription-point',number:String(i+1),code:codes[i],title:p.text,detail:details[i]}))};
  if(order.receipt)setAppealWindow(order,today(order.receipt.at));
  return c;
}
export function initialState(key:string):State{
  if(key==='state')return seed();
  if(!Object.hasOwn(profiles,key))throw Error('Неизвестный учебный объект.');
  return {profile:profiles[key],cases:[],log:[],feed:[]};
}
export function upgrade(s:State,key:string){
  if(!Object.hasOwn(profiles,key)||s.profile.id!==profiles[key].id)throw Error('Объект не совпадает с учебным профилем.');
  if((s.revision??0)>=4)return s;
  const at=now(),day=today(at);
  const add=(c:AuditCase)=>receiveCase(s,profiles[key].id,c);
  if(key==='state'){
    if((s.revision??0)<2){upgradeAudits(s);provision(s,at,day)}
    if((s.revision??0)<3)provisionRecommendation(s,at,day);
    const variants=[
      ['vga',43,'Аудит финансовой отчётности по основным средствам','Плановая','Совместная',true],
      ['sva',44,'Аудит соответствия при исполнении договоров','Плановая','Совместная',false],
      ['sva',45,'Аудит финансовой отчётности по расчётам с поставщиками','Внеплановая','Совместная',true],
      ['vga',48,'Аудит соответствия при приёмке техники','Внеплановая','Совместная',false],
      ['vga',49,'Аудит соответствия при поставке оборудования','Плановая','Параллельная',false],
      ['sva',50,'Аудит финансовой отчётности по складским остаткам','Плановая','Параллельная',true],
      ['vga',54,'Аудит финансовой отчётности по результатам инвентаризации','Внеплановая','Параллельная',true],
      ['sva',55,'Аудит соответствия при учёте имущества','Внеплановая','Параллельная',false],
    ] as const;
    for(const [source,number,title,plan,kind,electronic] of variants){
      const c=inspection(source,'main',{number,title});
      c.check=[kind,plan.toLowerCase(),electronic?'электронная':'традиционная'].join(' · ');
      const instruction=c.documents[0];
      instruction.detail+=' '+(kind==='Совместная'?'Совместно с управлением финансов.':'Сопоставить результаты проверки с данными второго органа.');
      // Separate stages make the examples usable without repeating eight identical sets.
      const stage=plan==='Внеплановая'?'request':kind==='Совместная'?'report':'prescription';
      const stop=c.documents.find(d=>d.kind===stage&&d.version===(stage==='request'?2:1))!;
      c.documents=c.documents.filter(d=>d.sentAt<=stop.sentAt||d.kind==='result'&&stage==='report');
      if(stage!=='prescription')c.status='active';
      c.end=stop.sentAt.slice(0,10);
      for(const d of c.documents){
        if(!d.hidden&&d.kind!=='request'&&d.sentAt<stop.sentAt&&!['report','conclusion'].includes(d.kind))
          d.receipt={actor:s.profile.actor,at:d.sentAt.replace('05:00','08:30')};
        if(d===stop&&electronic)d.receipt={actor:s.profile.actor,at:d.sentAt.replace('05:00','09:30')};
      }
      if(stage!=='request')c.documents=c.documents.filter(d=>d.kind!=='request');
      if(stage==='prescription'){
        const report=c.documents.find(d=>d.kind==='report')!;
        report.receipt={actor:s.profile.actor,at:report.sentAt.replace('05:00','08:30')};
        const signedAt=report.sentAt.replace('05:00','09:00');
        report.history.reply=[{id:report.id+'-signed',stage:'accepted',choice:'sign',version:1,at:signedAt,signedAt,
          text:'',files:[],rows:[]}];
        report.action!.pending=false;
      }
      add(c);
    }
  }else if(key==='quasi'){
    add(inspection('vga','main',{number:46,title:'Аудит соответствия при закупке оборудования'}));
    add(inspection('sva','main',{number:47,title:'Аудит финансовой отчётности по учёту имущества'}));
  }else{
    add(control(key,'main'));
    if(key==='ao'){add(control(key,'start'));add(control(key,'clean'))}
  }
  for(const c of s.cases)if((c.source==='vga'||c.source==='sva')&&!c.check){
    c.check=c.cross?'Встречная':c.id==='vga-42'||c.id==='sva-41'?'Основная · внеплановая · традиционная':'Основная · плановая · электронная';
  }
  attachRegisters(s);
  s.log.sort((a,b)=>b.at.localeCompare(a.at));s.feed.sort((a,b)=>b.created_at.localeCompare(a.created_at));
  s.revision=4;
  return s;
}
