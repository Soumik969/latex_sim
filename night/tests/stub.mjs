// A stand-in for Firebase, so that the tests need no account and touch no real data. Everything lives in the page.
// In the address: ?login (signed out) ?verify (email not confirmed) ?empty ?track ?projects=200 ?like (the 12 projects of the mockups)
// ?as=okafor (somebody else) ?room=x (two pages with the same room share their data) ?slow=400 (answers come later) ?offline (they never come) ?new (a first visit, nothing cached)
// What was written can be read in window.__s (setDoc), __w (updateDoc), __d (deleteDoc), __b (batches).
import * as Y from 'yjs';
import SRC from './doc/main.tex';

const H = new URLSearchParams(location.search), slow = Number(H.get('slow') || 0), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const PEOPLE = { nair: ['u1', 'priya.nair@example.edu', 'Priya Nair'], okafor: ['u2', 'm.okafor@example.edu', 'Michael Okafor'], brandt: ['u3', 'lena.brandt@example.org', 'Lena Brandt'] };
const [uid, email, displayName] = PEOPLE[H.get('as')] || PEOPLE.nair;
const user = { uid, email, displayName, emailVerified: !H.has('verify'), getIdToken: async () => 'x', reload: async () => { if (window.__confirmed) user.emailVerified = true; } };

// ---------- signing in ----------
export const initializeApp = () => ({}), connectAuthEmulator = () => {}, connectFirestoreEmulator = () => {}, persistentLocalCache = () => ({}), persistentMultipleTabManager = () => ({}), initializeFirestore = () => ({});
export class GoogleAuthProvider {}
let now1 = H.has('login') ? null : user, told = null;
const auth = { get currentUser() { return now1; } };
const enter = (u) => { now1 = u; told?.(u); };
const fail = (code) => { throw Object.assign(new Error(code), { code }); };
export const getAuth = () => auth;
export const onAuthStateChanged = (a, f) => { told = f; setTimeout(() => f(now1), Number(H.get('auth') || 50)); return () => {}; }; // ?auth=900: it takes a while until it is known who is here
export const signInWithPopup = async () => { (window.__auth ||= []).push('google'); await wait(150); if (window.__popup) fail(window.__popup); enter(user); };
export const signInWithEmailAndPassword = async (a, e, p) => { (window.__auth ||= []).push(`in ${e}`); await wait(150); if (p !== 'right-word') fail('auth/invalid-credential'); enter(user); };
export const createUserWithEmailAndPassword = async (a, e) => { (window.__auth ||= []).push(`new ${e}`); await wait(150); if (e.startsWith('taken')) fail('auth/email-already-in-use'); user.emailVerified = false; user.email = e; setTimeout(() => enter(user), 0); return { user }; };
export const sendEmailVerification = async () => { (window.__auth ||= []).push('mail'); };
export const sendPasswordResetEmail = async (a, e) => { (window.__auth ||= []).push(`reset ${e}`); };
export const signOut = async () => { enter(null); };

