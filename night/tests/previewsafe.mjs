// Today's site and the preview (next/) live on one address. Opening the preview must never end up in the copy of
// today's site that is kept for working without a connection. Needs: node build.mjs (it fills the folder site/).
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { launch } from './browser.mjs';
let bad = 0;
const ok = (n, v, x = '') => { if (!v) bad++; console.log((v ? 'ok   ' : 'FAIL ') + n, v ? '' : x); };
const S = import.meta.dirname + '/site', T = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', webmanifest: 'application/manifest+json' };
const swFile = process.argv[2] || import.meta.dirname + '/../../sw.js'; // another sw.js can be given, to see the old problem
const srv = http.createServer((q, r) => {
  let p = new URL(q.url, 'http://x').pathname.replace(/^\/latex_sim\//, '/');
  if (p === '/next/') { r.writeHead(200, { 'content-type': 'text/html' }); return r.end('<title>THE PREVIEW</title><h1>preview</h1>'); }
  if (p.endsWith('/')) p += 'index.html';
  const f = p === '/sw.js' ? swFile : S + p;
  if (!existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': T[f.split('.').pop()] || 'application/octet-stream', 'cache-control': 'no-store' }); r.end(readFileSync(f));
});
await new Promise((res) => srv.listen(8094, '127.0.0.1', res));
const b = await launch(), c = await b.newContext(), p = await c.newPage(), U = 'http://127.0.0.1:8094/latex_sim/';
await p.goto(U); await p.evaluate(() => navigator.serviceWorker.ready); await p.reload(); await p.waitForTimeout(700);
ok('today\'s site is looked after by the service worker', await p.evaluate(() => !!navigator.serviceWorker.controller));
await p.goto(U + 'next/'); ok('the preview opens', await p.title() === 'THE PREVIEW');
await c.setOffline(true); srv.closeAllConnections?.(); srv.close();
await p.goto(U).catch(() => {});
ok('without a connection, today\'s address still opens today\'s site', await p.title() === 'TeXTogether', `got "${await p.title()}"`);
await b.close();
console.log(bad ? `${bad} problem(s)` : 'all good'); process.exit(bad ? 1 : 0);
