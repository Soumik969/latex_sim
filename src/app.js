// TeXTogether: a collaborative LaTeX editor that runs as a static site (GitHub Pages).
// Firebase Auth = sign-in, Firebase Realtime Database = storage + live sync (via Yjs CRDT),
// texlive.net = LaTeX compiler (full TeX Live).
import { initializeApp } from 'firebase/app';
import {
  getAuth, connectAuthEmulator, GoogleAuthProvider, signInWithPopup, sendSignInLinkToEmail,
  isSignInWithEmailLink, signInWithEmailLink, onAuthStateChanged, signOut,
} from 'firebase/auth';
import {
  getDatabase, connectDatabaseEmulator, ref, set, get, update, remove, push, onValue, onChildAdded,
  onChildChanged, onChildRemoved, onDisconnect, serverTimestamp,
} from 'firebase/database';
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

// ---------- Firebase setup ----------
const cfg = window.FIREBASE_CONFIG;
if (!cfg || !cfg.apiKey || cfg.apiKey.startsWith('PASTE')) {
  $('#view-loading').innerHTML =
    '<div class="card"><h2>Almost there!</h2><p>Paste your Firebase config into <code>firebase-config.js</code>. See README.md for the 5-minute setup.</p></div>';
  throw new Error('Firebase is not configured');
}
const app = initializeApp(cfg);
const auth = getAuth(app);
const db = getDatabase(app);
if (cfg.useEmulators && location.hostname === 'localhost') { // local testing only
  connectAuthEmulator(auth, 'http://localhost:9099', { disableWarnings: true });
  connectDatabaseEmulator(db, 'localhost', 9000);
}

