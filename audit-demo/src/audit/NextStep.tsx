import { Link } from 'react-router-dom';
import { ClipboardList, FilePenLine, RotateCcw, Send } from 'lucide-react';
import { useCabinet } from '../context';
import { Icon } from '../icons';
import type { Lang } from '../i18n';
import type { Located } from '../types';
import { current, missingBasis, nextTask, openPoints, profOpen, allReplies, pointProgress, requestTimeout, type AuditDoc, type AuditCase, type NextTask } from './domain';

type Copy = Record<NextTask, [string,string]>;
const ru:Copy = {
  signReport:['Требуется подпись','Подписать отчёт'],
  signAct:['Требуется подпись','Подписать акт'],
  appealDraft:['Черновик возражений','Подготовить и подписать'],
  sendAppeal:['Возражения подписаны, но не отправлены','Направить в АК'],
  answer:['Требуется ответ','Ответить на требование'],
  requestDraft:['Черновик ответа','Продолжить ответ'],
  measures:['Требуется ответ о мерах','Подготовить ответ'],
  measuresDraft:['Черновик ответа о мерах','Продолжить ответ'],
  reviseMeasures:['Ответ на доработке','Исправить ответ'],
  sendMeasures:['Ответ подписан, но не отправлен','Направить аудитору'],
  points:['Пункты к исполнению','Перейти к исполнению'],
  revisePoints:['Пункты на доработке','Исправить сведения'],
  svaDraft:['Черновик ответа в СВА','Продолжить ответ'],
  commission:['Требуется ответ','Ответить на запрос'],
  recommendation:['На исполнении','Направить исполнение'],
  reviseRecommendation:['На доработке','Доработать исполнение'],
};
const kk:Copy = {
  signReport:['Қол қою қажет','Есепке қол қою'],
  signAct:['Қол қою қажет','Актіге қол қою'],
  appealDraft:['Қарсылықтар жобасы','Дайындау және қол қою'],
  sendAppeal:['Қол қойылды, жіберілмеді','Комиссияға жіберу'],
  answer:['Жауап қажет','Талапқа жауап беру'],
  requestDraft:['Жауап жобасы','Жалғастыру'],
  measures:['Шаралар туралы жауап қажет','Жауап дайындау'],
  measuresDraft:['Жауап жобасы','Жалғастыру'],
  reviseMeasures:['Жауап түзетуге қайтарылды','Жауапты түзету'],
  sendMeasures:['Қол қойылды, жіберілмеді','Аудиторға жіберу'],
  points:['Орындалатын тармақтар','Орындауға өту'],
  revisePoints:['Түзетілетін тармақтар','Мәліметтерді түзету'],
  svaDraft:['ІАҚ-қа жауап жобасы','Жалғастыру'],
  commission:['Жауап қажет','Сұрауға жауап беру'],
  recommendation:['Орындалуда','Орындауды жіберу'],
  reviseRecommendation:['Пысықтауда','Орындауды пысықтау'],
};

export const taskText=(task:NextTask,lang:Lang)=>(lang==='kk'?kk:ru)[task];
export const taskHeading=(lang:Lang)=>lang==='kk'?'Әрекет қажет':'Требуют действий';
export const correcting=(task:NextTask)=>task==='reviseMeasures'||task==='revisePoints'||task==='reviseRecommendation';

export function TaskIcon({task}:{task:NextTask}){
  const Glyph=correcting(task)?RotateCcw:task==='sendAppeal'||task==='sendMeasures'?Send:
    task==='signReport'||task==='signAct'||task==='appealDraft'?FilePenLine:ClipboardList;
  return <Glyph size={16} strokeWidth={1.9} aria-hidden="true"/>;
}

