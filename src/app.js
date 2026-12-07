// TeXTogether: a collaborative LaTeX editor that runs as a static site (GitHub Pages).
// Firebase Authentication (email/password + Google) = sign-in
// Cloud Firestore = storage + live sync (edits are Yjs CRDT updates, so concurrent edits merge cleanly)
// texlive.net = LaTeX compiler (full TeX Live)
import { initializeApp } from 'firebase/app';
import {
  getAuth, connectAuthEmulator, GoogleAuthProvider, signInWithPopup,
  createUserWithEmailAndPassword, signInWithEmailAndPassword, sendEmailVerification,
  sendPasswordResetEmail, onAuthStateChanged, signOut,
} from 'firebase/auth';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, connectFirestoreEmulator,
  collection, doc, setDoc, getDocs, updateDoc, deleteDoc, onSnapshot, query, where, orderBy, limit,
  limitToLast, writeBatch, serverTimestamp, arrayUnion, arrayRemove, Bytes, getDoc,
} from 'firebase/firestore';
import * as Y from 'yjs';
import { yCollab } from 'y-codemirror.next';
import * as awarenessProtocol from 'y-protocols/awareness';
import { EditorView, basicSetup } from 'codemirror';
import { keymap, Decoration } from '@codemirror/view';
import { EditorState, Prec, Compartment, StateEffect, StateField, ChangeSet, Transaction } from '@codemirror/state';
import { StreamLanguage } from '@codemirror/language';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { oneDark } from '@codemirror/theme-one-dark';
import { vim } from '@replit/codemirror-vim';
import { zipSync, unzipSync } from 'fflate';
import { diffLines } from 'diff';
import { TEMPLATES } from './templates.js';
import { parseLog, countWords } from './latex.js';
import { imageToAsciiPdf, isImageName, mimeFor } from './images.js';
import { PdfView } from './pdfview.js';

const $ = (s) => document.querySelector(s);
const ic = (n, cls = '') => `<svg class="i${cls ? ` ${cls}` : ''}"><use href="#i-${n}"/></svg>`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const enc = encodeURIComponent;
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

let toastTimer;
function toast(msg, ms = 4000) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
}
function show(name) {
  for (const v of document.querySelectorAll('.view')) v.classList.toggle('hidden', v.id !== `view-${name}`);
}
// Project roles: 'edit' (default), 'comment' (read + comment), 'view' (read only)
const roleOf = (meta, email) => ((meta?.viewers || []).includes(email) ? 'view' : (meta?.commenters || []).includes(email) ? 'comment' : 'edit');
const ROLE_LABEL = { edit: 'can edit', comment: 'can comment', view: 'can view' };
function niceError(e) {
  const m = {
    'auth/invalid-credential': 'Wrong email or password.',
    'auth/wrong-password': 'Wrong email or password.',
    'auth/user-not-found': 'No account with that email. Click "Create account".',
    'auth/email-already-in-use': 'An account with this email already exists. Sign in instead (or use Google).',
    'auth/weak-password': 'Password must be at least 6 characters.',
    'auth/invalid-email': 'That email address looks wrong.',
    'auth/too-many-requests': 'Too many attempts. Please wait a few minutes.',
    'auth/popup-closed-by-user': 'Sign-in window was closed.',
    'auth/operation-not-allowed': 'Email + password sign-in is switched off. The site owner must turn it on in Firebase console → Authentication → Sign-in method → Email/Password. Until then, use "Sign in with Google".',
    'auth/unauthorized-domain': 'This website is not in Firebase → Authentication → Settings → Authorized domains.',
    'permission-denied': 'You do not have permission to do that.',
    'resource-exhausted': 'The free Firebase quota for today is used up. It resets at midnight (Pacific time).',
  };
  return m[e?.code] || e?.message || String(e);
}
function timeAgo(ms) {
  if (!ms) return 'just now';
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ms).toLocaleString();
}
const tsMs = (t) => (t?.toMillis ? t.toMillis() : typeof t === 'number' ? t : Date.now());
function downloadBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const safeName = (s) => s.replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '') || 'project';

// ---------- Settings (per browser) ----------
const settings = Object.assign(
  { theme: 'light', fontSize: 14, spell: true, keys: 'default', auto: false },
  JSON.parse(localStorage.getItem('tt-settings') || '{}'),
);
const saveSettings = () => localStorage.setItem('tt-settings', JSON.stringify(settings));
document.body.classList.toggle('dark', settings.theme === 'dark');

