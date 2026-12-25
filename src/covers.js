// The cover of a project: page 1 of the PDF that its main file gives. A small picture stands in the project itself (thumb, for the
// list). The sharp one is a document of its own beside the main file, so that the list of projects stays quick to load.
import { doc, getDoc, getDocs, getDocFromCache, writeBatch, serverTimestamp, Bytes } from 'firebase/firestore';
import { db, user, settings, projDoc, filesCol, chunksCol, updatesCol } from './base.js';
import { store } from './store.js';
import { sha256, getBytes } from './files.js';

const coverRef = (pid, fid) => doc(chunksCol(pid, fid), 'cover');
/** A short sign of a text: says whether the sharp picture belongs to the small one. */
export const signOf = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return `${h.toString(36)}-${s.length}`; };

/** Saves both pictures of page 1. pdf: an open document of pdf.js. */
export async function saveCover(pid, mainFid, pdf, thumb) {
  const { sharpPicture } = await import('./pdfview.js'), blob = await sharpPicture(pdf), b = writeBatch(db);
  b.update(projDoc(pid), { thumb });
  if (blob) b.set(coverRef(pid, mainFid), { cover: Bytes.fromUint8Array(new Uint8Array(await blob.arrayBuffer())), type: blob.type, of: signOf(thumb), t: serverTimestamp() });
  await b.commit();
}

const urls = new Map(); // project id: { of, url }
/** The address of the sharp picture, or '' while there is none. Looked for in this browser first, so that it costs nothing the next time. */
export async function coverUrl(p) {
  if (!p.thumb || !p.mainFile) return '';
  const of = signOf(p.thumb), known = urls.get(p.id);
  if (known?.of === of) return known.url;
  const ref = coverRef(p.id, p.mainFile);
  let d = await getDocFromCache(ref).then((s) => s.data(), () => null);
  if (d?.of !== of) d = await getDoc(ref).then((s) => s.data(), () => null);
  const url = d?.of === of && /^image\/(webp|jpeg|png)$/.test(d.type) && d.cover?.toUint8Array ? URL.createObjectURL(new Blob([d.cover.toUint8Array()], { type: d.type })) : '';
  urls.set(p.id, { of, url });
  return url;
}

// ---------- A cover for a project that was never compiled here ----------
const clean = (u) => (u || '').trim().replace(/\/+$/, '');
async function compiler() { // this computer when it compiles, else the server of the site; never the free public one
  const server = clean(store.getItem('tt-compiler') ?? window.COMPILER_URL);
  if (!settings.localCompile) return server;
  const local = clean(store.getItem('tt-local-url') || 'http://127.0.0.1:4790');
  return fetch(`${local}/health`).then((r) => (r.ok ? local : server), () => server);
}
/** Compiles a project quietly and saves its cover. Gives true, or false when LaTeX makes no PDF of it; fails when nobody answers. */
export async function makeCover(p, signal) {
  const base = await compiler();
  if (!base) throw new Error('no compiler');
  const docs = (await getDocs(filesCol(p.id))).docs.map((d) => ({ fid: d.id, ...d.data() })).filter((f) => !f.folder), main = docs.find((f) => f.fid === p.mainFile);
  if (!main || main.binary || docs.reduce((n, f) => n + (f.size || 0), 0) > 30e6) return false; // a very large one is compiled when somebody opens it
  const Y = await import('yjs'), files = [];
  for (const f of docs) {
    if (signal.aborted) throw new Error('stopped');
    let bytes;
    if (f.binary) bytes = await getBytes({ pid: p.id, fid: f.fid, name: f.name, data: f.data, size: f.size, hash: f.hash });
    else {
      const y = new Y.Doc();
      for (const u of (await getDocs(updatesCol(p.id, f.fid))).docs) { try { Y.applyUpdate(y, u.data().u.toUint8Array()); } catch { /* skip a bad update */ } }
      bytes = new TextEncoder().encode(y.getText('t').toString());
      y.destroy();
    }
    files.push({ path: f.name, bytes, hash: await sha256(bytes) });
  }
  const token = await user.getIdToken(), post = (path, o) => fetch(base + path, { method: 'POST', signal, body: o.body, headers: { Authorization: `Bearer ${token}`, ...o.headers } });
  let missing = (await (await post('/missing', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hashes: [...new Set(files.map((f) => f.hash))] }) })).json()).missing;
  for (let i = 0; i < 2; i++) {
    const fd = new FormData(), sent = new Set();
    fd.append('manifest', JSON.stringify({ projectId: p.id, main: main.name, engine: p.engine || 'pdflatex', draft: false, files: files.map(({ path, hash }) => ({ path, hash })) }));
    for (const f of files) if (missing.includes(f.hash) && !sent.has(f.hash)) { sent.add(f.hash); fd.append('blob', new Blob([f.bytes]), f.hash); }
    const res = await post('/compile', { body: fd, headers: { 'X-Project-Id': p.id } });
    if (res.status === 409) { missing = (await res.json()).missing; continue; }
    if (!res.ok) throw new Error('refused');
    const { build } = await res.json();
    if (!build) return false;
    const data = new Uint8Array(await (await fetch(`${base}/build/${build}.pdf`, { signal })).arrayBuffer()), { openPdf, smallPicture } = await import('./pdfview.js'), pdf = await openPdf(data);
    try { const thumb = await smallPicture(pdf); if (thumb) await saveCover(p.id, p.mainFile, pdf, thumb); return !!thumb; } finally { pdf.destroy(); }
  }
  return false;
}
