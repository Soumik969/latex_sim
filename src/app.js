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
  getFirestore, connectFirestoreEmulator, collection, doc, setDoc, getDocs, updateDoc,
  deleteDoc, onSnapshot, query, where, writeBatch, serverTimestamp, arrayUnion, arrayRemove, Bytes,
} from 'firebase/firestore';
import * as Y from 'yjs';
import { yCollab } from 'y-codemirror.next';
import * as awarenessProtocol from 'y-protocols/awareness';
import { EditorView, basicSetup } from 'codemirror';
import { keymap } from '@codemirror/view';
import { EditorState, Prec } from '@codemirror/state';
import { StreamLanguage } from '@codemirror/language';
import { stex } from '@codemirror/legacy-modes/mode/stex';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const enc = encodeURIComponent;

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
// Turn Firebase error codes into readable messages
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
    'auth/unauthorized-domain': 'This website is not in Firebase → Authentication → Settings → Authorized domains.',
    'permission-denied': 'You do not have access to this.',
  };
  return m[e?.code] || e?.message || String(e);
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
const db = getFirestore(app);
if (cfg.useEmulators && location.hostname === 'localhost') { // local testing only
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

const TEMPLATE = String.raw`\documentclass[11pt]{article}
\usepackage[utf8]{inputenc}
\usepackage{amsmath, amssymb}
\usepackage{graphicx}
\usepackage{hyperref}

\title{My Paper}
\author{Our Team}
\date{\today}

\begin{document}
\maketitle

\section{Introduction}
Hello, world! Here is an equation:
\begin{equation}
  E = mc^2
\end{equation}

\end{document}
`;

// Firestore paths
const projDoc = (pid) => doc(db, 'projects', pid);
const filesCol = (pid) => collection(db, 'projects', pid, 'files');
const updatesCol = (pid, fid) => collection(db, 'projects', pid, 'files', fid, 'updates');
const presenceCol = (pid) => collection(db, 'projects', pid, 'presence');
const awareCol = (pid) => collection(db, 'projects', pid, 'aware');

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
  await user.getIdToken(true); // refresh token so the database sees email_verified = true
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

onAuthStateChanged(auth, (u) => {
  user = u;
  route();
});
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
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.created?.toMillis?.() || Date.now()) - (a.created?.toMillis?.() || Date.now()));
    $('#no-projects').classList.toggle('hidden', list.length > 0);
    $('#project-list').innerHTML = list.map((p) => `
      <li>
        <a href="#/p/${p.id}">${esc(p.name)}</a>
        <span class="muted small">${p.members.length} member${p.members.length === 1 ? '' : 's'} · ${p.owner === user.uid ? 'You own this' : `Owner: ${esc(p.ownerEmail || '')}`}</span>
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
    const files = await getDocs(filesCol(pid));
    for (const f of files.docs) await deleteAll((await getDocs(updatesCol(pid, f.id))).docs);
    await deleteAll(files.docs);
    await deleteAll((await getDocs(presenceCol(pid))).docs);
    await deleteAll((await getDocs(awareCol(pid))).docs);
    await deleteDoc(projDoc(pid));
    toast('Project deleted');
  } catch (e) {
    toast(niceError(e));
  }
};

$('#btn-new').onclick = async () => {
  const name = prompt('Project name', 'Untitled paper');
  if (!name) return;
  const pref = doc(collection(db, 'projects'));
  const fref = doc(filesCol(pref.id));
  try {
    await setDoc(pref, {
      name: name.slice(0, 200), owner: user.uid, ownerEmail: myEmail(), members: [myEmail()],
      mainFile: fref.id, engine: 'pdflatex', created: serverTimestamp(),
    });
    const d = new Y.Doc();
    d.getText('t').insert(0, TEMPLATE);
    const b = writeBatch(db);
    b.set(fref, { name: 'main.tex', created: serverTimestamp() });
    b.set(doc(updatesCol(pref.id, fref.id)), { u: Bytes.fromUint8Array(Y.encodeStateAsUpdate(d)), t: serverTimestamp() });
    await b.commit();
    location.hash = `#/p/${pref.id}`;
  } catch (e) {
    toast(`Could not create project: ${niceError(e)}`);
  }
};

// ---------- Project / editor ----------
let P = null; // current project state
const HEARTBEAT = 60_000;

