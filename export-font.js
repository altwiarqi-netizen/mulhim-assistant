import {getFile, saveFile} from './db.js';
import {EXPORT_FONT_FAMILY, PDF_BODY_FONT} from './export-rules.js';

const FONT_RECORD_ID = 'mulhim-export-simplified-arabic-v1';
let readyFont = null;
let loading = null;

export class ExportFontMissingError extends Error {
  constructor() {
    super('خط Simplified Arabic غير متوفر. اختر ملف Simpo.ttf من جهازك، ثم أعد تجهيز الملف.');
    this.name = 'ExportFontMissingError';
  }
}

// Read the font's internal family name, not its user-editable filename.
export function isSimplifiedArabicRegular(buffer) {
  try {
    const v = new DataView(buffer);
    if (v.byteLength < 12 || ![0x00010000, 0x4f54544f].includes(v.getUint32(0))) return false;
    const count = v.getUint16(4);
    if (12 + count * 16 > v.byteLength) return false;
    let nameOffset = -1, nameLength = 0;
    for (let i = 0; i < count; i++) {
      const at = 12 + i * 16;
      const offset = v.getUint32(at + 8), length = v.getUint32(at + 12);
      if (offset + length > v.byteLength) return false;
      if (v.getUint32(at) === 0x4f532f32 && length >= 6 && v.getUint16(offset + 4) >= 600) return false;
      if (v.getUint32(at) === 0x6e616d65) { nameOffset = offset; nameLength = length; }
    }
    if (nameOffset < 0 || nameLength < 6) return false;
    const records = v.getUint16(nameOffset + 2), strings = v.getUint16(nameOffset + 4);
    if (6 + records * 12 > nameLength || strings > nameLength) return false;
    const normalize = s => s.replace(/[\s\u0000\uFEFF]/g, '').toLowerCase();
    for (let i = 0; i < records; i++) {
      const at = nameOffset + 6 + i * 12;
      const platform = v.getUint16(at), id = v.getUint16(at + 6);
      if (![1, 16].includes(id)) continue;
      const size = v.getUint16(at + 8), offset = v.getUint16(at + 10);
      if (strings + offset + size > nameLength) return false;
      const bytes = new Uint8Array(buffer, nameOffset + strings + offset, size);
      const name = new TextDecoder(platform === 0 || platform === 3 ? 'utf-16be' : 'utf-8').decode(bytes);
      if (normalize(name) === 'simplifiedarabic') return true;
    }
  } catch { return false; }
  return false;
}

async function activate(source) {
  const face = new FontFace(EXPORT_FONT_FAMILY, source);
  await face.load();
  document.fonts.add(face);
  await document.fonts.load(PDF_BODY_FONT, 'وصف الممارسة والنتائج والأثر ١٢٣ 123');
  if (readyFont) document.fonts.delete(readyFont);
  readyFont = face;
  return face;
}

export async function ensureExportFont() {
  if (readyFont) return readyFont;
  if (!loading) loading = (async () => {
    try { return await activate('local("Simplified Arabic"), local("SimplifiedArabic")'); }
    catch {
      const saved = await getFile(FONT_RECORD_ID);
      if (saved?.blob) {
        const bytes = await saved.blob.arrayBuffer();
        if (isSimplifiedArabicRegular(bytes)) {
          try { return await activate(bytes); } catch { /* Ask for a valid local font. */ }
        }
      }
      throw new ExportFontMissingError();
    }
  })().catch(error => { loading = null; throw error; });
  return loading;
}

export async function importExportFont(file) {
  if (!file || !file.size || file.size > 8 * 1024 * 1024) throw Error('اختر ملف خط Simplified Arabic سليمًا');
  const bytes = await file.arrayBuffer();
  if (!isSimplifiedArabicRegular(bytes)) throw Error('الملف المختار ليس خط Simplified Arabic العادي');
  let face;
  try { face = await activate(bytes); } catch { throw Error('تعذر فتح ملف الخط المختار'); }
  await saveFile({id: FONT_RECORD_ID, blob: new Blob([bytes], {type: 'font/ttf'})});
  loading = Promise.resolve(face);
  return face;
}
