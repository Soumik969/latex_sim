// What this browser remembers (theme, pane widths, open tabs, ...). Always use this, never localStorage directly.
// The preview of the new design has the same address as today's site and so shares its memory. The preview reads what
// is there, but keeps its own changes under "next-", so trying the new design cannot change today's site.
export const PREVIEW = typeof location !== 'undefined' && /\/next\/(index\.html)?$/.test(location.pathname);
/** The address people should be sent to: today's site, also from inside the preview. */
export const HOME = typeof location === 'undefined' ? '' : location.origin + location.pathname.replace(/next\/(index\.html)?$/, '');

const GONE = '\u0000gone';
export const store = PREVIEW ? {
  getItem: (k) => { const v = localStorage.getItem(`next-${k}`) ?? localStorage.getItem(k); return v === GONE ? null : v; },
  setItem: (k, v) => localStorage.setItem(`next-${k}`, v),
  removeItem: (k) => localStorage.setItem(`next-${k}`, GONE),
} : {
  getItem: (k) => localStorage.getItem(k),
  setItem: (k, v) => localStorage.setItem(k, v),
  removeItem: (k) => localStorage.removeItem(k),
};
