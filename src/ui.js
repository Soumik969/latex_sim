// The controls all pages share: messages with Undo, menus, small windows, sheets that ask, naming in place, hints.
import { $, $$, ic, esc, KEY, niceError, isPhone } from './base.js';

const el = (tag, cls, html = '') => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e; };

// ---------- Messages at the bottom ----------
const box = $('#toasts');
function bubble(id, text, action) {
  $(`#${id}`)?.remove();
  const t = el('div', 'toast', `<span>${esc(text)}</span>`);
  t.id = id;
  if (action) {
    const b = el('button', 'btn', esc(action.label));
    b.type = 'button';
    b.onclick = () => { t.remove(); action.run(); };
    t.append(b);
  } else t.onclick = () => t.remove();
  t.classList.toggle('plain', !action);
  box.append(t);
  return t;
}
let toastTimer;
export function toast(text, ms = 4000, action = null) {
  clearTimeout(toastTimer);
  const t = bubble('toast', text, action);
  toastTimer = setTimeout(() => t.remove(), ms);
}
export const hideToast = () => { clearTimeout(toastTimer); $('#toast')?.remove(); };

// Something that is hidden at once and really happens when its message has gone. If the page is closed before that, nothing has happened.
let waiting = null;
export function finishUndo() {
  const w = waiting;
  if (!w) return;
  waiting = null;
  clearTimeout(w.timer);
  $('#toast-undo')?.remove();
  Promise.resolve().then(w.run).catch((e) => { w.show(); toast(niceError(e), 7000); });
}
export function undoable({ text, hide = () => {}, show, run, ms = 8000 }) {
  finishUndo();
  hideToast();
  hide();
  const w = { run, show };
  waiting = w;
  bubble('toast-undo', text, { label: 'Undo', run: () => { if (waiting !== w) return; waiting = null; clearTimeout(w.timer); show(); } });
  w.timer = setTimeout(() => { if (waiting === w) finishUndo(); }, ms);
}
addEventListener('hashchange', finishUndo);

// ---------- Small windows that belong to a button: menus and popovers ----------
export function place(e, r, { align = 'right', gap = 5, margin = 8 } = {}) {
  e.style.maxHeight = '';
  const w = e.offsetWidth, h = e.offsetHeight, below = innerHeight - r.bottom - gap - margin, above = r.top - gap - margin;
  const down = h <= below || below >= above, room = Math.max(140, down ? below : above);
  if (h > room) e.style.maxHeight = `${room}px`;
  const x = align === 'left' ? r.left : align === 'mid' ? r.left + r.width / 2 - w / 2 : r.right - w;
  e.style.left = `${Math.max(margin, Math.min(x, innerWidth - w - margin))}px`;
  e.style.top = `${Math.max(margin, down ? r.bottom + gap : r.top - gap - Math.min(h, room))}px`;
  e.style.setProperty('--from', `${down ? 'top' : 'bottom'} ${align === 'left' ? 'left' : align === 'mid' ? 'center' : 'right'}`);
}
// On a phone menus and windows come up from below over a dimmed page.
// The back gesture closes one thing after the other: each of them is one step in the history of the browser.
const steps = [];
let sheet = null; // closes the page's own sheet (the sidebar on a phone) while that is open
const isUp = (what) => (what === 'side' ? !!sheet : !!(menu || pop || $('dialog[open]')));
function step(what) { if (steps.at(-1) !== what) { steps.push(what); history.pushState({ low: steps.length }, ''); } }
function leave() { // closed in another way: its step goes too
  setTimeout(() => {
    let n = 0;
    while (steps.length && !isUp(steps.at(-1))) { steps.pop(); n++; }
    if (n && history.state?.low === steps.length + n) history.go(-n);
  }, 60);
}
addEventListener('popstate', () => {
  for (const what of steps.splice(history.state?.low || 0).reverse()) {
    if (what === 'side') { const close = sheet; sheet = null; close?.(); } else { closeMenu(); closePop(); $$('dialog[open]').forEach((d) => d.close()); }
  }
});
export function lowSheet(close) { sheet = close; if (close) step('side'); else leave(); }
function veil(close) {
  const v = el('div', 'veil');
  v.onclick = close;
  document.body.append(v);
  step('over');
  return v;
}
export function pullDown(e, close) {
  const grab = $('.grab', e);
  if (!grab) return;
  grab.onpointerdown = (d) => {
    const y0 = d.clientY; let y = 0;
    grab.setPointerCapture(d.pointerId);
    grab.onpointermove = (m) => { y = Math.max(0, m.clientY - y0); e.style.transition = 'none'; e.style.translate = `0 ${y}px`; };
    grab.onpointerup = grab.onpointercancel = () => { grab.onpointermove = null; e.style.transition = ''; e.style.translate = ''; if (y > 70) close(); };
  };
}

