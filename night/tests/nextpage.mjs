// The preview of the new design (…/next/) next to today's site on one address: it may read today's settings but never
// change them, must not register for offline use, and sends people to the normal address. Needs: node build.mjs.
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { ENGINE, launch } from './browser.mjs';
let bad = 0;
const ok = (n, v, x = '') => { if (!v) bad++; console.log((v ? 'ok   ' : 'FAIL ') + n, v ? '' : x); };
const S = import.meta.dirname + '/site', T = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', webmanifest: 'application/manifest+json' };
const srv = http.createServer((q, r) => {
  let p = new URL(q.url, 'http://x').pathname.replace(/^\/latex_sim\/(next\/)?/, '/'); if (p.endsWith('/')) p += 'index.html';
  if (!existsSync(S + p)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': T[p.split('.').pop()] || 'application/octet-stream', 'cache-control': 'no-store' }); r.end(readFileSync(S + p));
});
await new Promise((res) => srv.listen(8095, '127.0.0.1', res));
const U = 'http://127.0.0.1:8095/latex_sim/', b = await launch(), c = await b.newContext({ viewport: { width: 1300, height: 850 } }), p = await c.newPage();
p.on('pageerror', (e) => { bad++; console.log('ERR', e.message); });
// only Chromium lets a test read the clipboard; elsewhere the page's own copying is listened to
if (ENGINE === 'chromium') await c.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://127.0.0.1:8095' });
else await p.addInitScript(() => { let t = ''; Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (x) => { t = x; }, readText: async () => t } }); });
await p.addInitScript(() => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.setItem('tt-sort', 'name'); localStorage.setItem('tt-compiler', ''); } });
await p.goto(`${U}next/`); await p.waitForTimeout(1200);
const mem = () => p.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => !k.startsWith('next-')).sort()));
const before = await mem();
ok('the preview opens with the projects', await p.locator('.proj-card').count() > 0);
ok('no offline copy is made of the preview', await p.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length) === 0);
await p.click('#btn-me'); ok('a way back to today\'s design', await p.isVisible('.menu [data-act=today]')); await p.keyboard.press('Escape');
await p.goto(`${U}next/#/p/demo`); await p.waitForTimeout(1500);
await p.evaluate(() => window.__t.openPanel('settings')); await p.waitForTimeout(300);
await p.keyboard.press('Control+b'); await p.waitForTimeout(200);
await p.evaluate(() => window.__t.openPanel('comments'));
ok('the preview remembers its own things', await p.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('next-tt-'))));
ok('today\'s settings are not touched', await mem() === before, `${before}\n${await mem()}`);
await p.evaluate(() => { document.querySelector('#set-dlg').close(); }); await p.waitForTimeout(100); await p.click('#btn-share'); await p.waitForTimeout(200);
await p.fill('#share-emails', 'new.person@example.org'); await p.click('#btn-add-members'); await p.waitForTimeout(700);
await p.click('#invite-copy'); await p.waitForTimeout(200);
const link = await p.evaluate(() => navigator.clipboard.readText());
ok('shared links go to the normal address', link === `${U}#/p/demo`, link);
await p.goto(U); await p.waitForTimeout(1200);
ok('today\'s address still registers for offline use', await p.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length) === 1);
await p.click('#btn-me'); ok('no "back" button on the normal address', !(await p.isVisible('.menu [data-act=today]')));
await b.close(); srv.close();
console.log(bad ? `${bad} problem(s)` : 'all good'); process.exit(bad ? 1 : 0);
