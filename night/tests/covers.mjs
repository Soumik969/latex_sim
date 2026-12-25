// Projects as covers to glide through, their pictures (made by themselves when they are missing), and the glass.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { open, ok, near, until, done, B } from './kit.mjs';
const PDF = readFileSync(new URL('../redesign/sample.pdf', import.meta.url));
const bar = (x) => x.innerText('#cover-bar .name'), mid = (x) => x.getAttribute('.arc .mid', 'aria-label'), box = (x, s) => x.locator(s).boundingBox(), go = async (x) => { await x.click('#dash-view [data-view=covers]'); await x.waitForTimeout(350); };
const p = await open('?like', { w: 1440 }); await go(p);
ok('the newest stands in the middle, its name below', await mid(p) === 'Thermal drift in gated quantum dots' && await bar(p) === 'Thermal drift in gated quantum dots' && /Journal/.test(await p.innerText('#cover-bar .sub')), await bar(p));
const c = await box(p, '.arc .mid .turn > .sheetp'), s = await box(p, '.dside'); ok('really in the middle of what is free beside the sidebar', near(c.x + c.width / 2, (252 + 1440) / 2, 3), c);
const left = await p.evaluate(() => { const r = document.querySelector('.dside').getBoundingClientRect(); return [...document.querySelectorAll('.arc .turn > .sheetp')].filter((e) => { const q = e.getBoundingClientRect(); return q.right > r.left && q.left < r.right; }).length; }); ok('covers glide behind the glass of the sidebar', left >= 1, left);
ok('each has its reflection', await p.locator('.arc .mid .mirror .sheetp').count() === 1); ok('all fits in the window', (await box(p, '#cover-bar')).y + (await box(p, '#cover-bar')).height < 900);
// keys, wheel, mouse
await p.focus('#rail'); const first = await mid(p); await p.keyboard.press('ArrowRight'); ok('right: the next one', await until(async () => await mid(p) !== first) && await bar(p) === await mid(p)); await p.waitForTimeout(500); await p.keyboard.press('ArrowLeft'); ok('left: back', await until(async () => await mid(p) === first)); await p.waitForTimeout(500);
const order = await p.evaluate(() => [...document.querySelectorAll('.arc > button')].map((b) => b.getAttribute('aria-label'))), at = order.indexOf(first);
await p.mouse.move(845, 420); await p.mouse.wheel(0, 100); ok('one notch of the wheel is one cover', await until(async () => await mid(p) === order[at + 1]), await mid(p)); await p.waitForTimeout(600); ok('and it rests there', await mid(p) === order[at + 1]);
const q = await box(p, '.arc .mid .turn > .sheetp'); await p.mouse.click(q.x + q.width + 60, q.y + q.height / 2); ok('a click beside goes there', await until(async () => await mid(p) === order[at + 2]), await mid(p)); await p.waitForTimeout(600);
await p.mouse.move(845, 420); await p.mouse.down(); await p.mouse.move(1090, 420, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(800); ok('pulling with the mouse moves them, and opens nothing', order.indexOf(await mid(p)) < at + 2 && !p.url().includes('/p/'), await mid(p));
// name, Trash, menu, other people
await p.focus('#rail'); const was = await mid(p); await p.keyboard.press('F2'); await p.keyboard.type('A name typed below'); await p.keyboard.press('Enter'); ok('F2: the name is typed in the bar', await until(async () => await bar(p) === 'A name typed below' && await mid(p) === 'A name typed below'), [was, await bar(p)]);
const other = order.find((x) => x !== was); await p.evaluate(() => window.__put('projects/l5', { name: 'Changed by somebody' })); await p.waitForTimeout(150); ok('a change by somebody else moves nothing', await mid(p) === 'A name typed below' && await p.locator('.arc > button[aria-label="Changed by somebody"]').count() === 1, other);
await p.click('#cover-bar [data-menu]'); ok('its menu', await p.isVisible('.menu [data-act=invite]')); await p.keyboard.press('Escape');
const side = p.locator('.arc > button').nth(order.indexOf(was) + 1); await side.locator('.turn > .sheetp').click({ button: 'right', force: true, position: { x: 200, y: 200 } }); ok('right click beside: it comes to the middle and shows its menu', await until(() => p.isVisible('.menu [data-act=copy], .menu [data-act=leave]'), 3000)); await p.keyboard.press('Escape');
await p.click('#cover-open'); ok('Open opens', await until(() => p.url().includes('#/p/'))); await p.goto(`${B}?like#/`); await p.waitForTimeout(900); ok('the view is remembered', await p.isVisible('#covers') && await p.isVisible('.arc .mid'));
await p.fill('#dash-search', 'kondo'); await p.waitForTimeout(120); ok('while searching: pages', !await p.isVisible('#covers') && await p.locator('.pages .proj-card').count() === 1); await p.fill('#dash-search', ''); await p.waitForTimeout(150); ok('and back', await p.isVisible('#covers')); await p.click('#dash-nav [data-f=trash]'); ok('the Trash has no covers', !await p.isVisible('#covers')); await p.click('#dash-nav [data-f=all]');
const m = await box(p, '.arc .mid .turn > .sheetp'); await p.waitForTimeout(400); await p.mouse.click(m.x + m.width / 2, m.y + m.height / 2); ok('a click on the one in the middle opens it', await until(() => p.url().includes('#/p/')));
// however many there are
const many = await open('?projects=200', { w: 1440 }); await go(many); ok('200 projects: only the near ones are drawn', await many.locator('.arc > button').count() === 200 && await many.locator('.arc .turn').count() <= 17, await many.locator('.arc .turn').count()); await many.focus('#rail'); await many.keyboard.press('End'); ok('End goes to the last', await until(async () => await many.evaluate(() => document.querySelector('.arc').lastElementChild.classList.contains('mid')), 6000));
// covers that make themselves
const asked = [], srv = http.createServer(async (r, w) => {
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization, Content-Type, X-Project-Id', 'access-control-allow-private-network': 'true' }, chunks = []; for await (const x of r) chunks.push(x);
  if (r.method === 'OPTIONS') { w.writeHead(204, H); return w.end(); } if (r.url === '/compile') asked.push(r.headers['x-project-id']);
  if (/\.pdf$/.test(r.url)) { w.writeHead(200, { ...H, 'content-type': 'application/pdf' }); return w.end(PDF); }
  w.writeHead(200, { ...H, 'content-type': 'application/json' }); w.end(JSON.stringify(r.url === '/missing' ? { missing: JSON.parse(Buffer.concat(chunks)).hashes } : { status: 'success', build: 'b1', log: '' }));
}); await new Promise((r) => srv.listen(4797, '127.0.0.1', r));
const n = await open('', { w: 1440, before: async (x, y) => { await x.route((u) => u.port === '4797', (r) => r.continue()); await y.addInitScript(() => localStorage.setItem('tt-compiler', 'http://127.0.0.1:4797')); } }); await n.click('#dash-view [data-view=covers]'); await n.waitForTimeout(60);
ok('never compiled: a title page is drawn', (await n.locator('.arc .drawn b').allTextContents()).includes('PhD thesis'));
ok('then the cover is made by itself', await until(() => n.evaluate(() => { const b = [...(window.__b || []), ...(window.__w || [])]; return b.some(([k, a]) => k === 'projects/demo' && (a.thumb || a === 'thumb')) && b.some(([k, d]) => k === 'projects/demo/files/f1/chunks/cover' && d.cover); }), 9000), asked);
ok('and shown, sharp', await until(() => n.evaluate(() => /^blob:/.test(document.querySelector('.arc .mid .turn > .sheetp img')?.src || '')), 5000)); ok('only for projects that I may change', asked.length >= 1 && !asked.includes('p4'), asked); srv.close(); srv.closeAllConnections();
// glass
const g = await open('?like', { w: 1440 }), glass = () => g.evaluate(() => { const f = getComputedStyle(document.querySelector('.dside')); return [document.documentElement.dataset.glass, f.backdropFilter || f.webkitBackdropFilter, f.backgroundColor]; });
let v = await glass(); ok('Clear at first', v[0] === 'clear' && /blur/.test(v[1]), v); await g.click('#btn-me'); await g.click('.menu [data-t=solid]'); v = await glass(); ok('Solid: nothing shines through', v[0] === 'solid' && !/blur/.test(v[1]) && !/rgba/.test(v[2]), v); await g.reload(); await g.waitForTimeout(700); ok('remembered', (await glass())[0] === 'solid');
await g.goto(`${B}#/p/demo`); await g.waitForTimeout(1300); await g.evaluate(() => window.__t.openSettings('look')); await g.selectOption('#set-glass', 'tinted'); ok('also in Settings', (await g.evaluate(() => document.documentElement.dataset.glass)) === 'tinted');
// a phone, and people who want less movement
const f = await open('?like', { w: 390, h: 844, touch: true }); await f.click('#dash-title'); await f.waitForTimeout(350); await f.click('.menu [data-t=covers]'); await f.waitForTimeout(650); const fb = await box(f, '#cover-bar'); ok('phone: chosen in the menu of the title, and it fits', await f.isVisible('.arc .mid') && fb.x >= 0 && fb.x + fb.width <= 390 && fb.y + fb.height <= 844, fb);
const r = await open('?like', { w: 1440 }); await r.emulateMedia({ reducedMotion: 'reduce' }); await go(r); await r.focus('#rail'); const r0 = await mid(r); await r.keyboard.press('ArrowRight'); ok('with less movement the next one is there at once', await until(async () => await mid(r) !== r0, 350));
await done();