let menu = null;
export const menuFor = (anchor) => menu?.anchor === anchor;
export function closeMenu(focus = false) {
  if (!menu) return;
  const m = menu;
  menu = null;
  m.e.remove(); m.veil?.remove();
  m.anchor?.classList.remove('menuopen'); m.anchor?.removeAttribute('aria-expanded');
  m.onClose?.();
  if (focus) m.anchor?.focus({ preventScroll: true });
  leave();
}
/**
 * items: { act, icon | dot, label, key, checked, bad, off (a reason why it is grey), keep (stays open), run }, '-' for a line,
 * { note } or { html, wire }. A function gives a menu that is drawn again after a click with keep.
 */
export function openMenu(anchor, items, { align = 'right', label = 'Menu', at = null, onClose = null, width = 0 } = {}) {
  const again = !at && menuFor(anchor);
  closeMenu(); hideTip();
  if (again) return;
  const e = el('div', 'menu');
  e.setAttribute('role', 'menu'); e.setAttribute('aria-label', label); e.tabIndex = -1;
  if (width) e.style.width = `${width}px`;
  const m = { e, anchor, onClose, list: [] };
  menu = m;
  const draw = () => {
    m.list = (typeof items === 'function' ? items() : items).filter(Boolean);
    e.innerHTML = `<i class="grab"></i>${m.list.map((it, i) => (it === '-' ? '<hr>' : it.note ? `<div class="menu-note">${esc(it.note)}</div>` : it.html ? `<div class="menu-own" data-own="${i}">${it.html}</div>`
      : `<button type="button" role="${it.checked == null ? 'menuitem' : 'menuitemcheckbox'}"${it.checked == null ? '' : ` aria-checked="${!!it.checked}"`} data-n="${i}"${it.act ? ` data-act="${it.act}"` : ''} class="${it.bad ? 'bad' : ''}"${it.off ? ` aria-disabled="true" title="${esc(it.off)}"` : ''}>${it.dot ? `<i class="dot" style="--c:${it.dot}"></i>` : it.icon ? ic(it.icon) : ''}<span class="cut">${esc(it.label)}</span>${it.checked ? ic('check', 'tick') : ''}${it.key ? `<span class="kbd">${esc(KEY(it.key))}</span>` : ''}</button>`)).join('')}`;
    m.list.forEach((it, i) => it.wire?.($(`[data-own="${i}"]`, e)));
  };
  draw();
  (anchor?.closest('dialog[open]') || document.body).append(e);
  anchor?.classList.add('menuopen'); anchor?.setAttribute('aria-expanded', 'true');
  if (isPhone()) { e.classList.add('low'); m.veil = veil(() => closeMenu()); pullDown(e, closeMenu); } else place(e, at ? new DOMRect(at.x, at.y, 0, 0) : anchor.getBoundingClientRect(), { align: at ? 'left' : align });
  e.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-n]');
    if (!b || b.getAttribute('aria-disabled') === 'true') return;
    const it = m.list[+b.dataset.n];
    if (it.keep) { it.run(b); const n = b.dataset.n, key = b.matches(':focus'); draw(); if (key) $(`[data-n="${n}"]`, e)?.focus(); return; }
    closeMenu(true);
    it.run?.(b);
  });
  e.addEventListener('keydown', (ev) => {
    if (ev.target.matches('input')) return;
    const all = $$('[data-n]:not([aria-disabled=true])', e), i = all.indexOf(document.activeElement);
    const to = { ArrowDown: i + 1, ArrowUp: i < 0 ? all.length - 1 : i - 1, Home: 0, End: all.length - 1 }[ev.key];
    if (to != null) { ev.preventDefault(); all.at(to % all.length)?.focus(); }
    else if (ev.key === 'Tab') { ev.preventDefault(); closeMenu(true); }
    else if (ev.key.length === 1 && /\S/.test(ev.key) && !ev.ctrlKey && !ev.metaKey) [...all.slice(i + 1), ...all].find((b) => b.textContent.trim().toLowerCase().startsWith(ev.key.toLowerCase()))?.focus();
    ev.stopPropagation();
  });
  if (anchor?.matches(':focus-visible') && !at) $('[data-n]', e)?.focus(); else e.focus({ preventScroll: true });
}

