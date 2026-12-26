// The editor: one open project with its files, the PDF, comments, history, chat and settings.
// Edits are Yjs updates stored in Firestore, so everyone can type at the same time. app.js loads this file when a project opens.
import {
  doc, setDoc, getDoc, getDocs, updateDoc, deleteDoc, onSnapshot, query, where, orderBy, limit, limitToLast, writeBatch, serverTimestamp, arrayUnion, arrayRemove, Bytes,
} from 'firebase/firestore';
import * as Y from 'yjs';
import { yCollab } from 'y-codemirror.next';
import * as awarenessProtocol from 'y-protocols/awareness';
import { EditorView, basicSetup } from 'codemirror';
import { keymap, Decoration, gutter, GutterMarker, MatchDecorator, ViewPlugin } from '@codemirror/view';
import { EditorState, Prec, Compartment, StateEffect, StateField, ChangeSet, Transaction, RangeSet } from '@codemirror/state';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { StreamLanguage, HighlightStyle, syntaxHighlighting, foldAll, unfoldAll } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { startCompletion } from '@codemirror/autocomplete';
import { setDiagnostics, openLintPanel } from '@codemirror/lint';
import { vim } from '@replit/codemirror-vim';
import { diffLines } from 'diff';
import { signOf, saveCover } from './covers.js';
import { parseLog, countWords, explainError, inWords } from './latex.js';
import { mathPreview, macrosFrom, mathAt } from './mathpreview.js';
import { equationBlock, buildFigure, buildTable, parseTsv, labelFrom, hasPackage, packageSpot } from './insert.js';
import { myFigures, previewOf, fileFor, download, newerThan, plainName, commentsForGallery, sendComments } from './figures.js';
import { SYMBOL_GROUPS, ALL_SYMBOLS, findSymbols, symbolInsert } from './symbols.js';
import { imageToAsciiPdf, isImageName, mimeFor } from './images.js';
import { PdfView, firstPage } from './pdfview.js';
import { latexCompletions, COMMANDS } from './complete.js';
import { pushToGitHub, pullFromGitHub, parseRepo } from './github.js';
import { checkGrammar } from './grammar.js';
import { latexFolding } from './folding.js';
import {
  $, $$, ic, esc, enc, escRe, sleep, clamp, plural, isMac, KEY, isPhone, isTouch, show, settings, saveSettings, setTheme, isDark, whenThemeChanges, db, emulators,
  projDoc, filesCol, updatesCol, versionsCol, chunksCol, presenceCol, awareCol, commentsCol, changesCol, messagesCol, tsMs, handOver, downloadBlob, safeName,
  user, myEmail, EMAIL_RE, displayName, roleOf, ROLE, colorFor, face, avatar, learnName, personName, firstName, ago, agoShort, clock, fullDate, dayName, niceError, soon, GLASS, setGlass
} from './base.js';
import { store, PREVIEW, HOME } from './store.js';
import { toast, hideToast, undoable, finishUndo, openMenu, closeMenu, openPop, closePop, popOpen, placePop, openSheet, ask, nameInPlace, isNaming, oneStop, moveIn, pullDown, lowSheet } from './ui.js';
import {
  ext, isTextName, PATH_RE, FOLDER_RE, TEXT_EXT, cleanPath, MAX_UPLOAD, LARGE_TEXT, sha256, deleteAll, yUpdateFor, storeBinary, getBytes, hashOf, copyProject, zipBlob,
} from './files.js';

const none = (title, text = '') => `<div class="none"><b>${title}</b>${text}</div>`;
// words between backticks and LaTeX commands are shown as code
const coded = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/(^|[\s(“])(\\[A-Za-z]+(?:\{[^}\s]*\})*)(?![^<]*<\/code>)/g, '$1<code>$2</code>');
const edView = $('#view-editor'), panes = $('#panes'), pdfPane = $('#pdf-pane');
let P = null; // the open project

// ---------- Marks for comments and tracked changes ----------
const setMarks = StateEffect.define();
const trackEffect = StateEffect.define(); // value: [{type, from, to}] in new-doc coordinates
class Bubble extends GutterMarker { // the small mark at the right end of a line with comments
  constructor(id, tip) { super(); this.id = id; this.tip = tip; }
  eq(o) { return o.id === this.id && o.tip === this.tip; }
  toDOM() {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'bub'; b.title = this.tip; b.innerHTML = ic('note'); b.dataset.cid = this.id;
    b.setAttribute('aria-label', `Comment: ${this.tip}`);
    b.onclick = () => openThread(this.id);
    return b;
  }
}
function buildDeco(list) {
  const r = [];
  for (const m of list) {
    if (m.to <= m.from) continue;
    r.push(Decoration.mark({ class: `mk-${m.kind}${m.active ? ' mk-active' : ''}`, attributes: { title: m.title || '', 'data-mk': m.id } }).range(m.from, m.to));
  }
  return Decoration.set(r, true);
}
const marksField = StateField.define({
  create: () => ({ deco: Decoration.none, list: [], notes: RangeSet.empty }),
  update(v, tr) {
    let { deco, list, notes } = v;
    if (tr.docChanged) {
      deco = deco.map(tr.changes);
      notes = notes.map(tr.changes);
      list = list.map((r) => ({ ...r, from: tr.changes.mapPos(r.from, 1), to: tr.changes.mapPos(r.to, -1) }));
    }
    for (const e of tr.effects) {
      if (!e.is(setMarks)) continue;
      list = e.value;
      deco = buildDeco(list);
      const at = new Map(); // one mark per line: its first comment
      for (const c of list.filter((x) => x.kind === 'cmt').sort((a, b) => a.from - b.from)) {
        const line = tr.state.doc.lineAt(Math.min(c.to, tr.state.doc.length)).from;
        if (at.has(line)) at.get(line).n++; else at.set(line, { id: c.id, tip: c.title, n: 1 });
      }
      notes = RangeSet.of([...at].sort((a, b) => a[0] - b[0]).map(([pos, x]) => new Bubble(x.id, x.n > 1 ? `${x.n} comments` : x.tip).range(pos)));
    }
    return { deco, list, notes };
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
});
const notesGutter = gutter({ class: 'cm-notes', side: 'after', markers: (view) => view.state.field(marksField).notes });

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

// ---------- How the text looks ----------
const themeComp = new Compartment();
const fontComp = new Compartment();
const spellComp = new Compartment();
const keysComp = new Compartment();
const roComp = new Compartment();
const pairComp = new Compartment();
const chrome = (dark) => EditorView.theme({
  '&': { backgroundColor: 'var(--page)', color: 'var(--ink)' },
  '.cm-content': { caretColor: 'var(--blue)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--blue)', borderLeftWidth: '2px' },
  '.cm-gutters': { backgroundColor: 'var(--page)', color: 'var(--ink3)', border: 'none' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--ink)' },
  '.cm-activeLine': { backgroundColor: 'var(--f1)' }, // must stay see-through, or it hides the selection
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': { backgroundColor: 'var(--select)' },
  '.cm-selectionMatch': { backgroundColor: 'var(--f2)' },
  '&.cm-focused .cm-matchingBracket': { backgroundColor: 'var(--f2)', outline: '1px solid var(--line2)', borderRadius: '2px' },
  '.cm-searchMatch': { backgroundColor: 'var(--found)', borderRadius: '2px' },
  '.cm-searchMatch-selected': { backgroundColor: 'rgba(255, 170, 0, .6)' },
}, { dark });
const CODE = HighlightStyle.define([
  { tag: [t.tagName, t.macroName], color: 'var(--c-cmd)' },
  { tag: t.keyword, color: 'var(--c-cmd)' },
  { tag: [t.atom, t.typeName, t.className], color: 'var(--c-env)' },
  { tag: [t.bracket, t.brace, t.paren, t.squareBracket], color: 'var(--c-br)' },
  { tag: t.comment, color: 'var(--c-com)' },
  { tag: [t.number, t.literal], color: 'inherit' },
  { tag: [t.string, t.special(t.string)], color: 'var(--c-env)' },
  { tag: [t.variableName, t.special(t.variableName), t.meta], color: 'var(--c-math)' },
  { tag: t.invalid, color: 'var(--red)' },
]);
// maths between dollar signs in one colour, so that the eye finds it in the text (not in comments)
const mathFinder = new MatchDecorator({ regexp: /(?<![\\$])\$(?!\$)(?:\\.|[^$\\\n])+\$/g, decoration: (m, view, pos) => { const line = view.state.doc.lineAt(pos); return /(^|[^\\])%/.test(line.text.slice(0, pos - line.from)) ? null : Decoration.mark({ class: 'tok-math' }); } });
const mathColour = ViewPlugin.define((view) => ({ deco: mathFinder.createDeco(view), update(u) { this.deco = mathFinder.updateDeco(u, this.deco); } }), { decorations: (v) => v.deco });
const themeExt = () => [chrome(isDark()), syntaxHighlighting(CODE)];
const fontExt = () => EditorView.theme({ '&': { fontSize: `${settings.fontSize}px` } });
const spellExt = () => EditorView.contentAttributes.of({ ...(settings.spell ? { spellcheck: 'true' } : { spellcheck: 'false' }), autocorrect: 'off', autocapitalize: 'off' });
const keysExt = () => (settings.keys === 'vim' ? vim() : []);
const pairExt = () => (settings.brackets === false ? EditorState.languageData.of(() => [{ closeBrackets: { brackets: [] } }]) : []);
const roExt = () => (P?.readOnly ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : []);
function reconfigureEditor() {
  P?.view?.dispatch({ effects: [
    themeComp.reconfigure(themeExt()), fontComp.reconfigure(fontExt()), spellComp.reconfigure(spellExt()), keysComp.reconfigure(keysExt()), pairComp.reconfigure(pairExt()), roComp.reconfigure(roExt()),
  ] });
}
whenThemeChanges(reconfigureEditor);

// Fonts for the text. The ones marked web are loaded from Google Fonts when somebody picks them; JetBrains Mono and Inter are our own files.
const FONTS = [
  ['Code', [['JetBrains Mono'], ['Fira Code', 'web'], ['Source Code Pro', 'web'], ['IBM Plex Mono', 'web'], ['Roboto Mono', 'web'], ['Inconsolata', 'web'], ['Consolas'], ['Courier New']]],
  ['Reading', [['Inter'], ['Atkinson Hyperlegible', 'web'], ['Lora', 'web'], ['Merriweather', 'web'], ['Georgia'], ['Times New Roman'], ['Arial']]],
];
const editorFont = () => (settings.font === 'custom' ? settings.customFont : settings.font).replace(/[^\p{L}\p{N} ._-]/gu, '').trim();
async function applyFont() {
  const name = editorFont();
  if (name) document.documentElement.style.setProperty('--editor-font', `"${name}", var(--mono)`);
  else document.documentElement.style.removeProperty('--editor-font');
  reconfigureEditor(); // measure the text again
  if (FONTS.some(([, list]) => list.some(([n, web]) => n === name && web))) {
    const id = `font-${name.replace(/ /g, '-')}`;
    if (!document.getElementById(id)) {
      const link = Object.assign(document.createElement('link'), { id, rel: 'stylesheet', href: `https://fonts.googleapis.com/css2?family=${name.replace(/ /g, '+')}:wght@400;700&display=swap` });
      const loaded = new Promise((resolve) => { link.onload = link.onerror = resolve; });
      document.head.append(link);
      await loaded;
    }
  }
  await Promise.all([400, 700].map((w) => document.fonts.load(`${w} 14px ${name ? `"${name}"` : '"JetBrains Mono"'}`))).catch(() => {});
  if (editorFont() === name) reconfigureEditor(); // the letters have a new width now
}

// ---------- Opening and closing a project ----------
const HEARTBEAT = 60_000;
export function openProject(pid) {
  if (P && P.pid === pid) { show('editor'); if (P.files.size) setTimeout(takeSent, 60); return; }
  closeProject();
  show('editor');
  try { store.setItem('tt-recent', JSON.stringify([pid, ...JSON.parse(store.getItem('tt-recent') || '[]').filter((x) => x !== pid)].slice(0, 12))); } catch { /* only the order of a list */ }
  const p = (P = {
    pid, unsubs: [], files: new Map(), gone: new Set(), active: null, meta: null, view: null, presence: {}, panel: null,
    comments: new Map(), changes: new Map(), dirtyChanges: new Map(), messages: [], openFolders: new Set(),
    imgCache: new Map(), log: null, logEntries: [], readOnly: false, canComment: true, outcome: null, pdfAt: 0, drafts: new Map(), words: null,
  });
  const { color, light } = colorFor(myEmail()); // one person, one colour: always from the email
  p.me = { name: displayName(user), color, colorLight: light };
  learnName(myEmail(), user.displayName);
  p.openFolders = new Set(JSON.parse(store.getItem(`tt-open-${pid}`) || '[]'));
  p.tabs = JSON.parse(store.getItem(`tt-tabs-${pid}`) || '[]');
  $('#proj-name').textContent = '';
  $('#file-list').innerHTML = '';
  setTimeout(() => { if (P === p && !p.files.size) $('#file-list').innerHTML = [58, 44, 66, 38].map((w) => `<li aria-hidden="true"><i class="skel" style="width:15px;height:15px"></i><i class="skel" style="width:${w}%;height:9px"></i></li>`).join(''); }, 250);
  setPane('editor');
  openPanel(isPhone() ? 'files' : store.getItem('tt-side') || 'files', { quiet: true });
  resetPdf();
  renderCC();
  renderSave();

  const denied = () => {
    if (P !== p) return;
    toast(`You cannot open this project. Ask its owner to invite ${user.email}.`, 8000);
    location.hash = '#/';
  };
  p.unsubs.push(onSnapshot(projDoc(pid), (s) => {
    if (!s.exists()) return denied();
    const prevTrack = p.meta?.track;
    p.meta = s.data();
    // nothing to redraw when only the "last modified" stamp or the picture of the first page changed
    const key = JSON.stringify({ ...p.meta, updated: 0, updatedBy: 0, thumb: 0 });
    if (p.metaKey === key) return;
    p.metaKey = key;
    if (!p.meta.members.includes(myEmail())) return denied();
    if (p.meta.trashed) {
      toast(p.meta.owner === user.uid ? `“${p.meta.name}” is in your Trash. Restore it there to open it.` : `“${p.meta.name}” was deleted by its owner.`, 8000);
      location.hash = '#/';
      return;
    }
    const role = roleOf(p.meta, myEmail()), ro = role !== 'edit', roleChanged = p.role !== role;
    p.role = role;
    p.canComment = role !== 'view';
    if (ro !== p.readOnly) { p.readOnly = ro; reconfigureEditor(); }
    document.body.classList.toggle('readonly', ro);
    $('#btn-comment').classList.toggle('hidden', !p.canComment);
    $('#role-badge').classList.toggle('hidden', !ro);
    $('#role-badge').textContent = ROLE[role];
    if (!isNaming($('.ttl'))) $('#proj-name').textContent = p.meta.name;
    document.title = `${p.meta.name} · TeXTogether`;
    if (!p.filesStarted) startProjectListeners(p);
    if (prevTrack !== p.meta.track) updateStatus();
    renderFiles();
    renderCC();
    renderMembers();
    if (roleChanged || p.panel === 'review') renderPanel();
    if ($('#set-dlg').open) renderSettings();
    if (handOver.share === pid) { handOver.share = null; setTimeout(openShare, 60); }
    if (handOver.name === pid) { handOver.name = null; setTimeout(renameProject, 60); }
  }, denied));
}

// Started only after the project doc loaded, i.e. once we know we are a member.
function startProjectListeners(p) {
  p.filesStarted = true;
  const pid = p.pid;
  p.unsubs.push(onSnapshot(filesCol(pid), (snap) => {
    for (const ch of snap.docChanges()) {
      const fid = ch.doc.id, d = ch.doc.data();
      if (ch.type === 'removed') {
        p.files.get(fid)?.destroy();
        p.files.delete(fid);
        p.gone.delete(fid);
        continue;
      }
      const ex = p.files.get(fid);
      if (!ex) {
        if (d.folder) p.files.set(fid, { fid, pid, name: d.name, folder: true, loaded: true, destroy() {} });
        else if (d.binary) p.files.set(fid, { fid, pid, name: d.name, binary: true, data: d.data, size: d.size, mime: d.mime, hash: d.hash, largeText: d.largeText, fig: d.fig, loaded: true, destroy() {} });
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
      const docs = [...p.files.values()].filter((F) => !F.folder && !p.gone.has(F.fid)), last = p.files.get(store.getItem(`tt-active-${pid}`));
      const main = (last && !last.folder ? last : null) || p.files.get(p.meta?.mainFile) || docs.find((F) => F.name === 'main.tex') || docs[0];
      p.active = null;
      if (main) selectFile(main.fid);
    }
    renderFiles();
    renderCC();
    setTimeout(takeSent, 60);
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
      const d = ch.doc.data(), F = p.files.get(d.fid);
      if (!F || !F.ydoc || ch.doc.id === String(F.ydoc.clientID)) continue;
      if (ch.type === 'removed') {
        awarenessProtocol.removeAwarenessStates(F.awareness, [Number(ch.doc.id)], 'remote');
      } else if (d.u && d.ts?.toMillis && Date.now() - d.ts.toMillis() < 60_000) {
        try { awarenessProtocol.applyAwarenessUpdate(F.awareness, d.u.toUint8Array(), 'remote'); } catch { /* ignore */ }
      }
    }
  }, () => {}));

  p.unsubs.push(onSnapshot(commentsCol(pid), (snap) => {
    p.comments = new Map(snap.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));
    for (const c of p.comments.values()) { learnName(c.byEmail, c.name); (c.replies || []).forEach((r) => learnName(r.email, r.name)); }
    dots();
    scheduleMarks();
    tellGallery();
    if (p.panel === 'review') renderPanel();
    redrawThread();
  }, () => {}));

  p.unsubs.push(onSnapshot(changesCol(pid), (snap) => {
    p.changes = new Map(snap.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));
    for (const [id, c] of p.dirtyChanges) p.changes.set(id, c);
    dots();
    scheduleMarks();
    if (p.panel === 'review') renderPanel();
  }, () => {}));

  p.chatSeen = Number(store.getItem(`tt-chat-${pid}`) || 0);
  p.unsubs.push(onSnapshot(query(messagesCol(pid), orderBy('ts'), limitToLast(300)), (snap) => {
    p.messages = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (p.panel === 'chat' && sideShown()) markChatSeen();
    if (p.panel === 'chat') renderPanel();
    dots();
  }, () => {}));
}

function renderOnline() {
  if (!P) return;
  const now = Date.now();
  const here = Object.entries(P.presence).filter(([id, v]) => id !== user.uid && v.ts?.toMillis && now - v.ts.toMillis() < 2 * HEARTBEAT + 10_000).map(([, v]) => v);
  const html = here.slice(0, 4).map((v) => { const f = P.files.get(v.file); return face(v.name, v.color, { tip: `${v.name}${f ? `, in ${f.name}` : ''}` }); }).join('') + (here.length > 4 ? `<span class="more num" title="${esc(here.slice(4).map((v) => v.name).join('\n'))}">+${here.length - 4}</span>` : '');
  if (html !== P.onlineHtml) { P.onlineHtml = html; $('#online').innerHTML = html; }
}
function updatePresence() {
  if (!P?.presRef) return;
  setDoc(P.presRef, { name: P.me.name, color: P.me.color, file: P.active || '', ts: serverTimestamp() }).catch(() => {});
}

export function closeProject() {
  puts = []; drawPut();
  if (!P) return;
  const p = P;
  job?.ctl.abort();
  finishUndo();
  P = null;
  flushChanges(p);
  p.unsubs.forEach((u) => u());
  clearInterval(p.heartbeat);
  clearInterval(p.onlineTimer);
  p.view?.destroy();
  p.files.forEach((F) => F.destroy());
  touchProject(p, true);
  if (p.presRef) deleteDoc(p.presRef).catch(() => {});
  if (p.pdfUrl) URL.revokeObjectURL(p.pdfUrl);
  closePalette(false); closePop(); closeMenu();
  $$('#view-editor dialog[open], #set-dlg[open], #ver-dlg[open], #ins-dlg[open], #mine-dlg[open], #wc-dlg[open]').forEach((d) => d.close());
  $('#editor').innerHTML = ''; $('#file-list').innerHTML = ''; $('#tabs').innerHTML = ''; $('#outline-list').innerHTML = ''; $('#online').innerHTML = '';
  $$('.side > .panel:not(#panel-files)').forEach((x) => { x.innerHTML = ''; });
  resetPdf();
  document.body.classList.remove('readonly');
}

// ---------- Text files: live sync ----------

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
  const F = { fid, pid: p.pid, name, ydoc, ytext, awareness, loaded: false, seen: new Set(), unsubs: [], lastVersion: null };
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

// ---------- The file that is shown ----------
function selectFile(fid, force = false) {
  if (!P || !P.files.has(fid)) return;
  if (P.active === fid && !force) return;
  P.active = fid;
  if (!P.tabs.includes(fid)) P.tabs.push(fid);
  saveTabs();
  closeThread();
  if (P.view) { P.view.destroy(); P.view = null; }
  const F = P.files.get(fid);
  if (F.binary) showBinary(F);
  else if (F.loaded) mountEditor(F);
  else { $('#editor').innerHTML = ''; }
  const parts = F.name.split('/'); // show it in the tree
  for (let i = 1; i < parts.length; i++) P.openFolders.add(parts.slice(0, i).join('/'));
  renderFiles();
  updatePresence();
  updateStatus();
  renderCC();
  renderSave();
  if (['review', 'history'].includes(P.panel)) renderPanel();
}
async function showBinary(F) {
  for (const G of P.files.values()) if (G.awareness && G.awareness.getLocalState() !== null) G.awareness.setLocalState(null);
  const size = F.size > 1048576 ? `${(F.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((F.size || 0) / 1024))} KB`;
  const wait = setTimeout(() => { if (P?.active === F.fid) $('#editor').innerHTML = none('Loading…', `${esc(F.name)}, ${size}`); }, 200);
  let bytes;
  try { bytes = await getBytes(F); } catch (e) { clearTimeout(wait); if (P?.active === F.fid) $('#editor').innerHTML = none('This file could not be loaded', esc(e.message)); return; }
  clearTimeout(wait);
  if (P?.active !== F.fid) return;
  const mime = F.mime || mimeFor(F.name), url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const kind = F.largeText ? 'text' : mime === 'application/pdf' ? 'pdf' : isImageName(F.name) ? 'image' : 'other';
  const picture = kind === 'image' || kind === 'pdf';
  $('#editor').innerHTML = `<div class="bin">
    <header><b class="cut">${esc(F.name.split('/').pop())}</b><span class="quiet num">${size}</span><span class="grow"></span>${picture ? `<button type="button" id="bin-comments" class="btn">${ic('note')}Comments</button>` : ''}<a class="btn" href="${url}" download="${esc(F.name.split('/').pop())}">Download</a></header>
    <div id="bin-newer" class="note newer"></div>
    ${{ text: `<p class="quiet">This text file is large, so it is kept as a read-only file. Edit it on your computer and upload it again to change it.</p><pre>${kind === 'text' ? esc(new TextDecoder().decode(bytes).slice(0, 200000)) : ''}</pre>`, pdf: `<iframe src="${url}" title="${esc(F.name)}"></iframe>`, image: `<div class="shown"><img src="${url}" alt="${esc(F.name)}"></div>`, other: `<p class="quiet">There is no preview for this kind of file. It is sent along when the project is compiled on a server or on this computer.</p>` }[kind]}
    ${picture ? `<p class="quiet">In the text: <code>\\includegraphics[width=\\linewidth]{${esc(F.name)}}</code></p>` : ''}</div>`;
  $('#bin-comments')?.addEventListener('click', () => { openPanel('comments'); $('#pic-new')?.focus(); });
  showNewer();
}
function mountEditor(F) {
  const p = P;
  if (p.view) { p.view.destroy(); p.view = null; }
  for (const G of p.files.values()) if (G !== F && G.awareness && G.awareness.getLocalState() !== null) G.awareness.setLocalState(null);
  F.awareness.setLocalState({ user: { name: p.me.name, color: p.me.color, colorLight: p.me.colorLight } });
  $('#editor').innerHTML = '';
  const undoManager = new Y.UndoManager(F.ytext), run = (fn) => () => { fn(); return true; };
  p.view = new EditorView({
    parent: $('#editor'),
    state: EditorState.create({
      doc: F.ytext.toString(),
      extensions: [
        errGutter,
        keysComp.of(keysExt()),
        Prec.highest(keymap.of([{ key: 'Mod-s', run: run(() => compile()) }, { key: 'Mod-Enter', run: run(() => compile()) }])),
        pairComp.of(pairExt()),
        basicSetup,
        StreamLanguage.define(stex),
        latexFolding,
        mathColour,
        EditorState.languageData.of(() => LATEX_COMPLETE),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ 'aria-label': `Source of ${F.name}` }),
        themeComp.of(themeExt()), fontComp.of(fontExt()), spellComp.of(spellExt()), roComp.of(roExt()),
        marksField,
        notesGutter,
        errField,
        mathPreview({ enabled: () => settings.mathPreview, macros: editorMacros }),
        trackFilter,
        yCollab(F.ytext, F.awareness, { undoManager }),
        EditorView.updateListener.of((u) => {
          for (const tr of u.transactions) for (const e of tr.effects) if (e.is(trackEffect)) recordTracked(F, e.value);
          if (u.docChanged && u.transactions.some((x) => x.isUserEvent('input') || x.isUserEvent('delete'))) scheduleAuto();
          if (u.selectionSet || u.docChanged) { updateStatus(); markOutline(); }
          if (u.docChanged) { scheduleOutline(); scheduleWords(); }
          if (u.focusChanged) keyRow();
          if (popOpen($('#cmt-pop')) && (u.docChanged || u.geometryChanged)) setTimeout(placePop, 0);
        }),
        EditorView.domEventHandlers({
          paste: (e, view) => pasteImages([...(e.clipboardData?.files || [])], view, null, e),
          drop: (e, view) => pasteImages([...(e.dataTransfer?.files || [])], view, view.posAtCoords({ x: e.clientX, y: e.clientY }), e),
          click: (e) => {
            const id = e.target.closest?.('[data-mk]')?.getAttribute('data-mk');
            if (id && P.view.state.selection.main.empty) { if (P.comments.has(id)) openThread(id); else if (P.changes.has(id)) showChange(id); }
            return false;
          },
        }),
      ],
    }),
  });
  scheduleMarks();
  showErrMarks();
  updateStatus();
  scheduleWords();
  if (!p.readOnly && !isTouch() && !isNaming() && !$('dialog[open]')) p.view.focus();
}

