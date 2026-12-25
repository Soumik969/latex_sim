// "From my figures": a small stand-in for the figkeep gallery on 127.0.0.1:4791, then the real page against it.
import http from 'node:http';
import { launch } from './browser.mjs';
let bad = 0;
const ok = (n, v, x = '') => { if (!v) bad++; console.log((v ? 'ok   ' : 'FAIL ') + n, v ? '' : x); };

globalThis.localStorage = { getItem: () => null };
const { plainName, newerThan, fileFor, commentsForGallery } = await import('../../src/figures.js');
ok('names are safe for LaTeX', plainName('dmu_-150to150 Δ (2).x') === 'dmu_-150to150-2-x' && plainName('Δ') === 'figure', plainName('dmu_-150to150 Δ (2).x'));
ok('PDF first, but a PNG stays a PNG', fileFor({ files: { png: { file: 'a' }, pdf: { file: 'b' } } }).kind === 'pdf' && fileFor({ files: { png: { file: 'a' }, pdf: { file: 'b' } } }, 'png').kind === 'png');
ok('newer version is noticed', newerThan({ id: 'x', v: '1' }, [{ id: 'x', version: '2' }]) && !newerThan({ id: 'x', v: '2' }, [{ id: 'x', version: '2' }]) && !newerThan(undefined, []) && !newerThan({ id: 'x' }, null));
ok('comments in the form of the gallery', JSON.stringify(commentsForGallery([{ fig: { id: 'x', v: '1' } }, {}], [{ id: 'c', fig: { id: 'x', v: '1' }, name: 'A', text: 't', ts: 0 }, { id: 'd', text: 'about text' }], () => 1000)) === '{"x":[{"id":"c","version":"1","name":"A","text":"t","created":"1970-01-01T00:00:01.000Z","resolved":false,"replies":[]}]}');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const ref = (c, e) => c.repeat(64) + '.' + e;
let figures = [
  { id: 'gap_map-00000001', name: 'gap_map', version: 'v1', number: 1, versions: ['v1'], made: new Date().toISOString(), show: ref('a', 'png'), ratio: 1.5, files: { pdf: { file: ref('b', 'pdf'), size: 9 }, png: { file: ref('a', 'png'), size: 70 } } },
  { id: 'bands-00000002', name: 'bands', version: 'v7', number: 3, versions: ['v5', 'v6', 'v7'], made: new Date().toISOString(), show: ref('c', 'png'), ratio: 1, files: { png: { file: ref('c', 'png'), size: 70 } } },
];
const asked = [], comments = [];
const gallery = http.createServer((q, r) => {
  const head = { 'access-control-allow-origin': 'http://127.0.0.1:8080', 'access-control-allow-headers': 'content-type,x-figkeep', 'access-control-allow-private-network': 'true' };
  asked.push(`${q.method} ${q.url}`);
  if (q.method === 'OPTIONS') { r.writeHead(200, head); return r.end(); }
  if (q.url === '/share/figures') { r.writeHead(200, { ...head, 'content-type': 'application/json' }); return r.end(JSON.stringify({ app: 'figkeep', figures })); }
  if (q.url === '/share/comments') { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => { comments.push(JSON.parse(b)); r.writeHead(200, head); r.end('{}'); }); return; }
  r.writeHead(200, head); r.end(q.url.endsWith('.pdf') ? '%PDF-1.4\n' : PNG);
});
const start = () => new Promise((res, rej) => gallery.on('error', rej).listen(4791, '127.0.0.1', res));

