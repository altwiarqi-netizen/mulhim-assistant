import {manualWriting} from './writing-cleanup.js';
import {evidenceItems,isDeclaration} from './catalog-utils.js';
import {getFile} from './db.js';
import {ensureExportFont} from './export-font.js';
import {compressPdfToSmallest} from './pdf-compress.js';
import {EXPORT_FONT_FAMILY, PDF_BODY_FONT, validatePdfSize, wrapPdfText} from './export-rules.js';
const pdfFont = size => `${size}px "${EXPORT_FONT_FAMILY}"`;
const {PDFDocument,rgb,StandardFonts}=PDFLib;
// Only the printed cover guide is cleared; participant fields and the page frame stay intact.
// Initiative guidance is on its separate instruction page, already excluded from evidence exports.
const coverGuideTop={
 'school-public':658,'school-private':658,educator:657,teacher:646,
 administrator:657,student:609,'student-disability':609,ambassador:597,
};
function canvas(w=595.32,h=841.92){
 const c=document.createElement('canvas');c.width=Math.ceil(w*2);c.height=Math.ceil(h*2);const g=c.getContext('2d');g.scale(2,2);g.direction='rtl';g.textAlign='right';g.fillStyle='#152c43';
 function mark(x0,y0,x1,y1){const a=c.ink;c.ink=a?[Math.min(a[0],x0),Math.min(a[1],y0),Math.max(a[2],x1),Math.max(a[3],y1)]:[x0,y0,x1,y1];}
 const fillText=g.fillText.bind(g),fillRect=g.fillRect.bind(g);
 g.fillText=(text,x,y,maxWidth)=>{const size=parseFloat(g.font)||14,measured=g.measureText(String(text));const width=Math.min(measured.width,maxWidth??Infinity);const left=g.textAlign==='center'?x-width/2:g.textAlign==='left'?x:x-width;mark(left-4,y-size*1.6,x+(g.textAlign==='center'?width/2:g.textAlign==='left'?width:0)+4,y+size*.7);if(maxWidth===undefined)fillText(text,x,y);else fillText(text,x,y,maxWidth);};
 g.fillRect=(x,y,w,h)=>{mark(x,y,x+w,y+h);fillRect(x,y,w,h);};return {c,g};
}
async function encoded(c,type='image/png',quality){if(c.toBlob){const blob=await new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('تعذر تجهيز صورة الشاهد')),type,quality));return new Uint8Array(await blob.arrayBuffer());}return Uint8Array.from(atob(c.toDataURL(type,quality).split(',')[1]),v=>v.charCodeAt(0));}
const lines = wrapPdfText;
async function overlay(out,page,c){
 if(!c.ink){c.width=0;return;}const r=c.ink;const x=Math.max(0,Math.floor(r[0]*2)),y=Math.max(0,Math.floor(r[1]*2)),w=Math.min(c.width-x,Math.ceil(r[2]*2)-x),h=Math.min(c.height-y,Math.ceil(r[3]*2)-y);if(w<=0||h<=0)return;
 const crop=document.createElement('canvas');crop.width=w;crop.height=h;crop.getContext('2d').drawImage(c,x,y,w,h,0,0,w,h);page.drawImage(await out.embedPng(await encoded(crop)),{x:x/2,y:page.getHeight()-(y+h)/2,width:w/2,height:h/2});crop.width=0;c.width=0;
}
export async function buildPdf(project,cat,notify=()=>{},{signal,stopCompressionSignal,onCompressionReady}={}){
 const check=()=>{if(signal?.aborted)throw new DOMException('أُلغي التجهيز','AbortError');};const yieldUI=async()=>{check();await new Promise(resolve=>setTimeout(resolve,0));check();};
 notify('فتح القالب…',0);await yieldUI();
 notify('التحقق من خط Simplified Arabic…',1);await ensureExportFont();check();
 cat={...cat,items:evidenceItems(cat.items)};
 const src=await PDFDocument.load(await (await fetch(cat.template)).arrayBuffer());const out=await PDFDocument.create();out.setTitle('ملف مشاركة - '+(project.participant.name||cat.name));out.setProducer('مساعد جائزة ملهم');out.setCreator('مساعد جائزة ملهم');out.setSubject('أُعد هذا الملف باستخدام أداة مساعد جائزة ملهم');out.setKeywords(['مساعد جائزة ملهم','ملف مشاركة']);
 const indices=[...new Set([0,...cat.items.map(item=>item.page)])];const copied=await out.copyPages(src,indices);const templatePages=await out.embedPages(copied.slice(1));const templates=new Map(indices.slice(1).map((n,i)=>[n,templatePages[i]]));const cover=copied[0];out.addPage(cover);const guideTop=coverGuideTop[cat.id];if(guideTop!==undefined)cover.drawRectangle({x:30,y:cover.getHeight()-780,width:526,height:780-guideTop,color:rgb(1,1,1)});const {c,g}=canvas(cover.getWidth(),cover.getHeight());
 const p=project.participant;let values=cat.id==='ambassador'?[[p.name,p.nationalId,p.role],[p.organization,p.phone,p.email,p.stage]]:cat.id.startsWith('student')?[[p.name,p.nationalId,p.stage,p.organization,p.phone]]:cat.id==='initiative'?[[p.name,p.nationalId,p.role,p.organization,p.phone,p.email,'']]:[[p.name,p.nationalId,p.role,p.organization,p.stage,p.phone,p.email]];
 cat.coverRows.forEach((row,index)=>{row.rects.filter(r=>r[2]-r[0]>30).forEach((r,j)=>{const text=values[index]?.[j];if(!text)return;g.fillStyle='white';g.fillRect(r[0]+1,r[1]+1,r[2]-r[0]-2,r[3]-r[1]-2);g.fillStyle='#172f46';let size=10;g.font=pdfFont(10);while(size>5&&g.measureText(String(text)).width>r[2]-r[0]-6){size-=.5;g.font=pdfFont(size);}g.font=pdfFont(size);g.fillText(String(text),r[2]-3,(r[1]+r[3])/2+4,r[2]-r[0]-6);});});await overlay(out,cover,c);
 const determinants=cat.items.filter(item=>!isDeclaration(item)).length;let determinant=0;
 for(let index=0;index<cat.items.length;index++){
  const item=cat.items[index],decl=isDeclaration(item),entry=manualWriting(project.entries[item.id]||{},item);notify(decl?'تجهيز صفحة الإقرار…':`تجهيز المحدد ${++determinant} من ${determinants}`,Math.floor(index/cat.items.length*85));await yieldUI();
  const top=Math.min(430,Math.max(190,item.bodyTop));let page,paint,y,used=false;
  async function next(){if(paint)await overlay(out,page,paint.c);const template=templates.get(item.page);page=out.addPage([template.width,template.height]);page.drawPage(template);const w=page.getWidth(),h=page.getHeight();if(item.supplemental){page.drawRectangle({x:43,y:h-top+3,width:w-86,height:top-125,color:rgb(1,1,1)});const head=canvas(w,h);head.g.font=PDF_BODY_FONT;head.g.fillText('صفحة مساندة — المعيار '+item.criterion+' / المحدد '+item.number,535,174,480);head.g.font=PDF_BODY_FONT;let hy=200;for(const line of lines(head.g,item.criterionTitle+'\n'+item.text,480)){head.g.fillText(line,535,hy);hy+=22;}await overlay(out,page,head.c);}page.drawRectangle({x:43,y:h-782,width:w-86,height:782-top,color:rgb(1,1,1)});const edge=rgb(0,0,0);page.drawRectangle({x:42.4,y:h-779,width:.45,height:779-top,color:edge});page.drawRectangle({x:w-43.1,y:h-779,width:.45,height:779-top,color:edge});page.drawRectangle({x:42.4,y:h-779,width:w-84.8,height:.45,color:edge});paint=canvas(w,h);paint.g.font=PDF_BODY_FONT;y=top+20;used=false;return page;}
  async function paragraph(label,text){if(!String(text??'').trim())return;text=String(text).trim();const g=paint.g;g.font=PDF_BODY_FONT;for(const line of lines(g,(label?label+'\n':'')+text,475)){if(y>758)await next();paint.g.fillText(line,535,y);y+=22;}y+=12;}
  await next();if(!decl){await paragraph('وصف الممارسة',entry.practice);await paragraph('النتائج والأثر',entry.impact);await paragraph('تاريخ الشاهد / الممارسة',entry.date);if(item.linksAllowed)await paragraph('رابط مسموح لهذا المحدد',entry.link);}
  if(!(entry.files||[]).length&&(decl||(!entry.practice&&!entry.impact)))await paragraph('',decl?'لم يُرفق الإقرار بعد.':'لم يُرفق شاهد لهذا المحدد بعد.');
  for(const ref of entry.files||[]){await yieldUI();notify('تجهيز الشاهد: '+ref.name);const record=await getFile(ref.id);if(!record)throw Error('المرفق مفقود: '+ref.name);const bytes=await record.blob.arrayBuffer();
   if(record.blob.type==='application/pdf'){
    const evidence=await PDFDocument.load(bytes);const embedded=await out.embedPages(evidence.getPages());for(let n=0;n<evidence.getPageCount();n++){
     await yieldUI();notify('الشاهد: '+ref.name+' — '+(n+1)+' / '+evidence.getPageCount());if(decl){if(used)await next();y=top+8;}else{if(y>top+20)await next();await paragraph('الشاهد',ref.name+' — صفحة '+(n+1)+' من '+evidence.getPageCount());}used=true;await overlay(out,page,paint.c);paint=null;
     const emb=embedded[n];const scale=Math.min(490/emb.width,(770-y)/emb.height);page.drawPage(emb,{x:(page.getWidth()-emb.width*scale)/2,y:page.getHeight()-y-emb.height*scale,width:emb.width*scale,height:emb.height*scale});
     // Start the next attachment on a fresh template page; never cover an evidence page.
     paint=canvas(page.getWidth(),page.getHeight());paint.g.font=PDF_BODY_FONT;y=780;
    }
   }else{
    if(decl){if(used)await next();y=top+8;}else{if(y>top+20)await next();await paragraph('الشاهد',ref.name);}used=true;let image;
    if(record.blob.type==='image/jpeg')image=await out.embedJpg(bytes);
    else if(record.blob.type==='image/png')image=await out.embedPng(bytes);
    else{const bmp=await createImageBitmap(record.blob),cv=document.createElement('canvas');const ratio=Math.min(1,3600/Math.max(bmp.width,bmp.height));cv.width=Math.round(bmp.width*ratio);cv.height=Math.round(bmp.height*ratio);const ctx=cv.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,cv.width,cv.height);ctx.drawImage(bmp,0,0,cv.width,cv.height);bmp.close();image=await out.embedJpg(await encoded(cv,'image/jpeg',.94));cv.width=0;}
    const scale=Math.min(490/image.width,(770-y)/image.height);await overlay(out,page,paint.c);paint=null;page.drawImage(image,{x:(page.getWidth()-image.width*scale)/2,y:page.getHeight()-y-image.height*scale,width:image.width*scale,height:image.height*scale});paint=canvas(page.getWidth(),page.getHeight());paint.g.font=PDF_BODY_FONT;y=780;
   }
  }
  if(paint)await overlay(out,page,paint.c);
 }
 notify('ترقيم الصفحات…',88);await yieldUI();const font=await out.embedFont(StandardFonts.Helvetica);
 for(const [n,p] of out.getPages().entries()){if(n===0)continue;p.drawRectangle({x:255,y:2,width:90,height:25,color:rgb(.86,.9,.94)});const text=String(n+1);p.drawText(text,{x:(p.getWidth()-font.widthOfTextAtSize(text,10))/2,y:9,size:10,font,color:rgb(.3,.35,.4)});if(n%20===0)await yieldUI();}
 // Compact credit sits only in the free footer margin of the first and last pages.
 const icon=await out.embedPng(await (await fetch('assets/icon128.png')).arrayBuffer());
 for(const page of new Set([out.getPages()[0],out.getPages().at(-1)])){page.drawImage(icon,{x:page.getWidth()-57,y:11,width:14,height:14});const brand=canvas(page.getWidth(),page.getHeight());brand.g.font=pdfFont(8);brand.g.fillText('مساعد جائزة ملهم',page.getWidth()-62,page.getHeight()-19,95);brand.g.font=pdfFont(6.5);brand.g.fillText('أداة مساعدة غير رسمية',page.getWidth()-62,page.getHeight()-7,95);await overlay(out,page,brand.c);}
 notify('حفظ ملف PDF…',95);await yieldUI();const raw=await out.save({objectsPerTick:40});check();let exportInfo;const bytes=await compressPdfToSmallest(raw,notify,{signal,stopSignal:stopCompressionSignal,onReady:onCompressionReady,onComplete:info=>{exportInfo=info;}});validatePdfSize(bytes.length);notify('الملف جاهز',100);const blob=new Blob([bytes],{type:'application/pdf'});blob.exportInfo=exportInfo;return blob;
}
