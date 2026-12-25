// Finds text that is too weak: under 4.5 to 1 (3 to 1 for large text), in light and dark, on the main screens.
//   node night/redesign/contrast.mjs
// Line numbers, symbols and the PDF are left out. Add a screen to LIST when a piece makes a new one.
import { pool, start } from './site.mjs';
const S = await start(), hits = new Map();
const panel = (n) => (p) => p.evaluate((x) => window.__t.openPanel(x), n);
const LIST = [['?login', 1440], ['?verify', 1440], ['', 1440], ['', 390], ['?empty', 1440], ['', 1440, async (p) => { const r = p.locator('.proj-card').first(); await r.hover(); await r.locator('[data-menu]').click(); }], ['', 1440, (p) => p.click('#btn-new')], ['#/p/demo', 1440], ['#/p/demo', 390],
  ...['comments', 'review', 'history', 'chat', 'settings', 'search'].map((n) => ['#/p/demo', 1440, panel(n)]), ['#/p/demo', 1440, (p) => p.click('#btn-share')], ['#/p/demo', 1440, (p) => p.click('#btn-symbols')]];
const weak = () => {
  const P = (c) => { const m = (c.match(/[\d.]+/g) || [0, 0, 0, 0]).map(Number); return /^color\(srgb/.test(c) ? [m[0] * 255, m[1] * 255, m[2] * 255, m[3] ?? 1] : [m[0], m[1], m[2], m[3] ?? 1]; };
  const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const L = (c) => { const g = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * g(c[0]) + 0.7152 * g(c[1]) + 0.0722 * g(c[2]); };
  const out = [];
  for (const e of document.querySelectorAll('body *')) {
    if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || ![...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) continue;
    if (e.closest('.cm-gutters, .textLayer, .sheet, .source, [disabled], option')) continue;
    const st = []; for (let x = e; x; x = x.parentElement) { const c = P(getComputedStyle(x).backgroundColor); if (c[3] > 0) st.push(c); if (c[3] === 1) break; }
    let bg = st.length && st.at(-1)[3] === 1 ? st.pop() : [255, 255, 255, 1]; for (const c of st.reverse()) bg = over(c, bg);
    const cs = getComputedStyle(e), x = L(over(P(cs.color), bg)), y = L(bg), r = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05), px = parseFloat(cs.fontSize);
    if (r < (px >= 24 || (px >= 18.6 && +cs.fontWeight >= 700) ? 3 : 4.5)) out.push([`${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}${e.className && typeof e.className === 'string' ? `.${e.className.trim().split(/\s+/)[0]}` : ''} "${e.textContent.trim().slice(0, 24)}"`, +r.toFixed(2)]);
  }
  return out;
};
await pool([false, true].flatMap((dark) => LIST.map(([path, w, f]) => async () => { const p = await S.open(path, w, 900, { dark, touch: w < 500 }); try { await f?.(p); } catch (e) { hits.set(`could not open ${path} (${e.message.split('\n')[0].slice(0, 60)})`, 0); } await p.waitForTimeout(250); for (const [k, v] of await p.evaluate(weak)) hits.set(`${dark ? 'dark ' : 'light'} ${k}`, v); await p.context().close(); })));
console.log(hits.size ? `${hits.size} places are too weak:\n${[...hits].sort((x, y) => x[1] - y[1]).map(([k, v]) => `  ${String(v).padEnd(5)} ${k}`).join('\n')}` : `all text is strong enough (${LIST.length * 2} screens)`);
if (S.notes.length) console.log([...new Set(S.notes)].join('\n'));
await S.close(); process.exit(hits.size ? 1 : 0);
