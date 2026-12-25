// The projects page: lists, tags, archive, Trash, choosing several, new projects from templates, team access.
import { collection, doc, setDoc, getDocs, getDoc, updateDoc, deleteDoc, onSnapshot, query, where, serverTimestamp, arrayRemove } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import {
  $, $$, ic, esc, show, settings, setTheme, db, auth, user, myEmail, projDoc, filesCol, updatesCol, versionsCol, chunksCol, presenceCol, awareCol, commentsCol, changesCol, messagesCol,
  tsMs, handOver, displayName, face, avatar, colorFor, personName, firstName, roleOf, ROLE, ago, fullDate, niceError, plural, isPhone, soon, GLASS, setGlass
} from './base.js';
import { store, PREVIEW, HOME } from './store.js';
import { toast, openMenu, closeMenu, menuFor, openSheet, ask, nameInPlace, isNaming, oneStop, moveIn } from './ui.js';
import { createProject, copyProject, zipProjects, importZip, deleteAll } from './files.js';
import { coverUrl, makeCover } from './covers.js';
import { glide, around } from './glide.js';

// ---------- What is shown ----------
let list = null; // all projects I am a member of; null until the first answer
let unsub = null, prefsUnsub = null;
let filter = 'all', tag = null, words = ''; // filter: all, mine, shared, archived, trash
const VIEWS = [['list', 'list', 'List'], ['pages', 'grid', 'Pages'], ['covers', 'covers', 'Covers']];
let view = VIEWS.some((v) => v[0] === store.getItem('tt-dash-view')) ? store.getItem('tt-dash-view') : 'list';
let seen = view; // what is really shown: while somebody searches, the covers are pages; in the Trash they are a list
let sort = ['when', 'name', 'owner'].includes(store.getItem('tt-sort')) ? store.getItem('tt-sort') : 'when';
const picked = new Set(); // chosen project ids
let lastPick = null; // where Shift starts
const gone = new Set(); // hidden while "Undo" is still there
let mayCreate = true;
let nameNext = null; // a copy that was just made: its name opens for typing

