// "Send to TeXTogether" from the owner's notes app: a small stand-in for that app on http://localhost:4880 opens this site and hands things over.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { open, ok, until, done, B } from './kit.mjs';
const PDF = readFileSync(new URL('../redesign/sample.pdf', import.meta.url)), PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const APP = `<script>
  const bytes = async (f) => (f.b64 ? Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0)).buffer : f.text != null ? new TextEncoder().encode(f.text).buffer : f.size ? new Uint8Array(f.size).fill(37).buffer : (await fetch('/a.pdf')).arrayBuffer());
  window.go = async (url, m, unasked) => { const msg = { ...m }; if (m.files) { msg.files = []; for (const f of m.files) msg.files.push({ name: f.name, type: f.type, data: f.bad ? 'no bytes' : await bytes(f) }); }
    window.seen = []; const to = new URL(url).origin; let sent = 0; const w = window.open(url);
    addEventListener('message', (e) => { seen.push({ origin: e.origin, ...e.data }); if (e.data.ready && !sent++) w.postMessage(msg, to); }); if (unasked) setInterval(() => w.postMessage(msg, to), 200); };
</script>notes`;
const servers = [4880, 4881].map((port) => http.createServer((q, r) => { const pdf = q.url === '/a.pdf'; r.writeHead(200, { 'content-type': pdf ? 'application/pdf' : 'text/html' }); r.end(pdf ? PDF : APP); }).listen(port, '127.0.0.1'));
const first = await open(''), c = first.context();
await first.evaluate(() => localStorage.setItem('tt-recent', JSON.stringify(['p6', 'demo']))); // opened before: the letter, then the paper
async function send(m, { path = '#from-notes', port = 4880, unasked = false, w = 1440, h = 900 } = {}) {
  const s = await c.newPage(); await s.goto(`http://localhost:${port}/`);
  const [p] = await Promise.all([s.waitForEvent('popup'), s.evaluate(([u, x, y]) => window.go(u, x, y), [B + path, m, unasked])]);
  p.setDefaultTimeout(6000); await p.setViewportSize({ width: w, height: h }); p.on('pageerror', (e) => ok('no error on the page', false, e.message)); p.on('dialog', (d) => { ok('no browser box', false, d.message()); d.dismiss(); });
  return { p, s, seen: () => s.evaluate(() => window.seen) };
}
const FIG = { texfig: 1, name: 'Quantum mechanics, page 3', files: [{ name: 'quantum mechanics 3.pdf', type: 'application/pdf' }, { name: 'quantum mechanics 3.png', type: 'image/png', b64: PNG }], tex: '' };
const sheet = (p) => until(async () => await p.isVisible('#got-dlg') && await p.isEnabled('#got-pid')), wrote = (p) => p.evaluate(() => [...(window.__b || []), ...(window.__s || [])].filter(([k]) => /\/files\/[^/]+$/.test(k)).map(([k, d]) => [k.split('/')[1], d.name]));
const text = (p) => p.evaluate(() => window.__t.P().view.state.doc.toString()), put = (p, at) => p.evaluate((x) => { const v = window.__t.P().view, i = v.state.doc.toString().indexOf(x); v.dispatch({ selection: { anchor: i } }); v.focus(); }, at);
const into = async (p, id) => { await p.selectOption('#got-pid', id); await p.click('#got-go'); await until(() => p.evaluate(() => /#\/p\//.test(location.hash) && !!window.__t?.P?.()?.view), 15000); await p.waitForTimeout(350); };

// a figure
let { p, seen } = await send(FIG); ok('it asks, and what came is shown', await sheet(p) && await p.innerText('#got-name') === 'Quantum mechanics, page 3' && await until(() => p.locator('#got-show img').count()));
let l = await seen(); ok('ready goes out until something comes, then got', l[0].ready === true && l[0].origin === 'http://127.0.0.1:8080' && l.at(-1).got === true, l);
ok('the hash is gone', !p.url().includes('#from-notes'), p.url()); ok('nothing is written by itself', !(await wrote(p)).length);
const opts = await p.locator('#got-pid option').allTextContents(); ok('the project opened last comes first, projects one may only read are missing', opts[0] === 'Travel grant letter' && opts[1].startsWith('Thermal') && opts.at(-1) === 'A new project' && !opts.some((x) => /Response|Old poster/.test(x)), opts);
await into(p, 'demo'); ok('the PDF is stored in figures/, with a clean name', JSON.stringify(await wrote(p)) === '[["demo","figures/quantum-mechanics-3.pdf"]]', await wrote(p));
ok('a small bar says what to do', await p.isVisible('#put-bar') && /where the figure belongs/.test(await p.innerText('#put-bar')));
await put(p, '\\documentclass'); await p.click('#put-bar .btn'); ok('not above \\begin{document}', /below/.test(await p.innerText('#toast')) && !await p.isVisible('#ins-dlg'));
await put(p, '\\section{Results}'); await p.click('#put-bar .btn'); ok('Insert opens the figure window with it', await p.isVisible('#ins-dlg') && await p.inputValue('#fig-pick') === 'figures/quantum-mechanics-3.pdf'); await p.click('#ins-cancel'); ok('Cancel there: the bar stays', await p.isVisible('#put-bar'));
await p.click('#put-bar .btn'); await p.fill('#ins-caption', 'From my notes'); await p.click('#ins-form .go'); let t = await text(p); ok('\\includegraphics stands at the cursor, the bar is gone', /\\includegraphics\[[^\]]*\]\{figures\/quantum-mechanics-3\.pdf\}[\s\S]*From my notes[\s\S]*\\section\{Results\}/.test(t) && !await p.isVisible('#put-bar'));
// an equation, between lines and inside maths
({ p } = await send({ texfig: 1, name: 'Page 7', files: [], tex: '\\hat H\\psi = E\\psi' })); await sheet(p); ok('an equation is shown typeset', await until(() => p.locator('#got-show .katex').count())); await into(p, 'demo');
await put(p, '\\section{Conclusion}'); await p.click('#put-bar .btn'); ok('it gets its own lines', (await text(p)).includes('\\begin{equation}\n  \\hat H\\psi = E\\psi\n\\end{equation}\n\\section{Conclusion}'));
// a typed text: a part, and a whole document
({ p } = await send({ texfig: 1, name: 'Lecture 4', files: [{ name: 'Lecture 4.tex', type: 'text/x-tex', text: 'Some words.\n' }], tex: '' })); await sheet(p); await into(p, 'demo'); await put(p, '\\section{Conclusion}'); await p.click('#put-bar .btn'); ok('a part comes in with \\input', (await text(p)).includes('\\input{Lecture-4}\n\\section{Conclusion}') && (await wrote(p)).some(([, n]) => n === 'Lecture-4.tex'));
({ p } = await send({ texfig: 1, name: 'My essay', files: [{ name: 'essay.tex', type: 'text/x-tex', text: '\\documentclass{article}\n\\begin{document}\nHello\n\\end{document}\n' }], tex: '' })); await sheet(p); await into(p, '+'); ok('a whole document becomes a project of its own', /Hello/.test(await text(p)) && await p.innerText('#proj-name') === 'My essay' && !await p.isVisible('#put-bar'), await p.innerText('#proj-name'));
// a name that is taken
({ p } = await send({ texfig: 1, name: 'Stability', files: [{ name: 'stability.png', type: 'image/png', b64: PNG }], tex: '' })); await sheet(p); await p.selectOption('#got-pid', 'demo'); await p.click('#got-go'); ok('a name that is taken: it asks', await until(() => p.isVisible('.sheet.ask[open]')) && /already in this project/.test(await p.innerText('.sheet.ask[open]'))); await p.click('.sheet.ask[open] [data-v=also]'); ok('keep both', await until(async () => (await wrote(p)).some(([, n]) => n === 'figures/stability-2.png')), await wrote(p));
// cancel
({ p } = await send(FIG)); await sheet(p); await p.click('#got-no'); ok('Cancel adds nothing and can be taken back', await until(async () => /Nothing was added/.test(await p.innerText('#toast'))) && !(await wrote(p)).length); await p.click('#toast .btn'); ok('shown again', await sheet(p));
// signing in first, also when that loads the page again
({ p } = await send(FIG, { path: '?login#from-notes' })); ok('not signed in: the page says that something waits', await until(async () => /Your notes sent “Quantum mechanics, page 3”/.test(await p.innerText('#login-sent'))));
await p.reload(); ok('still there after loading the page again', await until(async () => /Quantum mechanics/.test(await p.innerText('#login-sent')))); await p.click('#btn-google'); ok('it goes on after signing in', await sheet(p) && await until(() => p.locator('#got-show img').count()));
const tab = await open('', { context: c }); ok('another tab knows nothing of it', !await tab.isVisible('#got-dlg'));
// others, and rubbish
const bad = await send(FIG, { port: 4881, unasked: true }); await bad.p.waitForTimeout(1500); ok('another address is not heard and gets no answer', !await bad.p.locator('#got-dlg').count() && !(await bad.seen()).length, await bad.seen());
for (const [what, m] of [['a program', { ...FIG, files: [{ name: 'a.exe', type: 'application/pdf', text: 'MZ rubbish' }] }], ['no bytes', { ...FIG, files: [{ name: 'a.pdf', type: 'application/pdf', bad: 1 }] }], ['too much', { ...FIG, files: [{ name: 'a.pdf', size: 21 * 1048576 }] }], ['nothing at all', { texfig: 1, files: [], tex: ' ' }]]) { const r = await send(m); ok(`refused: ${what}`, await until(async () => (await r.seen()).at(-1)?.got === false) && !await r.p.locator('#got-dlg').count(), await r.seen()); await r.p.close(); }
({ p } = await send({ ...FIG, name: '<img src=x onerror="window.__hit=1"><b>x</b>', files: [{ name: '../../<b>evil</b>.pdf', type: 'text/html' }] })); await sheet(p); ok('a name is only text', /^<img/.test(await p.innerText('#got-name')) && !await p.evaluate(() => window.__hit)); await into(p, 'demo'); ok('and a file name is clean', (await wrote(p)).every(([, n]) => /^figures\/[A-Za-z0-9_-]+\.pdf$/.test(n)), await wrote(p));
// nobody is there, and a phone
const alone = await open('#from-notes', { context: c }); ok('opened by hand: an ordinary page', !alone.url().includes('from-notes') && await alone.isVisible('#view-dash') && !await alone.locator('#got-dlg').count(), alone.url());
({ p } = await send(FIG, { w: 390, h: 844 })); await sheet(p); await p.waitForTimeout(350); await p.selectOption('#got-pid', 'p5'); const cut = await p.evaluate(() => { const r = document.querySelector('#got-pid').getBoundingClientRect(), g = document.querySelector('#got-dlg .grp').getBoundingClientRect(); return [Math.round(r.right), Math.round(g.right), getComputedStyle(document.querySelector('#got-pid')).overflow]; }); ok('a long project name stays in its box', cut[0] <= cut[1], cut); const box = await p.locator('#got-dlg').boundingBox(); ok('fits on a phone', box.x >= -1 && box.x + box.width <= 391 && box.y >= 0 && box.y + box.height <= 845, box); await into(p, 'demo'); await p.waitForTimeout(300); const bb = await p.locator('#put-bar').boundingBox(); ok('the bar too', bb.x >= 0 && bb.x + bb.width <= 390 && bb.y + bb.height <= 844, bb);
servers.forEach((s) => { s.close(); s.closeAllConnections(); });
await done();