let pop = null;
export const popOpen = (e) => pop?.e === e;
export function closePop(focus = false) {
  if (!pop) return;
  const p = pop;
  pop = null;
  p.e.classList.add('hidden'); p.e.classList.remove('low'); p.veil?.remove(); p.watch?.disconnect();
  p.anchor?.classList?.remove('menuopen'); p.anchor?.removeAttribute?.('aria-expanded');
  p.onClose?.();
  if (focus) { if (p.back) p.back(); else p.anchor?.focus?.({ preventScroll: true }); }
  leave();
}
export function placePop() {
  if (!pop || pop.e.classList.contains('low')) return;
  const r = pop.rect ? pop.rect() : pop.anchor.getBoundingClientRect();
  if (!r) return closePop();
  place(pop.e, r, { align: pop.align, gap: pop.gap });
}
/** Shows a small window of the page (an element with class pop) at a button, or at the place rect() gives. Pressing the button again closes it. */
export function openPop(e, anchor, { align = 'right', gap = 7, rect = null, focus = null, back = null, onClose = null } = {}) {
  if (pop?.e === e && !rect) { closePop(true); return false; }
  closePop(); closeMenu(); hideTip();
  pop = { e, anchor, align, gap, rect, back, onClose }; // back: puts the focus somewhere else than on the button afterwards
  if (!$('.grab', e)) e.insertAdjacentHTML('afterbegin', '<i class="grab"></i>');
  e.classList.remove('hidden');
  anchor?.classList?.add('menuopen'); anchor?.setAttribute?.('aria-expanded', 'true');
  if (isPhone()) { e.classList.add('low'); pop.veil = veil(() => closePop()); pullDown(e, closePop); } else { placePop(); pop.watch = new ResizeObserver(placePop); pop.watch.observe(e); }
  const f = focus && $(focus, e);
  if (f && !(isPhone() && f.matches('input, textarea'))) f.focus({ preventScroll: true }); else { e.tabIndex = -1; e.focus({ preventScroll: true }); }
  return true;
}
document.addEventListener('pointerdown', (ev) => {
  const t = ev.target;
  if (menu && !menu.e.contains(t) && !menu.anchor?.contains(t)) closeMenu();
  if (pop && !pop.e.contains(t) && !pop.anchor?.contains?.(t) && !t.closest?.('.menu, .veil, #toasts, #tip, dialog')) closePop();
}, true);
document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Escape') return;
  if (menu) { ev.preventDefault(); ev.stopPropagation(); closeMenu(true); }
  else if (pop && !$('dialog[open]')) { ev.preventDefault(); ev.stopPropagation(); closePop(true); }
}, true);
addEventListener('resize', () => { closeMenu(); placePop(); });
addEventListener('hashchange', () => { closeMenu(); closePop(); });
document.addEventListener('scroll', (ev) => { if (menu && !menu.e.contains(ev.target)) closeMenu(); if (pop && !pop.e.contains(ev.target)) placePop(); }, true);