// Tags and Archive belong to one person: stored in userprefs/<uid>, which only that person can read or write.
let prefs = { tags: [], assign: {}, archived: [] };
const TAG_COLORS = ['#0a84ff', '#ff9500', '#34a853', '#e5484d', '#a855d8', '#14a0b8', '#e0559a', '#8e8e93'];
const OLD_COLORS = { '#1b4bc2': 0, '#b7791f': 1, '#2f855a': 2, '#c53030': 3, '#6b46c1': 4, '#0987a0': 5, '#b83280': 6, '#4a5568': 7 }; // tags from before the new design
const tagColor = (t) => TAG_COLORS[OLD_COLORS[t.color]] || (/^#[0-9a-f]{6}$/i.test(t.color) ? t.color : TAG_COLORS[7]);
const isArchived = (p) => prefs.archived.includes(p.id);
const tagsOf = (p) => (prefs.assign[p.id] || []).map((id) => prefs.tags.find((t) => t.id === id)).filter(Boolean);
const isMine = (p) => p.owner === user.uid;
// Deleted projects go to the owner's Trash first and are deleted for good after 30 days.
const TRASH_DAYS = 30;
const trashedMs = (p) => tsMs(p.trashed);
const purgeDay = (p) => trashedMs(p) + TRASH_DAYS * 86400e3;
// projects from before "last modified" was recorded fall back to the day they were created
const modifiedMs = (p) => tsMs(p.updated === undefined ? p.created : p.updated);
const byId = (id) => list?.find((p) => p.id === id);

function savePrefs() {
  const assign = {};
  for (const [pid, ids] of Object.entries(prefs.assign)) { const k = ids.filter((id) => prefs.tags.some((t) => t.id === id)); if (k.length) assign[pid] = k; }
  prefs.assign = assign;
  render();
  return setDoc(doc(db, 'userprefs', user.uid), { tags: prefs.tags, assign: prefs.assign, archived: prefs.archived }).catch((e) => toast(`Could not save your tags and archive: ${niceError(e)}`));
}

const LISTS = { all: ['All projects', 'stack'], mine: ['Owned by me', 'user'], shared: ['Shared with me', 'users'], archived: ['Archived', 'archive'], trash: ['Trash', 'trash'] };
function groups() {
  const live = (list || []).filter((p) => !p.trashed && !gone.has(p.id)), seen = live.filter((p) => !isArchived(p));
  return { all: seen, mine: seen.filter(isMine), shared: seen.filter((p) => !isMine(p)), archived: live.filter(isArchived), trash: (list || []).filter((p) => p.trashed && isMine(p) && !gone.has(p.id)) };
}
function shownNow(g = groups()) {
  const q = words.toLowerCase().split(/\s+/).filter(Boolean), inTrash = filter === 'trash';
  const newest = inTrash ? (a, b) => trashedMs(b) - trashedMs(a) : (a, b) => modifiedMs(b) - modifiedMs(a);
  const text = (f) => (a, b) => f(a).localeCompare(f(b), undefined, { numeric: true }) || newest(a, b);
  const hay = (p) => `${p.name} ${p.ownerEmail || ''} ${personName(p.ownerEmail)} ${tagsOf(p).map((t) => t.name).join(' ')}`.toLowerCase();
  return (tag ? g.all.filter((p) => (prefs.assign[p.id] || []).includes(tag)) : g[filter])
    .filter((p) => q.every((w) => hay(p).includes(w)))
    .sort({ when: newest, name: text((p) => p.name.toLowerCase()), owner: text((p) => (isMine(p) ? '' : personName(p.ownerEmail).toLowerCase())) }[sort]);
}
const titleNow = () => (tag ? prefs.tags.find((t) => t.id === tag)?.name : LISTS[filter][0]);

// ---------- Drawing ----------
let again = false; // something changed while a name was being typed
function render() {
  if (!user || $('#view-dash').classList.contains('hidden')) return;
  if (isNaming($('#view-dash'))) { again = true; return; }
  if (tag && !prefs.tags.some((t) => t.id === tag)) tag = null;
  const g = groups(), shown = shownNow(g);
  nav(g);
  for (const id of picked) if (!shown.some((p) => p.id === id)) picked.delete(id);
  $('#dash-title').textContent = titleNow();
  $('#dash-search').placeholder = filter === 'all' && !tag ? 'Search projects' : `Search in ${titleNow()}`;
  $$('#dash-view [data-view]').forEach((b) => { b.classList.toggle('on', b.dataset.view === view); b.setAttribute('aria-pressed', b.dataset.view === view); });
  const trash = filter === 'trash' && !tag;
  seen = view !== 'covers' ? view : trash ? 'list' : words || !shown.length ? 'pages' : 'covers';
  $('#view-dash').classList.toggle('gliding', seen === 'covers');
  $('#covers').classList.toggle('hidden', seen !== 'covers'); $('#project-list').classList.toggle('hidden', seen === 'covers');
  $('#dash-note').classList.toggle('hidden', !(trash && shown.length));
  $('#dash-note').textContent = `Projects stay here for ${TRASH_DAYS} days and are then deleted for good. Nobody can open them meanwhile.`;
  const cols = [['name', 'Name'], ['owner', 'People'], ['when', trash ? 'Deleted' : 'Modified']];
  $('#dash-cols').classList.toggle('hidden', !shown.length || seen !== 'list');
  $('#dash-cols').innerHTML = `<span></span>${cols.map(([k, t]) => `<span><button type="button" data-sort="${k}" class="${sort === k ? 'on' : ''}" aria-pressed="${sort === k}" title="Sort by ${{ name: 'name', owner: 'owner', when: 'date' }[k]}">${t}${sort === k ? ic('down') : ''}</button></span>`).join('')}<span></span>`;
  if (seen === 'covers') covers(shown); else rows(shown, trash);
  empty(g, shown);
  bar();
}
let navHtml = '';
function nav(g) {
  const item = (f, calm = '') => `<button type="button" data-f="${f}" class="${calm}${!tag && filter === f ? ' on' : ''}"${!tag && filter === f ? ' aria-current="page"' : ''}>${ic(LISTS[f][1])}<span class="cut">${LISTS[f][0]}</span><span class="num">${g[f].length || ''}</span></button>`;
  const html = `${item('all')}${item('mine')}${item('shared')}<h3>Tags<button type="button" class="ib" id="tag-add" title="New tag">${ic('plus')}</button></h3>${prefs.tags.map((t) => `<button type="button" data-tag="${esc(t.id)}" class="${tag === t.id ? 'on' : ''}"${tag === t.id ? ' aria-current="page"' : ''}><i class="dot" style="--c:${tagColor(t)}"></i><span class="cut">${esc(t.name)}</span><span class="num">${g.all.filter((p) => (prefs.assign[p.id] || []).includes(t.id)).length || ''}</span></button>`).join('')}<h3>More</h3>${item('archived', 'calm')}${item('trash', 'calm')}`;
  if (html === navHtml && $('#dash-nav').firstChild) return;
  const at = document.activeElement?.closest('#dash-nav [data-f], #dash-nav [data-tag]'), key = at && (at.dataset.f ? `[data-f="${at.dataset.f}"]` : `[data-tag="${at.dataset.tag}"]`);
  navHtml = html;
  $('#dash-nav').innerHTML = html;
  oneStop($('#dash-nav'), '[data-f], [data-tag]', $('#dash-nav .on'));
  if (key) $(`#dash-nav ${key}`)?.focus();
}
// a picture of the first page, saved with the project when an editor compiles. Other people wrote it, so it is checked before it is used.
const goodThumb = (t) => typeof t === 'string' && t.length < 20000 && /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(t);
const pageOf = (p) => (goodThumb(p.thumb) ? `<img src="${p.thumb}" alt="" draggable="false" decoding="async">` : `<span class="page">${ic('doc')}</span>`);
function rowHtml(p, trash) {
  const role = roleOf(p, myEmail()), people = [p.ownerEmail || '', ...(p.members || []).filter((e) => e !== p.ownerEmail)];
  const ms = trash ? trashedMs(p) : modifiedMs(p), left = Math.max(0, Math.ceil((purgeDay(p) - Date.now()) / 86400e3));
  const by = trash ? (left <= 1 ? 'Gone tomorrow' : `Gone in ${left} days`) : p.updated === undefined ? 'Created' : p.updatedBy ? (p.updatedBy === myEmail() ? 'You' : personName(p.updatedBy)) : '';
  const facts = [...tagsOf(p).map((t) => `<span class="tg"><i class="dot" style="--c:${tagColor(t)}"></i>${esc(t.name)}</span>`), role !== 'edit' ? `<span>${ROLE[role]}</span>` : ''].join('');
  const when = `${ago(ms)}${by && !trash && by !== 'You' && by !== 'Created' ? `, ${firstName(by)}` : trash ? `, ${by.toLowerCase()}` : ''}`;
  const inner = `<span class="name cut">${esc(p.name)}</span><span class="sub"><span class="low-only">${esc(when)}</span>${facts}</span>`;
  return `<button type="button" class="pic" tabindex="-1" aria-label="Choose ${esc(p.name)}" aria-pressed="${picked.has(p.id)}">${pageOf(p)}<span class="box">${ic('check')}</span></button>
    ${trash ? `<button type="button" class="nm" title="${esc(p.name)}">${inner}</button>` : `<a class="nm" href="#/p/${p.id}" draggable="false" aria-label="${esc(p.name)}">${inner}</a>`}
    <span class="avs">${people.slice(0, 4).map((e, i) => avatar(e, { tip: `${personName(e)}${i === 0 ? ', owner' : ''}` })).join('')}${people.length > 4 ? `<span class="more num" title="${esc(people.slice(4).map(personName).join('\n'))}">+${people.length - 4}</span>` : ''}</span>
    <span class="when num" title="${esc(fullDate(ms))}">${esc(ago(ms))}<small class="cut">${esc(by)}</small></span>
    <span class="acts">${!trash && role === 'edit' ? `<button type="button" class="ib" tabindex="-1" data-share title="Share">${ic('share')}</button>` : ''}<button type="button" class="ib" tabindex="-1" data-menu title="More" aria-label="More for ${esc(p.name)}" aria-haspopup="menu">${ic('dots')}</button></span>`;
}
// only rows that really changed are drawn again, so nothing jumps, closes or loses the focus when somebody else works
const drawn = new Map(); // id: { e, html }
function rows(shown, trash) {
  const root = $('#project-list');
  root.className = `${seen === 'pages' ? 'pages' : ''}${picked.size ? ' picking' : ''}`;
  if (list) $$('.skelrow', root).forEach((x) => x.remove());
  const keep = new Set(shown.map((p) => p.id));
  for (const [id, r] of drawn) if (!keep.has(id)) { r.e.remove(); drawn.delete(id); }
  let before = root.firstElementChild;
  for (const p of shown) {
    let r = drawn.get(p.id);
    const html = rowHtml(p, trash);
    if (!r) {
      const e = document.createElement('div');
      e.dataset.pid = p.id; e.setAttribute('role', 'listitem'); e.draggable = !isPhone();
      r = { e, html: '' };
      drawn.set(p.id, r);
    }
    if (r.html !== html) {
      const had = r.e.contains(document.activeElement) && document.activeElement.className;
      r.e.innerHTML = html; r.html = html;
      if (had) $(`.${had.split(' ')[0]}`, r.e)?.focus({ preventScroll: true });
    }
    r.e.className = `proj-card${picked.has(p.id) ? ' sel' : ''}${r.e.classList.contains('menuopen') ? ' menuopen' : ''}`;
    if (r.e === before) before = before.nextElementSibling; else root.insertBefore(r.e, before);
  }
  oneStop(root, '.nm');
  if (nameNext && drawn.has(nameNext)) { const id = nameNext; nameNext = null; setTimeout(() => rename(byId(id)), 0); }
}
// ---------- Covers to glide through ----------
const lookOf = (p) => (goodThumb(p.thumb) ? p.thumb.slice(-60) : `${p.name}|${p.ownerEmail}`);
/** Page 1 as LaTeX made it. Before the first compile: the title page that it may become. */
function coverFace(d) {
  const p = byId(d.id), e = document.createElement('span');
  e.className = 'sheetp';
  e.innerHTML = !p ? '' : goodThumb(p.thumb) ? `<img src="${d.url || p.thumb}" alt="" draggable="false">` : `<span class="drawn"><b>${esc(p.name)}</b><i>${esc(personName(p.ownerEmail || ''))}</i></span>`;
  return e;
}
const coverBar = $('#cover-bar'), rail = $('#rail');
function aboutCover(d) { // the bar below the one in the middle
  const p = d && byId(d.id);
  if (!p || isNaming(coverBar)) return;
  const role = roleOf(p, myEmail()), by = p.updated === undefined || !p.updatedBy ? '' : p.updatedBy === myEmail() ? 'you' : personName(p.updatedBy);
  coverBar.dataset.pid = p.id;
  $('.name', coverBar).textContent = p.name; $('.name', coverBar).title = p.name;
  $('.sub', coverBar).innerHTML = `${tagsOf(p).map((t) => `<span class="tg"><i class="dot" style="--c:${tagColor(t)}"></i>${esc(t.name)}</span>`).join('')}<span class="cut">${making?.id === p.id ? 'Making its cover…' : `${esc(ago(modifiedMs(p)))}${by ? `, ${esc(by)}` : ''}${role !== 'edit' ? `, ${ROLE[role].toLowerCase()}` : ''}`}</span>`;
  $('[data-menu]', coverBar).setAttribute('aria-label', `More for ${p.name}`);
}
const openCover = (d) => { if (d) location.hash = `#/p/${d.id}`; };
const stage = glide({
  rail, face: coverFace, open: openCover, middle: aboutCover,
  menu: (d, at) => { // first it comes to the middle: a menu closes when what lies below it moves
    const there = stage.now()?.id === d.id;
    stage.goTo(d.id);
    setTimeout(() => { const p = byId(d.id); if (p && stage.now()?.id === d.id) rowMenu(p, $('[data-menu]', coverBar), coverBar, there ? at : null); }, there ? 0 : 480);
  },
  rested: async (near) => {
    for (const d of near.slice(0, 9)) { // the sharp pictures, from the middle outwards
      const p = byId(d.id), url = p && !d.url && goodThumb(p.thumb) ? await coverUrl(p).catch(() => '') : '';
      if (!url || seen !== 'covers') continue;
      const i = new Image(); i.src = url; await i.decode().catch(() => {});
      d.url = url;
      $$('img', stage.faceOf(d.id)).forEach((x) => { x.src = url; });
    }
    nextCover();
  },
});
function covers(shown) {
  const list1 = sort === 'when' ? around(shown) : shown, old = new Map(stage.near().map((d) => [d.id, d]));
  stage.update(list1.map((p) => { const sig = lookOf(p), o = old.get(p.id); return { id: p.id, name: p.name, sig, url: o?.sig === sig ? o.url : '' }; }), [...shown].sort((a, b) => modifiedMs(b) - modifiedMs(a))[0]?.id);
  if (nameNext && shown.some((p) => p.id === nameNext)) { const id = nameNext; nameNext = null; stage.goTo(id); setTimeout(() => { if (stage.now()?.id === id) rename(byId(id)); }, 500); }
}
// Projects that were never compiled in this design get their cover by themselves: quietly, one after the other, from the middle outwards
let making = null, noCompiler = false;
async function nextCover() {
  if (making || noCompiler || seen !== 'covers' || document.hidden || !navigator.onLine || $('#view-dash').classList.contains('hidden')) return;
  const p = stage.near().map((d) => byId(d.id)).find((x) => x && !goodThumb(x.thumb) && x.mainFile && roleOf(x, myEmail()) === 'edit' && store.getItem(`tt-nocover-${x.id}`) !== String(modifiedMs(x)));
  if (!p) return;
  const me = making = { id: p.id, ctl: new AbortController() };
  aboutCover(stage.now());
  try { if (!await makeCover(p, me.ctl.signal)) store.setItem(`tt-nocover-${p.id}`, String(modifiedMs(p))); } catch { if (!me.ctl.signal.aborted) noCompiler = true; } // nobody answers: not again on this visit
  if (making !== me) return;
  making = null;
  aboutCover(stage.now());
  nextCover();
}
coverBar.addEventListener('click', (e) => { const p = byId(coverBar.dataset.pid); if (!p) return; if (e.target.closest('#cover-open')) openCover(p); const m = e.target.closest('[data-menu]'); if (m) rowMenu(p, m, coverBar); });
rail.addEventListener('keydown', (e) => {
  const p = byId(stage.now()?.id), go1 = p && { F2: () => roleOf(p, myEmail()) === 'edit' && rename(p), Delete: () => (isMine(p) ? toTrash([p]) : leave(p)), ContextMenu: () => rowMenu(p, $('[data-menu]', coverBar), coverBar) }[e.key === 'F10' && e.shiftKey ? 'ContextMenu' : e.key];
  if (go1) { e.preventDefault(); go1(); }
});
function empty(g, shown) {
  const e = $('#dash-empty');
  e.classList.toggle('hidden', !list || shown.length > 0);
  if (!list || shown.length) return;
  const first = !words && filter === 'all' && !tag && !g.archived.length;
  e.innerHTML = words ? `<div><h2>No projects match “${esc(words)}”</h2><p>${filter === 'all' && !tag ? 'Check the spelling. Names, owners and tags are searched.' : 'Check the spelling, or search in all projects.'}</p><button type="button" class="btn" data-e="${filter === 'all' && !tag ? 'clear' : 'all'}">${filter === 'all' && !tag ? 'Clear the search' : 'Search all projects'}</button></div>`
    : first ? `<div><h2>${mayCreate ? 'Start your first paper' : 'No projects yet'}</h2><p>${mayCreate ? 'Pick a template, or bring a project over from Overleaf as a .zip file.' : 'Ask a teammate to invite your email address. The project then appears here.'}</p>${mayCreate ? `<div class="bs"><button type="button" class="btn go" data-e="new">Choose a template</button><button type="button" class="btn" data-e="zip">${ic('upload')}Upload a .zip</button></div>` : ''}</div>`
      : `<div><h2>${tag ? `Nothing has the tag “${esc(titleNow())}”` : { all: 'Everything is archived', mine: 'You own no projects yet', shared: 'Nothing is shared with you yet', archived: 'Nothing is archived', trash: 'The Trash is empty' }[filter]}</h2><p>${tag ? 'Drag a project onto the tag, or use Tags in its menu.' : { all: 'Your projects are in Archived.', mine: 'Projects you start appear here.', shared: 'Projects appear here when somebody invites your address.', archived: 'Archive a project to keep it out of the way without deleting it.', trash: `Deleted projects stay here for ${TRASH_DAYS} days, so you can bring them back.` }[filter]}</p></div>`;
}
const skeleton = () => { if (!list) $('#project-list').innerHTML = [62, 48, 34, 41, 66, 58, 52, 40].map((w) => `<div class="proj-card skelrow" aria-hidden="true"><i class="skel" style="width:31px;height:42px"></i><span><i class="skel" style="height:11px;width:${w}%"></i><i class="skel" style="height:8px;width:${w / 3}%;margin-top:7px"></i></span><i class="skel" style="height:22px;width:58px;border-radius:99px"></i><i class="skel" style="height:10px;width:70px"></i></div>`).join(''); };

// ---------- Opening and closing the page ----------
export function closeProjects() { making?.ctl.abort(); making = null; unsub?.(); prefsUnsub?.(); unsub = prefsUnsub = null; }
export function showProjects() {
  show('dash');
  document.title = PREVIEW ? 'TeXTogether preview' : 'TeXTogether';
  $('#btn-me').innerHTML = face(displayName(user), colorFor(myEmail()).color, { cls: 'l', tip: '' });
  loadAccess();
  closeProjects();
  render();
  setTimeout(skeleton, 200); // a quick answer shows no grey shapes at all
  unsub = onSnapshot(query(collection(db, 'projects'), where('members', 'array-contains', myEmail())), (snap) => {
    const next = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (!list && !next.length && snap.metadata?.fromCache && navigator.onLine) return; // nothing kept in this browser yet: wait for the server
    list = next;
    next.forEach((p) => { if (p.trashed?.toMillis && !purging) gone.delete(p.id); });
    render();
    purgeOldTrash();
  }, (e) => toast(niceError(e)));
  prefsUnsub = onSnapshot(doc(db, 'userprefs', user.uid), (s) => {
    const d = s.exists() ? s.data() : {};
    prefs = { tags: d.tags || [], assign: d.assign || {}, archived: d.archived || [] };
    render();
  }, () => {}); // not allowed (rules not published): tags and archive simply stay empty
}
export const forget = () => { list = null; prefs = { tags: [], assign: {}, archived: [] }; picked.clear(); navHtml = ''; filter = 'all'; tag = null; words = ''; $('#dash-search').value = ''; drawn.forEach((r) => r.e.remove()); drawn.clear(); };
$('#dash-main').addEventListener('scroll', () => $('#dash-head').classList.toggle('small', $('#dash-main').scrollTop > 6), { passive: true });
setInterval(() => { if (list && !document.hidden) render(); }, 60_000); // "14 min ago" grows older

function go(f, t = null) { filter = f; tag = t; picked.clear(); $('#dash-main').scrollTop = 0; render(); }
$('#dash-nav').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.id === 'tag-add') return newTag();
  if (b.dataset.f) go(b.dataset.f); else if (b.dataset.tag) go('all', b.dataset.tag);
});
$('#dash-nav').addEventListener('keydown', (e) => { if (moveIn($('#dash-nav'), '[data-f], [data-tag]', e)) return; const t = e.target.closest('[data-tag]'); if (t && (e.key === 'F2' || e.key === 'ContextMenu')) { e.preventDefault(); tagMenu(t); } });
$('#dash-nav').addEventListener('contextmenu', (e) => { const t = e.target.closest('[data-tag]'); if (t) { e.preventDefault(); tagMenu(t, { x: e.clientX, y: e.clientY }); } });
$('#dash-switch').onclick = (e) => {
  const g = groups(), it = (f) => ({ act: f, icon: LISTS[f][1], label: LISTS[f][0], key: '', checked: !tag && filter === f, run: () => go(f) });
  openMenu(e.currentTarget, [isPhone() && segOf('View', VIEWS.map(([v, , t]) => [v, t]), view, (v) => { closeMenu(); setView(v); }), it('all'), it('mine'), it('shared'), prefs.tags.length && '-', ...prefs.tags.map((t) => ({ dot: tagColor(t), label: t.name, checked: tag === t.id, run: () => go('all', t.id) })), '-', g.archived.length || filter === 'archived' ? it('archived') : null, it('trash')], { align: isPhone() ? 'left' : 'left', label: 'Lists' });
};
$('#dash-title').onclick = () => { if (matchMedia('(max-width: 860px)').matches) $('#dash-switch').click(); };
const setView = (v) => { view = v; store.setItem('tt-dash-view', v); if (v === 'covers') picked.clear(); $('#dash-main').scrollTop = 0; render(); };
$('#dash-view').addEventListener('click', (e) => { const b = e.target.closest('[data-view]'); if (b) setView(b.dataset.view); });
$('#dash-cols').addEventListener('click', (e) => { const b = e.target.closest('[data-sort]'); if (b) { sort = b.dataset.sort; store.setItem('tt-sort', sort); render(); } });
$('#dash-search').addEventListener('input', (e) => { words = e.target.value.trim(); render(); });
$('#dash-search').addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && e.target.value) { e.preventDefault(); e.target.value = ''; words = ''; render(); }
  if (e.key === 'ArrowDown' || e.key === 'Enter') { const a = $('#project-list .nm'); if (a) { e.preventDefault(); if (e.key === 'Enter' && words) a.click(); else a.focus(); } }
});
$('#dash-empty').addEventListener('click', (e) => {
  const w = e.target.closest('[data-e]')?.dataset.e;
  if (w === 'new') openChooser(); if (w === 'zip') $('#zip-input').click();
  if (w === 'clear' || w === 'all') { if (w === 'clear') { words = ''; $('#dash-search').value = ''; } go('all'); if (w === 'clear') $('#dash-search').focus(); }
});

