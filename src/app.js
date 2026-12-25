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
import { keymap, Decoration, gutter, GutterMarker } from '@codemirror/view';
import { EditorState, Prec, Compartment, StateEffect, StateField, ChangeSet, Transaction, RangeSet } from '@codemirror/state';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { StreamLanguage, HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { vim } from '@replit/codemirror-vim';
import { zipSync, unzipSync } from 'fflate';
import { diffLines } from 'diff';
import { TEMPLATES } from './templates.js';
import { parseLog, countWords, explainError } from './latex.js';
import { mathPreview, macrosFrom, mathAt } from './mathpreview.js';
import { buildFigure, buildTable, parseTsv, labelFrom, hasPackage, packageSpot } from './insert.js';
import { myFigures, previewOf, fileFor, download, newerThan, plainName, commentsForGallery, sendComments } from './figures.js';
import { SYMBOL_GROUPS, findSymbols, symbolInsert } from './symbols.js';
import { imageToAsciiPdf, isImageName, mimeFor } from './images.js';
import { PdfView } from './pdfview.js';
import { latexCompletions } from './complete.js';
import { pushToGitHub, pullFromGitHub, parseRepo } from './github.js';
import { checkGrammar } from './grammar.js';
import { setDiagnostics, openLintPanel } from '@codemirror/lint';
import { foldAll, unfoldAll } from '@codemirror/language';
import { latexFolding } from './folding.js';

const $ = (s) => document.querySelector(s);
const ic = (n, cls = '') => `<svg class="i${cls ? ` ${cls}` : ''}"><use href="#i-${n}"/></svg>`;
const emptyHtml = (icon, title, text = '', cls = '') => `<div class="side-empty ${cls}">${ic(icon)}<b>${title}</b>${text ? `<span>${text}</span>` : ''}</div>`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const enc = encodeURIComponent;
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

let toastTimer;
function toast(msg, ms = 4000, action = null) {
  const t = $('#toast');
  t.textContent = msg;
  if (action) {
    const b = document.createElement('button');
    b.className = 'toast-act';
    b.textContent = action.label;
    b.onclick = action.run;
    t.append(' ', b);
  }
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
}
$('#toast').addEventListener('click', () => { clearTimeout(toastTimer); $('#toast').classList.add('hidden'); });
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
  { theme: 'light', fontSize: 14, font: '', customFont: '', spell: true, keys: 'default', auto: false, mathPreview: true },
  JSON.parse(localStorage.getItem('tt-settings') || '{}'),
);
const saveSettings = () => localStorage.setItem('tt-settings', JSON.stringify(settings));
document.body.classList.toggle('dark', settings.theme === 'dark');

// ---------- Editor font ----------
// Fonts marked web are loaded from Google Fonts when chosen; the others come with the computer.
const FONTS = [
  ['Code fonts', [['JetBrains Mono', 'web'], ['Fira Code', 'web'], ['Source Code Pro', 'web'], ['IBM Plex Mono', 'web'], ['Roboto Mono', 'web'], ['Inconsolata', 'web'], ['Consolas'], ['Courier New']]],
  ['Reading fonts', [['Inter', 'web'], ['Atkinson Hyperlegible', 'web'], ['Lora', 'web'], ['Merriweather', 'web'], ['Georgia'], ['Times New Roman'], ['Arial']]],
];
const editorFont = () => (settings.font === 'custom' ? settings.customFont : settings.font).replace(/[^\p{L}\p{N} ._-]/gu, '').trim();
const isWebFont = (name) => FONTS.some(([, list]) => list.some(([n, web]) => n === name && web));
async function applyFont() {
  const name = editorFont();
  if (name) document.documentElement.style.setProperty('--editor-font', `"${name}", var(--mono)`);
  else document.documentElement.style.removeProperty('--editor-font');
  reconfigureEditor(); // measure the text again
  if (!isWebFont(name)) return;
  const id = `font-${name.replace(/ /g, '-')}`;
  if (!document.getElementById(id)) {
    const link = Object.assign(document.createElement('link'), { id, rel: 'stylesheet', href: `https://fonts.googleapis.com/css2?family=${name.replace(/ /g, '+')}:wght@400;700&display=swap` });
    const loaded = new Promise((resolve) => { link.onload = link.onerror = resolve; });
    document.head.append(link);
    await loaded;
  }
  await Promise.all([400, 700].map((w) => document.fonts.load(`${w} 14px "${name}"`))).catch(() => {});
  if (editorFont() === name) reconfigureEditor(); // the letters have a new width now
}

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

// colours for people (avatars, cursors): all dark enough for white initials
const PEOPLE = ['#b3372f', '#a34d08', '#776300', '#3f7320', '#0b7a5e', '#0a6f8c', '#2f62c9', '#6a4fc4', '#93399f', '#ad2f68'];
function colorFor(id) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 9973;
  const color = PEOPLE[h % PEOPLE.length];
  return { color, light: `${color}33` };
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

// ---------- Install as an app ----------
// The service worker (sw.js) makes the site installable and lets it open without a connection.
if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
}
let installEvent = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; $('#btn-install').classList.remove('hidden'); });
addEventListener('appinstalled', () => { installEvent = null; $('#btn-install').classList.add('hidden'); toast('Installed. Open TeXTogether from your Start menu, dock or home screen.'); });
$('#btn-install').onclick = async () => {
  closeMenu();
  if (!installEvent) return;
  installEvent.prompt();
  await installEvent.userChoice.catch(() => {});
  installEvent = null;
  $('#btn-install').classList.add('hidden');
};

// ---------- Dashboard ----------
let dashUnsub = null;
const stopDash = () => { if (dashUnsub) { dashUnsub(); dashUnsub = null; } if (prefsUnsub) { prefsUnsub(); prefsUnsub = null; } };

// "3 Dec", "yesterday", "2 hours ago"
function whenText(ms) {
  const d = Date.now() - ms;
  if (d < 60e3) return 'just now';
  if (d < 3600e3) return `${Math.floor(d / 60e3)} min ago`;
  if (d < 86400e3) return `${Math.floor(d / 3600e3)} h ago`;
  if (d < 2 * 86400e3) return 'yesterday';
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: new Date(ms).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}
let dashList = [];
let shareOnOpen = null; // project to open with the share dialog showing
let dashFilter = 'all'; // all, mine, shared, archived, trash
let tagFilter = null; // a tag id, or null
// Tags and Archive belong to one person: stored in userprefs/<uid>, which only that person can read or write.
let prefs = { tags: [], assign: {}, archived: [] };
let prefsUnsub = null;
const TAG_COLORS = ['#1b4bc2', '#2f855a', '#b7791f', '#c53030', '#6b46c1', '#0987a0', '#b83280', '#4a5568'];
const isArchived = (p) => prefs.archived.includes(p.id);
const tagsOf = (p) => (prefs.assign[p.id] || []).map((id) => prefs.tags.find((t) => t.id === id)).filter(Boolean);
async function savePrefs() {
  const assign = {};
  for (const [pid, ids] of Object.entries(prefs.assign)) { const k = ids.filter((id) => prefs.tags.some((t) => t.id === id)); if (k.length) assign[pid] = k; }
  prefs.assign = assign;
  renderDash();
  try { await setDoc(doc(db, 'userprefs', user.uid), { tags: prefs.tags, assign: prefs.assign, archived: prefs.archived }); }
  catch (e) { toast(`Could not save your tags and archive: ${niceError(e)}`); }
}
// Deleted projects go to the owner's Trash first and are deleted for good after 30 days.
const TRASH_DAYS = 30;
const trashedMs = (p) => tsMs(p.trashed);
const purgeDay = (p) => trashedMs(p) + TRASH_DAYS * 86400e3;
const picked = new Set(); // ticked project ids
const nick = (email) => (email || '').split('@')[0];
const isMine = (p) => p.owner === user.uid;
// projects from before "last modified" was recorded fall back to the day they were created
const modifiedMs = (p) => tsMs(p.updated === undefined ? p.created : p.updated);
$('#dash-sort').value = localStorage.getItem('tt-sort') || 'when';
if (!$('#dash-sort').value) $('#dash-sort').value = 'when';
function renderDash() {
  const q = $('#dash-search').value.trim().toLowerCase();
  const everLive = dashList.filter((p) => !p.trashed);
  const live = everLive.filter((p) => !isArchived(p));
  const groups = { all: live, mine: live.filter(isMine), shared: live.filter((p) => !isMine(p)), archived: everLive.filter(isArchived), trash: dashList.filter((p) => p.trashed && isMine(p)) };
  if (tagFilter && !prefs.tags.some((t) => t.id === tagFilter)) tagFilter = null;
  const inTrash = dashFilter === 'trash';
  const newest = inTrash ? (a, b) => trashedMs(b) - trashedMs(a) : (a, b) => modifiedMs(b) - modifiedMs(a);
  const text = (f) => (a, b) => f(a).localeCompare(f(b), undefined, { numeric: true }) || newest(a, b);
  const shown = groups[dashFilter]
    .filter((p) => !q || p.name.toLowerCase().includes(q) || (p.ownerEmail || '').toLowerCase().includes(q) || tagsOf(p).some((t) => t.name.toLowerCase().includes(q)))
    .filter((p) => !tagFilter || (prefs.assign[p.id] || []).includes(tagFilter))
    .sort({ when: newest, name: text((p) => p.name.toLowerCase()), owner: text((p) => (isMine(p) ? '' : nick(p.ownerEmail))) }[$('#dash-sort').value]);
  for (const b of document.querySelectorAll('#dash-nav button')) {
    b.classList.toggle('on', b.dataset.f === dashFilter);
    b.ariaPressed = String(b.dataset.f === dashFilter);
    b.querySelector('span').textContent = groups[b.dataset.f].length;
  }
  for (const id of picked) if (!shown.some((p) => p.id === id)) picked.delete(id);
  $('#dash-nav [data-f=trash]').classList.toggle('hidden', !groups.trash.length && !inTrash);
  $('#dash-nav [data-f=archived]').classList.toggle('hidden', !groups.archived.length && dashFilter !== 'archived');
  if (dashFilter === 'archived' && !groups.archived.length) { dashFilter = 'all'; return renderDash(); }
  $('#tag-bar').classList.toggle('hidden', !prefs.tags.length);
  $('#tag-bar').innerHTML = prefs.tags.length ? `<span class="muted small">Tags</span>${prefs.tags.map((t) => `<button type="button" class="tag-chip${tagFilter === t.id ? ' on' : ''}" data-tag="${t.id}" aria-pressed="${tagFilter === t.id}"><i style="background:${t.color}"></i>${esc(t.name)}</button>`).join('')}${tagFilter ? '<button type="button" class="link" data-tag="">Clear</button>' : ''}` : '';
  $('#no-projects').classList.toggle('hidden', everLive.length > 0 || inTrash);
  $('#no-match').classList.toggle('hidden', shown.length > 0 || (!everLive.length && !inTrash));
  $('#no-match').innerHTML = inTrash
    ? `<b>Trash is empty</b><span class="muted">Deleted projects stay here for ${TRASH_DAYS} days, so you can restore them.</span>`
    : '<b>Nothing here</b><span class="muted">No project matches this search or tab.</span>';
  $('#project-table').classList.toggle('hidden', !shown.length);
  $('#project-table').classList.toggle('trash', inTrash);
  $('#dash-sub').textContent = !shown.length ? ''
    : inTrash ? `Projects in Trash are deleted for good ${TRASH_DAYS} days after they were deleted. Collaborators can't open them meanwhile.`
      : dashFilter === 'archived' ? 'Archived projects are hidden from All, Owned and Shared. Open the menu of a project to unarchive it.'
        : `${shown.length} of ${live.length} project${live.length === 1 ? '' : 's'}`;
  const face = (e, owner) => `<span class="face" title="${esc(e)}${owner ? ' (owner)' : ''}">${owner ? ic('crown') : ''}<span class="avatar" style="background:${colorFor(e).color}">${esc(initials(nick(e)))}</span></span>`;
  $('#project-list').innerHTML = shown.map((p) => {
    const role = roleOf(p, myEmail());
    const people = [p.ownerEmail || '', ...(p.members || []).filter((e) => e !== p.ownerEmail)];
    const ms = inTrash ? trashedMs(p) : modifiedMs(p);
    const left = Math.max(0, Math.ceil((purgeDay(p) - Date.now()) / 86400e3));
    const by = inTrash ? (left <= 1 ? 'gone tomorrow' : `gone in ${left} days`)
      : p.updated === undefined ? 'created' : p.updatedBy ? `by ${p.updatedBy === myEmail() ? 'you' : nick(p.updatedBy)}` : '';
    return `
      <tr class="proj-card" data-pid="${p.id}">
        <td class="c-pick"><input type="checkbox" aria-label="Select ${esc(p.name)}" ${picked.has(p.id) ? 'checked' : ''}></td>
        <td class="c-title">${inTrash ? `<span class="name" title="${esc(p.name)}">${esc(p.name)}</span>` : `<a href="#/p/${p.id}" title="${esc(p.name)}">${esc(p.name)}</a>`}${role !== 'edit' ? `<span class="tag">${ROLE_LABEL[role]}</span>` : ''}${inTrash ? '' : tagsOf(p).map((t) => `<span class="tag-dot" title="Tag: ${esc(t.name)}"><i style="background:${t.color}"></i>${esc(t.name)}</span>`).join('')}</td>
        <td class="c-people">${people.slice(0, 4).map((e, i) => face(e, i === 0)).join('')}${people.length > 4 ? `<span class="muted">+${people.length - 4}</span>` : ''}</td>
        <td class="c-when" title="${inTrash ? 'Deleted ' : ''}${esc(new Date(ms).toLocaleString())}">${inTrash ? 'Deleted ' : ''}${esc(agoText(ms))} <small>${esc(by)}</small></td>
        <td class="c-acts"><button class="icon" data-menu title="More options" aria-label="Options for ${esc(p.name)}" aria-haspopup="true">${ic('dots')}</button></td>
      </tr>`;
  }).join('');
  renderPicked(shown.length);
}
// "3 hours ago", "4 days ago", then the date
function agoText(ms) {
  const s = (Date.now() - ms) / 1000;
  const say = (n, unit) => `${Math.floor(n)} ${unit}${Math.floor(n) === 1 ? '' : 's'} ago`;
  if (s < 60) return 'just now';
  if (s < 3600) return say(s / 60, 'minute');
  if (s < 86400) return say(s / 3600, 'hour');
  if (s < 14 * 86400) return say(s / 86400, 'day');
  return whenText(ms);
}
function renderPicked(total = document.querySelectorAll('.proj-card').length) {
  const all = $('#pick-all');
  all.checked = picked.size > 0 && picked.size === total;
  all.indeterminate = picked.size > 0 && picked.size < total;
  $('#pick-none').classList.toggle('hidden', picked.size > 0);
  $('#pick-bar').classList.toggle('hidden', !picked.size);
  $('#pick-bar b').textContent = `${picked.size} selected`;
}
$('#pick-all').onchange = (e) => {
  picked.clear();
  document.querySelectorAll('.proj-card').forEach((r) => { if (e.target.checked) picked.add(r.dataset.pid); r.querySelector('input').checked = e.target.checked; });
  renderPicked();
};
$('#pick-clear').onclick = () => { picked.clear(); renderDash(); };
$('#pick-zip').onclick = (e) => zipProjects(e.currentTarget, dashList.filter((p) => picked.has(p.id)), 'TeXTogether-projects');
$('#dash-nav').onclick = (ev) => {
  const b = ev.target.closest('button');
  if (b) { dashFilter = b.dataset.f; renderDash(); }
};
$('#tag-bar').onclick = (ev) => {
  const b = ev.target.closest('[data-tag]');
  if (!b) return;
  tagFilter = b.dataset.tag && b.dataset.tag !== tagFilter ? b.dataset.tag : null;
  renderDash();
};
$('#dash-sort').onchange = (e) => { localStorage.setItem('tt-sort', e.target.value); renderDash(); };

// ---------- Small pop-up menus ----------
let menuFrom = null; // the button whose menu is open
function closeMenu(focus = false) {
  if (!menuFrom) return;
  document.querySelectorAll('.menu').forEach((m) => m.classList.add('hidden'));
  menuFrom.classList.remove('on');
  if (focus) menuFrom.focus();
  menuFrom = null;
}
function openMenu(menu, btn) {
  const same = menuFrom === btn;
  closeMenu();
  if (same) return;
  menuFrom = btn;
  btn.classList.add('on');
  menu.classList.remove('hidden');
  placeMenu();
  menu.querySelector('button:not(.hidden)')?.focus({ focusVisible: false, preventScroll: true });
}
function placeMenu() {
  const menu = document.querySelector('.menu:not(.hidden)');
  if (!menuFrom || !menu) return;
  const r = menuFrom.getBoundingClientRect();
  if (r.bottom < 0 || r.top > innerHeight) return closeMenu(); // its button scrolled away
  menu.style.maxHeight = '';
  const roomBelow = innerHeight - r.bottom - 12, roomAbove = r.top - 12;
  const below = menu.offsetHeight + 4 <= roomBelow || roomBelow >= roomAbove;
  // a menu taller than the room it has scrolls inside itself instead of covering its button
  if (menu.offsetHeight + 4 > (below ? roomBelow : roomAbove)) menu.style.maxHeight = `${Math.max(120, (below ? roomBelow : roomAbove) - 4)}px`;
  menu.style.top = `${below ? r.bottom + 4 : Math.max(8, r.top - 4 - menu.offsetHeight)}px`;
  menu.style.left = `${Math.max(8, Math.min(r.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8))}px`;
}
document.addEventListener('pointerdown', (e) => { if (menuFrom && !e.target.closest('.menu') && !menuFrom.contains(e.target)) closeMenu(); });
document.addEventListener('keydown', (e) => {
  if (!menuFrom) return;
  if (e.key === 'Escape') closeMenu(true);
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  const items = [...document.querySelectorAll('.menu:not(.hidden) button:not(.hidden)')];
  items.at((items.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1)) % items.length).focus();
});
$('#view-dash').addEventListener('scroll', placeMenu, { passive: true });
window.addEventListener('resize', () => closeMenu());
window.addEventListener('hashchange', () => closeMenu());
$('#btn-me').onclick = (e) => openMenu($('#me-menu'), e.currentTarget);
$('#me-menu').addEventListener('click', (e) => { if (e.target.closest('button')) closeMenu(); });

