// The files of projects: names, big files in pieces, making, copying and reading whole projects, .zip files.
// Yjs and the zip code are loaded when they are needed, so that the projects page opens without them.
import { collection, doc, setDoc, getDocs, getDoc, writeBatch, query, orderBy, serverTimestamp, Bytes } from 'firebase/firestore';
import { db, user, myEmail, sleep, niceError, safeName, downloadBlob, filesCol, updatesCol, chunksCol, plural } from './base.js';
import { toast } from './ui.js';
import { mimeFor } from './images.js';

export const TEXT_EXT = ['tex', 'bib', 'sty', 'cls', 'bst', 'bbx', 'cbx', 'lbx', 'clo', 'def', 'cfg', 'ist', 'txt', 'csv', 'dat', 'tikz', 'md', 'ltx', 'dtx', 'ins', 'gnuplot', 'asy', 'py', 'json'];
export const ext = (n) => n.split('.').pop().toLowerCase();
export const isTextName = (n) => TEXT_EXT.includes(ext(n));
export const PATH_RE = /^([A-Za-z0-9_-][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*\.[A-Za-z0-9]+$/;
export const FOLDER_RE = /^([A-Za-z0-9_-][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*$/;
export const cleanPath = (p) => p.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/').replace(/\s+/g, '_');
// Firestore documents are limited to 1 MiB, so bigger files are split into 900 KB pieces ("chunks").
const MAX_INLINE = 700 * 1024;
const CHUNK = 900 * 1024;
export const MAX_UPLOAD = 50 * 1024 * 1024;
export const LARGE_TEXT = 400 * 1024; // bigger text files are stored as read-only files instead of live documents

export async function sha256(bytes) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// Local cache of big files in the browser (IndexedDB), keyed by content hash
const idb = new Promise((resolve) => {
  try {
    const r = indexedDB.open('tt-blobs', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('b');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => resolve(null);
  } catch { resolve(null); }
});
async function cacheGet(hash) {
  const d = await idb;
  if (!d || !hash) return null;
  return new Promise((res) => {
    const q = d.transaction('b').objectStore('b').get(hash);
    q.onsuccess = () => res(q.result || null);
    q.onerror = () => res(null);
  });
}
async function cachePut(hash, bytes) {
  const d = await idb;
  if (!d || !hash) return;
  try { d.transaction('b', 'readwrite').objectStore('b').put(bytes, hash); } catch { /* ignore */ }
}
export async function deleteAll(docs) {
  for (let i = 0; i < docs.length; i += 400) {
    const b = writeBatch(db);
    docs.slice(i, i + 400).forEach((d) => b.delete(d.ref));
    await b.commit();
  }
}

export async function yUpdateFor(text) {
  const Y = await import('yjs');
  const d = new Y.Doc();
  d.getText('t').insert(0, text);
  return Bytes.fromUint8Array(Y.encodeStateAsUpdate(d));
}
/** Saves a binary (or large text) file: small ones inline, big ones split into chunks. fig: where a plot of the figure gallery came from. */
export async function storeBinary(pid, fref, name, bytes, { largeText = false, fig = null } = {}) {
  const hash = await sha256(bytes);
  const base = { name, binary: true, size: bytes.length, mime: largeText ? 'text/plain' : mimeFor(name), hash, created: serverTimestamp() };
  if (largeText) base.largeText = true;
  if (fig) base.fig = fig; // came from the user's figure gallery: { id, v (version), n (its number) }
  if (bytes.length <= MAX_INLINE) {
    await setDoc(fref, { ...base, data: Bytes.fromUint8Array(bytes), chunks: 0 });
  } else {
    const n = Math.ceil(bytes.length / CHUNK);
    for (let i = 0; i < n; i += 8) {
      const b = writeBatch(db);
      for (let j = i; j < Math.min(n, i + 8); j++) {
        b.set(doc(chunksCol(pid, fref.id), String(j).padStart(5, '0')), { i: j, hash, d: Bytes.fromUint8Array(bytes.subarray(j * CHUNK, (j + 1) * CHUNK)) });
      }
      await b.commit();
    }
    await setDoc(fref, { ...base, chunks: n });
    await deleteAll((await getDocs(chunksCol(pid, fref.id))).docs.filter((d) => d.data().hash !== hash));
  }
  cachePut(hash, bytes);
  return hash;
}
/** The bytes of a file { pid, fid, name, data, size, hash } */
export async function getBytes(F) {
  if (F.bytes) return F.bytes;
  if (F.data) return (F.bytes = F.data.toUint8Array());
  const cached = await cacheGet(F.hash);
  if (cached) return (F.bytes = cached);
  for (let attempt = 0; attempt < 3; attempt++) {
    const s = await getDocs(query(chunksCol(F.pid, F.fid), orderBy('i')));
    const parts = s.docs.map((d) => d.data()).filter((d) => d.hash === F.hash).map((d) => d.d.toUint8Array());
    const total = parts.reduce((n, p) => n + p.length, 0);
    if (total === F.size) {
      const out = new Uint8Array(total);
      let o = 0;
      for (const p of parts) { out.set(p, o); o += p.length; }
      cachePut(F.hash, out);
      return (F.bytes = out);
    }
    await sleep(1500);
  }
  throw new Error(`Could not load ${F.name}. Try again in a moment.`);
}
export async function hashOf(F) {
  if (F.hash) return F.hash;
  if (!F._hash) F._hash = await sha256(await getBytes(F));
  return F._hash;
}

/** files: [{ name, text } | { name, bytes }], one of them with main: true. Gives the id of the new project, or null when it did not work. */
export async function createProject(name, files, extra = {}) {
  const pref = doc(collection(db, 'projects')), pid = pref.id;
  const items = files.map((f) => ({ ...f, ref: doc(filesCol(pid)) }));
  const main = items.find((f) => f.main) || items.find((f) => f.text != null) || items[0];
  try {
    await setDoc(pref, {
      name: name.slice(0, 200), owner: user.uid, ownerEmail: myEmail(), members: [myEmail()], viewers: [], commenters: [],
      mainFile: main.ref.id, engine: 'pdflatex', track: false, created: serverTimestamp(), ...extra,
    });
    let b = writeBatch(db), ops = 0, size = 0;
    for (const f of items) {
      if (f.text != null) {
        b.set(f.ref, { name: f.name, created: serverTimestamp() });
        b.set(doc(updatesCol(pid, f.ref.id)), { u: await yUpdateFor(f.text), t: serverTimestamp() });
        ops += 2;
        size += f.text.length * 2;
      }
      if (ops > 300 || size > 4e6) { await b.commit(); b = writeBatch(db); ops = 0; size = 0; }
    }
    if (ops) await b.commit();
    const bins = items.filter((f) => f.bytes);
    for (let i = 0; i < bins.length; i++) {
      toast(`Uploading file ${i + 1} of ${bins.length}…`, 20000);
      await storeBinary(pid, bins[i].ref, bins[i].name, bins[i].bytes, { largeText: bins[i].largeText });
    }
    return pid;
  } catch (e) {
    toast(e?.code === 'permission-denied' ? 'Only team members can create projects here. Ask an admin to add your address, or a teammate to invite you to a project.' : `Could not create the project: ${niceError(e)}`, 9000);
    return null;
  }
}
/** Files of any project you are a member of, without opening it, as { path: bytes } */
export async function readProjectFiles(pid) {
  const Y = await import('yjs');
  const files = {};
  for (const d of (await getDocs(filesCol(pid))).docs) {
    const x = d.data();
    if (x.folder) continue;
    if (x.binary) {
      files[x.name] = await getBytes({ pid, fid: d.id, name: x.name, data: x.data, size: x.size, hash: x.hash });
    } else {
      const ydoc = new Y.Doc();
      for (const u of (await getDocs(updatesCol(pid, d.id))).docs) { try { Y.applyUpdate(ydoc, u.data().u.toUint8Array()); } catch { /* skip a bad update */ } }
      files[x.name] = new TextEncoder().encode(ydoc.getText('t').toString());
      ydoc.destroy();
    }
  }
  return files;
}
/** Every file, owned by me, with the same main file and engine. Gives the id of the copy. */
export async function copyProject(p) {
  const name = `${p.name.slice(0, 190)} (copy)`;
  try {
    toast(`Copying “${p.name}”…`, 60000);
    const all = await readProjectFiles(p.id);
    const mainName = p.mainFile ? (await getDoc(doc(filesCol(p.id), p.mainFile))).data()?.name : null;
    const files = Object.entries(all).map(([n, bytes]) => (isTextName(n) && bytes.length <= LARGE_TEXT
      ? { name: n, text: new TextDecoder().decode(bytes) } : { name: n, bytes, largeText: isTextName(n) }));
    if (!files.length) { toast('This project has no files to copy.'); return null; }
    const main = files.find((f) => f.name === mainName) || files.find((f) => f.text && /\\documentclass/.test(f.text));
    if (main) main.main = true;
    const pid = await createProject(name, files, { engine: p.engine || 'pdflatex' });
    if (pid) toast(`Copied “${p.name}”`);
    return pid;
  } catch (e) { toast(`Could not copy: ${niceError(e)}`, 8000); return null; }
}
export async function zipBlob(files) {
  const { zipSync } = await import('fflate');
  return new Blob([zipSync(files, { level: 6 })], { type: 'application/zip' });
}
/** Several projects become one .zip with a folder for each */
export async function zipProjects(list, name) {
  try {
    const all = {}, used = new Set();
    for (let i = 0; i < list.length; i++) {
      toast(list.length > 1 ? `Preparing ${i + 1} of ${list.length}: ${list[i].name}…` : `Preparing “${list[i].name}”…`, 60000);
      const base = safeName(list[i].name || list[i].id);
      let folder = base;
      for (let n = 2; used.has(folder); n++) folder = `${base}-${n}`;
      used.add(folder);
      for (const [path, bytes] of Object.entries(await readProjectFiles(list[i].id))) all[list.length > 1 ? `${folder}/${path}` : path] = bytes;
    }
    downloadBlob(await zipBlob(all), `${list.length > 1 ? name : safeName(list[0].name)}.zip`);
    toast(`Downloaded ${list.length === 1 ? `“${list[0].name}”` : plural(list.length, 'project')}`);
  } catch (e) { toast(`Could not download: ${niceError(e)}`, 8000); }
}
/** A .zip of LaTeX files, such as an Overleaf download, as a new project. Gives its id. */
export async function importZip(file) {
  try {
    toast(`Reading ${file.name}…`, 20000);
    const { unzipSync } = await import('fflate');
    const entries = unzipSync(new Uint8Array(await file.arrayBuffer()));
    const paths = Object.keys(entries).filter((p) => !p.endsWith('/') && !/(^|\/)(__MACOSX|\.)/.test(p));
    const tops = new Set(paths.map((p) => p.split('/')[0])); // a common top folder is not needed
    const strip = tops.size === 1 && paths.every((p) => p.includes('/')) ? `${[...tops][0]}/` : '';
    const files = [], skipped = [];
    for (const p of paths) {
      const name = cleanPath(p.slice(strip.length));
      if (!PATH_RE.test(name)) { skipped.push(p); continue; }
      if (entries[p].length > MAX_UPLOAD) { skipped.push(`${p} (over ${MAX_UPLOAD / 1048576} MB)`); continue; }
      if (isTextName(name) && entries[p].length <= LARGE_TEXT) files.push({ name, text: new TextDecoder().decode(entries[p]) });
      else files.push({ name, bytes: entries[p], largeText: isTextName(name) });
    }
    if (!files.length) { toast('This .zip has no files that can be used here.'); return null; }
    const main = files.find((x) => x.name === 'main.tex' && /\\documentclass/.test(x.text)) || files.find((x) => x.text && /\\documentclass/.test(x.text)) || files.find((x) => x.text);
    if (main) main.main = true;
    const pid = await createProject(file.name.replace(/\.zip$/i, ''), files);
    if (pid) toast(skipped.length ? `Uploaded, without ${plural(skipped.length, 'file')}: ${skipped.slice(0, 5).join(', ')}${skipped.length > 5 ? '…' : ''}` : `Uploaded ${plural(files.length, 'file')}`, skipped.length ? 9000 : 3000);
    return pid;
  } catch (e) { toast(`Could not read this .zip: ${niceError(e)}`, 8000); return null; }
}
