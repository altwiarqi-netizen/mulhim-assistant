import {getFile, saveFile} from './db.js';
import {EXPORT_FONT_FAMILY, PDF_BODY_FONT} from './export-rules.js';

// Web copy: the export uses Simplified Arabic when the device has it. On devices without it (an iPad, for
// example) it uses the font the participant chose earlier, otherwise the Arabic font that ships with the tool,
// and tells them which font went into the file. It never stops to ask for a font.
const FONT_RECORD_ID = 'mulhim-export-simplified-arabic-v1';
const STANDARD_FONT = {name: 'Simplified Arabic', standard: true, arabic: true};
let readyFont = null;
let loading = null;
let currentFont = STANDARD_FONT;

export class ExportFontMissingError extends Error {
  constructor() {
    super('خط Simplified Arabic غير موجود على هذا الجهاز. اختر أي ملف خط (ttf أو otf) وتكمل الأداة التجهيز مباشرة.');
    this.name = 'ExportFontMissingError';
  }
}

const normalize = s => String(s).replace(/[\s\u0000\uFEFF]/g, '').toLowerCase();

// Read the family name, weight and Arabic coverage from the font itself, not from its user-editable filename.
// Returns null for containers this small reader does not open (woff, woff2, ttc); they are still usable.
function readFont(buffer) {
  try {
    const v = new DataView(buffer);
    if (v.byteLength < 12 || ![0x00010000, 0x4f54544f, 0x74727565].includes(v.getUint32(0))) return null;
    const count = v.getUint16(4);
    if (12 + count * 16 > v.byteLength) return null;
    let nameOffset = -1, nameLength = 0, bold = false, arabic;
    for (let i = 0; i < count; i++) {
      const at = 12 + i * 16, tag = v.getUint32(at);
      const offset = v.getUint32(at + 8), length = v.getUint32(at + 12);
      if (offset + length > v.byteLength) return null;
      if (tag === 0x4f532f32 && length >= 6) bold = v.getUint16(offset + 4) >= 600;
      if (tag === 0x4f532f32 && length >= 58) {
        const ranges = [42, 46, 50, 54].map(n => v.getUint32(offset + n));
        // Bit 13 of the first Unicode range marks Arabic. An all-zero field says nothing either way.
        if (ranges.some(Boolean)) arabic = Boolean(ranges[0] & 0x2000);
      }
      if (tag === 0x6e616d65) { nameOffset = offset; nameLength = length; }
    }
    if (nameOffset < 0 || nameLength < 6) return {family: '', simplified: false, bold, arabic};
    const records = v.getUint16(nameOffset + 2), strings = v.getUint16(nameOffset + 4);
    if (6 + records * 12 > nameLength || strings > nameLength) return {family: '', simplified: false, bold, arabic};
    const found = {};
    let simplified = false;
    for (let i = 0; i < records; i++) {
      const at = nameOffset + 6 + i * 12;
      const platform = v.getUint16(at), language = v.getUint16(at + 4), id = v.getUint16(at + 6);
      if (![1, 16].includes(id)) continue;
      const size = v.getUint16(at + 8), offset = v.getUint16(at + 10);
      if (strings + offset + size > nameLength) continue;
      const bytes = new Uint8Array(buffer, nameOffset + strings + offset, size);
      const name = new TextDecoder(platform === 0 || platform === 3 ? 'utf-16be' : 'utf-8').decode(bytes).replace(/\u0000/g, '').trim();
      if (!name) continue;
      if (normalize(name) === 'simplifiedarabic') simplified = true;
      // Prefer the Windows English name, then any other record.
      const rank = platform === 3 && language === 0x409 ? 2 : 1;
      if (!found[id] || rank > found[id].rank) found[id] = {name, rank};
    }
    return {family: (found[16] || found[1])?.name || '', simplified, bold, arabic};
  } catch { return null; }
}

function describe(buffer, fallbackName = '') {
  const font = readFont(buffer);
  if (font?.simplified && !font.bold) return STANDARD_FONT;
  const base = (font?.family || String(fallbackName).replace(/\.[a-z0-9]+$/i, '').trim() || 'خط مخصص').slice(0, 60);
  return {name: base + (font?.bold && !/bold|black|heavy/i.test(base) ? ' Bold' : ''), standard: false, arabic: font?.arabic};
}

// Which font the export is using now: {name, standard, arabic}. `standard` is true only for Simplified Arabic regular.
export const exportFontInfo = () => currentFont;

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
    try {
      const face = await activate('local("Simplified Arabic"), local("SimplifiedArabic")');
      currentFont = STANDARD_FONT;
      return face;
    } catch {
      let saved = null, bytes = null;
      try {
        saved = await getFile(FONT_RECORD_ID);
        bytes = saved?.bytes || (saved?.blob ? await saved.blob.arrayBuffer() : null);
      } catch { /* A font that cannot be read back is simply asked for again. */ }
      if (bytes) {
        try {
          const face = await activate(bytes);
          currentFont = describe(bytes, saved.name);
          return face;
        } catch { /* Fall through to the font that ships with the tool. */ }
      }
      // No Simplified Arabic and no chosen font: use the free font that ships with the tool (FreeSerif,
      // the closest free match to Simplified Arabic in letter shapes and width)
      // instead of stopping. The participant can still pick another font from "تغيير الخط".
      try {
        const bundled = await (await fetch('assets/export-arabic.ttf')).arrayBuffer();
        const face = await activate(bundled);
        currentFont = describe(bundled, 'FreeSerif');
        return face;
      } catch { /* Even that failed (offline, blocked file). */ }
      // Never stop to ask: the text is drawn with the device's own default font.
      currentFont = {name: 'خط الجهاز', standard: false, arabic: undefined};
      return null;
    }
  })().catch(error => { loading = null; throw error; });
  return loading;
}

// Accepts any font file the browser can open. Returns {name, standard, arabic, remembered}.
export async function importExportFont(file) {
  if (!file || !file.size) throw Error('الملف المختار فارغ. اختر ملف خط (ttf أو otf).');
  if (file.size > 30 * 1024 * 1024) throw Error('ملف الخط أكبر من 30 ميجابايت. اختر ملف خط آخر.');
  let bytes, face;
  try { bytes = await file.arrayBuffer(); } catch { throw Error('تعذر قراءة الملف المختار. اختره مرة أخرى.'); }
  try { face = await activate(bytes); } catch { throw Error('تعذر فتح الملف المختار كخط. اختر ملف خط بصيغة ttf أو otf.'); }
  currentFont = describe(bytes, file.name);
  loading = Promise.resolve(face);
  // The font is already active for this session. Remembering it for next time is best effort.
  let remembered = true;
  try { await saveFile({id: FONT_RECORD_ID, bytes, type: 'font/ttf', name: currentFont.name}); } catch { remembered = false; }
  return {...currentFont, remembered};
}