// ---------- Tag dialog (assign tags to one project, create / rename / delete tags) ----------
let tagPid = null, newColor = TAG_COLORS[0];
function renderTagDialog() {
  const have = new Set(prefs.assign[tagPid] || []);
  $('#tag-list').innerHTML = prefs.tags.map((t) => `
    <div class="tag-row"><label class="chk"><input type="checkbox" data-t="${t.id}" ${have.has(t.id) ? 'checked' : ''}><span class="tag-dot plain"><i style="background:${t.color}"></i>${esc(t.name)}</span></label>
      <button type="button" class="icon" data-ren="${t.id}" title="Rename tag" aria-label="Rename ${esc(t.name)}">${ic('pencil')}</button>
      <button type="button" class="icon" data-del="${t.id}" title="Delete tag" aria-label="Delete ${esc(t.name)}">${ic('trash')}</button></div>`).join('') || '<p class="muted small">No tags yet. Make one below, for example "Thesis" or "Paper".</p>';
  $('#tag-colors').innerHTML = TAG_COLORS.map((c) => `<button type="button" class="swatch${c === newColor ? ' on' : ''}" data-c="${c}" style="background:${c}" title="Colour" aria-label="Colour ${c}" aria-pressed="${c === newColor}"></button>`).join('');
}
function openTagDialog(p) {
  tagPid = p.id;
  $('#tag-title').textContent = `Tags for “${p.name}”`;
  $('#tag-name').value = '';
  renderTagDialog();
  $('#tag-dlg').showModal();
}
$('#tag-list').addEventListener('change', (e) => {
  const c = e.target.closest('[data-t]');
  if (!c) return;
  const cur = new Set(prefs.assign[tagPid] || []);
  c.checked ? cur.add(c.dataset.t) : cur.delete(c.dataset.t);
  prefs.assign[tagPid] = [...cur];
  savePrefs();
});
$('#tag-list').addEventListener('click', (e) => {
  const r = e.target.closest('[data-ren]'), d = e.target.closest('[data-del]');
  if (r) {
    const t = prefs.tags.find((x) => x.id === r.dataset.ren);
    const n = prompt('Rename tag', t.name)?.trim().slice(0, 40);
    if (n && n !== t.name) { t.name = n; savePrefs(); renderTagDialog(); }
  } else if (d) {
    const t = prefs.tags.find((x) => x.id === d.dataset.del);
    if (!confirm(`Delete the tag "${t.name}"? It is removed from all your projects. The projects themselves are not touched.`)) return;
    prefs.tags = prefs.tags.filter((x) => x.id !== t.id);
    savePrefs(); renderTagDialog();
  }
});
$('#tag-colors').addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (b) { newColor = b.dataset.c; renderTagDialog(); } });
$('#tag-new').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('#tag-name').value.trim().slice(0, 40);
  if (!name) return;
  if (prefs.tags.length >= 50) return toast('That is plenty of tags. Delete one you no longer use first.');
  if (prefs.tags.some((t) => t.name.toLowerCase() === name.toLowerCase())) return toast('You already have a tag with that name.');
  const id = Math.random().toString(36).slice(2, 8);
  prefs.tags = [...prefs.tags, { id, name, color: newColor }];
  prefs.assign[tagPid] = [...new Set([...(prefs.assign[tagPid] || []), id])]; // a new tag goes on this project
  $('#tag-name').value = '';
  savePrefs(); renderTagDialog();
});
$('#tag-close').onclick = () => $('#tag-dlg').close();

let rowPid = null;
function openRowMenu(p, btn) {
  const item = (act, icon, label, cls = '') => `<button data-act="${act}" class="${cls}">${ic(icon)}${label}</button>`;
  const edit = roleOf(p, myEmail()) === 'edit';
  rowPid = p.id;
  $('#row-menu').innerHTML = p.trashed
    ? item('restore', 'reset', 'Restore') + item('zip', 'download', 'Download as .zip') + '<hr>' + item('purge', 'trash', 'Delete forever', 'danger')
    : item('open', 'arrow-right', 'Open') + (edit ? item('rename', 'pencil', 'Rename') : '') + item('copy', 'copy', 'Make a copy') + item('zip', 'download', 'Download as .zip')
      + (edit ? item('invite', 'user-plus', 'Invite collaborators') : '') + '<hr>' + item('tags', 'tag', 'Tags…') + item(isArchived(p) ? 'unarchive' : 'archive', 'archive', isArchived(p) ? 'Unarchive' : 'Archive') + '<hr>' + (isMine(p) ? item('delete', 'trash', 'Move to Trash', 'danger') : item('leave', 'logout', 'Leave project', 'danger'));
  openMenu($('#row-menu'), btn);
}
// several projects become one zip with a folder for each
async function zipProjects(btn, list, name) {
  btn.disabled = true;
  try {
    const all = {};
    const used = new Set();
    for (let i = 0; i < list.length; i++) {
      toast(`Preparing ${i + 1}/${list.length}: ${list[i].name}…`, 60000);
      const base = safeName(list[i].name || list[i].id);
      let folder = base;
      for (let n = 2; used.has(folder); n++) folder = `${base}-${n}`;
      used.add(folder);
      for (const [path, bytes] of Object.entries(await readProjectFiles(list[i].id))) all[list.length > 1 ? `${folder}/${path}` : path] = bytes;
    }
    downloadBlob(new Blob([zipSync(all, { level: 6 })], { type: 'application/zip' }), `${list.length > 1 ? name : safeName(list[0].name)}.zip`);
    toast(`Downloaded ${list.length === 1 ? list[0].name : `${list.length} projects`}.`);
  } catch (e) { toast(`Download failed: ${niceError(e)}`, 8000); }
  btn.disabled = false;
}
$('#dash-search').oninput = renderDash;
function updateThemeButton() { $('#btn-theme use').setAttribute('href', settings.theme === 'dark' ? '#i-sun' : '#i-moon'); }
updateThemeButton();
$('#btn-theme').onclick = () => {
  settings.theme = settings.theme === 'dark' ? 'light' : 'dark';
  saveSettings();
  document.body.classList.toggle('dark', settings.theme === 'dark');
  updateThemeButton();
  reconfigureEditor();
};
function showDash() {
  closeProject();
  show('dash');
  $('#me').textContent = user.email;
  const av = $('#me-avatar');
  av.textContent = initials(displayName(user));
  av.style.background = colorFor(myEmail()).color;
  loadAccess();
  stopDash();
  dashUnsub = onSnapshot(query(collection(db, 'projects'), where('members', 'array-contains', myEmail())), (snap) => {
    dashList = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => tsMs(b.created) - tsMs(a.created));
    renderDash();
    purgeOldTrash();
  }, (e) => toast(niceError(e)));
  if (prefsUnsub) prefsUnsub();
  prefsUnsub = onSnapshot(doc(db, 'userprefs', user.uid), (s) => {
    const d = s.exists() ? s.data() : {};
    prefs = { tags: d.tags || [], assign: d.assign || {}, archived: d.archived || [] };
    renderDash();
  }, () => {}); // not allowed yet (rules not published): tags and archive simply stay empty
}

async function deleteAll(docs) {
  for (let i = 0; i < docs.length; i += 400) {
    const b = writeBatch(db);
    docs.slice(i, i + 400).forEach((d) => b.delete(d.ref));
    await b.commit();
  }
}

$('#project-list').onclick = (ev) => {
  const row = ev.target.closest('.proj-card');
  const p = dashList.find((x) => x.id === row?.dataset.pid);
  if (!p) return;
  const btn = ev.target.closest('[data-menu]');
  if (btn) return openRowMenu(p, btn);
  if (ev.target.closest('.c-pick')) {
    const box = row.querySelector('input');
    if (ev.target !== box) box.checked = !box.checked;
    picked[box.checked ? 'add' : 'delete'](p.id);
    return renderPicked();
  }
  if (p.trashed) return openRowMenu(p, row.querySelector('[data-menu]'));
  if (!ev.target.closest('a')) row.querySelector('a').click(); // the whole row opens the project
};
$('#row-menu').onclick = async (ev) => {
  const btn = ev.target.closest('[data-act]');
  const p = dashList.find((x) => x.id === rowPid);
  if (!btn || !p) return;
  closeMenu();
  const { act } = btn.dataset;
  const pid = p.id;
  const pname = p.name;
  if (act === 'open') { location.hash = `#/p/${pid}`; return; }
  if (act === 'invite') { shareOnOpen = pid; location.hash = `#/p/${pid}`; return; }
  if (act === 'zip') { zipProjects(btn, [p]); return; }
  if (act === 'rename') {
    const n = prompt('Rename project', pname)?.trim();
    if (n && n !== pname) updateDoc(projDoc(pid), { name: n.slice(0, 200) }).catch((e) => toast(niceError(e)));
    return;
  }
  if (act === 'leave') {
    if (!confirm(`Leave "${pname}"? You lose access until someone invites you again.`)) return;
    const me = myEmail();
    updateDoc(projDoc(pid), { members: arrayRemove(me), viewers: arrayRemove(me), commenters: arrayRemove(me) }).catch((e) => toast(niceError(e)));
    return;
  }
  if (act === 'archive' || act === 'unarchive') {
    prefs.archived = act === 'archive' ? [...new Set([...prefs.archived, pid])] : prefs.archived.filter((x) => x !== pid);
    savePrefs();
    toast(act === 'archive' ? `Archived "${pname}". Find it under Archived.` : `"${pname}" is back in your projects.`, 6000, { label: 'Undo', run: () => { prefs.archived = act === 'archive' ? prefs.archived.filter((x) => x !== pid) : [...new Set([...prefs.archived, pid])]; savePrefs(); } });
    return;
  }
  if (act === 'tags') { openTagDialog(p); return; }
  if (act === 'copy') { copyProject(p); return; }
  if (act === 'restore') { restoreProject(p); return; }
  if (act === 'delete') {
    try {
      await updateDoc(projDoc(pid), { trashed: serverTimestamp(), trashedBy: myEmail() });
      toast(`Moved "${pname}" to Trash. It is deleted for good in ${TRASH_DAYS} days.`, 8000, { label: 'Undo', run: () => restoreProject(p) });
    } catch (e) { toast(niceError(e)); }
    return;
  }
  if (act !== 'purge') return;
  const typed = prompt(`Delete "${pname}" forever? This cannot be undone.\n\nType the project name to confirm:`);
  if (typed == null) return;
  if (typed.trim() !== pname.trim()) return toast('The name did not match, so nothing was deleted.');
  try {
    toast('Deleting…', 60000);
    await purgeProject(pid);
    toast('Project deleted forever');
  } catch (e) {
    toast(niceError(e));
  }
};
function restoreProject(p) {
  updateDoc(projDoc(p.id), { trashed: null, trashedBy: null })
    .then(() => { toast(`Restored "${p.name}".`); if (dashFilter === 'trash' && !dashList.some((x) => x.trashed && x.id !== p.id && isMine(x))) { dashFilter = 'all'; renderDash(); } })
    .catch((e) => toast(niceError(e)));
}
async function purgeProject(pid) {
  const files = await getDocs(filesCol(pid));
  for (const f of files.docs) {
    await deleteAll((await getDocs(updatesCol(pid, f.id))).docs);
    await deleteAll((await getDocs(versionsCol(pid, f.id))).docs);
    await deleteAll((await getDocs(chunksCol(pid, f.id))).docs);
  }
  await deleteAll(files.docs);
  for (const c of [presenceCol, awareCol, commentsCol, changesCol, messagesCol]) await deleteAll((await getDocs(c(pid))).docs);
  await deleteDoc(projDoc(pid));
}
// projects that have been in my Trash for 30 days are deleted for good, quietly, when I open the projects page
let purging = false;
async function purgeOldTrash() {
  if (purging) return;
  const due = dashList.filter((p) => p.trashed?.toMillis && isMine(p) && Date.now() > purgeDay(p));
  if (!due.length) return;
  purging = true;
  for (const p of due) { try { await purgeProject(p.id); } catch { /* try again next time */ } }
  purging = false;
}

// Make a copy: every file, owned by me, with the same main file and engine
async function copyProject(p) {
  const name = prompt('Name of the copy', `${p.name} (copy)`)?.trim();
  if (!name) return;
  try {
    toast(`Copying "${p.name}"…`, 60000);
    const all = await readProjectFiles(p.id);
    const mainName = p.mainFile ? (await getDoc(doc(filesCol(p.id), p.mainFile))).data()?.name : null;
    const files = Object.entries(all).map(([n, bytes]) => (isTextName(n) && bytes.length <= LARGE_TEXT
      ? { name: n, text: new TextDecoder().decode(bytes) } : { name: n, bytes, largeText: isTextName(n) }));
    if (!files.length) return toast('This project has no files to copy.');
    const main = files.find((f) => f.name === mainName) || files.find((f) => f.text && /\\documentclass/.test(f.text));
    if (main) main.main = true;
    await createProject(name, files, { engine: p.engine || 'pdflatex' });
    toast(`Made a copy: "${name}".`);
  } catch (e) { toast(`Could not copy: ${niceError(e)}`, 8000); }
}

// New project dialog with templates
const newDlg = $('#new-dlg');
let chosenTemplate = TEMPLATES[0].id;
// pictures are the templates' own first pages (templates/*.webp)
const tplArt = (id) => (id === 'blank' ? ic('plus') : `<img src="templates/${id}.webp" alt="" loading="lazy" class="${id}">`);
$('#template-list').innerHTML = TEMPLATES.map((t) => `
  <button type="button" class="tpl" data-tpl="${t.id}"><span class="sheet-pic">${tplArt(t.id)}</span><b>${esc(t.title)}</b><span class="muted small">${esc(t.desc)}</span></button>`).join('');
const start = (attr, pic, title, sub) => `<button class="start" ${attr}><span class="sheet-pic">${pic}</span><b>${esc(title)}</b><span>${esc(sub)}</span></button>`;
const byId = (id) => TEMPLATES.find((t) => t.id === id);
$('#start-list').innerHTML = start('data-tpl="blank"', tplArt('blank'), 'Blank project', 'Empty document') + start('data-zip', ic('upload'), 'From a .zip', 'Overleaf or your computer')
  + ['thesis', 'article', 'cv', 'ieee', 'beamer', 'letter', 'poster', 'lab', 'homework'].map((id) => start(`data-tpl="${id}"`, tplArt(id), byId(id).title, 'Template')).join('');
$('#start-list').onclick = (ev) => {
  const b = ev.target.closest('.start');
  if (!b) return;
  if (b.dataset.tpl) { chosenTemplate = b.dataset.tpl; $('#btn-new').click(); } else $('#btn-import').click();
};
$('#btn-more-starts').onclick = () => { $('#start-list').classList.add('all'); $('#btn-more-starts').classList.add('hidden'); };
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
async function storeBinary(pid, fref, name, bytes, { largeText = false, fig = null } = {}) {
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
    const s = await getDocs(query(chunksCol(F.pid || P.pid, F.fid), orderBy('i')));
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
async function createProject(name, files, extra = {}) {
  const pref = doc(collection(db, 'projects'));
  const pid = pref.id;
  const items = files.map((f) => ({ ...f, ref: doc(filesCol(pid)) }));
  const main = items.find((f) => f.main) || items.find((f) => f.text != null) || items[0];
  try {
    await setDoc(pref, {
      name: name.slice(0, 200), owner: user.uid, ownerEmail: myEmail(), members: [myEmail()], viewers: [], commenters: [],
      mainFile: main.ref.id, engine: 'pdflatex', track: false, created: serverTimestamp(), ...extra,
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
    if (e?.code === 'permission-denied') toast('Only team members can create projects on this site. Ask an admin to add your email (Team access), or ask a teammate to invite you to a project.', 9000);
    else toast(`Could not create project: ${niceError(e)}`);
  }
}

// ---------- Team access (who may create projects) ----------
const accessRef = () => doc(db, 'config', 'access');
let ACCESS = null; // null = not set up (open to everyone)
async function loadAccess() {
  try { const d = await getDoc(accessRef()); ACCESS = d.exists() ? d.data() : null; } catch { ACCESS = null; }
  const me = myEmail();
  const allowed = !ACCESS || ACCESS.open || ACCESS.admins.includes(me) || ACCESS.emails.includes(me) || ACCESS.domains.includes(me.split('@')[1]);
  $('#btn-team').classList.toggle('hidden', !!ACCESS && !ACCESS.admins.includes(me));
  $('#not-allowed').classList.toggle('hidden', allowed);
  $('#starts').classList.toggle('hidden', !allowed);
  $('#btn-new').disabled = !allowed;
  $('#btn-import').disabled = !allowed;
}
const lines = (v) => [...new Set(v.split(/[\s,;]+/).map((x) => x.trim().toLowerCase().replace(/^@/, '')).filter(Boolean))];
$('#btn-team').onclick = () => {
  const a = ACCESS || { open: true, admins: [myEmail()], domains: [], emails: [] };
  $('#team-open').checked = a.open;
  $('#team-limited').checked = !a.open;
  $('#team-domains').value = a.domains.join('\n');
  $('#team-emails').value = a.emails.join('\n');
  $('#team-admins').value = a.admins.join('\n');
  $('#team-first').classList.toggle('hidden', !!ACCESS);
  $('#team-dlg').showModal();
};
$('#team-cancel').onclick = () => $('#team-dlg').close();
$('#team-form').onsubmit = async (ev) => {
  ev.preventDefault();
  const admins = lines($('#team-admins').value);
  if (!admins.includes(myEmail())) admins.unshift(myEmail());
  const data = { open: $('#team-open').checked, admins, domains: lines($('#team-domains').value).filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)), emails: lines($('#team-emails').value).filter((e) => EMAIL_RE.test(e)), updated: serverTimestamp() };
  try {
    if (ACCESS) await updateDoc(accessRef(), data);
    else await setDoc(accessRef(), { ...data, admins: [myEmail()] }).then(() => (admins.length > 1 ? updateDoc(accessRef(), data) : null));
    $('#team-dlg').close();
    toast(data.open ? 'Anyone who signs in can create projects.' : 'Saved. Only the listed people and domains can create projects.');
    loadAccess();
  } catch (e) { toast(niceError(e)); }
};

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
// one completion source for the whole session: CodeMirror matches sources by identity
const LATEX_COMPLETE = [{ autocomplete: latexCompletions(() => (P ? [...P.files.values()] : [])) }];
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
// editor colours that match the site (light and dark)
const editorChrome = (dark) => EditorView.theme({
  '&': { backgroundColor: 'var(--panel)', color: 'var(--text)' },
  '.cm-content': { caretColor: 'var(--accent)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '.cm-gutters': { backgroundColor: 'var(--panel)', color: 'var(--gutter)', border: 'none' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text)' },
  '.cm-activeLine': { backgroundColor: 'var(--active-line)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': { backgroundColor: 'var(--selection)' },
  '.cm-selectionMatch': { backgroundColor: 'var(--match)' },
  '&.cm-focused .cm-matchingBracket': { backgroundColor: 'var(--match)', outline: '1px solid var(--accent-ring)' },
  '.cm-foldPlaceholder': { backgroundColor: 'var(--hover)', border: '1px solid var(--border2)', color: 'var(--muted)', borderRadius: '4px', padding: '0 4px' },
  '.cm-tooltip': { backgroundColor: 'var(--panel)', border: '1px solid var(--border)', borderRadius: '8px', boxShadow: 'var(--shadow-lg)', overflow: 'hidden' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--accent-l)', color: 'var(--accent)' },
  '.cm-panels': { backgroundColor: 'var(--bg)', color: 'var(--text)' },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--border)' },
  '.cm-searchMatch': { backgroundColor: 'var(--search)', outline: '1px solid var(--search-ring)' },
}, { dark });
const hl = (c) => HighlightStyle.define([
  { tag: [t.tagName, t.macroName], color: c.cmd },
  { tag: t.keyword, color: c.kw, fontWeight: '600' },
  { tag: [t.atom, t.typeName, t.className], color: c.env },
  { tag: [t.bracket, t.brace, t.paren, t.squareBracket], color: c.br },
  { tag: t.comment, color: c.com, fontStyle: 'italic' },
  { tag: [t.number, t.literal], color: c.num },
  { tag: [t.string, t.special(t.string)], color: c.str },
  { tag: [t.variableName, t.special(t.variableName), t.meta], color: c.math },
  { tag: [t.heading, t.strong], fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.invalid, color: '#e5484d' },
]);
const LIGHT_HL = hl({ cmd: '#1b4bc2', kw: '#7a2f8f', env: '#0b6b5e', br: '#7b818c', com: '#757c88', num: '#9a4a06', str: '#3f7320', math: '#7a2f8f' });
const DARK_HL = hl({ cmd: '#9db9ff', kw: '#dba6ec', env: '#78d3c0', br: '#868d99', com: '#858c98', num: '#eeb27d', str: '#a9d38c', math: '#dba6ec' });
const themeExt = () => (settings.theme === 'dark'
  ? [editorChrome(true), syntaxHighlighting(DARK_HL)]
  : [editorChrome(false), syntaxHighlighting(LIGHT_HL)]);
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
    // nothing to redraw when only the "last modified" stamp moved
    const key = JSON.stringify({ ...p.meta, updated: 0, updatedBy: 0 });
    if (p.metaKey === key) return;
    p.metaKey = key;
    if (!p.meta.members.includes(myEmail())) return denied();
    if (p.meta.trashed) {
      toast(p.meta.owner === user.uid ? `"${p.meta.name}" is in your Trash. Restore it from the projects page to open it.` : `"${p.meta.name}" was deleted by its owner.`, 7000);
      location.hash = '#/';
      return;
    }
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
    if (shareOnOpen === pid) { shareOnOpen = null; $('#btn-share').click(); }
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
        else if (d.binary) p.files.set(fid, { fid, name: d.name, binary: true, data: d.data, size: d.size, mime: d.mime, hash: d.hash, largeText: d.largeText, fig: d.fig, loaded: true, destroy() {} });
        else p.files.set(fid, startFileSync(p, fid, d.name));
      } else {
        ex.name = d.name;
        if (d.binary) ex.fig = d.fig;
        if (d.binary && (d.hash !== ex.hash || d.size !== ex.size || !d.hash)) {
          Object.assign(ex, { data: d.data, size: d.size, mime: d.mime, hash: d.hash, largeText: d.largeText, bytes: null, _hash: null });
          if (p.active === fid) selectFile(fid, true);
        }
      }
    }
    watchFigures();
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
    tellGallery();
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
  touchProject(p, true);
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