// ---------- One project ----------
const cardOf = (e) => e.target.closest('.proj-card');
$('#project-list').addEventListener('click', (e) => {
  const c = cardOf(e), p = byId(c?.dataset.pid);
  if (!p) return;
  if (e.target.closest('[data-menu]')) return rowMenu(p, e.target.closest('[data-menu]'), c);
  if (e.target.closest('[data-share]')) { handOver.share = p.id; location.hash = `#/p/${p.id}`; return; }
  if (e.target.closest('.pic')) return pick(p.id, e.shiftKey);
  if (picked.size && isPhone()) { e.preventDefault(); return pick(p.id); }
  if (e.shiftKey && picked.size) { e.preventDefault(); return pick(p.id, true); }
  if (p.trashed) return rowMenu(p, $('[data-menu]', c), c);
});
$('#project-list').addEventListener('contextmenu', (e) => {
  const c = cardOf(e), p = byId(c?.dataset.pid);
  if (!p) return;
  e.preventDefault();
  if (isPhone()) return pick(p.id); // a long press chooses
  rowMenu(p, $('[data-menu]', c), c, { x: e.clientX, y: e.clientY });
});
$('#project-list').addEventListener('keydown', (e) => {
  const c = cardOf(e), p = byId(c?.dataset.pid);
  if (!p || e.target.matches('input')) return;
  if (view === 'pages' && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { // in the grid: the page above or below
    const all = $$('.nm', $('#project-list')), i = all.indexOf(document.activeElement), per = all.findIndex((x, k) => k && x.getBoundingClientRect().left <= all[0].getBoundingClientRect().left), n = i + (e.key === 'ArrowDown' ? 1 : -1) * (per > 0 ? per : all.length);
    e.preventDefault();
    if (all[n]) { oneStop($('#project-list'), '.nm', all[n]); all[n].focus(); }
    return;
  }
  if (moveIn($('#project-list'), '.nm', e, { across: view === 'pages' })) return;
  const edit = roleOf(p, myEmail()) === 'edit';
  const act = { ' ': () => pick(p.id, e.shiftKey), F2: () => edit && !p.trashed && rename(p), Delete: () => (p.trashed ? purge(p) : isMine(p) ? toTrash([p]) : leave(p)), ContextMenu: () => rowMenu(p, $('[data-menu]', c), c), F10: () => e.shiftKey && rowMenu(p, $('[data-menu]', c), c), e: () => !p.trashed && archive([p], !isArchived(p)) }[e.key];
  if (!act || e.ctrlKey || e.metaKey) return;
  e.preventDefault();
  act();
});
function rowMenu(p, btn, card, at = null) {
  const edit = roleOf(p, myEmail()) === 'edit';
  const items = p.trashed ? [
    { act: 'restore', icon: 'restore', label: 'Restore', run: () => restore([p]) },
    { act: 'zip', icon: 'download', label: 'Download as .zip', run: () => zipProjects([p]) }, '-',
    { act: 'purge', icon: 'trash', label: 'Delete forever…', bad: true, run: () => purge(p) },
  ] : [
    { act: 'open', icon: 'open', label: 'Open', key: '↵', run: () => { location.hash = `#/p/${p.id}`; } },
    edit && { act: 'rename', icon: 'pencil', label: 'Rename', key: 'F2', run: () => rename(p) },
    { act: 'copy', icon: 'copy', label: 'Make a copy', off: mayCreate ? '' : 'New projects are limited to the team here', run: () => copy(p) },
    { act: 'zip', icon: 'download', label: 'Download as .zip', run: () => zipProjects([p]) }, '-',
    edit && { act: 'invite', icon: 'adduser', label: 'Share…', run: () => { handOver.share = p.id; location.hash = `#/p/${p.id}`; } },
    { act: 'tags', icon: 'tag', label: 'Tags…', run: () => tagsMenu([p], btn, at) },
    { act: isArchived(p) ? 'unarchive' : 'archive', icon: 'archive', label: isArchived(p) ? 'Take out of Archived' : 'Archive', key: 'E', run: () => archive([p], !isArchived(p)) }, '-',
    isMine(p) ? { act: 'delete', icon: 'trash', label: 'Move to Trash', key: 'Del', bad: true, run: () => toTrash([p]) } : { act: 'leave', icon: 'logout', label: 'Leave project…', bad: true, run: () => leave(p) },
  ];
  card.classList.add('menuopen');
  if (!at && menuFor(btn)) { closeMenu(true); return; }
  openMenu(btn, items, { at, label: p.name, onClose: () => card.classList.remove('menuopen') });
}
function rename(p) {
  const inBar = seen === 'covers', n = p && (inBar ? coverBar.dataset.pid === p.id && $('.name', coverBar) : $('.name', drawn.get(p.id)?.e));
  if (!n) return;
  nameInPlace(n, {
    value: p.name, label: 'Project name',
    save: (v) => { p.name = v; return updateDoc(projDoc(p.id), { name: v.slice(0, 200) }); },
    done: (v) => { if (v) { n.textContent = v; const r = drawn.get(p.id); if (r) r.html = ''; } if (again || v) { again = false; render(); } (inBar ? rail : $('.nm', drawn.get(p.id)?.e))?.focus({ preventScroll: true }); },
  });
}
async function copy(p) { if (!navigator.onLine) return toast('You are offline. A copy needs a connection.'); const id = await copyProject(p); if (id) { nameNext = id; go(filter === 'trash' ? 'all' : filter, tag); } }
async function toTrash(ps) {
  const mine = ps.filter(isMine), ids = mine.map((p) => p.id);
  if (!ids.length) return;
  picked.clear();
  ids.forEach((id) => gone.add(id)); // gone from the list at once, also on a slow line; the list takes it out again when the time stamp is there
  render();
  toast(`Moved ${ids.length === 1 ? `“${mine[0].name}”` : plural(ids.length, 'project')} to Trash`, 8000, { label: 'Undo', run: () => restore(mine) });
  try { await Promise.all(ids.map((id) => updateDoc(projDoc(id), { trashed: serverTimestamp(), trashedBy: myEmail() }))); } catch (e) { ids.forEach((id) => gone.delete(id)); render(); toast(niceError(e)); }
}
async function restore(ps) {
  ps.forEach((p) => gone.delete(p.id));
  try {
    await soon(Promise.all(ps.map((p) => updateDoc(projDoc(p.id), { trashed: null, trashedBy: null }))));
    toast(`Restored ${ps.length === 1 ? `“${ps[0].name}”` : plural(ps.length, 'project')}`);
    render();
    if (filter === 'trash' && !groups().trash.some((x) => !ps.some((p) => p.id === x.id))) go('all');
  } catch (e) { toast(niceError(e)); }
}
function archive(ps, on) {
  const before = prefs.archived, ids = ps.map((p) => p.id);
  prefs.archived = on ? [...new Set([...before, ...ids])] : before.filter((x) => !ids.includes(x));
  picked.clear();
  savePrefs();
  toast(`${on ? 'Archived' : 'Took'} ${ps.length === 1 ? `“${ps[0].name}”` : plural(ps.length, 'project')}${on ? '' : ' out of Archived'}`, 8000, { label: 'Undo', run: () => { prefs.archived = before; savePrefs(); } });
}
async function leave(p) {
  if (!await ask({ title: `Leave “${p.name}”?`, text: 'You cannot open it any more until somebody invites you again. Your work stays in it.', action: 'Leave project', bad: true })) return;
  const me = myEmail();
  updateDoc(projDoc(p.id), { members: arrayRemove(me), viewers: arrayRemove(me), commenters: arrayRemove(me) }).then(() => toast(`Left “${p.name}”`), (e) => toast(niceError(e)));
}
async function purge(p) {
  const ok = await ask({ title: `Delete “${p.name}” forever?`, text: 'All its files, comments and versions are gone for everyone. This cannot be undone.', action: 'Delete forever', bad: true, field: { label: 'Type the name of the project to go on', match: p.name } });
  if (!ok) return;
  gone.add(p.id); render();
  try { await purgeProject(p.id); toast(`Deleted “${p.name}” forever`); } catch (e) { toast(niceError(e)); }
  gone.delete(p.id); render();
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
  const due = list.filter((p) => p.trashed?.toMillis && isMine(p) && Date.now() > purgeDay(p));
  if (!due.length) return;
  purging = true;
  for (const p of due) { try { await purgeProject(p.id); } catch { /* try again next time */ } }
  purging = false;
}

// ---------- Several projects ----------
function pick(id, range = false) {
  const order = shownNow().map((p) => p.id);
  if (range && lastPick && order.includes(lastPick)) { const [a, b] = [order.indexOf(lastPick), order.indexOf(id)].sort((x, y) => x - y); order.slice(a, b + 1).forEach((x) => picked.add(x)); }
  else if (picked.has(id)) picked.delete(id); else picked.add(id);
  lastPick = id;
  render();
}
let barHtml = '';
function bar() {
  const b = $('#pick-bar'), ps = [...picked].map(byId).filter(Boolean), trash = filter === 'trash';
  const all = shownNow().length, not = ps.some((p) => !isMine(p)) ? 'Only your own projects can go to the Trash' : '';
  const it = (act, icon, label, off = '', bad = '') => `<button type="button" data-b="${act}" class="${bad}"${off ? ` aria-disabled="true" title="${off}"` : ''} aria-label="${label}">${ic(icon)}<span>${label}</span></button>`;
  const html = !ps.length ? '' : `<b class="num">${ps.length} selected</b>${trash ? it('restore', 'restore', 'Restore') + it('zip', 'download', 'Download')
    : it('zip', 'download', 'Download') + it('tag', 'tag', 'Tag') + it('archive', 'archive', filter === 'archived' ? 'Take out' : 'Archive') + it('trash', 'trash', 'Move to Trash', not, 'bad')}<hr>${ps.length < all ? it('all', 'stack', 'All') : ''}<button type="button" class="ib" data-b="none" title="Clear the selection (Esc)">${ic('x')}</button>`;
  if (html === barHtml) return;
  const first = !barHtml;
  barHtml = html;
  b.classList.toggle('hidden', !html);
  b.innerHTML = html;
  if (!first) b.style.animation = 'none'; else b.style.animation = '';
}
$('#pick-bar').addEventListener('click', (e) => {
  const b = e.target.closest('[data-b]'), ps = [...picked].map(byId).filter(Boolean);
  if (!b || b.getAttribute('aria-disabled') === 'true') return;
  const done = () => { picked.clear(); render(); };
  ({ none: done, all: () => { shownNow().forEach((p) => picked.add(p.id)); render(); }, zip: async () => { b.classList.add('busy'); await zipProjects(ps, 'TeXTogether-projects'); done(); }, tag: () => tagsMenu(ps, b), archive: () => archive(ps, filter !== 'archived'), trash: () => toTrash(ps), restore: () => { restore(ps); done(); } })[b.dataset.b]();
});
document.addEventListener('keydown', (e) => {
  if ($('#view-dash').classList.contains('hidden') || $('dialog[open]') || e.target.matches('input, textarea, select')) return;
  if (e.key === 'Escape' && picked.size) { picked.clear(); render(); }
  if ((e.key === '/' || (e.key === 'f' && (e.ctrlKey || e.metaKey))) && !e.altKey) { e.preventDefault(); $('#dash-search').focus(); $('#dash-search').select(); }
  if (e.key === 'a' && (e.ctrlKey || e.metaKey) && list?.length) { e.preventDefault(); shownNow().forEach((p) => picked.add(p.id)); render(); }
});

// ---------- Tags ----------
function setTag(ps, id, on) {
  for (const p of ps) { const cur = new Set(prefs.assign[p.id] || []); if (on) cur.add(id); else cur.delete(id); prefs.assign[p.id] = [...cur]; }
  savePrefs();
}
function tagsMenu(ps, btn, at = null) {
  const has = (t) => ps.every((p) => (prefs.assign[p.id] || []).includes(t.id));
  openMenu(btn, () => [
    ...prefs.tags.map((t) => ({ act: `tag-${t.id}`, dot: tagColor(t), label: t.name, checked: has(t), keep: true, run: () => setTag(ps, t.id, !has(t)) })), prefs.tags.length && '-',
    { act: 'newtag', icon: 'plus', label: 'New tag…', run: () => newTag(ps) },
    !prefs.tags.length && { note: 'Tags are private to you. The others do not see them.' },
  ], { at, label: 'Tags' });
}
const tagTaken = (n, but = null) => (prefs.tags.some((t) => t.id !== but && t.name.toLowerCase() === n.toLowerCase()) ? 'You already have a tag with this name.' : '');
async function newTag(ps = []) {
  if (prefs.tags.length >= 50) return toast('There is room for 50 tags. Delete one you no longer use first.');
  const id = Math.random().toString(36).slice(2, 8), color = TAG_COLORS.find((c) => !prefs.tags.some((t) => tagColor(t) === c)) || TAG_COLORS[prefs.tags.length % TAG_COLORS.length];
  const add = (name) => { prefs.tags = [...prefs.tags, { id, name: name.slice(0, 40), color }]; for (const p of ps) prefs.assign[p.id] = [...new Set([...(prefs.assign[p.id] || []), id])]; return savePrefs(); };
  if (!$('.dside').offsetParent) { // no sidebar in a small window
    const n = await ask({ title: 'New tag', action: 'Add tag', field: { label: 'Name' } });
    if (n) { const why = tagTaken(n); if (why) toast(why); else add(n); }
    return;
  }
  const row = document.createElement('button');
  row.type = 'button'; row.innerHTML = `<i class="dot" style="--c:${color}"></i><span class="cut"></span>`; row.dataset.tag = id;
  const heads = $$('#dash-nav h3');
  heads[1].before(row);
  nameInPlace($('span', row), { value: '', place: 'Name of the tag', label: 'Name of the tag', check: (v) => tagTaken(v), save: add, done: () => { row.remove(); navHtml = ''; again = false; render(); } });
}
function tagMenu(btn, at = null) {
  const t = prefs.tags.find((x) => x.id === btn.dataset.tag);
  if (!t) return;
  openMenu(btn, [
    { html: `<div class="swatches" role="group" aria-label="Colour">${TAG_COLORS.map((c) => `<button type="button" style="--c:${c}" data-c="${c}" class="${tagColor(t) === c ? 'on' : ''}" aria-label="Colour"></button>`).join('')}</div>`, wire: (e) => e.addEventListener('click', (ev) => { const b = ev.target.closest('[data-c]'); if (b) { t.color = b.dataset.c; closeMenu(true); savePrefs(); } }) },
    { act: 'tag-rename', icon: 'pencil', label: 'Rename', key: 'F2', run: () => nameInPlace($('.cut', btn), { value: t.name, label: 'Name of the tag', check: (v) => tagTaken(v, t.id), save: (v) => { t.name = v.slice(0, 40); return savePrefs(); }, done: () => { navHtml = ''; again = false; render(); } }) }, '-',
    { act: 'tag-delete', icon: 'trash', label: 'Delete tag', bad: true, run: () => {
      const was = JSON.parse(JSON.stringify(prefs));
      prefs.tags = prefs.tags.filter((x) => x.id !== t.id);
      savePrefs();
      toast(`Deleted the tag “${t.name}”`, 8000, { label: 'Undo', run: () => { prefs.tags = was.tags; for (const [pid, ids] of Object.entries(was.assign)) if (ids.includes(t.id)) prefs.assign[pid] = [...new Set([...(prefs.assign[pid] || []), t.id])]; savePrefs(); } });
    } },
  ], { at, label: t.name });
}

// ---------- Dragging: projects onto a tag, Archived or Trash; a .zip onto the page ----------
let dragged = null;
$('#project-list').addEventListener('dragstart', (e) => {
  const c = cardOf(e);
  if (!c) return;
  dragged = picked.has(c.dataset.pid) ? [...picked] : [c.dataset.pid];
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', dragged.map((id) => byId(id)?.name).join('\n'));
  const pic = $('.pic', c);
  if (pic) e.dataTransfer.setDragImage(pic, 16, 21);
});
document.addEventListener('dragend', () => { dragged = null; $$('#dash-nav .drop').forEach((x) => x.classList.remove('drop')); });
const target = (e) => { const b = dragged && e.target.closest('#dash-nav [data-tag], #dash-nav [data-f=archived], #dash-nav [data-f=trash]'); return b && !(b.dataset.f === 'trash' && !dragged.some((id) => isMine(byId(id)))) ? b : null; };
$('#dash-nav').addEventListener('dragover', (e) => { const b = target(e); $$('#dash-nav .drop').forEach((x) => { if (x !== b) x.classList.remove('drop'); }); if (b) { e.preventDefault(); b.classList.add('drop'); } });
$('#dash-nav').addEventListener('dragleave', (e) => e.target.closest('.drop')?.classList.remove('drop'));
$('#dash-nav').addEventListener('drop', (e) => {
  const b = target(e);
  if (!b) return;
  e.preventDefault();
  b.classList.remove('drop');
  const ps = dragged.map(byId).filter(Boolean);
  if (b.dataset.tag) { setTag(ps, b.dataset.tag, true); toast(`Tagged ${ps.length === 1 ? `“${ps[0].name}”` : plural(ps.length, 'project')} with ${prefs.tags.find((t) => t.id === b.dataset.tag).name}`); } else if (b.dataset.f === 'archived') archive(ps, true); else toTrash(ps);
});
const files = (e) => !dragged && [...(e.dataTransfer?.types || [])].includes('Files');
$('#view-dash').addEventListener('dragover', (e) => { if (files(e) && mayCreate) { e.preventDefault(); $('#dash-drop').classList.remove('hidden'); } });
$('#view-dash').addEventListener('dragleave', (e) => { if (!e.relatedTarget || !$('#view-dash').contains(e.relatedTarget)) $('#dash-drop').classList.add('hidden'); });
$('#view-dash').addEventListener('drop', (e) => {
  if (!files(e) || !mayCreate) return;
  e.preventDefault();
  $('#dash-drop').classList.add('hidden');
  const f = [...e.dataTransfer.files].find((x) => /\.zip$/i.test(x.name));
  if (f) upload(f); else toast('Drop a .zip file here. Single files go into a project.');
});

// ---------- New projects ----------
const TPL = [['blank', 'Blank', ''], ['article', 'Article', 'Papers'], ['ieee', 'IEEE conference', 'Papers'], ['thesis', 'Thesis', 'Theses'], ['beamer', 'Slides', 'Slides'], ['poster', 'Poster', 'Slides'], ['lab', 'Lab report', 'Teaching'], ['homework', 'Homework', 'Teaching'], ['cv', 'CV', 'Letters and CVs'], ['letter', 'Letter', 'Letters and CVs']];
const ALL = 'All templates', GROUPS = [ALL, 'Papers', 'Theses', 'Slides', 'Teaching', 'Letters and CVs'];
let group = ALL, chosen = TPL.some((t) => t[0] === store.getItem('tt-last-template')) ? store.getItem('tt-last-template') : 'article';
function drawChooser() {
  const list1 = TPL.filter((t) => group === ALL || t[2] === group);
  if (!list1.some((t) => t[0] === chosen)) [[chosen]] = list1;
  $('#tpl-groups').innerHTML = GROUPS.map((c) => `<button type="button" data-g="${c}" class="${c === group ? 'on' : ''}" aria-pressed="${c === group}">${c}</button>`).join('');
  $('#template-list').innerHTML = list1.map(([id, title]) => `<button type="button" role="option" aria-selected="${id === chosen}" class="tpl${id === chosen ? ' sel' : ''}" data-tpl="${id}" tabindex="${id === chosen ? 0 : -1}"><span class="tplp">${id === 'blank' ? '<span class="page"></span>' : `<img src="templates/${id}.webp" alt="" loading="lazy" draggable="false">`}</span><span>${title}</span></button>`).join('');
}
export function openChooser() { group = ALL; drawChooser(); openSheet($('#new-dlg'), { focus: '.tpl.sel' }); }
$('#btn-new').onclick = openChooser;
$('#new-cancel').onclick = () => $('#new-dlg').close();
$('#tpl-groups').addEventListener('click', (e) => { const b = e.target.closest('[data-g]'); if (b) { group = b.dataset.g; drawChooser(); $(`#tpl-groups [data-g="${group}"]`).focus(); } });
const choose = (id, focus) => { chosen = id; $$('#template-list .tpl').forEach((x) => { const on = x.dataset.tpl === id; x.classList.toggle('sel', on); x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1; if (on && focus) x.focus(); }); };
$('#template-list').addEventListener('click', (e) => { const b = e.target.closest('[data-tpl]'); if (b) choose(b.dataset.tpl, true); });
$('#template-list').addEventListener('dblclick', (e) => { if (e.target.closest('[data-tpl]')) create(); });
$('#template-list').addEventListener('keydown', (e) => {
  const all = $$('#template-list .tpl'), i = all.findIndex((x) => x.dataset.tpl === chosen), per = getComputedStyle($('#template-list')).gridTemplateColumns.split(' ').length;
  const n = i + ({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: per, ArrowUp: -per }[e.key] || 0);
  if (n !== i && all[n]) { e.preventDefault(); choose(all[n].dataset.tpl, true); }
  if (e.key === 'Enter') { e.preventDefault(); create(); }
});
$('#new-create').onclick = () => create();
async function create() {
  const b = $('#new-create');
  if (b.classList.contains('busy')) return;
  if (!navigator.onLine) return toast('You are offline. A new project needs a connection.');
  b.classList.add('busy');
  store.setItem('tt-last-template', chosen);
  const names = new Set((list || []).map((p) => p.name));
  let name = 'Untitled';
  for (let n = 2; names.has(name); n++) name = `Untitled ${n}`;
  const { TEMPLATES } = await import('./templates.js');
  const pid = await createProject(name, TEMPLATES.find((t) => t.id === chosen).files.map((f, i) => ({ name: f.name, text: f.text, main: i === 0 })));
  b.classList.remove('busy');
  if (!pid) return;
  $('#new-dlg').close();
  handOver.name = pid; // its name is ready to be typed
  location.hash = `#/p/${pid}`;
}
$('#btn-import').onclick = () => $('#zip-input').click();
$('#zip-input').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) upload(f); };
async function upload(f) {
  if (!navigator.onLine) return toast('You are offline. A new project needs a connection.');
  $('#new-dlg').close();
  const pid = await importZip(f);
  if (pid) location.hash = `#/p/${pid}`;
}