const b = await launch();
const c = await b.newContext({ viewport: { width: 1366, height: 820 } });
const p = await c.newPage();
p.on('pageerror', (e) => { bad++; console.log('ERR', e.message); });
p.on('dialog', (d) => d.accept());
await p.goto('http://127.0.0.1:8080/#/p/demo'); await p.waitForTimeout(1500);
const stored = () => p.evaluate(() => (window.__s || []).filter(([x, d]) => /\/files\//.test(x) && d.binary).map(([x, d]) => ({ path: x, name: d.name, fig: d.fig, size: d.size })));

// not running
await p.click('#btn-fig'); await p.click('#fig-mine'); await p.waitForTimeout(700);
ok('says how to start the gallery', await p.isVisible('#mine-none') && (await p.innerText('.mine-cmd')) === 'python -m figkeep gallery' && !await p.isVisible('#mine-some'));
await p.screenshot({ path: 'mine-none.png' });
await start();
await p.click('#mine-again'); await p.waitForTimeout(700);
ok('shows the figures', await p.locator('.mine').count() === 2 && await p.locator('.mine-pic img').count() === 2, await p.locator('.mine').count());
await p.screenshot({ path: 'mine-list.png' });
await p.fill('#mine-search', 'gap'); ok('search', await p.locator('.mine').count() === 1);
// put it into the project
await p.click('.mine'); await p.waitForFunction(() => (window.__s || []).some(([x]) => /\/files\//.test(x)), null, { timeout: 4000 });
let s = await stored();
ok('stored as PDF in figures/ with its version', s.length === 1 && s[0].name === 'figures/gap_map.pdf' && JSON.stringify(s[0].fig) === '{"id":"gap_map-00000001","v":"v1","n":1}', JSON.stringify(s));
await p.keyboard.press('Escape'); await p.waitForTimeout(100); await p.keyboard.press('Escape');

// a project that already has it (the fake Firebase does not send new files back, so they are set here)
await p.evaluate(() => { const P = window.__t.P(); const F = P.files.get('f4'); F.fig = { id: 'bands-00000002', v: 'v6', n: 2 }; F.hash = 'h1'; F.data = null; F.bytes = new Uint8Array(10); });
await p.click('#btn-fig'); await p.click('#fig-mine'); await p.waitForTimeout(500);
ok('says that the gallery has a newer one', /newer than in this project/.test(await p.innerText('.mine[data-id="bands-00000002"]')), await p.innerText('#mine-list'));
await p.click('#mine-close'); await p.click('#ins-cancel');
await p.evaluate(() => { const li = document.querySelector('#file-list li[data-folder="figures"]'); if (!document.querySelector('[data-fid=f4]')) li.click(); }); await p.waitForTimeout(200);
ok('mark in the file list', await p.isVisible('#file-list [data-fid=f4] .newer'));
await p.click('#file-list [data-fid=f4] .fname'); await p.waitForTimeout(500);
ok('mark above the picture', /version 3\. This is version 2/.test(await p.innerText('#bin-newer')), await p.innerText('#bin-newer'));
await p.screenshot({ path: 'mine-newer.png' });
// a comment on the picture
await p.click('#bin-comments'); await p.waitForTimeout(200);
await p.fill('#side-body .cmt-input', 'Larger labels please'); await p.click('#cmt-add'); await p.waitForTimeout(200);
const cm = await p.evaluate(() => (window.__s || []).filter(([x]) => /\/comments\//.test(x)).map((x) => x[1]));
ok('comment belongs to the picture and its version', cm.length === 1 && cm[0].fid === 'f4' && cm[0].pic === 'h1' && cm[0].fig.v === 'v6' && cm[0].by === 'u1' && cm[0].text === 'Larger labels please', JSON.stringify(cm));
await p.evaluate(() => { const P = window.__t.P(); P.comments.set('n1', { id: 'n1', fid: 'f4', pic: 'h0', fig: { id: 'bands-00000002', v: 'v5', n: 1 }, text: 'Larger labels please', name: 'Lena Brandt', by: 'x', color: 'hsl(20 70% 45%)', ts: Date.now(), replies: [{ name: 'Priya Nair', text: 'Yes', ts: Date.now() }] }); window.__t.openPanel('comments'); });
await p.waitForTimeout(200);
ok('older version is said', /About an earlier version/.test(await p.innerText('#side-body')), await p.innerText('#side-body'));
await p.screenshot({ path: 'mine-comment.png' });
// use the newer one
await p.click('#bin-take'); await p.waitForTimeout(500);
s = await stored();
ok('same name, new version', s.length === 2 && s[1].path.endsWith('/f4') && s[1].name === 'figures/stability.png' && s[1].fig.v === 'v7', JSON.stringify(s));
// comments reach the gallery on the next look
const t0 = Date.now(); while (!comments.length && Date.now() - t0 < 24000) await p.waitForTimeout(300);
ok('comments are copied to the gallery', comments[0]?.project === 'demo' && comments[0].figures['bands-00000002']?.[0]?.text === 'Larger labels please' && comments[0].figures['bands-00000002'][0].replies.length === 1, JSON.stringify(comments));
ok('comments about text stay here', !JSON.stringify(comments).includes('lever arm'));

// somebody who never used the button is never asked
const c2 = await b.newContext(); const q = await c2.newPage(); const theirs = []; q.on('request', (r) => { if (r.url().includes(':4791')) theirs.push(r.url()); });
await q.goto('http://127.0.0.1:8080/#/p/demo'); await q.waitForTimeout(1200);
await q.evaluate(() => { window.__t.P().files.get('f4').fig = { id: 'bands-00000002', v: 'v6', n: 2 }; }); await q.waitForTimeout(800);
ok('no question to other people', !theirs.length, theirs.join());
await c2.close();

for (const [w, h, dark] of [[1366, 800, true], [390, 800, false]]) {
  await p.setViewportSize({ width: w, height: h });
  await p.evaluate((dk) => { document.body.classList.toggle('dark', dk); document.querySelector('#mine-dlg').close(); }, dark);
  await p.evaluate(() => { const F = [...window.__t.P().files.values()].find((x) => x.name === 'main.tex'); document.querySelector(`#file-list [data-fid=${F.fid}] .fname`).click(); }); await p.waitForTimeout(400);
  await p.evaluate(() => { document.querySelector('#btn-fig').click(); document.querySelector('#fig-mine').click(); }); await p.waitForTimeout(700);
  const bb = await p.locator('#mine-dlg').boundingBox();
  ok(`dialog fits ${w}`, bb && bb.x >= 0 && bb.x + bb.width <= w && bb.y >= 0 && bb.y + bb.height <= h + 1, JSON.stringify(bb));
  await p.screenshot({ path: `mine-${w}-${dark ? 'dark' : 'light'}.png` });
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
}
await b.close(); gallery.close(); gallery.closeAllConnections();
console.log(bad ? `${bad} problem(s)` : 'all good');
process.exit(bad ? 1 : 0);
