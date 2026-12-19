const pause = () => new Promise(resolve => setTimeout(resolve, 0));
const check = signal => { if (signal?.aborted) throw new DOMException('أُلغي التجهيز', 'AbortError'); };
function hasExif(bytes) {
  for (let at = 2; at + 4 < bytes.length;) {
    if (bytes[at] !== 255) return false;
    const marker = bytes[at + 1];
    if (marker === 0xda || marker === 0xd9) return false;
    const length = (bytes[at + 2] << 8) | bytes[at + 3];
    if (length < 2 || at + length + 2 > bytes.length) return false;
    if (marker === 0xe1 && String.fromCharCode(...bytes.subarray(at + 4, at + 10)) === 'Exif\0\0') return true;
    at += length + 2;
  }
  return false;
}

export function copyPdfMetadata(from, to) {
  for (const key of ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer']) {
    const value = from['get' + key]();
    if (value) to['set' + key](key === 'Keywords' ? value.split(/,\s*/) : value);
  }
}

export async function optimizePdfImages(bytes, maxBytes, notify = () => {}, {signal, maximize = false} = {}) {
  const {PDFDocument, PDFRawStream, PDFName, PDFNumber} = PDFLib;
  const N = PDFName.of;
  check(signal);
  const original = await PDFDocument.load(bytes);
  const out = await PDFDocument.create();
  const pages = await out.copyPages(original, original.getPageIndices());
  pages.forEach(page => out.addPage(page));
  copyPdfMetadata(original, out);
  // Copy only reachable page objects, removing redundant, unreferenced data.
  let best = await out.save({objectsPerTick: 40});
  check(signal);
  if (best.length > bytes.length) best = bytes;
  if (!maximize && best.length <= maxBytes) return best;
  const images = [];
  for (const [ref, stream] of out.context.enumerateIndirectObjects()) {
    if (!(stream instanceof PDFRawStream)) continue;
    const d = stream.dict;
    if (d.get(N('Subtype'))?.toString() !== '/Image' || d.get(N('Filter'))?.toString() !== '/DCTDecode') continue;
    if (d.has(N('SMask')) || d.has(N('Mask')) || d.has(N('Decode')) || d.has(N('DecodeParms'))) continue;
    if (!['/DeviceRGB', '/DeviceGray'].includes(d.get(N('ColorSpace'))?.toString())) continue;
    if (out.context.lookup(d.get(N('BitsPerComponent')))?.asNumber?.() !== 8 || stream.getContentsSize() < 60_000) continue;
    // Browser EXIF auto-rotation must not change the PDF's existing orientation.
    if (hasExif(stream.getContents())) continue;
    images.push({ref, stream, size: stream.getContentsSize()});
  }
  images.sort((a, b) => b.size - a.size);
  for (const quality of [.84, .72, .60]) {
    let changed = false;
    for (let i = 0; i < images.length; i++) {
      check(signal);
      notify(`تحسين الصور مع إبقاء النصوص · ${i + 1} من ${images.length}`, 95);
      const item = images[i];
      let bitmap, canvas;
      try {
        bitmap = await createImageBitmap(new Blob([item.stream.getContents()], {type: 'image/jpeg'}), {imageOrientation: 'none'});
        // Keep high image resolution; protect the browser against huge camera images.
        const scale = Math.min(1, Math.sqrt(12_000_000 / (bitmap.width * bitmap.height)));
        canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext('2d', {alpha: false});
        context.fillStyle = 'white'; context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(Error('تعذر تحسين الصورة')), 'image/jpeg', quality));
        const replacement = new Uint8Array(await blob.arrayBuffer());
        const current = out.context.lookup(item.ref);
        if (replacement.length < current.getContentsSize()) {
          const dict = item.stream.dict.clone(out.context);
          dict.set(N('Width'), PDFNumber.of(canvas.width)); dict.set(N('Height'), PDFNumber.of(canvas.height));
          dict.set(N('ColorSpace'), N('DeviceRGB'));
          out.context.assign(item.ref, PDFRawStream.of(dict, replacement)); changed = true;
        }
      } catch (error) {
        check(signal);
        // Unsupported JPEGs stay intact and can be handled by the page renderer.
      } finally { bitmap?.close(); if (canvas) canvas.width = 0; }
      await pause();
    }
    if (!changed) continue;
    const candidate = await out.save({objectsPerTick: 40});
    check(signal);
    if (candidate.length < best.length) best = candidate;
    if (!maximize && best.length <= maxBytes) return best;
  }
  return best;
}