// ---------- Marks in the text ----------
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
    if (c.fid !== F.fid || c.resolved || P.gone.has(c.id)) continue;
    const a = relAbs(F, c.from);
    const b = relAbs(F, c.to);
    if (a != null && b != null && b > a) list.push({ id: c.id, kind: 'cmt', from: a, to: b, title: `${c.name}: ${c.text.length > 160 ? `${c.text.slice(0, 160)}…` : c.text}`, active: c.id === P.activeComment });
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
  dots();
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

// ---------- Saved, saving, offline ----------
// Edits are stored in this browser first (Firestore's offline cache) and then uploaded.
const SAVE = { dirty: new Set(), inflight: 0, since: 0, error: null, errorFile: null };
function renderSave() {
  const e = $('#save-state');
  if (!P) return;
  const busy = SAVE.dirty.size > 0 || SAVE.inflight > 0;
  let cls = '', text = 'Saved', title = '';
  if (SAVE.error && busy) { cls = 'err'; text = 'Not saved'; title = `${SAVE.error} Your changes are kept in this browser and are sent again soon. Do not clear your browser data.`; }
  else if (!navigator.onLine) { cls = busy ? 'warn' : ''; text = busy ? 'Kept on this computer until you are back online' : 'Offline'; title = 'You can go on writing. Changes are sent when you are back online.'; }
  else if (SAVE.inflight && SAVE.since && Date.now() - SAVE.since > 8000) { cls = 'warn'; text = 'Waiting for the connection…'; title = 'Changes are kept in this browser and are sent as soon as it works again.'; }
  else if (busy) text = 'Saving…';
  if (isPhone()) { // the small line also tells how compiling goes; there is no room for the capsule
    if (job) text = `${job.phase} ${seconds(performance.now() - job.t0)} s`;
    else if (document.body.dataset.pane === 'pdf' && P.outcome?.text) ({ text } = P.outcome);
    const F = P.files.get(P.active);
    if (!isNaming($('.ttl'))) $('#proj-name').textContent = document.body.dataset.pane === 'pdf' || !F ? P.meta?.name || '' : F.name.split('/').pop();
  }
  if (e.textContent !== text) e.textContent = text;
  e.className = cls; e.title = title;
}
setInterval(renderSave, 2000);
addEventListener('online', () => { renderSave(); renderCC(); });
addEventListener('offline', () => { renderSave(); renderCC(); });

// ---------- Tabs of open files ----------
function saveTabs() {
  store.setItem(`tt-tabs-${P.pid}`, JSON.stringify(P.tabs));
  if (P.active) store.setItem(`tt-active-${P.pid}`, P.active);
}
const openTabs = () => P.tabs.filter((fid) => P.files.has(fid) && !P.files.get(fid).folder && !P.gone.has(fid));
function closeTab(fid) {
  const tabs = openTabs(), i = tabs.indexOf(fid);
  if (i < 0 || tabs.length < 2) return;
  P.tabs = P.tabs.filter((x) => x !== fid);
  saveTabs();
  if (P.active === fid) { P.active = null; selectFile(tabs[i ? i - 1 : 1]); } else renderTabs();
}
const fileIcon = (F) => (F.folder ? 'folder' : F.binary && !F.largeText ? (/\.pdf$/i.test(F.name) ? 'pdf' : isImageName(F.name) ? 'image' : 'file') : ext(F.name) === 'bib' ? 'book' : 'doc');
let tabsHtml = '';
function renderTabs() {
  if (!P) return;
  const tabs = openTabs(), names = tabs.map((fid) => P.files.get(fid).name.split('/').pop());
  const html = tabs.map((fid, i) => {
    const F = P.files.get(fid), on = fid === P.active, twin = names.filter((n) => n === names[i]).length > 1 && F.name.includes('/');
    return `<div role="tab" class="ftab${on ? ' active' : ''}" aria-selected="${on}" tabindex="${on ? 0 : -1}" data-fid="${fid}" title="${esc(F.name)}">${ic(fileIcon(F))}<span class="cut">${esc(names[i])}${twin ? ` <span class="quiet">${esc(F.name.split('/').slice(-2)[0])}</span>` : ''}</span>${tabs.length > 1 ? `<button type="button" class="cl" tabindex="-1" title="Close" aria-label="Close ${esc(names[i])}">${ic('x')}</button>` : ''}</div>`;
  }).join('');
  if (html === tabsHtml && $('#tabs').firstChild) return;
  const had = $('#tabs').contains(document.activeElement);
  tabsHtml = html;
  $('#tabs').innerHTML = html;
  const on = $('#tabs .active');
  on?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (had) on?.focus();
}
$('#tabs').addEventListener('click', (e) => { const x = e.target.closest('.ftab'); if (!x) return; if (e.target.closest('.cl')) closeTab(x.dataset.fid); else selectFile(x.dataset.fid); });
$('#tabs').addEventListener('auxclick', (e) => { const x = e.target.closest('.ftab'); if (x && e.button === 1) { e.preventDefault(); closeTab(x.dataset.fid); } });
$('#tabs').addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
$('#tabs').addEventListener('keydown', (e) => {
  const to = moveIn($('#tabs'), '.ftab', e, { across: true }), x = e.target.closest('.ftab');
  if (to) selectFile(to.dataset.fid);
  else if (e.key === 'Delete' && x) closeTab(x.dataset.fid);
  else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); P.view?.focus(); }
});

// ---------- The files, as a tree ----------
function buildTree() {
  const root = { folders: new Map(), files: [] };
  const ensure = (path) => {
    let node = root, acc = '';
    for (const part of path.split('/')) {
      acc = acc ? `${acc}/${part}` : part;
      if (!node.folders.has(part)) node.folders.set(part, { path: acc, folders: new Map(), files: [] });
      node = node.folders.get(part);
    }
    return node;
  };
  for (const F of P.files.values()) {
    if (P.gone.has(F.fid)) continue;
    if (F.folder) { ensure(F.name).placeholder = F.fid; continue; }
    const i = F.name.lastIndexOf('/');
    (i < 0 ? root : ensure(F.name.slice(0, i))).files.push(F);
  }
  return root;
}
const tree = $('#file-list');
let treeHtml = '', treeLater = false;
function renderFiles() {
  if (!P?.meta) return;
  renderTabs();
  scheduleOutline();
  if (isNaming(tree) || $('.menuopen', tree)) { treeLater = true; return; } // not under somebody's fingers
  treeLater = false;
  const mainFid = P.meta.mainFile, ro = P.readOnly, html = [], by = (a, b) => a.localeCompare(b, undefined, { numeric: true });
  const more = (what) => `<button type="button" class="ib" data-act="more" tabindex="-1" title="More" aria-label="More for ${esc(what)}" aria-haspopup="menu">${ic('dots')}</button>`;
  const walk = (node, d) => {
    for (const [name, f] of [...node.folders.entries()].sort((a, b) => by(a[0], b[0]))) {
      const open = P.openFolders.has(f.path);
      html.push(`<li role="treeitem" class="folder" aria-expanded="${open}" aria-level="${d + 1}" data-folder="${esc(f.path)}" style="--d:${d}" tabindex="-1"${ro ? '' : ' draggable="true"'}>${ic('right', 'tw')}${ic('folder')}<span class="fname cut">${esc(name)}</span>${ro ? '' : more(name)}</li>`);
      if (open) walk(f, d + 1);
    }
    for (const F of node.files.sort((a, b) => by(a.name, b.name))) {
      const base = F.name.split('/').pop(), on = F.fid === P.active;
      html.push(`<li role="treeitem" class="${on ? 'active' : ''}" aria-selected="${on}" aria-level="${d + 1}" data-fid="${F.fid}" style="--d:${d}" tabindex="-1"${ro ? '' : ' draggable="true"'}>${ic(fileIcon(F))}<span class="fname cut">${esc(base)}</span>${F.fid === mainFid ? '<small title="The file that is compiled">Main</small>' : ''}${!ro && newerThan(F.fig, mine.list) ? `<button type="button" data-act="newer" class="ib newer" tabindex="-1" title="Your figure gallery has a newer version. Click to use it.">${ic('restore')}</button>` : ''}${more(base)}</li>`);
    }
  };
  walk(buildTree(), 0);
  const now = html.join('') || '<li class="none">No files yet</li>';
  if (now === treeHtml && tree.firstChild) return;
  const at = document.activeElement?.closest?.('#file-list li'), key = at && (at.dataset.fid ? `[data-fid="${at.dataset.fid}"]` : `[data-folder="${CSS.escape(at.dataset.folder || '')}"]`);
  treeHtml = now;
  tree.innerHTML = now;
  oneStop(tree, 'li[role]', key ? $(key, tree) : $('li.active', tree));
  if (key) $(key, tree)?.focus({ preventScroll: true });
}
const afterTree = () => { if (treeLater) renderFiles(); };
// Safari types into the text also when something else has the focus, such as a file in the list or a menu: the letters would land in the paper.
edView.addEventListener('beforeinput', (e) => {
  const text = e.target.closest?.('.cm-content');
  if (text && !text.contains(document.activeElement) && e.inputType !== 'insertFromDrop') { e.preventDefault(); e.stopPropagation(); }
}, true);

const saveOpenFolders = () => store.setItem(`tt-open-${P.pid}`, JSON.stringify([...P.openFolders]));
const filesIn = (folder) => [...P.files.values()].filter((F) => F.name === folder || F.name.startsWith(`${folder}/`));
const nameTaken = (n, but = null) => [...P.files.values()].some((G) => G.name === n && G.fid !== but && !P.gone.has(G.fid));
function toggleFolder(path, open = !P.openFolders.has(path)) {
  if (open) P.openFolders.add(path); else P.openFolders.delete(path);
  saveOpenFolders();
  renderFiles();
}
const dirOf = (n) => (n.includes('/') ? n.slice(0, n.lastIndexOf('/') + 1) : '');
// what is wrong with a name, and one that works
const plain = (s) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '-').replace(/[^A-Za-z0-9_./-]+/g, '-').replace(/-{2,}/g, '-').replace(/(^|\/)[-.]+/g, '$1').replace(/-+(\.|$)/g, '$1');
function wrongName(typed, { dir = '', but = null, F = null, folder = false }) {
  const v = typed.replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''), full = v.includes('/') ? v : dir + v, better = plain(v);
  const fix = better && better !== v && (folder ? FOLDER_RE : PATH_RE).test(better.includes('/') ? better : dir + better) && !nameTaken(better.includes('/') ? better : dir + better, but) ? better : '';
  if (/\s/.test(v)) return { text: `${folder ? 'Folder' : 'File'} names cannot contain spaces.`, fix };
  if (!(folder ? FOLDER_RE : PATH_RE).test(full)) return { text: folder ? 'Use letters, digits, - _ and dots.' : v.includes('.') ? 'Use letters, digits, - _ and dots.' : 'Add the kind of file at the end, such as .tex.', fix };
  if (folder) return filesIn(full).some((G) => G.fid !== but) && full !== F ? 'There is already a folder with this name.' : '';
  if (F && (F.binary ? ext(full) !== ext(F.name) : !isTextName(full))) return { text: F.binary ? `Keep .${ext(F.name)} at the end, so that it stays the same kind of file.` : `This has to stay a text file, such as .${ext(F.name)}.`, fix: `${v.replace(/\.[^./]*$/, '')}.${ext(F.name)}` };
  if (!F && !isTextName(full)) return `New files are text files: ${TEXT_EXT.slice(0, 6).map((x) => `.${x}`).join(' ')} and others. Upload pictures instead.`;
  return nameTaken(full, but) ? 'There is already a file with this name.' : '';
}
const withDir = (v, dir) => { const n = cleanPath(v); return n.includes('/') ? n : dir + n; };
function renameFile(F) {
  const e = $(`li[data-fid="${F.fid}"] .fname`, tree), dir = dirOf(F.name);
  if (!e) return;
  nameInPlace(e, { value: F.name.split('/').pop(), stem: true, label: 'File name', check: (v) => wrongName(v, { dir, but: F.fid, F }), save: (v) => { const n = withDir(v, dir); F.name = n; renderFiles(); return updateDoc(doc(filesCol(P.pid), F.fid), { name: n }); }, done: () => { treeHtml = ''; renderFiles(); $(`li[data-fid="${F.fid}"]`, tree)?.focus(); } });
}
async function moveFolder(folder, n) {
  const list = filesIn(folder), b = writeBatch(db);
  for (const F of list) { const to = n + F.name.slice(folder.length); b.update(doc(filesCol(P.pid), F.fid), { name: to }); F.name = to; }
  P.openFolders.delete(folder); P.openFolders.add(n);
  saveOpenFolders();
  renderFiles();
  await b.commit();
}
function renameFolder(folder) {
  const e = $(`li[data-folder="${CSS.escape(folder)}"] .fname`, tree), dir = dirOf(folder);
  if (!e) return;
  nameInPlace(e, { value: folder.split('/').pop(), label: 'Folder name', check: (v) => wrongName(v, { dir, folder: true, F: folder }), save: (v) => moveFolder(folder, withDir(v, dir)), done: () => { treeHtml = ''; renderFiles(); } });
}
// a new line in the list, in the folder it belongs to, with its name ready to be typed
function newThing(folder, dir = '') {
  if (!P || P.readOnly) return;
  if (dir) { P.openFolders.add(dir); saveOpenFolders(); }
  openPanel('files');
  layShut('files', false);
  treeHtml = ''; renderFiles();
  const li = document.createElement('li'), d = dir ? dir.split('/').length : 0, base = dir ? `${dir}/` : '';
  li.style.setProperty('--d', d);
  li.innerHTML = `${folder ? ic('right', 'tw') : ''}${ic(folder ? 'folder' : 'doc')}<span class="fname"></span>`;
  const after = dir ? [...$$('li', tree)].filter((x) => x.dataset.folder === dir || (x.dataset.folder || P.files.get(x.dataset.fid)?.name || '').startsWith(base)).at(-1) : null;
  if (after) after.after(li); else tree.append(li);
  li.scrollIntoView({ block: 'nearest' });
  const full = (v) => (folder || v.includes('.') ? v : `${v}.tex`); // "appendix" becomes appendix.tex
  nameInPlace($('.fname', li), {
    value: '', place: folder ? 'figures' : 'appendix.tex', label: folder ? 'Name of the folder' : 'Name of the file',
    check: (v) => wrongName(full(v), { dir: base, folder }),
    save: async (v) => {
      const n = withDir(full(v), base);
      if (folder) { P.openFolders.add(n); saveOpenFolders(); await setDoc(doc(filesCol(P.pid)), { name: n, folder: true, created: serverTimestamp() }); return; }
      const r = doc(filesCol(P.pid));
      const p = P, sent = setDoc(r, { name: n, created: serverTimestamp() }); // it is in the list at once; the server may answer later
      sent.catch((e) => toast(niceError(e)));
      for (let i = 0; i < 40 && P === p && !P.files.has(r.id); i++) await sleep(50);
      if (P !== p || !P.files.has(r.id)) return;
      selectFile(r.id);
      showSource();
    },
    done: () => { li.remove(); treeHtml = ''; renderFiles(); },
  });
}
async function deleteFile(F, pid = P.pid) {
  if (!F.folder && !F.binary) {
    await deleteAll((await getDocs(updatesCol(pid, F.fid))).docs);
    await deleteAll((await getDocs(versionsCol(pid, F.fid))).docs);
  }
  if (F.binary && !F.data) await deleteAll((await getDocs(chunksCol(pid, F.fid))).docs);
  if (!F.folder && !F.binary) await deleteDoc(doc(chunksCol(pid, F.fid), 'cover')).catch(() => {}); // it was the main file once
  await deleteDoc(doc(filesCol(pid), F.fid));
}
function removeFiles(list, text) {
  const p = P, was = p.active, pid = p.pid;
  undoable({
    text,
    hide: () => {
      list.forEach((F) => p.gone.add(F.fid));
      if (p.gone.has(p.active)) { const next = openTabs().at(-1) || p.meta.mainFile; p.active = null; if (p.view) { p.view.destroy(); p.view = null; } selectFile(next); }
      renderFiles();
    },
    show: () => { list.forEach((F) => p.gone.delete(F.fid)); if (P === p) { renderFiles(); if (list.some((F) => F.fid === was)) selectFile(was); } },
    run: async () => { for (const F of list) await deleteFile(F, pid); },
  });
}
function fileMenu(li, at = null) {
  const btn = $('[data-act=more]', li), folder = li.dataset.folder, F = P.files.get(li.dataset.fid), ro = P.readOnly;
  const holdsMain = folder != null && filesIn(folder).some((G) => G.fid === P.meta.mainFile);
  const items = folder != null ? [
    { act: 'newin', icon: 'fileplus', label: 'New file here', run: () => newThing(false, folder) },
    { act: 'uploadin', icon: 'upload', label: 'Upload here…', run: () => { uploadTarget = folder; $('#upload-input').click(); } }, '-',
    { act: 'rename', icon: 'pencil', label: 'Rename', key: 'F2', run: () => renameFolder(folder) },
    { act: 'delete', icon: 'trash', label: 'Delete', key: 'Del', bad: true, off: holdsMain ? 'It holds the main file. Choose another main file first.' : '', run: () => removeFiles(filesIn(folder), `Deleted ${folder.split('/').pop()}`) },
  ] : [
    !ro && { act: 'rename', icon: 'pencil', label: 'Rename', key: 'F2', run: () => renameFile(F) },
    !ro && ext(F.name) === 'tex' && F.fid !== P.meta.mainFile && { act: 'main', icon: 'star', label: 'Make this the main file', run: () => updateDoc(projDoc(P.pid), { mainFile: F.fid }).catch((e) => toast(niceError(e))) },
    { act: 'download', icon: 'download', label: 'Download', run: async () => { try { downloadBlob(new Blob([F.binary ? await getBytes(F) : F.ytext.toString()], { type: F.mime || 'text/plain' }), F.name.split('/').pop()); } catch (e) { toast(niceError(e)); } } },
    !ro && '-',
    !ro && { act: 'delete', icon: 'trash', label: 'Delete', key: 'Del', bad: true, off: F.fid === P.meta.mainFile ? 'This is the main file. Choose another one first.' : '', run: () => removeFiles([F], `Deleted ${F.name.split('/').pop()}`) },
  ];
  li.classList.add('menuopen');
  openMenu(btn || li, items, { at, label: folder ?? F.name, onClose: () => { li.classList.remove('menuopen'); setTimeout(afterTree, 0); } });
}
tree.addEventListener('click', async (e) => {
  const li = e.target.closest('li[role]');
  if (!li || !P) return;
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'more') return fileMenu(li);
  if (act === 'newer') { try { await useNewer(P.files.get(li.dataset.fid)); } catch (er) { toast(niceError(er)); } return; }
  oneStop(tree, 'li[role]', li);
  if (li.dataset.folder != null) return toggleFolder(li.dataset.folder);
  selectFile(li.dataset.fid);
  showSource();
});
tree.addEventListener('contextmenu', (e) => { const li = e.target.closest('li[role]'); if (li && !(P.readOnly && li.dataset.folder != null)) { e.preventDefault(); fileMenu(li, isPhone() ? null : { x: e.clientX, y: e.clientY }); } });
let typed = '', typedAt = 0;
tree.addEventListener('keydown', (e) => {
  const li = e.target.closest('li[role]');
  if (!li || e.target.matches('input') || moveIn(tree, 'li[role]', e)) return;
  const folder = li.dataset.folder, F = P.files.get(li.dataset.fid), path = folder ?? F?.name, edit = !P.readOnly;
  const go = {
    Enter: () => (folder != null ? toggleFolder(folder) : (selectFile(F.fid), P.view?.focus())), ' ': () => (folder != null ? toggleFolder(folder) : selectFile(F.fid)),
    ArrowRight: () => (folder != null && !P.openFolders.has(folder) ? toggleFolder(folder, true) : null),
    ArrowLeft: () => { if (folder != null && P.openFolders.has(folder)) return toggleFolder(folder, false); const up = path.split('/').slice(0, -1).join('/'), x = up && $(`li[data-folder="${CSS.escape(up)}"]`, tree); if (x) { oneStop(tree, 'li[role]', x); x.focus(); } },
    F2: () => edit && (folder != null ? renameFolder(folder) : renameFile(F)),
    Delete: () => { if (!edit) return; const list = folder != null ? filesIn(folder) : [F]; if (list.some((G) => G.fid === P.meta.mainFile)) toast('The main file stays. Choose another main file first.'); else removeFiles(list, `Deleted ${path.split('/').pop()}`); },
    ContextMenu: () => fileMenu(li),
  }[e.key];
  if (e.key === 'F10' && e.shiftKey) { e.preventDefault(); return fileMenu(li); }
  if (go) { e.preventDefault(); go(); return; }
  if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { // typing jumps to a name
    e.preventDefault();
    typed = Date.now() - typedAt > 700 ? e.key : typed + e.key; typedAt = Date.now();
    const x = $$('li[role]', tree).find((y) => $('.fname', y).textContent.toLowerCase().startsWith(typed.toLowerCase()));
    if (x) { oneStop(tree, 'li[role]', x); x.focus(); }
  }
});
$('#btn-add').onclick = (e) => openMenu(e.currentTarget, [
  { act: 'newfile', icon: 'fileplus', label: 'New file', run: () => newThing(false) }, { act: 'newfolder', icon: 'folderplus', label: 'New folder', run: () => newThing(true) },
  { act: 'upload', icon: 'upload', label: 'Upload…', run: () => { uploadTarget = ''; $('#upload-input').click(); } },
], { label: 'Add' });

