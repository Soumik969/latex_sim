import { launch } from './browser.mjs';
import { chromium } from 'playwright-core';
let bad = 0;
const ok = (n, v, x = '') => { if (!v) bad++; console.log((v ? 'ok   ' : 'FAIL ') + n, x); };
const b = await launch();
const c = await b.newContext({ viewport: { width: 1300, height: 900 } });
const p = await c.newPage();
p.on('pageerror', (e) => { bad++; console.log('ERR', e.message); });
await p.goto('http://127.0.0.1:8080/'); await p.waitForTimeout(1500);
const m = await p.evaluate(async () => { const r = await fetch(document.querySelector('link[rel=manifest]').href); return [r.headers.get('content-type'), (await r.json()).icons.length]; });
ok('manifest served', m[1] === 3, JSON.stringify(m));
const icons = await p.evaluate(async () => Promise.all(['icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png'].map(async (u) => (await fetch(u)).status)));
ok('icons served', icons.every((s) => s === 200), icons.join());
await p.evaluate(() => navigator.serviceWorker.ready);
await p.reload(); await p.waitForTimeout(1500);
ok('service worker controls the page', await p.evaluate(() => !!navigator.serviceWorker.controller));
await p.goto('http://127.0.0.1:8080/#/p/demo'); await p.waitForTimeout(2000); // fills the cache with what the editor needs
await c.setOffline(true);
await p.goto('http://127.0.0.1:8080/'); await p.waitForTimeout(2000);
ok('opens offline', await p.isVisible('#view-dash') && (await p.locator('.proj-card').count()) > 0);
await p.goto('http://127.0.0.1:8080/#/p/demo'); await p.reload(); await p.waitForTimeout(2000);
ok('editor opens offline', await p.isVisible('.cm-content'));
await c.setOffline(false);
// network first: a changed file is picked up on the next load
const before = await p.evaluate(async () => (await fetch('manifest.webmanifest')).text());
ok('online fetch works again', before.includes('TeXTogether'));
await b.close();
console.log(bad ? `${bad} problem(s)` : 'all good');
