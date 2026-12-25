// Shared by the tools here: serves the test site (night/tests/site, made by "node night/tests/build.mjs"), the mockups and the
// sample PDF on a free port, and opens pages in the browser the tests use.
import http from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from '../tests/browser.mjs';

const HERE = fileURLToPath(new URL('./', import.meta.url)), SITE = join(HERE, '../tests/site'), ROOT = join(HERE, '../../');
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.pdf': 'application/pdf', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
export async function start() {
  if (!existsSync(join(SITE, 'index.html'))) throw new Error('No test site yet. Run: node night/tests/build.mjs');
  const srv = http.createServer((q, r) => {
    const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)).replace(/^[\\/]+/, '');
    const f = p === 'sample.pdf' ? join(HERE, 'sample.pdf') : /^mock[\\/]/.test(p) ? join(HERE, p) : /^fonts[\\/]/.test(p) ? join(ROOT, p) : join(SITE, p || 'index.html');
    if (![HERE, SITE, join(ROOT, 'fonts')].some((d) => f.startsWith(d)) || !existsSync(f) || statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': TYPE[extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); r.end(readFileSync(f));
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${srv.address().port}/`, browser = await launch(), notes = [];
  // opens the test site: "path" is what follows the address, for example '#/p/demo' or '?login'
  const open = async (path, w, h, { dark = false, touch = false, dpr = 1 } = {}) => {
    const c = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: dpr, colorScheme: dark ? 'dark' : 'light' });
    const p = await c.newPage();
    p.on('pageerror', (e) => notes.push(`page error on ${path}: ${e.message}`));
    p.on('dialog', (d) => { notes.push(`browser box: ${d.message().slice(0, 70)}`); d.dismiss(); });
    if (/[?&]like/.test(path)) await p.addInitScript((t) => { window.__thumbs = t; }, JSON.parse(readFileSync(join(HERE, 'thumbs.json'), 'utf8')));
    if (dark) await p.addInitScript(() => { const s = JSON.parse(localStorage.getItem('tt-settings') || '{}'); if (!s.theme) localStorage.setItem('tt-settings', JSON.stringify({ ...s, theme: 'dark' })); });
    // the same picture every time: a fixed clock, no compile server, no blinking cursor
    await p.clock.setFixedTime(new Date('2026-12-25T10:00:00'));
    await c.route((u) => /sslip\.io$/.test(u.hostname) || /^479\d$/.test(u.port), (r) => r.abort());
    await p.goto(url + path); await p.addStyleTag({ content: '.cm-cursorLayer { animation: none !important; } .cm-cursor { visibility: hidden !important; }' }); await p.waitForLoadState('networkidle').catch(() => {}); await p.evaluate(() => document.fonts.ready.then(() => 0)); await p.waitForTimeout(700);
    if (path.includes('/p/')) await p.waitForFunction(() => /Saved/.test(document.querySelector('#view-editor')?.textContent), null, { timeout: 4000 }).catch(() => {}); // "Saved" comes a moment later
    return p;
  };
  const showPdf = (p) => p.evaluate(async () => { await window.__t.showPdf(await (await fetch('/sample.pdf')).blob()); }).then(() => p.waitForTimeout(900));
  return { url, browser, open, showPdf, notes, close: async () => { await browser.close(); srv.close(); } };
}
// runs jobs a few at a time, so it is quick without overloading the machine
export async function pool(jobs, n = 5) { const left = [...jobs]; await Promise.all(Array.from({ length: n }, async () => { while (left.length) await left.shift()(); })); }