// ---------- the data ----------
export class Bytes { constructor(b) { this.b = b; } static fromUint8Array(b) { return new Bytes(b); } toUint8Array() { return this.b; } }
const time = (ms) => ({ toMillis: () => ms, toDate: () => new Date(ms), __t: ms });
const T = (min) => time(Date.now() - min * 60e3);
const mk = (s) => { const d = new Y.Doc(); d.clientID = 7; d.getText('t').insert(0, s); return d; }; // the same start in every page of a room
const yd = mk(SRC), yt = yd.getText('t'), up = (d) => ({ u: new Bytes(Y.encodeStateAsUpdate(d)), t: T(0) });
const rel = (s, end) => { const i = SRC.indexOf(s) + (end ? s.length : 0); return Bytes.fromUint8Array(Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(yt, i, end ? -1 : 0))); };
const N = PEOPLE.nair[1], O = PEOPLE.okafor[1], L = PEOPLE.brandt[1], I = 's.ito@example.edu', D = 'k.day@example.edu', idOf = (e) => Object.values(PEOPLE).find((x) => x[1] === e)?.[0] || 'x';
const p = (name, owner, members, min, x = {}) => ({ name, owner: idOf(owner), ownerEmail: owner, members, viewers: [], commenters: [], mainFile: 'f1', engine: 'pdflatex', created: T(min), updated: T(min), ...x });
const day = 60 * 24, store = new Map(Object.entries({
  'projects/demo': p('Thermal drift in gated quantum dots', N, [N, O, L], 90, { commenters: [L], track: H.has('track'), updated: T(14), updatedBy: O }),
  'projects/p2': p('PhD thesis', N, [N], day * 6, { updated: T(60 * 5), updatedBy: N }),
  'projects/p3': p('Group meeting slides, autumn term', O, [O, N, L, I, 'r.lund@example.edu', D], day * 12, { updated: T(day * 3), updatedBy: L }),
  'projects/p4': p('Response to reviewers', L, [L, N], day * 33, { viewers: [N] }),
  'projects/p5': p('GaAs linear arrays: supplementary material with a really rather long title that needs to be cut', N, [N, O], day * 70),
  'projects/p6': p('Travel grant letter', N, [N], day * 400),
  'projects/p7': p('Old poster draft', N, [N], day * 90, { trashed: T(day * 3), trashedBy: N }),
  'projects/p8': p('Ancient notes', N, [N], day * 300, { trashed: T(day * 31), trashedBy: N }),
  'projects/p9': p('Their trashed thing', O, [O, N], day * 20, { trashed: T(day * 2) }),
  'projects/demo/files/f1': { name: 'main.tex' }, 'projects/demo/files/f1/updates/a': up(yd),
  'projects/demo/files/f2': { name: 'references.bib' }, 'projects/demo/files/f2/updates/a': up(mk('@article{a,title={A}}')),
  'projects/demo/files/f3': { name: 'sections/methods.tex' }, 'projects/demo/files/f3/updates/a': up(mk('\\section{Methods}')),
  'projects/demo/files/d1': { name: 'sections', folder: true }, 'projects/demo/files/d2': { name: 'figures', folder: true },
  'projects/demo/files/f4': { name: 'figures/stability.png', binary: true, size: 2400, mime: 'image/png', data: new Bytes(new Uint8Array(10)) },
  'projects/demo/files/f1/versions/v1': { text: 'x'.repeat(2104), label: 'Sent to Lena', auto: false, by: 'u1', name: 'Priya Nair', ts: T(60 * 26) },
  'projects/demo/files/f1/versions/v2': { text: SRC.replace('a single free', 'one free'), label: '', auto: true, by: 'u2', name: 'Michael Okafor', ts: T(44) },
  'projects/demo/presence/u2': { name: 'Michael Okafor', color: '#ad2f68', file: 'f1', ts: T(0) },
  'projects/demo/presence/u3': { name: 'Lena Brandt', color: '#6a4fc4', file: 'f1', ts: T(0) },
  'projects/demo/comments/c1': { fid: 'f1', from: rel('a single free parameter'), to: rel('a single free parameter', 1), quote: 'a single free parameter', text: 'Is it really one? The lever arm is fitted as well. @priya.nair', by: 'u3', byEmail: L, name: 'Lena Brandt', color: '#6a4fc4', ts: T(35), replies: [{ text: 'Good point. I will say “one per device”.', by: 'u1', email: N, name: 'Priya Nair', ts: Date.now() - 12 * 60e3 }] },
  'projects/demo/comments/c2': { fid: 'f1', from: rel('holds below 1'), to: rel('holds below 1', 1), quote: 'holds below 1', text: 'Cite the 2024 measurement here.', by: 'u1', byEmail: N, name: 'Priya Nair', color: '#776300', ts: T(12), replies: [] },
  'projects/demo/changes/h1': { fid: 'f1', type: 'ins', from: rel('with temperature'), to: rel('with temperature', 1), by: 'u2', name: 'Michael Okafor', color: '#ad2f68', ts: T(8) },
  'projects/demo/changes/h2': { fid: 'f1', type: 'del', from: rel(', and give a model'), to: rel(', and give a model', 1), by: 'u2', name: 'Michael Okafor', color: '#ad2f68', ts: T(7) },
  'projects/demo/messages/m1': { text: 'New data for B1 is in the figures folder.', by: 'u2', name: 'Michael Okafor', color: '#ad2f68', ts: T(50) },
  'projects/demo/messages/m2': { text: 'Thanks! I will redo the fit tonight and update the table.', by: 'u1', name: 'Priya Nair', color: '#776300', ts: T(47) },
  'projects/demo/messages/m3': { text: 'Can we submit on Friday?', by: 'u3', name: 'Lena Brandt', color: '#6a4fc4', ts: T(3) },
}));
const tops = () => [...store.keys()].filter((k) => /^projects\/[^/]+$/.test(k));
if (H.has('empty')) tops().forEach((k) => store.delete(k));
if (H.has('projects')) { const n = Number(H.get('projects')); tops().filter((k) => k !== 'projects/demo').forEach((k) => store.delete(k)); for (let i = 1; i < n; i++) store.set(`projects/n${i}`, p(`Project number ${i}`, i % 3 ? N : O, i % 3 ? [N] : [O, N], i * 300, { updated: T(i * 300), updatedBy: i % 3 ? N : O })); }
if (H.has('like')) { // the same list as in night/redesign/mock/projects.html
  tops().forEach((k) => store.delete(k));
  const rows = [['Thermal drift in gated quantum dots', 't-drift', N, [N, O, L], 14, O, 'a'], ['Charge noise in silicon spin qubits', 't-thesis', N, [N], 300, N, 'b'], ['Response to reviewers', 't-reviewers', L, [L, N], day, L, 'a', { viewers: [N] }], ['Group meeting, autumn term', 't-slides', O, [O, N, L, I, 'r.lund@example.edu', D], day * 3, L], ['GaAs linear arrays: supplementary material', 't-gaas', N, [N, O], day * 16, N, 'a'], ['Cryogenic readout for large dot arrays', 't-proposal', N, [N, L], day * 21, N], ['Quantum Mechanics II, problem set 4', 't-problems', N, [N], day * 27, N, 'c'], ['Lab report: the Hall effect', 't-hall', N, [N, D], day * 33, D, 'c'], ['Notes on Kondo screening in triple dots', 't-kondo', L, [L, I, N], day * 70, I], ['Travel grant letter', 't-grant', N, [N], day * 84, N], ['Curriculum vitae', 'cv', N, [N], day * 102, N], ['Conference poster, Delft', 'poster', N, [N, O], day * 205, O]];
  rows.forEach(([name, pic, owner, members, min, by, t, x], i) => store.set(i ? `projects/l${i}` : 'projects/demo', p(name, owner, members, min + 50, { updated: T(min), updatedBy: by, ...(window.__thumbs?.[pic] ? { thumb: window.__thumbs[pic] } : {}), ...x })));
  const assign = {}; rows.forEach((r, i) => { if (r[6]) assign[i ? `l${i}` : 'demo'] = [r[6]]; });
  store.set(`userprefs/${uid}`, { tags: [{ id: 'a', name: 'Journal', color: '#0a84ff' }, { id: 'b', name: 'Thesis', color: '#ff9500' }, { id: 'c', name: 'Teaching', color: '#34a853' }], assign, archived: [] });
}