// drag a file onto a folder to move it; drop files of this computer to upload them
let uploadTarget = '', lifted = null;
$('#upload-input').onchange = async (e) => { const list = [...e.target.files]; e.target.value = ''; await uploadFiles(list.map((f) => ({ file: f, path: f.name })), uploadTarget); };
const filesPane = $('#panel-files');
const folderAt = (e) => { const li = e.target.closest('#file-list li[role]'); return !li ? '' : li.dataset.folder ?? dirOf(P.files.get(li.dataset.fid)?.name || '').slice(0, -1); };
const fromHere = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
tree.addEventListener('dragstart', (e) => { const li = e.target.closest('li[role]'); if (!li || P.readOnly) return; lifted = li.dataset.folder ?? P.files.get(li.dataset.fid).name; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', lifted); li.classList.add('lifted'); });
tree.addEventListener('dragend', () => { lifted = null; unmark(); $$('.lifted', tree).forEach((x) => x.classList.remove('lifted')); });
const unmark = () => { filesPane.classList.remove('drop'); $$('.drop', filesPane).forEach((x) => x.classList.remove('drop')); };
const canGo = (to) => lifted != null && dirOf(lifted).slice(0, -1) !== to && to !== lifted && !to.startsWith(`${lifted}/`);
filesPane.addEventListener('dragover', (e) => {
  if (!P || P.readOnly || !(fromHere(e) || lifted != null)) return;
  const to = folderAt(e);
  unmark();
  if (lifted != null && !canGo(to)) return;
  e.preventDefault();
  const li = to && $(`li[data-folder="${CSS.escape(to)}"]`, tree);
  if (li) li.classList.add('drop'); else filesPane.classList.add('drop');
});
filesPane.addEventListener('dragleave', (e) => { if (!filesPane.contains(e.relatedTarget)) unmark(); });
filesPane.addEventListener('drop', async (e) => {
  if (!P || P.readOnly) return;
  const to = folderAt(e), what = lifted;
  unmark();
  if (what != null) {
    if (!canGo(to)) return;
    e.preventDefault();
    lifted = null;
    const n = (to ? `${to}/` : '') + what.split('/').pop();
    if (nameTaken(n) || filesIn(n).length) return toast(`There is already ${n.split('/').pop()} in ${to || 'the project'}`);
    try {
      const F = [...P.files.values()].find((G) => G.name === what && !G.folder);
      if (F) { F.name = n; if (to) P.openFolders.add(to); renderFiles(); await updateDoc(doc(filesCol(P.pid), F.fid), { name: n }); } else await moveFolder(what, n);
      toast(`Moved to ${to || 'the top'}. Paths in the text that name it have to change too`);
    } catch (er) { toast(niceError(er)); }
    return;
  }
  if (!fromHere(e)) return;
  e.preventDefault();
  const items = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean), out = []; // folders too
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
  await uploadFiles(out, to);
});
async function uploadFiles(list, folder) {
  if (!P || !list.length) return;
  const pid = P.pid, problems = [];
  let done = 0, last = '';
  for (const { file, path } of list) {
    const name = cleanPath(folder ? `${folder}/${path}` : path);
    if (/(^|\/)(\.|__MACOSX)/.test(name)) continue;
    if (!PATH_RE.test(name)) { problems.push(`${path} has a name that does not work here`); continue; }
    try {
      const existing = [...P.files.values()].find((G) => G.name === name);
      if (file.size > MAX_UPLOAD) { problems.push(`${path} is larger than ${MAX_UPLOAD / 1048576} MB`); continue; }
      if (isTextName(name) && file.size <= LARGE_TEXT) {
        const text = await file.text();
        if (existing?.ytext) {
          if (existing.ytext.toString() !== text) await soon(saveVersion(existing, 'Before upload')).catch(() => {});
          existing.ydoc.transact(() => { existing.ytext.delete(0, existing.ytext.length); existing.ytext.insert(0, text); }, 'upload');
        } else if (!existing) {
          const r = doc(filesCol(pid)), b = writeBatch(db);
          b.set(r, { name, created: serverTimestamp() });
          b.set(doc(updatesCol(pid, r.id)), { u: await yUpdateFor(text), t: serverTimestamp() });
          await b.commit();
        } else { problems.push(`${path}: the name is in use`); continue; }
      } else {
        if (existing && !existing.binary) { problems.push(`${path}: the name is in use`); continue; }
        if (file.size > 300_000) toast(`Uploading ${path}, ${(file.size / 1048576).toFixed(1)} MB…`, 60000);
        const bytes = new Uint8Array(await file.arrayBuffer());
        await storeBinary(pid, existing ? doc(filesCol(pid), existing.fid) : doc(filesCol(pid)), name, bytes, { largeText: isTextName(name) });
        if (isTextName(name)) problems.push(`${path} is large, so it can only be read here`);
      }
      done++; last = name;
    } catch (e) { problems.push(`${path}: ${niceError(e)}`); }
  }
  if (P?.pid !== pid) return;
  if (folder) { P.openFolders.add(folder); saveOpenFolders(); }
  toast(`${done ? `Uploaded ${done === 1 ? last.split('/').pop() : plural(done, 'file')}` : 'Nothing was uploaded'}${problems.length ? `. ${problems.join('. ')}` : ''}`, problems.length ? 9000 : 3000);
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
  const note = ensurePackage('graphicx');
  if (note) toast(note.trim(), 6000);
  return true;
}

// ---------- Outline: the sections of the compiled document, through all \input files ----------
const LEVEL = { part: 0, chapter: 1, section: 2, subsection: 3, subsubsection: 4, paragraph: 5, frametitle: 3 };
function findTexFile(name) {
  const n = name.trim().replace(/^\.\//, '');
  return [...P.files.values()].find((F) => !F.folder && !F.binary && F.ytext && (F.name === n || F.name === `${n}.tex`));
}
function buildOutline() {
  const out = [], seen = new Set();
  const walk = (F, depth) => {
    if (!F || seen.has(F.fid) || depth > 10 || !F.ytext) return;
    seen.add(F.fid);
    F.ytext.toString().split('\n').forEach((raw, i) => {
      const line = raw.replace(/(^|[^\\])%.*$/, '$1');
      const re = /\\(part|chapter|section|subsection|subsubsection|paragraph|frametitle)(\*?)\s*(?:\[[^\]]*\])?\s*\{((?:[^{}]|\{[^{}]*\})*)\}|\\begin\{frame\}(?:\[[^\]]*\])?\{((?:[^{}]|\{[^{}]*\})*)\}|\\(?:input|include|subfile)\{([^}]*)\}|\\(appendix)\b/g;
      for (const m of line.matchAll(re)) {
        if (m[1]) out.push({ level: LEVEL[m[1]], star: !!m[2] || m[1] === 'frametitle', title: m[3].replace(/\\[A-Za-z]+\s*/g, '').replace(/[{}$]/g, '').trim() || 'Untitled', F, line: i + 1 });
        else if (m[4] != null) out.push({ level: 3, star: true, title: m[4].replace(/[{}$\\]/g, '').trim() || 'Slide', F, line: i + 1 });
        else if (m[6]) out.push({ appendix: true });
        else walk(findTexFile(m[5]), depth + 1);
      }
    });
  };
  walk(compileTarget(), 0);
  // numbered as in the paper: starred ones and slides have no number, after \appendix come letters
  const top = out.some((x) => x.level === 1) ? 1 : 2, n = [0, 0, 0, 0, 0, 0];
  let letters = false;
  return out.filter((x) => {
    if (x.appendix) { letters = true; n.fill(0); return false; }
    if (x.star || x.level > 4) return true;
    n[x.level]++;
    n.fill(0, x.level + 1);
    x.no = x.level === 0 ? '' : n.slice(top, x.level + 1).map((k, i) => (i === 0 && letters ? String.fromCharCode(64 + k) : k)).join('.');
    return true;
  });
}
let outlineTimer = null, outHtml = '';
function scheduleOutline() { clearTimeout(outlineTimer); outlineTimer = setTimeout(renderOutline, 400); }
function renderOutline() {
  if (!P?.meta) return;
  const items = P.outline = buildOutline(), min = Math.min(...items.map((x) => x.level));
  const html = items.length ? items.map((x, i) => `<li data-i="${i}" style="--d:${x.level - min}" tabindex="-1" title="${esc(x.F.name)}, line ${x.line}">${x.no ? `<span class="num">${x.no}</span>` : ''}<span class="cut">${esc(x.title)}</span></li>`).join('') : '<li class="none">Sections appear here</li>';
  if (html !== outHtml || !$('#outline-list').firstChild) { outHtml = html; $('#outline-list').innerHTML = html; oneStop($('#outline-list'), 'li[data-i]'); }
  markOutline();
}
function markOutline() {
  if (!P?.outline || !P.view) return;
  const cur = P.view.state.doc.lineAt(P.view.state.selection.main.head).number;
  let best = -1;
  P.outline.forEach((x, i) => { if (x.F.fid === P.active && x.line <= cur) best = i; });
  $$('#outline-list li[data-i]').forEach((li) => { const on = +li.dataset.i === best; li.classList.toggle('here', on); if (on) li.setAttribute('aria-current', 'true'); else li.removeAttribute('aria-current'); });
}
const goOutline = (li) => { const x = P.outline[+li.dataset.i]; if (x) goToLine(x.F, x.line, false); };
$('#outline-list').addEventListener('click', (e) => { const li = e.target.closest('li[data-i]'); if (li) goOutline(li); });
$('#outline-list').addEventListener('keydown', (e) => { const li = e.target.closest('li[data-i]'); if (moveIn($('#outline-list'), 'li[data-i]', e)) return; if (li && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); goOutline(li); } });

// open a file and put the cursor on a line (select: highlight the whole line)
const whenOpen = (F, f) => { let tries = 0; const go = () => { if (!P) return; if (!P.view || P.active !== F.fid) { if (tries++ < 50) setTimeout(go, 100); return; } f(P.view); }; go(); };
function goToLine(F, lineNo, select = true) {
  showSource();
  selectFile(F.fid);
  whenOpen(F, (v) => {
    if (!lineNo) return;
    const line = v.state.doc.line(clamp(lineNo, 1, v.state.doc.lines));
    v.dispatch({ selection: select ? { anchor: line.from, head: line.to } : { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: 'start', yMargin: 60 }) });
    v.focus();
  });
}
function goToRange(F, from, to) {
  showSource();
  selectFile(F.fid);
  whenOpen(F, (v) => {
    const n = v.state.doc.length;
    v.dispatch({ selection: { anchor: Math.min(from, n), head: Math.min(to, n) }, effects: EditorView.scrollIntoView(Math.min(from, n), { y: 'center' }) });
    v.focus();
  });
}

// ---------- The frame: sidebar, source and PDF, small windows ----------
const lay = { side: 252, noSide: false, view: 'split', pdf: 0, noFiles: false, noOutline: false };
try {
  const now = JSON.parse(store.getItem('tt-lay') || 'null');
  if (now) Object.assign(lay, now);
  else { // the widths and what was hidden, from before the new design
    const old = JSON.parse(store.getItem('tt-layout') || '{}');
    if (old.filesW && old.filesW !== 220) lay.side = clamp(old.filesW, 200, 420);
    lay.noSide = !!old.noFiles; lay.view = old.noPdf ? 'src' : 'split'; lay.noFiles = !!old.filesClosed; lay.noOutline = store.getItem('tt-outline') === '0';
  }
} catch { /* the usual sizes */ }
const narrow = matchMedia('(max-width: 1100px)'); // there the sidebar lies over the text and is closed at first
let over = false, shade = null;
const sideShown = () => (narrow.matches ? over : !lay.noSide);
function applyLayout() {
  edView.style.setProperty('--side-w', narrow.matches ? '' : `${lay.side}px`);
  if (lay.pdf) panes.style.setProperty('--pdf-w', `${lay.pdf}%`); else panes.style.removeProperty('--pdf-w');
  edView.classList.toggle('nos', !sideShown());
  $('#btn-show-side').classList.toggle('hidden', sideShown());
  panes.className = `panes v-${isPhone() ? 'split' : lay.view}`;
  $$('#view-seg button').forEach((b) => { const on = b.dataset.v === lay.view; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  for (const [k, sec, head] of [['noFiles', '.files-sec', '#files-title'], ['noOutline', '.out', '#outline-head']]) { $(sec).classList.toggle('closed', lay[k]); $(head).setAttribute('aria-expanded', !lay[k]); }
  $('#mobile-nav [data-pane=files]').classList.toggle('on', isPhone() && over);
}
function saveLayout() { store.setItem('tt-lay', JSON.stringify(lay)); applyLayout(); }
function toggleSide(on = !sideShown()) {
  if (narrow.matches) {
    over = on;
    shade?.remove(); shade = null;
    if (on) { shade = document.createElement('div'); shade.className = 'veil'; if (!isPhone()) { shade.style.background = 'transparent'; shade.style.zIndex = 39; } shade.onclick = () => toggleSide(false); edView.append(shade); }
    applyLayout();
    if (isPhone()) lowSheet(on ? () => toggleSide(false) : null); // the back gesture closes it
  } else { lay.noSide = !on; saveLayout(); }
  if (on && P?.panel === 'chat') markChatSeen();
  if (!on && $('#sidebar').contains(document.activeElement)) P?.view?.focus();
}
narrow.addEventListener('change', () => { over = false; shade?.remove(); shade = null; applyLayout(); });
addEventListener('hashchange', () => { if (over) toggleSide(false); });
function setView(v) { if (isPhone()) { setPane(v === 'pdf' ? 'pdf' : 'editor'); return; } lay.view = v; saveLayout(); P?.view?.requestMeasure(); }
const togglePdf = (on = lay.view === 'src') => setView(on ? 'split' : 'src');
function showSource() { if (isPhone()) { setPane('editor'); if (over) toggleSide(false); } else if (lay.view === 'pdf') setView('split'); }
function showPdfPane() { if (isPhone()) setPane('pdf'); else if (lay.view === 'src') setView('split'); }
function resetLayout() { Object.assign(lay, { side: 252, noSide: false, view: 'split', pdf: 0, noFiles: false, noOutline: false }); saveLayout(); }
function layShut(what, shut) { const k = what === 'files' ? 'noFiles' : 'noOutline'; if (lay[k] === shut) return; lay[k] = shut; saveLayout(); }
pullDown($('#sidebar'), () => toggleSide(false));
$('#btn-toggle-files').onclick = () => toggleSide(false);
$('#btn-show-side').onclick = () => toggleSide(true);
$('#files-title').onclick = () => layShut('files', !lay.noFiles);
$('#outline-head').onclick = () => layShut('outline', !lay.noOutline);
$('#view-seg').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) setView(b.dataset.v); });
// drag an edge; the sidebar hides when it is dragged almost shut; a double-click brings the usual size back
edView.addEventListener('pointerdown', (e) => {
  const g = e.target.closest('.grip');
  if (!g || e.button !== 0) return;
  e.preventDefault();
  const side = g.dataset.g === 'side', box = panes.getBoundingClientRect();
  g.classList.add('drag');
  document.body.classList.add('dragging');
  const move = (m) => {
    if (side) { lay.noSide = m.clientX < 110; if (!lay.noSide) lay.side = Math.round(clamp(m.clientX, 200, 420)); } else lay.pdf = Math.round(clamp(((box.right - m.clientX) / box.width) * 100, 20, 80) * 10) / 10;
    applyLayout();
  };
  const up = () => {
    for (const [n, f] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]]) removeEventListener(n, f);
    g.classList.remove('drag');
    document.body.classList.remove('dragging');
    if (!side && Math.abs(lay.pdf - 50) < 1.2) lay.pdf = 0; // snaps to equal halves
    saveLayout();
    P?.view?.requestMeasure();
  };
  for (const [n, f] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]]) addEventListener(n, f);
});
edView.addEventListener('dblclick', (e) => { const g = e.target.closest('.grip'); if (g) { if (g.dataset.g === 'side') lay.side = 252; else lay.pdf = 0; saveLayout(); } });

// phone: one view at a time, the sidebar comes from below, and the keys LaTeX needs sit above the keyboard
function setPane(pane) {
  document.body.dataset.pane = pane;
  $$('#mobile-nav [data-pane]').forEach((b) => b.classList.toggle('on', b.dataset.pane === pane || (b.dataset.pane === 'files' && over)));
  if (pane === 'editor') P?.view?.requestMeasure();
  renderSave();
}
$('#mobile-nav').onclick = (e) => { const pane = e.target.closest('[data-pane]')?.dataset.pane; if (!pane) return; if (pane === 'files') { openPanel(P?.panel || 'files'); return; } if (over) toggleSide(false); setPane(pane); };
const KEYS = [['\\', '\\'], ['{ }', '{}'], ['$', '$$'], ['^', '^'], ['_', '_'], ['&amp;', '&']];
const row = $('#keyrow');
row.innerHTML = `${KEYS.map(([label, text]) => `<button type="button" data-k="${esc(text)}" aria-label="Insert ${label}">${label}</button>`).join('')}<button type="button" data-k="sym" aria-label="Symbols">${ic('sigma')}</button><button type="button" class="q" data-k="off" aria-label="Hide the keyboard">${ic('keydown')}</button>`;
row.addEventListener('pointerdown', (e) => e.preventDefault()); // or the keyboard would close
row.addEventListener('click', (e) => {
  const k = e.target.closest('[data-k]')?.dataset.k, v = P?.view;
  if (!k || !v) return;
  if (k === 'off') { v.contentDOM.blur(); return; }
  if (k === 'sym') { v.contentDOM.blur(); openSymbols(); return; }
  const { from, to } = v.state.selection.main, pair = k.length === 2, inside = v.state.sliceDoc(from, to);
  v.dispatch({ changes: { from, to, insert: pair ? k[0] + inside + k[1] : k }, selection: { anchor: pair ? from + 1 + inside.length : from + 1 }, userEvent: 'input.type', scrollIntoView: true });
  if (k === '\\') startCompletion(v);
});
function keyRow() {
  const vv = visualViewport, covered = vv && isTouch() ? Math.round(innerHeight - vv.height) : 0, typing = isTouch() && P?.view?.hasFocus && !P.readOnly;
  const open = typing && isPhone() && (!vv || covered > 120 || innerHeight < screen.height * 0.7);
  row.classList.toggle('hidden', !open);
  document.body.classList.toggle('typing-low', !!open);
  // The keyboard of an iPhone or iPad lies over the page and does not make it smaller: the editor ends above it then,
  // so that the top bar stays and the line that is being typed can be seen
  const high = typing && covered > 120 ? `${Math.round(vv.height)}px` : '', now = edView.style.height !== high;
  edView.style.height = high;
  if (high && vv.offsetTop > 0) scrollTo(0, 0);
  if (open && vv) row.style.bottom = `${Math.max(0, covered - (high ? 0 : vv.offsetTop))}px`;
  if (high && now) requestAnimationFrame(() => P?.view?.dispatch({ effects: EditorView.scrollIntoView(P.view.state.selection.main.head, { y: 'nearest', yMargin: 24 }) }));
}
visualViewport?.addEventListener('resize', keyRow);
visualViewport?.addEventListener('scroll', keyRow);

// ---------- Compiling ----------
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

// The public compiler (texlive.net) accepts up to ~1 MB of text files with flat names, and the main file must be document.tex.
// Folders are flattened (chapters/intro.tex → chapters__intro.tex) and references rewritten to match.
// Images are converted to ASCII-only PDFs (see images.js).
const LATEXCGI = 'https://texlive.net/cgi-bin/latexcgi';
const FORM_LIMIT = 990_000;
const flat = (p) => p.replaceAll('/', '__');

async function buildCompileParts(scale = 1) {
  const files = [...P.files.values()].filter((F) => !F.folder);
  const main = compileTarget();
  if (!main) throw new Error('Choose the main file first: in the details beside Compile.');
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
  if (skippedForPublic.length) toast(`The free compiler cannot take ${skippedForPublic.join(', ')}. A compile server or this computer can.`, 8000);
  return { parts, main };
}
if (emulators) { window.__buildCompileParts = buildCompileParts; window.__P = () => P; }

let job = null; // the compile that is running: { p (its project), ctl, mode, quiet, t0, phase, again, can (it can be stopped) }
const seconds = (ms) => (Math.max(0, ms) / 1000).toFixed(1);
function phase(text) { if (job) { job.phase = text; tickCC(); } }
/** mode: 'view', 'download' (always with all pictures) or 'log'. quiet: it was not asked for by hand, so nothing on the screen changes place. */
async function compile(mode = 'view', { quiet = false } = {}) {
  if (!P || !P.files.size) return;
  if ([...P.files.values()].some((F) => !F.loaded)) return toast('The files are still loading. Try again in a second.');
  if (job?.p === P) { if (mode === 'view') job.again = { quiet }; return; }
  const p = P, j = job = { p, ctl: new AbortController(), mode, quiet, t0: performance.now(), phase: 'Sending files', again: null, can: true, stopped: false };
  j.tick = setInterval(tickCC, 100);
  const pale = setTimeout(() => { if (job === j && mode === 'view') pdfPane.classList.add('old'); }, 250);
  renderCC();
  try {
    if (useLocal() || compilerUrl()) await compileOnServer(mode, j);
    else await compilePublic(mode, j);
  } catch (e) {
    if (j.ctl.signal.aborted) j.stopped = true;
    else if (P === p) { P.outcome = { kind: 'fail', text: 'Did not compile', at: Date.now() }; if (!P.pdfAt) emptyPdf('The PDF could not be made', e.message, 'Try again', () => compile()); if (P.pdfAt || !pdfPane.getClientRects().length) toast(e.message, 9000); } // said once: in the empty page when that is in view
  }
  clearInterval(j.tick);
  clearTimeout(pale);
  if (job !== j) return; // another project was opened and compiles by now
  pdfPane.classList.remove('old');
  job = null;
  if (P !== p) return;
  if (j.stopped) P.outcome = { kind: 'stop', text: 'Stopped', at: Date.now() };
  renderCC();
  renderSave();
  if (j.again && !j.stopped) compile('view', j.again);
}
function stopCompile() { if (job?.can) { job.again = null; job.ctl.abort(); } }
async function compilePublic(mode, j) {
  const p = P;
  let built, size = 0;
  for (const scale of [1, 0.7, 0.5, 0.35, 0.25]) {
    built = await buildCompileParts(scale);
    size = built.parts.reduce((s, x) => s + x.content.length + x.name.length + 200, 0);
    if (size <= FORM_LIMIT || !built.parts.some((x) => x.image)) break;
  }
  if (size > FORM_LIMIT) throw new Error(`This project is too large for the free compiler (${Math.round(size / 1024)} KB, the limit is about 970 KB). Use smaller pictures, or compile on this computer (Settings, Compiling).`);
  const fd = new FormData();
  for (const x of built.parts) { fd.append('filecontents[]', x.content); fd.append('filename[]', x.name); }
  fd.append('engine', p.meta?.engine || 'pdflatex');
  if (store.getItem('tt-compile-mode') !== 'form') {
    fd.append('return', mode === 'log' ? 'log' : 'pdf');
    try {
      phase('Running LaTeX');
      const res = await fetch(LATEXCGI, { method: 'POST', body: fd, signal: j.ctl.signal });
      if (P !== p) return;
      p.compileMode = 'fetch';
      const ct = res.headers.get('content-type') || '', took = seconds(performance.now() - j.t0);
      if (ct.includes('pdf') || /\.pdf($|\?)/.test(res.url)) {
        phase('Opening the PDF');
        const blob = await res.blob();
        if (mode === 'download') downloadBlob(blob, `${safeName(p.meta.name)}.pdf`);
        else { setLog(null); await showPdf(blob); saveThumb(p); }
        p.outcome = { kind: 'ok', text: `Compiled in ${took} s`, s: took, at: Date.now() };
      } else {
        const text = await res.text();
        if (P !== p) return;
        setLog(text);
        if (mode !== 'log') finished(true, took, j);
      }
      return;
    } catch (e) {
      if (j.ctl.signal.aborted) throw e;
      // The compiler did not allow reading its answer from this website (CORS): use a form instead.
      console.warn('fetch compile failed, using form mode', e);
      store.setItem('tt-compile-mode', 'form');
      fd.set('return', 'pdfjs');
    }
  }
  if (P !== p) return;
  j.can = false; // a page in a frame cannot be stopped from here
  p.compileMode = 'form';
  p.outcome = { kind: 'form', text: 'Compiled', at: Date.now() };
  submitForm(built.parts, mode);
}