// "Last modified" on the projects page: written on the first edit, then at most every 5 minutes, and when you leave.
const TOUCH_MS = 5 * 60_000;
function touchProject(p, leaving = false) {
  if (p.readOnly) return;
  const now = Date.now();
  if (!leaving) p.unstamped = now; // time of the latest edit that isn't recorded yet
  if (!p.unstamped || (!leaving && now - (p.touched || 0) < TOUCH_MS)) return;
  // a teammate may have edited after my last change
  if (!leaving || !p.meta?.updated || tsMs(p.meta.updated) < p.unstamped) {
    updateDoc(projDoc(p.pid), { updated: leaving ? new Date(p.unstamped) : serverTimestamp(), updatedBy: myEmail() }).catch(() => {});
  }
  p.unstamped = 0;
  p.touched = now;
}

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
    SAVE.dirty.delete(F);
    const r = doc(col);
    F.seen.add(r.id);
    SAVE.inflight++;
    SAVE.since ||= Date.now();
    renderSave();
    touchProject(p);
    setDoc(r, { u: Bytes.fromUint8Array(u), t: serverTimestamp() })
      .then(() => { if (SAVE.errorFile === F) { SAVE.error = null; SAVE.errorFile = null; } })
      .catch((e) => {
        F.seen.delete(r.id);
        SAVE.error = niceError(e);
        SAVE.errorFile = F;
        if (e?.code !== 'permission-denied' && P?.files.get(fid) === F) {
          // keep the edit and try again (e.g. the daily quota ran out or the network failed)
          pending.unshift(u);
          SAVE.dirty.add(F);
          clearTimeout(timer);
          timer = setTimeout(flush, 30_000);
        }
      })
      .finally(() => { SAVE.inflight--; if (!SAVE.inflight) SAVE.since = 0; renderSave(); });
    maybeCompact();
    maybeAutoVersion();
  };
  F.flush = flush;
  ydoc.on('update', (u, origin) => {
    if (origin === 'remote') return;
    pending.push(u);
    SAVE.dirty.add(F);
    renderSave();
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
      ${kind === 'image' || kind === 'pdf' ? '<button id="bin-comments">Comments</button>' : ''}
      <a class="btn" href="${url}" download="${esc(F.name.split('/').pop())}">Download</a></div>
      <div id="bin-newer" class="bin-newer"></div>
      ${preview}
      ${kind === 'image' || kind === 'pdf' ? `<p class="muted small">Use it in LaTeX with <code>\\includegraphics[width=\\linewidth]{${esc(F.name)}}</code></p>` : ''}
    </div>`;
  $('#bin-comments')?.addEventListener('click', () => openPanel('comments'));
  showNewer();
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
        latexFolding,
        EditorState.languageData.of(() => LATEX_COMPLETE),
        EditorView.lineWrapping,
        themeComp.of(themeExt()),
        fontComp.of(fontExt()),
        spellComp.of(spellExt()),
        roComp.of(roExt()),
        marksField,
        errField,
        mathPreview({ enabled: () => settings.mathPreview, macros: editorMacros }),
        errGutter,
        trackFilter,
        yCollab(F.ytext, F.awareness, { undoManager }),
        EditorView.updateListener.of((u) => {
          for (const tr of u.transactions) for (const e of tr.effects) if (e.is(trackEffect)) recordTracked(F, e.value);
          if (u.docChanged && u.transactions.some((t) => t.isUserEvent('input') || t.isUserEvent('delete'))) scheduleAuto();
          if (u.selectionSet || u.docChanged) { updateStatus(); markOutline(); }
          if (u.docChanged) scheduleOutline();
        }),
        EditorView.domEventHandlers({
          paste: (e, view) => pasteImages([...(e.clipboardData?.files || [])], view, null, e),
          drop: (e, view) => pasteImages([...(e.dataTransfer?.files || [])], view, view.posAtCoords({ x: e.clientX, y: e.clientY }), e),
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
  showErrMarks();
  updateStatus();
  if (!p.readOnly) p.view.focus();
}

// What happened in the last compile: rows for the details card, notes (warnings and tips), and the same as sentences
function compileFacts(t) {
  const secs = (rule) => (t.steps || []).filter((x) => x.rule === rule).map((x) => `${x.s} s`);
  const times = (n) => (n === 1 ? 'once' : `${n} times`);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const size = (b) => (b < 1048576 ? `${Math.ceil(b / 1024)} KB` : `${(b / 1048576).toFixed(1)} MB`);
  const rows = [];
  const notes = [];
  const lines = [];
  const note = (tone, text) => { notes.push({ tone, text }); lines.push(text); };
  if (useLocal() && !t.local) note('warn', `This was compiled on the server, because the browser could not reach the compiler on this computer${t.fellBack ? ` (${t.fellBack})` : ''}. On your computer it is usually several times faster.`);
  lines.push(`Total ${t.total} s: preparing and uploading ${t.upload} s, LaTeX ${t.tex} s, downloading the PDF ${t.pdf} s.`);
  if (t.runs != null) {
    const lx = secs('latex');
    const bib = [...secs('bibtex'), ...secs('biber')];
    const ran = t.runs === 0 ? '' : `${times(t.runs)}${lx.length === t.runs ? ` (${lx.join(' + ')})` : ''}`;
    const bibRan = t.bibRuns ? `${times(t.bibRuns)}${bib.length ? ` (${bib.join(' + ')})` : ''}` : '';
    rows.push(['LaTeX', t.runs === 0 ? 'Not needed: nothing changed' : `Ran ${ran}`]);
    if (bibRan) rows.push(['Bibliography', `Ran ${bibRan}`]);
    lines.push(t.runs === 0 ? 'Nothing changed, so LaTeX did not need to run.' : `LaTeX ran ${ran}${bibRan ? ` and the bibliography tool ${bibRan}` : ''}.`);
    if (t.runs > 1 && t.rerunBecause?.length) {
      rows.push(['Ran again for', t.rerunBecause.join(', ')]);
      lines.push(`It ran again because these changed: ${t.rerunBecause.join(', ')}.`);
    }
    if (t.runs >= 4) note('tip', 'If LaTeX runs this often on every compile, a package writes something new each time (e.g. the time); see the Logs tab.');
  }
  if (t.pages) {
    rows.push(['PDF', `${plural(t.pages, 'page')}, ${size(t.pdfBytes)}`]);
    lines.push(`PDF: ${plural(t.pages, 'page')}, ${size(t.pdfBytes)}.`);
    if (t.pdfBytes > 20 * 1048576) note('tip', 'A PDF this big takes a while to download and show; smaller pictures (e.g. JPG for photos) help.');
  }
  const im = t.images;
  if (im?.slow) {
    const n = (k) => plural(k, 'PNG image');
    const are = (k) => (k === 1 ? 'is' : 'are');
    if (im.why) {
      rows.push(['Pictures', `${n(im.slow)} slow for LaTeX, and they can't be sped up here: ${im.why}`]);
      lines.push(`Images: ${n(im.slow)} ${are(im.slow)} slow for LaTeX (transparency, palette or interlacing) and can't be sped up here: ${im.why}. Saving them as JPG, or PNG without transparency, makes compiles faster.`);
    } else if (im.preparing) {
      rows.push(['Pictures', `${n(im.preparing)} being prepared, so the next compiles are faster${im.fast ? ` (${im.fast} ready)` : ''}`]);
      lines.push(`Images: ${n(im.preparing)} ${are(im.preparing)} being prepared once in the background; the next compiles will be faster.${im.fast ? ` ${im.fast} already prepared.` : ''}`);
    } else {
      rows.push(['Pictures', `${n(im.fast)} loaded from a faster prepared copy`]);
      lines.push(`Images: ${n(im.fast)} loaded from a prepared copy (faster, same picture).`);
    }
  }
  if (t.cacheNote) {
    rows.push(['Preamble cache', t.cacheNote[0].toUpperCase() + t.cacheNote.slice(1)]);
    lines.push(`Preamble cache: ${t.cacheNote}.`);
  }
  if (t.draftNote) {
    rows.push(['Fast preview', `Not used: ${t.draftNote}`]);
    lines.push(`Fast preview could not be used: ${t.draftNote}.`);
  } else if (t.draft) {
    rows.push(['Fast preview', 'On: pictures are shown as boxes']);
    lines.push('Fast preview is on: pictures are shown as boxes of the same size. Download PDF always includes them.');
  } else if (Number(t.tex) > 5 && t.runs && fastOk()) note('tip', 'Tip: Fast preview (above the PDF) shows pictures as boxes while you edit. With many pictures, compiling is then usually several times faster.');
  return { rows, notes, lines };
}
const compileDetails = (t) => compileFacts(t).lines.join('\n');
function compileHeadline(t) {
  // text: for the details card; chip: the short form for the status bar
  if (useLocal() && !t.local) return { tone: 'warn', icon: 'warning', text: 'Compiled on the server', chip: `On server · ${t.total} s` };
  if (t.status === 'failure') return { tone: 'err', icon: 'error', text: 'Compile failed', chip: `Failed · ${t.total} s` };
  if (t.status === 'errors') return { tone: 'warn', icon: 'warning', text: 'Compiled with errors', chip: `With errors · ${t.total} s` };
  if (t.runs === 0) return { tone: 'ok', icon: 'check-circle', text: 'Up to date', chip: `Up to date · ${t.total} s` };
  return { tone: 'ok', icon: 'check-circle', text: 'Compiled', chip: `Compiled in ${t.total} s` };
}
// the details card above the status bar
function openCompilePop(anchor) {
  const t = P?.lastTiming;
  const pop = $('#compile-pop');
  if (!t || !anchor) return;
  const h = compileHeadline(t);
  const f = compileFacts(t);
  const parts = [['Upload', +t.upload], ['LaTeX', +t.tex], ['PDF', +t.pdf]];
  const sum = parts.reduce((x, [, v]) => x + v, 0) || 1;
  pop.innerHTML = `
    <div class="cp-head">
      <span class="cp-ic ${h.tone}">${ic(h.icon)}</span>
      <div class="cp-title"><b>${h.text}</b><span class="muted small">${t.local ? 'on this computer' : compilerUrl() ? 'on the compile server' : 'with the public compiler'}${t.draft ? ' · Fast preview' : ''}</span></div>
      <span class="cp-time">${t.total}<small> s</small></span>
      <button class="icon ghost cp-close" title="Close">${ic('x')}</button>
    </div>
    <div class="cp-bar" aria-hidden="true">${parts.map(([k, v], i) => `<i class="cp-s${i}" style="flex-grow:${Math.max(v / sum, 0.01)}"></i>`).join('')}</div>
    <div class="cp-legend small">${parts.map(([k, v], i) => `<span><i class="cp-s${i}"></i>${k} ${v.toFixed(1)} s</span>`).join('')}</div>
    <dl class="cp-rows">${f.rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    ${f.notes.map((n) => `<p class="cp-note ${n.tone}">${ic(n.tone === 'warn' ? 'warning' : 'zap')}<span>${esc(n.text)}</span></p>`).join('')}`;
  pop.classList.remove('hidden');
  const r = anchor.getBoundingClientRect();
  const w = Math.min(400, innerWidth - 16);
  pop.style.width = `${w}px`;
  pop.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
  pop.style.bottom = `${Math.max(8, innerHeight - r.top + 8)}px`;
  pop.querySelector('.cp-close').onclick = closeCompilePop;
}
function closeCompilePop() { $('#compile-pop').classList.add('hidden'); }
const compilePopOpen = () => !$('#compile-pop').classList.contains('hidden');
document.addEventListener('mousedown', (e) => { if (compilePopOpen() && !e.target.closest('#compile-pop, .compile-info')) closeCompilePop(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && compilePopOpen()) closeCompilePop(); });
// Fast preview: needs our own compiler (on this computer or a server)
const fastOk = () => useLocal() || !!compilerUrl();
function updateFastBtn() {
  const b = $('#btn-fast');
  b.classList.toggle('hidden', !fastOk());
  b.setAttribute('aria-pressed', String(!!settings.fast));
}
function setFast(on) {
  settings.fast = on;
  saveSettings();
  updateFastBtn();
  toast(settings.fast ? 'Fast preview on: pictures are shown as boxes while you edit, so compiling is much faster. Download PDF always includes the pictures.' : 'Fast preview off: the preview shows the pictures again.', 6000);
  if (P?.panel === 'settings' && $('#set-fast')) $('#set-fast').checked = !!settings.fast;
  if (P) compile();
}
$('#btn-fast').onclick = () => setFast(!settings.fast);
function updateStatus() {
  updateFastBtn();
  if (!P) return;
  const bits = [];
  if (P.view) {
    const pos = P.view.state.selection.main.head;
    const line = P.view.state.doc.lineAt(pos);
    bits.push(`<span class="sb-item sb-pos">Line ${line.number}, Col ${pos - line.from + 1}</span>`);
  }
  // last compile: right after the position, so it isn't cut off when the editor is narrow; click for details, hover for a summary
  const lt = (useLocal() || compilerUrl()) ? P.lastTiming : null;
  if (lt) {
    const h = compileHeadline(lt);
    const label = h.chip;
    const extra = lt.draft ? '<span class="sb-extra"> · Fast preview</span>' : lt.runs >= 3 ? `<span class="sb-extra"> · <em class="warn-runs">LaTeX ran ${lt.runs}×</em></span>` : '';
    bits.push(`<button class="sb-chip compile-info ${h.tone}" aria-haspopup="dialog" title="${esc(compileDetails(lt))}">${ic(h.icon)}<span>${label}${extra}</span></button>`);
  }
  if (P.readOnly) bits.push('<span class="pill">Read-only</span>');
  if (P.meta?.track) bits.push('<span class="pill track">Track changes on</span>');
  const target = P.files.size ? (() => {
    const A = P.files.get(P.active);
    if (P.view && A && A.fid !== P.meta?.mainFile && /\.tex$/i.test(A.name) && hasDocclass(P.view.state.doc.sliceString(0, 30000))) return A;
    return P.files.get(P.meta?.mainFile);
  })() : null;
  if (useLocal() || compilerUrl()) {
    bits.push(`<button class="sb-chip plain" id="compiler-switch" title="${useLocal() ? 'Compiling on this computer. Click to compile on the server instead.' : 'Compiling on the compile server. Click to compile on this computer instead (faster, needs the local compiler running).'}">${ic(useLocal() ? 'monitor' : 'server')}<span>${useLocal() ? 'This computer' : 'Own server'}</span></button>`);
  }
  if (target) bits.push(`<span class="sb-item sb-target" title="The open file is compiled when it has its own \\documentclass; otherwise the main file is.">${ic('file-text')}<span>Compiles ${esc(target.name)}</span></span>`);
  $('#sync-to-pdf').classList.toggle('hidden', !(useLocal() || compilerUrl()) || !P.view);
  $('#statusbar').innerHTML = bits.join('<i class="sb-sep" aria-hidden="true"></i>');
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

// ---------- Save status ----------
// Edits are stored in this browser first (Firestore's offline cache) and then uploaded.
const SAVE = { dirty: new Set(), inflight: 0, since: 0, error: null, errorFile: null };
function renderSave() {
  const el = $('#save-state');
  if (!el) return;
  const busy = SAVE.dirty.size > 0 || SAVE.inflight > 0;
  let cls = 'ok', icon = 'check', text = 'Saved', title = 'All changes are saved to the cloud.';
  if (SAVE.error && busy) { cls = 'err'; icon = 'error'; text = 'Not saved'; title = `${SAVE.error} Your changes are kept in this browser and will be retried. Don't clear your browser data.`; }
  else if (busy && !navigator.onLine) { cls = 'warn'; icon = 'warning'; text = 'Offline'; title = 'You are offline. Changes are kept in this browser and upload automatically when you are back online.'; }
  else if (SAVE.inflight && SAVE.since && Date.now() - SAVE.since > 8000) { cls = 'warn'; icon = 'warning'; text = 'Waiting to sync…'; title = 'The connection is slow or interrupted. Changes are kept in this browser and will upload automatically.'; }
  else if (busy) { cls = 'busy'; icon = null; text = 'Saving…'; title = 'Uploading your latest changes.'; }
  el.className = `save-state ${cls}`;
  el.title = title;
  el.innerHTML = `${icon ? ic(icon) : '<span class="spin-dot"></span>'}<span class="lbl"> ${text}</span>`;
}
setInterval(renderSave, 2000);
window.addEventListener('online', renderSave);
window.addEventListener('offline', renderSave);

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
  scheduleOutline();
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
        <span class="fname" title="${F.fid === mainFid ? `${esc(F.name)} (main file: the one that is compiled)` : esc(F.name)}">${F.fid === mainFid ? ic('star', 'fill star ftype') : icon} ${esc(base)}</span>
        ${!ro && newerThan(F.fig, mine.list) ? `<button data-act="newer" class="newer" title="There is a newer version in your figures. Click to use it.">${ic('reset')}</button>` : ''}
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
    if (act === 'newer') {
      await useNewer(F);
    } else if (act === 'main') {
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

// Paste or drop images into the editor: upload them to figures/ and insert a figure block
function pasteImages(files, view, pos, e) {
  const imgs = files.filter((f) => /^image\/(png|jpe?g|gif|webp|svg\+xml)$/.test(f.type) || f.type === 'application/pdf');
  if (!imgs.length || !P || P.readOnly) return false;
  e.preventDefault();
  e.stopPropagation();
  const taken = new Set([...P.files.values()].map((F) => F.name));
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const list = imgs.map((file, i) => {
    const extn = file.type === 'application/pdf' ? 'pdf' : file.type === 'image/svg+xml' ? 'svg' : file.type.split('/')[1].replace('jpeg', 'jpg');
    let base = file.name && file.name !== 'image.png' ? cleanPath(file.name.replace(/\.[^.]+$/, '')).replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') : '';
    if (!base) base = `pasted-${stamp}${imgs.length > 1 ? `-${i + 1}` : ''}`;
    let name = `figures/${base}.${extn}`;
    for (let n = 2; taken.has(name); n++) name = `figures/${base}-${n}.${extn}`;
    taken.add(name);
    return { file: new File([file], name.slice(8), { type: file.type }), path: name.slice(8), name, label: base.toLowerCase() };
  });
  const at = pos ?? view.state.selection.main.head;
  const line = view.state.doc.lineAt(at);
  const insertAt = line.text.trim() ? line.to : line.from;
  const block = list.map((x) => `\\begin{figure}[htbp]\n  \\centering\n  \\includegraphics[width=0.8\\linewidth]{${x.name}}\n  \\caption{}\n  \\label{fig:${x.label}}\n\\end{figure}`).join('\n');
  const text = `${line.text.trim() ? '\n' : ''}${block}\n`;
  const capPos = insertAt + text.indexOf('\\caption{') + 9;
  view.dispatch({ changes: { from: insertAt, insert: text }, selection: { anchor: capPos }, scrollIntoView: true, userEvent: 'input.paste' });
  uploadFiles(list.map(({ file, path }) => ({ file, path })), 'figures');
  const main = P.files.get(P.meta?.mainFile);
  if (main?.ytext && !/\\usepackage(\[[^\]]*\])?\{[^}]*graphicx/.test(main.ytext.toString())) toast('Tip: add \\usepackage{graphicx} to your main file to show images.', 6000);
  return true;
}

// ---------- Project actions ----------
$('#proj-name').onclick = async () => {
  if (!P?.meta || P.readOnly) return;
  const n = prompt('Rename project', P.meta.name)?.trim();
  if (n && n !== P.meta.name) updateDoc(projDoc(P.pid), { name: n.slice(0, 200) }).catch((e) => toast(niceError(e)));
};

// all files of the open project as { path: bytes }
async function currentProjectFiles() {
  const files = {};
  for (const F of P.files.values()) {
    if (F.folder) continue;
    if (!F.loaded) throw new Error('Still loading files, try again in a second');
    files[F.name] = F.binary ? await getBytes(F) : new TextEncoder().encode(F.ytext.toString());
  }
  return files;
}
async function downloadZip() {
  if (!P) return;
  try {
    const files = await currentProjectFiles();
    downloadBlob(new Blob([zipSync(files, { level: 6 })], { type: 'application/zip' }), `${safeName(P.meta.name)}.zip`);
  } catch (e) { toast(e.message); }
}
// files of any project you are a member of, without opening it
async function readProjectFiles(pid) {
  const files = {};
  for (const d of (await getDocs(filesCol(pid))).docs) {
    const x = d.data();
    if (x.folder) continue;
    if (x.binary) {
      files[x.name] = await getBytes({ pid, fid: d.id, name: x.name, data: x.data, size: x.size, hash: x.hash });
    } else {
      const ydoc = new Y.Doc();
      for (const u of (await getDocs(updatesCol(pid, d.id))).docs) { try { Y.applyUpdate(ydoc, u.data().u.toUint8Array()); } catch { /* skip bad update */ } }
      files[x.name] = new TextEncoder().encode(ydoc.getText('t').toString());
      ydoc.destroy();
    }
  }
  return files;
}
$('#btn-backup-all').onclick = (e) => {
  const list = dashList.filter((p) => !p.trashed);
  if (!list.length) return toast('There are no projects to back up yet.');
  zipProjects(e.currentTarget, list, `TeXTogether-backup-${new Date().toISOString().slice(0, 10)}`);
};

// ---------- GitHub sync ----------
const ghToken = () => localStorage.getItem('tt-gh-token') || '';
function ghSettings() {
  const g = P.meta.github || {};
  return { repo: g.repo || '', branch: g.branch || 'main' };
}
async function saveGhSettings() {
  const repo = parseRepo($('#gh-repo').value);
  if ($('#gh-repo').value.trim() && !repo) return toast('Repository should look like owner/name or https://github.com/owner/name');
  const branch = $('#gh-branch').value.trim() || 'main';
  const tok = $('#gh-token').value.trim();
  if (tok) localStorage.setItem('tt-gh-token', tok);
  if (!P.readOnly && (repo !== ghSettings().repo || branch !== ghSettings().branch)) await updateDoc(projDoc(P.pid), { github: { repo: repo || '', branch } }).catch((e) => toast(niceError(e)));
  return { repo, branch, token: tok || ghToken() };
}
async function ghPush() {
  const cfg = await saveGhSettings();
  if (!cfg?.repo || !cfg.token) return toast('Enter the repository and your GitHub token first.');
  const message = prompt('Describe this version (commit message)', `Update from TeXTogether (${displayName(user)})`);
  if (message == null) return;
  const st = { set textContent(v) { const e = $('#gh-status'); if (e) e.textContent = v; }, set innerHTML(v) { const e = $('#gh-status'); if (e) e.innerHTML = v; } };
  try {
    st.textContent = 'Pushing…';
    const r = await pushToGitHub({ ...cfg, message: message || 'Update from TeXTogether', files: await currentProjectFiles(), onProgress: (m) => { st.textContent = m; } });
    st.innerHTML = r.changed || r.removed ? `Pushed: ${r.changed} changed, ${r.removed} removed. <a href="${esc(r.url)}" target="_blank" rel="noopener">View on GitHub</a>` : 'Nothing to push: GitHub already has this version.';
  } catch (e) { st.textContent = e.message; }
}
async function ghPull() {
  const cfg = await saveGhSettings();
  if (!cfg?.repo || !cfg.token) return toast('Enter the repository and your GitHub token first.');
  if (P.readOnly) return toast('Only editors can pull into the project.');
  if (!confirm(`Pull ${cfg.repo} (${cfg.branch}) into this project?\n\nFiles that exist in both are replaced with the GitHub version (you can restore old versions from History). Files only in this project are kept.`)) return;
  const st = { set textContent(v) { const e = $('#gh-status'); if (e) e.textContent = v; } };
  try {
    st.textContent = 'Pulling…';
    const files = await pullFromGitHub({ ...cfg, onProgress: (m) => { st.textContent = m; } });
    const dec = new TextDecoder();
    const list = [];
    for (const [path, bytes] of Object.entries(files)) {
      const F = [...P.files.values()].find((G) => G.name === path);
      if (F?.ytext && F.ytext.toString() === dec.decode(bytes)) continue;
      if (F?.binary && F.hash && F.hash === await sha256(bytes)) continue;
      list.push({ file: new File([bytes], path.split('/').pop()), path });
    }
    if (!list.length) { st.textContent = 'Already up to date.'; return; }
    await uploadFiles(list, '');
    st.textContent = `Pulled ${list.length} changed file(s) from GitHub.`;
  } catch (e) { st.textContent = e.message; }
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
  $('#btn-compile').classList.add('busy');
  const cEl = $('#compiling');
  cEl.textContent = 'Compiling…';
  cEl.classList.remove('hidden');
  const cStart = Date.now();
  const cTick = setInterval(() => { const n = Math.round((Date.now() - cStart) / 1000); cEl.dataset.secs = n >= 2 ? ` ${n} s` : ''; }, 1000);
  try {
    if (useLocal() || compilerUrl()) { await compileOnServer(mode); return; }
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
    $('#btn-compile').classList.remove('busy');
    clearInterval(cTick);
    cEl.dataset.secs = '';
    cEl.classList.add('hidden');
    if (compileAgain) { compileAgain = false; compile(); }
  }
}

// ---------- Own compile server (see server/) ----------
const compilerUrl = () => (localStorage.getItem('tt-compiler') ?? window.COMPILER_URL ?? '').trim().replace(/\/+$/, '');
// "Compile on this computer": the same compile server, run on your own computer (server/start-local); only compiling goes there
const localUrl = () => (localStorage.getItem('tt-local-url') || 'http://127.0.0.1:4790').trim().replace(/\/+$/, '');
const useLocal = () => !!settings.localCompile;
const LOCAL_DOWN = 'The compiler on this computer is not running. Start it (Settings, Compile on this computer, How to set it up), or turn that option off.';
// fetch, or XMLHttpRequest when the caller wants to know when the upload has finished (fetch can't tell)
function xhrFetch(url, { method = 'GET', body, headers = {} }, onUploaded) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open(method, url);
    for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
    x.upload.onload = onUploaded;
    x.onload = () => resolve({ ok: x.status >= 200 && x.status < 300, status: x.status, statusText: x.statusText, json: async () => JSON.parse(x.responseText) });
    x.onerror = () => reject(new TypeError('Failed to fetch'));
    x.send(body);
  });
}
async function serverFetch(pathname, opts = {}, base = compilerUrl()) {
  const token = await user.getIdToken();
  const { onUploaded, ...o } = opts;
  const req = { ...o, headers: { Authorization: `Bearer ${token}`, ...(o.headers || {}) } };
  let res;
  try {
    res = onUploaded ? await xhrFetch(`${base}${pathname}`, req, onUploaded) : await fetch(`${base}${pathname}`, req);
  } catch (e) {
    const err = new Error(base === localUrl() ? LOCAL_DOWN : `Cannot reach the compile server (${e.message})`);
    err.network = true;
    err.why = `${pathname}: ${e.message}`;
    throw err;
  }
  if (!res.ok && res.status !== 409) {
    const j = await res.json().catch(() => ({}));
    throw new Error(`${base === localUrl() ? 'Compiler on this computer' : 'Compile server'}: ${j.error || res.statusText || res.status}`);
  }
  return res;
}
async function compileOnServer(mode) {
  if (!useLocal()) return compileVia(compilerUrl(), mode);
  try {
    return await compileVia(localUrl(), mode);
  } catch (e) {
    if (!e.network || !compilerUrl()) throw e;
    // never silent: a fallback to the (much slower) server is shown every time, with the reason
    toast(`Could not reach the compiler on this computer (${e.why || e.message}), so this is being compiled on the server, which is much slower. Check that the compiler window is open, or turn off "Compile on this computer" in Settings.`, 9000);
    await compileVia(compilerUrl(), mode);
    if (P.lastTiming) { P.lastTiming.fellBack = e.why || e.message; updateStatus(); }
  }
}
async function compileVia(base, mode) {
  const t0 = performance.now();
  const files = [...P.files.values()].filter((F) => !F.folder);
  const main = compileTarget();
  if (!main || main.binary) throw new Error('Choose a main .tex file in Settings');
  P.compiledFid = main.fid;
  const enc8 = new TextEncoder();
  const entries = [];
  for (const F of files) {
    if (F.binary) entries.push({ F, path: F.name, hash: await hashOf(F) });
    else { const bytes = enc8.encode(F.ytext.toString()); entries.push({ F, path: F.name, hash: await sha256(bytes), bytes }); }
  }
  // fast preview (pictures as boxes) only for what is shown here; a downloaded PDF always has the pictures
  const manifest = { projectId: P.pid, main: main.name, engine: P.meta?.engine || 'pdflatex', draft: !!settings.fast && mode !== 'download', files: entries.map((e) => ({ path: e.path, hash: e.hash })) };
  let missing = (await (await serverFetch('/missing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hashes: [...new Set(entries.map((e) => e.hash))] }) }, base)).json()).missing;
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
    // sending to this computer is instant, and there is no "upload finished" signal for it, so say what it is really doing
    $('#compiling').textContent = sent.size && base !== localUrl() ? `Uploading ${sent.size} changed file${sent.size > 1 ? 's' : ''}…` : 'Compiling…';
    const res = await serverFetch('/compile', { method: 'POST', body: fd, headers: { 'X-Project-Id': P.pid },
      // only the remote server gets the upload-progress request; this computer's compiler gets a plain fetch (browsers are strict about pages talking to 127.0.0.1)
      ...(base === localUrl() ? {} : { onUploaded: () => { $('#compiling').textContent = 'Compiling…'; } }) }, base);
    if (res.status === 409) { missing = (await res.json()).missing; continue; }
    result = await res.json();
    break;
  }
  if (!result) throw new Error('Compile server could not get all files');
  P.compileMode = 'server';
  P.lastBuild = result.build;
  P.buildBase = base;
  const tDone = performance.now();
  setLog(result.log, result.status === 'failure');
  let tPdf = tDone;
  if (result.build) {
    $('#compiling').textContent = 'Loading the PDF…';
    const pdf = await (await fetch(`${base}/build/${result.build}.pdf`)).blob();
    tPdf = performance.now();
    if (mode === 'download') downloadBlob(pdf, `${safeName(P.meta.name)}.pdf`);
    else if (mode !== 'log') await showPdf(pdf);
    if (result.status === 'errors' && mode !== 'log') toast('Compiled with errors. See the Logs tab.', 4000);
  }
  const sec = (ms) => (Math.max(0, ms) / 1000).toFixed(1);
  const tex = result.ms || 0;
  P.lastTiming = { status: result.status, total: sec(tPdf - t0), tex: sec(tex), upload: sec(tDone - t0 - tex), pdf: sec(tPdf - tDone), cached: !!result.cachedPreamble, local: base === localUrl(),
    runs: result.runs, bibRuns: result.bibRuns || 0, rerunBecause: result.rerunBecause || [], cacheNote: result.cacheNote,
    steps: result.steps, pages: result.pages, pdfBytes: result.pdfBytes, images: result.images, draft: !!result.draft,
    // an older compiler program ignores the request (it doesn't answer "draft" at all)
    draftNote: result.draftNote || (manifest.draft && result.draft === undefined ? (base === localUrl()
      ? 'the compiler program on this computer is an older version. Download it again (Settings, Compile on this computer, How to set it up) and restart it'
      : 'the compile server is an older version and needs updating') : undefined) };
  if (P.lastTiming.draftNote && !compileVia.draftWarned) { compileVia.draftWarned = true; toast(`Fast preview could not be used: ${P.lastTiming.draftNote}.`, 9000); }
  updateStatus();
  if (compilePopOpen()) openCompilePop(document.querySelector('.compile-info'));
  if (mode === 'log') showPdfTab('log');
}

// SyncTeX: source → PDF (button) and PDF → source (double-click the PDF)
async function syncToPdf() {
  if (!P?.buildBase || !P?.view || !P.lastBuild) return toast('Compile first (needs your own compile server).');
  const F = P.files.get(P.active);
  const line = P.view.state.doc.lineAt(P.view.state.selection.main.head).number;
  try {
    const { boxes = [] } = await (await serverFetch('/synctex', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: P.pid, dir: 'view', file: F.name, line }) }, P.buildBase)).json();
    if (!boxes.length) return toast('No matching place in the PDF for this line.');
    showPdfTab('pdf');
    const b = boxes[0];
    const lh = Math.min(b.H || 12, 14); // highlight the line at the baseline, not the whole paragraph
    pdfView.highlight(b.page, b.h, b.v - lh, b.W, lh + 3);
  } catch (e) { toast(e.message); }
}
async function syncToSource(page, x, y) {
  if (!P?.buildBase || !P?.lastBuild) return;
  try {
    const r = await (await serverFetch('/synctex', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: P.pid, dir: 'edit', page, x, y }) }, P.buildBase)).json();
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
new ResizeObserver(([e]) => {
  const w = e.contentRect.width;
  const bar = $('.statusbar');
  bar.classList.toggle('sb-narrow', w < 700);
  bar.classList.toggle('sb-tiny', w < 560);
  bar.classList.toggle('sb-mini', w < 400);
}).observe($('.statusbar'));
$('#statusbar').addEventListener('click', (e) => {
  if (e.target.closest('#compiler-switch')) setLocalCompile(!useLocal());
  else if (e.target.closest('.compile-info') && P?.lastTiming) { if (compilePopOpen()) closeCompilePop(); else openCompilePop(e.target.closest('.compile-info')); }
});
async function localHealth() {
  try {
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(), 3000);
    const j = await (await fetch(`${localUrl()}/health`, { signal: ctl.signal })).json();
    return j.ok ? j : null;
  } catch { return null; }
}
async function setLocalCompile(on) {
  settings.localCompile = on;
  saveSettings();
  compileOnServer.warned = false;
  if (P) { P.lastBuild = null; P.buildBase = null; P.lastTiming = null; updateStatus(); }
  if (P?.panel === 'settings') renderPanel();
  if (!on) return toast(compilerUrl() ? 'Compiling on the server again.' : 'Compiling with the free public compiler again.');
  const h = await localHealth();
  if (h) toast(`Compiling on this computer${h.tex ? ` (${h.tex.replace(/^This is /, '')})` : ''}.`);
  else { toast(LOCAL_DOWN, 7000); openPanel('settings'); }
}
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
  if (!text) { $('#log-count').textContent = ''; P.logEntries = []; showErrMarks(); return; }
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
        <div class="log-msg">${esc(e.msg)}</div>${e.ctx ? `<code>${esc(e.ctx)}</code>` : ''}${explainError(e.msg) ? `<div class="log-help">${esc(explainError(e.msg))}</div>` : ''}</div>`;
    }).join('') || (failedCompile ? '' : emptyHtml('check-circle', 'No errors or warnings', 'The last compile went through cleanly.', 'ok'))}
    <details><summary>Raw log</summary><pre>${esc(text)}</pre></details>`;
  if (failedCompile) showPdfTab('log');
  showErrMarks();
}

