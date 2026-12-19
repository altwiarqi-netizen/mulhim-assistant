// Instruction pages never represent an award determinant or an evidence slot.
export function isInstructionItem(item){
 const text=((item.criterionTitle||'')+' '+(item.text||'')).normalize('NFKC').replace(/[\u064b-\u065f\u0670]/g,'').replace(/\s+/g,' ');
 return !!item.instruction || /بقية المعايير والمحددات/.test(text) || /المشارك مسؤول مسؤولية كاملة/.test(text);
}
export const evidenceItems=items=>items.filter(item=>!isInstructionItem(item));

// The declaration page comes right after the cover. It takes an attached signed declaration only.
export const isDeclaration=item=>item?.kind==='declaration';
export const itemLabel=item=>isDeclaration(item)?'الإقرار':`${item.criterion} / ${item.number} · ${item.criterionTitle}`;
export const itemShortLabel=item=>isDeclaration(item)?'الإقرار':`${item.criterionTitle} · المحدد ${item.number}`;

// Participations saved before the templates issued on 18 Dec 2026 used other ids for a few determinants:
// duplicated template pages (teacher 2/5, initiative 1/5), the initiative's 1/2 page, and the initiative's
// eighth criterion, which the older template numbered 7. null marks an old instruction page (never evidence).
const LEGACY_IDS={
 teacher:{'2/5-p11':'2/5'},
 educator:{'1/2-p5':null},
 initiative:{'1/2-p5':'1/2','1/5-p9':'1/5','7/1-p30':'8/1','7/2-p31':'8/2','7/3':'8/3','7/4':'8/4','7/5':'8/5'},
};
const TEXT_FIELDS=['practice','impact','date','link'];
export const hasContent=entry=>!!entry&&((entry.files||[]).length>0||TEXT_FIELDS.some(key=>String(entry[key]??'').trim()));
function mergeEntries(first,second){
 if(!first)return second;if(!second)return first;
 const files=[...(first.files||[])];
 for(const file of second.files||[])if(!files.some(f=>f.id===file.id||(f.hash&&f.hash===file.hash)))files.push(file);
 const merged={...second,...first,files,reviewed:false};
 for(const key of ['practice','impact']){const a=String(first[key]??'').trim(),b=String(second[key]??'').trim();merged[key]=a&&b&&a!==b?a+'\n'+b:(a||b);}
 for(const key of ['date','link'])merged[key]=String(first[key]??'').trim()||String(second[key]??'').trim();
 return merged;
}
// Moves saved entries to the ids of the current templates. Nothing with content is ever dropped.
// Returns true when the project changed and must be saved again.
export function migrateProject(project,category){
 if(!project||!category||!project.entries||typeof project.entries!=='object')return false;
 const map=LEGACY_IDS[category.id]||{},valid=new Set(category.items.map(item=>item.id)),result={};let changed=false;
 const keys=Object.keys(project.entries).sort((a,b)=>(a in map)-(b in map));
 for(const key of keys){
  const entry=project.entries[key];let target=key;
  if(key in map&&!valid.has(key)){
   target=map[key];changed=true;
   if(target===null){if(hasContent(entry))result[key]=entry;continue;}
  }else if(!valid.has(key)&&!hasContent(entry)){changed=true;continue;}
  result[target]=mergeEntries(result[target],entry);
 }
 if(changed)project.entries=result;
 if(project.cursor&&project.cursor in map&&!valid.has(project.cursor)){project.cursor=map[project.cursor]||undefined;changed=true;}
 return changed;
}
