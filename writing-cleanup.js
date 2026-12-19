function legacySuggestion(item){
 const text=(item.text+' '+item.criterionTitle).normalize('NFKC');
 let practice;
 if(/خطة|تخطيط/.test(text))practice='يوضح الشاهد خطة [اسم الخطة]، وأهدافها وإجراءات تنفيذها ومتابعتها خلال [الفترة]، وفق ما ورد في الوثائق المرفقة.';
 else if(/شهاد|المؤهل|ساعات|التطوير الذاتي/.test(text))practice='أرفقت [الشهادة أو البيان المعتمد] الذي يوضح [المؤهل أو البرنامج وعدد الساعات]، والصادر عن [الجهة] بتاريخ [التاريخ].';
 else if(/رضا|استبان/.test(text))practice='يوثق الشاهد قياس رضا [فئة المستفيدين] باستخدام [أداة القياس] خلال [الفترة]، مع عرض النتائج وجوانب التحسين المقترحة.';
 else if(/ابتكار|االبتكار|مبتكر|تقني|الرقمي/.test(text))practice='يوثق الشاهد تطبيق [اسم الأداة أو المبادرة] في [مجال الاستخدام] لخدمة [المستفيدين]، ويبين آلية التطبيق والمخرجات خلال [الفترة].';
 else if(/تطوع|المجتمعي/.test(text))practice='أرفقت ما يوثق [اسم العمل أو المشاركة المجتمعية] ودوري فيها، والفئة المستفيدة ومدة التنفيذ، وفق البيان المعتمد من [الجهة].';
 else if(/جوائز|جائزة|تكريم/.test(text))practice='أرفقت [اسم الشهادة أو البيان] لتوثيق [المشاركة أو الجائزة أو نشاط نشر الثقافة]، موضحًا الجهة والتاريخ ومستوى المشاركة.';
 else practice='يوثق الشاهد المرفق [اسم الممارسة أو الوثيقة] المرتبطة بمجال «'+item.criterionTitle+'»، ويبين [ما تم تنفيذه أو ما تثبته الوثيقة] خلال [الفترة].';
 return {practice,impact:'يُقاس أثر هذه الممارسة من خلال [المؤشر المناسب] باستخدام [أداة القياس]. وتُستكمل النتائج الفعلية هنا: [النتيجة الموثقة وما تدل عليه].'};
}
// Remove only untouched automatic drafts; user edits and cleared fields survive.
export function manualWriting(entry,item){
 if(!entry?.suggestionsReady)return entry;
 const clean={...entry},legacy=legacySuggestion(item);
 for(const key of ['practice','impact'])if(clean[key]===legacy[key])clean[key]='';
 delete clean.suggestionsReady;return clean;
}