// commands defined in the main file and the open file, so the equation preview knows them
let macroCache = { key: '', macros: {} };
function editorMacros() {
  const main = P?.files.get(P.meta?.mainFile);
  const cur = P?.files.get(P.active);
  const src = [main, cur !== main ? cur : null].filter((F) => F?.ytext).map((F) => F.ytext.toString()).join('\n');
  const pre = src.length > 200000 ? src.slice(0, 200000) : src;
  const key = `${pre.length}:${pre.slice(0, 2000)}`;
  if (macroCache.key !== key) macroCache = { key, macros: macrosFrom(pre) };
  return macroCache.macros;
}

// ---------- Errors and warnings from the last compile, marked in the editor ----------
const setErrMarks = StateEffect.define();
class ErrDot extends GutterMarker {
  constructor(items) { super(); this.items = items; }
  eq(o) { return o.items === this.items; }
  toDOM() {
    const err = this.items.some((x) => x.e.type === 'error');
    const el = document.createElement('span');
    el.className = `err-dot ${err ? 'error' : 'warning'}`;
    el.innerHTML = ic(err ? 'error' : 'warning');
    el.title = `${this.items.map(({ e }) => `${e.type === 'error' ? 'Error' : 'Warning'}: ${e.msg}${explainError(e.msg) ? `\n${explainError(e.msg)}` : ''}`).join('\n\n')}\n\nClick to see it in the log.`;
    el.onclick = () => showLogEntry(this.items[0].i);
    return el;
  }
}
const errField = StateField.define({
  create: () => ({ lines: Decoration.none, dots: RangeSet.empty }),
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setErrMarks)) return e.value;
    return tr.docChanged ? { lines: v.lines.map(tr.changes), dots: v.dots.map(tr.changes) } : v;
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.lines),
});
const errGutter = gutter({ class: 'cm-errs', markers: (view) => view.state.field(errField).dots });
// marks for the open file, from the last compile's log
function showErrMarks() {
  const view = P?.view;
  const F = P?.files.get(P.active);
  if (!view || !F?.ytext) return;
  const doc = view.state.doc;
  const byLine = new Map();
  (P.logEntries || []).forEach((e, i) => {
    if ((e.type !== 'error' && e.type !== 'warning') || !e.line || e.line > doc.lines || fileFromLog(e.file) !== F) return;
    if (!byLine.has(e.line)) byLine.set(e.line, []);
    byLine.get(e.line).push({ e, i });
  });
  const lines = [];
  const dots = [];
  for (const [n, items] of [...byLine].sort((a, b) => a[0] - b[0])) {
    const from = doc.line(n).from;
    lines.push(Decoration.line({ class: items.some((x) => x.e.type === 'error') ? 'cm-err-line' : 'cm-warn-line' }).range(from));
    dots.push(new ErrDot(items).range(from));
  }
  view.dispatch({ effects: setErrMarks.of({ lines: Decoration.set(lines), dots: RangeSet.of(dots) }) });
}
function showLogEntry(i) {
  if (isPhone()) setPane('pdf');
  showPdfTab('log');
  const it = $(`#logview .log-item[data-i="${i}"]`);
  if (!it) return;
  it.scrollIntoView({ block: 'center' });
  it.classList.remove('flash');
  void it.offsetWidth;
  it.classList.add('flash');
}
// ---------- Phone layout: one pane at a time ----------
const isPhone = () => matchMedia('(max-width: 760px)').matches;
function setPane(pane) {
  document.body.dataset.pane = pane;
  document.querySelectorAll('#mobile-nav button').forEach((b) => b.classList.toggle('on', b.dataset.pane === pane));
  if (pane === 'editor') P?.view?.requestMeasure();
}
setPane('editor');
$('#mobile-nav').onclick = (e) => { const b = e.target.closest('button[data-pane]'); if (b) setPane(b.dataset.pane); };
$('#file-list').addEventListener('click', (ev) => {
  const li = ev.target.closest('li[data-fid]');
  if (li && !ev.target.closest('[data-act]') && isPhone()) setPane('editor');
});
$('#btn-compile').addEventListener('click', () => { if (isPhone()) setPane('pdf'); });

