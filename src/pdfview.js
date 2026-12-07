// Small PDF viewer built on pdf.js: lazy page rendering, zoom, and keeps the scroll position between compiles.
let pdfjs = null;
async function lib() {
  if (!pdfjs) {
    pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('./pdf.worker.min.mjs', import.meta.url).href;
  }
  return pdfjs;
}

export class PdfView {
  constructor(container, onPage) {
    this.el = container;
    this.zoom = Number(localStorage.getItem('tt-zoom') || 1);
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
    new ResizeObserver(() => { if (this.doc && Math.abs(this.el.clientWidth - this.lastWidth) > 30) this.layout(); }).observe(this.el);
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
    const avail = Math.max(200, this.el.clientWidth - 24);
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
    const dpr = window.devicePixelRatio || 1;
    const vp = page.getViewport({ scale: Number(div.dataset.scale) * dpr });
    const canvas = document.createElement('canvas');
    canvas.width = vp.width;
    canvas.height = vp.height;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp, canvas }).promise;
    div.appendChild(canvas);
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

  setZoom(z) {
    this.zoom = Math.min(4, Math.max(0.3, z));
    localStorage.setItem('tt-zoom', String(this.zoom));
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