// ---------- Own compile server (see server/), on the internet or on this computer ----------
const compilerUrl = () => (store.getItem('tt-compiler') ?? window.COMPILER_URL ?? '').trim().replace(/\/+$/, '');
// "This computer": the same compile server, run by the person themself (server/start-local); only compiling goes there
const localUrl = () => (store.getItem('tt-local-url') || 'http://127.0.0.1:4790').trim().replace(/\/+$/, '');
const useLocal = () => !!settings.localCompile;
// Safari does not let a website reach a program on the same computer; every other browser does
const NO_LOCAL = /^((?!chrome|chromium|crios|edg|fxios|android).)*safari/i.test(navigator.userAgent) ? 'Safari does not let websites use the compiler on this computer' : '';
const LOCAL_DOWN = NO_LOCAL ? `${NO_LOCAL}. Chrome, Edge and Firefox do. Or choose the server in the details beside Compile.` : 'The compiler on this computer is not running. Start it, or choose the server in the details beside Compile.';
// fetch, or XMLHttpRequest when the caller wants to know when the upload has finished (fetch can't tell)
function xhrFetch(url, { method = 'GET', body, headers = {}, signal }, onUploaded) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest(), stop = () => { x.abort(); reject(new DOMException('Stopped', 'AbortError')); };
    if (signal?.aborted) return stop();
    signal?.addEventListener('abort', stop, { once: true });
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
    if (e.name === 'AbortError' || o.signal?.aborted) throw e; // stopped on purpose: not a network problem, so no other compiler takes over
    const err = new Error(base === localUrl() ? LOCAL_DOWN : navigator.onLine ? 'The compile server does not answer. Try again in a minute, or compile on this computer (Settings, Compiling).' : 'You are offline. Compiling needs a connection, or the compiler on this computer.');
    err.network = true;
    err.why = `${pathname}: ${e.message}`;
    throw err;
  }
  if (!res.ok && res.status !== 409) {
    const j = await res.json().catch(() => ({}));
    throw new Error(`${base === localUrl() ? 'The compiler on this computer' : 'The compile server'} says: ${j.error || res.statusText || res.status}`);
  }
  return res;
}
async function compileOnServer(mode, j) {
  if (!useLocal()) return compileVia(compilerUrl(), mode, j);
  try {
    return await compileVia(localUrl(), mode, j);
  } catch (e) {
    if (!e.network || !compilerUrl()) throw e;
    // never silent: a fallback to the (much slower) server is shown every time, with the reason
    toast(NO_LOCAL ? `${NO_LOCAL}, so the server compiles this. Chrome, Edge and Firefox can use it.` : 'The compiler on this computer does not answer, so the server compiles this, which is much slower. Is it still running?', 12000); // the reason stands in the details
    await compileVia(compilerUrl(), mode, j);
    if (P?.lastTiming) { P.lastTiming.fellBack = e.why || e.message; renderCC(); }
  }
}
async function compileVia(base, mode, j) {
  const p = P, t0 = performance.now(), { signal } = j.ctl, post = (path, o) => serverFetch(path, { method: 'POST', signal, ...o }, base);
  phase('Sending files');
  const files = [...p.files.values()].filter((F) => !F.folder && !p.gone.has(F.fid)), main = compileTarget();
  if (!main || main.binary) throw new Error('Choose the main file first: in the details beside Compile.');
  p.compiledFid = main.fid;
  const enc8 = new TextEncoder(), entries = [];
  for (const F of files) {
    if (F.binary) entries.push({ F, path: F.name, hash: await hashOf(F) });
    else { const bytes = enc8.encode(F.ytext.toString()); entries.push({ F, path: F.name, hash: await sha256(bytes), bytes }); }
  }
  // fast preview (pictures as boxes) only for what is shown here; a downloaded PDF always has the pictures
  const manifest = { projectId: p.pid, main: main.name, engine: p.meta?.engine || 'pdflatex', draft: !!settings.fast && mode !== 'download', files: entries.map((e) => ({ path: e.path, hash: e.hash })) };
  let missing = (await (await post('/missing', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hashes: [...new Set(entries.map((e) => e.hash))] }) })).json()).missing;
  let result;
  for (let attempt = 0; attempt < 2; attempt++) {
    const fd = new FormData(), sent = new Set();
    fd.append('manifest', JSON.stringify(manifest));
    for (const e of entries) {
      if (!missing.includes(e.hash) || sent.has(e.hash)) continue;
      sent.add(e.hash);
      fd.append('blob', new Blob([e.bytes || await getBytes(e.F)]), e.hash);
    }
    // sending to this computer takes no time, and there is no "upload finished" signal for it
    if (!sent.size || base === localUrl()) phase('Running LaTeX');
    const res = await post('/compile', { body: fd, headers: { 'X-Project-Id': p.pid },
      // only the remote server gets the upload-progress request; this computer's compiler gets a plain fetch (browsers are strict about pages talking to 127.0.0.1)
      ...(base === localUrl() ? {} : { onUploaded: () => phase('Running LaTeX') }) });
    if (res.status === 409) { missing = (await res.json()).missing; continue; }
    result = await res.json();
    break;
  }
  if (P !== p) return;
  if (!result) throw new Error('The compiler could not get all files. Try again.');
  p.compileMode = 'server';
  if (result.build || mode === 'view') { p.lastBuild = result.build; p.buildBase = base; }
  const tDone = performance.now(), failed = result.status === 'failure';
  setLog(result.log);
  let tPdf = tDone;
  if (result.build) {
    phase('Opening the PDF');
    const pdf = await (await fetch(`${base}/build/${result.build}.pdf`, { signal })).blob();
    if (P !== p) return;
    tPdf = performance.now();
    if (mode === 'download') downloadBlob(pdf, `${safeName(p.meta.name)}.pdf`);
    else if (mode !== 'log') await showPdf(pdf);
  }
  if (P !== p) return;
  const tex = result.ms || 0;
  p.lastTiming = { status: result.status, total: seconds(tPdf - t0), tex: seconds(tex), upload: seconds(tDone - t0 - tex), pdf: seconds(tPdf - tDone), cached: !!result.cachedPreamble, local: base === localUrl(),
    runs: result.runs, bibRuns: result.bibRuns || 0, rerunBecause: result.rerunBecause || [], cacheNote: result.cacheNote,
    steps: result.steps, pages: result.pages, pdfBytes: result.pdfBytes, images: result.images, draft: !!result.draft,
    // an older compiler program ignores the request (it doesn't answer "draft" at all)
    draftNote: result.draftNote || (manifest.draft && result.draft === undefined ? (base === localUrl()
      ? 'the compiler program on this computer is an older version. Download it again (Settings, Compiling, How to set it up) and restart it'
      : 'the compile server is an older version and needs updating') : undefined) };
  store.setItem(`tt-took-${p.pid}`, p.lastTiming.total);
  if (p.lastTiming.draftNote && !compileVia.draftWarned) { compileVia.draftWarned = true; toast(`Fast preview could not be used: ${p.lastTiming.draftNote}.`, 9000); }
  if (mode === 'log') return showLog();
  finished(failed, p.lastTiming.total, j);
  if (result.build && mode === 'view' && !result.draft) saveThumb(p);
}
// After a compile that ran to its end: what the capsule says, and where the eye should go
function finished(failed, took, j) {
  const errors = P.logEntries.filter((e) => e.type === 'error').length;
  P.outcome = errors || failed ? { kind: 'err', text: errors ? `Compiled with ${plural(errors, 'error')}` : 'Did not compile', n: errors, s: took, failed, at: Date.now() } : { kind: 'ok', text: `Compiled in ${took} s`, s: took, at: Date.now() };
  const old = failed && P.pdfAt;
  $('#pdf-old').classList.toggle('hidden', !old);
  if (old) $('#pdf-old').textContent = `The last version that compiled, from ${clock(P.pdfAt)}`;
  if (failed && !P.pdfAt) emptyPdf('No PDF yet', 'LaTeX stopped at an error.', 'Show the error', () => { openPanel('issues'); });
  renderCC();
  if (!errors && !failed) return;
  if (isPhone()) { if (!j.quiet) toast(errors ? `Compiled with ${plural(errors, 'error')}` : 'It did not compile', 6000, { label: 'Show', run: () => openPanel('issues') }); return; }
  // asked for by hand and it went wrong: show what is wrong, unless somebody is typing in another panel
  if (!j.quiet && sideShown() && !document.activeElement?.closest?.('.side input, .side textarea') && !isNaming()) openPanel('issues', { quiet: true });
}
let autoTimer = null;
function scheduleAuto() {
  if (!settings.auto) return;
  clearTimeout(autoTimer);
  autoTimer = setTimeout(() => compile('view', { quiet: true }), 2500);
}
// the picture on the projects page: page 1, very small, at most once in ten minutes, and without counting as a change
async function saveThumb(p) {
  try {
    const key = `tt-thumb-${p.pid}`;
    if (p.readOnly || (p.meta?.thumb && Date.now() - Number(store.getItem(key) || 0) < 600_000)) return;
    if (p.compiledFid && p.compiledFid !== p.meta?.mainFile) return; // another complete document of the project was compiled: the cover is the main file
    const thumb = await pdfView.thumb(), sharp = `tt-cover-${p.pid}`;
    if (!thumb || P !== p || !pdfView.doc || (thumb === p.meta?.thumb && store.getItem(sharp) === signOf(thumb))) return;
    store.setItem(key, String(Date.now()));
    await saveCover(p.pid, p.meta.mainFile, pdfView.doc, thumb);
    store.setItem(sharp, signOf(thumb));
  } catch { /* the page simply keeps its old picture */ }
}

// ---------- The capsule in the middle of the top bar ----------
const go1 = $('#btn-compile'), ccInfo = $('#cc-info'), ccBar = $('#cc-bar');
function renderCC() {
  if (!P) { go1.innerHTML = `${ic('play')}Compile`; ccInfo.innerHTML = ''; return; }
  const run = !!job && job.mode !== 'log', stop = run && job.can, F = P.meta && P.files.size ? compileTarget() : null, o = P.outcome, tm = P.lastTiming;
  $('#cc').classList.toggle('run', run);
  go1.innerHTML = stop ? `${ic('stop')}Stop` : `${ic('play')}Compile`;
  go1.setAttribute('aria-label', stop ? 'Stop' : 'Compile');
  go1.title = stop ? 'Stop this compile' : 'Compile (Ctrl+S)';
  const name = F ? F.name.split('/').pop() : '';
  let r = ic('down');
  if (run) r = '<span id="cc-sec">0.0 s</span>';
  else if (!navigator.onLine && !useLocal()) r = `${ic('off')}Offline${r}`;
  else if (o?.kind === 'err') r = `${ic('err')}${o.n ? plural(o.n, 'error') : 'Failed'}${r}`;
  else if (o?.kind === 'fail') r = `${ic('err')}Failed${r}`;
  else if (o?.kind === 'stop') r = `Stopped${r}`;
  else if (o?.kind === 'ok') r = tm && useLocal() && !tm.local ? `${ic('server')}On the server${r}` : `${ic('okc')}${o.s} s${r}`;
  const cls = run ? '' : !navigator.onLine && !useLocal() ? 'warn' : ['err', 'fail'].includes(o?.kind) ? 'bad' : o?.kind === 'ok' ? (tm && useLocal() && !tm.local ? 'warn' : 'ok') : '';
  ccInfo.innerHTML = `<span class="n cut" id="cc-phase">${esc(run ? job.phase : name)}</span><span class="r num ${cls}">${r}</span>`;
  ccInfo.setAttribute('aria-label', run ? job.phase : `${name}. ${o?.text || 'Not compiled yet'}. Details`);
  if (run) tickCC(); else ccBar.style.transform = 'scaleX(0)';
  if (popOpen($('#cc-pop')) && !run) drawDetails();
}
function tickCC() {
  if (!job || !P) return;
  const s = (performance.now() - job.t0) / 1000, last = Number(store.getItem(`tt-took-${P.pid}`)) || 6, f = s / last;
  const sec = $('#cc-sec'), ph = $('#cc-phase');
  if (sec) sec.textContent = `${s.toFixed(1)} s`;
  if (ph && ph.textContent !== job.phase) ph.textContent = job.phase;
  ccBar.style.transform = `scaleX(${f < 0.88 ? f : 0.88 + 0.08 * (1 - Math.exp(-(f - 0.88) * 3))})`;
  if (isPhone()) renderSave();
}
go1.onclick = () => { if (job && job.mode !== 'log' && job.can) stopCompile(); else { compile(); if (isPhone()) setPane('pdf'); } };
ccInfo.onclick = () => { drawDetails(); openPop($('#cc-pop'), $('#cc'), { align: 'mid', gap: 9 }); };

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
    if (t.runs >= 4) note('tip', 'If LaTeX runs this often on every compile, a package writes something new each time, such as the time. The full log tells which.');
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
    lines.push('Fast preview is on: pictures are shown as boxes of the same size. A downloaded PDF always has them.');
  } else if (Number(t.tex) > 5 && t.runs && fastOk()) note('tip', 'Fast preview (below) shows pictures as boxes while you edit. With many pictures that is usually several times faster.');
  return { rows, notes, lines };
}
const WHERE = () => (useLocal() ? 'local' : 'server');
function drawDetails() {
  const box = $('#cc-pop'), o = P.outcome, tm = (useLocal() || compilerUrl()) ? P.lastTiming : null, grab = $('.grab', box), open = $('details', box)?.open;
  const f = tm ? compileFacts(tm) : { rows: [], notes: [] }, tex = [...P.files.values()].filter((F) => !F.folder && !F.binary && ext(F.name) === 'tex').sort((a, b) => a.name.localeCompare(b.name));
  const opts = (list, cur) => list.map(([v, text]) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(text)}</option>`).join('');
  const title = job ? 'Compiling…' : !o ? 'Not compiled yet' : tm?.runs === 0 && o.kind === 'ok' ? 'Nothing had changed' : o.text;
  const target = compileTarget();
  box.innerHTML = `<h2>${esc(title)}</h2>
    ${tm && o && !['stop', 'fail'].includes(o.kind) ? `<div class="tm" aria-hidden="true"><i style="flex:${Math.max(+tm.upload, 0.05)}"></i><i class="bl" style="flex:${Math.max(+tm.tex, 0.05)}"></i><i style="flex:${Math.max(+tm.pdf, 0.05)}"></i></div><div class="lg num"><span>Sending ${tm.upload}</span><span>LaTeX ${tm.tex}</span><span>PDF ${tm.pdf}</span></div>` : `<p class="ccn">${o?.kind === 'stop' ? 'You stopped it. The PDF is the last one that compiled.' : o?.kind === 'fail' ? 'The compiler could not be reached or could not read the project.' : 'Press Compile, or Ctrl S.'}</p>`.replace('Ctrl S', KEY('Ctrl+S'))}
    ${f.notes.map((n) => `<p class="ccn ${n.tone === 'warn' ? 'warn' : ''}">${esc(n.text)}</p>`).join('')}
    <div class="grp">
      <label><span class="grow">Main file${target && P.meta?.mainFile !== target.fid ? `<small>${esc(target.name)} is compiled now, because it is a document of its own</small>` : ''}</span><select id="cc-main"${P.readOnly ? ' disabled' : ''}>${opts(tex.map((F) => [F.fid, F.name]), P.meta?.mainFile)}</select></label>
      <label><span class="grow">Runs on</span><select id="cc-where">${opts([['server', compilerUrl() ? 'The server' : 'texlive.net'], ['local', 'This computer']], WHERE())}</select></label>
      <label><span class="grow">Engine</span><select id="cc-engine"${P.readOnly ? ' disabled' : ''}>${opts([['pdflatex', 'pdfLaTeX'], ['xelatex', 'XeLaTeX'], ['lualatex', 'LuaLaTeX']], P.meta?.engine || 'pdflatex')}</select></label>
      <label><span class="grow">Compile while typing</span><input type="checkbox" class="sw" id="cc-auto"${settings.auto ? ' checked' : ''}></label>
      ${fastOk() ? `<label><span class="grow">Fast preview<small>Pictures as boxes while you edit</small></span><input type="checkbox" class="sw" id="cc-fast"${settings.fast ? ' checked' : ''}></label>` : ''}
    </div>
    ${f.rows.length ? `<details${open ? ' open' : ''}><summary>What happened</summary><dl class="facts">${f.rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></details>` : ''}
    ${P.log ? '<button type="button" id="cc-log" class="btn plain" style="margin:6px 0 -6px -8px">Show the full log</button>' : ''}`;
  if (grab) box.prepend(grab);
  $('#cc-main').onchange = (e) => updateDoc(projDoc(P.pid), { mainFile: e.target.value }).catch((er) => toast(niceError(er)));
  $('#cc-engine').onchange = (e) => updateDoc(projDoc(P.pid), { engine: e.target.value }).catch((er) => toast(niceError(er)));
  $('#cc-where').onchange = (e) => setLocalCompile(e.target.value === 'local');
  $('#cc-auto').onchange = (e) => { settings.auto = e.target.checked; saveSettings(); };
  if ($('#cc-fast')) $('#cc-fast').onchange = (e) => setFast(e.target.checked);
  if ($('#cc-log')) $('#cc-log').onclick = () => { closePop(); showLog(); };
}
// Fast preview: needs our own compiler (on this computer or a server)
const fastOk = () => useLocal() || !!compilerUrl();
function setFast(on) {
  settings.fast = on;
  saveSettings();
  if (P) compile('view', { quiet: true });
}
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
  if (P) { P.lastBuild = null; P.buildBase = null; P.lastTiming = null; renderCC(); if (popOpen($('#cc-pop'))) drawDetails(); }
  if ($('#set-dlg').open) renderSettings();
  if (!on) return toast(compilerUrl() ? 'The server compiles again' : 'The free public compiler compiles again');
  const h = await localHealth();
  if (h) toast(`This computer compiles now${h.tex ? `, with ${h.tex.replace(/^This is /, '').replace(/,.*$/, '')}` : ''}`);
  else { toast(LOCAL_DOWN, 8000); closePop(); openSettings('compile'); }
}

// SyncTeX: from the text to the PDF (button) and back (double-click in the PDF)
async function syncToPdf() {
  if (!P?.buildBase || !P?.view || !P.lastBuild) return toast(useLocal() || compilerUrl() ? 'Compile first, then this shows the line in the PDF.' : 'This needs a compile server, or the compiler on this computer.');
  const F = P.files.get(P.active), line = P.view.state.doc.lineAt(P.view.state.selection.main.head).number;
  try {
    const { boxes = [] } = await (await serverFetch('/synctex', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: P.pid, dir: 'view', file: F.name, line }) }, P.buildBase)).json();
    if (!boxes.length) return toast('Nothing in the PDF belongs to this line.');
    showPdfPane();
    const b = boxes[0], lh = Math.min(b.H || 12, 14); // the line at the baseline, not the whole paragraph
    setTimeout(() => pdfView.highlight(b.page, b.h, b.v - lh, b.W, lh + 3), isPhone() || lay.view === 'src' ? 120 : 0);
  } catch (e) { toast(e.message); }
}
async function syncToSource(page, x, y) {
  if (!P?.buildBase || !P?.lastBuild) return;
  try {
    const r = await (await serverFetch('/synctex', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: P.pid, dir: 'edit', page, x, y }) }, P.buildBase)).json();
    const F = r.file && [...P.files.values()].find((G) => G.name === r.file);
    if (F) goToLine(F, r.line || 1);
  } catch (e) { toast(e.message); }
}
$('#sync-to-pdf').onclick = () => syncToPdf();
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
  }
}

// ---------- The PDF ----------
const scr = $('#pdfview'), tools = $('#pdf-tools');
const pdfView = new PdfView(scr, (n, total) => {
  pdfView.n = n;
  const text = `${n} of ${total}`;
  if (!isNaming(tools)) $('#pdf-page').textContent = text;
  $('#pdf-corner').textContent = text;
  $('#page-prev').disabled = n <= 1; $('#page-next').disabled = n >= total;
  $('#zoom-fit').textContent = pdfView.zoom === 1 ? 'Fit' : `${Math.round(pdfView.zoom * 100)}%`;
});
pdfView.onDblClick = (page, x, y) => syncToSource(page, x, y);
function emptyPdf(title = 'Your PDF appears here', text = `Press Compile, or ${KEY('Ctrl+S')}.`, button = '', run = null) {
  $('#pdf-empty').classList.remove('hidden');
  $('#pdf-empty-title').textContent = title;
  $('#pdf-empty-text').textContent = isPhone() && !button ? 'Press the blue button.' : text;
  const b = $('#pdf-empty-btn');
  b.classList.toggle('hidden', !button);
  b.textContent = button; b.onclick = run;
}
function resetPdf() {
  $('#pdf').src = 'about:blank';
  $('#pdf').classList.add('hidden'); scr.classList.add('hidden'); tools.classList.add('hidden'); $('#pdf-corner').classList.add('hidden'); $('#pdf-old').classList.add('hidden'); $('#logview').classList.add('hidden');
  pdfView.clear();
  emptyPdf();
}
async function showPdf(blob) {
  const p = P;
  p.pdfBlob = blob;
  p.pdfAt = Date.now();
  $('#pdf').classList.add('hidden');
  scr.classList.remove('hidden');
  $('#pdf-empty').classList.add('hidden');
  $('#pdf-old').classList.add('hidden');
  $('#logview').classList.add('hidden');
  tools.classList.remove('hidden');
  $('#pdf-corner').classList.remove('hidden');
  try {
    await pdfView.show(new Uint8Array(await blob.arrayBuffer()));
  } catch (e) { // fall back to the browser's own PDF viewer
    console.warn('pdf.js could not show this PDF', e);
    if (p.pdfUrl) URL.revokeObjectURL(p.pdfUrl);
    p.pdfUrl = URL.createObjectURL(blob);
    scr.classList.add('hidden'); tools.classList.add('hidden');
    $('#pdf').classList.remove('hidden');
    $('#pdf').src = p.pdfUrl;
  }
  wake();
}
$('#page-prev').onclick = () => pdfView.goTo(pdfView.n - 1);
$('#page-next').onclick = () => pdfView.goTo(pdfView.n + 1);
$('#pdf-page').onclick = (e) => nameInPlace(e.currentTarget, { value: String(pdfView.n || 1), label: 'Page', check: (v) => (/^\d+$/.test(v) ? '' : 'Type a page number.'), save: (v) => pdfView.goTo(+v) });
$('#zoom-in').onclick = () => pdfView.setZoom(pdfView.zoom * 1.2);
$('#zoom-out').onclick = () => pdfView.setZoom(pdfView.zoom / 1.2);
$('#zoom-fit').onclick = () => pdfView.setZoom(1);
const downloadPdf = () => { if (P?.pdfBlob && P.compileMode === 'fetch') downloadBlob(P.pdfBlob, `${safeName(P.meta.name)}.pdf`); else { toast('Making the PDF…', 60000); compile('download').then(() => hideToast()); } };
$('#btn-download').onclick = downloadPdf;
// the tools fade while you read and come back with the pointer, a scroll or the keyboard
let restTimer = null;
function wake() {
  tools.classList.remove('away'); $('#pdf-corner').classList.add('seen');
  clearTimeout(restTimer);
  restTimer = setTimeout(() => { tools.classList.add('away'); $('#pdf-corner').classList.remove('seen'); }, 2000);
}
for (const n of ['pointermove', 'scroll', 'focusin', 'wheel']) pdfPane.addEventListener(n, wake, { capture: true, passive: true });
scr.addEventListener('keydown', (e) => {
  const act = { '+': () => pdfView.setZoom(pdfView.zoom * 1.2), '=': () => pdfView.setZoom(pdfView.zoom * 1.2), '-': () => pdfView.setZoom(pdfView.zoom / 1.2), 0: () => pdfView.setZoom(1), ArrowRight: () => pdfView.goTo(pdfView.n + 1), ArrowLeft: () => pdfView.goTo(pdfView.n - 1) }[e.key];
  if (act && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); act(); }
});
scr.addEventListener('wheel', (e) => { // Ctrl and wheel, or a pinch on a touchpad, zooms the page and not the site
  if (!e.ctrlKey) return;
  e.preventDefault();
  zoomAt(Math.exp(-e.deltaY / 240), e.clientX, e.clientY);
}, { passive: false });
let zoomTimer = null, zoomBy = 1;
function zoomAt(by, x, y) { // shown at once by stretching, drawn sharply when the fingers rest
  zoomBy = clamp(pdfView.zoom * zoomBy * by, 0.3, 4) / pdfView.zoom;
  const r = scr.getBoundingClientRect(), ox = x - r.left + scr.scrollLeft, oy = y - r.top + scr.scrollTop;
  $$('.pdf-page', scr).forEach((d) => { d.style.transformOrigin = `${ox - d.offsetLeft}px ${oy - d.offsetTop}px`; d.style.transform = `scale(${zoomBy})`; });
  clearTimeout(zoomTimer);
  zoomTimer = setTimeout(() => {
    const k = zoomBy, sx = ox * k - (x - r.left), sy = oy * k - (y - r.top);
    zoomBy = 1;
    pdfView.setZoom(pdfView.zoom * k);
    scr.scrollLeft = sx; scr.scrollTop = sy;
  }, 160);
}
let pinch = 0;
scr.addEventListener('touchmove', (e) => {
  if (e.touches.length !== 2) return;
  const [a, b] = e.touches, d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  if (pinch) zoomAt(d / pinch, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2);
  pinch = d;
  e.preventDefault();
}, { passive: false });
scr.addEventListener('touchend', () => { pinch = 0; });

// ---------- What went wrong: the log in plain words ----------
// Map a file name from the log back to a project file
function fileFromLog(name) {
  if (!name || name === 'document.tex' || name === 'document') return compiledFile();
  const n = name.replace(/^\.\//, '');
  const main = compiledFile();
  if (P.compileMode === 'server' && main && (n === main.name)) return main;
  return [...P.files.values()].find((F) => !F.folder && (F.name === n || F.name === `${n}.tex` || flat(F.name) === n || flat(F.name) === `${n}.tex`));
}
function setLog(text) {
  P.log = text;
  P.logEntries = text ? parseLog(text) : [];
  if (/Bad form|Form data too large|Bad filename|Unknown Engine/.test((text || '').slice(0, 300))) P.logEntries.unshift({ type: 'error', msg: `The compiler rejected the request: ${text.slice(0, 200)}`, file: '', line: null, ctx: '' });
  $('#log-text').textContent = text || '';
  renderIssues();
  dots();
  showErrMarks();
}
function knownCommands() {
  const own = [...P.files.values()].filter((F) => F.ytext).flatMap((F) => [...F.ytext.toString().slice(0, 100000).matchAll(/\\(?:re)?newcommand\*?\{?\\([A-Za-z]+)/g)].map((m) => m[1]));
  return [...new Set([...COMMANDS, ...ALL_SYMBOLS.map((s) => s.cmd.replace(/^\\/, '').replace(/[^A-Za-z].*$/, '')), 'ln', 'log', 'exp', 'sin', 'cos', 'tan', 'max', 'min', 'left', 'right', 'big', 'quad', 'qquad', 'text', 'middle', ...own])].filter((x) => x.length > 1);
}
function renderIssues() {
  const box = $('#panel-issues');
  if (!P) return;
  const all = P.logEntries.map((e, i) => ({ ...e, i })), of = (k) => all.filter((e) => e.type === k), known = of('error').some((e) => /Undefined control/.test(e.msg)) ? knownCommands() : [];
  const item = (e, cls, icon) => {
    const w = inWords(e, known), F = fileFromLog(e.file);
    return `<button type="button" class="card is ${cls} log-item ${e.type}" data-i="${e.i}">${ic(icon)}<span><b>${coded(w.title)}</b>${w.help ? `<small>${coded(w.help)}</small>` : ''}${F || e.line ? `<small>${F ? esc(F.name) : ''}${e.line ? `${F ? ', ' : ''}line ${e.line}` : ''}</small>` : ''}</span></button>`;
  };
  const group = (list, head, cls, icon) => (list.length ? `<div class="h2">${head}</div>${list.slice(0, 100).map((e) => item(e, cls, icon)).join('')}` : '');
  const E = of('error'), W = of('warning'), T = of('typesetting');
  box.innerHTML = !P.log && !P.outcome ? none('No problems known', `Compile the project, and errors and warnings appear here in plain words.`)
    : !all.length ? `${none(P.outcome?.kind === 'fail' ? 'The compiler gave no answer' : 'No problems', P.outcome?.kind === 'fail' ? 'There is no log to read.' : 'The last compile went through cleanly.')}`
      : `${E.length ? '' : '<div class="h2">No errors</div>'}${group(E, plural(E.length, 'error'), 'r', 'err')}${group(W, plural(W.length, 'warning'), 'a', 'warn')}${group(T, `${plural(T.length, 'note')} on the layout`, 't', 'doc')}`;
  if (P.log) box.insertAdjacentHTML('beforeend', '<button type="button" class="btn plain" id="show-log">Show the full log</button>');
}
$('#panel-issues').addEventListener('click', (e) => {
  if (e.target.closest('#show-log')) return showLog();
  const it = e.target.closest('.log-item');
  if (!it) return;
  const x = P.logEntries[+it.dataset.i], F = fileFromLog(x.file);
  if (F && !F.binary) { goToLine(F, x.line); if (isPhone()) toggleSide(false); } else showLog();
});
function showIssue(i) {
  openPanel('issues');
  const it = $(`#panel-issues .log-item[data-i="${i}"]`);
  if (!it) return;
  it.scrollIntoView({ block: 'center' });
  it.classList.add('flash');
  setTimeout(() => it.classList.remove('flash'), 1600);
}
function showLog() {
  if (!P.log) { toast('Getting the log…', 20000); compile('log').then(() => { hideToast(); if (P?.log) showLog(); }); return; }
  showPdfPane();
  if (isPhone() && over) toggleSide(false);
  $('#logview').classList.remove('hidden');
  $('#log-text').focus();
}
$('#log-close').onclick = () => { $('#logview').classList.add('hidden'); };
$('#log-copy').onclick = async () => { await navigator.clipboard.writeText(P.log || ''); toast('Copied the log'); };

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
    el.innerHTML = ic(err ? 'err' : 'warn');
    el.title = this.items.map(({ e }) => { const w = inWords(e, COMMANDS); return `${w.title}${w.help ? `\n${w.help}` : ''}`.replaceAll('`', ''); }).join('\n\n');
    el.onclick = () => showIssue(this.items[0].i);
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