// open a file and put the cursor on a line (select: highlight the whole line)
function goToLine(F, lineNo, select = true) {
  if (isPhone()) setPane('editor');
  selectFile(F.fid);
  let tries = 0;
  const go = () => {
    if (!P.view || P.active !== F.fid) { if (tries++ < 50) setTimeout(go, 100); return; }
    if (!lineNo) return;
    const line = P.view.state.doc.line(Math.max(1, Math.min(lineNo, P.view.state.doc.lines)));
    P.view.dispatch({ selection: select ? { anchor: line.from, head: line.to } : { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: 'start', yMargin: 40 }) });
    P.view.focus();
  };
  go();
}
$('#logview').onclick = (ev) => {
  const it = ev.target.closest('.log-item');
  if (!it || it.dataset.i == null) return;
  const e = P.logEntries[+it.dataset.i];
  const F = fileFromLog(e.file);
  if (F) goToLine(F, e.line);
};

// ---------- Outline ----------
// Sections of the compiled document, following \input / \include from the main file.
const OUTLINE_LEVEL = { part: 0, chapter: 1, section: 2, subsection: 3, subsubsection: 4, paragraph: 5, frametitle: 3 };
function findTexFile(name) {
  const n = name.trim().replace(/^\.\//, '');
  return [...P.files.values()].find((F) => !F.folder && !F.binary && F.ytext && (F.name === n || F.name === `${n}.tex`));
}
function buildOutline() {
  const root = compileTarget();
  const out = [];
  const seen = new Set();
  const walk = (F, depth) => {
    if (!F || seen.has(F.fid) || depth > 10 || !F.ytext) return;
    seen.add(F.fid);
    const lines = F.ytext.toString().split('\n');
    lines.forEach((raw, i) => {
      const line = raw.replace(/(^|[^\\])%.*$/, '$1');
      const re = /\\(part|chapter|section|subsection|subsubsection|paragraph|frametitle)\*?\s*(?:\[[^\]]*\])?\s*\{((?:[^{}]|\{[^{}]*\})*)\}|\\begin\{frame\}(?:\[[^\]]*\])?\{((?:[^{}]|\{[^{}]*\})*)\}|\\(input|include|subfile)\{([^}]+)\}/g;
      for (const m of line.matchAll(re)) {
        if (m[1]) out.push({ level: OUTLINE_LEVEL[m[1]], title: m[2].replace(/\\[A-Za-z]+\s*/g, '').replace(/[{}$]/g, '').trim() || '(untitled)', F, line: i + 1 });
        else if (m[3] != null) out.push({ level: 3, title: m[3].replace(/[{}$\\]/g, '').trim() || '(frame)', F, line: i + 1 });
        else walk(findTexFile(m[5]), depth + 1);
      }
    });
  };
  walk(root, 0);
  return out;
}
let outlineTimer = null;
function scheduleOutline() { clearTimeout(outlineTimer); outlineTimer = setTimeout(renderOutline, 400); }
function renderOutline() {
  if (!P || !$('#outline-list')) return;
  const items = buildOutline();
  P.outline = items;
  const min = Math.min(...items.map((x) => x.level));
  $('#outline-list').innerHTML = items.length
    ? items.map((x, i) => `<li data-i="${i}" style="--d:${x.level - min}" title="${esc(x.F.name)}, line ${x.line}">${esc(x.title)}</li>`).join('')
    : '<li class="muted small empty">No sections yet</li>';
  markOutline();
}
function markOutline() {
  if (!P?.outline || !P.view) return;
  const cur = P.view.state.doc.lineAt(P.view.state.selection.main.head).number;
  let best = -1;
  P.outline.forEach((x, i) => { if (x.F.fid === P.active && x.line <= cur) best = i; });
  document.querySelectorAll('#outline-list li').forEach((li) => li.classList.toggle('here', +li.dataset.i === best));
}
$('#outline-list').onclick = (e) => {
  const li = e.target.closest('li[data-i]');
  if (!li) return;
  const x = P.outline[+li.dataset.i];
  if (x) goToLine(x.F, x.line, false);
};
$('#outline-head').onclick = () => {
  const open = !document.querySelector('.outline').classList.toggle('closed');
  localStorage.setItem('tt-outline', open ? '1' : '0');
};
if (localStorage.getItem('tt-outline') === '0') document.querySelector('.outline')?.classList.add('closed');

// ---------- Layout like VS Code: resizable panes, hide the file tree or the PDF ----------
const LAYOUT0 = { filesW: 220, sideW: 320, pdfW: 0, outlineH: 0, noFiles: false, noPdf: false, filesClosed: false };
let layout = { ...LAYOUT0 };
try { Object.assign(layout, JSON.parse(localStorage.getItem('tt-layout') || '{}')); } catch {}
const ws = $('.workspace');
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
function applyLayout() {
  ws.style.setProperty('--files-w', `${layout.filesW}px`);
  ws.style.setProperty('--side-w', `${layout.sideW}px`);
  ws.style.setProperty('--pdf-w', `${layout.pdfW}px`);
  $('.pdf-col').classList.toggle('sized', layout.pdfW > 0);
  $('.files').style.setProperty('--outline-h', layout.outlineH ? `${layout.outlineH}px` : '35%');
  ws.classList.toggle('no-files', layout.noFiles);
  ws.classList.toggle('no-pdf', layout.noPdf);
  $('.files-sec').classList.toggle('closed', layout.filesClosed);
  $('#btn-toggle-files').classList.toggle('on', !layout.noFiles);
  $('#btn-toggle-pdf').classList.toggle('on', !layout.noPdf);
}
function saveLayout() {
  localStorage.setItem('tt-layout', JSON.stringify(layout));
  applyLayout();
}
applyLayout();
function toggleFiles(show = layout.noFiles) { layout.noFiles = !show; saveLayout(); }
function togglePdf(show = layout.noPdf) { layout.noPdf = !show; saveLayout(); }
function resetLayout() { layout = { ...LAYOUT0 }; saveLayout(); if (document.querySelector('.outline.closed')) $('#outline-head').click(); }
$('#btn-toggle-files').onclick = () => toggleFiles();
$('#btn-toggle-pdf').onclick = () => togglePdf();
$('#files-title').onclick = () => { layout.filesClosed = !layout.filesClosed; saveLayout(); };

// drag a divider; drag a side pane almost shut to hide it (and drag back to show it); double-click to reset
const visibleW = (el) => (el && el.offsetParent ? el.offsetWidth : 0);
ws.addEventListener('pointerdown', (e) => {
  const g = e.target.closest('.gutter, .gutter-h');
  if (!g || e.button !== 0) return;
  e.preventDefault();
  const kind = g.dataset.g;
  const files = $('.files'), side = $('#side'), pdf = $('.pdf-col');
  const start = { x: e.clientX, y: e.clientY, files: layout.noFiles ? 0 : files.offsetWidth, side: visibleW(side), pdf: layout.noPdf ? 0 : pdf.offsetWidth, outline: $('.outline').offsetHeight };
  const room = ws.clientWidth - 220; // the editor keeps at least this much
  const minPdf = start.pdf ? Math.min(start.pdf, 220) : 0; // the PDF gives way down to this width
  g.classList.add('drag');
  document.body.classList.add(kind === 'outline' ? 'resizing-h' : 'resizing');
  const move = (ev) => {
    const dx = ev.clientX - start.x;
    if (kind === 'files') {
      const w = start.files + dx;
      layout.noFiles = w < 90;
      if (layout.noFiles) layout.filesW = start.files || layout.filesW; // reopen at the old width
      else layout.filesW = clamp(w, 140, Math.max(140, room - start.side - minPdf));
    } else if (kind === 'pdf') {
      const w = start.pdf - dx;
      layout.noPdf = w < 140;
      if (layout.noPdf) layout.pdfW = start.pdf || layout.pdfW;
      else layout.pdfW = clamp(w, 220, Math.max(220, room - start.files - start.side));
    } else if (kind === 'side') {
      layout.sideW = clamp(start.side - dx, 240, Math.max(240, Math.min(900, room - start.files - minPdf)));
    } else if (kind === 'outline') {
      layout.outlineH = clamp(start.outline - (ev.clientY - start.y), 60, Math.max(60, files.clientHeight - 90));
    }
    applyLayout();
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    g.classList.remove('drag');
    document.body.classList.remove('resizing', 'resizing-h');
    saveLayout();
    P?.view?.requestMeasure();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
});
ws.addEventListener('dblclick', (e) => {
  const g = e.target.closest('.gutter, .gutter-h');
  if (!g) return;
  const k = { files: 'filesW', side: 'sideW', pdf: 'pdfW', outline: 'outlineH' }[g.dataset.g];
  layout[k] = LAYOUT0[k];
  saveLayout();
});

// ---------- Quick open (Ctrl+P): files, > commands, @ sections, : line ----------
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const modKey = (e) => (isMac ? e.metaKey : e.ctrlKey);
const KEY = (k) => (isMac ? k.replace('Ctrl+', '⌘').replace('Alt+', '⌥').replace('Shift+', '⇧') : k);
const pal = { items: [], sel: 0 };
function fuzzy(q, s) {
  // returns [score, matched indexes] or null; letters must appear in order
  if (!q) return [0, []];
  const lq = q.toLowerCase(), ls = s.toLowerCase();
  const sub = ls.indexOf(lq);
  if (sub >= 0) return [1000 - sub - s.length / 100, [...Array(q.length).keys()].map((i) => i + sub)];
  let score = 0, j = 0, prev = -2;
  const hit = [];
  for (let i = 0; i < ls.length && j < lq.length; i++) {
    if (ls[i] !== lq[j]) continue;
    score += i === prev + 1 ? 5 : /[\s/._-]/.test(s[i - 1] || ' ') ? 4 : 1;
    hit.push(i); prev = i; j++;
  }
  return j === lq.length ? [score - s.length / 100, hit] : null;
}
const mark = (s, hit) => [...s].map((c, i) => (hit.includes(i) ? `<b>${esc(c)}</b>` : esc(c))).join('');
function paletteCommands() {
  const ro = P.readOnly;
  return [
    { label: 'Compile', key: 'Ctrl+S', run: () => compile() },
    { label: useLocal() ? 'Compile on the server (turn off compiling on this computer)' : 'Compile on this computer (faster)', run: () => setLocalCompile(!useLocal()) },
    { label: 'Show or hide the file tree', key: 'Ctrl+B', run: () => toggleFiles() },
    { label: 'Show or hide the PDF', key: 'Ctrl+Alt+B', run: () => togglePdf() },
    { label: 'Show or hide the outline', run: () => { if (layout.noFiles) toggleFiles(true); $('#outline-head').click(); } },
    { label: 'Show only the outline (collapse the file list)', run: () => { layout.noFiles = false; layout.filesClosed = true; saveLayout(); if (document.querySelector('.outline.closed')) $('#outline-head').click(); } },
    { label: 'Focus on writing (hide files and PDF)', run: () => { layout.noFiles = true; layout.noPdf = true; saveLayout(); } },
    { label: 'Reset the layout', run: resetLayout },
    { label: 'Fold everything', key: 'Ctrl+Alt+[', run: () => P.view && foldAll(P.view) },
    { label: 'Unfold everything', key: 'Ctrl+Alt+]', run: () => P.view && unfoldAll(P.view) },
    ...(ro ? [] : [{ label: 'Insert a symbol…', run: () => setTimeout(openSymbols, 0) }]),
    ...(ro ? [] : [{ label: 'Insert a figure…', run: () => setTimeout(() => openInsert('figure'), 0) }, { label: 'Insert from my figures…', run: () => setTimeout(() => { openInsert('figure'); openMine(); }, 0) }, { label: 'Insert a table…', run: () => setTimeout(() => openInsert('table'), 0) }]),
    { label: 'Go to line…', key: 'Ctrl+G', run: () => setTimeout(() => openPalette(':'), 0) },
    { label: 'Go to section…', key: 'Ctrl+Shift+O', run: () => setTimeout(() => openPalette('@'), 0) },
    { label: 'Search in all files', key: 'Ctrl+Shift+F', run: () => openSearch() },
    { label: 'Comments', run: () => openPanel('comments') },
    { label: 'Track changes', run: () => openPanel('review') },
    { label: 'History', run: () => openPanel('history') },
    { label: 'Chat', run: () => openPanel('chat') },
    { label: 'Share', run: () => $('#btn-share').click() },
    { label: 'Settings', run: () => openPanel('settings') },
    { label: 'Word count', run: wordCount },
    { label: 'Check grammar', run: grammarCheck },
    { label: 'Download PDF', run: () => $('#btn-download').click() },
    { label: 'Download source (.zip)', run: downloadZip },
    { label: 'Show the compile log', run: () => { if (layout.noPdf) togglePdf(true); $('#tab-log').click(); } },
    ...(ro ? [] : [{ label: 'New file', run: () => newFile() }]),
    { label: 'Make a copy of this project', run: () => copyProject({ id: P.pid, ...P.meta }) },
  ];
}
function paletteItems(text) {
  const mode = text[0] === '>' ? 'cmd' : text[0] === '@' ? 'sec' : text[0] === ':' ? 'line' : 'file';
  const q = (mode === 'file' ? text : text.slice(1)).trim();
  if (mode === 'line') {
    const F = P.files.get(P.active);
    if (!P.view || !F?.ytext) return [{ empty: 'Open a text file first' }];
    const n = parseInt(q, 10);
    const total = P.view.state.doc.lines;
    if (!n) return [{ empty: `Type a line number, 1 to ${total}` }];
    return [{ label: `Go to line ${Math.min(n, total)}`, detail: F.name, run: () => goToLine(F, Math.min(n, total), false) }];
  }
  let list;
  if (mode === 'cmd') list = paletteCommands().map((c) => ({ ...c, key: c.key && KEY(c.key) }));
  else if (mode === 'sec') {
    list = (P.outline || []).map((x) => ({ label: `${' '.repeat(Math.max(0, x.level - 1))}${x.title}`, plain: x.title, detail: `${x.F.name}:${x.line}`, run: () => goToLine(x.F, x.line, false) }));
    if (!list.length) return [{ empty: 'No sections in this document' }];
  } else {
    const recent = P.tabs || [];
    list = [...P.files.values()].filter((F) => !F.folder).map((F) => {
      const parts = F.name.split('/');
      const r = recent.indexOf(F.fid);
      return { label: parts.pop(), detail: parts.join('/'), full: F.name, rank: r < 0 ? 999 : F.fid === P.active ? 500 : r, run: () => { if (isPhone()) setPane('editor'); selectFile(F.fid); } };
    });
    if (!q) list.sort((a, b) => a.rank - b.rank || a.full.localeCompare(b.full));
  }
  if (!q) return list;
  const out = [];
  for (const it of list) {
    const target = it.plain ?? (mode === 'file' ? it.full : it.label);
    const m = fuzzy(q, target);
    if (!m) continue;
    let html;
    if (mode === 'file') { // highlight in the file name part only
      const off = it.full.length - it.label.length;
      html = mark(it.label, m[1].filter((i) => i >= off).map((i) => i - off));
    } else if (it.plain != null) html = it.label.slice(0, it.label.length - it.plain.length) + mark(it.plain, m[1]);
    else html = mark(it.label, m[1]);
    out.push({ ...it, html, score: m[0] + (mode === 'file' && fuzzy(q, it.label) ? 50 : 0) });
  }
  out.sort((a, b) => b.score - a.score);
  return out.length ? out : [{ empty: mode === 'file' ? 'No matching files' : mode === 'cmd' ? 'No matching commands' : 'No matching sections' }];
}
function renderPalette() {
  const text = $('#palette-input').value;
  pal.items = paletteItems(text);
  pal.sel = clamp(pal.sel, 0, Math.max(0, pal.items.length - 1));
  $('#palette-input').placeholder = 'Go to a file…  (> commands · @ sections · : line)';
  $('#palette-list').innerHTML = pal.items.slice(0, 200).map((it, i) => (it.empty
    ? `<li class="empty">${esc(it.empty)}</li>`
    : `<li data-i="${i}" class="${i === pal.sel ? 'sel' : ''}" role="option"><span class="pl-label">${it.html ?? esc(it.label)}</span>${it.detail ? `<span class="pl-detail">${esc(it.detail)}</span>` : ''}${it.key ? `<span class="pl-key">${esc(it.key)}</span>` : ''}</li>`)).join('');
  $('#palette-list li.sel')?.scrollIntoView({ block: 'nearest' });
}
function openPalette(prefix = '') {
  if (!P || $('#view-editor').classList.contains('hidden')) return;
  $('#palette').classList.remove('hidden');
  const inp = $('#palette-input');
  inp.value = prefix;
  pal.sel = 0;
  renderPalette();
  inp.focus();
}
function closePalette(refocus = true) {
  if ($('#palette').classList.contains('hidden')) return;
  $('#palette').classList.add('hidden');
  if (refocus) P?.view?.focus();
}
function runPalette(i) {
  const it = pal.items[i];
  if (!it || it.empty) return;
  closePalette(false);
  it.run();
  if (!/Share|Settings|Comments|Chat|History|Track|New file|Check grammar|Go to/.test(it.label)) P?.view?.focus();
}
$('#palette-input').addEventListener('input', () => { pal.sel = 0; renderPalette(); });
$('#palette-input').addEventListener('keydown', (e) => {
  const n = pal.items.filter((x) => !x.empty).length;
  if (e.key === 'ArrowDown') { e.preventDefault(); pal.sel = n ? (pal.sel + 1) % n : 0; renderPalette(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); pal.sel = n ? (pal.sel - 1 + n) % n : 0; renderPalette(); }
  else if (e.key === 'Enter') { e.preventDefault(); runPalette(pal.sel); }
  else if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
});
$('#palette-input').addEventListener('blur', () => setTimeout(() => { if (!$('#palette').contains(document.activeElement)) closePalette(false); }, 150));
$('#palette-list').addEventListener('mousedown', (e) => e.preventDefault());
$('#palette-list').addEventListener('click', (e) => { const li = e.target.closest('li[data-i]'); if (li) runPalette(+li.dataset.i); });
$('#btn-palette').onclick = () => openPalette();

// ---------- Symbol palette: Greek letters, arrows, relations, operators, sets ----------
const sym = { group: 'all', sel: 0, list: [] };
function symbolsOpen() { return !$('#symbols').classList.contains('hidden'); }
function renderSymbols() {
  const q = $('#sym-q').value;
  let list = findSymbols(q);
  if (!q.trim() && sym.group !== 'all') list = list.filter((s) => s.group === SYMBOL_GROUPS.find((g) => g.id === sym.group)?.title);
  sym.list = list;
  sym.sel = clamp(sym.sel, 0, Math.max(0, list.length - 1));
  $('#sym-tabs').innerHTML = [{ id: 'all', title: 'All' }, ...SYMBOL_GROUPS].map((g) => `<button type="button" role="tab" data-g="${g.id}" class="${!q.trim() && g.id === sym.group ? 'on' : ''}">${esc(g.title)}</button>`).join('');
  $('#sym-grid').innerHTML = list.length
    ? list.map((s, i) => `<button type="button" class="sym${i === sym.sel ? ' sel' : ''}" data-i="${i}" title="${esc(s.cmd)}" aria-label="${esc(s.words.split(' ')[0])}"><span class="sym-ch">${esc(s.ch)}</span></button>`).join('')
    : '<p class="muted small sym-none">No symbol with that name. Try "alpha", "arrow" or "subset".</p>';
  symInfo();
  $('#sym-grid .sel')?.scrollIntoView({ block: 'nearest' });
}
function symInfo() {
  const cur = sym.list[sym.sel];
  $('#sym-info').innerHTML = cur ? `<code>${esc(cur.cmd)}</code><span class="muted">${esc(cur.group)}</span>` : '';
}
function openSymbols() {
  if (!P || $('#view-editor').classList.contains('hidden') || P.readOnly) return;
  if (!P.view) { toast('Open a text file first to insert a symbol.'); return; }
  $('#symbols').classList.remove('hidden');
  $('#btn-symbols').setAttribute('aria-expanded', 'true');
  sym.sel = 0;
  renderSymbols();
  $('#sym-q').focus();
}
function closeSymbols(refocus = true) {
  if (!symbolsOpen()) return;
  $('#symbols').classList.add('hidden');
  $('#btn-symbols').setAttribute('aria-expanded', 'false');
  if (refocus) P?.view?.focus();
}
function insertSymbol(s) {
  const v = P?.view;
  if (!v || P.readOnly || !s) return;
  const { from, to } = v.state.selection.main;
  const inMath = !!mathAt(v.state.doc, from);
  const { text, cursor } = symbolInsert(s.cmd, inMath, v.state.doc.sliceString(to, to + 1));
  v.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + cursor }, scrollIntoView: true, userEvent: 'input' });
}
$('#btn-symbols').onclick = () => (symbolsOpen() ? closeSymbols() : openSymbols());
$('#sym-q').addEventListener('input', () => { sym.sel = 0; renderSymbols(); });
$('#sym-q').addEventListener('keydown', (e) => {
  const cols = Math.max(1, Math.floor($('#sym-grid').clientWidth / (($('#sym-grid .sym')?.offsetWidth || 40) + 4)));
  const mv = (d) => { e.preventDefault(); if (sym.list.length) { sym.sel = clamp(sym.sel + d, 0, sym.list.length - 1); renderSymbols(); } };
  if (e.key === 'ArrowRight') mv(1);
  else if (e.key === 'ArrowLeft') mv(-1);
  else if (e.key === 'ArrowDown') mv(cols);
  else if (e.key === 'ArrowUp') mv(-cols);
  else if (e.key === 'Enter') { e.preventDefault(); insertSymbol(sym.list[sym.sel]); }
  else if (e.key === 'Escape') { e.preventDefault(); closeSymbols(); }
});
$('#symbols').addEventListener('mousedown', (e) => { if (e.target !== $('#sym-q')) e.preventDefault(); });
$('#sym-tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-g]');
  if (!b) return;
  $('#sym-q').value = ''; sym.group = b.dataset.g; sym.sel = 0; renderSymbols();
});
$('#sym-grid').addEventListener('click', (e) => {
  const b = e.target.closest('[data-i]');
  if (b) { sym.sel = +b.dataset.i; insertSymbol(sym.list[sym.sel]); renderSymbols(); }
});
$('#sym-grid').addEventListener('mouseover', (e) => {
  const b = e.target.closest('[data-i]');
  if (b && +b.dataset.i !== sym.sel) { $('#sym-grid .sel')?.classList.remove('sel'); b.classList.add('sel'); sym.sel = +b.dataset.i; symInfo(); }
});
$('#sym-close').onclick = () => closeSymbols();
document.addEventListener('mousedown', (e) => { if (symbolsOpen() && !e.target.closest('#symbols, #btn-symbols')) closeSymbols(false); }, true);

