// Covers to glide through: the one in the middle faces you, the others turn away to both sides, each with its reflection on the desk.
// Swipe, drag, scroll or use the arrow keys. Taken over from the owner's notes app, with pages instead of notebooks.
const NEAR = 8; // so many to each side are drawn, however many projects there are
const A4 = 1 / Math.SQRT2;
/** face(d): the element of a cover. The callbacks get the item: open, menu (at a place), middle (another one stands in front), rested (it came to rest). */
export function glide({ rail, face, open, menu, middle, rested }) {
  let docs = [], items = [], at = -1, raf = 0, slot = 0, pad = 0, half = 0, H = 0, shown = [0, -1], pulled = 0, goal = -1, still = 0;
  const calm = matchMedia('(prefers-reduced-motion: reduce)'), clamp = (i) => Math.max(0, Math.min(docs.length - 1, i));
  const slide = (i, now) => {
    const to = pad + (i + 0.5) * slot - half, quick = now || calm.matches;
    if (!quick && Math.abs(i - at) > 14) rail.scrollTo({ left: to - Math.sign(i - at) * 9 * slot, behavior: 'instant' }); // from far away only the last stretch glides
    rail.scrollTo({ left: to, behavior: quick ? 'instant' : 'smooth' });
  };
  const step = (n) => { goal = clamp((goal < 0 ? at : goal) + n); slide(goal); };
  // sizes are read once, and again only when the window changes: reading them while the covers turn would make every step slow
  const measure = () => { const s = parseFloat(getComputedStyle(rail).scrollPaddingLeft) || 0; slot = items[0].offsetWidth; pad = items[0].offsetLeft; H = items[0].offsetHeight; half = s + (rail.clientWidth - s) / 2; };
  /** A page keeps its shape: portrait pages are as high as the desk allows, slides are wider and lower. All stand on the same line. */
  const shape = (turn, ratio = A4) => { const W = H * A4, w = ratio > 1 ? W * 1.28 : Math.min(W, H * ratio); turn.style.width = `${w}px`; turn.style.height = `${w / ratio}px`; turn.style.left = `${(slot - w) / 2}px`; turn.style.setProperty('--th', `${w / ratio}px`); };
  function fill(b, d) {
    const turn = document.createElement('span'), mirror = document.createElement('span');
    turn.className = 'turn'; mirror.className = 'mirror'; mirror.setAttribute('aria-hidden', 'true');
    const f = face(d); turn.append(f); mirror.append(f.cloneNode(true)); turn.append(mirror); b.replaceChildren(turn); b.t = '';
    const img = f.querySelector('img'), fit = () => { d.ratio = img.naturalWidth / img.naturalHeight || A4; shape(turn, d.ratio); };
    shape(turn, d.ratio);
    if (img) { if (img.complete && img.naturalWidth) fit(); else img.onload = fit; }
  }
  // the button itself never moves, because the browser takes the resting places from it: only what is inside turns
  function pose() {
    raf = 0;
    if (!slot || !docs.length) return;
    const mid = (rail.scrollLeft + half - pad) / slot - 0.5, best = clamp(Math.round(mid)), a0 = clamp(best - NEAR), a1 = clamp(best + NEAR), W = H * A4;
    for (let i = shown[0]; i <= shown[1]; i++) if ((i < a0 || i > a1) && items[i]) { items[i].classList.remove('near'); items[i].replaceChildren(); }
    for (let i = a0; i <= a1; i++) {
      const b = items[i], n = i - mid, a = Math.min(1, Math.abs(n)), s = Math.sign(n), far = Math.max(0, Math.abs(n) - 1);
      if (!b.firstChild) fill(b, docs[i]);
      b.classList.add('near');
      const t = `translateX(${(s * a * W * 0.36 + s * far * W * 0.05).toFixed(1)}px) translateZ(${(-W * (0.5 * a + 0.12 * far)).toFixed(1)}px) rotateY(${(-s * a * 44).toFixed(1)}deg)`, z = 50 - Math.round(Math.abs(n) * 5);
      if (b.t !== t) b.firstChild.style.transform = b.t = t;
      if (b.z !== z) b.style.zIndex = b.z = z;
    }
    shown = [a0, a1];
    if (best !== at) { items[at]?.classList.remove('mid'); at = best; items[at].classList.add('mid'); middle(docs[at]); }
  }
  const rest = () => { goal = -1; pulled = 0; if (docs[at]) rested(near()); };
  /** The items from the middle outwards. */
  const near = () => { const l = []; for (let n = 0; n <= NEAR; n++) for (const i of n ? [at - n, at + n] : [at]) if (docs[i]) l.push(docs[i]); return l; };
  rail.addEventListener('scroll', () => { raf ||= requestAnimationFrame(pose); clearTimeout(still); still = setTimeout(rest, 160); }, { passive: true });
  rail.addEventListener('click', (e) => { const i = items.indexOf(e.target.closest('button')); if (i < 0) return; if (i === at) open(docs[i]); else { goal = i; slide(i); } });
  rail.addEventListener('contextmenu', (e) => { const i = items.indexOf(e.target.closest('button')); if (i < 0) return; e.preventDefault(); menu(docs[i], { x: e.clientX, y: e.clientY }); });
  rail.addEventListener('keydown', (e) => {
    const n = { ArrowRight: 1, ArrowLeft: -1, PageDown: 5, PageUp: -5, Home: -1e6, End: 1e6 }[e.key];
    if (n) { e.preventDefault(); step(n); } else if (e.key === 'Enter' && docs[at]) { e.preventDefault(); open(docs[at]); }
  });
  // one notch of a wheel is one cover; the small steps of a touchpad are added up; one that moves sideways does it by itself
  rail.addEventListener('wheel', (e) => {
    if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault();
    if (e.deltaMode || Math.abs(e.deltaY) >= 50) { pulled = 0; step(Math.sign(e.deltaY)); return; }
    pulled += e.deltaY;
    const n = Math.trunc(pulled / 60);
    if (n) { pulled -= n * 60; step(Math.max(-3, Math.min(3, n))); }
  }, { passive: false });
  // a mouse takes hold and pulls; fingers scroll by themselves
  rail.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button) return;
    const x = e.clientX, from = rail.scrollLeft;
    let moved = false, speed = 0, was = x;
    const move = (v) => { const d = v.clientX - x; if (!moved && Math.abs(d) < 6) return; moved = true; rail.classList.add('pull'); speed = speed * 0.6 + (v.clientX - was) * 0.4; was = v.clientX; rail.scrollLeft = from - d; };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      if (!moved) return;
      const eat = (c) => { c.stopPropagation(); c.preventDefault(); };
      rail.addEventListener('click', eat, true); setTimeout(() => rail.removeEventListener('click', eat, true), 60);
      slide(clamp(Math.round((rail.scrollLeft + half - pad - speed * 9) / slot - 0.5)));
      setTimeout(() => rail.classList.remove('pull'), 420);
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  });
  // the place is kept when the window changes
  new ResizeObserver(() => { if (!rail.clientWidth || !docs.length) return; measure(); items.forEach((b, i) => { if (b.firstChild) shape(b.firstChild, docs[i].ratio); }); slide(Math.max(0, at), true); pose(); }).observe(rail);
  return {
    /** Shows these items ({ id, name, sig }). Who stands in the middle stays there; `first` comes to the middle the first time. */
    update(next, first) {
      const keep = docs[at]?.id, same = next.length === docs.length && next.every((d, i) => d.id === docs[i].id), old = new Map(docs.map((d) => [d.id, d]));
      next.forEach((d) => { const o = old.get(d.id); if (o) d.ratio = o.ratio; });
      const before = docs; docs = next;
      if (same) items.forEach((b, i) => { if (before[i].name !== next[i].name) b.setAttribute('aria-label', next[i].name); if (b.firstChild && before[i].sig !== next[i].sig) b.replaceChildren(); });
      else {
        items = next.map((d) => { const b = document.createElement('button'); b.type = 'button'; b.tabIndex = -1; b.setAttribute('aria-label', d.name); return b; });
        rail.replaceChildren(...items); shown = [0, -1]; at = -1; goal = -1;
        if (!rail.clientWidth) return;
        measure(); slide(Math.max(0, next.findIndex((d) => d.id === (next.some((x) => x.id === keep) ? keep : first))), true);
      }
      if (rail.clientWidth) { if (!slot) measure(); pose(); if (same && docs[at]) middle(docs[at]); clearTimeout(still); still = setTimeout(rest, 260); }
    },
    goTo: (id) => { const i = docs.findIndex((d) => d.id === id); if (i >= 0) { goal = i; slide(i); } },
    now: () => docs[at], near, faceOf: (id) => items[docs.findIndex((d) => d.id === id)]?.firstChild,
  };
}
/** The newest in the middle, older ones to both sides. */
export const around = (l) => { const o = []; l.forEach((d, i) => (i % 2 ? o.unshift(d) : o.push(d))); return o; };
