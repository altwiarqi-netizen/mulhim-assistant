// PDF coordinates are points. A canvas logical unit is placed as one PDF point.
export const PDF_BODY_POINTS = 14;
export const EXPORT_FONT_FAMILY = 'MulhimSimplifiedArabic';
export const PDF_BODY_FONT = `${PDF_BODY_POINTS}px "${EXPORT_FONT_FAMILY}"`;
export const MAX_FINAL_PDF_MB = 70;
export const MAX_FINAL_PDF_BYTES = MAX_FINAL_PDF_MB * 1_000_000;

export function formatFileMB(bytes) {
  // Round upwards so an oversized file is never displayed as exactly the limit.
  return (Math.ceil(bytes / 10_000) / 100).toLocaleString('en-US', {
    useGrouping: false, minimumFractionDigits: 0, maximumFractionDigits: 2,
  });
}

export function validatePdfSize(bytes) {
  if (!Number.isSafeInteger(bytes) || bytes <= 0) throw Error('حجم ملف PDF غير سليم');
  return bytes;
}

export function exportNotice(bytes, info = {}) {
  validatePdfSize(bytes);
  const messages = [];
  if (info.stoppedEarly) messages.push('أُوقف الضغط بناءً على طلبك؛ هذه أصغر نسخة كاملة تم تجهيزها.');
  else if (info.maximumReached) messages.push('هذا أقصى مستوى ضغط متاح بإعدادات الأداة الحالية.');
  else if (info.compressionIncomplete) messages.push('تعذر استكمال بعض محاولات الضغط؛ هذه أصغر نسخة كاملة تم تجهيزها.');
  if (bytes > MAX_FINAL_PDF_BYTES) messages.push(`الحجم النهائي ${formatFileMB(bytes)} ميجابايت، وهو أكبر من الحجم المستهدف ${MAX_FINAL_PDF_MB} ميجابايت. يمكنك تنزيل الملف كاملًا.`);
  if (info.attempted || bytes > MAX_FINAL_PDF_BYTES) messages.push('الأداة مساعدة غير رسمية ولا تضمن قبول الملف. المشارك مسؤول عن مراجعة وضوح الشواهد والالتزام بضوابط الجائزة والحجم المعتمد للتقديم.');
  return messages.join(' ');
}

// Wrap long filenames/links instead of horizontally squeezing 14-point text.
export function wrapPdfText(context, text, width) {
  const output = [];
  const segments = typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('ar', { granularity: 'grapheme' }) : null;
  for (const paragraph of String(text || '').split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const proposed = line ? `${line} ${word}` : word;
      if (context.measureText(proposed).width <= width) { line = proposed; continue; }
      if (line) { output.push(line); line = ''; }
      if (context.measureText(word).width <= width) { line = word; continue; }
      const letters = segments ? [...segments.segment(word)].map(s => s.segment) : Array.from(word);
      for (const letter of letters) {
        if (line && context.measureText(line + letter).width > width) { output.push(line); line = ''; }
        line += letter;
      }
    }
    output.push(line);
  }
  return output;
}