// ---------- Go to (Ctrl P): files, > commands, @ sections, : line ----------
const modKey = (e) => (isMac ? e.metaKey : e.ctrlKey);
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
    { label: job ? 'Stop compiling' : 'Compile', key: 'Ctrl+S', run: () => (job ? stopCompile() : compile()) },
    { label: useLocal() ? 'Compile on the server' : 'Compile on this computer', run: () => setLocalCompile(!useLocal()) },
    { label: 'Show the compile details', run: () => { if (isPhone()) { drawDetails(); openPop($('#cc-pop'), $('#btn-menu')); } else ccInfo.click(); } },
    { label: 'Show or hide the sidebar', key: 'Ctrl+B', run: () => toggleSide() },
    { label: 'Show or hide the PDF', key: 'Ctrl+Alt+B', run: () => togglePdf() },
    { label: 'Show or hide the outline', run: () => { openPanel('files'); layShut('outline', !lay.noOutline); } },
    { label: 'Show only the outline', run: () => { openPanel('files'); layShut('outline', false); layShut('files', !lay.noFiles); } },
    { label: 'Focus on writing', run: () => { toggleSide(false); setView('src'); } },
    { label: 'Reset the layout', run: resetLayout },
    { label: 'Fold everything', key: 'Ctrl+Alt+[', run: () => P.view && foldAll(P.view) },
    { label: 'Unfold everything', key: 'Ctrl+Alt+]', run: () => P.view && unfoldAll(P.view) },
    ...(ro ? [] : [
      { label: 'Insert a symbol…', run: () => setTimeout(openSymbols, 0) }, { label: 'Insert a figure…', run: () => setTimeout(() => openInsert('figure'), 0) },
      { label: 'Insert from my figures…', run: () => setTimeout(() => { openInsert('figure'); openMine(); }, 0) }, { label: 'Insert a table…', run: () => setTimeout(() => openInsert('table'), 0) },
    ]),
    { label: 'Go to line…', key: 'Ctrl+G', run: () => setTimeout(() => openPalette(':'), 0) },
    { label: 'Go to section…', key: 'Ctrl+Shift+O', run: () => setTimeout(() => openPalette('@'), 0) },
    { label: 'Search in all files', key: 'Ctrl+Shift+F', run: () => openSearch() },
    { label: 'Files', run: () => openPanel('files') },
    { label: 'Issues', run: () => openPanel('issues') },
    { label: 'Comments', run: () => openPanel('comments') },
    ...(P.canComment ? [{ label: 'New comment on the chosen text', key: 'Ctrl+Alt+M', run: () => setTimeout(newComment, 0) }] : []),
    { label: 'Suggest changes', run: () => openPanel('review') },
    { label: 'History', run: () => openPanel('history') },
    { label: 'Chat', run: () => openPanel('chat') },
    { label: 'Share', run: () => openShare() },
    { label: 'Settings…', key: 'Ctrl+,', run: () => openSettings() },
    { label: 'Keyboard shortcuts', run: () => openSettings('keys') },
    { label: 'Word count', run: wordCount },
    { label: 'Check grammar', run: grammarCheck },
    { label: 'Download the PDF', run: downloadPdf },
    { label: 'Download the source', run: downloadZip },
    { label: 'Show the full log', run: () => showLog() },
    ...(ro ? [] : [{ label: 'New file', run: () => setTimeout(() => newThing(false), 0) }, { label: 'New folder', run: () => setTimeout(() => newThing(true), 0) }, { label: 'Rename this project', run: () => setTimeout(renameProject, 0) }]),
    { label: 'Make a copy of this project', run: copyThis },
    { label: 'Light, dark or like the computer', run: () => openSettings('look') },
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
    if (!list.length) return [{ empty: 'This document has no sections yet' }];
  } else {
    const recent = P.tabs || [];
    list = [...P.files.values()].filter((F) => !F.folder).map((F) => {
      const parts = F.name.split('/');
      const r = recent.indexOf(F.fid);
      return { label: parts.pop(), detail: parts.join('/'), full: F.name, rank: r < 0 ? 999 : F.fid === P.active ? 500 : r, run: () => { showSource(); selectFile(F.fid); } };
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
  $('#palette-list').innerHTML = pal.items.slice(0, 200).map((it, i) => (it.empty
    ? `<li class="empty">${esc(it.empty)}</li>`
    : `<li data-i="${i}" id="pal-${i}" class="${i === pal.sel ? 'sel' : ''}" role="option" aria-selected="${i === pal.sel}"><span class="pl-label cut">${it.html ?? esc(it.label)}</span>${it.detail ? `<span class="pl-detail cut">${esc(it.detail)}</span>` : ''}${it.key ? `<span class="kbd">${esc(it.key)}</span>` : ''}</li>`)).join('');
  $('#palette-input').setAttribute('aria-activedescendant', `pal-${pal.sel}`);
  $('#palette-list li.sel')?.scrollIntoView({ block: 'nearest' });
}
function openPalette(prefix = '') {
  if (!P || edView.classList.contains('hidden')) return;
  hideToast();
  $('#palette').classList.remove('hidden');
  const inp = $('#palette-input');
  closePop(); closeMenu();
  if (prefix === '>' || prefix === '@' || prefix === ':') inp.dataset.p = prefix;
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
  if (!isPhone()) P?.view?.focus(); // back to the text; a command that opens something takes the focus from there
  it.run();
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

// ---------- Symbols ----------
const sym = { group: 'all', sel: 0, list: [] }, symBox = $('#symbols');
function renderSymbols() {
  const q = $('#sym-q').value;
  let list = findSymbols(q);
  if (!q.trim() && sym.group !== 'all') list = list.filter((s) => s.group === SYMBOL_GROUPS.find((g) => g.id === sym.group)?.title);
  sym.list = list;
  sym.sel = clamp(sym.sel, 0, Math.max(0, list.length - 1));
  $('#sym-tabs').innerHTML = [{ id: 'all', title: 'All' }, ...SYMBOL_GROUPS].map((g) => `<button type="button" role="tab" data-g="${g.id}" aria-selected="${!q.trim() && g.id === sym.group}" class="${!q.trim() && g.id === sym.group ? 'on' : ''}">${esc(g.title)}</button>`).join('');
  $('#sym-grid').innerHTML = list.length
    ? list.map((s, i) => `<button type="button" class="sym${i === sym.sel ? ' sel' : ''}" data-i="${i}" tabindex="-1" aria-label="${esc(s.cmd)}">${esc(s.ch)}</button>`).join('')
    : '<div class="none sym-none"><b>No symbol has this name</b>Try alpha, arrow or subset.</div>';
  symInfo();
  $('#sym-grid .sel')?.scrollIntoView({ block: 'nearest' });
}
function symInfo() {
  const cur = sym.list[sym.sel];
  $('#sym-info').innerHTML = cur ? `<code>${esc(cur.cmd)}</code><span>${esc(cur.group)}</span>` : '';
}
function openSymbols() {
  if (!P || P.readOnly) return;
  if (!P.view) return toast('Open a text file first, then insert a symbol.');
  sym.sel = 0; $('#sym-q').value = '';
  renderSymbols();
  openPop(symBox, isPhone() ? $('#btn-menu') : $('#btn-symbols'), { align: 'right', focus: '#sym-q', back: () => P?.view?.focus() });
}
function insertSymbol(s) {
  const v = P?.view;
  if (!v || P.readOnly || !s) return;
  const { from, to } = v.state.selection.main, inMath = !!mathAt(v.state.doc, from);
  const { text, cursor } = symbolInsert(s.cmd, inMath, v.state.doc.sliceString(to, to + 1));
  v.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + cursor }, scrollIntoView: true, userEvent: 'input' });
}
$('#btn-symbols').onclick = () => (popOpen(symBox) ? closePop(true) : openSymbols());
$('#sym-q').addEventListener('input', () => { sym.sel = 0; renderSymbols(); });
$('#sym-q').addEventListener('keydown', (e) => {
  const cols = getComputedStyle($('#sym-grid')).gridTemplateColumns.split(' ').length;
  const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
  if (d) { e.preventDefault(); if (sym.list.length) { sym.sel = clamp(sym.sel + d, 0, sym.list.length - 1); renderSymbols(); } } else if (e.key === 'Enter') { e.preventDefault(); insertSymbol(sym.list[sym.sel]); }
});
symBox.addEventListener('mousedown', (e) => { if (!e.target.closest('input')) e.preventDefault(); }); // the search keeps the focus
$('#sym-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-g]'); if (b) { $('#sym-q').value = ''; sym.group = b.dataset.g; sym.sel = 0; renderSymbols(); } });
$('#sym-grid').addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) { sym.sel = +b.dataset.i; insertSymbol(sym.list[sym.sel]); renderSymbols(); if (isPhone()) closePop(true); } });
$('#sym-grid').addEventListener('mousemove', (e) => { const b = e.target.closest('[data-i]'); if (b && +b.dataset.i !== sym.sel) { $('#sym-grid .sel')?.classList.remove('sel'); b.classList.add('sel'); sym.sel = +b.dataset.i; symInfo(); } });

// ---------- Figure and table ----------
const ins = { kind: 'figure', cells: [], labelEdited: false, shown: 0 };
const insDlg = $('#ins-dlg');
const pictures = () => [...P.files.values()].filter((F) => F.binary && !F.largeText && !P.gone.has(F.fid) && /\.(png|jpe?g|pdf)$/i.test(F.name)).sort((x, y) => x.name.localeCompare(y.name));
function openInsert(kind) {
  if (!P || P.readOnly) return;
  if (!P.view) return toast('Open a text file first, then insert something.');
  ins.kind = kind; ins.labelEdited = false;
  $('#ins-title').textContent = kind === 'figure' ? 'Insert a figure' : 'Insert a table';
  $('#ins-figure').classList.toggle('hidden', kind !== 'figure');
  $('#ins-table').classList.toggle('hidden', kind !== 'table');
  $('#ins-caption').value = ''; $('#ins-label').value = '';
  if (kind === 'figure') fillPictures();
  else {
    $('#tb-rows').value = 3; $('#tb-cols').value = 3; $('#tb-head').checked = true;
    ins.cells = Array.from({ length: 3 }, () => Array(3).fill(''));
    renderCells();
  }
  syncLabel();
  openSheet(insDlg, { focus: kind === 'figure' ? '#fig-pick' : '.tb-cell' });
}
function fillPictures(select) {
  const list = pictures();
  $('#fig-pick').innerHTML = list.length ? list.map((F) => `<option value="${esc(F.name)}">${esc(F.name)}</option>`).join('') : '<option value="">No pictures yet</option>';
  $('#fig-pick').disabled = !list.length;
  if (select && list.some((F) => F.name === select)) $('#fig-pick').value = select;
  $('#fig-none').classList.toggle('hidden', !!list.length);
  syncLabel();
  showPicked();
}
async function showPicked() { // the picture itself, so you see that it is the right one
  const box = $('#fig-show'), n = ++ins.shown, F = pictures().find((x) => x.name === $('#fig-pick').value);
  box.innerHTML = ic('image');
  if (!F) return;
  try {
    const bytes = await getBytes(F);
    if (n !== ins.shown) return;
    if (/\.pdf$/i.test(F.name)) { const c = await firstPage(bytes.slice(), 268); if (n === ins.shown) { const i = new Image(); i.src = c.toDataURL(); i.alt = ''; box.replaceChildren(i); } return; }
    const i = new Image();
    i.alt = ''; i.onload = () => { if (n === ins.shown) box.replaceChildren(i); };
    i.src = URL.createObjectURL(new Blob([bytes], { type: F.mime || mimeFor(F.name) }));
  } catch { /* the icon stays */ }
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
  toast(`Pasted ${plural(rows.length, 'row')}`, 2500);
});
$('#fig-pick').addEventListener('change', () => { syncLabel(); showPicked(); });
$('#ins-caption').addEventListener('input', syncLabel);
$('#ins-label').addEventListener('input', () => { ins.labelEdited = true; });
$('#fig-upload').onclick = () => $('#fig-file').click();
$('#fig-file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  if (!/\.(png|jpe?g|pdf)$/i.test(f.name)) return toast('Choose a PNG, JPG or PDF picture.');
  const folder = [...P.files.values()].some((F) => F.folder && F.name === 'figures') ? 'figures' : '', path = plain(f.name);
  await uploadFiles([{ file: f, path }], folder);
  const name = folder ? `${folder}/${path}` : path, t0 = Date.now();
  while (P && !pictures().some((F) => F.name === name) && Date.now() - t0 < 5000) await sleep(150);
  if (P) fillPictures(name);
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
  if (puts[0]?.kind === 'figure' && ins.kind === 'figure' && $('#fig-pick').value === puts[0].name) puts[0].done = true; // what the notes app sent has its place now
  insDlg.close();
  const { from, to } = v.state.selection.main, pre = from > v.state.doc.lineAt(from).from ? '\n' : '', text = `${pre}${block}\n`;
  v.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, scrollIntoView: true, userEvent: 'input' });
  v.focus();
  if (note) toast(note.trim(), 5000);
});
$('#ins-cancel').onclick = () => insDlg.close();

// ---------- Something from the notes app: it goes where the cursor is put ----------
const putBar = $('#put-bar');
let puts = []; // several can be sent one after the other: each waits until the one before has its place
function drawPut() {
  const x = puts[0];
  putBar.classList.toggle('hidden', !x);
  if (x) $('span', putBar).textContent = `${isTouch() ? 'Tap' : 'Click'} where ${puts.length > 1 && x.name ? x.name.split('/').pop() : `the ${x.kind}`} belongs, then press Insert`;
}
const endPut = () => { puts.shift(); drawPut(); };
function takeSent() {
  if (!P?.meta || !handOver.put.length) return;
  const mine = handOver.put.filter((x) => x.pid === P.pid);
  handOver.put = [];
  if (P.readOnly) return;
  const was = P.active;
  for (const x of mine) {
    if (x.kind === 'text') for (const F of P.files.values()) if (F.name === x.name) selectFile(F.fid); // it gets a tab
    if (!x.open) puts.push(x); // a complete document is only opened
  }
  if (mine.some((x) => !x.open)) { // back to the text where it belongs
    const F = P.files.get(was);
    if (!F?.ytext || P.active !== was) selectFile(F?.ytext ? was : P.meta.mainFile);
    showSource();
  }
  drawPut();
}
$('.ib', putBar).onclick = () => { const { kind, name } = puts[0]; endPut(); toast(kind === 'equation' ? 'The equation was not inserted' : `${name.split('/').pop()} stays in the project`); };
$('.btn', putBar).onclick = () => {
  const v = P?.view, x = puts[0];
  if (!v || !x) return toast('Open a text file first.');
  const { from, to } = v.state.selection.main, all = v.state.doc.toString(), begin = all.indexOf('\\begin{document}');
  if (begin >= 0 && from < begin + 16) return toast('Choose the place in the text first. It has to be below \\begin{document}.', 6000);
  if (x.kind === 'figure') { openInsert('figure'); fillPictures(x.name); return; } // caption, label and width are asked there
  const math = x.kind === 'equation' && mathAt(v.state.doc, from), pre = !math && from > v.state.doc.lineAt(from).from ? '\n' : '';
  const body = math ? x.tex : x.kind === 'equation' ? equationBlock(x.tex) : `\\input{${x.name.replace(/\.tex$/, '')}}`, text = math ? body : `${pre}${body}\n`;
  const note = x.kind === 'equation' && !math ? ensurePackage('amsmath') : '', at = v.state.selection.main.from;
  v.dispatch({ changes: { from: at, to: at + to - from, insert: text }, selection: { anchor: at + text.length }, scrollIntoView: true, userEvent: 'input' });
  endPut();
  v.focus();
  if (note) toast(note.trim(), 5000);
};
insDlg.addEventListener('close', () => { if (puts[0]?.done) endPut(); });
$('#btn-fig').onclick = () => openInsert('figure');
$('#btn-tab').onclick = () => openInsert('table');

// ---------- My figures: plots kept by figkeep on this computer ----------
// Asked only after somebody has used the button once in this browser, so nobody else gets a question from the browser.
const mine = { list: null, timer: null, urls: new Map(), sent: '' };
const usesGallery = () => store.getItem('tt-figures') === '1';
async function askGallery() {
  mine.list = await myFigures();
  if (mine.list) store.setItem('tt-figures', '1');
  return mine.list;
}
async function openMine() {
  openSheet($('#mine-dlg'));
  $('#mine-wait').classList.toggle('hidden', !!mine.list);
  if (!mine.list) { $('#mine-none').classList.add('hidden'); $('#mine-again').classList.add('hidden'); }
  const list = await askGallery();
  $('#mine-wait').classList.add('hidden');
  $('#mine-none').classList.toggle('hidden', !!list);
  $('#mine-again').classList.toggle('hidden', !!list);
  $('#mine-some').classList.toggle('hidden', !list);
  if (list) { $('#mine-search').value = ''; renderMine(); if (!isPhone()) $('#mine-search').focus(); }
}
function renderMine() {
  const words = $('#mine-search').value.toLowerCase().split(/\s+/).filter(Boolean);
  const list = mine.list.filter((f) => words.every((w) => f.name.toLowerCase().includes(w)));
  const inside = new Map([...P.files.values()].filter((F) => F.fig).map((F) => [F.fig.id, F]));
  $('#mine-list').innerHTML = list.slice(0, 200).map((f) => {
    const F = inside.get(f.id), note = !F ? '' : F.fig.v === f.version ? 'in this project' : 'newer than in this project';
    return `<button type="button" class="mine" data-id="${esc(f.id)}"><span class="mine-pic"></span><b>${esc(f.name)}</b><small>${ago(Date.parse(f.made))}${note ? `, ${note}` : ''}</small></button>`;
  }).join('') || none(mine.list.length ? 'No figure has this name' : 'Your gallery has no figures yet');
  const seen = new IntersectionObserver((es) => es.forEach(async (e) => {
    if (!e.isIntersecting) return;
    seen.unobserve(e.target);
    const f = mine.list?.find((x) => x.id === e.target.dataset.id);
    if (!f?.show) return;
    try {
      if (!mine.urls.has(f.show)) mine.urls.set(f.show, await previewOf(f));
      const img = new Image(); img.alt = ''; img.src = mine.urls.get(f.show);
      $('.mine-pic', e.target).replaceChildren(img);
    } catch { /* it stays blank */ }
  }), { root: $('#mine-list'), rootMargin: '300px' });
  $$('#mine-list .mine').forEach((b) => seen.observe(b));
}
/** Put a figure of the gallery into the project, or over the version that is there. Returns its name in the project. */
async function takeFigure(f, old) {
  const file = fileFor(f, old && ext(old.name));
  if (file.size > MAX_UPLOAD) throw new Error(`${f.name} is larger than ${MAX_UPLOAD / 1048576} MB`);
  let into = old && ext(old.name) === file.kind ? old : null, name = into?.name;
  if (!into) {
    const folder = [...P.files.values()].some((F) => F.name === 'figures' || F.name.startsWith('figures/')) ? 'figures/' : '';
    name = `${folder}${plainName(f.name)}.${file.kind}`;
    const there = [...P.files.values()].find((F) => F.name === name);
    if (there && there.fig?.id !== f.id) {
      const say = there.binary ? await ask({ title: `${name.split('/').pop()} is already in this project`, text: 'Replace it with the figure from your gallery, or keep both under different names?', action: 'Replace', also: 'Keep both' }) : 'also';
      if (say === false) return null;
      if (say === true) into = there;
      else for (let n = 2; nameTaken(name); n++) name = `${folder}${plainName(f.name)}-${n}.${file.kind}`;
    } else into = there;
  }
  const { pid } = P, bytes = await download(file);
  if (P?.pid !== pid) return null;
  await storeBinary(pid, into ? doc(filesCol(pid), into.fid) : doc(filesCol(pid)), name, bytes, { fig: { id: f.id, v: f.version, n: f.number } });
  return name;
}
async function useNewer(F) {
  await askGallery();
  const f = newerThan(F.fig, mine.list);
  if (!f) { toast(mine.list ? 'This is already the newest version' : 'Your figure gallery is not running'); return renderFiles(); }
  const name = await takeFigure(f, F);
  if (name) toast(`${name.split('/').pop()} is now version ${f.number}${settings.auto ? '' : '. Compile to see it in the PDF'}`, 4000);
}
function showNewer() {
  const box = $('#bin-newer');
  if (!box) return;
  const F = P?.files.get(P.active), f = newerThan(F?.fig, mine.list);
  box.innerHTML = !F?.fig ? '' : f ? `<span class="grow">Your gallery has version ${f.number}. This is version ${F.fig.n}.</span>${P.readOnly ? '' : '<button type="button" id="bin-take" class="btn sm">Use the newer one</button>'}` : `<span>Version ${F.fig.n} from a figure gallery</span>`;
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
  const b = e.target.closest('.mine'), f = b && mine.list?.find((x) => x.id === b.dataset.id);
  if (!f || b.disabled) return;
  b.disabled = true;
  try {
    const old = [...P.files.values()].find((F) => F.fig?.id === f.id), name = old?.fig.v === f.version ? old.name : await takeFigure(f, old);
    if (name) {
      const t0 = Date.now();
      while (P && !pictures().some((F) => F.name === name) && Date.now() - t0 < 5000) await sleep(100);
      $('#mine-dlg').close();
      if (insDlg.open) fillPictures(name);
      watchFigures();
      if (old && old.fig.v !== f.version) toast(`${name.split('/').pop()} is now version ${f.number}`, 3000);
    }
  } catch (er) { toast(niceError(er)); }
  b.disabled = false;
});

// ---------- Keyboard (capture phase, so it works inside the text too) ----------
document.addEventListener('keydown', (e) => {
  if (!P || edView.classList.contains('hidden') || !modKey(e) || $('dialog[open]')) return;
  const inText = !!e.target.closest?.('.cm-editor');
  const vimHere = settings.keys === 'vim' && inText && !isMac; // Ctrl+B and Ctrl+G are Vim keys
  let act = null;
  if (e.code === 'KeyB' && !e.shiftKey && !vimHere) act = e.altKey ? () => togglePdf() : () => toggleSide();
  else if (e.code === 'KeyP' && !e.altKey) act = () => openPalette(e.shiftKey ? '>' : '');
  else if (e.code === 'KeyO' && e.shiftKey && !e.altKey) act = () => openPalette('@');
  else if (e.code === 'KeyF' && e.shiftKey && !e.altKey) act = () => openSearch();
  else if (e.code === 'KeyG' && !e.shiftKey && !e.altKey && !vimHere && P.view && inText) act = () => openPalette(':');
  else if (e.code === 'KeyM' && e.altKey && !e.shiftKey) act = () => newComment();
  else if (e.key === ',' && !e.altKey && !e.shiftKey) act = () => openSettings();
  else if ((e.code === 'KeyS' || e.code === 'Enter') && !e.altKey && !e.shiftKey && !inText) act = () => compile();
  if (!act) return;
  e.preventDefault();
  e.stopPropagation();
  act();
}, true);