// ---------- Insert figure / Insert table ----------
const ins = { kind: 'figure', cells: [], labelEdited: false };
const insDlg = () => $('#ins-dlg');
const pictures = () => [...P.files.values()].filter((F) => F.binary && !F.largeText && /\.(png|jpe?g|pdf)$/i.test(F.name)).sort((x, y) => x.name.localeCompare(y.name));
function openInsert(kind) {
  if (!P || P.readOnly || $('#view-editor').classList.contains('hidden')) return;
  if (!P.view) return toast('Open a text file first.');
  closeSymbols(false);
  ins.kind = kind; ins.labelEdited = false;
  $('#ins-title').textContent = kind === 'figure' ? 'Insert figure' : 'Insert table';
  $('#ins-figure').classList.toggle('hidden', kind !== 'figure');
  $('#ins-table').classList.toggle('hidden', kind !== 'table');
  $('#ins-caption').value = ''; $('#ins-label').value = '';
  if (kind === 'figure') {
    fillPictures();
  } else {
    $('#tb-rows').value = 3; $('#tb-cols').value = 3; $('#tb-head').checked = true;
    ins.cells = Array.from({ length: 3 }, () => Array(3).fill(''));
    renderCells();
  }
  syncLabel();
  insDlg().showModal();
  (kind === 'figure' ? $('#fig-pick') : $('#ins-table .tb-cell')).focus();
}
function fillPictures(select) {
  const list = pictures();
  $('#fig-pick').innerHTML = list.length ? list.map((F) => `<option value="${esc(F.name)}">${esc(F.name)}</option>`).join('') : '<option value="">No pictures in this project yet</option>';
  if (select && list.some((F) => F.name === select)) $('#fig-pick').value = select;
  $('#fig-none').classList.toggle('hidden', !!list.length);
  syncLabel();
}
function syncLabel() {
  if (ins.labelEdited) return;
  $('#ins-label').value = ins.kind === 'figure' ? labelFrom('fig', $('#fig-pick').value) : labelFrom('tab', $('#ins-caption').value);
}
function renderCells() {
  const rows = ins.cells.length, cols = ins.cells[0]?.length || 1;
  $('#tb-rows').value = rows; $('#tb-cols').value = cols;
  $('#tb-grid').innerHTML = `<tbody>${ins.cells.map((r, i) => `<tr>${r.map((v, j) => `<td><input class="tb-cell${i === 0 && $('#tb-head').checked ? ' head' : ''}" data-r="${i}" data-c="${j}" value="${esc(v)}" aria-label="Row ${i + 1}, column ${j + 1}" autocomplete="off" spellcheck="false"></td>`).join('')}</tr>`).join('')}</tbody>`;
}
function resizeCells() {
  const rows = clamp(parseInt($('#tb-rows').value, 10) || 1, 1, 30), cols = clamp(parseInt($('#tb-cols').value, 10) || 1, 1, 12);
  ins.cells = Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => ins.cells[i]?.[j] ?? ''));
  renderCells();
}
$('#tb-rows').addEventListener('change', resizeCells);
$('#tb-cols').addEventListener('change', resizeCells);
$('#tb-head').addEventListener('change', renderCells);
$('#tb-grid').addEventListener('input', (e) => { const c = e.target.closest('.tb-cell'); if (c) ins.cells[+c.dataset.r][+c.dataset.c] = c.value; });
$('#tb-grid').addEventListener('keydown', (e) => {
  const c = e.target.closest('.tb-cell');
  if (!c || e.key !== 'Enter') return;
  e.preventDefault();
  document.querySelector(`#tb-grid .tb-cell[data-r="${+c.dataset.r + (e.shiftKey ? -1 : 1)}"][data-c="${c.dataset.c}"]`)?.focus();
});
$('#tb-grid').addEventListener('paste', (e) => {
  const text = e.clipboardData?.getData('text/plain') || '';
  if (!/[\t\n]/.test(text.trim())) return; // one plain value: let the cell take it
  e.preventDefault();
  const rows = parseTsv(text.replace(/\n+$/, ''));
  const c = e.target.closest('.tb-cell');
  const r0 = c ? +c.dataset.r : 0, c0 = c ? +c.dataset.c : 0;
  const wholeSheet = ins.cells.every((r) => r.every((v) => v === ''));
  const R0 = wholeSheet ? 0 : r0, C0 = wholeSheet ? 0 : c0;
  const need = Math.min(30, R0 + rows.length), needC = Math.min(12, C0 + Math.max(...rows.map((r) => r.length)));
  const cols = Math.max(ins.cells[0].length, needC);
  while (ins.cells.length < need) ins.cells.push([]);
  ins.cells = ins.cells.map((r) => Array.from({ length: cols }, (_, j) => r[j] ?? ''));
  rows.forEach((r, i) => r.forEach((v, j) => { if (ins.cells[R0 + i] && R0 + i < 30 && C0 + j < 12) ins.cells[R0 + i][C0 + j] = v.trim(); }));
  renderCells();
  toast(`Pasted ${rows.length} row(s) of cells.`, 2500);
});
$('#fig-pick').addEventListener('change', syncLabel);
$('#ins-caption').addEventListener('input', syncLabel);
$('#ins-label').addEventListener('input', () => { ins.labelEdited = true; });
$('#fig-upload').onclick = () => $('#fig-file').click();
$('#fig-file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  if (!/\.(png|jpe?g|pdf)$/i.test(f.name)) return toast('Pick a PNG, JPG or PDF picture.');
  const folder = [...P.files.values()].some((F) => F.folder && F.name === 'figures') ? 'figures' : '';
  await uploadFiles([{ file: f, path: f.name }], folder);
  const name = cleanPath(folder ? `${folder}/${f.name}` : f.name);
  const t0 = Date.now();
  while (!pictures().some((F) => F.name === name) && Date.now() - t0 < 5000) await new Promise((r) => setTimeout(r, 150));
  fillPictures(name);
});
// ---------- From my figures: plots kept by figkeep on this computer ----------
// Asked only after the user has used the button once in this browser, so nobody else gets a question from the browser.
const mine = { list: null, timer: null, urls: new Map(), sent: '' };
const usesGallery = () => localStorage.getItem('tt-figures') === '1';
async function askGallery() {
  mine.list = await myFigures();
  if (mine.list) localStorage.setItem('tt-figures', '1');
  return mine.list;
}
async function openMine() {
  const none = $('#mine-none'), some = $('#mine-some');
  if (!$('#mine-dlg').open) $('#mine-dlg').showModal();
  const list = await askGallery();
  none.classList.toggle('hidden', !!list);
  $('#mine-again').classList.toggle('hidden', !!list);
  some.classList.toggle('hidden', !list);
  if (list) { $('#mine-search').value = ''; renderMine(); $('#mine-search').focus(); }
}
function renderMine() {
  const words = $('#mine-search').value.toLowerCase().split(/\s+/).filter(Boolean);
  const list = mine.list.filter((f) => words.every((w) => f.name.toLowerCase().includes(w)));
  const inside = new Map([...P.files.values()].filter((F) => F.fig).map((F) => [F.fig.id, F]));
  $('#mine-list').innerHTML = list.slice(0, 200).map((f) => {
    const F = inside.get(f.id);
    const note = !F ? '' : F.fig.v === f.version ? 'in this project' : 'newer than in this project';
    return `<button type="button" class="mine" data-id="${esc(f.id)}" title="${esc(f.name)}"><span class="mine-pic"></span><b>${esc(f.name)}</b><span class="muted small">${timeAgo(Date.parse(f.made))}${note ? `, ${note}` : ''}</span></button>`;
  }).join('') || `<p class="muted">${mine.list.length ? 'No figure has this name.' : 'Your gallery has no figures yet.'}</p>`;
  const seen = new IntersectionObserver((es) => es.forEach(async (e) => {
    if (!e.isIntersecting) return;
    seen.unobserve(e.target);
    const f = mine.list?.find((x) => x.id === e.target.dataset.id);
    if (!f?.show) return;
    try {
      if (!mine.urls.has(f.show)) mine.urls.set(f.show, await previewOf(f));
      const img = new Image(); img.alt = ''; img.src = mine.urls.get(f.show);
      e.target.querySelector('.mine-pic').replaceChildren(img);
    } catch { /* it stays blank */ }
  }), { root: $('#mine-list'), rootMargin: '300px' });
  $('#mine-list').querySelectorAll('.mine').forEach((b) => seen.observe(b));
}
/** Put a figure of the gallery into the project, or over the version that is there. Returns its name in the project. */
async function takeFigure(f, old) {
  const file = fileFor(f, old && ext(old.name));
  if (file.size > MAX_UPLOAD) throw new Error(`${f.name} is larger than ${MAX_UPLOAD / 1048576} MB`);
  let into = old && ext(old.name) === file.kind ? old : null;
  let name = into?.name;
  if (!into) {
    const folder = [...P.files.values()].some((F) => F.name === 'figures' || F.name.startsWith('figures/')) ? 'figures/' : '';
    name = `${folder}${plainName(f.name)}.${file.kind}`;
    const there = [...P.files.values()].find((F) => F.name === name);
    if (there && there.fig?.id !== f.id) {
      if (there.binary && confirm(`${name} is already in this project. Replace it with the figure from your gallery?`)) into = there;
      else for (let n = 2; nameTaken(name); n++) name = `${folder}${plainName(f.name)}-${n}.${file.kind}`;
    } else into = there;
  }
  const pid = P.pid;
  const bytes = await download(file);
  if (P?.pid !== pid) return null;
  await storeBinary(pid, into ? doc(filesCol(pid), into.fid) : doc(filesCol(pid)), name, bytes, { fig: { id: f.id, v: f.version, n: f.number } });
  return name;
}
async function useNewer(F) {
  await askGallery();
  const f = newerThan(F.fig, mine.list);
  if (!f) { toast(mine.list ? 'This is already the newest version.' : 'Your figure gallery is not running.'); return renderFiles(); }
  const name = await takeFigure(f, F);
  if (name) toast(`${name} is now version ${f.number}. ${settings.auto ? '' : 'Compile to see it in the PDF.'}`.trim(), 4000);
}
function showNewer() {
  const box = $('#bin-newer');
  if (!box) return;
  const F = P?.files.get(P.active);
  const f = newerThan(F?.fig, mine.list);
  box.innerHTML = !F?.fig ? '' : f ? `<span>Your gallery has version ${f.number}. This is version ${F.fig.n}.</span>${P.readOnly ? '' : '<button id="bin-take">Use the newer one</button>'}` : `<span class="muted small">Version ${F.fig.n} from a figure gallery</span>`;
  $('#bin-take')?.addEventListener('click', () => useNewer(F).catch((e) => toast(niceError(e))));
}
// look now and then whether a plot was made again; comments on the pictures go the other way
function watchFigures() {
  clearTimeout(mine.timer);
  if (!P || !usesGallery() || ![...P.files.values()].some((F) => F.fig)) return;
  const pid = P.pid;
  const look = async () => {
    if (P?.pid !== pid) return;
    if (!document.hidden) {
      const before = JSON.stringify(mine.list?.map((f) => f.version));
      await askGallery();
      if (P?.pid !== pid) return;
      if (before !== JSON.stringify(mine.list?.map((f) => f.version))) { renderFiles(); showNewer(); }
      tellGallery();
    }
    mine.timer = setTimeout(look, 20_000);
  };
  mine.timer = setTimeout(look, 300);
}
function tellGallery() {
  if (!P || !mine.list || !usesGallery()) return;
  const all = commentsForGallery([...P.files.values()], [...P.comments.values()], tsMs);
  const known = Object.fromEntries(Object.entries(all).filter(([id]) => mine.list.some((f) => f.id === id)));
  const now = JSON.stringify([P.pid, P.meta?.name, known]);
  if (!Object.keys(known).length || now === mine.sent) return;
  mine.sent = now;
  sendComments(P.pid, P.meta?.name || 'Project', known).catch(() => { mine.sent = ''; });
}
$('#fig-mine').onclick = () => openMine();
$('#mine-again').onclick = () => openMine();
$('#mine-close').onclick = () => $('#mine-dlg').close();
$('#mine-search').addEventListener('input', renderMine);
$('#mine-list').addEventListener('click', async (e) => {
  const b = e.target.closest('.mine');
  const f = b && mine.list?.find((x) => x.id === b.dataset.id);
  if (!f || b.disabled) return;
  b.disabled = true;
  try {
    const old = [...P.files.values()].find((F) => F.fig?.id === f.id);
    const name = old?.fig.v === f.version ? old.name : await takeFigure(f, old);
    if (!name) return;
    const t0 = Date.now();
    while (!pictures().some((F) => F.name === name) && Date.now() - t0 < 5000) await new Promise((r) => setTimeout(r, 100));
    $('#mine-dlg').close();
    fillPictures(name);
    watchFigures();
    if (old && old.fig.v !== f.version) toast(`${name} is now version ${f.number}.`, 3000);
  } catch (er) { toast(niceError(er)); }
  b.disabled = false;
});

// make sure the main file loads the package; add it after \documentclass when it is missing
function ensurePackage(name) {
  const main = P.files.get(P.meta?.mainFile);
  const yt = main?.ytext;
  if (!yt || hasPackage(yt.toString(), name)) return '';
  const at = packageSpot(yt.toString());
  if (at < 0) return ` Add \\usepackage{${name}} to your preamble.`;
  yt.doc.transact(() => yt.insert(at, `\n\\usepackage{${name}}`), 'insert');
  return ` Added \\usepackage{${name}} to ${main.name}.`;
}
$('#ins-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = P?.view;
  if (!v || P.readOnly) return;
  let block, note = '';
  if (ins.kind === 'figure') {
    const path = $('#fig-pick').value;
    if (!path) return toast('Upload or choose a picture first.');
    block = buildFigure({ path, width: $('#fig-width').value, caption: $('#ins-caption').value, label: $('#ins-label').value.trim() });
    note = ensurePackage('graphicx');
  } else {
    block = buildTable({ cells: ins.cells, header: $('#tb-head').checked, caption: $('#ins-caption').value, label: $('#ins-label').value.trim() });
    note = ensurePackage('booktabs');
  }
  insDlg().close();
  const { from, to } = v.state.selection.main;
  const pre = from > v.state.doc.lineAt(from).from ? '\n' : '';
  const text = `${pre}${block}\n`;
  v.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, scrollIntoView: true, userEvent: 'input' });
  v.focus();
  if (note) toast(note.trim(), 5000);
});
$('#ins-cancel').onclick = () => insDlg().close();
$('#btn-fig').onclick = () => openInsert('figure');
$('#btn-tab').onclick = () => openInsert('table');

// keyboard shortcuts (capture phase so they work inside the editor too)
document.addEventListener('keydown', (e) => {
  if (!P || $('#view-editor').classList.contains('hidden') || !modKey(e)) return;
  if (document.querySelector('dialog[open]')) return;
  const inEditor = !!e.target.closest?.('.cm-editor');
  const vimHere = settings.keys === 'vim' && inEditor && !isMac; // Ctrl+B/Ctrl+O are Vim keys
  let act = null;
  if (e.code === 'KeyB' && !e.shiftKey && !vimHere) act = e.altKey ? () => togglePdf() : () => toggleFiles();
  else if (e.code === 'KeyP' && !e.altKey) act = () => openPalette(e.shiftKey ? '>' : '');
  else if (e.code === 'KeyO' && e.shiftKey && !e.altKey) act = () => openPalette('@');
  else if (e.code === 'KeyF' && e.shiftKey && !e.altKey) act = () => openSearch();
  else if (e.code === 'KeyG' && !e.shiftKey && !e.altKey && !vimHere && P.view && inEditor) act = () => openPalette(':');
  if (!act) return;
  e.preventDefault();
  e.stopPropagation();
  act();
}, true);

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
$('#btn-find').onclick = () => (P?.panel === 'search' ? closePanel() : openSearch());
function openPanel(name) {
  if (!P) return;
  P.panel = name;
  $('#side').classList.remove('hidden');
  $('.gutter[data-g="side"]').classList.remove('hidden');
  document.querySelectorAll('[data-panel]').forEach((b) => b.classList.toggle('on', b.dataset.panel === name));
  if (name === 'chat') markChatSeen();
  renderPanel();
}
function closePanel() {
  if (P) P.panel = null;
  $('#side').classList.add('hidden');
  $('.gutter[data-g="side"]').classList.add('hidden');
  document.querySelectorAll('[data-panel]').forEach((b) => b.classList.remove('on'));
}
function markChatSeen() {
  P.chatSeen = Date.now();
  localStorage.setItem(`tt-chat-${P.pid}`, String(P.chatSeen));
  setBadge('chat', 0);
}