// ---------- Firebase setup ----------
const cfg = window.FIREBASE_CONFIG;
if (!cfg || !cfg.apiKey || cfg.apiKey.startsWith('PASTE')) {
  $('#view-loading').innerHTML =
    '<div class="card"><h2>Almost there!</h2><p>Paste your Firebase config into <code>firebase-config.js</code>. See README.md.</p></div>';
  throw new Error('Firebase is not configured');
}
const app = initializeApp(cfg);
const auth = getAuth(app);
const emulators = cfg.useEmulators && location.hostname === 'localhost';
const db = initializeFirestore(app, emulators ? {} : { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
if (emulators) { // local testing only
  connectAuthEmulator(auth, 'http://localhost:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, 'localhost', 8085);
}

const EMAIL_RE = /^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/;
const myEmail = () => user.email.toLowerCase();

function colorFor(id) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return { color: `hsl(${h} 70% 45%)`, light: `hsl(${h} 70% 45% / 0.2)` };
}
const displayName = (u) => u.displayName || u.email.split('@')[0];
const initials = (n) => n.split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

// Files
const TEXT_EXT = ['tex', 'bib', 'sty', 'cls', 'bst', 'bbx', 'cbx', 'lbx', 'clo', 'def', 'cfg', 'ist', 'txt', 'csv', 'dat', 'tikz', 'md', 'ltx', 'dtx', 'ins', 'gnuplot', 'asy', 'py', 'json'];
const ext = (n) => n.split('.').pop().toLowerCase();
const isTextName = (n) => TEXT_EXT.includes(ext(n));
const PATH_RE = /^([A-Za-z0-9_-][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*\.[A-Za-z0-9]+$/;
const FOLDER_RE = /^([A-Za-z0-9_-][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*$/;
// Firestore documents are limited to 1 MiB, so bigger files are split into 900 KB pieces ("chunks").
const MAX_INLINE = 700 * 1024;
const CHUNK = 900 * 1024;
const MAX_UPLOAD = 50 * 1024 * 1024;
const LARGE_TEXT = 400 * 1024; // bigger text files are stored as read-only files instead of live documents
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function sha256(bytes) {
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
const cleanPath = (p) => p.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/').replace(/\s+/g, '_');

// Firestore paths
const projDoc = (pid) => doc(db, 'projects', pid);
const filesCol = (pid) => collection(db, 'projects', pid, 'files');
const updatesCol = (pid, fid) => collection(db, 'projects', pid, 'files', fid, 'updates');
const versionsCol = (pid, fid) => collection(db, 'projects', pid, 'files', fid, 'versions');
const presenceCol = (pid) => collection(db, 'projects', pid, 'presence');
const awareCol = (pid) => collection(db, 'projects', pid, 'aware');
const commentsCol = (pid) => collection(db, 'projects', pid, 'comments');
const changesCol = (pid) => collection(db, 'projects', pid, 'changes');
const messagesCol = (pid) => collection(db, 'projects', pid, 'messages');
const chunksCol = (pid, fid) => collection(db, 'projects', pid, 'files', fid, 'chunks');

// ---------- Auth ----------
let user = null;
const loginMsg = (t) => { $('#login-msg').textContent = t; };
const creds = () => [$('#login-email').value.trim().toLowerCase(), $('#login-pass').value];

$('#btn-google').onclick = async () => {
  try { await signInWithPopup(auth, new GoogleAuthProvider()); } catch (e) { loginMsg(niceError(e)); }
};
$('#form-email').onsubmit = async (ev) => {
  ev.preventDefault();
  const [email, pass] = creds();
  try { await signInWithEmailAndPassword(auth, email, pass); } catch (e) { loginMsg(niceError(e)); }
};
$('#btn-signup').onclick = async () => {
  const [email, pass] = creds();
  if (!EMAIL_RE.test(email)) return loginMsg('Enter your email address first.');
  if (pass.length < 6) return loginMsg('Choose a password with at least 6 characters.');
  try {
    const { user: u } = await createUserWithEmailAndPassword(auth, email, pass);
    await sendEmailVerification(u, { url: location.origin + location.pathname });
  } catch (e) { loginMsg(niceError(e)); }
};
$('#btn-reset').onclick = async (ev) => {
  ev.preventDefault();
  const [email] = creds();
  if (!EMAIL_RE.test(email)) return loginMsg('Type your email above, then click "Forgot password?" again.');
  try {
    await sendPasswordResetEmail(auth, email);
    loginMsg(`If an account exists for ${email}, a password reset email is on its way.`);
  } catch (e) { loginMsg(niceError(e)); }
};
// Email/password accounts must verify their address before they can open projects,
// otherwise anyone could sign up as someone else's email and see their invites.
$('#btn-verified').onclick = async () => {
  await user.reload();
  await user.getIdToken(true);
  if (auth.currentUser.emailVerified) { user = auth.currentUser; route(); }
  else $('#verify-msg').textContent = 'Not verified yet. Click the link in the email first.';
};
$('#btn-resend').onclick = async () => {
  try {
    await sendEmailVerification(user, { url: location.origin + location.pathname });
    $('#verify-msg').textContent = 'Sent! Check your inbox and spam folder.';
  } catch (e) { $('#verify-msg').textContent = niceError(e); }
};
$('#btn-verify-logout').onclick = () => signOut(auth);
$('#btn-logout').onclick = () => signOut(auth);

onAuthStateChanged(auth, (u) => { user = u; route(); });
window.addEventListener('hashchange', route);

function route() {
  if (!user) {
    closeProject();
    stopDash();
    if (location.hash.startsWith('#/p/')) localStorage.setItem('afterLogin', location.hash);
    show('login');
    return;
  }
  if (!user.emailVerified) {
    closeProject();
    stopDash();
    $('#verify-email').textContent = user.email;
    show('verify');
    return;
  }
  const after = localStorage.getItem('afterLogin');
  if (after) {
    localStorage.removeItem('afterLogin');
    if (location.hash !== after) { location.hash = after; return; }
  }
  const m = location.hash.match(/^#\/p\/([\w-]+)/);
  if (m) openProject(m[1]);
  else showDash();
}

// ---------- Dashboard ----------
let dashUnsub = null;
const stopDash = () => { if (dashUnsub) { dashUnsub(); dashUnsub = null; } };

function showDash() {
  closeProject();
  show('dash');
  $('#me').textContent = user.email;
  stopDash();
  dashUnsub = onSnapshot(query(collection(db, 'projects'), where('members', 'array-contains', myEmail())), (snap) => {
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => tsMs(b.created) - tsMs(a.created));
    $('#no-projects').classList.toggle('hidden', list.length > 0);
    $('#project-list').innerHTML = list.map((p) => `
      <li>
        <a href="#/p/${p.id}">${esc(p.name)}</a>
        <span class="muted small">${p.members.length} member${p.members.length === 1 ? '' : 's'} · ${p.owner === user.uid ? 'You own this' : `Owner: ${esc(p.ownerEmail || '')}`}${roleOf(p, myEmail()) !== 'edit' ? ` · ${ROLE_LABEL[roleOf(p, myEmail())]}` : ''}</span>
        ${p.owner === user.uid ? `<button data-del="${p.id}" title="Delete project">Delete</button>` : ''}
      </li>`).join('');
  }, (e) => toast(niceError(e)));
}

async function deleteAll(docs) {
  for (let i = 0; i < docs.length; i += 400) {
    const b = writeBatch(db);
    docs.slice(i, i + 400).forEach((d) => b.delete(d.ref));
    await b.commit();
  }
}

$('#project-list').onclick = async (ev) => {
  const pid = ev.target.dataset?.del;
  if (!pid) return;
  if (!confirm('Delete this project for everyone? This cannot be undone.')) return;
  try {
    toast('Deleting…');
    const files = await getDocs(filesCol(pid));
    for (const f of files.docs) {
      await deleteAll((await getDocs(updatesCol(pid, f.id))).docs);
      await deleteAll((await getDocs(versionsCol(pid, f.id))).docs);
      await deleteAll((await getDocs(chunksCol(pid, f.id))).docs);
    }
    await deleteAll(files.docs);
    for (const c of [presenceCol, awareCol, commentsCol, changesCol, messagesCol]) await deleteAll((await getDocs(c(pid))).docs);
    await deleteDoc(projDoc(pid));
    toast('Project deleted');
  } catch (e) {
    toast(niceError(e));
  }
};

// New project dialog with templates
const newDlg = $('#new-dlg');
let chosenTemplate = TEMPLATES[0].id;
$('#template-list').innerHTML = TEMPLATES.map((t) => `
  <button type="button" class="tpl" data-tpl="${t.id}"><b>${esc(t.title)}</b><span class="muted small">${esc(t.desc)}</span></button>`).join('');
$('#template-list').onclick = (ev) => {
  const b = ev.target.closest('[data-tpl]');
  if (!b) return;
  chosenTemplate = b.dataset.tpl;
  document.querySelectorAll('.tpl').forEach((x) => x.classList.toggle('sel', x === b));
};
$('#btn-new').onclick = () => {
  $('#new-name').value = '';
  document.querySelectorAll('.tpl').forEach((x) => x.classList.toggle('sel', x.dataset.tpl === chosenTemplate));
  newDlg.showModal();
  $('#new-name').focus();
};
$('#new-cancel').onclick = () => newDlg.close();
$('#new-form').onsubmit = async (ev) => {
  ev.preventDefault();
  const t = TEMPLATES.find((x) => x.id === chosenTemplate);
  const name = $('#new-name').value.trim() || t.title;
  newDlg.close();
  await createProject(name, t.files.map((f, i) => ({ name: f.name, text: f.text, main: i === 0 })));
};

// Upload a .zip as a new project
$('#btn-import').onclick = () => $('#zip-input').click();
$('#zip-input').onchange = async (ev) => {
  const f = ev.target.files[0];
  ev.target.value = '';
  if (!f) return;
  try {
    toast('Reading zip…', 20000);
    const entries = unzipSync(new Uint8Array(await f.arrayBuffer()));
    let paths = Object.keys(entries).filter((p) => !p.endsWith('/') && !/(^|\/)(__MACOSX|\.)/.test(p));
    // strip a common top folder
    const tops = new Set(paths.map((p) => p.split('/')[0]));
    const strip = tops.size === 1 && paths.every((p) => p.includes('/')) ? `${[...tops][0]}/` : '';
    const files = [];
    const skipped = [];
    for (const p of paths) {
      const name = cleanPath(p.slice(strip.length));
      if (!PATH_RE.test(name)) { skipped.push(p); continue; }
      if (entries[p].length > MAX_UPLOAD) { skipped.push(`${p} (over ${MAX_UPLOAD / 1048576} MB)`); continue; }
      if (isTextName(name) && entries[p].length <= LARGE_TEXT) files.push({ name, text: new TextDecoder().decode(entries[p]) });
      else files.push({ name, bytes: entries[p], largeText: isTextName(name) });
    }
    if (!files.length) return toast('No usable files found in the zip.');
    const main = files.find((x) => x.name === 'main.tex' && /\\documentclass/.test(x.text))
      || files.find((x) => x.text && /\\documentclass/.test(x.text)) || files.find((x) => x.text);
    if (main) main.main = true;
    await createProject(f.name.replace(/\.zip$/i, ''), files);
    if (skipped.length) toast(`Imported. Skipped ${skipped.length} file(s): ${skipped.slice(0, 5).join(', ')}${skipped.length > 5 ? '…' : ''}`, 8000);
  } catch (e) {
    toast(`Could not import zip: ${niceError(e)}`);
  }
};

const yUpdateFor = (text) => {
  const d = new Y.Doc();
  d.getText('t').insert(0, text);
  return Bytes.fromUint8Array(Y.encodeStateAsUpdate(d));
};

// Save a binary (or large text) file: small ones inline, big ones split into chunks.
async function storeBinary(pid, fref, name, bytes, { largeText = false } = {}) {
  const hash = await sha256(bytes);
  const base = { name, binary: true, size: bytes.length, mime: largeText ? 'text/plain' : mimeFor(name), hash, created: serverTimestamp() };
  if (largeText) base.largeText = true;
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
    const stale = (await getDocs(chunksCol(pid, fref.id))).docs.filter((d) => d.data().hash !== hash);
    await deleteAll(stale);
  }
  cachePut(hash, bytes);
  return hash;
}
async function getBytes(F) {
  if (F.bytes) return F.bytes;
  if (F.data) return (F.bytes = F.data.toUint8Array());
  const cached = await cacheGet(F.hash);
  if (cached) return (F.bytes = cached);
  for (let attempt = 0; attempt < 3; attempt++) {
    const s = await getDocs(query(chunksCol(P.pid, F.fid), orderBy('i')));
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
async function hashOf(F) {
  if (F.hash) return F.hash;
  if (!F._hash) F._hash = await sha256(await getBytes(F));
  return F._hash;
}

// files: [{name, text} | {name, bytes}], one with main: true
async function createProject(name, files) {
  const pref = doc(collection(db, 'projects'));
  const pid = pref.id;
  const items = files.map((f) => ({ ...f, ref: doc(filesCol(pid)) }));
  const main = items.find((f) => f.main) || items.find((f) => f.text != null) || items[0];
  try {
    await setDoc(pref, {
      name: name.slice(0, 200), owner: user.uid, ownerEmail: myEmail(), members: [myEmail()], viewers: [], commenters: [],
      mainFile: main.ref.id, engine: 'pdflatex', track: false, created: serverTimestamp(),
    });
    let b = writeBatch(db);
    let ops = 0;
    let size = 0;
    for (const f of items) {
      if (f.text != null) {
        b.set(f.ref, { name: f.name, created: serverTimestamp() });
        b.set(doc(updatesCol(pid, f.ref.id)), { u: yUpdateFor(f.text), t: serverTimestamp() });
        ops += 2;
        size += f.text.length * 2;
      }
      if (ops > 300 || size > 4e6) { await b.commit(); b = writeBatch(db); ops = 0; size = 0; }
    }
    if (ops) await b.commit();
    const bins = items.filter((f) => f.bytes);
    for (let i = 0; i < bins.length; i++) {
      toast(`Uploading files… ${i + 1}/${bins.length}`, 20000);
      await storeBinary(pid, bins[i].ref, bins[i].name, bins[i].bytes, { largeText: bins[i].largeText });
    }
    location.hash = `#/p/${pid}`;
  } catch (e) {
    toast(`Could not create project: ${niceError(e)}`);
  }
}

// ---------- Editor extensions: marks for comments and tracked changes ----------
const setMarks = StateEffect.define();
const trackEffect = StateEffect.define(); // value: [{type, from, to}] in new-doc coordinates
function buildDeco(list) {
  const r = [];
  for (const m of list) {
    if (m.to <= m.from) continue;
    r.push(Decoration.mark({
      class: `mk-${m.kind}${m.active ? ' mk-active' : ''}`,
      attributes: { title: m.title || '', style: m.color ? `--mk:${m.color}` : '', 'data-mk': m.id },
    }).range(m.from, m.to));
  }
  return Decoration.set(r, true);
}
const marksField = StateField.define({
  create: () => ({ deco: Decoration.none, list: [] }),
  update(v, tr) {
    let { deco, list } = v;
    if (tr.docChanged) {
      deco = deco.map(tr.changes);
      list = list.map((r) => ({ ...r, from: tr.changes.mapPos(r.from, 1), to: tr.changes.mapPos(r.to, -1) }));
    }
    for (const e of tr.effects) if (e.is(setMarks)) { list = e.value; deco = buildDeco(list); }
    return { deco, list };
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
});

// Track changes ("suggesting" mode): deletions are kept and marked, insertions are marked.
const trackFilter = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !P || !P.meta?.track || P.readOnly) return tr;
  if (!(tr.isUserEvent('input') || tr.isUserEvent('delete') || tr.isUserEvent('move'))) return tr;
  const old = tr.startState.field(marksField).list;
  const specs = [];
  const marks = [];
  tr.changes.iterChanges((fromA, toA, _fb, _tb, inserted) => {
    const text = inserted.toString();
    const insideOwn = toA > fromA && old.some((r) => r.kind === 'ins' && r.mine && r.from <= fromA && toA <= r.to);
    if (fromA === toA || insideOwn) {
      specs.push({ from: fromA, to: toA, insert: text });
      if (text) marks.push({ type: 'ins', at: fromA, len: text.length });
    } else {
      specs.push({ from: toA, insert: text });
      marks.push({ type: 'del', fromA, toA });
      if (text) marks.push({ type: 'ins', at: toA, len: text.length });
    }
  });
  const cs = ChangeSet.of(specs, tr.startState.doc.length);
  const out = [];
  let cursor = null;
  const forward = tr.isUserEvent('delete.forward');
  for (const m of marks) {
    if (m.type === 'ins') {
      const from = cs.mapPos(m.at, -1);
      out.push({ type: 'ins', from, to: from + m.len });
      cursor = from + m.len;
    } else {
      const from = cs.mapPos(m.fromA, 1);
      const to = cs.mapPos(m.toA, -1);
      out.push({ type: 'del', from, to });
      cursor = forward ? to : from;
    }
  }
  return {
    changes: cs,
    selection: cursor != null ? { anchor: cursor } : undefined,
    effects: [...tr.effects, trackEffect.of(out)],
    annotations: Transaction.userEvent.of(tr.annotation(Transaction.userEvent) || 'input'),
    scrollIntoView: true,
  };
});

const themeComp = new Compartment();
const fontComp = new Compartment();
const spellComp = new Compartment();
const keysComp = new Compartment();
const roComp = new Compartment();
const themeExt = () => (settings.theme === 'dark' ? oneDark : []);
const fontExt = () => EditorView.theme({ '&': { fontSize: `${settings.fontSize}px` } });
const spellExt = () => EditorView.contentAttributes.of(settings.spell ? { spellcheck: 'true', autocorrect: 'off', autocapitalize: 'off' } : { spellcheck: 'false' });
const keysExt = () => (settings.keys === 'vim' ? vim() : []);
const roExt = () => (P?.readOnly ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : []);
function reconfigureEditor() {
  if (!P?.view) return;
  P.view.dispatch({ effects: [
    themeComp.reconfigure(themeExt()), fontComp.reconfigure(fontExt()), spellComp.reconfigure(spellExt()),
    keysComp.reconfigure(keysExt()), roComp.reconfigure(roExt()),
  ] });
}

// ---------- Project / editor ----------
let P = null; // current project state
const HEARTBEAT = 60_000;

function openProject(pid) {
  if (P && P.pid === pid) return;
  closeProject();
  stopDash();
  show('editor');
  $('#editor').innerHTML = '<p class="editor-loading muted">Loading…</p>';
  showPdfTab('pdf');
  $('#pdf-empty').classList.remove('hidden');
  $('#log-count').textContent = '';
  const p = (P = {
    pid, unsubs: [], files: new Map(), active: null, meta: null, view: null, presence: {}, panel: null,
    comments: new Map(), changes: new Map(), dirtyChanges: new Map(), messages: [], openFolders: new Set(),
    imgCache: new Map(), log: null, readOnly: false,
  });
  const { color, light } = colorFor(user.uid);
  p.me = { name: displayName(user), color, colorLight: light };
  p.openFolders = new Set(JSON.parse(localStorage.getItem(`tt-open-${pid}`) || '[]'));
  p.tabs = JSON.parse(localStorage.getItem(`tt-tabs-${pid}`) || '[]');

  const denied = () => {
    if (P !== p) return;
    toast(`You don't have access to this project. Ask the owner to invite ${user.email}.`, 7000);
    location.hash = '#/';
  };

  p.unsubs.push(onSnapshot(projDoc(pid), (s) => {
    if (!s.exists()) return denied();
    const prevTrack = p.meta?.track;
    p.meta = s.data();
    if (!p.meta.members.includes(myEmail())) return denied();
    const role = roleOf(p.meta, myEmail());
    const ro = role !== 'edit';
    const roleChanged = p.role !== role;
    p.role = role;
    p.canComment = role !== 'view';
    if (ro !== p.readOnly) { p.readOnly = ro; reconfigureEditor(); }
    document.body.classList.toggle('readonly', ro);
    $('#role-badge').classList.toggle('hidden', !ro);
    $('#role-badge').textContent = role === 'comment' ? 'can comment' : 'read-only';
    if (roleChanged && p.panel) renderPanel();
    $('#proj-name').textContent = p.meta.name;
    document.title = `${p.meta.name} · TeXTogether`;
    if (!p.filesStarted) startProjectListeners(p);
    if (prevTrack !== p.meta.track) updateStatus();
    renderFiles();
    renderMembers();
    if (p.panel === 'review' || p.panel === 'settings') renderPanel();
  }, denied));
}

// Started only after the project doc loaded, i.e. once we know we are a member.
function startProjectListeners(p) {
  p.filesStarted = true;
  const pid = p.pid;
  p.unsubs.push(onSnapshot(filesCol(pid), (snap) => {
    for (const ch of snap.docChanges()) {
      const fid = ch.doc.id;
      const d = ch.doc.data();
      if (ch.type === 'removed') {
        p.files.get(fid)?.destroy();
        p.files.delete(fid);
        continue;
      }
      const ex = p.files.get(fid);
      if (!ex) {
        if (d.folder) p.files.set(fid, { fid, name: d.name, folder: true, loaded: true, destroy() {} });
        else if (d.binary) p.files.set(fid, { fid, name: d.name, binary: true, data: d.data, size: d.size, mime: d.mime, hash: d.hash, largeText: d.largeText, loaded: true, destroy() {} });
        else p.files.set(fid, startFileSync(p, fid, d.name));
      } else {
        ex.name = d.name;
        if (d.binary && (d.hash !== ex.hash || d.size !== ex.size || !d.hash)) {
          Object.assign(ex, { data: d.data, size: d.size, mime: d.mime, hash: d.hash, largeText: d.largeText, bytes: null, _hash: null });
          if (p.active === fid) selectFile(fid, true);
        }
      }
    }
    if (!p.active || !p.files.has(p.active)) {
      const docs = [...p.files.values()].filter((F) => !F.folder);
      const last = p.files.get(localStorage.getItem(`tt-active-${pid}`));
      const main = (last && !last.folder ? last : null) || p.files.get(p.meta?.mainFile) || docs.find((F) => F.name === 'main.tex') || docs[0];
      if (main) selectFile(main.fid);
    }
    renderFiles();
  }, () => {}));

  // presence: a heartbeat every minute; people seen in the last 2 minutes count as online
  p.presRef = doc(presenceCol(pid), user.uid);
  p.heartbeat = setInterval(updatePresence, HEARTBEAT);
  p.unsubs.push(onSnapshot(presenceCol(pid), (snap) => {
    p.presence = Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
    renderOnline();
  }, () => {}));
  p.onlineTimer = setInterval(renderOnline, 30_000);

  // live cursors: one doc per open editor tab, routed to the matching file's awareness
  p.unsubs.push(onSnapshot(awareCol(pid), (snap) => {
    for (const ch of snap.docChanges()) {
      const d = ch.doc.data();
      const F = p.files.get(d.fid);
      if (!F || !F.ydoc || ch.doc.id === String(F.ydoc.clientID)) continue;
      if (ch.type === 'removed') {
        awarenessProtocol.removeAwarenessStates(F.awareness, [Number(ch.doc.id)], 'remote');
      } else if (d.u && d.ts?.toMillis && Date.now() - d.ts.toMillis() < 60_000) {
        try { awarenessProtocol.applyAwarenessUpdate(F.awareness, d.u.toUint8Array(), 'remote'); } catch { /* ignore */ }
      }
    }
  }, () => {}));

  // comments
  p.unsubs.push(onSnapshot(commentsCol(pid), (snap) => {
    p.comments = new Map(snap.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));
    const open = [...p.comments.values()].filter((c) => !c.resolved).length;
    setBadge('comments', open);
    scheduleMarks();
    if (p.panel === 'comments') renderPanel();
  }, () => {}));

  // tracked changes
  p.unsubs.push(onSnapshot(changesCol(pid), (snap) => {
    p.changes = new Map(snap.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));
    for (const [id, c] of p.dirtyChanges) p.changes.set(id, c);
    setBadge('review', p.changes.size);
    scheduleMarks();
    if (p.panel === 'review') renderPanel();
  }, () => {}));

  // chat
  p.chatSeen = Number(localStorage.getItem(`tt-chat-${pid}`) || 0);
  p.unsubs.push(onSnapshot(query(messagesCol(pid), orderBy('ts'), limitToLast(300)), (snap) => {
    p.messages = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (p.panel === 'chat') { markChatSeen(); renderPanel(); }
    const unread = p.messages.filter((m) => m.by !== user.uid && tsMs(m.ts) > p.chatSeen).length;
    setBadge('chat', unread);
  }, () => {}));
}

function setBadge(name, n) {
  const b = $(`#badge-${name}`);
  if (!b) return;
  b.textContent = n > 99 ? '99+' : String(n);
  b.classList.toggle('hidden', !n);
}

function renderOnline() {
  if (!P) return;
  const now = Date.now();
  $('#online').innerHTML = Object.entries(P.presence)
    .filter(([, v]) => v.ts?.toMillis && now - v.ts.toMillis() < 2 * HEARTBEAT + 10_000)
    .map(([, v]) => {
      const f = P.files.get(v.file);
      return `<span class="avatar" style="background:${esc(v.color)}" title="${esc(v.name)}${f ? ` · ${esc(f.name)}` : ''}">${esc(initials(v.name))}</span>`;
    }).join('');
}

function updatePresence() {
  if (!P?.presRef) return;
  setDoc(P.presRef, { name: P.me.name, color: P.me.color, file: P.active || '', ts: serverTimestamp() }).catch(() => {});
}

function closeProject() {
  if (!P) return;
  const p = P;
  P = null;
  flushChanges(p);
  p.unsubs.forEach((u) => u());
  clearInterval(p.heartbeat);
  clearInterval(p.onlineTimer);
  if (p.view) p.view.destroy();
  p.files.forEach((F) => F.destroy());
  if (p.presRef) deleteDoc(p.presRef).catch(() => {});
  if (p.pdfUrl) URL.revokeObjectURL(p.pdfUrl);
  $('#editor').innerHTML = '';
  $('#file-list').innerHTML = '';
  $('#online').innerHTML = '';
  $('#pdf').src = 'about:blank';
  $('#pdf').classList.remove('hidden');
  pdfView.clear();
  $('#pdfview').classList.add('hidden');
  $('#pdf-tools').classList.add('hidden');
  closePanel();
  document.body.classList.remove('readonly');
  document.title = 'TeXTogether';
}

// One Yjs document per text file. Each local edit (batched for ~1s) is stored as a small
// binary update doc in Firestore; everyone applies everyone's updates.
const FLUSH_MS = 1000;
const COMPACT_AT = 100;
const AUTO_VERSION_MS = 10 * 60_000;

function startFileSync(p, fid, name) {
  const ydoc = new Y.Doc();
  const ytext = ydoc.getText('t');
  const awareness = new awarenessProtocol.Awareness(ydoc);
  awareness.setLocalState(null);
  const F = { fid, name, ydoc, ytext, awareness, loaded: false, seen: new Set(), unsubs: [], lastVersion: null };
  const col = updatesCol(p.pid, fid);

  // --- outgoing edits (batched) ---
  let pending = [];
  let timer = null;
  const flush = () => {
    clearTimeout(timer);
    timer = null;
    if (!pending.length) return;
    const u = Y.mergeUpdates(pending);
    pending = [];
    const r = doc(col);
    F.seen.add(r.id);
    setDoc(r, { u: Bytes.fromUint8Array(u), t: serverTimestamp() }).catch((e) => toast(`Could not save: ${niceError(e)}`));
    maybeCompact();
    maybeAutoVersion();
  };
  F.flush = flush;
  ydoc.on('update', (u, origin) => {
    if (origin === 'remote') return;
    pending.push(u);
    if (!timer) timer = setTimeout(flush, FLUSH_MS);
  });

  // --- incoming edits ---
  F.unsubs.push(onSnapshot(col, (snap) => {
    let remote = false;
    for (const ch of snap.docChanges()) {
      if (ch.type !== 'added' || F.seen.has(ch.doc.id)) continue;
      F.seen.add(ch.doc.id);
      remote = true;
      try { Y.applyUpdate(ydoc, ch.doc.data().u.toUint8Array(), 'remote'); } catch (e) { console.warn('bad update', e); }
    }
    if (!F.loaded) {
      F.loaded = true;
      if (P === p && p.active === fid && !p.view) mountEditor(F);
      maybeCompact();
    } else if (remote && P === p && p.active === fid) scheduleMarks();
  }, () => {}));

  // --- compaction: replace many small updates with one snapshot so loading stays fast ---
  let compacting = false;
  function maybeCompact() {
    if (compacting || !F.loaded || F.seen.size < COMPACT_AT || p.readOnly) return;
    compacting = true;
    const old = [...F.seen].slice(0, 400); // only delete updates we have already applied
    const r = doc(col);
    const b = writeBatch(db);
    b.set(r, { u: Bytes.fromUint8Array(Y.encodeStateAsUpdate(ydoc)), t: serverTimestamp() });
    old.forEach((id) => b.delete(doc(col, id)));
    F.seen.add(r.id);
    b.commit()
      .then(() => old.forEach((id) => F.seen.delete(id)))
      .catch(() => {})
      .finally(() => { compacting = false; });
  }

  // --- automatic history: a snapshot at most every 10 minutes while someone edits ---
  async function maybeAutoVersion() {
    if (F.versionBusy) return;
    if (F.lastVersion == null) {
      F.versionBusy = true;
      try {
        const s = await getDocs(query(versionsCol(p.pid, fid), orderBy('ts', 'desc'), limit(1)));
        F.lastVersion = s.empty ? 0 : tsMs(s.docs[0].data().ts);
      } catch { F.lastVersion = Date.now(); }
      F.versionBusy = false;
    }
    if (Date.now() - F.lastVersion > AUTO_VERSION_MS) {
      F.lastVersion = Date.now();
      saveVersion(F, '', true);
    }
  }

  // --- live cursors (Yjs awareness), throttled to save writes ---
  const myARef = doc(awareCol(p.pid), String(ydoc.clientID));
  let aTimer = null;
  const sendAwareness = () => {
    aTimer = null;
    if (awareness.getLocalState() === null) deleteDoc(myARef).catch(() => {});
    else {
      setDoc(myARef, {
        fid, u: Bytes.fromUint8Array(awarenessProtocol.encodeAwarenessUpdate(awareness, [ydoc.clientID])), ts: serverTimestamp(),
      }).catch(() => {});
    }
  };
  awareness.on('update', ({ added, updated, removed }, origin) => {
    if (origin === 'remote') return;
    if (![...added, ...updated, ...removed].includes(ydoc.clientID)) return;
    if (!aTimer) aTimer = setTimeout(sendAwareness, 800);
  });

  F.destroy = () => {
    flush();
    clearTimeout(aTimer);
    F.unsubs.forEach((u) => u());
    if (awareness.getLocalState() !== null) deleteDoc(myARef).catch(() => {});
    awareness.destroy();
    ydoc.destroy();
  };
  return F;
}

function saveVersion(F, label, auto = false) {
  return setDoc(doc(versionsCol(P.pid, F.fid)), {
    text: F.ytext.toString(), label: label || '', auto, by: user.uid, name: P.me.name, file: F.name, ts: serverTimestamp(),
  });
}

function selectFile(fid, force = false) {
  if (!P || !P.files.has(fid)) return;
  if (P.active === fid && !force) return;
  P.active = fid;
  if (!P.tabs.includes(fid)) P.tabs.push(fid);
  saveTabs();
  if (P.view) { P.view.destroy(); P.view = null; }
  const F = P.files.get(fid);
  if (F.binary) showBinary(F);
  else if (F.loaded) mountEditor(F);
  else $('#editor').innerHTML = '<p class="editor-loading muted">Loading…</p>';
  // reveal file in tree
  const parts = F.name.split('/');
  for (let i = 1; i < parts.length; i++) P.openFolders.add(parts.slice(0, i).join('/'));
  renderFiles();
  updatePresence();
  updateStatus();
  if (P.panel === 'comments' || P.panel === 'review' || P.panel === 'history') renderPanel();
}

async function showBinary(F) {
  for (const G of P.files.values()) if (G.awareness && G.awareness.getLocalState() !== null) G.awareness.setLocalState(null);
  $('#editor').innerHTML = `<p class="editor-loading muted">Loading ${esc(F.name)} (${(F.size / 1048576).toFixed(1)} MB)…</p>`;
  let bytes;
  try { bytes = await getBytes(F); } catch (e) { $('#editor').innerHTML = `<p class="editor-loading">${esc(e.message)}</p>`; return; }
  if (P?.active !== F.fid) return;
  const mime = F.mime || mimeFor(F.name);
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const isPdf = mime === 'application/pdf';
  const kind = F.largeText ? 'text' : isPdf ? 'pdf' : isImageName(F.name) ? 'image' : 'other';
  const preview = {
    text: `<p class="muted small">This text file is large (${Math.round(F.size / 1024)} KB), so it is stored as a read-only file. Edit it on your computer and upload it again to change it.</p><pre class="bigtext">${esc(new TextDecoder().decode(bytes.subarray(0, 200000)))}${bytes.length > 200000 ? '\n…' : ''}</pre>`,
    pdf: `<iframe src="${url}" class="binary-pdf"></iframe>`,
    image: '<img src="URL" alt="">'.replace('URL', url),
    other: '<p class="muted">No preview for this file type. It is included when compiling with your own compile server.</p>',
  }[kind];
  $('#editor').innerHTML = `
    <div class="binary-view">
      <div class="row"><b>${esc(F.name)}</b><span class="muted small">${F.size > 1048576 ? `${(F.size / 1048576).toFixed(1)} MB` : `${Math.round((F.size || 0) / 1024)} KB`}</span><span class="spacer"></span>
      <a class="btn" href="${url}" download="${esc(F.name.split('/').pop())}">Download</a></div>
      ${preview}
      ${kind === 'image' || kind === 'pdf' ? `<p class="muted small">Use it in LaTeX with <code>\\includegraphics[width=\\linewidth]{${esc(F.name)}}</code></p>` : ''}
    </div>`;
}

function mountEditor(F) {
  const p = P;
  if (p.view) { p.view.destroy(); p.view = null; }
  for (const G of p.files.values()) if (G !== F && G.awareness && G.awareness.getLocalState() !== null) G.awareness.setLocalState(null);
  F.awareness.setLocalState({ user: { name: p.me.name, color: p.me.color, colorLight: p.me.colorLight } });
  $('#editor').innerHTML = '';
  const undoManager = new Y.UndoManager(F.ytext);
  const run = (fn) => () => { fn(); return true; };
  p.view = new EditorView({
    parent: $('#editor'),
    state: EditorState.create({
      doc: F.ytext.toString(),
      extensions: [
        keysComp.of(keysExt()),
        Prec.highest(keymap.of([
          { key: 'Mod-s', run: run(() => compile()) },
          { key: 'Mod-Enter', run: run(() => compile()) },
        ])),
        basicSetup,
        StreamLanguage.define(stex),
        EditorView.lineWrapping,
        themeComp.of(themeExt()),
        fontComp.of(fontExt()),
        spellComp.of(spellExt()),
        roComp.of(roExt()),
        marksField,
        trackFilter,
        yCollab(F.ytext, F.awareness, { undoManager }),
        EditorView.updateListener.of((u) => {
          for (const tr of u.transactions) for (const e of tr.effects) if (e.is(trackEffect)) recordTracked(F, e.value);
          if (u.docChanged && u.transactions.some((t) => t.isUserEvent('input') || t.isUserEvent('delete'))) scheduleAuto();
          if (u.selectionSet || u.docChanged) updateStatus();
        }),
        EditorView.domEventHandlers({
          click: (e, view) => {
            const mk = e.target.closest?.('[data-mk]');
            if (!mk) return false;
            const id = mk.getAttribute('data-mk');
            if (P.comments.has(id)) { P.activeComment = id; openPanel('comments'); scheduleMarks(); }
            else if (P.changes.has(id)) openPanel('review');
            return false;
          },
        }),
      ],
    }),
  });
  scheduleMarks();
  updateStatus();
  if (!p.readOnly) p.view.focus();
}

function updateStatus() {
  if (!P) return;
  const bits = [];
  if (P.view) {
    const pos = P.view.state.selection.main.head;
    const line = P.view.state.doc.lineAt(pos);
    bits.push(`Line ${line.number}, Col ${pos - line.from + 1}`);
  }
  if (P.readOnly) bits.push('<span class="pill">Read-only</span>');
  if (P.meta?.track) bits.push('<span class="pill track">Track changes ON</span>');
  const target = P.files.size ? (() => {
    const A = P.files.get(P.active);
    if (P.view && A && A.fid !== P.meta?.mainFile && /\.tex$/i.test(A.name) && hasDocclass(P.view.state.doc.sliceString(0, 30000))) return A;
    return P.files.get(P.meta?.mainFile);
  })() : null;
  if (target) bits.push(`<span class="muted" title="The open file is compiled when it has its own \\documentclass; otherwise the main file is.">compiles: ${esc(target.name)}</span>`);
  if (compilerUrl()) bits.push('<span class="muted">compiler: own server</span>');
  else if (P.compileMode === 'form') bits.push('<span class="muted">compiler: texlive.net (basic mode)</span>');
  else bits.push('<span class="muted">compiler: texlive.net</span>');
  $('#sync-to-pdf').classList.toggle('hidden', !compilerUrl() || !P.view);
  $('#statusbar').innerHTML = bits.join(' · ');
}

// ---------- Marks (comments + tracked changes) ----------
const relEnc = (F, index, assoc) => Bytes.fromUint8Array(Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(F.ytext, index, assoc)));
function relAbs(F, b) {
  try {
    const a = Y.createAbsolutePositionFromRelativePosition(Y.decodeRelativePosition(b.toUint8Array()), F.ydoc);
    return a ? a.index : null;
  } catch { return null; }
}
let marksTimer = null;
function scheduleMarks() {
  if (marksTimer) return;
  marksTimer = setTimeout(() => { marksTimer = null; refreshMarks(); }, 30);
}
function refreshMarks() {
  if (!P?.view) return;
  const F = P.files.get(P.active);
  if (!F || !F.ydoc) return;
  const list = [];
  for (const c of P.comments.values()) {
    if (c.fid !== F.fid || c.resolved) continue;
    const a = relAbs(F, c.from);
    const b = relAbs(F, c.to);
    if (a != null && b != null && b > a) list.push({ id: c.id, kind: 'cmt', from: a, to: b, title: `${c.name}: ${c.text}`, active: c.id === P.activeComment });
  }
  for (const ch of P.changes.values()) {
    if (ch.fid !== F.fid) continue;
    const a = relAbs(F, ch.from);
    const b = relAbs(F, ch.to);
    if (a == null || b == null || b <= a) {
      if (ch.by === user.uid && !P.dirtyChanges.has(ch.id)) deleteDoc(doc(changesCol(P.pid), ch.id)).catch(() => {});
      continue;
    }
    list.push({ id: ch.id, kind: ch.type, from: a, to: b, mine: ch.by === user.uid, color: ch.color, title: `${ch.name} ${ch.type === 'ins' ? 'added' : 'deleted'} this` });
  }
  P.view.dispatch({ effects: setMarks.of(list) });
}

// Record tracked insertions/deletions (merging with my adjacent ones), saved to Firestore in batches.
function recordTracked(F, marks) {
  if (!P) return;
  for (const m of marks) {
    let merged = false;
    for (const ch of P.changes.values()) {
      if (ch.fid !== F.fid || ch.by !== user.uid || ch.type !== m.type) continue;
      const a = relAbs(F, ch.from);
      const b = relAbs(F, ch.to);
      if (a == null || b == null) continue;
      if (m.from >= a && m.to <= b) { merged = true; break; }
      if (b === m.from) { ch.to = relEnc(F, m.to, -1); merged = true; }
      else if (a === m.to) { ch.from = relEnc(F, m.from, 0); merged = true; }
      if (merged) { P.dirtyChanges.set(ch.id, ch); break; }
    }
    if (!merged) {
      const id = doc(changesCol(P.pid)).id;
      const ch = { id, fid: F.fid, type: m.type, from: relEnc(F, m.from, 0), to: relEnc(F, m.to, -1), by: user.uid, name: P.me.name, color: P.me.color, ts: Date.now() };
      P.changes.set(id, ch);
      P.dirtyChanges.set(id, ch);
    }
  }
  setBadge('review', P.changes.size);
  scheduleMarks();
  clearTimeout(P.changesTimer);
  P.changesTimer = setTimeout(() => flushChanges(P), 1200);
  if (P.panel === 'review') renderPanel();
}
function flushChanges(p) {
  if (!p || !p.dirtyChanges.size) return;
  const b = writeBatch(db);
  for (const [id, ch] of p.dirtyChanges) {
    const { id: _id, ...data } = ch;
    b.set(doc(changesCol(p.pid), id), data);
  }
  p.dirtyChanges.clear();
  b.commit().catch((e) => toast(niceError(e)));
}

async function resolveChange(id, accept) {
  const ch = P.changes.get(id);
  if (!ch) return;
  const F = P.files.get(ch.fid);
  if (F?.ydoc) {
    const a = relAbs(F, ch.from);
    const b = relAbs(F, ch.to);
    const removeText = (ch.type === 'ins' && !accept) || (ch.type === 'del' && accept);
    if (removeText && a != null && b != null && b > a) F.ydoc.transact(() => F.ytext.delete(a, b - a), 'review');
  }
  P.changes.delete(id);
  P.dirtyChanges.delete(id);
  await deleteDoc(doc(changesCol(P.pid), id)).catch((e) => toast(niceError(e)));
  scheduleMarks();
}

// ---------- File tree ----------
function buildTree() {
  const root = { folders: new Map(), files: [] };
  const ensure = (path) => {
    let node = root;
    let acc = '';
    for (const part of path.split('/')) {
      acc = acc ? `${acc}/${part}` : part;
      if (!node.folders.has(part)) node.folders.set(part, { path: acc, folders: new Map(), files: [] });
      node = node.folders.get(part);
    }
    return node;
  };
  for (const F of P.files.values()) {
    if (F.folder) { ensure(F.name).placeholder = F.fid; continue; }
    const i = F.name.lastIndexOf('/');
    (i < 0 ? root : ensure(F.name.slice(0, i))).files.push(F);
  }
  return root;
}

// ---------- Editor tabs ----------
function saveTabs() {
  localStorage.setItem(`tt-tabs-${P.pid}`, JSON.stringify(P.tabs));
  if (P.active) localStorage.setItem(`tt-active-${P.pid}`, P.active);
}
function closeTab(fid) {
  P.tabs = P.tabs.filter((t) => P.files.has(t) && !P.files.get(t).folder);
  const i = P.tabs.indexOf(fid);
  if (i < 0 || P.tabs.length < 2) return;
  P.tabs.splice(i, 1);
  saveTabs();
  if (P.active === fid) selectFile(P.tabs[Math.min(i, P.tabs.length - 1)]);
  else renderTabs();
}
function renderTabs() {
  if (!P) return;
  // files may still be loading: hide unknown tabs instead of forgetting them
  const tabs = P.tabs.filter((fid) => P.files.has(fid) && !P.files.get(fid).folder);
  const target = compileTarget();
  $('#tabs').innerHTML = tabs.map((fid) => {
    const F = P.files.get(fid);
    const base = F.name.split('/').pop();
    const icon = F.fid === P.meta?.mainFile ? ic('star', 'star') : ic(F.binary && !F.largeText ? (isImageName(F.name) && F.mime !== 'application/pdf' ? 'image' : 'file') : 'file-text');
    return `<div class="tab ${fid === P.active ? 'active' : ''} ${target && fid === target.fid ? 'compiles' : ''}" data-fid="${fid}" title="${esc(F.name)}${target && fid === target.fid ? ' (this file is compiled)' : ''}">
      ${icon}<span class="tab-name">${esc(base)}</span>${tabs.length > 1 ? `<button class="tab-x icon" title="Close tab">${ic('x')}</button>` : ''}</div>`;
  }).join('');
  $('#tabs').querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
$('#tabs').addEventListener('click', (e) => {
  const t = e.target.closest('.tab'); if (!t) return;
  if (e.target.closest('.tab-x')) { e.stopPropagation(); closeTab(t.dataset.fid); } else selectFile(t.dataset.fid);
});
$('#tabs').addEventListener('auxclick', (e) => { const t = e.target.closest('.tab'); if (t && e.button === 1) { e.preventDefault(); closeTab(t.dataset.fid); } });

function renderFiles() {
  if (!P) return;
  renderTabs();
  const mainFid = P.meta?.mainFile;
  const ro = P.readOnly;
  const html = [];
  const walk = (node, depth) => {
    for (const [name, f] of [...node.folders.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const open = P.openFolders.has(f.path);
      html.push(`<li class="folder" data-folder="${esc(f.path)}" style="--d:${depth}">
        <span class="fname">${ic(open ? 'chev-down' : 'chev-right', 'chev')}${ic(open ? 'folder-open' : 'folder', 'ftype folder-ic')} ${esc(name)}</span>
        ${ro ? '' : `<span class="acts"><button data-act="newin" title="New file in folder">${ic('file-plus')}</button><button data-act="uploadin" title="Upload into folder">${ic('upload')}</button><button data-act="renamefolder" title="Rename folder">${ic('pencil')}</button><button data-act="deletefolder" title="Delete folder">${ic('trash')}</button></span>`}
      </li>`);
      if (open) walk(f, depth + 1);
    }
    for (const F of node.files.sort((a, b) => a.name.localeCompare(b.name))) {
      const base = F.name.split('/').pop();
      const icon = ic(F.binary ? (F.largeText ? 'file-text' : F.mime === 'application/pdf' || !isImageName(F.name) ? 'file' : 'image') : ext(F.name) === 'bib' ? 'book' : 'file-text', 'ftype');
      html.push(`<li data-fid="${F.fid}" class="${F.fid === P.active ? 'active' : ''}" style="--d:${depth}">
        <span class="fname">${F.fid === mainFid ? ic('star', 'fill star ftype') : icon} ${esc(base)}</span>
        ${ro ? '' : `<span class="acts">
          ${F.fid === mainFid || ext(F.name) !== 'tex' ? '' : `<button data-act="main" title="Make main file">${ic('star')}</button>`}
          <button data-act="rename" title="Rename / move">${ic('pencil')}</button>
          ${F.fid === mainFid ? '' : `<button data-act="delete" title="Delete">${ic('trash')}</button>`}
        </span>`}
      </li>`);
    }
  };
  walk(buildTree(), 0);
  $('#file-list').innerHTML = html.join('');
}
const saveOpenFolders = () => localStorage.setItem(`tt-open-${P.pid}`, JSON.stringify([...P.openFolders]));
const filesIn = (folder) => [...P.files.values()].filter((F) => F.name === folder || F.name.startsWith(`${folder}/`));
const nameTaken = (n) => [...P.files.values()].some((G) => G.name === n);

let uploadTarget = '';
$('#file-list').onclick = async (ev) => {
  const li = ev.target.closest('li');
  if (!li || !P) return;
  const act = ev.target.dataset?.act;
  const pid = P.pid;
  try {
    if (li.dataset.folder != null) {
      const folder = li.dataset.folder;
      if (act === 'newin') return newFile(`${folder}/`);
      if (act === 'uploadin') { uploadTarget = folder; return $('#upload-input').click(); }
      if (act === 'renamefolder') {
        const n = cleanPath(prompt('Rename folder', folder) || '');
        if (!n || n === folder) return;
        if (!FOLDER_RE.test(n)) return toast('Folder names may use letters, numbers, - _ . and /');
        const b = writeBatch(db);
        for (const F of filesIn(folder)) b.update(doc(filesCol(pid), F.fid), { name: n + F.name.slice(folder.length) });
        await b.commit();
        P.openFolders.add(n);
        return saveOpenFolders();
      }
      if (act === 'deletefolder') {
        const inside = filesIn(folder);
        if (inside.some((F) => F.fid === P.meta.mainFile)) return toast('This folder contains the main file. Choose another main file first.');
        if (!confirm(`Delete folder ${folder} and its ${inside.filter((F) => !F.folder).length} file(s)?`)) return;
        for (const F of inside) await deleteFile(F);
        return;
      }
      if (P.openFolders.has(folder)) P.openFolders.delete(folder); else P.openFolders.add(folder);
      saveOpenFolders();
      return renderFiles();
    }
    const fid = li.dataset.fid;
    const F = P.files.get(fid);
    if (act === 'main') {
      await updateDoc(projDoc(pid), { mainFile: fid });
    } else if (act === 'rename') {
      const n = cleanPath(prompt('New name (use folder/name.tex to move it into a folder)', F.name) || '');
      if (!n || n === F.name) return;
      if (!PATH_RE.test(n)) return toast('Use a name like chapter1.tex or figures/plot.png (no spaces)');
      if (F.binary ? ext(n) !== ext(F.name) : !isTextName(n)) return toast('Keep the same kind of file extension');
      if (nameTaken(n)) return toast('A file with that name already exists');
      await updateDoc(doc(filesCol(pid), fid), { name: n });
    } else if (act === 'delete') {
      if (!confirm(`Delete ${F.name}?`)) return;
      await deleteFile(F);
    } else {
      selectFile(fid);
    }
  } catch (e) {
    toast(niceError(e));
  }
};

async function deleteFile(F) {
  const pid = P.pid;
  if (!F.folder && !F.binary) {
    await deleteAll((await getDocs(updatesCol(pid, F.fid))).docs);
    await deleteAll((await getDocs(versionsCol(pid, F.fid))).docs);
  }
  if (F.binary && !F.data) await deleteAll((await getDocs(chunksCol(pid, F.fid))).docs);
  await deleteDoc(doc(filesCol(pid), F.fid));
}

async function newFile(prefix = '') {
  if (!P) return;
  const n = cleanPath(prompt('New file name (e.g. chapter1.tex, refs.bib, chapters/intro.tex)', prefix) || '');
  if (!n || n === prefix.replace(/\/$/, '')) return;
  if (!PATH_RE.test(n) || !isTextName(n)) return toast(`Use a name like chapter1.tex or refs.bib (text types: ${TEXT_EXT.slice(0, 8).join(', ')}…)`);
  if (nameTaken(n)) return toast('A file with that name already exists');
  const r = doc(filesCol(P.pid));
  try {
    await setDoc(r, { name: n, created: serverTimestamp() });
    selectFile(r.id);
  } catch (e) {
    toast(niceError(e));
  }
}
$('#btn-addfile').onclick = () => newFile();
$('#btn-addfolder').onclick = async () => {
  if (!P) return;
  const n = cleanPath(prompt('New folder name (e.g. figures, chapters)') || '');
  if (!n) return;
  if (!FOLDER_RE.test(n)) return toast('Folder names may use letters, numbers, - _ . and /');
  if (filesIn(n).length) return toast('That folder already exists');
  try {
    await setDoc(doc(filesCol(P.pid)), { name: n, folder: true, created: serverTimestamp() });
    P.openFolders.add(n);
    saveOpenFolders();
  } catch (e) { toast(niceError(e)); }
};

// ---------- Uploads (button + drag & drop) ----------
$('#btn-upload').onclick = () => { uploadTarget = ''; $('#upload-input').click(); };
$('#upload-input').onchange = async (ev) => {
  const files = [...ev.target.files];
  ev.target.value = '';
  await uploadFiles(files.map((f) => ({ file: f, path: f.name })), uploadTarget);
};
const filesPane = $('.files');
filesPane.addEventListener('dragover', (e) => {
  if (!P || P.readOnly || !e.dataTransfer.types.includes('Files')) return;
  e.preventDefault();
  filesPane.classList.add('drop');
  document.querySelectorAll('#file-list .drop-target').forEach((x) => x.classList.remove('drop-target'));
  e.target.closest('li.folder')?.classList.add('drop-target');
});
filesPane.addEventListener('dragleave', (e) => { if (!filesPane.contains(e.relatedTarget)) filesPane.classList.remove('drop'); });
filesPane.addEventListener('drop', async (e) => {
  if (!P || P.readOnly) return;
  e.preventDefault();
  filesPane.classList.remove('drop');
  const folder = e.target.closest('li.folder')?.dataset.folder || '';
  // support dropping folders (Chrome/Edge/Firefox)
  const items = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  const out = [];
  const walk = async (entry, prefix) => {
    if (entry.isFile) out.push({ file: await new Promise((r, j) => entry.file(r, j)), path: prefix + entry.name });
    else if (entry.isDirectory) {
      const reader = entry.createReader();
      let batch;
      do {
        batch = await new Promise((r, j) => reader.readEntries(r, j));
        for (const c of batch) await walk(c, `${prefix + entry.name}/`);
      } while (batch.length);
    }
  };
  if (items.length) for (const it of items) await walk(it, '');
  else for (const f of e.dataTransfer.files) out.push({ file: f, path: f.name });
  await uploadFiles(out, folder);
});

async function uploadFiles(list, folder) {
  if (!P || !list.length) return;
  const pid = P.pid;
  let done = 0;
  const problems = [];
  for (const { file, path } of list) {
    const name = cleanPath(folder ? `${folder}/${path}` : path);
    if (/(^|\/)(\.|__MACOSX)/.test(name)) continue;
    if (!PATH_RE.test(name)) { problems.push(`${path} (bad name)`); continue; }
    try {
      const existing = [...P.files.values()].find((G) => G.name === name);
      if (file.size > MAX_UPLOAD) { problems.push(`${path} is larger than ${MAX_UPLOAD / 1048576} MB`); continue; }
      if (isTextName(name) && file.size <= LARGE_TEXT) {
        const text = await file.text();
        if (existing?.ytext) {
          existing.ydoc.transact(() => { existing.ytext.delete(0, existing.ytext.length); existing.ytext.insert(0, text); }, 'upload');
        } else if (!existing) {
          const r = doc(filesCol(pid));
          const b = writeBatch(db);
          b.set(r, { name, created: serverTimestamp() });
          b.set(doc(updatesCol(pid, r.id)), { u: yUpdateFor(text), t: serverTimestamp() });
          await b.commit();
        } else { problems.push(`${path} (name in use)`); continue; }
      } else {
        if (existing && !existing.binary) { problems.push(`${path} (name in use)`); continue; }
        toast(`Uploading ${path} (${(file.size / 1048576).toFixed(1)} MB)…`, 60000);
        const bytes = new Uint8Array(await file.arrayBuffer());
        await storeBinary(pid, existing ? doc(filesCol(pid), existing.fid) : doc(filesCol(pid)), name, bytes, { largeText: isTextName(name) });
        if (isTextName(name)) problems.push(`${path} is large, so it was stored read-only`);
      }
      done++;
    } catch (e) {
      problems.push(`${path}: ${niceError(e)}`);
    }
  }
  if (folder) { P.openFolders.add(folder); saveOpenFolders(); }
  toast(`Uploaded ${done} file(s).${problems.length ? ` Notes: ${problems.join('; ')}` : ''}`, problems.length ? 9000 : 3000);
}

// ---------- Project actions ----------
$('#proj-name').onclick = async () => {
  if (!P?.meta || P.readOnly) return;
  const n = prompt('Rename project', P.meta.name)?.trim();
  if (n && n !== P.meta.name) updateDoc(projDoc(P.pid), { name: n.slice(0, 200) }).catch((e) => toast(niceError(e)));
};

async function downloadZip() {
  if (!P) return;
  const files = {};
  for (const F of P.files.values()) {
    if (F.folder) continue;
    if (!F.loaded) return toast('Still loading files, try again in a second');
    files[F.name] = F.binary ? await getBytes(F) : new TextEncoder().encode(F.ytext.toString());
  }
  downloadBlob(new Blob([zipSync(files, { level: 6 })], { type: 'application/zip' }), `${safeName(P.meta.name)}.zip`);
}

// Which file gets compiled: the open .tex file if it is a complete document (has its own
// \documentclass), otherwise the project's main file (chapters included with \input compile through it).
const hasDocclass = (text) => /^[^%\n]*\\documentclass/m.test(text);
function compileTarget() {
  const A = P.files.get(P.active);
  if (A && A.fid !== P.meta?.mainFile && !A.folder && !A.binary && A.ytext && /\.tex$/i.test(A.name) && hasDocclass(A.ytext.toString())) return A;
  const M = P.files.get(P.meta?.mainFile);
  if (M && !M.binary) return M;
  return [...P.files.values()].find((F) => !F.folder && !F.binary && F.name.endsWith('.tex'));
}
const compiledFile = () => P.files.get(P.compiledFid) || P.files.get(P.meta?.mainFile);

// ---------- Compile (texlive.net) ----------
// The service accepts up to ~1 MB of text files with flat names, and the main file must be document.tex.
// Folders are flattened (chapters/intro.tex → chapters__intro.tex) and references rewritten to match.
// Images are converted to ASCII-only PDFs (see images.js).
const LATEXCGI = 'https://texlive.net/cgi-bin/latexcgi';
const FORM_LIMIT = 990_000;
const flat = (p) => p.replaceAll('/', '__');

async function buildCompileParts(scale = 1) {
  const files = [...P.files.values()].filter((F) => !F.folder);
  const main = compileTarget();
  if (!main) throw new Error('No main .tex file');
  P.compiledFid = main.fid;
  const folders = new Set();
  for (const F of P.files.values()) {
    const parts = F.name.split('/');
    const upto = F.folder ? parts.length : parts.length - 1;
    for (let i = 1; i <= upto; i++) folders.add(parts.slice(0, i).join('/'));
  }
  const sortedFolders = [...folders].sort((a, b) => b.length - a.length);
  const rewrite = (text) => {
    for (const d of sortedFolders) text = text.replace(new RegExp(`(^|[{,\\s=])(\\./)?${escRe(d)}/`, 'gm'), (m, a) => `${a}${flat(d)}__`);
    return text;
  };
  const parts = [];
  const imgExts = new Set();
  const skippedForPublic = [];
  for (const F of files) {
    if (F === main) continue;
    if (F.binary && F.largeText) {
      parts.push({ name: flat(F.name), content: rewrite(new TextDecoder().decode(await getBytes(F))) });
    } else if (F.binary && isImageName(F.name)) {
      const key = `${await hashOf(F)}:${scale}`;
      if (!P.imgCache.has(key)) P.imgCache.set(key, await imageToAsciiPdf(await getBytes(F), F.name, scale));
      parts.push({ name: flat(F.name), content: P.imgCache.get(key), image: true });
      if (ext(F.name) !== 'pdf') imgExts.add(F.name.split('.').pop());
    } else if (F.binary) {
      skippedForPublic.push(F.name);
    } else {
      parts.push({ name: flat(F.name), content: rewrite(F.ytext.toString()) });
    }
  }
  // Treat uploaded images as PDFs. Kept on line 1 so error line numbers stay correct.
  const prefix = imgExts.size
    ? `\\AtBeginDocument{\\csname @ifpackageloaded\\endcsname{graphics}{${[...imgExts].map((e) => `\\DeclareGraphicsRule{.${e}}{pdf}{.${e}}{}`).join('')}}{}}`
    : '';
  parts.unshift({ name: 'document.tex', content: prefix + rewrite(main.ytext.toString()) });
  if (skippedForPublic.length) toast(`Not sent to the free compiler (needs your own compile server): ${skippedForPublic.join(', ')}`, 7000);
  return { parts, main };
}
if (emulators) { window.__buildCompileParts = buildCompileParts; window.__P = () => P; }

let compiling = false;
let compileAgain = false;
async function compile(mode = 'view') { // 'view' | 'download' | 'log'
  if (!P || !P.files.size) return;
  if ([...P.files.values()].some((F) => !F.loaded)) return toast('Still loading files, try again in a second');
  if (compiling) { if (mode === 'view') compileAgain = true; return; }
  compiling = true;
  $('#compiling').classList.remove('hidden');
  try {
    if (compilerUrl()) { await compileOnServer(mode); return; }
    let built;
    let size = 0;
    for (const scale of [1, 0.7, 0.5, 0.35, 0.25]) {
      built = await buildCompileParts(scale);
      size = built.parts.reduce((s, x) => s + x.content.length + x.name.length + 200, 0);
      if (size <= FORM_LIMIT || !built.parts.some((x) => x.image)) break;
    }
    if (size > FORM_LIMIT) {
      throw new Error(`Project is too large for the free compiler (${Math.round(size / 1024)} KB of max ~970 KB). Set up your own compile server (see README) to remove this limit, or use smaller images.`);
    }
    const fd = new FormData();
    for (const x of built.parts) { fd.append('filecontents[]', x.content); fd.append('filename[]', x.name); }
    fd.append('engine', P.meta?.engine || 'pdflatex');
    if (localStorage.getItem('tt-compile-mode') !== 'form') {
      fd.append('return', mode === 'log' ? 'log' : 'pdf');
      try {
        const res = await fetch(LATEXCGI, { method: 'POST', body: fd });
        P.compileMode = 'fetch';
        const ct = res.headers.get('content-type') || '';
        if (ct.includes('pdf') || /\.pdf($|\?)/.test(res.url)) {
          const blob = await res.blob();
          if (mode === 'download') downloadBlob(blob, `${safeName(P.meta.name)}.pdf`);
          else showPdf(blob);
          if (P.log) setLog(null);
        } else {
          const text = await res.text();
          setLog(text, mode !== 'log');
        }
        return;
      } catch (e) {
        // The compiler did not allow reading the response from this website (CORS): use a form instead.
        console.warn('fetch compile failed, using form mode', e);
        localStorage.setItem('tt-compile-mode', 'form');
        fd.set('return', 'pdfjs');
      }
    }
    P.compileMode = 'form';
    updateStatus();
    submitForm(built.parts, mode);
  } catch (e) {
    toast(e.message, 8000);
  } finally {
    compiling = false;
    $('#compiling').classList.add('hidden');
    if (compileAgain) { compileAgain = false; compile(); }
  }
}

// ---------- Own compile server (see server/) ----------
const compilerUrl = () => (localStorage.getItem('tt-compiler') ?? window.COMPILER_URL ?? '').trim().replace(/\/+$/, '');
async function serverFetch(pathname, opts = {}) {
  const token = await user.getIdToken();
  const res = await fetch(`${compilerUrl()}${pathname}`, { ...opts, headers: { Authorization: `Bearer ${token}`, ...(opts.headers || {}) } });
  if (!res.ok && res.status !== 409) {
    const j = await res.json().catch(() => ({}));
    throw new Error(`Compile server: ${j.error || res.statusText || res.status}`);
  }
  return res;
}
async function compileOnServer(mode) {
  const files = [...P.files.values()].filter((F) => !F.folder);
  const main = compileTarget();
  if (!main || main.binary) throw new Error('Choose a main .tex file in ☰ Menu');
  P.compiledFid = main.fid;
  const enc8 = new TextEncoder();
  const entries = [];
  for (const F of files) {
    if (F.binary) entries.push({ F, path: F.name, hash: await hashOf(F) });
    else { const bytes = enc8.encode(F.ytext.toString()); entries.push({ F, path: F.name, hash: await sha256(bytes), bytes }); }
  }
  const manifest = { projectId: P.pid, main: main.name, engine: P.meta?.engine || 'pdflatex', files: entries.map((e) => ({ path: e.path, hash: e.hash })) };
  let missing = (await (await serverFetch('/missing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hashes: [...new Set(entries.map((e) => e.hash))] }) })).json()).missing;
  let result;
  for (let attempt = 0; attempt < 2; attempt++) {
    const fd = new FormData();
    fd.append('manifest', JSON.stringify(manifest));
    const sent = new Set();
    for (const e of entries) {
      if (!missing.includes(e.hash) || sent.has(e.hash)) continue;
      sent.add(e.hash);
      fd.append('blob', new Blob([e.bytes || await getBytes(e.F)]), e.hash);
    }
    if (sent.size) $('#compiling').textContent = `Uploading ${sent.size} file(s)…`;
    const res = await serverFetch('/compile', { method: 'POST', body: fd });
    $('#compiling').textContent = 'Compiling…';
    if (res.status === 409) { missing = (await res.json()).missing; continue; }
    result = await res.json();
    break;
  }
  if (!result) throw new Error('Compile server could not get all files');
  P.compileMode = 'server';
  P.lastBuild = result.build;
  updateStatus();
  setLog(result.log, result.status === 'failure');
  if (result.build) {
    const pdf = await (await fetch(`${compilerUrl()}/build/${result.build}.pdf`)).blob();
    if (mode === 'download') downloadBlob(pdf, `${safeName(P.meta.name)}.pdf`);
    else if (mode !== 'log') await showPdf(pdf);
    if (result.status === 'errors' && mode !== 'log') toast('Compiled with errors. See the Logs tab.', 4000);
  }
  if (mode === 'log') showPdfTab('log');
}

// SyncTeX: source → PDF (button) and PDF → source (double-click the PDF)
async function syncToPdf() {
  if (!compilerUrl() || !P?.view || !P.lastBuild) return toast('Compile first (needs your own compile server).');
  const F = P.files.get(P.active);
  const line = P.view.state.doc.lineAt(P.view.state.selection.main.head).number;
  try {
    const { boxes = [] } = await (await serverFetch('/synctex', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: P.pid, dir: 'view', file: F.name, line }) })).json();
    if (!boxes.length) return toast('No matching place in the PDF for this line.');
    showPdfTab('pdf');
    const b = boxes[0];
    const lh = Math.min(b.H || 12, 14); // highlight the line at the baseline, not the whole paragraph
    pdfView.highlight(b.page, b.h, b.v - lh, b.W, lh + 3);
  } catch (e) { toast(e.message); }
}
async function syncToSource(page, x, y) {
  if (!compilerUrl() || !P?.lastBuild) return;
  try {
    const r = await (await serverFetch('/synctex', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: P.pid, dir: 'edit', page, x, y }) })).json();
    if (!r.file) return;
    const F = [...P.files.values()].find((G) => G.name === r.file);
    if (!F) return;
    selectFile(F.fid);
    const go = (n = 0) => {
      if ((!P.view || P.active !== F.fid) && n < 30) return setTimeout(() => go(n + 1), 100);
      if (!P.view) return;
      const ln = P.view.state.doc.line(Math.max(1, Math.min(r.line || 1, P.view.state.doc.lines)));
      P.view.dispatch({ selection: { anchor: ln.from, head: ln.to }, scrollIntoView: true });
      P.view.focus();
    };
    go();
  } catch (e) { toast(e.message); }
}

function submitForm(parts, mode) {
  const form = $('#compile-form');
  form.innerHTML = '';
  const add = (name, value, big) => {
    const el = document.createElement(big ? 'textarea' : 'input');
    if (!big) el.type = 'hidden';
    el.name = name;
    el.value = value;
    form.appendChild(el);
  };
  for (const x of parts) { add('filecontents[]', x.content, true); add('filename[]', x.name); }
  add('engine', P.meta?.engine || 'pdflatex');
  add('return', mode === 'download' ? 'pdf' : mode === 'log' ? 'log' : 'pdfjs');
  form.target = mode === 'download' ? '_blank' : 'pdfframe';
  form.submit();
  if (mode !== 'download') {
    $('#pdf-empty').classList.add('hidden');
    $('#pdfview').classList.add('hidden');
    $('#pdf-tools').classList.add('hidden');
    $('#pdf').classList.remove('hidden');
    showPdfTab('pdf');
  }
}

const pdfView = new PdfView($('#pdfview'), (n, total) => { $('#pdf-page').textContent = `${n} / ${total}`; });
pdfView.onDblClick = (page, x, y) => syncToSource(page, x, y);
$('#sync-to-pdf').onclick = () => syncToPdf();
$('#zoom-in').onclick = () => pdfView.setZoom(pdfView.zoom * 1.2);
$('#zoom-out').onclick = () => pdfView.setZoom(pdfView.zoom / 1.2);
$('#zoom-fit').onclick = () => pdfView.setZoom(1);
async function showPdf(blob) {
  P.pdfBlob = blob;
  $('#pdf').classList.add('hidden');
  $('#pdfview').classList.remove('hidden');
  $('#pdf-tools').classList.remove('hidden');
  $('#pdf-empty').classList.add('hidden');
  showPdfTab('pdf');
  try {
    await pdfView.show(new Uint8Array(await blob.arrayBuffer()));
  } catch (e) {
    // fall back to the browser's own PDF viewer
    if (P.pdfUrl) URL.revokeObjectURL(P.pdfUrl);
    P.pdfUrl = URL.createObjectURL(blob);
    $('#pdfview').classList.add('hidden');
    $('#pdf').classList.remove('hidden');
    $('#pdf').src = P.pdfUrl;
  }
}

// Map a file name from the log back to a project file
function fileFromLog(name) {
  if (!name || name === 'document.tex' || name === 'document') return compiledFile();
  const n = name.replace(/^\.\//, '');
  const main = compiledFile();
  if (P.compileMode === 'server' && main && (n === main.name)) return main;
  return [...P.files.values()].find((F) => !F.folder && (F.name === n || F.name === `${n}.tex` || flat(F.name) === n || flat(F.name) === `${n}.tex`));
}

function setLog(text, failedCompile = false) {
  P.log = text;
  if (!text) { $('#log-count').textContent = ''; return; }
  const entries = parseLog(text);
  P.logEntries = entries;
  const errors = entries.filter((e) => e.type === 'error').length;
  const warns = entries.length - errors;
  $('#log-count').innerHTML = errors ? `<span class="badge err">${errors}</span>` : warns ? `<span class="badge warn">${warns}</span>` : '';
  const head = /Bad form|Form data too large|Bad filename|Unknown Engine/.test(text.slice(0, 300))
    ? `<div class="log-item error"><b>Compiler rejected the request</b><div>${esc(text.slice(0, 300))}</div></div>` : '';
  $('#logview').innerHTML = `
    ${failedCompile ? `<div class="log-summary">${ic('error')} Compilation failed. No PDF was produced.</div>` : ''}
    ${head}
    ${entries.map((e, i) => {
      const F = fileFromLog(e.file);
      return `<div class="log-item ${e.type}" data-i="${i}">
        <div class="log-where">${e.type === 'error' ? `${ic('error')} Error` : e.type === 'warning' ? `${ic('warning')} Warning` : `${ic('ruler')} Typesetting`}${F ? ` · ${esc(F.name)}` : ''}${e.line ? `, line ${e.line}` : ''}</div>
        <div class="log-msg">${esc(e.msg)}</div>${e.ctx ? `<code>${esc(e.ctx)}</code>` : ''}</div>`;
    }).join('') || (failedCompile ? '' : '<p class="muted">No errors or warnings.</p>')}
    <details><summary>Raw log</summary><pre>${esc(text)}</pre></details>`;
  if (failedCompile) showPdfTab('log');
}
$('#logview').onclick = (ev) => {
  const it = ev.target.closest('.log-item');
  if (!it || it.dataset.i == null) return;
  const e = P.logEntries[+it.dataset.i];
  const F = fileFromLog(e.file);
  if (!F) return;
  selectFile(F.fid);
  const go = () => {
    if (!P.view || P.active !== F.fid) return setTimeout(go, 100);
    if (!e.line) return;
    const line = P.view.state.doc.line(Math.min(e.line, P.view.state.doc.lines));
    P.view.dispatch({ selection: { anchor: line.from, head: line.to }, scrollIntoView: true });
    P.view.focus();
  };
  go();
};

function showPdfTab(tab) {
  $('#tab-pdf').classList.toggle('active', tab === 'pdf');
  $('#tab-log').classList.toggle('active', tab === 'log');
  $('#logview').classList.toggle('hidden', tab !== 'log');
}
$('#tab-pdf').onclick = () => showPdfTab('pdf');
$('#tab-log').onclick = () => {
  showPdfTab('log');
  if (P && !P.log) {
    if (P.compileMode === 'form') {
      $('#logview').innerHTML = '<p class="muted">Loading the log in the PDF pane…</p>';
      compile('log');
      showPdfTab('pdf');
    } else {
      $('#logview').innerHTML = '<p class="muted">Getting the log…</p>';
      compile('log');
    }
  }
};

let autoTimer = null;
function scheduleAuto() {
  if (!settings.auto) return;
  clearTimeout(autoTimer);
  autoTimer = setTimeout(() => compile(), 2500);
}
$('#btn-compile').onclick = () => compile();
$('#btn-download').onclick = () => (P?.pdfBlob && P.compileMode === 'fetch' ? downloadBlob(P.pdfBlob, `${safeName(P.meta.name)}.pdf`) : compile('download'));

// ---------- Side panel: comments, review, history, chat, settings ----------
document.querySelectorAll('[data-panel]').forEach((b) => {
  b.onclick = () => (P?.panel === b.dataset.panel ? closePanel() : openPanel(b.dataset.panel));
});
$('#side-close').onclick = () => closePanel();
function openPanel(name) {
  if (!P) return;
  P.panel = name;
  $('#side').classList.remove('hidden');
  document.querySelectorAll('[data-panel]').forEach((b) => b.classList.toggle('on', b.dataset.panel === name));
  if (name === 'chat') markChatSeen();
  renderPanel();
}
function closePanel() {
  if (P) P.panel = null;
  $('#side').classList.add('hidden');
  document.querySelectorAll('[data-panel]').forEach((b) => b.classList.remove('on'));
}
function markChatSeen() {
  P.chatSeen = Date.now();
  localStorage.setItem(`tt-chat-${P.pid}`, String(P.chatSeen));
  setBadge('chat', 0);
}

const PANEL_TITLES = { comments: 'Comments', review: 'Track changes', history: 'History', chat: 'Chat', settings: 'Menu' };
function renderPanel() {
  if (!P?.panel) return;
  $('#side-title').textContent = PANEL_TITLES[P.panel];
  const body = $('#side-body');
  const keep = body.querySelector('textarea, input[type=text]');
  const draft = keep ? { cls: keep.className, val: keep.value, focus: document.activeElement === keep } : null;
  ({ comments: renderComments, review: renderReview, history: renderHistory, chat: renderChat, settings: renderSettings })[P.panel](body);
  if (draft) {
    const el = body.querySelector(`.${draft.cls.split(' ')[0]}`);
    if (el) { el.value = draft.val; if (draft.focus) el.focus(); }
  }
}

// Comments
function renderComments(body) {
  const F = P.files.get(P.active);
  const list = [...P.comments.values()].sort((a, b) => tsMs(a.ts) - tsMs(b.ts));
  const here = list.filter((c) => c.fid === P.active);
  const elsewhere = list.filter((c) => c.fid !== P.active && !c.resolved);
  const showResolved = P.showResolved;
  const card = (c) => `
    <div class="cmt ${c.resolved ? 'resolved' : ''} ${c.id === P.activeComment ? 'active' : ''}" data-cid="${c.id}">
      <div class="cmt-head"><span class="dot" style="background:${esc(c.color)}"></span><b>${esc(c.name)}</b><span class="muted small">${timeAgo(tsMs(c.ts))}</span></div>
      ${c.quote ? `<div class="quote">${esc(c.quote.length > 120 ? `${c.quote.slice(0, 120)}…` : c.quote)}</div>` : ''}
      <div class="cmt-text">${esc(c.text)}</div>
      ${(c.replies || []).map((r) => `<div class="reply"><b>${esc(r.name)}</b> <span class="muted small">${timeAgo(r.ts)}</span><div>${esc(r.text)}</div></div>`).join('')}
      ${P.canComment ? `<div class="row small">
        <input type="text" class="reply-input" data-cid="${c.id}" placeholder="Reply…">
      </div>
      <div class="row small">
        <button data-cact="${c.resolved ? 'reopen' : 'resolve'}">${c.resolved ? 'Reopen' : `${ic('check')} Resolve`}</button>
        ${c.by === user.uid || P.meta.owner === user.uid ? '<button data-cact="delete">Delete</button>' : ''}
      </div>` : ''}
    </div>`;
  body.innerHTML = `
    ${!P.canComment ? '<p class="muted small">You can view comments but not add them (view-only access).</p>' : ''}
    ${F && !F.binary && P.canComment ? `<div class="new-cmt">
      <textarea class="cmt-input" rows="2" placeholder="Select text in the editor, then write a comment…"></textarea>
      <div class="row end"><button class="primary" id="cmt-add">Comment on selection</button></div>
    </div>` : ''}
    ${here.filter((c) => !c.resolved).map(card).join('') || '<p class="muted small">No open comments in this file.</p>'}
    ${elsewhere.length ? `<p class="muted small">Open comments in other files: ${[...new Set(elsewhere.map((c) => P.files.get(c.fid)?.name).filter(Boolean))].map((n) => esc(n)).join(', ')}</p>` : ''}
    <label class="chk small"><input type="checkbox" id="show-resolved" ${showResolved ? 'checked' : ''}> Show resolved</label>
    ${showResolved ? here.filter((c) => c.resolved).map(card).join('') : ''}`;
  $('#cmt-add')?.addEventListener('click', addComment);
  $('#show-resolved').onchange = (e) => { P.showResolved = e.target.checked; renderPanel(); };
  body.querySelectorAll('.reply-input').forEach((inp) => {
    inp.onkeydown = async (e) => {
      if (e.key !== 'Enter' || !inp.value.trim()) return;
      const text = inp.value.trim();
      inp.value = '';
      await updateDoc(doc(commentsCol(P.pid), inp.dataset.cid), { replies: arrayUnion({ text, by: user.uid, name: P.me.name, ts: Date.now() }) }).catch((er) => toast(niceError(er)));
    };
  });
  body.onclick = async (e) => {
    const card = e.target.closest('.cmt');
    if (!card) return;
    const c = P.comments.get(card.dataset.cid);
    const act = e.target.dataset?.cact;
    try {
      if (act === 'resolve' || act === 'reopen') return await updateDoc(doc(commentsCol(P.pid), c.id), { resolved: act === 'resolve' });
      if (act === 'delete') { if (confirm('Delete this comment?')) await deleteDoc(doc(commentsCol(P.pid), c.id)); return; }
    } catch (er) { return toast(niceError(er)); }
    if (e.target.closest('input,button')) return;
    P.activeComment = c.id;
    const F2 = P.files.get(c.fid);
    if (P.view && F2?.ydoc && P.active === c.fid) {
      const a = relAbs(F2, c.from);
      const b = relAbs(F2, c.to);
      if (a != null && b != null) P.view.dispatch({ selection: { anchor: a, head: b }, scrollIntoView: true });
    }
    scheduleMarks();
    body.querySelectorAll('.cmt').forEach((x) => x.classList.toggle('active', x.dataset.cid === c.id));
  };
}
async function addComment() {
  const F = P.files.get(P.active);
  const text = $('#side-body .cmt-input').value.trim();
  if (!P.view || !F?.ydoc) return;
  const sel = P.view.state.selection.main;
  if (sel.empty) return toast('First select the text you want to comment on.');
  if (!text) return toast('Write your comment first.');
  try {
    await setDoc(doc(commentsCol(P.pid)), {
      fid: F.fid, from: relEnc(F, sel.from, 0), to: relEnc(F, sel.to, -1), quote: P.view.state.sliceDoc(sel.from, sel.to).slice(0, 500),
      text, by: user.uid, name: P.me.name, color: P.me.color, ts: serverTimestamp(), resolved: false, replies: [],
    });
    $('#side-body .cmt-input').value = '';
  } catch (e) { toast(niceError(e)); }
}

// Review (track changes)
function renderReview(body) {
  const list = [...P.changes.values()].sort((a, b) => tsMs(a.ts) - tsMs(b.ts));
  const textOf = (ch) => {
    const F = P.files.get(ch.fid);
    if (!F?.ydoc) return '';
    const a = relAbs(F, ch.from);
    const b = relAbs(F, ch.to);
    return a != null && b != null && b > a ? F.ytext.toString().slice(a, b) : '';
  };
  body.innerHTML = `
    <label class="switch"><input type="checkbox" id="track-toggle" ${P.meta.track ? 'checked' : ''} ${P.readOnly ? 'disabled' : ''}>
      <span><b>Track changes</b><br><span class="muted small">When on, everyone's edits become suggestions that can be accepted or rejected.</span></span></label>
    ${list.length && !P.readOnly ? `<div class="row"><button id="acc-all">${ic('check')} Accept all</button><button id="rej-all">${ic('x')} Reject all</button></div>` : ''}
    ${list.map((ch) => `
      <div class="chg" data-chid="${ch.id}">
        <div class="cmt-head"><span class="dot" style="background:${esc(ch.color)}"></span><b>${esc(ch.name)}</b>
          <span class="muted small">${ch.type === 'ins' ? 'added' : 'deleted'} · ${esc(P.files.get(ch.fid)?.name || '')}</span></div>
        <div class="${ch.type === 'ins' ? 'ins-text' : 'del-text'}">${esc(textOf(ch).slice(0, 200)) || '<i class="muted">(empty)</i>'}</div>
        ${P.readOnly ? '' : `<div class="row small"><button data-ract="accept">${ic('check')} Accept</button><button data-ract="reject">${ic('x')} Reject</button></div>`}
      </div>`).join('') || '<p class="muted small">No pending changes.</p>'}`;
  $('#track-toggle').onchange = (e) => updateDoc(projDoc(P.pid), { track: e.target.checked }).catch((er) => toast(niceError(er)));
  const all = async (accept) => {
    if (!confirm(`${accept ? 'Accept' : 'Reject'} all ${list.length} changes?`)) return;
    for (const ch of list) await resolveChange(ch.id, accept);
  };
  $('#acc-all')?.addEventListener('click', () => all(true));
  $('#rej-all')?.addEventListener('click', () => all(false));
  body.onclick = (e) => {
    const card = e.target.closest('.chg');
    if (!card) return;
    const act = e.target.dataset?.ract;
    const ch = P.changes.get(card.dataset.chid);
    if (act) return resolveChange(ch.id, act === 'accept').then(renderPanel);
    if (ch.fid !== P.active) selectFile(ch.fid);
    const F = P.files.get(ch.fid);
    setTimeout(() => {
      if (!P.view || !F?.ydoc) return;
      const a = relAbs(F, ch.from);
      const b = relAbs(F, ch.to);
      if (a != null && b != null) P.view.dispatch({ selection: { anchor: a, head: b }, scrollIntoView: true });
    }, 150);
  };
}

// History
async function renderHistory(body) {
  const F = P.files.get(P.active);
  if (!F || !F.ydoc) { body.innerHTML = '<p class="muted small">Select a text file to see its history.</p>'; return; }
  body.innerHTML = `
    ${P.readOnly ? '' : '<div class="row"><button class="primary" id="ver-save">Save a version now</button></div>'}
    <p class="muted small">Versions of <b>${esc(F.name)}</b> are also saved automatically every 10 minutes while someone edits.</p>
    <div id="ver-list"><p class="muted small">Loading…</p></div>`;
  $('#ver-save')?.addEventListener('click', async () => {
    const label = prompt('Name this version (optional)', '');
    if (label === null) return;
    try { await saveVersion(F, label); F.lastVersion = Date.now(); toast('Version saved'); renderPanel(); } catch (e) { toast(niceError(e)); }
  });
  let snap;
  try { snap = await getDocs(query(versionsCol(P.pid, F.fid), orderBy('ts', 'desc'), limit(60))); } catch (e) { $('#ver-list').innerHTML = esc(niceError(e)); return; }
  if (P?.panel !== 'history' || P.active !== F.fid) return;
  const versions = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  P.versions = versions;
  $('#ver-list').innerHTML = versions.map((v, i) => `
    <div class="ver" data-i="${i}">
      <div><b>${v.label ? esc(v.label) : v.auto ? 'Auto-saved' : 'Saved'}</b> <span class="muted small">${new Date(tsMs(v.ts)).toLocaleString()}</span></div>
      <div class="muted small">by ${esc(v.name)} · ${v.text.length.toLocaleString()} characters</div>
    </div>`).join('') || '<p class="muted small">No versions yet.</p>';
  $('#ver-list').onclick = (e) => {
    const it = e.target.closest('.ver');
    if (it) openVersion(F, P.versions[+it.dataset.i]);
  };
}
function openVersion(F, v) {
  const dlg = $('#ver-dlg');
  const current = F.ytext.toString();
  const parts = diffLines(v.text, current);
  const changed = parts.some((p) => p.added || p.removed);
  $('#ver-title').textContent = `${F.name} · ${v.label || (v.auto ? 'Auto-saved' : 'Saved')} · ${new Date(tsMs(v.ts)).toLocaleString()}`;
  $('#ver-diff').innerHTML = changed
    ? parts.map((p) => {
      const cls = p.added ? 'add' : p.removed ? 'rem' : 'same';
      let t = p.value;
      if (cls === 'same') {
        const lines = t.split('\n');
        if (lines.length > 8) t = [...lines.slice(0, 3), `   … ${lines.length - 6} unchanged lines …`, ...lines.slice(-3)].join('\n');
      }
      return `<span class="d-${cls}">${esc(t)}</span>`;
    }).join('')
    : '<span class="muted">This version is identical to the current file.</span>';
  $('#ver-restore').classList.toggle('hidden', P.readOnly || !changed);
  $('#ver-restore').onclick = async () => {
    if (!confirm('Replace the current file contents with this version? (The current text is saved as a version first.)')) return;
    await saveVersion(F, 'Before restore').catch(() => {});
    F.ydoc.transact(() => { F.ytext.delete(0, F.ytext.length); F.ytext.insert(0, v.text); }, 'restore');
    dlg.close();
    toast('Version restored');
    if (P.panel === 'history') renderPanel();
  };
  $('#ver-copy').onclick = async () => { await navigator.clipboard.writeText(v.text); toast('Copied'); };
  dlg.showModal();
}
$('#ver-close').onclick = () => $('#ver-dlg').close();

// Chat
function renderChat(body) {
  body.innerHTML = `
    <div class="chat-list">${P.messages.map((m) => `
      <div class="msg ${m.by === user.uid ? 'mine' : ''}">
        <div class="small"><b style="color:${esc(m.color)}">${esc(m.name)}</b> <span class="muted">${timeAgo(tsMs(m.ts))}</span></div>
        <div>${esc(m.text)}</div>
      </div>`).join('') || '<p class="muted small">No messages yet.</p>'}</div>
    <div class="chat-send"><input type="text" class="chat-input" placeholder="Message… (Enter to send)" maxlength="2000"></div>`;
  const listEl = body.querySelector('.chat-list');
  listEl.scrollTop = listEl.scrollHeight;
  const inp = body.querySelector('.chat-input');
  inp.onkeydown = async (e) => {
    if (e.key !== 'Enter' || !inp.value.trim()) return;
    const text = inp.value.trim();
    inp.value = '';
    await setDoc(doc(messagesCol(P.pid)), { text, by: user.uid, name: P.me.name, color: P.me.color, ts: serverTimestamp() }).catch((er) => toast(niceError(er)));
  };
}

// Settings / menu
function renderSettings(body) {
  const tex = [...P.files.values()].filter((F) => !F.folder && !F.binary && ext(F.name) === 'tex');
  const ro = P.readOnly ? 'disabled' : '';
  body.innerHTML = `
    <h4>Project</h4>
    <label class="field">Main file <select id="set-main" ${ro}>${tex.map((F) => `<option value="${F.fid}" ${F.fid === P.meta.mainFile ? 'selected' : ''}>${esc(F.name)}</option>`).join('')}</select></label>
    <label class="field">Compiler <select id="set-engine" ${ro}>
      ${['pdflatex', 'xelatex', 'lualatex'].map((e) => `<option value="${e}" ${e === (P.meta.engine || 'pdflatex') ? 'selected' : ''}>${{ pdflatex: 'pdfLaTeX', xelatex: 'XeLaTeX', lualatex: 'LuaLaTeX' }[e]}</option>`).join('')}
    </select></label>
    <label class="chk"><input type="checkbox" id="set-auto" ${settings.auto ? 'checked' : ''}> Auto-compile while typing</label>
    <label class="field col-field">Compile server <input type="text" id="set-server" placeholder="empty = free texlive.net" value="${esc(compilerUrl())}"></label>
    <p class="muted small" id="server-status"></p>
    <h4>Editor</h4>
    <label class="field">Theme <select id="set-theme"><option value="light">Light</option><option value="dark" ${settings.theme === 'dark' ? 'selected' : ''}>Dark</option></select></label>
    <label class="field">Font size <select id="set-font">${[12, 13, 14, 15, 16, 18, 20].map((s) => `<option ${s === settings.fontSize ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
    <label class="field">Keybindings <select id="set-keys"><option value="default">Default</option><option value="vim" ${settings.keys === 'vim' ? 'selected' : ''}>Vim</option></select></label>
    <label class="chk"><input type="checkbox" id="set-spell" ${settings.spell ? 'checked' : ''}> Spell check (uses your browser's dictionary)</label>
    <h4>Tools</h4>
    <div class="col">
      <button id="set-wc">${ic('hash')} Word count</button>
      <button id="set-pdf">${ic('download')} Download PDF</button>
      <button id="set-zip">${ic('archive')} Download source (.zip)</button>
      <button id="set-reset-compiler" title="Try reading compiler output directly again">${ic('reset')} Reset compiler mode</button>
    </div>
    <h4>Keyboard shortcuts</h4>
    <table class="keys small">
      <tr><td><kbd>Ctrl/⌘</kbd>+<kbd>S</kbd></td><td>Compile</td></tr>
      <tr><td><kbd>Ctrl/⌘</kbd>+<kbd>F</kbd></td><td>Find / replace</td></tr>
      <tr><td><kbd>Ctrl/⌘</kbd>+<kbd>Z</kbd> / <kbd>Y</kbd></td><td>Undo / redo</td></tr>
      <tr><td><kbd>Ctrl/⌘</kbd>+<kbd>/</kbd></td><td>Comment out lines</td></tr>
      <tr><td><kbd>Alt</kbd>+<kbd>↑</kbd>/<kbd>↓</kbd></td><td>Move line</td></tr>
      <tr><td><kbd>Ctrl/⌘</kbd>+<kbd>D</kbd></td><td>Select next occurrence</td></tr>
      <tr><td><kbd>Ctrl/⌘</kbd>+<kbd>]</kbd> / <kbd>[</kbd></td><td>Indent / outdent</td></tr>
    </table>`;
  $('#set-main').onchange = (e) => updateDoc(projDoc(P.pid), { mainFile: e.target.value }).catch((er) => toast(niceError(er)));
  $('#set-engine').onchange = (e) => updateDoc(projDoc(P.pid), { engine: e.target.value }).catch((er) => toast(niceError(er)));
  $('#set-auto').onchange = (e) => { settings.auto = e.target.checked; saveSettings(); };
  const checkServer = async () => {
    const u = compilerUrl();
    if (!u) { $('#server-status').textContent = 'Using the free public compiler (about 1 MB per compile).'; return; }
    $('#server-status').textContent = 'Checking server…';
    try {
      const j = await (await fetch(`${u}/health`)).json();
      $('#server-status').textContent = j.ok ? `✓ Connected. Files up to ${j.maxFileMB} MB, SyncTeX enabled.` : 'Server did not answer correctly.';
    } catch { $('#server-status').textContent = '✗ Cannot reach this server.'; }
  };
  $('#set-server').onchange = (e) => {
    const v = e.target.value.trim();
    if (v === (window.COMPILER_URL || '')) localStorage.removeItem('tt-compiler'); else localStorage.setItem('tt-compiler', v);
    P.lastBuild = null;
    updateStatus();
    checkServer();
  };
  checkServer();
  $('#set-theme').onchange = (e) => { settings.theme = e.target.value; saveSettings(); document.body.classList.toggle('dark', settings.theme === 'dark'); reconfigureEditor(); };
  $('#set-font').onchange = (e) => { settings.fontSize = +e.target.value; saveSettings(); reconfigureEditor(); };
  $('#set-keys').onchange = (e) => { settings.keys = e.target.value; saveSettings(); reconfigureEditor(); };
  $('#set-spell').onchange = (e) => { settings.spell = e.target.checked; saveSettings(); reconfigureEditor(); };
  $('#set-wc').onclick = wordCount;
  $('#set-pdf').onclick = () => $('#btn-download').click();
  $('#set-zip').onclick = downloadZip;
  $('#set-reset-compiler').onclick = () => { localStorage.removeItem('tt-compile-mode'); P.compileMode = null; updateStatus(); toast('Compiler mode reset. Compile again.'); };
}
$('#btn-menu').onclick = () => (P?.panel === 'settings' ? closePanel() : openPanel('settings'));

function wordCount() {
  const rows = [];
  let total = 0;
  let math = 0;
  for (const F of [...P.files.values()].filter((G) => G.ytext && ext(G.name) === 'tex').sort((a, b) => a.name.localeCompare(b.name))) {
    const c = countWords(F.ytext.toString(), F.fid === P.meta.mainFile);
    total += c.words;
    math += c.math;
    rows.push(`<tr><td>${esc(F.name)}</td><td>${c.words.toLocaleString()}</td></tr>`);
  }
  $('#wc-body').innerHTML = `
    <p class="big">${total.toLocaleString()} words</p>
    <p class="muted small">${math} math formulas not counted. Comments, commands and the preamble are excluded.</p>
    <table class="wc">${rows.join('')}</table>`;
  $('#wc-dlg').showModal();
}
$('#wc-close').onclick = () => $('#wc-dlg').close();

// ---------- Sharing ----------
const dlg = $('#share-dlg');
$('#btn-share').onclick = () => {
  $('#invite-actions').classList.add('hidden');
  $('#share-emails').value = '';
  $('#share-add').classList.toggle('hidden', P.readOnly);
  renderMembers();
  dlg.showModal();
};
$('#btn-share-close').onclick = () => dlg.close();

function renderMembers() {
  if (!P?.meta) return;
  const isOwner = P.meta.owner === user.uid;
  const me = myEmail();
  const owner = P.meta.ownerEmail;
  $('#member-list').innerHTML = [...P.meta.members]
    .sort((a, b) => (a === owner ? -1 : b === owner ? 1 : a.localeCompare(b)))
    .map((m) => `
      <li>
        <span class="email">${esc(m)}</span>
        ${m === me ? '<span class="tag">you</span>' : ''}
        ${m === owner ? '<span class="tag">owner</span>'
    : isOwner ? `<select data-role="${esc(m)}">${['edit', 'comment', 'view'].map((r) => `<option value="${r}" ${roleOf(P.meta, m) === r ? 'selected' : ''}>${ROLE_LABEL[r].replace(/^c/, 'C')}</option>`).join('')}</select>`
      : `<span class="tag">${ROLE_LABEL[roleOf(P.meta, m)]}</span>`}
        ${isOwner && m !== me ? `<button data-rm="${esc(m)}">Remove</button>` : ''}
        ${!isOwner && m === me ? `<button data-rm="${esc(m)}">Leave</button>` : ''}
      </li>`).join('');
}
$('#member-list').onchange = async (ev) => {
  const m = ev.target.dataset?.role;
  if (!m) return;
  try {
    const r = ev.target.value;
    await updateDoc(projDoc(P.pid), { viewers: r === 'view' ? arrayUnion(m) : arrayRemove(m), commenters: r === 'comment' ? arrayUnion(m) : arrayRemove(m) });
  } catch (e) { toast(niceError(e)); }
};
$('#member-list').onclick = async (ev) => {
  const m = ev.target.dataset?.rm;
  if (!m || !P) return;
  const leaving = m === myEmail();
  if (!confirm(leaving ? 'Leave this project?' : `Remove ${m}?`)) return;
  try {
    const pid = P.pid;
    if (leaving) { dlg.close(); location.hash = '#/'; }
    await updateDoc(projDoc(pid), { members: arrayRemove(m), viewers: arrayRemove(m), commenters: arrayRemove(m) });
  } catch (e) {
    toast(niceError(e));
  }
};

$('#btn-add-members').onclick = async () => {
  if (!P) return;
  const raw = $('#share-emails').value.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
  const bad = raw.filter((e) => !EMAIL_RE.test(e));
  const emails = [...new Set(raw.filter((e) => EMAIL_RE.test(e)))].filter((e) => !P.meta.members.includes(e));
  if (bad.length) toast(`Skipped invalid: ${bad.join(', ')}`);
  if (!emails.length) return;
  const role = $('#share-role').value;
  const btn = $('#btn-add-members');
  btn.disabled = true;
  try {
    await updateDoc(projDoc(P.pid), { members: arrayUnion(...emails), ...(role === 'view' ? { viewers: arrayUnion(...emails) } : {}), ...(role === 'comment' ? { commenters: arrayUnion(...emails) } : {}) });
  } catch (e) {
    btn.disabled = false;
    return toast(`Could not add: ${niceError(e)}`);
  }
  const link = `${location.origin}${location.pathname}#/p/${P.pid}`;
  const subject = `Invitation to collaborate on "${P.meta?.name}"`;
  const body = `Hi!\n\n${displayName(user)} invited you to ${{ edit: 'edit', comment: 'comment on', view: 'view' }[role]} the LaTeX project "${P.meta?.name}" on TeXTogether.\n\nOpen it here:\n${link}\n\nSign in with Google, or create an account with the email address this invitation was sent to.\n`;
  $('#invite-gmail').href = `https://mail.google.com/mail/?view=cm&fs=1&bcc=${enc(emails.join(','))}&su=${enc(subject)}&body=${enc(body)}`;
  $('#invite-mailto').href = `mailto:?bcc=${enc(emails.join(','))}&subject=${enc(subject)}&body=${enc(body)}`;
  $('#invite-copy').onclick = async () => {
    await navigator.clipboard.writeText(link);
    toast('Project link copied');
  };
  // Email the invitation automatically when the compile server can send mail
  let sent = [];
  if (compilerUrl()) {
    $('#invite-msg').textContent = 'Added! Sending invitation emails…';
    $('#invite-manual').classList.add('hidden');
    $('#invite-actions').classList.remove('hidden');
    try {
      const r = await (await serverFetch('/invite', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: P.pid, emails, inviterName: displayName(user) }) })).json();
      sent = r.sent || [];
    } catch { /* email not set up on the server: fall back to sending it yourself */ }
  }
  const unsent = emails.filter((e) => !sent.includes(e));
  $('#invite-msg').innerHTML = sent.length
    ? `${ic('check')} Invitation emailed to ${esc(sent.join(', '))}.${unsent.length ? ` Send it yourself to ${esc(unsent.join(', '))}:` : ' They can also find the project in their list after signing in.'}`
    : 'Added! They will see the project after signing in. Send them the invitation:';
  if (unsent.length) {
    $('#invite-gmail').href = `https://mail.google.com/mail/?view=cm&fs=1&bcc=${enc(unsent.join(','))}&su=${enc(subject)}&body=${enc(body)}`;
    $('#invite-mailto').href = `mailto:?bcc=${enc(unsent.join(','))}&subject=${enc(subject)}&body=${enc(body)}`;
  }
  $('#invite-manual').classList.toggle('hidden', !unsent.length);
  $('#invite-actions').classList.remove('hidden');
  btn.disabled = false;
  $('#share-emails').value = '';
};

window.addEventListener('beforeunload', () => {
  if (!P) return;
  P.files.forEach((F) => F.flush?.());
  flushChanges(P);
  if (P.presRef) deleteDoc(P.presRef).catch(() => {});
});
