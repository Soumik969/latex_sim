import { launch } from './browser.mjs';
import { chromium } from 'playwright-core';
const out = new URL('../../icons/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const logo = '<path fill="#16181d" d="M2.5 5H16v3.6h-2.6v14.8h2.8V26H6.6v-2.6h2.8V8.6H6l-.8 3.8H2.5z"/><path fill="#1b4bc2" d="M16 5h13.5v7.4h-2.7L26 8.6h-3.4v17.8h2.8V29h-9.6v-2.6h2.8V8.6H16z"/>';
// size, logo share of the square, rounded corners
const jobs = [['icon-192.png', 192, 0.72, 0.18], ['icon-512.png', 512, 0.72, 0.18], ['maskable-512.png', 512, 0.56, 0], ['apple-touch-icon.png', 180, 0.7, 0]];
const b = await launch();
for (const [name, n, share, round] of jobs) {
  const p = await b.newPage({ viewport: { width: n, height: n } });
  const s = Math.round(n * share);
  await p.setContent(`<html><body style="margin:0;background:transparent"><div style="width:${n}px;height:${n}px;background:#fff;border-radius:${Math.round(n * round)}px;display:flex;align-items:center;justify-content:center"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="${s}" height="${s}">${logo}</svg></div></body></html>`);
  await p.screenshot({ path: out + name, omitBackground: true });
  await p.close();
}
await b.close();
console.log('icons done');