// Database keys cannot contain ".", so emails are stored with "." → ","
const ekey = (email) => email.trim().toLowerCase().replaceAll('.', ',');
const EMAIL_RE = /^[^@\s#$[\]/,]+@[^@\s#$[\]/,]+\.[^@\s#$[\]/,]+$/;

// base64 helpers for Yjs binary updates
function toB64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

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

// ---------- Auth ----------
let user = null;

async function finishEmailLink() {
  if (!isSignInWithEmailLink(auth, location.href)) return;
  let email = localStorage.getItem('emailForSignIn');
  if (!email) email = prompt('Please confirm your email address to finish signing in');
  if (!email) return;
  try {
    await signInWithEmailLink(auth, email, location.href);
    localStorage.removeItem('emailForSignIn');
  } catch (e) {
    toast(`Sign-in link failed: ${e.message}`);
  }
  const after = localStorage.getItem('afterLogin') || '#/';
  localStorage.removeItem('afterLogin');
  history.replaceState(null, '', location.pathname + after);
  route();
}

$('#btn-google').onclick = async () => {
  try {
    await signInWithPopup(auth, new GoogleAuthProvider());
  } catch (e) {
    toast(e.message);
  }
};

$('#form-email').onsubmit = async (ev) => {
  ev.preventDefault();
  const email = $('#login-email').value.trim().toLowerCase();
  try {
    await sendSignInLinkToEmail(auth, email, { url: location.origin + location.pathname, handleCodeInApp: true });
    localStorage.setItem('emailForSignIn', email);
    $('#login-msg').textContent = `Check ${email}: we sent you a sign-in link (look in spam too).`;
  } catch (e) {
    $('#login-msg').textContent = e.message;
  }
};

$('#btn-logout').onclick = () => signOut(auth);

onAuthStateChanged(auth, (u) => {
  user = u;
  route();
});
window.addEventListener('hashchange', route);
finishEmailLink();

function route() {
  if (isSignInWithEmailLink(auth, location.href) && !user) return; // finishEmailLink is handling it
  if (!user) {
    closeProject();
    if (location.hash.startsWith('#/p/')) localStorage.setItem('afterLogin', location.hash);
    show('login');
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

function showDash() {
  closeProject();
  show('dash');
  $('#me').textContent = user.email;
  if (dashUnsub) dashUnsub();
  const myKey = ekey(user.email);
  dashUnsub = onValue(ref(db, `userProjects/${myKey}`), async (snap) => {
    const ids = Object.keys(snap.val() || {});
    const metas = await Promise.all(ids.map((id) =>
      get(ref(db, `projects/${id}/meta`)).then((s) => (s.exists() ? { id, ...s.val() } : null)).catch(() => null)));
    // remove entries for projects that were deleted or that we were removed from
    ids.forEach((id, i) => { if (!metas[i]) remove(ref(db, `userProjects/${myKey}/${id}`)).catch(() => {}); });
    const list = metas.filter(Boolean).sort((a, b) => (b.created || 0) - (a.created || 0));
    $('#no-projects').classList.toggle('hidden', list.length > 0);
    $('#project-list').innerHTML = list.map((p) => `
      <li>
        <a href="#/p/${p.id}">${esc(p.name)}</a>
        <span class="muted small">${p.owner === user.uid ? 'You own this' : `Owner: ${esc(p.ownerEmail || '')}`}</span>
        ${p.owner === user.uid ? `<button data-del="${p.id}" title="Delete project">Delete</button>` : ''}
      </li>`).join('');
  });
}

$('#project-list').onclick = async (ev) => {
  const pid = ev.target.dataset?.del;
  if (!pid) return;
  if (!confirm('Delete this project for everyone? This cannot be undone.')) return;
  try {
    await remove(ref(db, `content/${pid}`));
    await remove(ref(db, `aware/${pid}`));
    await remove(ref(db, `projects/${pid}`));
    await remove(ref(db, `userProjects/${ekey(user.email)}/${pid}`));
    toast('Project deleted');
  } catch (e) {
    toast(e.message);
  }
};

$('#btn-new').onclick = async () => {
  const name = prompt('Project name', 'Untitled paper');
  if (!name) return;
  const pid = push(ref(db, 'projects')).key;
  const fid = push(ref(db, 'projects')).key;
  const me = ekey(user.email);
  try {
    await set(ref(db, `projects/${pid}`), {
      meta: { name: name.slice(0, 200), owner: user.uid, ownerEmail: user.email.toLowerCase(), mainFile: fid, engine: 'pdflatex', created: serverTimestamp() },
      members: { [me]: { email: user.email.toLowerCase(), added: serverTimestamp() } },
      files: { [fid]: { name: 'main.tex', created: serverTimestamp() } },
    });
    await set(ref(db, `userProjects/${me}/${pid}`), true);
    const d = new Y.Doc();
    d.getText('t').insert(0, TEMPLATE);
    await set(push(ref(db, `content/${pid}/${fid}`)), toB64(Y.encodeStateAsUpdate(d)));
    location.hash = `#/p/${pid}`;
  } catch (e) {
    toast(`Could not create project: ${e.message}`);
  }
};

// ---------- Project / editor ----------
let P = null; // current project state

function openProject(pid) {
  if (P && P.pid === pid) return;
  closeProject();
  if (dashUnsub) { dashUnsub(); dashUnsub = null; }
  show('editor');
  $('#editor').innerHTML = '<p class="editor-loading muted">Loading…</p>';
  $('#pdf-empty').classList.remove('hidden');
  const p = (P = { pid, unsubs: [], files: new Map(), active: null, meta: null, members: {}, view: null });
  const { color, light } = colorFor(user.uid);
  p.me = { name: displayName(user), color, colorLight: light };

  const denied = () => {
    if (P !== p) return;
    toast(`You don't have access to this project. Ask the owner to invite ${user.email}.`, 7000);
    location.hash = '#/';
  };

  p.unsubs.push(onValue(ref(db, `projects/${pid}/meta`), (s) => {
    if (!s.exists()) return denied();
    p.meta = s.val();
    $('#proj-name').textContent = p.meta.name;
    document.title = `${p.meta.name} · TeXTogether`;
    $('#engine').value = p.meta.engine || 'pdflatex';
    renderFiles();
  }, denied));

  p.unsubs.push(onValue(ref(db, `projects/${pid}/members`), (s) => {
    p.members = s.val() || {};
    renderMembers();
  }, () => {}));

  p.unsubs.push(onValue(ref(db, `projects/${pid}/files`), (s) => {
    const files = s.val() || {};
    for (const [fid, f] of Object.entries(files)) {
      if (!p.files.has(fid)) p.files.set(fid, startFileSync(p, fid, f.name));
      else p.files.get(fid).name = f.name;
    }
    for (const fid of [...p.files.keys()]) {
      if (!files[fid]) { p.files.get(fid).destroy(); p.files.delete(fid); }
    }
    if (!p.active || !p.files.has(p.active)) {
      const main = p.meta?.mainFile && files[p.meta.mainFile] ? p.meta.mainFile
        : Object.keys(files).find((k) => files[k].name === 'main.tex') || Object.keys(files)[0];
      if (main) selectFile(main);
    }
    renderFiles();
  }, () => {}));

  // presence: who is online in this project
  p.presRef = ref(db, `projects/${pid}/presence/${user.uid}`);
  p.unsubs.push(onValue(ref(db, `projects/${pid}/presence`), (s) => {
    const people = Object.entries(s.val() || {});
    $('#online').innerHTML = people.map(([, v]) => {
      const f = p.files.get(v.file);
      return `<span class="avatar" style="background:${esc(v.color)}" title="${esc(v.name)}${f ? ` · ${esc(f.name)}` : ''}">${esc(initials(v.name))}</span>`;
    }).join('');
  }, () => {}));
}

function updatePresence() {
  if (!P) return;
  if (!P.presSet) { P.presSet = true; onDisconnect(P.presRef).remove().catch(() => {}); }
  set(P.presRef, { name: P.me.name, color: P.me.color, file: P.active || '' }).catch(() => {});
}

function closeProject() {
  if (!P) return;
  const p = P;
  P = null;
  p.unsubs.forEach((u) => u());
  if (p.view) p.view.destroy();
  p.files.forEach((F) => F.destroy());
  if (p.presRef) { onDisconnect(p.presRef).cancel(); remove(p.presRef).catch(() => {}); }
  $('#editor').innerHTML = '';
  $('#file-list').innerHTML = '';
  $('#online').innerHTML = '';
  $('#pdf').src = 'about:blank';
  document.title = 'TeXTogether';
}

// One Yjs document per file, synced through the Realtime Database.
// Each local edit is pushed as a small binary update; everyone applies everyone's updates.
// Yjs (a CRDT) merges concurrent edits without conflicts.
function startFileSync(p, fid, name) {
  const ydoc = new Y.Doc();
  const ytext = ydoc.getText('t');
  const awareness = new awarenessProtocol.Awareness(ydoc);
  awareness.setLocalState(null);
  const F = { fid, name, ydoc, ytext, awareness, loaded: false, seen: new Set(), unsubs: [] };
  const cref = ref(db, `content/${p.pid}/${fid}`);

  // --- outgoing edits (batched) ---
  let pending = [];
  let timer = null;
  const flush = () => {
    clearTimeout(timer);
    timer = null;
    if (!pending.length) return;
    const u = Y.mergeUpdates(pending);
    pending = [];
    const r = push(cref);
    F.seen.add(r.key);
    set(r, toB64(u)).catch((e) => toast(`Could not save: ${e.message}`));
    maybeCompact();
  };
  ydoc.on('update', (u, origin) => {
    if (origin === 'remote') return;
    pending.push(u);
    if (!timer) timer = setTimeout(flush, 200);
  });

  // --- incoming edits ---
  F.unsubs.push(onChildAdded(cref, (s) => {
    if (F.seen.has(s.key)) return;
    F.seen.add(s.key);
    try { Y.applyUpdate(ydoc, fromB64(s.val()), 'remote'); } catch (e) { console.warn('bad update', e); }
  }, () => {}));
  // child events for existing data fire before this value event, so the doc is complete here
  onValue(cref, () => {
    F.loaded = true;
    if (P === p && p.active === fid && !p.view) mountEditor(F);
    maybeCompact();
  }, () => {}, { onlyOnce: true });

  // --- compaction: replace many small updates with one snapshot so loading stays fast ---
  let compacting = false;
  function maybeCompact() {
    if (compacting || !F.loaded || F.seen.size < 200) return;
    compacting = true;
    const changes = {};
    for (const k of F.seen) changes[k] = null; // only delete updates we have already applied
    const r = push(cref);
    changes[r.key] = toB64(Y.encodeStateAsUpdate(ydoc));
    F.seen = new Set([r.key]);
    update(cref, changes).catch(() => {}).finally(() => { compacting = false; });
  }

  // --- live cursors (Yjs awareness) ---
  const aref = ref(db, `aware/${p.pid}/${fid}`);
  const myARef = ref(db, `aware/${p.pid}/${fid}/${ydoc.clientID}`);
  onDisconnect(myARef).remove();
  let aTimer = null;
  const sendAwareness = () => {
    aTimer = null;
    if (awareness.getLocalState() === null) remove(myARef).catch(() => {});
    else set(myARef, toB64(awarenessProtocol.encodeAwarenessUpdate(awareness, [ydoc.clientID]))).catch(() => {});
  };
  awareness.on('update', ({ added, updated, removed }, origin) => {
    if (origin === 'remote') return;
    if (![...added, ...updated, ...removed].includes(ydoc.clientID)) return;
    if (!aTimer) aTimer = setTimeout(sendAwareness, 100);
  });
  const applyA = (s) => {
    if (s.key === String(ydoc.clientID)) return;
    try { awarenessProtocol.applyAwarenessUpdate(awareness, fromB64(s.val()), 'remote'); } catch { /* ignore */ }
  };
  F.unsubs.push(
    onChildAdded(aref, applyA, () => {}),
    onChildChanged(aref, applyA, () => {}),
    onChildRemoved(aref, (s) => awarenessProtocol.removeAwarenessStates(awareness, [Number(s.key)], 'remote'), () => {}),
  );

  F.destroy = () => {
    flush();
    clearTimeout(aTimer);
    F.unsubs.forEach((u) => u());
    onDisconnect(myARef).cancel();
    remove(myARef).catch(() => {});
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
  try {
    if (act === 'main') {
      await update(ref(db, `projects/${P.pid}/meta`), { mainFile: fid });
    } else if (act === 'rename') {
      const n = prompt('New file name', F.name)?.trim();
      if (!n || n === F.name) return;
      if (!FILE_RE.test(n)) return toast('Use a name like chapter1.tex or refs.bib');
      if ([...P.files.values()].some((G) => G.name === n)) return toast('A file with that name already exists');
      await update(ref(db, `projects/${P.pid}/files/${fid}`), { name: n });
    } else if (act === 'delete') {
      if (!confirm(`Delete ${F.name}?`)) return;
      await remove(ref(db, `projects/${P.pid}/files/${fid}`));
      await remove(ref(db, `content/${P.pid}/${fid}`));
    } else if (fid !== P.active) {
      selectFile(fid);
    }
  } catch (e) {
    toast(e.message);
  }
};

$('#btn-addfile').onclick = async () => {
  if (!P) return;
  const n = prompt('New file name (e.g. chapter1.tex, refs.bib)')?.trim();
  if (!n) return;
  if (!FILE_RE.test(n)) return toast('Use a name like chapter1.tex or refs.bib (text files only)');
  if ([...P.files.values()].some((G) => G.name === n)) return toast('A file with that name already exists');
  const r = push(ref(db, `projects/${P.pid}/files`));
  try {
    await set(r, { name: n, created: serverTimestamp() });
    selectFile(r.key);
  } catch (e) {
    toast(e.message);
  }
};

$('#proj-name').onclick = async () => {
  if (!P?.meta) return;
  const n = prompt('Rename project', P.meta.name)?.trim();
  if (n && n !== P.meta.name) update(ref(db, `projects/${P.pid}/meta`), { name: n.slice(0, 200) }).catch((e) => toast(e.message));
};

$('#engine').onchange = () => {
  if (P) update(ref(db, `projects/${P.pid}/meta`), { engine: $('#engine').value }).catch(() => {});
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
  autoTimer = setTimeout(() => compile(), 2000);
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
  if (!P) return;
  const isOwner = P.meta?.owner === user.uid;
  const me = ekey(user.email);
  const ownerKey = P.meta?.ownerEmail ? ekey(P.meta.ownerEmail) : null;
  $('#member-list').innerHTML = Object.entries(P.members)
    .sort((a, b) => (a[0] === ownerKey ? -1 : b[0] === ownerKey ? 1 : a[1].email.localeCompare(b[1].email)))
    .map(([k, m]) => `
      <li>
        <span class="email">${esc(m.email)}</span>
        ${k === ownerKey ? '<span class="tag">owner</span>' : ''}
        ${k === me ? '<span class="tag">you</span>' : ''}
        ${isOwner && k !== me ? `<button data-rm="${esc(k)}">Remove</button>` : ''}
        ${!isOwner && k === me ? `<button data-rm="${esc(k)}">Leave</button>` : ''}
      </li>`).join('');
}

$('#member-list').onclick = async (ev) => {
  const k = ev.target.dataset?.rm;
  if (!k || !P) return;
  const leaving = k === ekey(user.email);
  if (!confirm(leaving ? 'Leave this project?' : `Remove ${P.members[k]?.email}?`)) return;
  const pid = P.pid;
  try {
    await remove(ref(db, `userProjects/${k}/${pid}`));
    await remove(ref(db, `projects/${pid}/members/${k}`));
    if (leaving) { dlg.close(); location.hash = '#/'; }
  } catch (e) {
    toast(e.message);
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
    for (const e of emails) {
      await set(ref(db, `projects/${P.pid}/members/${ekey(e)}`), { email: e, addedBy: user.email.toLowerCase(), added: serverTimestamp() });
      await set(ref(db, `userProjects/${ekey(e)}/${P.pid}`), true);
    }
  } catch (e) {
    return toast(`Could not add: ${e.message}`);
  }
  const link = `${location.origin}${location.pathname}#/p/${P.pid}`;
  const subject = `Invitation to collaborate on "${P.meta?.name}"`;
  const body = `Hi!\n\n${displayName(user)} invited you to edit the LaTeX project "${P.meta?.name}" on TeXTogether.\n\nOpen it here:\n${link}\n\nSign in with the email address this invitation was sent to (with Google or with an email sign-in link).\n`;
  $('#invite-gmail').href = `https://mail.google.com/mail/?view=cm&fs=1&bcc=${enc(emails.join(','))}&su=${enc(subject)}&body=${enc(body)}`;
  $('#invite-mailto').href = `mailto:?bcc=${enc(emails.join(','))}&subject=${enc(subject)}&body=${enc(body)}`;
  $('#invite-copy').onclick = async () => {
    await navigator.clipboard.writeText(`To: ${emails.join(', ')}\nSubject: ${subject}\n\n${body}`);
    toast('Invitation copied');
  };
  $('#invite-actions').classList.remove('hidden');
  $('#share-emails').value = '';
};

window.addEventListener('beforeunload', () => P?.files.forEach((F) => F.destroy()));
