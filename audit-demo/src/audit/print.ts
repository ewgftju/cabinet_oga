import {PDFDocument,rgb} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type {AuditCase,AuditDoc} from './domain';
import type {Profile,SubmittedComplaint} from '../types';
import {dateText} from '../format';

export async function pdf(c:AuditCase,d:AuditDoc,profile:Profile,complaint?:SubmittedComplaint){
  const doc=await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font=await doc.embedFont(await (await fetch('/LiberationSerif-Regular.ttf')).arrayBuffer(),{subset:true});
  doc.setTitle(complaint?'Жалоба № '+complaint.number:d.title+' № '+d.number); doc.setAuthor('SAQ · Учебный пример');
  const ink=rgb(.04,.16,.25),gray=rgb(.32,.39,.46);
  const width=595, height=842;
  let page=doc.addPage([width,height]), y=785;
  function line(s:string,size=13,center=false,color=ink){
    if(y<80){page=doc.addPage([width,height]);y=785}
    page.drawText(s,{font,size,x:center?(width-font.widthOfTextAtSize(s,size))/2:58,y,color});y-=size*1.45;
  }
  function block(s:string,size=13,center=false){
    for(const p of s.split('\n')){
      let row='';
      for(const token of p.split(/\s+/).flatMap(t=>t.match(/.{1,36}/gu)??[])){
        if(font.widthOfTextAtSize(row+' '+token,size)>478){line(row,size,center);row=''}
        row+=(row?' ':'')+token;
      }
      line(row,size,center);
    }
    y-=8;
  }
  line('SAQ     /     '+c.number+'      •      Учебный документ',12,false,gray);
  page.drawLine({start:{x:58,y},end:{x:537,y},color:ink,thickness:0.9});y-=36;
  const recipient=profile.name+'\n'+(profile.idType==='iin'?'ИИН ':'БИН ')+profile.id+', '+(profile.region??'');
  if(complaint){
    block('В Апелляционную комиссию',14,true);
    block('Жалоба № '+complaint.number+' от '+dateText(complaint.submittedAt,'ru'),16,true);
    block('Заявитель — '+recipient+'\n'+complaint.postalAddress);
    block(d.title+' № '+d.number+' · версия '+d.version+' · '+c.issuer);
    complaint.grounds.forEach(g=>{
      block((g.point?.title??'')+'\n'+g.circumstances);
      block('Приложения — '+g.attachments.map(f=>f.filename).join(', '),11);
    });
    block(complaint.other);
    block(complaint.leaderPosition+' · '+complaint.leader+' · Учебная подпись',12);
  }else{
  block(c.issuer,14,true);block(d.title,19,true);
  block('№ '+d.number+' от '+dateText(d.issuedOn??d.sentAt,'ru')+'     ·     Версия '+d.version,13,true);y-=20;
  block('Получатель — '+recipient);
  block(c.title+'\n'+(c.source==='objections'?'Дата регистрации обращения — '+dateText(c.start,'ru'):'Период проведения с '+dateText(c.start,'ru')+(c.end?' по '+dateText(c.end,'ru'):'')));y-=10;
  if(c.check)block(c.check);
  block(d.detail);
  d.points.forEach((p,i)=>block((i+1)+'. '+p.text+'. Срок до '+dateText(d.kind==='request'?d.action!.deadline!:p.deadline,'ru')+'.'));
  y-=20;block(d.basis,12);
  }
  for(const p of doc.getPages())p.drawText('Демонстрационный экземпляр. Не является официальным документом.',{x:58,y:40,font,size:11,color:gray});
  return URL.createObjectURL(new Blob([new Uint8Array(await doc.save())],{type:'application/pdf'}));
}
