// "Send to TeXTogether" in the notes app of this site's owner: it opens this page (…/#from-notes) and hands over a figure, an equation
// or a typed text, from window to window, without a server. Nothing goes into a project by itself: what came is shown first.
import { collection, doc, getDocs, query, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import { $, ic, esc, db, user, myEmail, filesCol, updatesCol, tsMs, roleOf, handOver, niceError } from './base.js';
import { store } from './store.js';
import { toast, openSheet, ask } from './ui.js';
import { LARGE_TEXT, createProject, storeBinary, yUpdateFor } from './files.js';
import { plainName } from './figures.js';

// Only this address may hand something over (and, while this page runs on one's own computer, the notes app that runs there too)
const FROM = ['https://soumik-notes.github.io', ...(/^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? ['http://localhost:4870', 'http://localhost:4880'] : [])]; // 4880: our own test
const MOST = 20 * 1048576;

// ---------- Receiving ----------
/** What was sent in a form of our own, or null when it is not what we expect. The kind of a file is read from its content, not from the name or type that came with it. */
export function checked(d) {
  if (!d || typeof d !== 'object' || d.texfig !== 1 || !Array.isArray(d.files) || d.files.length > 4) return null;
  const line = (s, n) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim().slice(0, n) : '');
  const x = { name: line(d.name, 160) || 'From your notes', stem: '', pdf: null, png: null, text: null, tex: '' };
  let size = 0;
  for (const f of d.files) {
    if (!f || typeof f !== 'object' || !(f.data instanceof ArrayBuffer)) return null;
    size += f.data.byteLength;
    if (!f.data.byteLength || size > MOST) return null;
    const b = new Uint8Array(f.data), starts = (...m) => m.every((v, i) => b[i] === v);
    if (starts(0x25, 0x50, 0x44, 0x46)) x.pdf ||= b;
    else if (starts(0x89, 0x50, 0x4e, 0x47)) x.png ||= b;
    else if (/\.tex$/i.test(line(f.name, 300)) && b.length <= LARGE_TEXT) { try { x.text ??= new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return null; } } else return null;
    x.stem ||= plainName(line(f.name, 300).replace(/\.[^.]*$/, '')).slice(0, 60).replace(/-+$/, '');
  }
  if (typeof d.tex === 'string') { if (d.tex.length > 20000) return null; x.tex = d.tex.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim(); }
  return x.pdf || x.png || x.text != null || x.tex ? x : null;
}
let stop = () => {};
function listen(who) { // gives what came, 'odd' when it was not understood, null when nothing came in 30 seconds, 'newer' when the next one is expected already
  stop('newer');
  return new Promise((done) => {
    let n = 0, timer = 0;
    const ask1 = () => FROM.forEach((o) => { try { who.postMessage({ texfig: 1, ready: true }, o); } catch { /* the other window is gone */ } });
    const hear = (e) => {
      if (e.source !== who || !FROM.includes(e.origin) || e.data?.texfig !== 1) return;
      const x = checked(e.data);
      who.postMessage(x ? { texfig: 1, got: true } : { texfig: 1, got: false }, e.origin);
      end(x || 'odd');
    };
    const end = (x) => { clearInterval(timer); removeEventListener('message', hear); done(x); };
    stop = end;
    addEventListener('message', hear);
    timer = setInterval(() => (++n > 100 ? end(null) : ask1()), 300);
    ask1();
  });
}

