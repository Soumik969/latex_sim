// Small PDF viewer built on pdf.js: lazy page rendering, zoom, and keeps the scroll position between compiles.
import { store } from './store.js';

let pdfjs = null;
async function lib() {
  if (!pdfjs) {
    // iPhones up to iOS 17.3 do not have this one, and pdf.js expects it
    Promise.withResolvers ||= function withResolvers() { let resolve, reject; const promise = new this((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
    pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs'); // the version for browsers that are a year or two old: many phones are
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('./pdf.worker.min.mjs', import.meta.url).href;
  }
  return pdfjs;
}

/** Page 1 of a PDF, drawn into a canvas of this width. */
export async function drawFirst(doc, width) {
  const page = await doc.getPage(1), v = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: width / v.width });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(vp.width);
  canvas.height = Math.round(vp.height);
  await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp, canvas }).promise;
  return canvas;
}
/** The first page of a PDF file as a canvas, for small pictures of figures. */
export async function firstPage(data, width) {
  const { getDocument } = await lib(), task = getDocument({ data });
  try { return await drawFirst(await task.promise, width); } finally { task.destroy(); }
}

/** An open document from the bytes of a PDF. */
export const openPdf = async (data) => (await lib()).getDocument({ data }).promise;
/** Page 1 very small, as text, for the list of projects. */
export async function smallPicture(doc) {
  const c = await drawFirst(doc, 160);
  for (const q of [0.6, 0.35]) {
    let s = c.toDataURL('image/webp', q);
    if (!s.startsWith('data:image/webp')) s = c.toDataURL('image/jpeg', q); // Safari cannot write WebP
    if (s.length < 11500) return s;
  }
  return '';
}
/** Page 1 sharp enough for a cover. */
export async function sharpPicture(doc) {
  const v = (await doc.getPage(1)).getViewport({ scale: 1 }), c = await drawFirst(doc, v.width > v.height ? 900 : 660), as = (type, q) => new Promise((r) => c.toBlob(r, type, q));
  for (const q of [0.8, 0.62, 0.45, 0.3]) { let b = await as('image/webp', q); if (b?.type !== 'image/webp') b = await as('image/jpeg', q); if (b && b.size < 160_000) return b; }
  return null;
}