// ---------- reading, writing and hearing about it ----------
const strip = (a) => a.filter((x) => typeof x === 'string');
let n = 0;
export const collection = (r, ...a) => ({ col: true, path: [...(r.path ? [r.path] : []), ...strip(a)].join('/') });
export const doc = (r, ...a) => { const path = [...(r.path ? [r.path] : []), ...strip(a)].join('/') + (r.col && !a.length ? `/n${uid}${++n}` : ''); return { path, id: path.split('/').pop() }; };
export const where = (f, op, v) => (d) => (op === 'array-contains' ? (d[f] || []).includes(v) : d[f] === v), orderBy = (f, dir) => ({ f, dir }), limit = (k) => ({ k }), limitToLast = (k) => ({ k: -k });
export const query = (c, ...q) => ({ ...c, q: [...(c.q || []), ...q] });
export const serverTimestamp = () => ({ __now: 1 }), arrayUnion = (...v) => ({ __u: v }), arrayRemove = (...v) => ({ __r: v });
const ms = (v) => (v?.toMillis ? v.toMillis() : v ?? 0);
const snapOf = (path) => { const d = store.get(path); return { id: path.split('/').pop(), ref: { path, id: path.split('/').pop() }, exists: () => store.has(path), data: () => d, metadata: {} }; };
function listOf(c) {
  let d = [...store.keys()].filter((k) => k.startsWith(`${c.path}/`) && !k.slice(c.path.length + 1).includes('/')).map(snapOf);
  for (const q of c.q || []) { if (typeof q === 'function') d = d.filter((x) => q(x.data())); else if (q.f) d.sort((a, b) => (ms(a.data()[q.f]) - ms(b.data()[q.f])) * (q.dir === 'desc' ? -1 : 1)); else d = q.k > 0 ? d.slice(0, q.k) : d.slice(q.k); }
  return d;
}
const asked = async (f) => { if (slow) await wait(slow); return f(); };
const listSnap = (d, changes) => ({ docs: d, size: d.length, empty: !d.length, forEach: (f) => d.forEach(f), metadata: { fromCache: false }, docChanges: () => changes });
export const getDocFromCache = async (r) => snapOf(r.path);
export const getDoc = (r) => asked(() => snapOf(r.path)), getDocs = (c) => asked(() => { const d = listOf(c); return listSnap(d, d.map((x) => ({ type: 'added', doc: x }))); });
const subs = new Set();
function tell(s) {
  if (!s.r.col) { const d = store.get(s.r.path); if (s.told && s.last === d) return; s.told = true; s.last = d; s.f(snapOf(s.r.path)); return; }
  const d = listOf(s.r), was = s.was || new Map(), is = new Map(d.map((x) => [x.id, x.data()])), changes = [];
  d.forEach((x) => { if (!was.has(x.id)) changes.push({ type: 'added', doc: x }); else if (was.get(x.id) !== x.data()) changes.push({ type: 'modified', doc: x }); });
  for (const [id, data] of was) if (!is.has(id)) changes.push({ type: 'removed', doc: { id, data: () => data } });
  if (s.was && !changes.length) return;
  s.was = is;
  s.f(listSnap(d, changes));
}
const hear = (path) => { for (const s of subs) if (s.ready && (s.r.path === path || (s.r.col && path.slice(0, path.lastIndexOf('/')) === s.r.path))) tell(s); };
export const onSnapshot = (r, ...a) => { const s = { r, f: a.find((x) => typeof x === 'function') }; subs.add(s); setTimeout(() => { if (subs.has(s)) { s.ready = true; tell(s); } }, 20 + slow); return () => subs.delete(s); };
const settle = (v, old) => (v?.__now ? time(Date.now()) : v?.__u ? [...(old || []), ...v.__u.filter((x) => !(old || []).some((y) => JSON.stringify(y) === JSON.stringify(x)))] : v?.__r ? (old || []).filter((x) => !v.__r.includes(x)) : v instanceof Date ? time(+v) : v);
const room = H.has('room') ? new BroadcastChannel(`fake-${H.get('room')}`) : null;
const pack = (v) => (v instanceof Bytes ? { $b: v.b } : v?.__t ? { $t: v.__t } : Array.isArray(v) ? v.map(pack) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pack(x)])) : v);
const unpack = (v) => (v?.$b ? new Bytes(v.$b) : v?.$t ? time(v.$t) : Array.isArray(v) ? v.map(unpack) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unpack(x)])) : v);
function put(path, d, from = false) { if (d) store.set(path, d); else store.delete(path); hear(path); if (!from) room?.postMessage([path, d ? pack(d) : null]); }
if (room) room.onmessage = (e) => { if (e.data[0] === '?') { for (const [k, d] of store) room.postMessage([k, pack(d)]); return; } put(e.data[0], e.data[1] ? unpack(e.data[1]) : null, true); };
window.__put = (path, d) => put(path, d ? { ...(store.get(path) || {}), ...d } : null); // what somebody else would do
window.__get = (path) => store.get(path);
window.__time = time;
// Like the real one: a write is heard on this page at once, with empty time stamps, and again with the right ones when the server has answered.
// Other pages hear it then. ?offline or window.__offline: the server never answers. window.__refuse: it says no, and the page gets the old state back.
const hold = (d, old) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v?.__now ? null : settle(v, old?.[k])])), stamps = (d) => Object.keys(d).filter((k) => d[k]?.__now);
async function write(list) { // [path, data or null (delete), keep what is there (update)]
  const before = list.map(([path]) => store.get(path));
  list.forEach(([path, d, keep], i) => put(path, d ? { ...(keep ? before[i] : {}), ...hold(d, before[i]) } : null, true));
  await wait(slow || 30);
  if (H.has('offline') || window.__offline) await new Promise(() => {});
  if (window.__refuse) { list.forEach(([path], i) => put(path, before[i], true)); fail(window.__refuse); }
  for (const [path, d] of list) {
    const at = d ? stamps(d) : [], cur = store.get(path);
    if (d && !cur) continue; // deleted meanwhile
    if (at.length) put(path, { ...cur, ...Object.fromEntries(at.map((k) => [k, time(Date.now())])) }); else room?.postMessage([path, d ? pack(cur) : null]);
  }
}
export const setDoc = (r, d) => { (window.__s ||= []).push([r.path, d]); return write([[r.path, d]]); };
export const updateDoc = async (r, d) => { (window.__w ||= []).push([r.path, Object.keys(d).join(), d]); if (!store.get(r.path)) { await wait(slow || 30); fail('not-found'); } return write([[r.path, d, true]]); };
export const deleteDoc = (r) => { (window.__d ||= []).push(r.path); return write([[r.path, null]]); };
export const writeBatch = () => { const q = []; return { set: (r, d) => { (window.__b ||= []).push([r.path, d]); q.push([r.path, d]); }, delete: (r) => { (window.__d ||= []).push(r.path); q.push([r.path, null]); }, update: (r, d) => { (window.__w ||= []).push([r.path, Object.keys(d).join(), d]); q.push([r.path, d, true]); }, commit: () => write(q) }; };