const PANEL_TITLES = { search: 'Search all files', comments: 'Comments', review: 'Track changes', history: 'History', chat: 'Chat', settings: 'Settings' };
function renderPanel() {
  if (!P?.panel) return;
  $('#side-title').textContent = PANEL_TITLES[P.panel];
  const body = $('#side-body');
  // keep what the user was typing (and status lines) across re-renders
  const sel = (el) => (el.id ? `#${el.id}` : el.classList.length && !el.dataset.cid ? `.${el.classList[0]}` : null);
  const drafts = [...body.querySelectorAll('textarea, input[type=text], input[type=password]')]
    .map((el) => ({ s: sel(el), val: el.value, focus: document.activeElement === el, a: el.selectionStart, b: el.selectionEnd })).filter((d) => d.s && (d.val || d.focus));
  const status = body.querySelector('#gh-status')?.innerHTML;
  ({ search: renderSearch, comments: renderComments, review: renderReview, history: renderHistory, chat: renderChat, settings: renderSettings })[P.panel](body);
  for (const d of drafts) {
    const el = body.querySelector(d.s);
    if (!el) continue;
    if (d.val) el.value = d.val;
    if (d.focus) { el.focus(); try { el.setSelectionRange(d.a, d.b); } catch {} }
  }
  if (status && body.querySelector('#gh-status')) body.querySelector('#gh-status').innerHTML = status;
}

// Search (and replace) in all text files of the project
const MAX_HITS = 500;
function openSearch() {
  const sel = P.view ? P.view.state.sliceDoc(P.view.state.selection.main.from, P.view.state.selection.main.to) : '';
  openPanel('search');
  const q = $('#find-q');
  if (sel && !sel.includes('\n') && sel.length < 200) { q.value = sel; runSearch(); }
  q.focus();
  q.select();
}
function searchRegex() {
  const q = $('#find-q')?.value || '';
  if (!q) return null;
  const flags = $('#find-case').checked ? 'g' : 'gi';
  const src = $('#find-re').checked ? q : escRe(q);
  try { return new RegExp($('#find-word').checked ? `\\b(?:${src})\\b` : src, `${flags}u`); } catch { return 'bad'; }
}
function findHits() {
  const re = searchRegex();
  if (!re || re === 'bad') return re;
  const out = [];
  let total = 0;
  const files = [...P.files.values()].filter((F) => F.ytext && F.loaded).sort((a, b) => a.name.localeCompare(b.name));
  for (const F of files) {
    const text = F.ytext.toString();
    const hits = [];
    for (const m of text.matchAll(re)) {
      if (!m[0]) continue;
      total++;
      if (total > MAX_HITS) break;
      hits.push({ from: m.index, to: m.index + m[0].length });
    }
    if (hits.length) out.push({ F, text, hits });
    if (total > MAX_HITS) break;
  }
  return { files: out, total: Math.min(total, MAX_HITS), more: total > MAX_HITS };
}
function renderSearch(body) {
  body.innerHTML = `
    <div class="find">
      <label class="search"><svg class="i"><use href="#i-search"/></svg><input id="find-q" type="text" placeholder="Search in all files" autocomplete="off" spellcheck="false"></label>
      <div class="find-opts">
        <label title="Match case"><input type="checkbox" id="find-case"> Aa</label>
        <label title="Whole words only"><input type="checkbox" id="find-word"> Whole word</label>
        <label title="Regular expression"><input type="checkbox" id="find-re"> .*</label>
      </div>
      ${P.readOnly ? '' : `<div class="find-rep"><input id="find-rep" type="text" placeholder="Replace with" autocomplete="off" spellcheck="false"><button id="find-rep-all">Replace all</button></div>`}
      <p id="find-sum" class="muted small"></p>
      <div id="find-list" class="find-list"></div>
    </div>`;
  let t = null;
  const later = () => { clearTimeout(t); t = setTimeout(runSearch, 150); };
  $('#find-q').oninput = later;
  $('#find-q').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#find-list .hit')?.click(); } };
  for (const id of ['#find-case', '#find-word', '#find-re']) $(id).onchange = runSearch;
  if ($('#find-rep-all')) $('#find-rep-all').onclick = replaceAll;
  $('#find-list').onclick = (ev) => {
    const h = ev.target.closest('.hit');
    if (!h) return;
    const F = P.files.get(h.dataset.fid);
    if (F) goToRange(F, +h.dataset.from, +h.dataset.to);
  };
  setTimeout(runSearch, 0);
}
function runSearch() {
  const list = $('#find-list');
  if (!list) return;
  const r = findHits();
  const sum = $('#find-sum');
  if (!r) { sum.textContent = 'Searches every text file in the project. Press Enter to open the first result.'; list.innerHTML = ''; return; }
  if (r === 'bad') { sum.textContent = 'That is not a valid regular expression.'; list.innerHTML = ''; return; }
  sum.textContent = r.total ? `${r.total}${r.more ? '+' : ''} result${r.total === 1 ? '' : 's'} in ${r.files.length} file${r.files.length === 1 ? '' : 's'}${r.more ? ` (showing the first ${MAX_HITS})` : ''}` : 'No results.';
  list.innerHTML = r.files.map(({ F, text, hits }) => `
    <div class="find-file"><b title="${esc(F.name)}">${esc(F.name)}</b><span class="badge">${hits.length}</span></div>
    ${hits.map((h) => {
      const ls = text.lastIndexOf('\n', h.from - 1) + 1;
      let le = text.indexOf('\n', h.to);
      if (le < 0) le = text.length;
      const line = text.slice(0, h.from).split('\n').length;
      const a = Math.max(ls, h.from - 40);
      const z = Math.min(le, h.to + 80);
      return `<button class="hit" data-fid="${F.fid}" data-from="${h.from}" data-to="${h.to}"><span class="ln">${line}</span><span class="txt">${a > ls ? '…' : ''}${esc(text.slice(a, h.from))}<mark>${esc(text.slice(h.from, h.to))}</mark>${esc(text.slice(h.to, z))}</span></button>`;
    }).join('')}`).join('');
}
async function replaceAll() {
  const r = findHits();
  if (!r || r === 'bad' || !r.total) return toast('Nothing to replace.');
  if (P.meta?.track) return toast('Track changes is on. Replace in the open file instead (Ctrl+F), so each change is tracked.', 7000);
  if (r.more) return toast(`More than ${MAX_HITS} matches. Narrow the search first.`);
  const rep = $('#find-rep').value;
  const re = searchRegex();
  if (!confirm(`Replace ${r.total} match${r.total === 1 ? '' : 'es'} in ${r.files.length} file${r.files.length === 1 ? '' : 's'}?\n\nA version of each file is saved first, so you can go back from History.`)) return;
  for (const { F, text, hits } of r.files) {
    if (F.ytext.toString() !== text) continue; // changed meanwhile: skip, the list is refreshed below
    try { await saveVersion(F, 'Before replace all'); } catch { /* still replace */ }
    F.ydoc.transact(() => {
      for (const h of [...hits].reverse()) {
        const found = text.slice(h.from, h.to);
        const by = $('#find-re').checked ? found.replace(new RegExp(re.source, re.flags.replace('g', '')), rep) : rep;
        F.ytext.delete(h.from, h.to - h.from);
        if (by) F.ytext.insert(h.from, by);
      }
    });
  }
  toast(`Replaced ${r.total} match${r.total === 1 ? '' : 'es'}.`);
  runSearch();
}
// open a file and select a range in it
function goToRange(F, from, to) {
  if (isPhone()) setPane('editor');
  selectFile(F.fid);
  let tries = 0;
  const go = () => {
    if (!P.view || P.active !== F.fid) { if (tries++ < 50) setTimeout(go, 100); return; }
    const n = P.view.state.doc.length;
    P.view.dispatch({ selection: { anchor: Math.min(from, n), head: Math.min(to, n) }, effects: EditorView.scrollIntoView(Math.min(from, n), { y: 'center' }) });
    P.view.focus();
  };
  go();
}