// ---------- Sheets ----------
let pressed = null;
document.addEventListener('pointerdown', (ev) => { pressed = ev.target; }, true);
document.addEventListener('click', (ev) => { if (ev.target.matches?.('dialog.sheet') && pressed === ev.target) ev.target.close('cancel'); }); // a click beside the sheet
export function openSheet(d, { focus = null, onClose = null } = {}) {
  closeMenu(); closePop(); hideTip();
  if (d.open) return;
  if (!$('.grab', d)) d.insertAdjacentHTML('afterbegin', '<i class="grab"></i>');
  d.showModal();
  if (isPhone()) { step('over'); pullDown(d, () => d.close('cancel')); }
  d.addEventListener('close', () => { onClose?.(d.returnValue); leave(); }, { once: true });
  const f = focus && $(focus, d);
  if (f && !(isPhone() && f.matches('input, textarea'))) f.focus(); else { d.tabIndex = -1; d.focus(); }
}
/** Asks before something that cannot be taken back. field: { label, value, match, type } shows a line to type in. Gives false, true, the text, or 'also'. */
export function ask({ title, text = '', action, bad = false, field = null, also = null, cancel = 'Cancel' }) {
  return new Promise((done) => {
    const d = el('dialog', 'sheet ask', `<form method="dialog"><h2 id="ask-title">${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}
      ${field ? `<label class="ask-f">${field.label ? `<span>${esc(field.label)}</span>` : ''}<input class="fld" value="${esc(field.value || '')}" autocomplete="off" spellcheck="false" maxlength="200"></label>` : ''}
      <div class="ends"><button type="button" class="btn" data-v="cancel">${esc(cancel)}</button>${also ? `<button type="button" class="btn" data-v="also">${esc(also)}</button>` : ''}<button type="submit" class="btn ${bad ? 'bad' : 'go'}" data-v="go">${esc(action)}</button></div></form>`);
    d.setAttribute('aria-labelledby', 'ask-title');
    document.body.append(d);
    const inp = $('input', d), go = $('[data-v=go]', d);
    let out = false;
    const ready = () => { if (inp) go.disabled = field.match ? inp.value.trim() !== field.match.trim() : !inp.value.trim(); };
    ready();
    inp?.addEventListener('input', ready);
    $('form', d).onsubmit = (ev) => { ev.preventDefault(); if (go.disabled) return; out = inp ? inp.value.trim() : true; d.close(); };
    $$('button[type=button]', d).forEach((b) => { b.onclick = () => { out = b.dataset.v === 'also' ? 'also' : false; d.close(); }; });
    openSheet(d, { onClose: () => { d.remove(); done(out); } });
    if (inp) { inp.focus(); inp.select(); } else (bad ? $('[data-v=cancel]', d) : go).focus();
  });
}

// ---------- Naming something where it stands ----------
let naming = null;
export const isNaming = (root = document) => !!naming && root.contains(naming.box);
export const endNaming = () => naming?.end(false);
/** Puts a field over the name in target. check(text) gives nothing when it is fine, a sentence, or { text, fix } with a name that works. */
export function nameInPlace(target, { value, stem = false, check = null, save, done = null, label = 'Name', place: ph = '' }) {
  endNaming();
  hideTip();
  const b = el('span', 'np'), inp = document.createElement('input');
  Object.assign(inp, { type: 'text', value, className: 'np-in', spellcheck: false, autocomplete: 'off', maxLength: 200, placeholder: ph });
  inp.setAttribute('aria-label', label);
  b.append(inp);
  target.classList.add('np-off');
  target.after(b);
  let err = null;
  const me = { box: b, end: null };
  naming = me;
  const say = (why) => {
    err?.remove();
    if (!why) { inp.removeAttribute('aria-invalid'); return; }
    const { text, fix } = typeof why === 'string' ? { text: why } : why;
    inp.setAttribute('aria-invalid', 'true');
    err = el('div', 'np-err', `${ic('err')}<span>${esc(text)}</span>${fix ? `<button type="button" class="btn">Use ${esc(fix)}</button>` : ''}`);
    err.setAttribute('role', 'alert');
    document.body.append(err);
    const r = inp.getBoundingClientRect();
    err.style.left = `${Math.max(8, Math.min(r.left, innerWidth - err.offsetWidth - 8))}px`;
    err.style.top = `${r.bottom + 6 + err.offsetHeight > innerHeight ? r.top - err.offsetHeight - 6 : r.bottom + 6}px`;
    err.onpointerdown = (e) => e.preventDefault(); // keep the field focused
    const f = $('button', err);
    if (f) f.onclick = () => { inp.value = fix; me.end(true); };
  };
  me.end = (keep, left = false) => {
    if (naming !== me) return;
    const v = inp.value.trim(), changed = keep && v && v !== value, why = changed && check?.(v);
    if (why && !left) { say(why); return; }
    naming = null;
    err?.remove();
    b.remove();
    target.classList.remove('np-off');
    if (why) toast(typeof why === 'string' ? why : why.text, 6000);
    else if (changed) Promise.resolve().then(() => save(v)).catch((e) => toast(niceError(e), 7000));
    done?.(changed && !why ? v : null);
  };
  inp.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); me.end(true); }
    if (e.key === 'Escape') { e.preventDefault(); me.end(false); }
  });
  inp.addEventListener('input', () => say(null));
  inp.addEventListener('blur', () => setTimeout(() => { if (naming === me && document.activeElement !== inp && document.hasFocus()) me.end(true, true); }, 0));
  for (const n of ['click', 'dblclick', 'pointerdown', 'mousedown']) b.addEventListener(n, (e) => e.stopPropagation());
  inp.focus({ preventScroll: false });
  const slash = value.lastIndexOf('/') + 1, dot = value.lastIndexOf('.');
  if (stem && dot > slash) inp.setSelectionRange(slash, dot); else inp.setSelectionRange(slash, value.length);
  return inp;
}

