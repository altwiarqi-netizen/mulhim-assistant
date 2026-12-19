import {MAX_FINAL_PDF_BYTES} from './export-rules.js';
import {copyPdfMetadata} from './pdf-image-optimize.js';

// Use the previous strongest settings once, instead of rendering the entire file four times.
const DPI = 150, JPEG_QUALITY = .56;
const checkAbort = signal => { if (signal?.aborted) throw new DOMException('أُلغي التجهيز', 'AbortError'); };
const jpeg = (canvas, quality) => new Promise((resolve, reject) => canvas.toBlob(
  blob => blob ? resolve(blob) : reject(Error('تعذر ضغط صفحة الملف')), 'image/jpeg', quality));

// Originals stay in IndexedDB. Only the newly generated, oversized PDF is compressed.
// Page dimensions, order and count are retained; never discard evidence to meet a limit.
export async function compressPdfToSmallest(bytes, notify = () => {}, {signal, stopSignal, maxBytes = MAX_FINAL_PDF_BYTES, onReady, onComplete} = {}) {
  checkAbort(signal);
  let bestBytes = bytes, complete = false, incomplete = false, stopped = false;
  const attempted = bytes.length > maxBytes;
  const check = () => {
    checkAbort(signal);
    if (stopSignal?.aborted) throw Object.assign(Error('أُوقف الضغط'), {name: 'CompressionStopped'});
  };
  const finish = () => {
    onComplete?.({attempted, maximumReached: attempted && complete && !incomplete && !stopped,
      compressionIncomplete: incomplete, stoppedEarly: stopped, originalBytes: bytes.length, sizeBytes: bestBytes.length,
      targetBytes: maxBytes, overTarget: bestBytes.length > maxBytes});
    return bestBytes;
  };
  if (!attempted) return finish();
  let pdf, renderTask = null, worker = null, loading = null, pdfjs;
  const onAbort = () => {
    renderTask?.cancel();
    if (loading) Promise.resolve(loading.destroy()).catch(() => {});
  };
  signal?.addEventListener('abort', onAbort);
  stopSignal?.addEventListener('abort', onAbort);
  try {
    onReady?.(); check();
    notify('بدء ضغط الملف…', 0);
    pdfjs = await import('./vendor/pdfjs/pdf.min.mjs');
    check();
    const workerUrl = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url);
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl.href;
    worker = typeof Worker === 'function' ? new Worker(workerUrl, {type: 'module'}) : null;
    if (worker) pdfjs.GlobalWorkerOptions.workerPort = worker;
    loading = pdfjs.getDocument({
      data: bytes.slice(), isEvalSupported: false, useWasm: true, useWorkerFetch: false,
      cMapUrl: new URL('./vendor/pdfjs/cmaps/', import.meta.url).href, cMapPacked: true,
      standardFontDataUrl: new URL('./vendor/pdfjs/standard_fonts/', import.meta.url).href,
      wasmUrl: new URL('./vendor/pdfjs/wasm/', import.meta.url).href,
      iccUrl: new URL('./vendor/pdfjs/iccs/', import.meta.url).href, stopAtErrors: true,
    });
    pdf = await loading.promise;
    check();
    const original = await PDFLib.PDFDocument.load(bytes);
    check();
      const out = await PDFLib.PDFDocument.create();
      copyPdfMetadata(original, out);
      const savedLinks = [];
      for (let index = 1; index <= pdf.numPages; index++) {
        check();
        notify(`ضغط الملف · الصفحة ${index} من ${pdf.numPages}`, (index - 1) / pdf.numPages * 98);
        check();
        const page = await pdf.getPage(index), base = page.getViewport({scale: 1});
        const viewport = page.getViewport({scale: DPI / 72});
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
        try {
          renderTask = page.render({canvasContext: canvas.getContext('2d', {alpha: false}), viewport, background: 'rgb(255,255,255)'});
          await renderTask.promise; renderTask = null; check();
          const image = await out.embedJpg(await (await jpeg(canvas, JPEG_QUALITY)).arrayBuffer());
          check();
          const target = out.addPage([base.width, base.height]);
          target.drawImage(image, {x: 0, y: 0, width: base.width, height: base.height});
          // Preserve link annotations, including page rotation and internal destinations.
          const links = await page.getAnnotations({intent: 'display'});
          for (const a of links) if (a.subtype === 'Link' && (a.url || a.dest)) {
            const r = base.convertToViewportRectangle(a.rect);
            savedLinks.push({page: index - 1, url: a.url, dest: a.dest,
              rect: [Math.min(r[0], r[2]), base.height - Math.max(r[1], r[3]), Math.max(r[0], r[2]), base.height - Math.min(r[1], r[3])]});
          }
        } finally { canvas.width = 0; canvas.height = 0; page.cleanup(); }
        notify(`ضغط الملف · الصفحة ${index} من ${pdf.numPages}`, index / pdf.numPages * 98);
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      check();
      for (const link of savedLinks) {
        const {PDFName, PDFString} = PDFLib;
        const values = {Type: 'Annot', Subtype: 'Link', Rect: link.rect, Border: [0, 0, 0]};
        if (link.url) values.A = {Type: 'Action', S: 'URI', URI: PDFString.of(link.url)};
        else {
          const dest = typeof link.dest === 'string' ? await pdf.getDestination(link.dest) : link.dest;
          if (!Array.isArray(dest) || !dest.length) continue;
          const pageIndex = typeof dest[0] === 'number' ? dest[0] : await pdf.getPageIndex(dest[0]);
          if (pageIndex < 0 || pageIndex >= out.getPageCount()) continue;
          values.Dest = [out.getPage(pageIndex).ref, PDFName.of('Fit')];
        }
        out.getPage(link.page).node.addAnnot(out.context.register(out.context.obj(values)));
      }
      notify('حفظ الملف المضغوط…', 99);
      const result = await out.save({objectsPerTick: 40});
      if (result.length < bestBytes.length) bestBytes = result;
      check(); complete = true;
  } catch (error) {
    checkAbort(signal);
    if (stopSignal?.aborted || error.name === 'CompressionStopped') stopped = true;
    else incomplete = true;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    stopSignal?.removeEventListener('abort', onAbort);
    try { await loading?.destroy(); }
    catch { /* Cleanup must not prevent downloading a complete result. */ }
    finally { if (worker) { worker.terminate(); pdfjs.GlobalWorkerOptions.workerPort = null; } }
  }
  checkAbort(signal);
  return finish();
}

// Compatibility alias for existing integrations; size is a target, never a download block.
export {compressPdfToSmallest as compressPdfToLimit};
