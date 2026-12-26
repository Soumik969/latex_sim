// What every page of the site needs: small helpers, this person's settings, the connection to Firebase, and how people,
// dates and errors are shown. No page code here.
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, connectFirestoreEmulator, collection, doc,
} from 'firebase/firestore';
import { store } from './store.js';

export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];
export const ic = (n, cls = '') => `<svg class="i${cls ? ` ${cls}` : ''}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const enc = encodeURIComponent;
export const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
export const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
/** A shortcut as this computer writes it: "Ctrl Shift F", or "⇧⌘F" on a Mac. */
export const KEY = (k) => (isMac ? k.replace(/(Ctrl\+)?(Alt\+)?(Shift\+)?/, (_, c, a, s) => `${a ? '⌥' : ''}${s ? '⇧' : ''}${c ? '⌘' : ''}`) : k.replaceAll('+', ' '));
export const isPhone = () => matchMedia('(max-width: 760px)').matches;
export const isTouch = () => matchMedia('(pointer: coarse)').matches;

export function show(name) {
  for (const v of $$('.view')) v.classList.toggle('hidden', v.id !== `view-${name}`);
}
export function downloadBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
export const safeName = (s) => s.replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '') || 'project';

// ---------- Settings of this person in this browser ----------
export const settings = {
  theme: 'auto', glass: 'clear', fontSize: 13, font: '', customFont: '', spell: true, brackets: true, keys: 'default', auto: false, mathPreview: true,
  ...JSON.parse(store.getItem('tt-settings') || '{}'),
};
export const saveSettings = () => store.setItem('tt-settings', JSON.stringify(settings));

// Light, dark, or like the computer. The few lines in the head of index.html set it first, so that nothing flashes.
const night = matchMedia('(prefers-color-scheme: dark)');
export const isDark = () => settings.theme === 'dark' || (settings.theme !== 'light' && night.matches);
const themed = new Set();
export const whenThemeChanges = (f) => themed.add(f);
export function applyTheme() {
  document.documentElement.dataset.glass = ['tinted', 'solid'].includes(settings.glass) ? settings.glass : 'clear';
  document.documentElement.dataset.theme = isDark() ? 'dark' : 'light';
  $('meta[name=theme-color]').content = isDark() ? '#1c1c1e' : '#ffffff';
  themed.forEach((f) => f());
}
night.addEventListener('change', applyTheme);
export function setTheme(t) { settings.theme = t; saveSettings(); applyTheme(); }
/** How much shines through sidebars, menus and small controls. */
export const GLASS = [['clear', 'Clear'], ['tinted', 'Tinted'], ['solid', 'Solid']];
export function setGlass(g) { settings.glass = g; saveSettings(); applyTheme(); }

// ---------- Firebase ----------
const cfg = window.FIREBASE_CONFIG;
if (!cfg || !cfg.apiKey || cfg.apiKey.startsWith('PASTE')) {
  $('#view-loading').innerHTML = '<div class="empty"><div><h2>Almost there</h2><p>Paste your Firebase config into <code>firebase-config.js</code>. The README says how.</p></div></div>';
  throw new Error('Firebase is not configured');
}
const app = initializeApp(cfg);
export const auth = getAuth(app);
export const emulators = cfg.useEmulators && location.hostname === 'localhost';
export const db = initializeFirestore(app, emulators ? {} : { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
if (emulators) { // local testing only
  connectAuthEmulator(auth, 'http://localhost:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, 'localhost', 8085);
}
export const projDoc = (pid) => doc(db, 'projects', pid);
export const filesCol = (pid) => collection(db, 'projects', pid, 'files');
export const updatesCol = (pid, fid) => collection(db, 'projects', pid, 'files', fid, 'updates');
export const versionsCol = (pid, fid) => collection(db, 'projects', pid, 'files', fid, 'versions');
export const chunksCol = (pid, fid) => collection(db, 'projects', pid, 'files', fid, 'chunks');
export const presenceCol = (pid) => collection(db, 'projects', pid, 'presence');
export const awareCol = (pid) => collection(db, 'projects', pid, 'aware');
export const commentsCol = (pid) => collection(db, 'projects', pid, 'comments');
export const changesCol = (pid) => collection(db, 'projects', pid, 'changes');
export const messagesCol = (pid) => collection(db, 'projects', pid, 'messages');
export const tsMs = (t) => (t?.toMillis ? t.toMillis() : typeof t === 'number' ? t : Date.now());

// what one page hands to the next: a project to open with Share showing, or with its name ready to be typed
export const handOver = { share: null, name: null, put: null }; // put: something from the notes app that is waiting for its place (received.js)

// ---------- People ----------
export let user = null; // who is signed in
export const setUser = (u) => { user = u; };
export const myEmail = () => user.email.toLowerCase();
export const EMAIL_RE = /^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/;
export const displayName = (u) => u.displayName || personName(u.email);
export const initials = (n) => n.split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
/** Project roles: 'edit' (default), 'comment' (read and comment), 'view' (read only) */
export const roleOf = (meta, email) => ((meta?.viewers || []).includes(email) ? 'view' : (meta?.commenters || []).includes(email) ? 'comment' : 'edit');
export const ROLE = { edit: 'Can edit', comment: 'Can comment', view: 'Can view' };

// One colour per person, always from the email address. All are dark enough for white letters (cursors); the pale circles take their hue.
const PEOPLE = ['#b3372f', '#a34d08', '#776300', '#3f7320', '#0b7a5e', '#0a6f8c', '#2f62c9', '#6a4fc4', '#93399f', '#ad2f68'];
export function colorFor(email) {
  let h = 0;
  for (const c of (email || '').toLowerCase()) h = (h * 31 + c.charCodeAt(0)) % 9973;
  const color = PEOPLE[h % PEOPLE.length];
  return { color, light: `${color}33` };
}
export function hueOf(color) {
  const s = String(color), hsl = s.match(/^hsl\(\s*(\d+)/);
  if (hsl) return +hsl[1];
  const m = s.match(/^#(..)(..)(..)/);
  if (!m) return 220;
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16) / 255), hi = Math.max(r, g, b), d = hi - Math.min(r, g, b);
  if (!d) return 220;
  return Math.round((60 * (hi === r ? (g - b) / d : hi === g ? 2 + (b - r) / d : 4 + (r - g) / d) + 360) % 360);
}
export const face = (name, color, { cls = '', tip = name } = {}) => `<span class="av${cls ? ` ${cls}` : ''}" style="--h:${hueOf(color)}"${tip ? ` title="${esc(tip)}"` : ''}>${esc(initials(name) || '?')}</span>`;
/** The circle with a person's initials, from the email address. */
export const avatar = (email, opts = {}) => { const n = personName(email); return face(n, colorFor(email).color, { tip: n, ...opts }); };

// Names: what people call themselves, learned from their comments; else made from the address (m.okafor becomes M. Okafor)
let names = {};
try { names = JSON.parse(store.getItem('tt-names') || '{}'); } catch { /* start again */ }
export function learnName(email, name) {
  const e = (email || '').toLowerCase(), n = String(name || '').trim().slice(0, 80);
  if (!e || !n || n.includes('@') || names[e] === n || n.toLowerCase() === e.split('@')[0]) return;
  names[e] = n;
  store.setItem('tt-names', JSON.stringify(Object.fromEntries(Object.entries(names).slice(-300))));
}
export function personName(email) {
  const e = (email || '').toLowerCase(), local = e.split('@')[0];
  if (names[e]) return names[e];
  if (/^\d/.test(local) || !/[a-z]/.test(local)) return local; // a roll number stays as it is
  return local.split(/[._-]+/).map((w) => w.replace(/\d+$/, '')).filter(Boolean).map((w) => (w.length === 1 ? `${w.toUpperCase()}.` : w[0].toUpperCase() + w.slice(1))).join(' ') || local;
}

/** Waits for the server's answer, but not for long: what is written is kept in this browser and sent later, so nobody has to wait for a slow line. */
export const soon = (w) => { w.catch(() => {}); return Promise.race([w, new Promise((r) => setTimeout(r, navigator.onLine ? 3000 : 150))]); };

/** The first name, or the whole name when it starts with an initial (M. Okafor) */
export const firstName = (n) => { const w = String(n || '').split(' ')[0]; return w.replace('.', '').length > 1 ? w : String(n || ''); };

// ---------- Dates, as people say them ----------
const midnight = (ms) => new Date(ms).setHours(0, 0, 0, 0);
const daysAgo = (ms) => Math.round((midnight(Date.now()) - midnight(ms)) / 864e5);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const inWords = (ms, month) => { const d = new Date(ms), m = MONTHS[d.getMonth()]; return `${d.getDate()} ${month === 'short' ? m.slice(0, 3) : m}${d.getFullYear() === new Date().getFullYear() ? '' : ` ${d.getFullYear()}`}`; };
export const clock = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
export const fullDate = (ms) => `${inWords(ms, 'long')}, ${clock(ms)}`;
/** "14 min ago", "5 h ago", "Yesterday", "3 days ago", "9 Dec" */
export function ago(ms) {
  const s = (Date.now() - ms) / 1000, d = daysAgo(ms);
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (d <= 0) return `${Math.floor(s / 3600)} h ago`;
  return d === 1 ? 'Yesterday' : d < 7 ? `${d} days ago` : inWords(ms, 'short');
}
/** The same without "ago", for small cards: "35 min", "5 h", "Yesterday", "9 Dec" */
export const agoShort = (ms) => ago(ms).replace(/ ago$/, '').replace('Just now', 'Now');
/** "Today", "Yesterday", "Tuesday", "9 December" */
export const dayName = (ms) => { const d = daysAgo(ms); return d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : d < 7 ? new Date(ms).toLocaleDateString('en-GB', { weekday: 'long' }) : inWords(ms, 'long'); };

// ---------- Errors, in words ----------
export function niceError(e) {
  const m = {
    'auth/popup-closed-by-user': 'The Google window was closed before you signed in.',
    'auth/cancelled-popup-request': 'The Google window was closed before you signed in.',
    'auth/popup-blocked': 'Your browser blocked the Google window. Allow pop-ups for this page, or use your email.',
    'auth/network-request-failed': 'There is no connection. Check your internet and try again.',
    'auth/too-many-requests': 'Too many attempts. Wait a few minutes, or reset the password.',
    'auth/operation-not-allowed': 'Signing in with an email is switched off for this site. Use Google for now.',
    'auth/unauthorized-domain': 'This address is not allowed to sign people in. The site owner can add it in Firebase, under Authorized domains.',
    'permission-denied': 'You are not allowed to do that in this project.',
    unavailable: 'There is no connection. Try again when you are back online.',
    'resource-exhausted': 'The free database limit for today is used up. It starts again at midnight, Pacific time.',
  };
  return m[e?.code] || e?.message || String(e);
}