// ---------- The project: its menu, copies, downloads ----------
function renameProject() {
  if (!P?.meta || P.readOnly) return;
  const e = $('#proj-title');
  nameInPlace(e, { value: P.meta.name, label: 'Project name', save: (v) => { $('#proj-name').textContent = v; return updateDoc(projDoc(P.pid), { name: v.slice(0, 200) }); }, done: () => { if (!P) return; $('#proj-name').textContent = P.meta.name; renderSave(); } });
}
async function copyThis() {
  const id = await copyProject({ id: P.pid, ...P.meta });
  if (id) toast(`Copied “${P?.meta.name || ''}”`, 8000, { label: 'Open the copy', run: () => { handOver.name = id; location.hash = `#/p/${id}`; } });
}
async function archiveThis() {
  const ref = doc(db, 'userprefs', user.uid), { pid } = P, { name } = P.meta;
  try {
    const s = await getDoc(ref), d = s.exists() ? s.data() : {}, was = d.archived || [], put = (list) => setDoc(ref, { tags: d.tags || [], assign: d.assign || {}, archived: list });
    await put([...new Set([...was, pid])]);
    location.hash = '#/';
    setTimeout(() => toast(`Archived “${name}”`, 8000, { label: 'Undo', run: () => put(was) }), 100);
  } catch (e) { toast(niceError(e)); }
}
const phoneItems = () => (!isPhone() ? [] : [
  { act: 'details', icon: 'clock', label: P.outcome?.text || 'How to compile', run: () => { drawDetails(); openPop($('#cc-pop'), $('#btn-menu')); } },
  { act: 'share', icon: 'adduser', label: 'Share', run: openShare }, '-',
  ...(P.readOnly ? [] : [{ act: 'symbols', icon: 'sigma', label: 'Insert a symbol', run: openSymbols }, { act: 'figure', icon: 'image', label: 'Insert a figure', run: () => openInsert('figure') }, { act: 'table', icon: 'table', label: 'Insert a table', run: () => openInsert('table') }]),
  P.canComment && { act: 'comment', icon: 'note', label: 'Comment on the chosen text', run: newComment }, { act: 'topdf', icon: 'open', label: 'Show this line in the PDF', run: syncToPdf }, '-',
]);
$('#proj-title').onclick = (e) => openMenu(e.currentTarget, [
  !P.readOnly && { act: 'rename', icon: 'pencil', label: 'Rename', run: renameProject },
  { act: 'copy', icon: 'copy', label: 'Make a copy', run: copyThis }, { act: 'archive', icon: 'archive', label: 'Archive', run: archiveThis }, '-',
  { act: 'pdf', icon: 'pdf', label: 'Download the PDF', run: downloadPdf }, { act: 'zip', icon: 'download', label: 'Download the source', run: downloadZip },
  { act: 'github', icon: 'branch', label: 'Back up to GitHub…', run: () => openSettings('github') },
], { align: 'left', label: 'Project', width: isPhone() ? 0 : 230 });
$('#btn-menu').onclick = (e) => openMenu(e.currentTarget, [
  ...phoneItems(),
  { act: 'goto', icon: 'search', label: 'Go to file or command…', key: 'Ctrl+P', run: () => openPalette() }, '-',
  { act: 'words', icon: 'hash', label: 'Word count', run: wordCount }, { act: 'grammar', icon: 'spell', label: 'Check grammar', run: grammarCheck }, { act: 'keys', icon: 'kb', label: 'Keyboard shortcuts', run: () => openSettings('keys') }, '-',
  { act: 'settings', icon: 'sliders', label: 'Settings…', key: 'Ctrl+,', run: () => openSettings() },
], { label: 'More', width: isPhone() ? 0 : 236 });
async function currentProjectFiles() { // all files as { path: bytes }
  const files = {};
  for (const F of P.files.values()) {
    if (F.folder || P.gone.has(F.fid)) continue;
    if (!F.loaded) throw new Error('The files are still loading. Try again in a second.');
    files[F.name] = F.binary ? await getBytes(F) : new TextEncoder().encode(F.ytext.toString());
  }
  return files;
}
async function downloadZip() {
  if (!P) return;
  try { downloadBlob(await zipBlob(await currentProjectFiles()), `${safeName(P.meta.name)}.zip`); toast(`Downloaded “${P.meta.name}”`); } catch (e) { toast(niceError(e)); }
}

// ---------- The sidebar: six panels, one at a time. Each keeps what was typed and where it was scrolled ----------
const PANELS = [['files', 'folder', 'Files'], ['search', 'search', 'Search'], ['issues', 'warn', 'Issues'], ['review', 'review', 'Review'], ['history', 'clock', 'History'], ['chat', 'chat', 'Chat']];
$('#side-tabs').innerHTML = PANELS.map(([k, icon, label]) => `<button type="button" role="tab" id="tab-${k}" data-tab="${k}" aria-controls="panel-${k}" aria-label="${label}" title="${label}">${ic(icon)}</button>`).join('');
$('#side-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) openPanel(b.dataset.tab); });
$('#side-tabs').addEventListener('keydown', (e) => { const to = moveIn($('#side-tabs'), '[data-tab]', e, { across: true }); if (to) openPanel(to.dataset.tab); });
/** The one way into a panel. 'comments' and 'review' both open Review; quiet: the sidebar does not appear by itself. */
function openPanel(name, { quiet = false } = {}) {
  if (!P) return;
  if (name === 'settings') return openSettings();
  if (name === 'comments' || name === 'review') { if (name === 'comments' && P.show === 'changes') P.show = 'all'; name = 'review'; }
  if (!PANELS.some(([k]) => k === name)) name = 'files';
  const now = P.panel !== name;
  P.panel = name;
  if (!isPhone()) store.setItem('tt-side', name);
  for (const [k] of PANELS) { const on = k === name, b = $(`#tab-${k}`); $(`#panel-${k}`).classList.toggle('hidden', !on); b.classList.toggle('on', on); b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; }
  if (now || !$(`#panel-${name}`).firstChild) renderPanel();
  if (!quiet && !sideShown()) toggleSide(true);
  if (name === 'chat' && sideShown()) { markChatSeen(); setTimeout(() => { const l = $('#panel-chat .chat-list'); if (l) l.scrollTop = l.scrollHeight; }, 0); }
  dots();
}
const DRAW = { files: renderFiles, search: drawSearch, issues: renderIssues, review: drawReview, history: drawHistory, chat: drawChat };
function renderPanel() { if (P?.panel) DRAW[P.panel](); }
// small dots on the icons: blue for unread messages, red for errors. The numbers stand in the hints.
function dots() {
  if (!P) return;
  const unread = P.messages.filter((m) => m.by !== user.uid && tsMs(m.ts) > P.chatSeen).length, errors = P.logEntries.filter((e) => e.type === 'error').length;
  const open = [...P.comments.values()].filter((c) => !c.resolved).length, changes = P.changes.size;
  const set = (k, dot, tip) => { const b = $(`#tab-${k}`), had = $('em', b); if (dot && !had) b.insertAdjacentHTML('beforeend', `<em class="${dot}"></em>`); else if (!dot) had?.remove(); if (tip !== b.dataset.tip) { b.removeAttribute('title'); b.dataset.tip = tip; b.setAttribute('aria-label', tip); } };
  set('chat', unread && !(P.panel === 'chat' && sideShown()) ? 'b' : '', unread ? `Chat, ${plural(unread, 'new message')}` : 'Chat');
  set('issues', errors ? 'r' : '', errors ? `Issues, ${plural(errors, 'error')}` : 'Issues');
  set('review', '', open || changes ? `Review, ${[open && plural(open, 'comment'), changes && plural(changes, 'suggestion')].filter(Boolean).join(' and ')}` : 'Review');
}
// a list is drawn again when somebody else writes: the text and the cursor in its fields stay
function keepTyping(root, draw) {
  const a = document.activeElement, had = a && root.contains(a) && a.dataset.k ? { k: a.dataset.k, s: a.selectionStart, e: a.selectionEnd } : null, top = root.scrollTop;
  $$('[data-k]', root).forEach((f) => { if (f.value) P.drafts.set(f.dataset.k, f.value); else P.drafts.delete(f.dataset.k); });
  draw();
  $$('[data-k]', root).forEach((f) => { if (P.drafts.has(f.dataset.k)) f.value = P.drafts.get(f.dataset.k); });
  root.scrollTop = top;
  const f = had && $(`[data-k="${CSS.escape(had.k)}"]`, root);
  if (f) { f.focus({ preventScroll: true }); try { f.setSelectionRange(had.s, had.e); } catch { /* not a text field */ } }
}

// ---------- Search in all files, and replace ----------
const MAX_HITS = 500;
const how = { case: false, word: false, re: false };
function drawSearch() {
  const box = $('#panel-search');
  if (!box.firstChild) {
    box.innerHTML = `<label class="find">${ic('search')}<input id="find-q" type="text" placeholder="Search in all files" aria-label="Search in all files" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"><span class="opt3"><button type="button" data-o="case" title="Match capital letters">Aa</button><button type="button" data-o="word" title="Whole words only">ab|</button><button type="button" data-o="re" title="Regular expression">.*</button></span></label>
      <label class="find edit-only" id="find-reps">${ic('restore')}<input id="find-rep" type="text" placeholder="Replace with" aria-label="Replace with" autocomplete="off" autocapitalize="off" spellcheck="false"><button type="button" id="find-rep-all" class="btn">Replace all</button></label>
      <p id="find-sum" class="sum" role="status"></p><div id="find-list"></div>`;
    let timer = null;
    $('#find-q').oninput = () => { clearTimeout(timer); timer = setTimeout(runSearch, 150); };
    $('#find-q').onkeydown = (e) => { if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); const h = $('#find-list .hit'); if (e.key === 'Enter') h?.click(); else h?.focus(); } };
    $('.opt3', box).onclick = (e) => { const b = e.target.closest('[data-o]'); if (b) { how[b.dataset.o] = !how[b.dataset.o]; runSearch(); $('#find-q').focus(); } };
    $('#find-rep-all').onclick = replaceAll;
    $('#find-list').onclick = (e) => { const h = e.target.closest('.hit'), F = h && P.files.get(h.dataset.fid); if (F) { goToRange(F, +h.dataset.from, +h.dataset.to); if (isPhone()) toggleSide(false); } };
    $('#find-list').onkeydown = (e) => moveIn($('#find-list'), '.hit', e);
  }
  runSearch();
}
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
  const src = how.re ? q : escRe(q);
  try { return new RegExp(how.word ? `\\b(?:${src})\\b` : src, `${how.case ? 'g' : 'gi'}u`); } catch { return 'bad'; }
}
function findHits() {
  const re = searchRegex();
  if (!re || re === 'bad') return re;
  const out = [];
  let total = 0;
  for (const F of [...P.files.values()].filter((x) => x.ytext && x.loaded && !P.gone.has(x.fid)).sort((a, b) => a.name.localeCompare(b.name))) {
    const text = F.ytext.toString(), hits = [];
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
function runSearch() {
  const list = $('#find-list'), sum = $('#find-sum');
  if (!list || !P) return;
  $$('#panel-search [data-o]').forEach((b) => b.setAttribute('aria-pressed', how[b.dataset.o]));
  const r = findHits();
  $('#find-reps').classList.toggle('hidden', !r || r === 'bad' || !r.total);
  if (!r) { sum.textContent = 'Every text file of the project is searched. Enter opens the first result.'; list.innerHTML = ''; return; }
  if (r === 'bad') { sum.textContent = 'This is not a valid regular expression.'; list.innerHTML = ''; return; }
  sum.textContent = r.total ? `${r.more ? `More than ${MAX_HITS}` : r.total} in ${plural(r.files.length, 'file')}${r.more ? '. The first ones are shown' : ''}` : 'Nothing found';
  list.innerHTML = r.files.map(({ F, text, hits }) => `<div class="h2" title="${esc(F.name)}"><span class="cut">${esc(F.name)}</span><span class="num">${hits.length}</span></div>${hits.map((h) => {
    const ls = text.lastIndexOf('\n', h.from - 1) + 1, nl = text.indexOf('\n', h.to), le = nl < 0 ? text.length : nl, a = Math.max(ls, h.from - (h.from - ls > 16 ? 10 : 16)), z = Math.min(le, h.to + 80);
    return `<button type="button" class="hit" data-fid="${F.fid}" data-from="${h.from}" data-to="${h.to}"><span class="n num">${text.slice(0, h.from).split('\n').length}</span><span class="tx">${a > ls ? '…' : ''}${esc(text.slice(a, h.from).replace(/^\s+/, ''))}<mark>${esc(text.slice(h.from, h.to))}</mark>${esc(text.slice(h.to, z))}</span></button>`;
  }).join('')}`).join('');
}
async function replaceAll() {
  const r = findHits(), p = P;
  if (!r || r === 'bad' || !r.total) return toast('There is nothing to replace');
  if (P.meta?.track) return toast('“Suggest changes” is on. Replace in the open file (Ctrl F) instead, so that each change can be accepted.', 8000);
  if (r.more) return toast(`More than ${MAX_HITS} places. Search for something narrower first.`);
  const rep = $('#find-rep').value, re = searchRegex(), one = new RegExp(re.source, re.flags.replace('g', '')), after = [];
  $('#find-rep-all').classList.add('busy');
  for (const { F, text, hits } of r.files) {
    if (F.ytext.toString() !== text) continue; // changed meanwhile: skip, the list is refreshed below
    try { await soon(saveVersion(F, 'Before replace all')); } catch { /* still replace */ }
    F.ydoc.transact(() => {
      for (const h of [...hits].reverse()) {
        const by = how.re ? text.slice(h.from, h.to).replace(one, rep) : rep;
        F.ytext.delete(h.from, h.to - h.from);
        if (by) F.ytext.insert(h.from, by);
      }
    }, 'replace');
    after.push({ F, before: text, now: F.ytext.toString() });
  }
  $('#find-rep-all').classList.remove('busy');
  toast(`Replaced ${plural(r.total, 'place')} in ${plural(after.length, 'file')}`, 9000, { label: 'Undo', run: () => putBack(p, after) });
  runSearch();
}
/** Undo for whole texts: only where nothing was written since. The rest can be found in History. */
function putBack(p, list) {
  if (P !== p) return;
  let kept = 0;
  for (const { F, before, now } of list) {
    if (F.ytext.toString() !== now) { kept++; continue; }
    F.ydoc.transact(() => { F.ytext.delete(0, F.ytext.length); F.ytext.insert(0, before); }, 'undo');
  }
  if (kept) toast(`${kept === 1 ? 'One file has' : `${kept} files have`} changed since. The earlier text is in History, under “Before …”.`, 9000);
  if (P.panel === 'search') runSearch();
  if (P.panel === 'history') drawHistory();
}

// ---------- Review: comments and suggested changes in one list ----------
const placeOf = (x) => { const F = P.files.get(x.fid); return F?.ydoc && x.from ? relAbs(F, x.from) ?? 1e9 : -1; };
const said = (text) => esc(text).replace(/(^|[\s(])(@[\w.+-]+(?:@[\w-]+(?:\.[\w-]+)+)?)/g, '$1<span class="atn">$2</span>');
const whoIs = (x, name = x.name) => (x.by === user.uid ? 'You' : name);
const colorOf = (x) => (x.byEmail || x.email ? colorFor(x.byEmail || x.email).color : x.by === user.uid ? P.me.color : x.color || '#6e6e73');
const head = (x, extra = '') => `<div class="who">${face(x.name || '?', colorOf(x), { cls: 's', tip: '' })}<b class="cut">${esc(whoIs(x))}</b><small title="${esc(fullDate(tsMs(x.ts)))}">${agoShort(tsMs(x.ts))}</small>${extra}</div>`;
function commentBody(c, { open = false } = {}) {
  const F = P.files.get(c.fid), mayDelete = P.canComment && (c.by === user.uid || P.meta.owner === user.uid), old = c.pic && F && c.pic !== F.hash;
  return `${head(c, mayDelete ? `<button type="button" class="ib" data-cact="more" title="More" aria-label="More" aria-haspopup="menu">${ic('dots')}</button>` : '')}
    ${old ? '<div class="quiet">About an earlier version of this picture</div>' : ''}${c.quote ? `<div class="qt">${esc(c.quote.length > 140 ? `${c.quote.slice(0, 140)}…` : c.quote)}</div>` : ''}<div class="said">${said(c.text)}</div>
    ${(c.replies || []).map((r) => `<div class="rep">${head(r)}<div class="said">${said(r.text)}</div></div>`).join('')}
    ${!P.canComment ? '' : `${open ? `<div class="answer"><label class="find"><input type="text" data-k="re-${c.id}" class="reply-input" data-cid="${c.id}" placeholder="Reply" aria-label="Reply" autocomplete="off" enterkeyhint="send"></label></div>` : ''}<div class="do">${open ? '' : '<button type="button" class="btn" data-cact="reply">Reply</button>'}<button type="button" class="btn" data-cact="${c.resolved ? 'reopen' : 'resolve'}">${c.resolved ? 'Reopen' : `${ic('check')}Resolve`}</button></div>`}`;
}
function changeBody(ch) {
  const F = P.files.get(ch.fid), a = F?.ydoc ? relAbs(F, ch.from) : null, b = F?.ydoc ? relAbs(F, ch.to) : null, text = a != null && b != null && b > a ? F.ytext.toString().slice(a, b) : '';
  return `${head(ch)}<div>${ch.type === 'ins' ? 'Added' : 'Deleted'} <span class="${ch.type === 'ins' ? 'ins-text' : 'del-text'}">${esc(text.slice(0, 200)) || '…'}</span></div>${P.readOnly ? '' : '<div class="do"><button type="button" class="btn" data-ract="accept">Accept</button><button type="button" class="btn" data-ract="reject">Reject</button></div>'}`;
}
function drawReview() {
  const box = $('#panel-review');
  if (!P?.meta) return;
  const what = P.show || 'all', F = P.files.get(P.active), picture = F?.binary && !F.largeText && isImageName(F.name);
  const comments = what === 'changes' ? [] : [...P.comments.values()].filter((c) => !P.gone.has(c.id)), changes = what === 'comments' ? [] : [...P.changes.values()];
  const byFile = new Map();
  const add = (x, html, k) => { const n = P.files.get(x.fid)?.name || 'Deleted file'; if (!byFile.has(x.fid)) byFile.set(x.fid, { n, list: [] }); byFile.get(x.fid).list.push({ at: placeOf(x), ts: tsMs(x.ts), html, k }); };
  comments.filter((c) => !c.resolved).forEach((c) => add(c, `<div class="card cmt${c.id === P.activeComment ? ' active' : ''}" data-cid="${c.id}" data-go>${commentBody(c, { open: P.replying === c.id })}</div>`));
  changes.forEach((ch) => add(ch, `<div class="card chg" data-chid="${ch.id}" data-go>${changeBody(ch)}</div>`));
  const groups = [...byFile].sort((a, b) => (b[0] === P.active) - (a[0] === P.active) || a[1].n.localeCompare(b[1].n)), done = comments.filter((c) => c.resolved);
  keepTyping(box, () => {
    box.innerHTML = `<div class="seg full" role="group" aria-label="Show">${[['all', 'All'], ['comments', 'Comments'], ['changes', 'Changes']].map(([k, label]) => `<button type="button" data-show="${k}" class="${what === k ? 'on' : ''}" aria-pressed="${what === k}">${label}</button>`).join('')}</div>
      ${picture && P.canComment && what !== 'changes' ? `<div class="newc answer"><textarea id="pic-new" class="fld" data-k="pic-${F.fid}" placeholder="Comment on this picture" aria-label="Comment on this picture"></textarea><div class="do"><button type="button" class="btn go" id="cmt-add">Comment</button></div></div>` : ''}
      ${changes.length > 1 && !P.readOnly ? `<div class="row1" style="padding:0 0 10px"><button type="button" class="btn sm" id="acc-all">Accept all</button><button type="button" class="btn sm" id="rej-all">Reject all</button></div>` : ''}
      ${groups.map(([fid, g]) => `${groups.length > 1 || fid !== P.active ? `<div class="h2"><span class="cut">${esc(g.n)}</span></div>` : ''}${g.list.sort((a, b) => a.at - b.at || a.ts - b.ts).map((x) => x.html).join('')}`).join('') || (what === 'changes' ? none('No suggested changes', P.meta.track ? 'What is typed from now on appears here, to accept or reject.' : 'Switch on “Suggest changes” below, and edits wait here until somebody accepts them.') : what === 'comments' ? none('No open comments', P.canComment ? 'Choose some text and press the comment button above it.' : '') : none('Nothing to review', P.canComment ? 'Choose some text and press the comment button above it.' : ''))}
      ${done.length ? `<button type="button" class="btn plain" id="show-done">${P.showResolved ? 'Hide' : 'Show'} ${plural(done.length, 'resolved comment')}</button>${P.showResolved ? done.map((c) => `<div class="card cmt resolved" data-cid="${c.id}" data-go>${commentBody(c)}</div>`).join('') : ''}` : ''}
      ${what !== 'comments' ? `<label class="row1"><span class="grow">Suggest changes<small>For everyone here: edits wait until somebody accepts them</small></span><input type="checkbox" class="sw" id="track-toggle"${P.meta.track ? ' checked' : ''}${P.readOnly ? ' disabled' : ''}></label>` : ''}
      ${!P.canComment ? '<p class="sum">You can read comments, but not write them.</p>' : ''}`;
  });
  $$('.reply-input, textarea', box).forEach(mentions);
}
$('#panel-review').addEventListener('change', (e) => { if (e.target.id === 'track-toggle') updateDoc(projDoc(P.pid), { track: e.target.checked }).catch((er) => toast(niceError(er))); });
$('#panel-review').addEventListener('click', async (e) => {
  const b = e.target.closest('button'), card = e.target.closest('.card');
  if (b?.dataset.show) { P.show = b.dataset.show; return drawReview(); }
  if (b?.id === 'show-done') { P.showResolved = !P.showResolved; return drawReview(); }
  if (b?.id === 'cmt-add') return addPictureComment();
  if (b?.id === 'acc-all' || b?.id === 'rej-all') return allChanges(b.id === 'acc-all');
  if (card?.dataset.chid) {
    if (b?.dataset.ract) return resolveChange(card.dataset.chid, b.dataset.ract === 'accept').then(() => renderPanel());
    return showChange(card.dataset.chid, false);
  }
  if (!card || (await commentAction(e, card.dataset.cid)) || e.target.closest('input, textarea, button')) return;
  goToComment(card.dataset.cid);
});
async function allChanges(accept) {
  const list = [...P.changes.values()];
  if (!await ask({ title: `${accept ? 'Accept' : 'Reject'} all ${list.length} changes?`, text: accept ? 'Everything that was added stays, and everything that was deleted goes.' : 'The text goes back to what it was before the suggestions.', action: accept ? 'Accept all' : 'Reject all', bad: !accept })) return;
  for (const ch of list) await resolveChange(ch.id, accept);
  toast(`${accept ? 'Accepted' : 'Rejected'} ${plural(list.length, 'change')}`);
  renderPanel();
}
/** What the buttons of a comment do, in the list and in the card beside the text. Gives true when it was one of them. */
async function commentAction(e, cid) {
  const b = e.target.closest('[data-cact]'), c = P.comments.get(cid), p = P;
  if (!b || !c) return false;
  const act = b.dataset.cact, ref = doc(commentsCol(P.pid), c.id);
  if (act === 'reply') { P.replying = cid; drawReview(); $(`.reply-input[data-cid="${cid}"]`, $('#panel-review'))?.focus(); return true; }
  if (act === 'more') {
    openMenu(b, [{ act: 'copytext', icon: 'copy', label: 'Copy the text', run: async () => { await navigator.clipboard.writeText(c.text); toast('Copied'); } }, { act: 'delete', icon: 'trash', label: 'Delete comment', bad: true, run: () => {
      closeThread();
      undoable({ text: 'Deleted the comment', hide: () => { p.gone.add(cid); refreshComments(); }, show: () => { p.gone.delete(cid); refreshComments(); }, run: async () => { await deleteDoc(ref); p.gone.delete(cid); } });
    } }], { label: 'Comment' });
    return true;
  }
  if (act === 'resolve') closeThread();
  if (act === 'resolve') toast('Resolved', 6000, { label: 'Undo', run: () => updateDoc(ref, { resolved: false }).catch((er) => toast(niceError(er))) });
  updateDoc(ref, { resolved: act === 'resolve' }).catch((er) => toast(niceError(er)));
  return true;
}
const refreshComments = () => { if (!P) return; scheduleMarks(); dots(); if (P.panel === 'review') drawReview(); };
async function reply(cid, text) {
  const c = P.comments.get(cid);
  if (!c || !text) return;
  P.drafts.delete(`re-${cid}`);
  P.replying = null;
  try { await updateDoc(doc(commentsCol(P.pid), cid), { replies: arrayUnion({ text, by: user.uid, email: myEmail(), name: P.me.name, ts: Date.now() }) }); notify(cid, 'reply', text); } catch (e) { P.drafts.set(`re-${cid}`, text); toast(niceError(e)); }
}
function goToComment(cid) {
  const c = P.comments.get(cid), F = c && P.files.get(c.fid);
  if (!F) return;
  P.activeComment = cid;
  $$('#panel-review .cmt').forEach((x) => x.classList.toggle('active', x.dataset.cid === cid));
  if (F.binary || !c.from) { selectFile(F.fid); return; }
  const a = relAbs(F, c.from), b = relAbs(F, c.to);
  if (a != null && b != null) goToRange(F, a, b);
  scheduleMarks();
  if (isPhone()) toggleSide(false);
}
function showChange(id, panel = true) {
  const ch = P.changes.get(id), F = ch && P.files.get(ch.fid);
  if (!F?.ydoc) return;
  if (panel) { openPanel('review'); if (P.show === 'comments') { P.show = 'all'; drawReview(); } $(`#panel-review [data-chid="${id}"]`)?.scrollIntoView({ block: 'nearest' }); } else { const a = relAbs(F, ch.from), b = relAbs(F, ch.to); if (a != null && b != null) goToRange(F, a, b); }
  $$('#panel-review .chg').forEach((x) => x.classList.toggle('active', x.dataset.chid === id));
}

// ---------- A comment beside its words ----------
const cmtPop = $('#cmt-pop');
let thread = null; // { cid } an open comment, or { fresh: { fid, from, to, quote } } one that is being written
let lastSpot = null;
function spot() { // where the words are on the screen; when they are scrolled away, the edge of the text
  const v = P?.view, box = $('.srcp').getBoundingClientRect();
  if (!v || !thread) return lastSpot;
  let pos = thread.fresh?.to;
  if (thread.cid) { const c = P.comments.get(thread.cid), F = P.files.get(P.active); pos = c && F?.ydoc ? relAbs(F, c.to) : null; }
  const r = pos == null ? null : v.coordsAtPos(Math.min(pos, v.state.doc.length));
  if (r) lastSpot = new DOMRect(clamp(r.left - 30, box.left, box.right), clamp(r.top, box.top + 40, box.bottom - 20), 1, r.bottom - r.top);
  return lastSpot;
}
function closeThread() { if (popOpen(cmtPop)) closePop(); }
const threadClosed = () => { thread = null; if (P) { P.activeComment = null; scheduleMarks(); $$('#panel-review .cmt.active').forEach((x) => x.classList.remove('active')); } };
function openThread(cid) {
  const c = P.comments.get(cid);
  if (!c || (thread?.cid === cid && popOpen(cmtPop))) return;
  closeThread();
  thread = { cid };
  P.activeComment = cid;
  scheduleMarks();
  redrawThread(true);
  openPop(cmtPop, P.view?.dom, { align: 'left', gap: 8, rect: spot, focus: '.reply-input', onClose: threadClosed });
}
function redrawThread(force = false) {
  if (!thread?.cid || (!force && !popOpen(cmtPop))) return;
  const c = P.comments.get(thread.cid);
  if (!c || c.resolved) return closeThread();
  keepTyping(cmtPop, () => { const g = $('.grab', cmtPop); cmtPop.innerHTML = `<div class="card" data-cid="${c.id}">${commentBody(c, { open: true })}</div>`; if (g) cmtPop.prepend(g); });
  $$('.reply-input', cmtPop).forEach(mentions);
}
function newComment() {
  if (!P || !P.canComment) return toast('You can read this project, but not comment on it.');
  const F = P.files.get(P.active);
  if (F?.binary) { openPanel('comments'); $('#pic-new')?.focus(); return; }
  const sel = P.view?.state.selection.main;
  if (!sel || sel.empty) return toast('Choose some text first, then press the comment button.');
  closeThread();
  thread = { fresh: { fid: F.fid, from: sel.from, to: sel.to, quote: P.view.state.sliceDoc(sel.from, sel.to).slice(0, 500) } };
  const g = $('.grab', cmtPop);
  cmtPop.innerHTML = `<div class="qt">${esc(thread.fresh.quote.length > 140 ? `${thread.fresh.quote.slice(0, 140)}…` : thread.fresh.quote)}</div><div class="answer"><textarea class="fld" data-k="fresh" placeholder="Write a comment. @ mentions somebody" aria-label="Comment"></textarea></div><div class="do" style="justify-content:flex-end"><button type="button" class="btn" data-x="no">Cancel</button><button type="button" class="btn go" data-x="yes">Comment</button></div>`;
  if (g) cmtPop.prepend(g);
  const box = $('textarea', cmtPop);
  box.value = P.drafts.get('fresh') || '';
  mentions(box);
  openPop(cmtPop, P.view.dom, { align: 'left', gap: 8, rect: spot, focus: 'textarea', onClose: () => { if (P && box.value.trim() && thread?.fresh) P.drafts.set('fresh', box.value); threadClosed(); } });
}
cmtPop.addEventListener('click', async (e) => {
  const x = e.target.closest('[data-x]')?.dataset.x;
  if (x === 'no') { P.drafts.delete('fresh'); $('textarea', cmtPop).value = ''; closePop(true); P.view?.focus(); return; }
  if (x === 'yes') return sendComment();
  if (thread?.cid) commentAction(e, thread.cid);
});
const onEnter = (e) => {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.defaultPrevented) return;
  const f = e.target;
  if (f.matches('.reply-input') && f.value.trim()) { e.preventDefault(); const text = f.value.trim(); f.value = ''; reply(f.dataset.cid, text); }
  if (f.matches('textarea[data-k=fresh]') && (e.ctrlKey || e.metaKey || !isTouch())) { e.preventDefault(); sendComment(); }
  if (f.id === 'pic-new' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); addPictureComment(); }
};
cmtPop.addEventListener('keydown', onEnter);
$('#panel-review').addEventListener('keydown', onEnter);
async function sendComment() {
  const f = thread?.fresh, box = $('textarea', cmtPop), text = box.value.trim(), F = f && P.files.get(f.fid);
  if (!F?.ydoc) return;
  if (!text) return box.focus();
  const ref = doc(commentsCol(P.pid));
  const data = { fid: F.fid, from: relEnc(F, f.from, 0), to: relEnc(F, f.to, -1), quote: f.quote, text, by: user.uid, byEmail: myEmail(), name: P.me.name, color: P.me.color, ts: serverTimestamp(), resolved: false, replies: [] };
  box.value = '';
  P.drafts.delete('fresh');
  closePop();
  P.view?.focus();
  try { await setDoc(ref, data); notify(ref.id, 'comment', text); } catch (e) { P.drafts.set('fresh', text); toast(niceError(e)); }
}
async function addPictureComment() {
  const F = P.files.get(P.active), box = $('#pic-new'), text = box?.value.trim();
  if (!F?.binary || !text) return box?.focus();
  const ref = doc(commentsCol(P.pid));
  box.value = '';
  P.drafts.delete(`pic-${F.fid}`);
  try {
    await setDoc(ref, { fid: F.fid, pic: F.hash || '', ...(F.fig ? { fig: F.fig } : {}), text, by: user.uid, byEmail: myEmail(), name: P.me.name, color: P.me.color, ts: serverTimestamp(), resolved: false, replies: [] });
    notify(ref.id, 'comment', text);
  } catch (e) { box.value = text; toast(niceError(e)); }
}
$('#btn-comment').onclick = newComment;
$('#btn-comment').addEventListener('mousedown', (e) => e.preventDefault()); // the chosen text stays chosen

// "@bob" or "@bob@iitb.ac.in" mentions somebody of the project; the compile server emails them,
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
    if (r.sent?.length) toast(`Sent an email to ${r.sent.map(personName).join(', ')}`);
  } catch { /* email not set up on the server */ }
}
// names to choose from while "@name" is typed
function mentions(input) {
  if (input.dataset.at) return;
  input.dataset.at = '1';
  const host = input.closest('.answer') || input.parentElement, box = document.createElement('div');
  box.className = 'ats hidden';
  host.append(box);
  let at = 0;
  const word = () => input.value.slice(0, input.selectionStart).match(/(?:^|[\s(])@([\w.+-]*)$/);
  const draw = () => {
    const m = word(), q = m ? m[1].toLowerCase() : null, list = q == null ? [] : P.meta.members.filter((e) => e !== myEmail() && (e.includes(q) || personName(e).toLowerCase().includes(q))).slice(0, 6);
    at = Math.min(at, Math.max(0, list.length - 1));
    box.classList.toggle('hidden', !list.length);
    box.innerHTML = list.map((e, i) => `<button type="button" data-e="${esc(e)}" class="${i === at ? 'on' : ''}">${avatar(e, { cls: 's', tip: '' })}<span class="cut">${esc(personName(e))}</span></button>`).join('');
  };
  const take = (email) => {
    const local = email.split('@')[0], unique = P.meta.members.filter((x) => x.split('@')[0] === local).length === 1, pos = input.selectionStart;
    const before = input.value.slice(0, pos).replace(/@([\w.+-]*)$/, `@${unique ? local : email} `);
    input.value = before + input.value.slice(pos);
    input.selectionStart = input.selectionEnd = before.length;
    box.classList.add('hidden');
    input.focus();
  };
  input.addEventListener('input', () => { at = 0; draw(); });
  input.addEventListener('blur', () => setTimeout(() => box.classList.add('hidden'), 200));
  input.addEventListener('keydown', (e) => {
    if (box.classList.contains('hidden')) return;
    const all = $$('button', box), d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (d) { e.preventDefault(); at = (at + d + all.length) % all.length; draw(); } else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); take(all[at].dataset.e); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); box.classList.add('hidden'); }
  }, true);
  box.addEventListener('mousedown', (e) => { const b = e.target.closest('button[data-e]'); if (b) { e.preventDefault(); take(b.dataset.e); } });
}

