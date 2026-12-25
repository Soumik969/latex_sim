// Compiling with a stand-in for the compile server: what the capsule says, Stop, no quiet change to another compiler, offline, page pictures.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { open, ok, until, done } from './kit.mjs';
const PDF = readFileSync(new URL('../redesign/sample.pdf', import.meta.url));
const asked = { local: [], server: [] }, gate = { hold: false, free: null, build: 0, status: 'success', log: '' };
// two real servers on this computer: "server" stands for the one on the internet, "local" for the compiler of the person
const HEAD = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization, Content-Type, X-Project-Id', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-private-network': 'true' };
const standIn = (who, port) => {
  const srv = http.createServer(async (q, r) => {
    const path = new URL(q.url, 'http://x').pathname, chunks = []; for await (const c of q) chunks.push(c);
    if (q.method === 'OPTIONS') { r.writeHead(204, HEAD); return r.end(); }
    asked[who].push(`${q.method} ${path}`);
    const json = (o) => { r.writeHead(200, { ...HEAD, 'content-type': 'application/json' }); r.end(JSON.stringify(o)); };
    if (path === '/missing') return json({ missing: JSON.parse(Buffer.concat(chunks)).hashes });
    if (path === '/compile') { if (gate.hold) await new Promise((go) => { gate.free = go; }); return json({ status: gate.status, build: gate.status === 'success' ? `b${++gate.build}` : null, log: gate.log, timings: { total: 900, latex: 800, runs: 2 }, runs: 2 }); }
    if (/\.pdf$/.test(path)) { r.writeHead(200, { ...HEAD, 'content-type': 'application/pdf' }); return r.end(PDF); }
    return json({ ok: true, tex: 'pdfTeX 2026', maxFileMB: 50 });
  });
  return new Promise((ok) => srv.listen(port, '127.0.0.1', () => ok({ stop: () => { srv.close(); srv.closeAllConnections(); } })));
};
const server = await standIn('server', 4795), local = await standIn('local', 4796);
const make = (path = '#/p/demo', o = {}) => open(path, { w: 1440, wait: 1600, ...o, before: async (c, p) => {
  await c.route((u) => /^479[56]$/.test(u.port), (r) => r.continue());
  await p.addInitScript((mine) => { if (!sessionStorage.s) { sessionStorage.s = 1; localStorage.setItem('tt-compiler', 'http://127.0.0.1:4795'); localStorage.setItem('tt-local-url', 'http://127.0.0.1:4796'); if (mine) localStorage.setItem('tt-settings', JSON.stringify({ localCompile: true })); } }, !!o.local);
} });
const p = await make(), cc = () => p.innerText('#cc-info').then((t) => t.replace(/\s+/g, ' ').trim()), go = () => p.innerText('#btn-compile').then((t) => t.trim());
asked.server.length = 0;
// a normal compile
gate.hold = true; await p.click('.cm-content'); await p.keyboard.press('Control+s'); await until(() => gate.free);
ok('while it runs the button is Stop, the capsule says what happens', await go() === 'Stop' && /Sending files|Running LaTeX/.test(await cc()) && /\d+\.\d s/.test(await cc()), `${await go()} | ${await cc()}`);
const t1 = await cc(); await p.waitForTimeout(350); ok('and counts', await cc() !== t1);
await p.waitForTimeout(100); ok('the old PDF is pale meanwhile', await p.evaluate(() => document.querySelector('#pdf-pane').classList.contains('old')));
gate.hold = false; gate.free(); gate.free = null;
ok('then it says how long it took, in green', await until(async () => await go() === 'Compile' && /\d+\.\d s/.test(await cc()) && await p.locator('#cc-info .ok').count() === 1), `${await go()} | ${await cc()}`);
ok('the PDF is there, by page', /^1 of \d/.test(await p.innerText('#pdf-page')) && await p.locator('#pdf-pane canvas').count() >= 1);
ok('the server was asked, this computer was not', asked.server.some((x) => /compile/.test(x)) && !asked.local.length, asked);
ok('a small picture of page 1 is kept for the list', await until(() => p.evaluate(() => (window.__w || []).some((w) => w[0] === 'projects/demo' && w[1] === 'thumb' && /^data:image\/(webp|jpeg|png)/.test(w[2].thumb) && w[2].thumb.length < 40000)), 3000), await p.evaluate(() => (window.__w || []).map((w) => `${w[0]} ${w[1]} ${String(w[2]?.thumb).length}`)));
// Stop
gate.hold = true; const before = asked.server.length; await p.keyboard.press('Control+s'); await until(() => gate.free); await p.click('#btn-compile');
ok('Stop stops at once', await until(async () => await go() === 'Compile' && /Stopped/.test(await cc()), 1500), `${await go()} | ${await cc()}`);
await p.waitForTimeout(500); ok('and no other compiler takes over', !asked.local.length && asked.server.slice(before).filter((x) => /compile/.test(x)).length === 1 && !await p.evaluate(() => [...document.querySelectorAll('iframe')].some((f) => /texlive/.test(f.src))), asked.server.slice(before));
gate.hold = false; gate.free?.(); gate.free = null; await p.waitForTimeout(200); ok('an answer that comes later changes nothing', /Stopped/.test(await cc()));
// pressed twice: the second one runs after the first
gate.hold = true; const n0 = asked.server.length; await p.keyboard.press('Control+s'); await until(() => gate.free); await p.keyboard.press('Control+s'); gate.hold = false; gate.free(); gate.free = null;
ok('Ctrl+S twice compiles twice, one after the other', await until(async () => asked.server.slice(n0).filter((x) => /POST \/compile/.test(x)).length === 2 && await go() === 'Compile'), asked.server.slice(n0));
// a mistake
gate.status = 'failure'; gate.log = '(./main.tex\n! Undefined control sequence.\nl.5 \\alhpa\n         x\n)\n'; await p.keyboard.press('Control+s');
ok('with an error the capsule is red and says how many', await until(async () => /1 error/.test(await cc()) && await p.locator('#cc-info .bad').count() === 1), await cc());
ok('Issues opens with plain words', await until(() => p.isVisible('#panel-issues .log-item.error')) && /alhpa/.test(await p.innerText('#panel-issues')) && /alpha/.test(await p.innerText('#panel-issues')), await p.innerText('#panel-issues'));
gate.status = 'success'; gate.log = ''; await p.keyboard.press('Control+s'); await until(async () => await go() === 'Compile' && await p.locator('#cc-info .ok').count() === 1);
// details
await p.click('#cc-info'); await p.waitForTimeout(150); const det = await p.textContent('#cc-pop'); ok('the details: main file, engine, where', /Main file/.test(det) && /Engine/.test(det) && /server/i.test(det), det); await p.keyboard.press('Escape');
// while typing
await p.evaluate(() => { const s = JSON.parse(localStorage['tt-settings'] || '{}'); localStorage['tt-settings'] = JSON.stringify({ ...s, auto: true }); }); await p.reload(); await p.waitForTimeout(1600); const n1 = asked.server.length;
await p.click('.cm-content'); await p.keyboard.type('x'); ok('compile while typing, a moment after', await until(() => asked.server.slice(n1).some((x) => /POST \/compile/.test(x)), 6000));
// this computer
asked.server.length = 0; const q = await make('#/p/demo', { local: true }), cq = () => q.innerText('#cc-info'); asked.local.length = 0; gate.hold = true;
await q.click('.cm-content'); await q.keyboard.press('Control+s'); await until(() => gate.free); await q.waitForTimeout(150); ok('it says Running LaTeX', /Running LaTeX/.test(await cq()), await cq()); gate.hold = false; gate.free(); gate.free = null; ok('on this computer: only this computer is asked', await until(async () => /\d+\.\d s/.test(await cq()) && asked.local.some((x) => /POST \/compile/.test(x))) && !asked.server.some((x) => /compile/.test(x)), asked);
local.stop(); await q.keyboard.press('Control+s'); ok('not running: the server helps, and this is said', await until(async () => /compiler on this computer/.test(await q.evaluate(() => document.querySelector('#toast')?.innerText || '')) && asked.server.some((x) => /POST \/compile/.test(x)), 9000), await q.evaluate(() => document.querySelector('#toast')?.innerText));
// nobody answers
const z = await open('#/p/demo', { w: 1440, wait: 1600 }), cz = () => z.innerText('#cc-info'); // the kit blocks every server
await z.click('.cm-content'); await z.keyboard.press('Control+s'); ok('no answer: it says so and the button is back', await until(async () => /not compile|failed|No answer/i.test(await cz()) && (await z.innerText('#btn-compile')).trim() === 'Compile', 6000), await cz());
ok('said once, in plain words', /does not answer/.test(await z.innerText('#pdf-empty')) && !/fetch/i.test(await z.innerText('#pdf-empty')) && !await z.isVisible('#toast'), await z.innerText('#pdf-empty'));
server.stop(); await done();