// ---------- Kept for this tab until it is in a project: signing in may load the page again ----------
// The memory of the tab is written at once and nobody else can see it. What is too large for it (a few MB) goes into the browser's
// database under a number that only this tab knows; what was never used there goes after a day.
const KEY = 'tt-received', DAY = 86400e3;
const here = { get: () => { try { return sessionStorage.getItem(KEY); } catch { return null; } }, set: (v) => { try { if (v) sessionStorage.setItem(KEY, v); else sessionStorage.removeItem(KEY); return true; } catch { return false; } } };
const toText = (b) => { let t = ''; for (let k = 0; b && k < b.length; k += 32768) t += String.fromCharCode(...b.subarray(k, k + 32768)); return b && btoa(t); };
const toBytes = (t) => t && Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
async function kept(how, f) {
  const d = await new Promise((ok, no) => { const r = indexedDB.open('tt-received', 1); r.onupgradeneeded = () => r.result.createObjectStore('kept'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  try { return await new Promise((ok, no) => { const t = d.transaction('kept', how), q = f(t.objectStore('kept')); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error); }); } finally { d.close(); }
}
let x = null, change = () => {};
function keep() { // resolves when it is stored
  const y = { ...x, png: x.pdf ? null : x.png }; // the picture was only for looking at it: it can be made from the PDF again
  if (here.set(JSON.stringify({ ...y, pdf: toText(y.pdf), png: toText(y.png) }))) return Promise.resolve();
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  here.set(null); here.set(id);
  return kept('readwrite', (s) => { s.openCursor().onsuccess = (e) => { const c = e.target.result; if (c) { if (!(Date.now() - c.value.at < DAY)) c.delete(); c.continue(); } }; return s.put({ ...y, at: Date.now() }, id); }).catch(() => {});
}
async function fromBefore() {
  const v = here.get();
  if (!v) return null;
  try { if (v[0] === '{') { const y = JSON.parse(v); return { ...y, pdf: toBytes(y.pdf), png: toBytes(y.png) }; } return await kept('readonly', (s) => s.get(v)) || null; } catch { return null; }
}
function drop() { const id = here.get(); here.set(null); if (id && id[0] !== '{') kept('readwrite', (s) => s.delete(id)).catch(() => {}); }

/** Called once, when the page starts. again: draws the page anew when something has come. */
export async function start(again) {
  change = again;
  if (location.hash === '#from-notes') { await receive(again); return; }
  x = await fromBefore();
  if (x) show1(); else here.set(null);
}
/** Something is about to come, on the first load or into a tab that is open already. */
export async function receive(again) {
  change = again;
  const got = window.opener ? await listen(window.opener) : 'none';
  if (location.hash === '#from-notes') history.replaceState(history.state, '', location.pathname + location.search);
  if (got === 'odd') toast('Your notes sent something that this page does not understand. Download it there and upload it here instead.', 9000);
  if (got === null) toast('Nothing arrived from your notes. Send it there once more.', 9000);
  if (!got || typeof got === 'string') return;
  if (x) drop(); // the last one was not used
  x = got;
  await Promise.race([keep(), new Promise((r) => setTimeout(r, 4000))]); // from now on the page may be loaded again
  show1();
}
const open1 = () => !!user && ['dash', 'editor'].some((v) => !$(`#view-${v}`).classList.contains('hidden'));
const show1 = () => { if (open1()) offer(); else change(); };
export const waiting = () => (x ? x.name : '');

// ---------- Showing it, and choosing the project ----------
const kindOf = (y) => (y.pdf || y.png ? 'figure' : y.text != null ? 'text' : 'equation');
const whole = (t) => /^[^%\n]*\\documentclass/m.test(t);
let sheet = null, shown = null;
function build() {
  sheet = document.createElement('dialog');
  sheet.id = 'got-dlg'; sheet.className = 'sheet ins'; sheet.setAttribute('aria-labelledby', 'got-title');
  sheet.innerHTML = `<form class="pad"><h2 id="got-title">From your notes</h2><div id="got-show" class="gotshow"></div><p id="got-name"></p>
    <div class="grp"><label><span class="grow">Put it into</span><select id="got-pid" aria-label="Project"></select></label></div>
    <div class="ends"><button type="button" class="btn" id="got-no">Cancel</button><button type="submit" class="btn go" id="got-go">Continue</button></div></form>`;
  document.body.append(sheet);
  $('#got-no').onclick = () => sheet.close('cancel');
  $('form', sheet).onsubmit = (e) => { e.preventDefault(); add(); };
}
async function draw(box) {
  box.className = `gotshow ${kindOf(x)}`;
  if (kindOf(x) === 'equation') { const { typeset } = await import('./mathpreview.js'); await typeset(box, x.tex); return; }
  if (kindOf(x) === 'text') { box.textContent = x.text.slice(0, 1500); return; }
  const i = new Image();
  i.alt = 'What your notes sent';
  if (x.png) i.src = URL.createObjectURL(new Blob([x.png], { type: 'image/png' }));
  else { const { firstPage } = await import('./pdfview.js'); i.src = (await firstPage(x.pdf.slice(), 800)).toDataURL(); }
  box.replaceChildren(i);
}
export async function offer() {
  if (!x || !open1() || (sheet?.open && shown === x)) return;
  if (!sheet) build();
  const y = x;
  if (shown !== y) { shown = y; $('#got-show').replaceChildren(); draw($('#got-show')).catch(() => { $('#got-show').innerHTML = ic('image'); }); }
  $('#got-name').textContent = y.name;
  const pick = $('#got-pid'), go = $('#got-go');
  pick.innerHTML = '<option value="">Looking for your projects…</option>'; pick.disabled = go.disabled = true;
  if (!sheet.open) openSheet(sheet, { focus: '#got-pid', onClose: (how) => { if (how !== 'cancel' || !x) return; const z = x; x = null; drop(); toast('Nothing was added', 9000, { label: 'Show it again', run: () => { x = z; keep(); offer(); } }); } });
  let list = [], last = [];
  try { last = JSON.parse(store.getItem('tt-recent') || '[]'); } catch { /* none yet */ }
  try { list = (await getDocs(query(collection(db, 'projects'), where('members', 'array-contains', myEmail())))).docs.map((d) => ({ id: d.id, ...d.data() })); } catch (e) { toast(niceError(e)); }
  const at = (p) => { const i = last.indexOf(p.id); return i < 0 ? 99 : i; }, when = (p) => tsMs(p.updated ?? p.created);
  list = list.filter((p) => !p.trashed && roleOf(p, myEmail()) === 'edit').sort((a, b) => at(a) - at(b) || when(b) - when(a)); // the one opened last comes first
  pick.innerHTML = `<button type="button"><selectedcontent></selectedcontent></button>${list.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}<option value="+">A new project</option>`;
  pick.disabled = go.disabled = false;
  pick.focus();
}

// ---------- Into the project ----------
/** A free name in a project; replace: the file that is there and goes. Null when the person changed their mind. */
async function place(names, name, picture) {
  const there = names.find((f) => f.name === name), dot = name.lastIndexOf('.');
  if (!there) return { name };
  if (picture && there.binary) {
    const say = await ask({ title: `${name.split('/').pop()} is already in this project`, text: 'Replace it with the one from your notes, or keep both under different names?', action: 'Replace', also: 'Keep both' });
    if (say === false) return null;
    if (say === true) return { name, id: there.id };
  }
  for (let n = 2; ; n++) { const other = `${name.slice(0, dot)}-${n}${name.slice(dot)}`; if (!names.some((f) => f.name === other)) return { name: other }; }
}
async function add() {
  const y = x, go = $('#got-go'), kind = kindOf(y), stem = y.stem || plainName(y.name).slice(0, 60);
  let pid = $('#got-pid').value, name = kind === 'figure' ? `figures/${stem}.${y.pdf ? 'pdf' : 'png'}` : kind === 'text' ? `${stem}.tex` : '';
  if (!pid || go.classList.contains('busy')) return;
  if (!navigator.onLine) { toast('You are offline. Try again when there is a connection.'); return; }
  go.classList.add('busy');
  try {
    const bytes = y.pdf || y.png;
    if (pid === '+') {
      const alone = kind === 'text' && whole(y.text), { TEMPLATES } = await import('./templates.js');
      const files = alone ? [{ name: 'main.tex', text: y.text, main: true }] : TEMPLATES.find((t) => t.id === 'article').files.map((f, i) => ({ name: f.name, text: f.text, main: i === 0 }));
      if (kind === 'figure') files.push({ name, bytes }); else if (kind === 'text' && !alone) files.push({ name, text: y.text });
      pid = await createProject(y.name, files);
      if (!pid) return;
      if (alone) name = 'main.tex';
    } else if (name) {
      const names = (await getDocs(filesCol(pid))).docs.map((d) => ({ id: d.id, ...d.data() }));
      if (kind === 'figure' && !names.some((f) => f.name === 'figures' || f.name.startsWith('figures/'))) name = name.slice(8);
      const to = await place(names, name, kind === 'figure');
      if (!to) return;
      ({ name } = to);
      const ref = to.id ? doc(filesCol(pid), to.id) : doc(filesCol(pid));
      if (kind === 'figure') await storeBinary(pid, ref, name, bytes);
      else { const b = writeBatch(db); b.set(ref, { name, created: serverTimestamp() }); b.set(doc(updatesCol(pid, ref.id)), { u: await yUpdateFor(y.text), t: serverTimestamp() }); await b.commit(); }
    }
    handOver.put.push({ pid, kind, name, tex: y.tex, open: kind === 'text' && whole(y.text) });
    if (x === y) { x = null; drop(); sheet.close('done'); } // or the next one has come meanwhile and stands there
    if (location.hash === `#/p/${pid}`) change(); else location.hash = `#/p/${pid}`;
  } catch (e) { toast(niceError(e), 8000); } finally { go.classList.remove('busy'); }
}