// Comments
function renderComments(body) {
  const F = P.files.get(P.active);
  const list = [...P.comments.values()].sort((a, b) => tsMs(a.ts) - tsMs(b.ts));
  const here = list.filter((c) => c.fid === P.active);
  const picture = F?.binary && !F.largeText && isImageName(F.name);
  const elsewhere = list.filter((c) => c.fid !== P.active && !c.resolved);
  const showResolved = P.showResolved;
  const card = (c) => `
    <div class="cmt ${c.resolved ? 'resolved' : ''} ${c.id === P.activeComment ? 'active' : ''}" data-cid="${c.id}">
      <div class="cmt-head"><span class="dot" style="background:${esc(c.color)}"></span><b>${esc(c.name)}</b><span class="muted small">${timeAgo(tsMs(c.ts))}</span></div>
      ${c.pic && picture && c.pic !== F.hash ? '<div class="muted small">About an earlier version of this picture</div>' : ''}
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
      <textarea class="cmt-input" rows="3" placeholder="Select text in the editor, then write a comment. Type @ to mention someone."></textarea>
      <div class="row end"><button class="primary" id="cmt-add">Comment on selection</button></div>
    </div>` : ''}
    ${picture && P.canComment ? `<div class="new-cmt">
      <textarea class="cmt-input" rows="3" placeholder="Write a comment about this picture. Type @ to mention someone."></textarea>
      <div class="row end"><button class="primary" id="cmt-add">Comment on this picture</button></div>
    </div>` : ''}
    ${here.filter((c) => !c.resolved).map(card).join('') || emptyHtml('comment', 'No open comments in this file', P.canComment && !F?.binary ? 'Select some text in the editor, write above and press Comment on selection.' : '')}
    ${elsewhere.length ? `<p class="muted small">Open comments in other files: ${[...new Set(elsewhere.map((c) => P.files.get(c.fid)?.name).filter(Boolean))].map((n) => esc(n)).join(', ')}</p>` : ''}
    <label class="chk small toggle-row"><span>Show resolved comments</span><input type="checkbox" class="toggle" id="show-resolved" ${showResolved ? 'checked' : ''}></label>
    ${showResolved ? here.filter((c) => c.resolved).map(card).join('') : ''}`;
  $('#cmt-add')?.addEventListener('click', addComment);
  body.querySelectorAll('.cmt-input, .reply-input').forEach(mentionHelper);
  $('#show-resolved').onchange = (e) => { P.showResolved = e.target.checked; renderPanel(); };
  body.querySelectorAll('.reply-input').forEach((inp) => {
    inp.onkeydown = async (e) => {
      if (e.key !== 'Enter' || !inp.value.trim()) return;
      const text = inp.value.trim();
      inp.value = '';
      const ok = await updateDoc(doc(commentsCol(P.pid), inp.dataset.cid), { replies: arrayUnion({ text, by: user.uid, email: myEmail(), name: P.me.name, ts: Date.now() }) }).then(() => true, (er) => toast(niceError(er)));
      if (ok) notify(inp.dataset.cid, 'reply', text);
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
  if (F?.binary) {
    if (!text) return toast('Write your comment first.');
    try {
      const ref = doc(commentsCol(P.pid));
      await setDoc(ref, { fid: F.fid, pic: F.hash || '', ...(F.fig ? { fig: F.fig } : {}), text, by: user.uid, byEmail: myEmail(), name: P.me.name, color: P.me.color, ts: serverTimestamp(), resolved: false, replies: [] });
      $('#side-body .cmt-input').value = '';
      notify(ref.id, 'comment', text);
    } catch (e) { toast(niceError(e)); }
    return;
  }
  if (!P.view || !F?.ydoc) return;
  const sel = P.view.state.selection.main;
  if (sel.empty) return toast('First select the text you want to comment on.');
  if (!text) return toast('Write your comment first.');
  try {
    const ref = doc(commentsCol(P.pid));
    await setDoc(ref, {
      fid: F.fid, from: relEnc(F, sel.from, 0), to: relEnc(F, sel.to, -1), quote: P.view.state.sliceDoc(sel.from, sel.to).slice(0, 500),
      text, by: user.uid, byEmail: myEmail(), name: P.me.name, color: P.me.color, ts: serverTimestamp(), resolved: false, replies: [],
    });
    $('#side-body .cmt-input').value = '';
    notify(ref.id, 'comment', text);
  } catch (e) { toast(niceError(e)); }
}

// ---------- @mentions and email notifications ----------
// "@bob" or "@bob@iitb.ac.in" mentions a project member; the compile server emails mentioned people,
// and the comment's author when someone replies.
function mentionedEmails(text) {
  const out = new Set();
  for (const m of text.matchAll(/(^|[\s(])@([\w.+-]+(?:@[\w-]+(?:\.[\w-]+)+)?)/g)) {
    const t = m[2].toLowerCase().replace(/\.$/, '');
    const hit = P.meta.members.find((e) => e === t) || P.meta.members.find((e) => e.split('@')[0] === t);
    if (hit) out.add(hit);
  }
  return [...out];
}
async function notify(commentId, kind, text) {
  if (!compilerUrl()) return;
  const c = P.comments.get(commentId);
  const people = new Set(mentionedEmails(text));
  if (kind === 'reply' && c?.byEmail) people.add(c.byEmail);
  people.delete(myEmail());
  if (!people.size) return;
  try {
    const r = await (await serverFetch('/notify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: P.pid, commentId, kind, inviterName: displayName(user) }) })).json();
    if (r.sent?.length) toast(`Notified ${r.sent.join(', ')} by email`);
  } catch { /* email not set up on the server */ }
}
// suggestions while typing "@name" in a comment box
function mentionHelper(input) {
  const box = document.createElement('div');
  box.className = 'mention-box hidden';
  input.after(box);
  const update = () => {
    const before = input.value.slice(0, input.selectionStart);
    const m = before.match(/(?:^|[\s(])@([\w.+-]*)$/);
    const q = m ? m[1].toLowerCase() : null;
    const list = q == null ? [] : P.meta.members.filter((e) => e !== myEmail() && e.includes(q)).slice(0, 6);
    box.classList.toggle('hidden', !list.length);
    box.innerHTML = list.map((e) => `<button type="button" data-e="${esc(e)}">@${esc(e.split('@')[0])} <span class="muted">${esc(e)}</span></button>`).join('');
  };
  input.addEventListener('input', update);
  input.addEventListener('blur', () => setTimeout(() => box.classList.add('hidden'), 200));
  box.addEventListener('mousedown', (e) => {
    const b = e.target.closest('button[data-e]');
    if (!b) return;
    e.preventDefault();
    const email = b.dataset.e;
    const local = email.split('@')[0];
    const unique = P.meta.members.filter((x) => x.split('@')[0] === local).length === 1;
    const pos = input.selectionStart;
    const before = input.value.slice(0, pos).replace(/@([\w.+-]*)$/, `@${unique ? local : email} `);
    input.value = before + input.value.slice(pos);
    input.selectionStart = input.selectionEnd = before.length;
    box.classList.add('hidden');
    input.focus();
  });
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
    <label class="switch"><span><b>Track changes</b><br><span class="muted small">When on, everyone's edits become suggestions that can be accepted or rejected.</span></span>
      <input type="checkbox" class="toggle" id="track-toggle" ${P.meta.track ? 'checked' : ''} ${P.readOnly ? 'disabled' : ''}></label>
    ${list.length && !P.readOnly ? `<div class="row"><button id="acc-all">${ic('check')} Accept all</button><button id="rej-all">${ic('x')} Reject all</button></div>` : ''}
    ${list.map((ch) => `
      <div class="chg" data-chid="${ch.id}">
        <div class="cmt-head"><span class="dot" style="background:${esc(ch.color)}"></span><b>${esc(ch.name)}</b>
          <span class="muted small">${ch.type === 'ins' ? 'added' : 'deleted'} · ${esc(P.files.get(ch.fid)?.name || '')}</span></div>
        <div class="${ch.type === 'ins' ? 'ins-text' : 'del-text'}">${esc(textOf(ch).slice(0, 200)) || '<i class="muted">(empty)</i>'}</div>
        ${P.readOnly ? '' : `<div class="row small"><button data-ract="accept">${ic('check')} Accept</button><button data-ract="reject">${ic('x')} Reject</button></div>`}
      </div>`).join('') || emptyHtml('review', 'No pending changes', P.meta.track ? 'Edits made from now on show up here, to accept or reject.' : 'Turn on track changes to review edits before they are kept.')}`;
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
function renderHistory(body) {
  const tab = P.histTab || 'file';
  body.innerHTML = `<div class="hist-tabs" role="tablist"><button type="button" role="tab" data-t="file" class="${tab === 'file' ? 'on' : ''}">This file</button><button type="button" role="tab" data-t="project" class="${tab === 'project' ? 'on' : ''}">Whole project</button></div><div id="hist-body"></div>`;
  body.querySelector('.hist-tabs').onclick = (e) => {
    const b = e.target.closest('[data-t]');
    if (b && b.dataset.t !== tab) { P.histTab = b.dataset.t; renderPanel(); }
  };
  (tab === 'project' ? renderProjectHistory : renderFileHistory)(body.querySelector('#hist-body'));
}
async function renderFileHistory(body) {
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
    </div>`).join('') || emptyHtml('history', 'No versions yet', 'Save one to be able to compare with it or go back to it later.');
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
  $('#ver-legend').classList.remove('hidden');
  $('#ver-copy').classList.remove('hidden');
  $('#ver-restore').textContent = 'Restore this version';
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

// ---------- Whole-project versions ----------
// Stored with the existing per-file versions (so no new database rules are needed): every text file gets a version document
// with the same snapId; one of them (the "manifest", on the main file) also has snap: true and the list of files.
const textFilesNow = () => [...P.files.values()].filter((F) => !F.folder && !F.binary && F.ytext && F.loaded).sort((x, y) => x.name.localeCompare(y.name));
async function saveProjectVersion(label) {
  const files = textFilesNow();
  if (!files.length) throw new Error('No text files to save yet');
  if ([...P.files.values()].some((F) => !F.folder && !F.binary && !F.loaded)) throw new Error('Still loading files, try again in a second');
  const snapId = doc(versionsCol(P.pid, files[0].fid)).id;
  const common = { label: `Project: ${label || 'saved'}`, auto: false, by: user.uid, name: P.me.name, snapId, snapLabel: label || '', ts: serverTimestamp() };
  const main = files.find((F) => F.fid === P.meta?.mainFile) || files[0];
  const rest = files.filter((F) => F !== main);
  for (let i = 0; i < rest.length; i += 20) {
    const b = writeBatch(db);
    for (const F of rest.slice(i, i + 20)) b.set(doc(versionsCol(P.pid, F.fid)), { ...common, text: F.ytext.toString(), file: F.name });
    await b.commit();
  }
  // the manifest goes last: a project version only appears in the list once every file is stored
  await setDoc(doc(versionsCol(P.pid, main.fid)), { ...common, text: main.ytext.toString(), file: main.name, snap: true, snapFiles: files.map((F) => ({ fid: F.fid, name: F.name })) });
  return snapId;
}
async function listProjectVersions() {
  const found = [];
  await Promise.all([...P.files.values()].filter((F) => !F.folder && !F.binary).map(async (F) => {
    try {
      const s = await getDocs(query(versionsCol(P.pid, F.fid), where('snap', '==', true)));
      s.docs.forEach((d) => { const v = d.data(); if (v.snap === true) found.push({ id: d.id, mfid: F.fid, ...v }); });
    } catch { /* a file we can't read is skipped */ }
  }));
  return found.sort((x, y) => tsMs(y.ts) - tsMs(x.ts)).slice(0, 100);
}
async function renderProjectHistory(body) {
  body.innerHTML = `
    ${P.readOnly ? '' : '<div class="row"><button class="primary" id="pv-save">Save a version of the whole project</button></div>'}
    <p class="muted small">Saves every text file at once under one name, so you can go back to how the whole project looked.</p>
    <div id="pv-list"><p class="muted small">Loading…</p></div>`;
  $('#pv-save')?.addEventListener('click', async () => {
    const label = prompt('Name this version (e.g. "Sent to supervisor")', '');
    if (label === null) return;
    $('#pv-save').disabled = true;
    try { await saveProjectVersion(label.trim()); toast('Version of the whole project saved'); renderPanel(); } catch (e) { toast(niceError(e)); $('#pv-save') && ($('#pv-save').disabled = false); }
  });
  const list = await listProjectVersions();
  if (P?.panel !== 'history' || P.histTab !== 'project' || !$('#pv-list')) return;
  P.projVersions = list;
  $('#pv-list').innerHTML = list.map((v, i) => `
    <div class="ver" data-i="${i}">
      <div><b>${v.snapLabel ? esc(v.snapLabel) : 'Saved'}</b> <span class="muted small">${new Date(tsMs(v.ts)).toLocaleString()}</span></div>
      <div class="muted small">by ${esc(v.name)} · ${(v.snapFiles || []).length} file${(v.snapFiles || []).length === 1 ? '' : 's'}</div>
    </div>`).join('') || emptyHtml('history', 'No project versions yet', 'Save one to be able to go back to all files at once.');
  $('#pv-list').onclick = (e) => {
    const it = e.target.closest('.ver');
    if (it) openProjectVersion(P.projVersions[+it.dataset.i]);
  };
}
async function loadSnapshot(v) {
  const out = [];
  await Promise.all((v.snapFiles || []).map(async ({ fid, name }) => {
    if (fid === v.mfid) { out.push({ fid, name, text: v.text }); return; }
    const s = await getDocs(query(versionsCol(P.pid, fid), where('snapId', '==', v.snapId), limit(5)));
    const d = s.docs.map((x) => x.data()).find((x) => x.snapId === v.snapId);
    out.push({ fid, name, text: d ? d.text : null });
  }));
  return out.filter((x) => x.text != null).sort((x, y) => x.name.localeCompare(y.name));
}
async function openProjectVersion(v) {
  const dlg = $('#ver-dlg');
  const title = `Whole project · ${v.snapLabel || 'Saved'} · ${new Date(tsMs(v.ts)).toLocaleString()}`;
  $('#ver-title').textContent = title;
  $('#ver-diff').innerHTML = '<span class="muted">Loading…</span>';
  $('#ver-legend').classList.add('hidden');
  $('#ver-copy').classList.add('hidden');
  $('#ver-restore').classList.add('hidden');
  $('#ver-restore').textContent = 'Restore all files to this version';
  dlg.showModal();
  let snap;
  try { snap = await loadSnapshot(v); } catch (e) { $('#ver-diff').textContent = niceError(e); return; }
  const rows = snap.map((s) => {
    const F = P.files.get(s.fid);
    if (!F) return { ...s, status: 'was deleted, will be created again', change: true };
    if (!F.ytext) return { ...s, status: 'unchanged', change: false };
    const cur = F.ytext.toString();
    if (cur === s.text) return { ...s, status: 'same as now', change: false };
    const parts = diffLines(s.text, cur);
    const add = parts.filter((p) => p.added).reduce((n, p) => n + p.count, 0);
    const rem = parts.filter((p) => p.removed).reduce((n, p) => n + p.count, 0);
    return { ...s, status: `will be replaced (${rem} line${rem === 1 ? '' : 's'} back, ${add} removed)`, change: true };
  });
  const changed = rows.filter((r) => r.change);
  const newer = [...P.files.values()].filter((F) => !F.folder && !F.binary && !snap.some((s) => s.fid === F.fid));
  $('#ver-diff').innerHTML = `<span class="d-same">${esc(`${rows.length} file${rows.length === 1 ? '' : 's'} in this version:\n`)}</span>${rows.map((r) => `<span${r.change ? ' class="d-add"' : ''}>${esc(`  ${r.name}: ${r.status}\n`)}</span>`).join('')}${newer.length ? `<span class="muted">${esc(`\nNot in this version, so left as they are: ${newer.map((F) => F.name).join(', ')}`)}</span>` : ''}`;
  $('#ver-restore').classList.toggle('hidden', P.readOnly || !changed.length);
  $('#ver-restore').onclick = async () => {
    if (!confirm(`Replace ${changed.length} file${changed.length === 1 ? '' : 's'} with the saved version?\n\nA "Before restore" version of the whole project is saved first, so you can undo this.`)) return;
    $('#ver-restore').disabled = true;
    try {
      await saveProjectVersion('Before restore');
      let n = 0;
      const skipped = [];
      for (const r of changed) {
        const F = P.files.get(r.fid);
        if (F?.ydoc) { F.ydoc.transact(() => { F.ytext.delete(0, F.ytext.length); F.ytext.insert(0, r.text); }, 'restore'); n++; }
        else if (!F) {
          if (nameTaken(r.name)) { skipped.push(r.name); continue; }
          const ref = doc(filesCol(P.pid));
          const b = writeBatch(db);
          b.set(ref, { name: r.name, created: serverTimestamp() });
          b.set(doc(updatesCol(P.pid, ref.id)), { u: yUpdateFor(r.text), t: serverTimestamp() });
          await b.commit();
          n++;
        }
      }
      dlg.close();
      toast(`Restored ${n} file${n === 1 ? '' : 's'}.${skipped.length ? ` Not restored (name in use): ${skipped.join(', ')}` : ''}`, 6000);
      if (P.panel === 'history') renderPanel();
    } catch (e) { toast(niceError(e)); } finally { $('#ver-restore').disabled = false; }
  };
}


// Chat
function renderChat(body) {
  body.innerHTML = `
    <div class="chat-list">${P.messages.map((m) => `
      <div class="msg ${m.by === user.uid ? 'mine' : ''}">
        <div class="small"><b style="color:${esc(m.color)}">${esc(m.name)}</b> <span class="muted">${timeAgo(tsMs(m.ts))}</span></div>
        <div>${esc(m.text)}</div>
      </div>`).join('') || emptyHtml('chat', 'No messages yet', 'Messages here are seen by everyone in this project.')}</div>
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
  const gh = ghSettings();
  const toggle = (id, on) => `<input type="checkbox" class="toggle" id="${id}" ${on ? 'checked' : ''}>`;
  const row = (label, sub, control) => `<label class="set-row"><span class="set-text"><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</span>${control}</label>`;
  const opts = (list, cur) => list.map(([v, t]) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${t}</option>`).join('');
  body.innerHTML = `
    <section class="set-group">
      <h4 class="set-title">Compiling</h4>
      <div class="set-card">
        ${row('Main file', '', `<select id="set-main" ${ro}>${tex.map((F) => `<option value="${F.fid}" ${F.fid === P.meta.mainFile ? 'selected' : ''}>${esc(F.name)}</option>`).join('')}</select>`)}
        ${row('Compiler', '', `<select id="set-engine" ${ro}>${opts([['pdflatex', 'pdfLaTeX'], ['xelatex', 'XeLaTeX'], ['lualatex', 'LuaLaTeX']], P.meta.engine || 'pdflatex')}</select>`)}
        ${row('Auto-compile', 'Compiles a moment after you stop typing', toggle('set-auto', settings.auto))}
        ${fastOk() ? row('Fast preview', 'Shows pictures as boxes while you edit, so compiling is much faster', toggle('set-fast', settings.fast)) : ''}
      </div>
    </section>
    <section class="set-group">
      <h4 class="set-title">Where to compile</h4>
      <div class="set-card">
        ${row('Compile on this computer', 'Much faster for big documents. Everything else stays online.', toggle('set-local', useLocal()))}
        <div class="set-status" id="local-status"></div>
        <details class="set-help local-help"><summary>How to set it up (one time)</summary>
          <ol>
            <li>Install <b>LaTeX</b>: <a href="https://tug.org/texlive/" target="_blank" rel="noopener">TeX Live</a> (Windows/Linux), <a href="https://tug.org/mactex/" target="_blank" rel="noopener">MacTeX</a> (Mac) or <a href="https://miktex.org/" target="_blank" rel="noopener">MiKTeX</a> (then also <a href="https://strawberryperl.com/" target="_blank" rel="noopener">Strawberry Perl</a>). Skip this if you already compile LaTeX on this computer.</li>
            <li>Install <a href="https://nodejs.org/" target="_blank" rel="noopener">Node.js</a> (LTS).</li>
            <li><a href="https://github.com/Soumik969/latex_sim/archive/refs/heads/main.zip">Download the compiler program</a> and unzip it anywhere. Your projects stay online; nothing else needs downloading.</li>
            <li>In the <code>server</code> folder, double-click <b>start-local.cmd</b> (Windows) or <b>start-local.command</b> (Mac; right-click, Open the first time). On Linux run <code>./start-local.sh</code>. Keep that window open while you work.<br><b>Windows, easier:</b> double-click <b>autostart-on.cmd</b> instead. The compiler then starts by itself, without a window, every time you sign in to Windows (<b>autostart-off.cmd</b> undoes it).</li>
            <li>Turn on the switch above. If the browser asks to let this site use apps on this device, choose <b>Allow</b>.</li>
          </ol>
          <p>Without automatic start, repeat step 4 when you sit down to work. The compiler handles every project, new ones too: the browser sends it the files. Without it running, compiles go to the server as usual.</p>
        </details>
        <div class="set-row col">
          <span class="set-text"><b>Compile server</b><small>Used when this computer's compiler is off</small></span>
          <input type="text" id="set-server" placeholder="https://… (empty: free public compiler)" value="${esc(compilerUrl())}" spellcheck="false">
          <div class="set-status" id="server-status"></div>
        </div>
      </div>
    </section>
    <section class="set-group">
      <h4 class="set-title">Editor</h4>
      <div class="set-card">
        ${row('Theme', '', `<select id="set-theme">${opts([['light', 'Light'], ['dark', 'Dark']], settings.theme)}</select>`)}
        ${row('Font', 'Editor only, not the PDF', `<select id="set-family"><option value="">Default</option>${FONTS.map(([g, list]) => `<optgroup label="${g}">${opts(list.map(([n]) => [n, n]), settings.font)}</optgroup>`).join('')}${opts([['custom', 'Another font…']], settings.font)}</select>`)}
        <label class="set-row ${settings.font === 'custom' ? '' : 'hidden'}" id="custom-font-row"><span class="set-text"><b>Font name</b><small>Any font installed on this computer</small></span><input type="text" id="set-custom-font" placeholder="Cambria" value="${esc(settings.customFont)}" spellcheck="false"></label>
        ${row('Font size', '', `<select id="set-font">${opts([12, 13, 14, 15, 16, 18, 20].map((n) => [n, `${n} px`]), settings.fontSize)}</select>`)}
        ${row('Keybindings', '', `<select id="set-keys">${opts([['default', 'Default'], ['vim', 'Vim']], settings.keys)}</select>`)}
        ${row('Spell check', "Uses your browser's dictionary", toggle('set-spell', settings.spell))}
        ${row('Equation preview', 'Shows the formula under the cursor, typeset', toggle('set-mathprev', settings.mathPreview))}
      </div>
    </section>
    <section class="set-group">
      <h4 class="set-title">Tools</h4>
      <div class="set-tiles">
        <button id="set-wc" class="tile">${ic('hash')}<span>Word count</span></button>
        <button id="set-grammar" class="tile" title="Check spelling and grammar of the open file with LanguageTool">${ic('check')}<span>Check grammar</span></button>
        <button id="set-pdf" class="tile">${ic('download')}<span>Download PDF</span></button>
        <button id="set-zip" class="tile" title="Download all files of the project as a .zip">${ic('archive')}<span>Download source</span></button>
      </div>
    </section>
    <details class="set-group set-fold" id="gh-fold" ${gh.repo ? 'open' : ''}>
      <summary class="set-title">${ic('chev-right', 'chev')}GitHub backup</summary>
      <div class="set-card set-pad">
        <p class="muted small">Save versions of this project to a GitHub repository, and pull changes made there. <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">Create a token</a>: choose <i>Only select repositories</i>, your repository, then <i>Contents: Read and write</i>.</p>
        <label class="set-field">Repository <input type="text" id="gh-repo" placeholder="owner/repo-name" value="${esc(gh.repo)}" ${ro} spellcheck="false"></label>
        <label class="set-field">Branch <input type="text" id="gh-branch" placeholder="main" value="${esc(gh.branch)}" ${ro} spellcheck="false"></label>
        <label class="set-field">Your token <small class="muted">kept only in this browser</small><input type="password" id="gh-token" placeholder="${ghToken() ? 'Saved. Paste a new one to replace it' : 'github_pat_…'}" autocomplete="off"></label>
        <div class="row"><button id="gh-push">${ic('upload')} Push to GitHub</button><button id="gh-pull" ${ro}>${ic('download')} Pull from GitHub</button></div>
        <p class="muted small" id="gh-status"></p>
      </div>
    </details>
    <details class="set-group set-fold">
      <summary class="set-title">${ic('chev-right', 'chev')}Keyboard shortcuts</summary>
      <div class="set-card set-pad">
        <table class="keys small">
          <tr><td><kbd>Ctrl/⌘</kbd> <kbd>S</kbd></td><td>Compile</td></tr>
          <tr><td><kbd>Ctrl/⌘</kbd> <kbd>P</kbd></td><td>Go to a file, section or command</td></tr>
          <tr><td><kbd>Ctrl/⌘</kbd> <kbd>F</kbd></td><td>Find and replace</td></tr>
          <tr><td><kbd>Ctrl/⌘</kbd> <kbd>Z</kbd> / <kbd>Y</kbd></td><td>Undo / redo</td></tr>
          <tr><td><kbd>Ctrl/⌘</kbd> <kbd>/</kbd></td><td>Comment out lines</td></tr>
          <tr><td><kbd>Alt</kbd> <kbd>↑</kbd> / <kbd>↓</kbd></td><td>Move line</td></tr>
          <tr><td><kbd>Ctrl/⌘</kbd> <kbd>D</kbd></td><td>Select next occurrence</td></tr>
          <tr><td><kbd>Ctrl/⌘</kbd> <kbd>]</kbd> / <kbd>[</kbd></td><td>Indent / outdent</td></tr>
        </table>
      </div>
    </details>
    <p class="set-foot small muted">Compiling with the public compiler fails oddly? <button class="link" id="set-reset-compiler" title="Try reading the public compiler's output directly again">Reset compiler mode</button></p>`;
  $('#set-main').onchange = (e) => updateDoc(projDoc(P.pid), { mainFile: e.target.value }).catch((er) => toast(niceError(er)));
  $('#set-engine').onchange = (e) => updateDoc(projDoc(P.pid), { engine: e.target.value }).catch((er) => toast(niceError(er)));
  $('#set-auto').onchange = (e) => { settings.auto = e.target.checked; saveSettings(); };
  if ($('#set-fast')) $('#set-fast').onchange = (e) => setFast(e.target.checked);
  const status = (el, tone, text) => { if (el) el.innerHTML = text ? `<i class="sdot ${tone}"></i><span>${esc(text)}</span>` : ''; };
  const checkServer = async () => {
    const u = compilerUrl();
    if (!u) return status($('#server-status'), 'off', 'Using the free public compiler (about 1 MB per compile).');
    status($('#server-status'), 'wait', 'Checking the server…');
    try {
      const j = await (await fetch(`${u}/health`)).json();
      if (j.ok) status($('#server-status'), 'ok', `Connected. Files up to ${j.maxFileMB} MB, SyncTeX enabled.`);
      else status($('#server-status'), 'err', 'The server did not answer correctly.');
    } catch { status($('#server-status'), 'err', 'Cannot reach this server.'); }
  };
  $('#set-server').onchange = (e) => {
    const v = e.target.value.trim();
    if (v === (window.COMPILER_URL || '')) localStorage.removeItem('tt-compiler'); else localStorage.setItem('tt-compiler', v);
    P.lastBuild = null;
    updateStatus();
    checkServer();
  };
  checkServer();
  $('#set-local').onchange = (e) => setLocalCompile(e.target.checked);
  if (useLocal()) {
    status($('#local-status'), 'wait', 'Checking…');
    localHealth().then((h) => {
      if (h) status($('#local-status'), 'ok', `Running on this computer${h.tex ? `: ${h.tex.replace(/^This is /, '')}` : ''}.`);
      else status($('#local-status'), 'err', 'Not found on this computer. Start it (see below). If it is running, allow this site to use apps on this device (icon at the left of the address bar).');
    });
  }
  $('#set-theme').onchange = (e) => { settings.theme = e.target.value; saveSettings(); document.body.classList.toggle('dark', settings.theme === 'dark'); updateThemeButton(); reconfigureEditor(); };
  $('#set-family').onchange = (e) => {
    settings.font = e.target.value;
    saveSettings();
    $('#custom-font-row').classList.toggle('hidden', settings.font !== 'custom');
    if (settings.font === 'custom') $('#set-custom-font').focus();
    applyFont();
  };
  $('#set-custom-font').onchange = (e) => { settings.customFont = e.target.value.trim(); saveSettings(); applyFont(); };
  $('#set-font').onchange = (e) => { settings.fontSize = +e.target.value; saveSettings(); reconfigureEditor(); };
  $('#set-keys').onchange = (e) => { settings.keys = e.target.value; saveSettings(); reconfigureEditor(); };
  $('#set-spell').onchange = (e) => { settings.spell = e.target.checked; saveSettings(); reconfigureEditor(); };
  $('#set-mathprev').onchange = (e) => { settings.mathPreview = e.target.checked; saveSettings(); if (P?.active && P.files.get(P.active)?.ytext) mountEditor(P.files.get(P.active)); };
  $('#set-wc').onclick = wordCount;
  $('#set-grammar').onclick = grammarCheck;
  $('#set-pdf').onclick = () => $('#btn-download').click();
  $('#set-zip').onclick = downloadZip;
  $('#gh-push').onclick = ghPush;
  $('#gh-pull').onclick = ghPull;
  $('#gh-repo').onchange = $('#gh-branch').onchange = saveGhSettings;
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

// ---------- Grammar check (LanguageTool) ----------
async function grammarCheck() {
  const F = P.files.get(P.active);
  if (!P.view || !F?.ytext || !/\.(tex|txt|md)$/i.test(F.name)) return toast('Open a .tex file first.');
  if (localStorage.getItem('tt-lt-ok') !== '1') {
    if (!confirm('The grammar check sends the text of this file to LanguageTool (languagetool.org), a free grammar service, and does not keep it.\n\nContinue?')) return;
    localStorage.setItem('tt-lt-ok', '1');
  }
  const view = P.view;
  const text = view.state.doc.toString();
  const lang = localStorage.getItem('tt-lt-lang') || 'auto';
  try {
    toast('Checking grammar…', 60000);
    const issues = await checkGrammar(text, { language: lang, url: localStorage.getItem('tt-lt-url') || undefined, onProgress: (i, n) => n > 1 && toast(`Checking grammar… part ${i} of ${n}`, 60000) });
    if (P?.view !== view) return;
    // the text may have changed while checking: keep only issues whose text is unchanged
    const cur = view.state.doc;
    const diags = issues.filter((x) => x.to <= cur.length && cur.sliceString(x.from, x.to) === text.slice(x.from, x.to)).map((x) => ({
      from: x.from, to: x.to,
      severity: x.type === 'style' ? 'info' : 'warning',
      source: x.type === 'spelling' ? 'Spelling' : x.type === 'style' ? 'Style' : 'Grammar',
      message: x.message,
      actions: x.replacements.map((r) => ({ name: r || '(remove)', apply: (v, from, to) => v.dispatch({ changes: { from, to, insert: r }, userEvent: 'input' }) })),
    }));
    view.dispatch(setDiagnostics(view.state, diags));
    toast(diags.length ? `${diags.length} possible issue(s) underlined. Hover one for suggestions, or press Ctrl+Shift+M for the list.` : 'No grammar or spelling issues found.', 7000);
    if (diags.length) openLintPanel(view);
  } catch (e) { toast(e.message.includes('fetch') ? 'Could not reach the grammar checker.' : e.message, 7000); }
}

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
        <span class="avatar sm" style="background:${colorFor(m).color}" aria-hidden="true">${esc(initials(m.split('@')[0]))}</span>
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

window.addEventListener('beforeunload', (e) => {
  if (!P) return;
  P.files.forEach((F) => F.flush?.());
  // writes already handed to Firestore are kept in this browser's offline cache; only failed ones would be lost
  if (SAVE.error && SAVE.dirty.size) { e.preventDefault(); e.returnValue = ''; }
  flushChanges(P);
  if (P.presRef) deleteDoc(P.presRef).catch(() => {});
});

applyFont();
