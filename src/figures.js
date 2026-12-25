// "From my figures": talks to the figkeep gallery, a small program on the user's own computer that keeps their plots.
// It only ever hands out names, dates and pictures. No page code here, so it is easy to test.

import { store } from './store.js';

const PORTS = [4791, 4792];
let base = ''; // the address that answered last

/** All figures of the gallery on this computer, or null when it is not running (or the browser did not allow asking). */
export async function myFigures() {
  for (const url of base ? [base] : PORTS.map((p) => store.getItem('tt-figures-url') || `http://127.0.0.1:${p}`)) {
    try {
      const r = await fetch(`${url}/share/figures`, { cache: 'no-store' }); // plain fetch: browsers are strict about pages talking to 127.0.0.1
      const j = await r.json();
      if (r.ok && j.app === 'figkeep') { base = url; return j.figures; }
    } catch { /* not there */ }
  }
  base = '';
  return null;
}
const bytesOf = async (path) => {
  const r = await fetch(`${base}/share/${path}`);
  if (!r.ok) throw new Error('This figure is no longer in your gallery');
  return new Uint8Array(await r.arrayBuffer());
};
export const previewOf = async (f) => URL.createObjectURL(new Blob([await bytesOf(f.show.endsWith('.svg') ? `file/${f.show}` : `preview/${f.show}?w=480`)], { type: f.show.endsWith('.svg') ? 'image/svg+xml' : 'image/png' }));

/** The best file for LaTeX: the PDF stays sharp at every size. A project file that already uses a PNG keeps its kind if it can. */
export function fileFor(f, wanted) {
  const kind = wanted && f.files[wanted] ? wanted : ['pdf', 'png', 'jpg', 'jpeg'].find((k) => f.files[k]);
  return { kind, ...f.files[kind] };
}
export const download = (file) => bytesOf(`file/${file.file}`);

/** Is there something newer in the gallery than what the project has? Returns the figure of the gallery, or null. */
export function newerThan(fig, list) {
  const f = fig && list?.find((x) => x.id === fig.id);
  return f && f.version !== fig.v ? f : null;
}

/** Name in the project: letters, digits, - and _ only, so LaTeX has no trouble with it. */
export const plainName = (name) => name.normalize('NFKD').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'figure';

/** Comments on the project's figures, in the form the gallery keeps: {figure id: [comment]} */
export function commentsForGallery(files, comments, ms) {
  const iso = (t) => new Date(ms(t) || Date.now()).toISOString();
  const out = {};
  for (const F of files) if (F.fig) out[F.fig.id] ||= [];
  for (const c of comments) {
    if (!c.fig || !out[c.fig.id]) continue;
    out[c.fig.id].push({ id: c.id, version: c.fig.v, name: c.name || 'Someone', text: c.text, created: iso(c.ts), resolved: !!c.resolved,
      replies: (c.replies || []).map((r) => ({ name: r.name || 'Someone', text: r.text, created: iso(r.ts) })) });
  }
  return out;
}
export async function sendComments(project, name, figures) {
  if (!base) return false;
  const r = await fetch(`${base}/share/comments`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Figkeep': '1' }, body: JSON.stringify({ project, name, figures }) });
  return r.ok;
}