// ---------- Your account ----------
let installEvent = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; });
addEventListener('appinstalled', () => { installEvent = null; toast('Installed. You find TeXTogether in your Start menu, dock or home screen.'); });
/** A row of choices inside a menu. */
const segOf = (label, all, now, set) => ({ html: `<div class="seg full" role="group" aria-label="${label}">${all.map(([v, t]) => `<button type="button" data-t="${v}" class="${now === v ? 'on' : ''}" aria-pressed="${now === v}">${t}</button>`).join('')}</div>`,
  wire: (x) => x.addEventListener('click', (ev) => { const b = ev.target.closest('[data-t]'); if (!b) return; set(b.dataset.t); $$('button', x).forEach((y) => { y.classList.toggle('on', y === b); y.setAttribute('aria-pressed', y === b); }); }) });
$('#btn-me').onclick = (e) => openMenu(e.currentTarget, [
  { note: `${displayName(user)}\n${user.email}` },
  segOf('Appearance', [['auto', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']], settings.theme, setTheme),
  segOf('Glass', GLASS, settings.glass, setGlass),
  '-',
  (!ACCESS || ACCESS.admins.includes(myEmail())) && { act: 'team', icon: 'shield', label: 'Team access…', run: openTeam },
  installEvent && { act: 'install', icon: 'mac', label: 'Install as an app', run: async () => { const ev = installEvent; installEvent = null; ev.prompt(); await ev.userChoice.catch(() => {}); } },
  { act: 'backup', icon: 'archive', label: 'Back up all projects', run: () => { const all = (list || []).filter((p) => !p.trashed); if (all.length) zipProjects(all, `TeXTogether-backup-${new Date().toISOString().slice(0, 10)}`); else toast('There are no projects to back up yet.'); } },
  PREVIEW && { act: 'today', icon: 'undo', label: 'Back to today’s design', run: () => { location.href = HOME; } },
  '-', { act: 'logout', icon: 'logout', label: 'Sign out', run: () => signOut(auth) },
], { label: 'Your account', width: isPhone() ? 0 : 250 });

// ---------- Team access: who may create projects ----------
const accessRef = () => doc(db, 'config', 'access');
let ACCESS = null; // null = not set up (open to everyone)
async function loadAccess() {
  try { const d = await getDoc(accessRef()); ACCESS = d.exists() ? d.data() : null; } catch { ACCESS = null; }
  if (!user) return;
  const me = myEmail();
  mayCreate = !ACCESS || ACCESS.open || ACCESS.admins.includes(me) || ACCESS.emails.includes(me) || ACCESS.domains.includes(me.split('@')[1]);
  $('#not-allowed').classList.toggle('hidden', mayCreate);
  $('#btn-new').disabled = !mayCreate;
  $('#btn-new').title = mayCreate ? 'Start a new project' : 'New projects are limited to the team here';
  if (list) render();
}
// a list you type into: Enter adds, × removes, several at once can be pasted
function lineList(root, values, good, keep = '') {
  root.lines = [...values];
  const draw = (focus) => {
    root.innerHTML = `${root.lines.map((v, i) => `<div><span class="grow cut">${esc(v)}</span>${v === keep ? '' : `<button type="button" class="ib" data-i="${i}" title="Remove" aria-label="Remove ${esc(v)}">${ic('x')}</button>`}</div>`).join('')}<div><input type="text" placeholder="${esc(root.dataset.ph)}" aria-label="Add" autocomplete="off" autocapitalize="off" spellcheck="false"></div>`;
    const inp = $('input', root);
    root.take = () => { const add = inp.value.split(/[\s,;]+/).map((x) => x.trim().toLowerCase().replace(/^@/, '')).filter(Boolean), bad = add.filter((x) => !good.test(x)); root.lines = [...new Set([...root.lines, ...add.filter((x) => good.test(x))])]; if (bad.length) toast(`Left out ${bad.join(', ')}`); return add.length; };
    inp.onkeydown = (e) => { if ((e.key === 'Enter' || e.key === ',') && inp.value.trim()) { e.preventDefault(); e.stopPropagation(); root.take(); draw(true); } };
    if (focus) inp.focus();
  };
  root.onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) { root.lines.splice(+b.dataset.i, 1); draw(true); } };
  draw();
}
const DOMAIN = /^[a-z0-9.-]+\.[a-z]{2,}$/, MAIL = /^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/;
function openTeam() {
  const a = ACCESS || { open: true, admins: [myEmail()], domains: [], emails: [] };
  $('#team-open').checked = a.open;
  $('#team-limits').classList.toggle('hidden', a.open);
  lineList($('#team-domains'), a.domains, DOMAIN); lineList($('#team-emails'), a.emails, MAIL); lineList($('#team-admins'), a.admins, MAIL, myEmail());
  $('#team-first').classList.toggle('hidden', !!ACCESS);
  openSheet($('#team-dlg'));
}
$('#team-open').onchange = (e) => $('#team-limits').classList.toggle('hidden', e.target.checked);
$('#team-cancel').onclick = () => $('#team-dlg').close();
$('#team-form').onsubmit = async (ev) => {
  ev.preventDefault();
  ['#team-domains', '#team-emails', '#team-admins'].forEach((s) => $(s).take()); // what was typed but not entered counts too
  const admins = [...new Set([myEmail(), ...$('#team-admins').lines])];
  const data = { open: $('#team-open').checked, admins, domains: $('#team-domains').lines, emails: $('#team-emails').lines, updated: serverTimestamp() };
  try {
    if (ACCESS) await updateDoc(accessRef(), data);
    else { await setDoc(accessRef(), { ...data, admins: [myEmail()] }); if (admins.length > 1) await updateDoc(accessRef(), data); }
    $('#team-dlg').close();
    toast(data.open ? 'Saved. Anyone who signs in can create projects' : 'Saved. Only the people and domains on the list can create projects');
    loadAccess();
  } catch (e) { toast(niceError(e)); }
};