function openProject(pid) {
  if (P && P.pid === pid) return;
  closeProject();
  stopDash();
  show('editor');
  $('#editor').innerHTML = '<p class="editor-loading muted">Loading…</p>';
  $('#pdf-empty').classList.remove('hidden');
  const p = (P = { pid, unsubs: [], files: new Map(), active: null, meta: null, view: null, presence: {} });
  const { color, light } = colorFor(user.uid);
  p.me = { name: displayName(user), color, colorLight: light };

  const denied = () => {
    if (P !== p) return;
    toast(`You don't have access to this project. Ask the owner to invite ${user.email}.`, 7000);
    location.hash = '#/';
  };

  p.unsubs.push(onSnapshot(projDoc(pid), (s) => {
    if (!s.exists()) return denied();
    p.meta = s.data();
    $('#proj-name').textContent = p.meta.name;
    document.title = `${p.meta.name} · TeXTogether`;
    $('#engine').value = p.meta.engine || 'pdflatex';
    if (!p.filesStarted) startFilesListener(p);
    renderFiles();
    renderMembers();
  }, denied));
}

// Started only after the project doc loaded, i.e. once we know we are a member.
function startFilesListener(p) {
  p.filesStarted = true;
  const pid = p.pid;
  p.unsubs.push(onSnapshot(filesCol(pid), (snap) => {
    const files = Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
    for (const [fid, f] of Object.entries(files)) {
      if (!p.files.has(fid)) p.files.set(fid, startFileSync(p, fid, f.name));
      else p.files.get(fid).name = f.name;
    }
    for (const fid of [...p.files.keys()]) {
      if (!files[fid]) { p.files.get(fid).destroy(); p.files.delete(fid); }
    }
    if (!p.active || !p.files.has(p.active)) {
      const main = files[p.meta?.mainFile] ? p.meta.mainFile
        : Object.keys(files).find((k) => files[k].name === 'main.tex') || Object.keys(files)[0];
      if (main) selectFile(main);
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
      if (!F || ch.doc.id === String(F.ydoc.clientID)) continue;
      if (ch.type === 'removed') {
        awarenessProtocol.removeAwarenessStates(F.awareness, [Number(ch.doc.id)], 'remote');
      } else if (d.u && d.ts?.toMillis && Date.now() - d.ts.toMillis() < 60_000) {
        try { awarenessProtocol.applyAwarenessUpdate(F.awareness, d.u.toUint8Array(), 'remote'); } catch { /* ignore */ }
      }
    }
  }, () => {}));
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
  p.unsubs.forEach((u) => u());
  clearInterval(p.heartbeat);
  clearInterval(p.onlineTimer);
  if (p.view) p.view.destroy();
  p.files.forEach((F) => F.destroy());
  if (p.presRef) deleteDoc(p.presRef).catch(() => {});
  $('#editor').innerHTML = '';
  $('#file-list').innerHTML = '';
  $('#online').innerHTML = '';
  $('#pdf').src = 'about:blank';
  document.title = 'TeXTogether';
}

// One Yjs document per file. Each local edit (batched for ~1s) is stored as a small
// binary update doc in Firestore; everyone applies everyone's updates.
const FLUSH_MS = 1000;
const COMPACT_AT = 100;