// ---------- Hints ----------
const tip = $('#tip');
let tipTimer, tipFor = null, tipGone = 0;
export function hideTip() {
  clearTimeout(tipTimer);
  if (!tip.classList.contains('hidden')) { tip.classList.add('hidden'); tipGone = performance.now(); }
  tipFor = null;
}
function showTip(t) {
  if (!t.isConnected || !t.dataset.tip || t.classList.contains('menuopen')) return;
  const m = t.dataset.tip.match(/^([\s\S]*?)\s*\(((?:Ctrl|Alt|Shift|F\d|Esc|Del)[^)]*)\)$/);
  tip.innerHTML = m ? `<span>${esc(m[1])}</span><span class="kbd">${esc(KEY(m[2]))}</span>` : `<span>${esc(t.dataset.tip)}</span>`;
  const host = t.closest('dialog[open]') || document.body;
  if (tip.parentElement !== host) host.append(tip);
  tip.classList.remove('hidden');
  const r = t.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, under = r.bottom + 7 + h < innerHeight - 4;
  tip.style.left = `${Math.max(6, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 6))}px`;
  tip.style.top = `${under ? r.bottom + 7 : r.top - h - 7}px`;
}
function hint(t, wait) {
  if (t === tipFor) return;
  hideTip();
  if (!t) return;
  if (t.hasAttribute('title')) { // the browser's own slow label must not come as well
    t.dataset.tip = t.getAttribute('title');
    if (!t.textContent.trim() && !t.hasAttribute('aria-label')) t.setAttribute('aria-label', t.dataset.tip.replace(/\s*\([^)]*\)$/, ''));
    t.removeAttribute('title');
  }
  tipFor = t;
  tipTimer = setTimeout(() => showTip(t), wait);
}
document.addEventListener('pointerover', (e) => {
  if (e.pointerType === 'touch') return;
  hint(e.target.closest?.('[title], [data-tip]') || null, performance.now() - tipGone < 350 ? 0 : 500);
});
document.addEventListener('focusin', (e) => { if (e.target.matches?.('button:focus-visible, a:focus-visible')) hint(e.target.closest('[title], [data-tip]'), 600); });
for (const n of ['pointerdown', 'keydown', 'wheel', 'blur']) addEventListener(n, hideTip, { capture: true, passive: true });
document.addEventListener('pointerleave', hideTip);

// ---------- Arrow keys inside a list, with one stop for Tab ----------
/** Keeps one item of the list reachable with Tab. Call it after drawing the list. */
export function oneStop(root, sel, current = null) {
  const all = $$(sel, root), on = current || all.find((x) => x === document.activeElement) || all.find((x) => x.tabIndex === 0) || all[0];
  all.forEach((x) => { x.tabIndex = x === on ? 0 : -1; });
}
export function moveIn(root, sel, e, { across = false } = {}) {
  const keys = across ? { ArrowRight: 1, ArrowLeft: -1 } : { ArrowDown: 1, ArrowUp: -1 };
  if (!(e.key in keys) && e.key !== 'Home' && e.key !== 'End') return null;
  const all = $$(sel, root).filter((x) => x.offsetParent), i = all.indexOf(document.activeElement.closest(sel));
  if (!all.length) return null;
  const to = e.key === 'Home' ? all[0] : e.key === 'End' ? all.at(-1) : all[Math.max(0, Math.min(all.length - 1, i + keys[e.key]))];
  e.preventDefault();
  oneStop(root, sel, to);
  to.focus();
  return to;
}