// These shortcuts only open a form. The user's confirmation in that form is still required.
export function TaskButton({item,task,onClose}:{item:Located;task:NextTask;onClose?:()=>void}){
  const {lang,open}=useCabinet();
  const {c,d}=item;
  const className='button primary task-action';
  const label=taskText(task,lang)[1];
  if(task==='points'||task==='revisePoints')return (
    <Link className={className} to={'/checks/'+c.id+'?tab=execution'} onClick={onClose}>{label}<Icon name="arrow" size={15}/></Link>
  );
  return <button type="button" className={className} onClick={()=>open(task==='recommendation'||task==='reviseRecommendation'?
    {kind:'execution',id:d.id}:task==='commission'?
    {kind:'reviewRespond',id:d.id}:{kind:'response',id:d.id,taskKey:task==='svaDraft'?'respond':undefined})}>
    {label}<Icon name="arrow" size={15}/>
  </button>;
}

/** The right-hand status describes what is left for this recipient. Receipt details stay in the metadata. */
export function StepStatus({item}:{item:Located}){
  const {t,lang}=useCabinet();
  const {c}=item, d=item.d as AuditDoc;
  const task=nextTask(c,d);
  if(task){
    const count=c.source==='prof' ? profOpen(d).filter(p=>task!=='revisePoints'||pointProgress(allReplies(d),p.id).state==='returned').length : task==='points'?openPoints(d).length:task==='revisePoints'?
      openPoints(d).filter(p=>current(d,p.id)?.stage==='returned').length:0;
    return <span className={'step-label '+(correcting(task)?'revise':'needed')}>
      <TaskIcon task={task}/>{taskText(task,lang)[0]}{count>0?' · '+count:''}
    </span>;
  }
  const text=(ru:string,kk:string)=>lang==='kk'?kk:ru;
  const a=current(d), appeal=current(d,'appeal'), measures=current(d,'measures');
  let label=d.receipt?t.acknowledged:t.awaiting;
  let tone=d.receipt?'done':'waiting';
  if(requestTimeout(c,d)){
    tone='waiting';label=text('Срок истёк','Мерзімі өтті');
  }else if(appeal){
    tone=appeal.stage==='sent'?'review':'done';
    label=appeal.stage==='sent'?text('На рассмотрении в АК','Комиссия қарауында'):text('Возражения рассмотрены','Қарсылықтар қаралды');
  }else if(a?.choice){
    label=a.choice==='object'?text('Подписан с возражениями','Қарсылықтармен қол қойылды'):text('Подписан без возражений','Қарсылықсыз қол қойылды');
  }else if(measures||a){
    const stage=(measures??a)!.stage;
    tone=stage==='sent'||stage==='returned'?'review':'done';
    label=stage==='sent'?text('На рассмотрении','Қаралуда'):
      stage==='returned'?text('Выставлено новое требование','Жаңа талап қойылды'):
      stage==='partial'?text('Принято частично','Ішінара қабылданды'):
      stage==='registered'?text('Отказ зарегистрирован','Бас тарту тіркелді'):text('Ответ принят','Жауап қабылданды');
  }else if(d.kind==='prescription'&&d.receipt&&d.points.length){
    const sent=c.source==='prof'?d.points.some(p=>pointProgress(allReplies(d),p.id).state==='submitted'):d.points.some(p=>current(d,p.id)?.stage==='sent');
    tone=sent?'review':'done';
    label=sent?text('На рассмотрении','Қаралуда'):c.source==='prof'?text('Снято с контроля','Бақылаудан алынды'):text('Пункты исполнены','Тармақтар орындалды');
  }else if(d.kind==='conclusion'&&d.receipt&&missingBasis(c as AuditCase)&&c.status!=='closed'){
    tone='review';label=text('Сначала ознакомьтесь с предписанием','Алдымен нұсқамамен танысыңыз');
  }else if(c.status==='closed'&&!d.receipt){
    tone='review';label=text('Дело закрыто','Іс жабылды');
  }
  return <span className={'step-label '+tone}><Icon name={tone==='done'?'checkCircle':'clock'} size={15}/>{label}</span>;
}
