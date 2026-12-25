// Counts the text sizes, corners and press reactions really in use, so the look stays one family.
//   node night/redesign/values.mjs          the site
//   node night/redesign/values.mjs --mock   the mockups
// From piece 1 on it must end with "one family": every size and corner comes from mock/ui.css.
import { pool, start } from './site.mjs';
const SIZES = [11, 12, 13, 14, 17, 21, 28, 60], EXTRA = [0, 9, 10, 16, 19, 31]; // 0: the word on the phone's Compile button, which shows only its sign. 9 and 10: initials in small avatars. 16: text on a phone. 19: the name in the logo. 31: the title on a phone
const CORNERS = [0, 2, 2.5, 3, 4, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 18, 30]; // the token corners and their inner corners, as in the mockups; capsules (30 or more) are always fine
const S = await start(), sizes = new Map(), corners = new Map();
const panel = (n) => (p) => p.evaluate((x) => window.__t.openPanel(x), n);
const MOCK = process.argv.includes('--mock'); // measures the mockups instead, to see what they use
const LIST = MOCK ? ['', 'pages', 'new', 'menu', 'select', 'empty', 'nomatch'].map((x) => [`mock/projects.html#state=${x}`, 1440]).concat(['ok', 'error', 'compile', 'review', 'history', 'chat', 'search', 'comment', 'share', 'settings', 'menu', 'newfile', 'undo'].map((x) => [`mock/editor.html#state=${x}`, 1440]), ['start', 'email', 'wrong'].map((x) => [`mock/signin.html#state=${x}`, 1440]), [['mock/phone.html', 1800]]) : [['?login', 1440], ['?verify', 1440], ['', 1440], ['', 390], ['?empty', 1440], ['', 1440, (p) => p.click('#btn-new')], ['', 1440, (p) => p.click('#btn-me')], ['#/p/demo', 1440], ['#/p/demo', 390],
  ...['comments', 'review', 'history', 'chat', 'settings', 'search'].map((n) => ['#/p/demo', 1440, panel(n)]), ['#/p/demo', 1440, (p) => p.click('#btn-share')], ['#/p/demo', 1440, (p) => p.click('#btn-symbols')], ['#/p/demo', 1440, (p) => p.click('#btn-fig')]];
const look = () => {
  const out = { s: [], c: [] };
  for (const e of document.querySelectorAll('body *')) {
    if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || e.closest('.cm-content, .cm-gutters, .textLayer, .source, .sheet, #sym-grid, svg, option, .kbrd, .stat')) continue;
    const cs = getComputedStyle(e), name = `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}${typeof e.className === 'string' && e.className ? `.${e.className.trim().split(/\s+/)[0]}` : ''}`;
    if ([...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) || /^(input|textarea|select)$/i.test(e.tagName)) out.s.push([+parseFloat(cs.fontSize).toFixed(1), name]);
    const r = parseFloat(cs.borderTopLeftRadius), h = Math.min(e.offsetWidth, e.offsetHeight);
    if (r && r < 30 && r < h / 2 - 0.5 && (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.boxShadow !== 'none' || parseFloat(cs.borderTopWidth))) out.c.push([+r.toFixed(1), name]);
  }
  return out;
};
await pool(LIST.map(([path, w, f]) => async () => { const p = await S.open(path, w, 900, { touch: w < 500 }); try { await f?.(p); } catch (e) { S.notes.push(`could not open ${path}: ${e.message.split('\n')[0]}`); } await p.waitForTimeout(250); const r = await p.evaluate(look); for (const [m, l] of [[sizes, r.s], [corners, r.c]]) for (const [v, n] of l) { if (!m.has(v)) m.set(v, new Set()); m.get(v).add(n); } await p.context().close(); }));
const rules = await (async () => { const p = await S.open(MOCK ? 'mock/projects.html' : '', 1440, 900), t = await p.evaluate(async () => (await (await fetch(document.querySelector('link[href^="style.css"], link[href="ui.css"]').href)).text())); return { active: (t.match(/:active/g) || []).length, motion: /prefers-reduced-motion/.test(t), more: /prefers-contrast/.test(t) }; })();
const say = (m, good) => [...m].sort((a, b) => a[0] - b[0]).map(([v, n]) => `  ${good(v) ? '    ' : 'ODD '}${String(v).padEnd(5)} ${[...n].slice(0, 5).join(', ')}${n.size > 5 ? ` and ${n.size - 5} more` : ''}`).join('\n');
const okS = (v) => SIZES.includes(v) || EXTRA.includes(v), okC = (v) => CORNERS.includes(v);
console.log(`text sizes: ${sizes.size}\n${say(sizes, okS)}\ncorners: ${corners.size}\n${say(corners, okC)}\npress rules (:active): ${rules.active}; less motion: ${rules.motion}; more contrast: ${rules.more}`);
if (S.notes.length) console.log([...new Set(S.notes)].join('\n'));
const good = [...sizes.keys()].every(okS) && [...corners.keys()].every(okC) && rules.active > 0 && rules.motion && rules.more;
console.log(good ? 'one family' : 'NOT one family yet');
await S.close(); process.exit(good ? 0 : 1);