const FIT = 980; // "Fit" fills the pane, but on a very wide screen a page does not get wider than this
export class PdfView {
  constructor(container, onPage) {
    this.el = container;
    this.zoom = Number(store.getItem('tt-zoom') || 1);
    this.doc = null;
    this.onPage = onPage;
    this.observer = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) this.renderPage(e.target);
    }, { root: this.el, rootMargin: '600px 0px' });
    this.el.addEventListener('scroll', () => this.reportPage());
    this.el.addEventListener('dblclick', (e) => {
      const div = e.target.closest('.pdf-page');
      if (!div || !this.onDblClick) return;
      const r = div.getBoundingClientRect();
      const [w, h] = this.sizes[Number(div.dataset.page) - 1];
      this.onDblClick(Number(div.dataset.page), ((e.clientX - r.left) / r.width) * w, ((e.clientY - r.top) / r.height) * h);
    });
    // while selecting, stretch the text layer's end marker so the selection doesn't jump (as the pdf.js viewer does)
    this.el.addEventListener('mousedown', (e) => e.target.closest?.('.textLayer')?.classList.add('selecting'));
    document.addEventListener('mouseup', () => this.el.querySelectorAll('.textLayer.selecting').forEach((t) => t.classList.remove('selecting')));
    let later;
    new ResizeObserver(() => { clearTimeout(later); later = setTimeout(() => { if (this.doc && this.el.clientWidth && Math.abs(this.el.clientWidth - this.lastWidth) > 2) this.layout(); }, 60); }).observe(this.el);
  }

  async show(data) {
    const { getDocument } = await lib();
    const ratio = this.el.scrollHeight ? this.el.scrollTop / this.el.scrollHeight : 0;
    const task = getDocument({ data });
    const doc = await task.promise;
    this.task?.destroy();
    this.task = task;
    this.doc = doc;
    this.sizes = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const p = await doc.getPage(i);
      const v = p.getViewport({ scale: 1 });
      this.sizes.push([v.width, v.height]);
    }
    this.layout();
    this.el.scrollTop = ratio * this.el.scrollHeight;
  }

  layout() {
    this.lastWidth = this.el.clientWidth;
    const ratio = this.el.scrollHeight ? this.el.scrollTop / this.el.scrollHeight : 0;
    this.el.innerHTML = '';
    this.observer.disconnect();
    const pad = getComputedStyle(this.el);
    const avail = Math.min(FIT, Math.max(200, this.el.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight)));
    this.sizes.forEach(([w, h], i) => {
      const scale = (avail / w) * this.zoom;
      const div = document.createElement('div');
      div.className = 'pdf-page';
      div.style.width = `${Math.round(w * scale)}px`;
      div.style.height = `${Math.round(h * scale)}px`;
      div.dataset.page = String(i + 1);
      div.dataset.scale = String(scale);
      this.el.appendChild(div);
      this.observer.observe(div);
    });
    this.el.scrollTop = ratio * this.el.scrollHeight;
    this.reportPage();
  }

  async renderPage(div) {
    if (div.dataset.done || !this.doc) return;
    div.dataset.done = '1';
    const doc = this.doc;
    const page = await doc.getPage(Number(div.dataset.page));
    if (doc !== this.doc) return;
    const scale = Number(div.dataset.scale);
    const css = page.getViewport({ scale });
    // an iPhone or iPad shows nothing at all when a picture has more than 16 million dots: a zoomed page gets a little less sharp instead
    const dpr = Math.min(window.devicePixelRatio || 1, matchMedia('(pointer: coarse)').matches ? Math.sqrt(16e6 / (css.width * css.height)) : 9);
    const vp = page.getViewport({ scale: scale * dpr });
    const canvas = document.createElement('canvas');
    canvas.width = vp.width;
    canvas.height = vp.height;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    div.appendChild(canvas);
    // a newer PDF came while this page was being drawn: it is not needed any more
    try { await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp, canvas }).promise; } catch (e) { if (doc !== this.doc || e?.name === 'RenderingCancelledException') return; throw e; }
    if (doc !== this.doc) return;
    const cssVp = page.getViewport({ scale });
    div.style.setProperty('--total-scale-factor', String(scale));
    div.style.setProperty('--scale-round-x', '1px');
    div.style.setProperty('--scale-round-y', '1px');
    // selectable text, on top of the picture of the page
    try {
      const { TextLayer } = await lib();
      const tl = document.createElement('div');
      tl.className = 'textLayer';
      div.appendChild(tl);
      await new TextLayer({ textContentSource: page.streamTextContent(), container: tl, viewport: cssVp }).render();
      // a selection that runs past the last line keeps working (as in the pdf.js viewer)
      const end = document.createElement('div');
      end.className = 'endOfContent';
      tl.appendChild(end);
    } catch (e) { console.warn('text layer', e); }
    // clickable links: \href and \url open in a new tab; \ref, \cite and the table of contents jump inside the PDF
    try {
      const annots = await page.getAnnotations({ intent: 'display' });
      const links = annots.filter((a) => a.subtype === 'Link' && (a.url || a.dest || a.unsafeUrl));
      if (!links.length) return;
      const layer = document.createElement('div');
      layer.className = 'linkLayer';
      for (const a of links) {
        const [x1, y1] = cssVp.convertToViewportPoint(a.rect[0], a.rect[1]);
        const [x2, y2] = cssVp.convertToViewportPoint(a.rect[2], a.rect[3]);
        const el = document.createElement('a');
        Object.assign(el.style, { left: `${Math.min(x1, x2)}px`, top: `${Math.min(y1, y2)}px`, width: `${Math.abs(x2 - x1)}px`, height: `${Math.abs(y2 - y1)}px` });
        const url = a.url || a.unsafeUrl;
        if (url && /^(https?:|mailto:)/i.test(url)) {
          el.href = url;
          el.target = '_blank';
          el.rel = 'noopener noreferrer';
          el.title = url;
        } else if (a.dest) {
          el.href = '#';
          el.title = 'Go to';
          el.onclick = (e) => { e.preventDefault(); this.goToDest(a.dest); };
        } else continue;
        layer.appendChild(el);
      }
      div.appendChild(layer);
    } catch (e) { console.warn('links', e); }
  }

  // jump to a named or explicit destination (from \ref, \cite, the table of contents)
  async goToDest(dest) {
    const doc = this.doc;
    if (!doc) return;
    try {
      const d = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
      if (!Array.isArray(d)) return;
      const index = typeof d[0] === 'object' && d[0] ? await doc.getPageIndex(d[0]) : Number(d[0]);
      const div = this.el.children[index];
      if (!div || doc !== this.doc) return;
      const [, ph] = this.sizes[index];
      const kind = d[1]?.name;
      const top = kind === 'XYZ' ? d[3] : kind === 'FitH' || kind === 'FitBH' ? d[2] : kind === 'FitR' ? d[5] : null;
      const s = div.clientWidth / this.sizes[index][0];
      const y = top == null ? 0 : Math.max(0, (ph - top) * s);
      this.el.scrollTo({ top: div.offsetTop + y - 12, behavior: 'smooth' });
    } catch (e) { console.warn('destination', e); }
  }

  // Highlight a box (PDF points from the top-left) and scroll it into view
  highlight(page, x, y, w, h) {
    const div = this.el.children[page - 1];
    if (!div) return;
    const [pw, ph] = this.sizes[page - 1];
    const s = div.clientWidth / pw;
    x = Math.max(0, x); y = Math.max(0, y);
    w = Math.min(w, pw - x); h = Math.min(h, ph - y);
    const mark = document.createElement('div');
    mark.className = 'pdf-hl';
    Object.assign(mark.style, { left: `${x * s - 4}px`, top: `${y * s - 4}px`, width: `${Math.max(w, 20) * s + 8}px`, height: `${Math.max(h, 8) * s + 8}px` });
    div.appendChild(mark);
    this.el.scrollTo({ top: div.offsetTop + y * s - this.el.clientHeight / 3, behavior: 'smooth' });
    setTimeout(() => mark.remove(), 2500);
  }

  /** Scrolls to the top of a page (1 is the first). */
  goTo(n) {
    const div = this.el.children[Math.max(1, Math.min(this.doc?.numPages || 1, n)) - 1];
    if (div) this.el.scrollTo({ top: div.offsetTop - 14, behavior: 'smooth' });
  }

  /** A small picture of page 1 as a data address, at most about 8 KB, or '' when that does not work. */
  async thumb() { return this.doc ? smallPicture(this.doc) : ''; }

  setZoom(z) {
    this.zoom = Math.min(4, Math.max(0.3, Math.abs(z - 1) < 0.04 ? 1 : z));
    store.setItem('tt-zoom', String(this.zoom));
    if (this.doc) this.layout();
  }

  reportPage() {
    if (!this.onPage || !this.doc) return;
    const mid = this.el.scrollTop + this.el.clientHeight / 3;
    let n = 1;
    for (const d of this.el.children) { if (d.offsetTop <= mid) n = Number(d.dataset.page); }
    this.onPage(n, this.doc.numPages);
  }

  clear() {
    this.task?.destroy();
    this.task = null;
    this.doc = null;
    this.el.innerHTML = '';
  }
}