// ---------- History ----------
function drawHistory() {
  const box = $('#panel-history'), tab = P.histTab || 'file', F = P.files.get(P.active);
  if (!box.firstChild) {
    box.innerHTML = '<div class="seg full" role="group" aria-label="Which versions"><button type="button" data-t="file">This file</button><button type="button" data-t="project">Whole project</button></div><div class="saver edit-only"><label class="find"><input id="ver-name" data-k="ver" type="text" maxlength="100" aria-label="Name of the version" autocomplete="off"></label><button type="button" class="btn" id="ver-save">Save</button></div><p class="sum" id="ver-sum"></p><div id="ver-list"></div>';
    $('.seg', box).onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) { P.histTab = b.dataset.t; drawHistory(); } };
    $('#ver-save').onclick = nameVersion;
    $('#ver-name').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); nameVersion(); } };
    $('#ver-list').onclick = (e) => { const v = e.target.closest('.ver'); if (!v) return; if (P.histTab === 'project') openProjectVersion(P.projVersions[+v.dataset.i]); else openVersion(P.files.get(P.verFid), P.versions[+v.dataset.i]); };
    $('#ver-list').onkeydown = (e) => moveIn($('#ver-list'), '.ver', e);
  }
  $$('.seg button', box).forEach((b) => { b.classList.toggle('on', b.dataset.t === tab); b.setAttribute('aria-pressed', b.dataset.t === tab); });
  $('#ver-name').placeholder = tab === 'project' ? 'Name it, such as Sent to Lena' : 'Name this version';
  $('.saver', box).classList.toggle('hidden', tab === 'file' && !F?.ydoc);
  $('#ver-sum').textContent = tab === 'project' ? 'Keeps every text file at once, so that you can go back to how the whole project was.' : F?.ydoc ? 'Saved by itself every 10 minutes while somebody writes.' : '';
  const list = $('#ver-list');
  if (list.dataset.of !== `${tab}${P.active}`) { list.dataset.of = `${tab}${P.active}`; list.innerHTML = ''; }
  if (tab === 'file' && !F?.ydoc) { list.innerHTML = none('Open a text file', 'Its earlier versions appear here.'); return; }
  (tab === 'project' ? projectVersions : fileVersions)(list, F).catch((e) => { list.innerHTML = none('The history could not be loaded', esc(niceError(e))); });
}
async function nameVersion() {
  const inp = $('#ver-name'), label = inp.value.trim(), b = $('#ver-save'), F = P.files.get(P.active), project = P.histTab === 'project';
  if (b.classList.contains('busy')) return;
  b.classList.add('busy');
  try {
    if (project) await saveProjectVersion(label); else { await soon(saveVersion(F, label)); F.lastVersion = Date.now(); }
    inp.value = '';
    P?.drafts.delete('ver');
    toast(`Saved ${label ? `“${label}”` : 'this version'}`);
  } catch (e) { toast(niceError(e)); }
  b.classList.remove('busy');
  if (P?.panel === 'history') drawHistory();
}
function versionRows(list, title, sub) { // grouped by day
  let day = '';
  return list.map((v, i) => { const ms = tsMs(v.ts), d = dayName(ms), top = d === day ? '' : `<div class="h2">${esc(d)}</div>`; day = d; return `${top}<button type="button" class="ver" data-i="${i}" title="${esc(fullDate(ms))}">${title(v)}<small>${sub(v, i)}</small></button>`; }).join('');
}
async function fileVersions(list, F) {
  const snap = await getDocs(query(versionsCol(P.pid, F.fid), orderBy('ts', 'desc'), limit(60)));
  if (P?.panel !== 'history' || P.active !== F.fid || P.histTab === 'project') return;
  const versions = P.versions = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => tsMs(b.ts) - tsMs(a.ts));
  P.verFid = F.fid;
  const who = (v) => esc(v.by === user.uid ? 'You' : v.name || 'Somebody');
  list.innerHTML = versionRows(versions, (v) => (v.label ? `<b>${esc(v.label)}</b>` : clock(tsMs(v.ts))), (v, i) => (v.label ? `${who(v)}, ${clock(tsMs(v.ts))}` : `<span data-lines="${i}">${who(v)}</span>`)) || none('No versions yet', P.readOnly ? '' : 'Save one, and you can compare with it or go back to it later.');
  // "changed 3 lines": counted when the computer has time, for texts that are not huge
  const later = window.requestIdleCallback || ((f) => setTimeout(f, 60));
  const count = (i) => later(() => {
    const e = $(`[data-lines="${i}"]`, list), v = versions[i], before = versions[i + 1];
    if (!e || i > versions.length) return;
    if (before && v.text.length < 200_000 && before.text.length < 200_000) { const n = diffLines(before.text, v.text).filter((x) => x.added || x.removed).reduce((k, x) => Math.max(k, 0) + (x.added ? x.count : 0), 0) || diffLines(before.text, v.text).filter((x) => x.removed).reduce((k, x) => k + x.count, 0); e.textContent = `${v.by === user.uid ? 'You' : v.name} ${n ? `changed ${plural(n, 'line')}` : 'changed nothing'}`; }
  });
  versions.forEach((v, i) => { if (!v.label && i < 40) count(i); });
}
async function projectVersions(list) {
  const found = await listProjectVersions();
  if (P?.panel !== 'history' || P.histTab !== 'project') return;
  P.projVersions = found;
  list.innerHTML = versionRows(found, (v) => (v.snapLabel ? `<b>${esc(v.snapLabel)}</b>` : clock(tsMs(v.ts))), (v) => `${esc(v.by === user.uid ? 'You' : v.name || '')}${v.snapLabel ? `, ${clock(tsMs(v.ts))}` : ''}, ${plural((v.snapFiles || []).length, 'file')}`) || none('No versions of the whole project yet', P.readOnly ? '' : 'Save one before a big change, or when you send the paper to somebody.');
}
const verDlg = $('#ver-dlg');
function openVersion(F, v) {
  if (!F?.ytext || !v) return;
  const p = P, current = F.ytext.toString(), parts = diffLines(v.text, current), changed = parts.some((x) => x.added || x.removed);
  $('#ver-title').textContent = `${v.label || F.name.split('/').pop()}, ${dayName(tsMs(v.ts)).replace('Today', 'today').replace('Yesterday', 'yesterday')} at ${clock(tsMs(v.ts))}`;
  $('#ver-diff').innerHTML = changed ? parts.map((x) => {
    const cls = x.added ? 'add' : x.removed ? 'rem' : 'same';
    let text = x.value;
    if (cls === 'same') { const lines = text.split('\n'); if (lines.length > 8) text = [...lines.slice(0, 3), `\n      ${lines.length - 6} lines are the same\n`, ...lines.slice(-3)].join('\n'); }
    return `<span class="d-${cls}">${esc(text)}</span>`;
  }).join('') : '<span class="quiet">This version is the same as the file now.</span>';
  $('#ver-legend').classList.toggle('hidden', !changed);
  $('#ver-copy').classList.remove('hidden');
  const b = $('#ver-restore');
  b.textContent = 'Restore'; b.disabled = false;
  b.classList.toggle('hidden', P.readOnly || !changed);
  b.onclick = async () => {
    b.classList.add('busy');
    const before = F.ytext.toString();
    await soon(saveVersion(F, 'Before restore')).catch(() => {});
    F.ydoc.transact(() => { F.ytext.delete(0, F.ytext.length); F.ytext.insert(0, v.text); }, 'restore');
    b.classList.remove('busy');
    verDlg.close();
    toast(`Restored the version from ${clock(tsMs(v.ts))}`, 9000, { label: 'Undo', run: () => putBack(p, [{ F, before, now: v.text }]) });
    if (P?.panel === 'history') drawHistory();
  };
  $('#ver-copy').onclick = async () => { await navigator.clipboard.writeText(v.text); toast('Copied'); };
  openSheet(verDlg);
}
$('#ver-close').onclick = () => verDlg.close();

// Versions of the whole project are stored with the versions of the files (so no new database rules are needed): every text file gets a version
// document with the same snapId; one of them (the "manifest", on the main file) also has snap: true and the list of files.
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
  const p = P;
  $('#ver-title').textContent = `${v.snapLabel || 'Whole project'}, ${dayName(tsMs(v.ts)).replace('Today', 'today').replace('Yesterday', 'yesterday')} at ${clock(tsMs(v.ts))}`;
  $('#ver-diff').innerHTML = '<span class="quiet">Loading…</span>';
  $('#ver-legend').classList.add('hidden'); $('#ver-copy').classList.add('hidden');
  const b = $('#ver-restore');
  b.classList.add('hidden'); b.textContent = 'Restore all files'; b.disabled = false;
  openSheet(verDlg);
  let snap;
  try { snap = await loadSnapshot(v); } catch (e) { $('#ver-diff').textContent = niceError(e); return; }
  const rows = snap.map((s) => {
    const F = P.files.get(s.fid);
    if (!F) return { ...s, status: 'was deleted, comes back', change: true };
    if (!F.ytext) return { ...s, status: 'the same as now', change: false };
    const cur = F.ytext.toString();
    if (cur === s.text) return { ...s, status: 'the same as now', change: false };
    const parts = diffLines(s.text, cur), add = parts.filter((x) => x.added).reduce((n, x) => n + x.count, 0), rem = parts.filter((x) => x.removed).reduce((n, x) => n + x.count, 0);
    return { ...s, status: `${plural(rem, 'line')} would come back, ${plural(add, 'line')} would go`, change: true };
  });
  const changed = rows.filter((r) => r.change), newer = [...P.files.values()].filter((F) => !F.folder && !F.binary && !snap.some((s) => s.fid === F.fid));
  $('#ver-diff').innerHTML = `${rows.map((r) => `<span class="${r.change ? 'd-rem' : 'quiet'}" style="text-decoration:none">${esc(r.name)}</span>  <span class="quiet">${esc(r.status)}</span>\n`).join('')}${newer.length ? `<span class="quiet">\n${esc(newer.map((F) => F.name).join(', '))}: added since, ${newer.length === 1 ? 'it stays' : 'they stay'}</span>` : ''}`;
  b.classList.toggle('hidden', P.readOnly || !changed.length);
  b.onclick = async () => {
    b.classList.add('busy');
    try {
      await saveProjectVersion('Before restore');
      const undo = [], skipped = [];
      let n = 0;
      for (const r of changed) {
        const F = P.files.get(r.fid);
        if (F?.ydoc) { const before = F.ytext.toString(); F.ydoc.transact(() => { F.ytext.delete(0, F.ytext.length); F.ytext.insert(0, r.text); }, 'restore'); undo.push({ F, before, now: r.text }); n++; } else if (!F) {
          if (nameTaken(r.name)) { skipped.push(r.name); continue; }
          const ref = doc(filesCol(P.pid)), w = writeBatch(db);
          w.set(ref, { name: r.name, created: serverTimestamp() });
          w.set(doc(updatesCol(P.pid, ref.id)), { u: await yUpdateFor(r.text), t: serverTimestamp() });
          await w.commit();
          n++;
        }
      }
      verDlg.close();
      toast(`Restored ${plural(n, 'file')}${skipped.length ? `. Not restored, the name is in use: ${skipped.join(', ')}` : ''}`, 9000, undo.length ? { label: 'Undo', run: () => putBack(p, undo) } : null);
      if (P?.panel === 'history') drawHistory();
    } catch (e) { toast(niceError(e)); }
    b.classList.remove('busy');
  };
}

// ---------- Chat ----------
function markChatSeen() {
  P.chatSeen = Date.now();
  store.setItem(`tt-chat-${P.pid}`, String(P.chatSeen));
}
function drawChat() {
  const box = $('#panel-chat');
  if (!box.firstChild) {
    box.innerHTML = `<div class="talk"><div class="chat-list" role="log" aria-label="Messages"></div><label class="find"><input id="chat-input" type="text" data-k="chat" placeholder="Message everyone here" aria-label="Message" maxlength="2000" autocomplete="off" enterkeyhint="send"><button type="button" class="ib" id="chat-send" title="Send" aria-label="Send">${ic('send')}</button></label></div>`;
    const inp = $('#chat-input'), full = () => inp.closest('.find').classList.toggle('full', !!inp.value.trim());
    const send = async () => {
      const text = inp.value.trim();
      if (!text) return;
      inp.value = ''; full();
      P.sent = true;
      try { await setDoc(doc(messagesCol(P.pid)), { text, by: user.uid, name: P.me.name, color: P.me.color, ts: serverTimestamp() }); } catch (e) { inp.value = text; full(); toast(niceError(e)); }
    };
    inp.oninput = full;
    inp.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); send(); } };
    $('#chat-send').onclick = () => { send(); inp.focus(); };
  }
  const list = $('.chat-list', box), end = !list.firstChild || list.scrollHeight - list.scrollTop - list.clientHeight < 60 || P.sent;
  P.sent = false;
  let last = null;
  list.innerHTML = P.messages.map((m) => {
    const me = m.by === user.uid, ms = tsMs(m.ts), next = !last || last.by !== m.by || ms - tsMs(last.ts) > 15 * 60_000; // name and time once per group
    last = m;
    const when = dayName(ms) === 'Today' ? clock(ms) : `${dayName(ms)}, ${clock(ms)}`;
    return `${next ? `<div class="by${me ? ' mine' : ''}">${me ? when : `${esc(firstName(m.name))}, ${when}`}</div>` : ''}<div class="say msg${me ? ' mine' : ''}">${esc(m.text)}</div>`;
  }).join('') || none('No messages yet', 'What you write here is seen by everyone in this project.');
  if (end) list.scrollTop = list.scrollHeight;
}