function startFileSync(p, fid, name) {
  const ydoc = new Y.Doc();
  const ytext = ydoc.getText('t');
  const awareness = new awarenessProtocol.Awareness(ydoc);
  awareness.setLocalState(null);
  const F = { fid, name, ydoc, ytext, awareness, loaded: false, seen: new Set(), unsubs: [] };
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
  };
  F.flush = flush;
  ydoc.on('update', (u, origin) => {
    if (origin === 'remote') return;
    pending.push(u);
    if (!timer) timer = setTimeout(flush, FLUSH_MS);
  });

  // --- incoming edits ---
  F.unsubs.push(onSnapshot(col, (snap) => {
    for (const ch of snap.docChanges()) {
      if (ch.type !== 'added' || F.seen.has(ch.doc.id)) continue;
      F.seen.add(ch.doc.id);
      try { Y.applyUpdate(ydoc, ch.doc.data().u.toUint8Array(), 'remote'); } catch (e) { console.warn('bad update', e); }
    }
    if (!F.loaded) {
      F.loaded = true;
      if (P === p && p.active === fid && !p.view) mountEditor(F);
      maybeCompact();
    }
  }, () => {}));

  // --- compaction: replace many small updates with one snapshot so loading stays fast ---
  let compacting = false;
  function maybeCompact() {
    if (compacting || !F.loaded || F.seen.size < COMPACT_AT) return;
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

function selectFile(fid) {
  if (!P || !P.files.has(fid)) return;
  P.active = fid;
  if (P.view) { P.view.destroy(); P.view = null; }
  const F = P.files.get(fid);
  if (F.loaded) mountEditor(F);
  else $('#editor').innerHTML = '<p class="editor-loading muted">Loading…</p>';
  renderFiles();
  updatePresence();
}

function mountEditor(F) {
  const p = P;
  if (p.view) { p.view.destroy(); p.view = null; }
  for (const G of p.files.values()) if (G !== F && G.awareness.getLocalState() !== null) G.awareness.setLocalState(null);
  F.awareness.setLocalState({ user: { name: p.me.name, color: p.me.color, colorLight: p.me.colorLight } });
  $('#editor').innerHTML = '';
  const undoManager = new Y.UndoManager(F.ytext);
  const run = (fn) => () => { fn(); return true; };
  p.view = new EditorView({
    parent: $('#editor'),
    state: EditorState.create({
      doc: F.ytext.toString(),
      extensions: [
        Prec.highest(keymap.of([
          { key: 'Mod-s', run: run(() => compile()) },
          { key: 'Mod-Enter', run: run(() => compile()) },
        ])),
        basicSetup,
        StreamLanguage.define(stex),
        EditorView.lineWrapping,
        yCollab(F.ytext, F.awareness, { undoManager }),
        EditorView.updateListener.of((u) => {
          if (u.docChanged && u.transactions.some((t) => t.isUserEvent('input') || t.isUserEvent('delete'))) scheduleAuto();
        }),
      ],
    }),
  });
  p.view.focus();
}

function renderFiles() {
  if (!P) return;
  const files = [...P.files.values()].sort((a, b) => a.name.localeCompare(b.name));
  const mainFid = P.meta?.mainFile;
  $('#file-list').innerHTML = files.map((F) => `
    <li data-fid="${F.fid}" class="${F.fid === P.active ? 'active' : ''}">
      <span class="fname">${F.fid === mainFid ? '<span class="star">★</span> ' : ''}${esc(F.name)}</span>
      <span class="acts">
        ${F.fid === mainFid ? '' : `<button data-act="main" title="Make main file">★</button>`}
        <button data-act="rename" title="Rename">✎</button>
        ${F.fid === mainFid ? '' : `<button data-act="delete" title="Delete">🗑</button>`}
      </span>
    </li>`).join('');
}

const FILE_RE = /^[\w\-. /]+\.(tex|bib|sty|cls|bst|txt|csv|dat|tikz|md)$/i;

$('#file-list').onclick = async (ev) => {
  const li = ev.target.closest('li');
  if (!li || !P) return;
  const fid = li.dataset.fid;
  const act = ev.target.dataset?.act;
  const F = P.files.get(fid);
  const pid = P.pid;
  try {
    if (act === 'main') {
      await updateDoc(projDoc(pid), { mainFile: fid });
    } else if (act === 'rename') {
      const n = prompt('New file name', F.name)?.trim();
      if (!n || n === F.name) return;
      if (!FILE_RE.test(n)) return toast('Use a name like chapter1.tex or refs.bib');
      if ([...P.files.values()].some((G) => G.name === n)) return toast('A file with that name already exists');
      await updateDoc(doc(filesCol(pid), fid), { name: n });
    } else if (act === 'delete') {
      if (!confirm(`Delete ${F.name}?`)) return;
      await deleteAll((await getDocs(updatesCol(pid, fid))).docs);
      await deleteDoc(doc(filesCol(pid), fid));
    } else if (fid !== P.active) {
      selectFile(fid);
    }
  } catch (e) {
    toast(niceError(e));
  }
};

$('#btn-addfile').onclick = async () => {
  if (!P) return;
  const n = prompt('New file name (e.g. chapter1.tex, refs.bib)')?.trim();
  if (!n) return;
  if (!FILE_RE.test(n)) return toast('Use a name like chapter1.tex or refs.bib (text files only)');
  if ([...P.files.values()].some((G) => G.name === n)) return toast('A file with that name already exists');
  const r = doc(filesCol(P.pid));
  try {
    await setDoc(r, { name: n, created: serverTimestamp() });
    selectFile(r.id);
  } catch (e) {
    toast(niceError(e));
  }
};

$('#proj-name').onclick = async () => {
  if (!P?.meta) return;
  const n = prompt('Rename project', P.meta.name)?.trim();
  if (n && n !== P.meta.name) updateDoc(projDoc(P.pid), { name: n.slice(0, 200) }).catch((e) => toast(niceError(e)));
};

$('#engine').onchange = () => {
  if (P) updateDoc(projDoc(P.pid), { engine: $('#engine').value }).catch(() => {});
};

// ---------- Compile (texlive.net) ----------
// Sends all project files to the free TeX Live service used by learnlatex.org.
// The main file must be called document.tex there; other files keep their names.
function compile(download = false) {
  if (!P || !P.files.size) return;
  if ([...P.files.values()].some((F) => !F.loaded)) return toast('Still loading files, try again in a second');
  const form = $('#compile-form');
  form.innerHTML = '';
  const add = (name, value, big) => {
    const el = document.createElement(big ? 'textarea' : 'input');
    if (!big) el.type = 'hidden';
    el.name = name;
    el.value = value;
    form.appendChild(el);
  };
  const mainFid = P.meta?.mainFile && P.files.has(P.meta.mainFile) ? P.meta.mainFile : P.active;
  const main = P.files.get(mainFid);
  add('filecontents[]', main.ytext.toString(), true);
  add('filename[]', 'document.tex');
  for (const F of P.files.values()) {
    if (F === main) continue;
    add('filecontents[]', F.ytext.toString(), true);
    add('filename[]', F.name);
  }
  add('engine', $('#engine').value);
  add('return', download ? 'pdf' : 'pdfjs');
  form.target = download ? '_blank' : 'pdfframe';
  form.submit();
  if (!download) $('#pdf-empty').classList.add('hidden');
}

let autoTimer = null;
function scheduleAuto() {
  if (!$('#auto').checked) return;
  clearTimeout(autoTimer);
  autoTimer = setTimeout(() => compile(), 2500);
}

$('#btn-compile').onclick = () => compile();
$('#btn-download').onclick = () => compile(true);

// ---------- Sharing ----------
const dlg = $('#share-dlg');
$('#btn-share').onclick = () => {
  $('#invite-actions').classList.add('hidden');
  $('#share-emails').value = '';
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
        ${m === owner ? '<span class="tag">owner</span>' : ''}
        ${m === me ? '<span class="tag">you</span>' : ''}
        ${isOwner && m !== me ? `<button data-rm="${esc(m)}">Remove</button>` : ''}
        ${!isOwner && m === me ? `<button data-rm="${esc(m)}">Leave</button>` : ''}
      </li>`).join('');
}

$('#member-list').onclick = async (ev) => {
  const m = ev.target.dataset?.rm;
  if (!m || !P) return;
  const leaving = m === myEmail();
  if (!confirm(leaving ? 'Leave this project?' : `Remove ${m}?`)) return;
  try {
    if (leaving) { dlg.close(); const pid = P.pid; location.hash = '#/'; await updateDoc(projDoc(pid), { members: arrayRemove(m) }); }
    else await updateDoc(projDoc(P.pid), { members: arrayRemove(m) });
  } catch (e) {
    toast(niceError(e));
  }
};

$('#btn-add-members').onclick = async () => {
  if (!P) return;
  const raw = $('#share-emails').value.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
  const bad = raw.filter((e) => !EMAIL_RE.test(e));
  const emails = [...new Set(raw.filter((e) => EMAIL_RE.test(e)))];
  if (bad.length) toast(`Skipped invalid: ${bad.join(', ')}`);
  if (!emails.length) return;
  try {
    await updateDoc(projDoc(P.pid), { members: arrayUnion(...emails) });
  } catch (e) {
    return toast(`Could not add: ${niceError(e)}`);
  }
  const link = `${location.origin}${location.pathname}#/p/${P.pid}`;
  const subject = `Invitation to collaborate on "${P.meta?.name}"`;
  const body = `Hi!\n\n${displayName(user)} invited you to edit the LaTeX project "${P.meta?.name}" on TeXTogether.\n\nOpen it here:\n${link}\n\nSign in with Google, or create an account with the email address this invitation was sent to.\n`;
  $('#invite-gmail').href = `https://mail.google.com/mail/?view=cm&fs=1&bcc=${enc(emails.join(','))}&su=${enc(subject)}&body=${enc(body)}`;
  $('#invite-mailto').href = `mailto:?bcc=${enc(emails.join(','))}&subject=${enc(subject)}&body=${enc(body)}`;
  $('#invite-copy').onclick = async () => {
    await navigator.clipboard.writeText(`To: ${emails.join(', ')}\nSubject: ${subject}\n\n${body}`);
    toast('Invitation copied');
  };
  $('#invite-actions').classList.remove('hidden');
  $('#share-emails').value = '';
};

window.addEventListener('beforeunload', () => {
  if (!P) return;
  P.files.forEach((F) => F.flush());
  if (P.presRef) deleteDoc(P.presRef).catch(() => {});
});