// ---------- Settings: what counts only for you, and what counts for everyone in this project ----------
const setDlg = $('#set-dlg');
const PAGES = [['me', 'Only for you'], ['edit', 'pencil', 'Editor'], ['look', 'sun', 'Appearance'], ['compile', 'play', 'Compiling'], ['keys', 'kb', 'Shortcuts'], ['all', 'For everyone in this project'], ['doc', 'doc', 'Document'], ['people', 'users', 'People'], ['github', 'branch', 'GitHub']];
let page = 'edit';
export function openSettings(p = null) {
  if (!P) return;
  if (p) page = p;
  setDlg.classList.toggle('paged', !!p); // on a phone: first the list, then a page
  renderSettings();
  openSheet(setDlg);
}
const rowOf = (label, sub, control) => `<label><span class="grow">${label}${sub ? `<small>${sub}</small>` : ''}</span>${control}</label>`;
const swOf = (id, on, off = false) => `<input type="checkbox" class="sw" id="${id}"${on ? ' checked' : ''}${off ? ' disabled' : ''}>`;
const optsOf = (list, cur) => list.map(([v, text]) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(text)}</option>`).join('');
const SHORT = [
  ['Compile', 'Ctrl+S'], ['Go to a file', 'Ctrl+P'], ['Go to a command', 'Ctrl+Shift+P'], ['Go to a section', 'Ctrl+Shift+O'], ['Go to a line', 'Ctrl+G'], ['Search in all files', 'Ctrl+Shift+F'], ['Find and replace in this file', 'Ctrl+F'],
  ['Show or hide the sidebar', 'Ctrl+B'], ['Show or hide the PDF', 'Ctrl+Alt+B'], ['Comment on the chosen text', 'Ctrl+Alt+M'], ['Settings', 'Ctrl+,'], null,
  ['Undo', 'Ctrl+Z'], ['Redo', 'Ctrl+Y'], ['Comment lines out', 'Ctrl+/'], ['Move the line up or down', 'Alt+↑ ↓'], ['Choose the next same word', 'Ctrl+D'], ['Indent, less or more', 'Ctrl+[ ]'], ['Fold or unfold everything', 'Ctrl+Alt+[ ]'], ['List of grammar hints', 'Ctrl+Shift+M'],
];
function renderSettings() {
  if (!P?.meta) return;
  $('#set-nav').innerHTML = PAGES.map((x) => (x.length === 2 ? `<h3>${x[1]}</h3>` : `<button type="button" data-p="${x[0]}" class="${x[0] === page ? 'on' : ''}"${x[0] === page ? ' aria-current="page"' : ''}>${ic(x[1])}${x[2]}</button>`)).join('');
  const box = $('#set-page'), ro = P.readOnly, top = box.scrollTop, a = document.activeElement, key = a && box.contains(a) ? a.id : '';
  const tex = [...P.files.values()].filter((F) => !F.folder && !F.binary && ext(F.name) === 'tex').sort((x, y) => x.name.localeCompare(y.name)), gh = ghSettings();
  const body = {
    edit: () => `<div class="grp">${rowOf('Font', 'For the text, not for the PDF', `<select id="set-family"><option value="">Default</option>${FONTS.map(([g, list]) => `<optgroup label="${g}">${optsOf(list.map(([n]) => [n, n]), settings.font)}</optgroup>`).join('')}<option value="custom"${settings.font === 'custom' ? ' selected' : ''}>Another font…</option></select>`)}
        ${settings.font === 'custom' ? rowOf('Name of the font', 'Any font installed on this computer', `<span class="fldw"><input type="text" id="set-custom-font" class="fld" value="${esc(settings.customFont)}" placeholder="Menlo" autocomplete="off" spellcheck="false"></span>`) : ''}
        ${rowOf('Size', '', `<select id="set-font">${optsOf([11, 12, 13, 14, 15, 16, 18, 20, 22].map((n) => [n, String(n)]), settings.fontSize)}</select>`)}${rowOf('Key bindings', '', `<select id="set-keys">${optsOf([['default', 'Default'], ['vim', 'Vim']], settings.keys)}</select>`)}</div>
      <div class="grp">${rowOf('Equation preview', 'Shows the formula under the cursor, typeset', swOf('set-mathprev', settings.mathPreview))}${rowOf('Spelling', "Uses your browser's dictionary", swOf('set-spell', settings.spell))}${rowOf('Close brackets', 'Types the second bracket for you', swOf('set-pairs', settings.brackets !== false))}</div>
      <div class="grp"><div><span class="grow">Grammar check<small>Sends the open file to languagetool.org when you ask for it</small></span><button type="button" class="btn sm" id="set-grammar">Check now</button></div><div><span class="grow">Word count</span><button type="button" class="btn sm" id="set-wc">Count</button></div></div>`,
    look: () => `<div class="grp">${rowOf('Appearance', 'Automatic follows your computer', `<select id="set-theme">${optsOf([['auto', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']], settings.theme)}</select>`)}${rowOf('Glass', 'How much shines through menus and small controls', `<select id="set-glass">${optsOf(GLASS, settings.glass)}</select>`)}</div>
      <div class="grp"><div><span class="grow">Layout<small>Sidebar, source and PDF back to their usual sizes</small></span><button type="button" class="btn sm" id="set-lay">Reset</button></div></div>`,
    compile: () => `<div class="grp">${rowOf('Compile while typing', 'A moment after you stop', swOf('set-auto', settings.auto))}${fastOk() ? rowOf('Fast preview', 'Pictures as boxes while you edit, so it is much faster. A download always has the pictures', swOf('set-fast', settings.fast)) : ''}</div>
      <div class="grp">${rowOf('Compile on this computer', 'Much faster for big documents. Everything else stays online', swOf('set-local', useLocal()))}<div class="stt" id="local-status"></div>
        <details><summary>How to set it up, once</summary><ol>
          <li>Install LaTeX: <a href="https://tug.org/texlive/" target="_blank" rel="noopener">TeX Live</a> (Windows, Linux), <a href="https://tug.org/mactex/" target="_blank" rel="noopener">MacTeX</a> (Mac) or <a href="https://miktex.org/" target="_blank" rel="noopener">MiKTeX</a>.</li>
          <li>Install <a href="https://nodejs.org/" target="_blank" rel="noopener">Node.js</a> (LTS).</li>
          <li><a href="https://github.com/Soumik969/latex_sim/archive/refs/heads/main.zip">Download the compiler program</a> and unzip it anywhere. Your projects stay online.</li>
          <li>In the folder <code>server</code>, double-click <b>start-local.cmd</b> (Windows) or <b>start-local.command</b> (Mac: right-click, Open the first time). On Linux run <code>./start-local.sh</code>. Leave its window open, or start it with the computer: <b>autostart-on.cmd</b> (Windows).</li>
          <li>Switch it on above. If the browser asks whether this site may use apps on this device, choose Allow. Safari does not allow this at all.</li></ol></details></div>
      <div class="grp">${rowOf('Compile server', 'Used when this computer does not compile', `<span class="fldw"><input type="text" id="set-server" class="fld" placeholder="Empty: texlive.net, free" value="${esc(compilerUrl())}" autocomplete="off" autocapitalize="off" spellcheck="false"></span>`)}<div class="stt" id="server-status"></div></div>
      <div class="grp"><div><span class="grow">Way of talking to texlive.net<small>Only if compiling there fails in a strange way</small></span><button type="button" class="btn sm" id="set-reset-compiler">Reset</button></div></div>`,
    keys: () => { const at = SHORT.indexOf(null), part = (l) => `<div class="grp keysl">${l.map(([what, k]) => `<div><span class="grow">${what}</span><span class="kbd">${esc(KEY(k))}</span></div>`).join('')}</div>`; return part(SHORT.slice(0, at)) + part(SHORT.slice(at + 1)); },
    doc: () => `<div class="grp">${rowOf('Main file', 'The one that is compiled', `<select id="set-main"${ro ? ' disabled' : ''}>${optsOf(tex.map((F) => [F.fid, F.name]), P.meta.mainFile)}</select>`)}${rowOf('Engine', '', `<select id="set-engine"${ro ? ' disabled' : ''}>${optsOf([['pdflatex', 'pdfLaTeX'], ['xelatex', 'XeLaTeX'], ['lualatex', 'LuaLaTeX']], P.meta.engine || 'pdflatex')}</select>`)}</div>
      <div class="grp">${rowOf('Suggest changes', 'Edits wait in Review until somebody accepts them', swOf('set-track', P.meta.track, ro))}</div>
      <div class="grp"><div><span class="grow">Source<small>All files as a .zip</small></span><button type="button" class="btn sm" id="set-zip">Download</button></div><div><span class="grow">PDF<small>Always with all pictures</small></span><button type="button" class="btn sm" id="set-pdf">Download</button></div></div>${ro ? '<p>Only people who can edit may change these.</p>' : ''}`,
    people: () => `<ul class="ppl" style="max-height:none">${memberRows()}</ul><div class="ends"><button type="button" class="btn" id="set-share">Share…</button></div>`,
    github: () => `<p style="margin-top:0">Keeps versions of this project in a GitHub repository, and brings changes made there back. Create a repository, then a <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">token</a> for only that repository, with Contents: Read and write.</p>
      <div class="grp">${rowOf('Repository', '', `<span class="fldw"><input type="text" id="gh-repo" class="fld" placeholder="owner/name" value="${esc(gh.repo)}"${ro ? ' disabled' : ''} autocapitalize="off" autocomplete="off" spellcheck="false"></span>`)}${rowOf('Branch', '', `<span class="fldw"><input type="text" id="gh-branch" class="fld" placeholder="main" value="${esc(gh.branch)}"${ro ? ' disabled' : ''} autocapitalize="off" autocomplete="off" spellcheck="false"></span>`)}${rowOf('Your token', 'Kept only in this browser', `<span class="fldw"><input type="password" id="gh-token" class="fld" placeholder="${ghToken() ? 'Saved. Paste a new one to replace it' : 'github_pat_…'}" autocomplete="off"></span>`)}</div>
      <div class="grp">${rowOf('What changed', '', `<span class="fldw"><input type="text" id="gh-msg" class="fld" maxlength="200" value="${esc(`Update from TeXTogether (${displayName(user)})`)}"></span>`)}</div>
      <div class="ends" style="margin-top:0"><span id="gh-status" class="grow quiet" role="status" style="align-self:center">${P.ghNote || ''}</span><button type="button" class="btn" id="gh-pull"${ro ? ' disabled' : ''}>Bring here</button><button type="button" class="btn go" id="gh-push">Save to GitHub</button></div>`,
  }[page];
  box.innerHTML = `<header><button type="button" class="ib low-only" id="set-back" aria-label="All settings">${ic('left')}</button><h2 class="grow">${PAGES.find((x) => x[0] === page)[2]}</h2><button type="button" class="btn go" id="set-done">Done</button></header>${body()}`;
  box.scrollTop = top;
  if (key) $(`#${CSS.escape(key)}`)?.focus();
  wireSettings();
}
$('#set-nav').addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (!b) return; page = b.dataset.p; setDlg.classList.add('paged'); $('#set-page').scrollTop = 0; renderSettings(); if (!isPhone()) $(`#set-nav [data-p="${page}"]`).focus(); });
$('#set-nav').addEventListener('keydown', (e) => { const to = moveIn($('#set-nav'), '[data-p]', e); if (to) to.click(); });
function wireSettings() {
  const on = (id, ev, f) => { const x = $(`#${id}`); if (x) x[ev] = f; }, set = (k) => (e) => { settings[k] = e.target.checked; saveSettings(); reconfigureEditor(); }, meta = (k) => (e) => updateDoc(projDoc(P.pid), { [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }).catch((er) => toast(niceError(er)));
  on('set-done', 'onclick', () => setDlg.close());
  on('set-back', 'onclick', () => setDlg.classList.remove('paged'));
  on('set-family', 'onchange', (e) => { settings.font = e.target.value; saveSettings(); renderSettings(); if (settings.font === 'custom') $('#set-custom-font').focus(); applyFont(); });
  on('set-custom-font', 'onchange', (e) => { settings.customFont = e.target.value.trim(); saveSettings(); applyFont(); });
  on('set-font', 'onchange', (e) => { settings.fontSize = +e.target.value; saveSettings(); reconfigureEditor(); });
  on('set-keys', 'onchange', (e) => { settings.keys = e.target.value; saveSettings(); reconfigureEditor(); });
  on('set-spell', 'onchange', set('spell'));
  on('set-pairs', 'onchange', set('brackets'));
  on('set-mathprev', 'onchange', (e) => { settings.mathPreview = e.target.checked; saveSettings(); const F = P.files.get(P.active); if (F?.ytext) mountEditor(F); });
  on('set-grammar', 'onclick', () => { setDlg.close(); grammarCheck(); });
  on('set-wc', 'onclick', () => { setDlg.close(); wordCount(); });
  on('set-theme', 'onchange', (e) => setTheme(e.target.value));
  on('set-glass', 'onchange', (e) => setGlass(e.target.value));
  on('set-lay', 'onclick', () => { resetLayout(); toast('The usual layout is back'); });
  on('set-auto', 'onchange', (e) => { settings.auto = e.target.checked; saveSettings(); });
  on('set-fast', 'onchange', (e) => setFast(e.target.checked));
  on('set-local', 'onchange', (e) => setLocalCompile(e.target.checked));
  on('set-reset-compiler', 'onclick', () => { store.removeItem('tt-compile-mode'); P.compileMode = null; toast('Done. Compile again'); });
  on('set-main', 'onchange', meta('mainFile')); on('set-engine', 'onchange', meta('engine')); on('set-track', 'onchange', meta('track'));
  on('set-zip', 'onclick', downloadZip); on('set-pdf', 'onclick', downloadPdf);
  on('set-share', 'onclick', () => { setDlg.close(); openShare(); });
  on('gh-push', 'onclick', ghPush); on('gh-pull', 'onclick', ghPull); on('gh-repo', 'onchange', saveGhSettings); on('gh-branch', 'onchange', saveGhSettings);
  const status = (id, tone, text) => { const x = $(id); if (x) { x.className = `stt ${tone}`; x.textContent = text; } };
  if ($('#local-status') && useLocal()) {
    status('#local-status', '', 'Looking for it…');
    localHealth().then((h) => (h ? status('#local-status', 'ok', `Running on this computer${h.tex ? `: ${h.tex.replace(/^This is /, '')}` : ''}`) : status('#local-status', 'err', NO_LOCAL ? `${NO_LOCAL}. Open this page in Chrome, Edge or Firefox for that.` : 'Not found on this computer. Start it as described below. If it is running, allow this site to use apps on this device (the icon at the left of the address bar).')));
  }
  const checkServer = async () => {
    const u = compilerUrl();
    if (!u) return status('#server-status', '', 'texlive.net compiles, up to about 1 MB at a time');
    status('#server-status', '', 'Asking the server…');
    try { const j = await (await fetch(`${u}/health`)).json(); status('#server-status', j.ok ? 'ok' : 'err', j.ok ? `Connected. Files up to ${j.maxFileMB} MB` : 'The server gave a strange answer'); } catch { status('#server-status', 'err', 'This server does not answer'); }
  };
  if ($('#set-server')) checkServer();
  on('set-server', 'onchange', (e) => { const v = e.target.value.trim(); if (v === (window.COMPILER_URL || '')) store.removeItem('tt-compiler'); else store.setItem('tt-compiler', v); P.lastBuild = null; renderCC(); checkServer(); });
}

// ---------- GitHub ----------
const ghToken = () => store.getItem('tt-gh-token') || '';
function ghSettings() { const g = P.meta.github || {}; return { repo: g.repo || '', branch: g.branch || 'main' }; }
async function saveGhSettings() {
  const typed1 = $('#gh-repo').value.trim(), repo = parseRepo(typed1);
  if (typed1 && !repo) { toast('The repository should look like owner/name or https://github.com/owner/name'); return null; }
  const branch = $('#gh-branch').value.trim() || 'main', tok = $('#gh-token').value.trim();
  if (tok) store.setItem('tt-gh-token', tok);
  if (!P.readOnly && (repo !== ghSettings().repo || branch !== ghSettings().branch)) await updateDoc(projDoc(P.pid), { github: { repo: repo || '', branch } }).catch((e) => toast(niceError(e)));
  return { repo, branch, token: tok || ghToken() };
}
const ghSay = (html) => { P.ghNote = html; const e = $('#gh-status'); if (e) e.innerHTML = html; };
async function ghReady() {
  const cfg = await saveGhSettings();
  if (!cfg) return null;
  if (!cfg.repo) { $('#gh-repo').focus(); ghSay('Which repository?'); return null; }
  if (!cfg.token) { $('#gh-token').focus(); ghSay('Your token is missing.'); return null; }
  return cfg;
}
async function ghPush() {
  const message = $('#gh-msg').value.trim() || 'Update from TeXTogether', cfg = await ghReady();
  if (!cfg) return;
  $('#gh-push')?.classList.add('busy');
  try {
    ghSay('Saving…');
    const r = await pushToGitHub({ ...cfg, message, files: await currentProjectFiles(), onProgress: (m) => ghSay(esc(m)) });
    ghSay(r.changed || r.removed ? `Saved: ${plural(r.changed, 'file')} changed, ${r.removed} removed. <a href="${esc(r.url)}" target="_blank" rel="noopener">Look at it</a>` : 'GitHub already has this version.');
  } catch (e) { ghSay(esc(e.message)); }
  $('#gh-push')?.classList.remove('busy');
}
async function ghPull() {
  const cfg = await ghReady();
  if (!cfg || P.readOnly) return;
  if (!await ask({ title: `Bring ${cfg.repo} into this project?`, text: 'Files that are in both get the version from GitHub. The earlier texts stay in History. Files that are only here stay.', action: 'Bring here' })) return;
  $('#gh-pull')?.classList.add('busy');
  try {
    ghSay('Loading…');
    const files = await pullFromGitHub({ ...cfg, onProgress: (m) => ghSay(esc(m)) }), dec = new TextDecoder(), list = [];
    for (const [path, bytes] of Object.entries(files)) {
      const F = [...P.files.values()].find((G) => G.name === path);
      if (F?.ytext && F.ytext.toString() === dec.decode(bytes)) continue;
      if (F?.binary && F.hash && F.hash === await sha256(bytes)) continue;
      if (F?.ytext) await soon(saveVersion(F, 'Before GitHub')).catch(() => {});
      list.push({ file: new File([bytes], path.split('/').pop()), path });
    }
    if (!list.length) ghSay('Everything here is up to date.');
    else { await uploadFiles(list, ''); ghSay(`Brought ${plural(list.length, 'changed file')} here.`); }
  } catch (e) { ghSay(esc(e.message)); }
  $('#gh-pull')?.classList.remove('busy');
}

// ---------- Words and grammar ----------
function countAll() {
  const rows = [];
  let total = 0, math = 0;
  for (const F of [...P.files.values()].filter((G) => G.ytext && !P.gone.has(G.fid) && ext(G.name) === 'tex').sort((a, b) => a.name.localeCompare(b.name))) {
    const c = countWords(F.ytext.toString(), F.fid === P.meta.mainFile);
    total += c.words; math += c.math;
    rows.push([F.name, c.words]);
  }
  return { rows, total, math };
}
let wordTimer = null;
function scheduleWords() {
  clearTimeout(wordTimer);
  wordTimer = setTimeout(() => (window.requestIdleCallback || setTimeout)(() => { if (!P?.meta) return; const n = [...P.files.values()].reduce((s, F) => s + (F.ytext?.length || 0), 0); P.words = n < 600_000 ? countAll().total : null; updateStatus(); }), P?.words == null ? 300 : 1500);
}
function wordCount() {
  const { rows, total, math } = countAll();
  $('#wc-body').innerHTML = `<p class="wcb num">${total.toLocaleString('en')} words</p><p class="quiet">${plural(math, 'formula')} not counted. Comments, commands and the preamble are left out too.</p>${rows.length > 1 ? `<table class="wc">${rows.map(([n, c]) => `<tr><td>${esc(n)}</td><td>${c.toLocaleString('en')}</td></tr>`).join('')}</table>` : ''}`;
  openSheet($('#wc-dlg'));
}
$('#wc-close').onclick = () => $('#wc-dlg').close();
/** The quiet line under the text */
function updateStatus() {
  if (!P) return;
  const v = P.view, bits = [];
  if (v) { const pos = v.state.selection.main.head, line = v.state.doc.lineAt(pos), n = v.state.selection.ranges.reduce((s, r) => s + r.to - r.from, 0); bits.push(`<span>Line ${line.number}, column ${pos - line.from + 1}</span>`); if (n) bits.push(`<span>${n.toLocaleString('en')} chosen</span>`); }
  if (P.words != null && v) bits.push(`<button type="button" id="sb-words" title="Word count">${P.words.toLocaleString('en')} words</button>`);
  if (P.meta?.track) bits.push('<span class="grow"></span><button type="button" id="sb-track" class="sg" title="Edits wait in Review until somebody accepts them">Suggesting changes</button>');
  const html = bits.join('');
  if (P.statusHtml !== html) { P.statusHtml = html; $('#statusbar').innerHTML = html; }
}
$('#statusbar').addEventListener('click', (e) => { if (e.target.id === 'sb-words') wordCount(); if (e.target.id === 'sb-track') openPanel('review'); });
async function grammarCheck() {
  const F = P.files.get(P.active);
  if (!P.view || !F?.ytext || !/\.(tex|txt|md)$/i.test(F.name)) return toast('Open a .tex file first.');
  if (store.getItem('tt-lt-ok') !== '1') {
    if (!await ask({ title: 'Send this file to LanguageTool?', text: 'The grammar check is done by languagetool.org, a free service. It gets the text of the open file and does not keep it. You are asked only this once.', action: 'Check grammar' })) return;
    store.setItem('tt-lt-ok', '1');
  }
  const view = P?.view, text = view?.state.doc.toString(), lang = store.getItem('tt-lt-lang') || 'auto';
  if (!view) return;
  try {
    toast('Checking the grammar…', 60000);
    const issues = await checkGrammar(text, { language: lang, url: store.getItem('tt-lt-url') || undefined, onProgress: (i, n) => n > 1 && toast(`Checking the grammar, part ${i} of ${n}…`, 60000) });
    if (P?.view !== view) return hideToast();
    // the text may have changed while checking: keep only hints whose text is unchanged
    const cur = view.state.doc;
    const diags = issues.filter((x) => x.to <= cur.length && cur.sliceString(x.from, x.to) === text.slice(x.from, x.to)).map((x) => ({
      from: x.from, to: x.to, severity: x.type === 'style' ? 'info' : 'warning', source: x.type === 'spelling' ? 'Spelling' : x.type === 'style' ? 'Style' : 'Grammar', message: x.message,
      actions: x.replacements.map((r) => ({ name: r || 'Remove', apply: (v, from, to) => v.dispatch({ changes: { from, to, insert: r }, userEvent: 'input' }) })),
    }));
    view.dispatch(setDiagnostics(view.state, diags));
    toast(diags.length ? `${plural(diags.length, 'place')} underlined. Point at one to see a suggestion` : 'No grammar or spelling mistakes found', 7000);
    if (diags.length) openLintPanel(view);
  } catch (e) { toast(e.message.includes('fetch') ? 'LanguageTool does not answer. Try again later.' : e.message, 7000); }
}

// ---------- Sharing ----------
const sharePop = $('#share-pop'), shareIn = $('#share-emails');
function memberRows() {
  const isOwner = P.meta.owner === user.uid, me = myEmail(), owner = P.meta.ownerEmail;
  return [...P.meta.members].sort((a, b) => (a === owner ? -1 : b === owner ? 1 : personName(a).localeCompare(personName(b)))).map((m) => {
    const role = roleOf(P.meta, m), n = personName(m);
    const right = m === owner ? '<span class="fix">Owner</span>'
      : isOwner ? `<select data-role="${esc(m)}" aria-label="What ${esc(n)} may do">${Object.entries(ROLE).map(([r, label]) => `<option value="${r}"${role === r ? ' selected' : ''}>${label}</option>`).join('')}<option value="remove">Remove</option></select>`
        : m === me ? `<select data-role="${esc(m)}" aria-label="Your part"><option value="${role}" selected>${ROLE[role]}</option><option value="leave">Leave project…</option></select>` : `<span class="fix">${ROLE[role]}</span>`;
    return `<li>${avatar(m, { cls: 'm', tip: '' })}<span class="grow cut">${esc(n)}${m === me ? ' (you)' : ''}<small class="cut">${esc(m)}</small></span>${right}</li>`;
  }).join('');
}
function renderMembers() {
  if (!P?.meta || $('#member-list select:focus')) return;
  $('#member-list').innerHTML = memberRows();
  $('#share-add').classList.toggle('hidden', P.readOnly);
}
function openShare() {
  if (!P?.meta) return;
  if (!popOpen(sharePop)) { $('#invite-actions').classList.add('hidden'); shareIn.value = ''; $('#share-add').classList.remove('typing'); renderMembers(); }
  openPop(sharePop, isPhone() ? $('#btn-menu') : $('#btn-share'), { focus: P.readOnly ? null : '#share-emails' });
}
$('#btn-share').onclick = openShare;
shareIn.addEventListener('input', () => $('#share-add').classList.toggle('typing', !!shareIn.value.trim()));
shareIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addPeople(); } });
$('#btn-add-members').onclick = () => addPeople();
const linkOf = () => `${HOME}#/p/${P.pid}`; // always today's address, also from the preview
const copyLink = async () => { await navigator.clipboard.writeText(linkOf()); toast('Copied the project link'); };
$('#share-copy').onclick = copyLink;
$('#invite-copy').onclick = copyLink;
async function changeRole(e) {
  const m = e.target.dataset?.role, to = e.target.value, p = P;
  if (!m) return;
  const was = roleOf(p.meta, m), ref = projDoc(p.pid), rights = (r) => ({ viewers: r === 'view' ? arrayUnion(m) : arrayRemove(m), commenters: r === 'comment' ? arrayUnion(m) : arrayRemove(m) });
  e.target.blur();
  try {
    if (to === 'leave') {
      closePop(); setDlg.close();
      if (!await ask({ title: `Leave “${p.meta.name}”?`, text: 'You cannot open it any more until somebody invites you again. Your work stays in it.', action: 'Leave project', bad: true })) return;
      location.hash = '#/';
      await updateDoc(ref, { members: arrayRemove(m), viewers: arrayRemove(m), commenters: arrayRemove(m) });
      toast(`Left “${p.meta.name}”`);
    } else if (to === 'remove') { // about access, so it happens at once; Undo invites them again with the same rights
      await updateDoc(ref, { members: arrayRemove(m), viewers: arrayRemove(m), commenters: arrayRemove(m) });
      toast(`Removed ${personName(m)}`, 8000, { label: 'Undo', run: () => updateDoc(ref, { members: arrayUnion(m), ...(was === 'view' ? { viewers: arrayUnion(m) } : {}), ...(was === 'comment' ? { commenters: arrayUnion(m) } : {}) }).catch((er) => toast(niceError(er))) });
    } else { await updateDoc(ref, rights(to)); toast(`${personName(m)} ${{ edit: 'can edit', comment: 'can comment', view: 'can view' }[to]} now`); }
  } catch (er) { toast(niceError(er)); }
  renderMembers();
  if (setDlg.open) renderSettings();
}
$('#member-list').addEventListener('change', changeRole);
$('#set-page').addEventListener('change', (e) => { if (e.target.dataset.role) changeRole(e); });
async function addPeople() {
  if (!P) return;
  const raw = shareIn.value.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean), bad = raw.filter((e) => !EMAIL_RE.test(e));
  const emails = [...new Set(raw.filter((e) => EMAIL_RE.test(e)))].filter((e) => !P.meta.members.includes(e)), msg = $('#invite-msg'), btn = $('#btn-add-members'), p = P;
  const say = (html, byHand = false) => { msg.innerHTML = html; $('#invite-actions').classList.remove('hidden'); $('#invite-manual').classList.toggle('hidden', !byHand); placePop(); };
  if (!raw.length || btn.classList.contains('busy')) return; // one invitation after the other, so that no answer is lost
  if (!emails.length) return say(esc(bad.length ? `${bad.join(', ')} ${bad.length === 1 ? 'is not an email address' : 'are not email addresses'}.` : 'They are in this project already.'));
  const role = $('#share-role').value;
  btn.classList.add('busy');
  try {
    await updateDoc(projDoc(p.pid), { members: arrayUnion(...emails), ...(role === 'view' ? { viewers: arrayUnion(...emails) } : {}), ...(role === 'comment' ? { commenters: arrayUnion(...emails) } : {}) });
  } catch (e) { btn.classList.remove('busy'); return say(esc(niceError(e))); }
  shareIn.value = bad.join(', ');
  $('#share-add').classList.toggle('typing', !!bad.length);
  const subject = `Invitation to “${p.meta.name}”`, body = `Hi!\n\n${displayName(user)} invited you to ${{ edit: 'edit', comment: 'comment on', view: 'read' }[role]} the LaTeX project “${p.meta.name}” on TeXTogether.\n\nOpen it here:\n${linkOf()}\n\nSign in with the address this email was sent to (Google, or email and password).`;
  const byHand = (to) => { $('#invite-gmail').href = `https://mail.google.com/mail/?view=cm&fs=1&bcc=${enc(to.join(','))}&su=${enc(subject)}&body=${enc(body)}`; $('#invite-mailto').href = `mailto:?bcc=${enc(to.join(','))}&subject=${enc(subject)}&body=${enc(body)}`; };
  let sent = [];
  if (compilerUrl()) {
    say('Added. Sending the invitation…');
    try { sent = (await (await serverFetch('/invite', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: p.pid, emails, inviterName: displayName(user) }) })).json()).sent || []; } catch { /* no mail on the server: send it yourself */ }
  }
  const left = emails.filter((e) => !sent.includes(e)), odd = bad.length ? ` ${esc(bad.join(', '))} ${bad.length === 1 ? 'is not an email address' : 'are not email addresses'}.` : '';
  byHand(left);
  say(sent.length ? `Invitation sent to ${esc(sent.join(', '))}.${left.length ? ` Send it to ${esc(left.join(', '))} yourself:` : ''}${odd}` : `Added. ${left.length === 1 ? esc(personName(left[0])) : 'They'} will find the project after signing in. Send the invitation yourself:${odd}`, left.length > 0);
  btn.classList.remove('busy');
}

// ---------- Leaving the page ----------
addEventListener('beforeunload', (e) => {
  if (!P) return;
  P.files.forEach((F) => F.flush?.());
  // writes already handed to Firestore are kept in this browser's offline cache; only failed ones would be lost
  if (SAVE.error && SAVE.dirty.size) { e.preventDefault(); e.returnValue = ''; }
  flushChanges(P);
  if (P.presRef) deleteDoc(P.presRef).catch(() => {});
});

applyLayout();
applyFont();
