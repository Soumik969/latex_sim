// What all browser tests share. The test server (serve.mjs) has to run; test.mjs in night/redesign starts it.
import { ENGINE, launch } from './browser.mjs';
export { ENGINE };
export const B = 'http://127.0.0.1:8080/';
let bad = 0, browser = null;
export const ok = (n, v, x = '') => { if (!v) bad++; console.log((v ? 'ok   ' : 'FAIL ') + n, v ? '' : typeof x === 'string' ? x : JSON.stringify(x)); };
export const fail = (n, x = '') => ok(n, false, x);
/** Opens a page of the test site. Every browser box counts as a mistake: the site asks in its own sheets. */
export async function open(path = '', { w = 1300, h = 900, touch = false, dark = false, context = null, wait = 900, before = null } = {}) {
  browser ||= await launch();
  const c = context || await browser.newContext({ viewport: { width: w, height: h }, acceptDownloads: true, hasTouch: touch, isMobile: touch, colorScheme: dark ? 'dark' : 'light' });
  if (!context) await c.route((u) => /sslip\.io$|texlive\.net$|languagetool|fonts\.g/.test(u.hostname) || /^479\d$/.test(u.port), (r) => r.abort());
  const p = await c.newPage();
  p.setDefaultTimeout(6000); // a missing button is known at once
  p.on('pageerror', (e) => fail('no error on the page', e.message));
  p.on('dialog', (d) => { fail('no browser box', d.message().slice(0, 80)); d.dismiss(); });
  if (before) await before(c, p);
  await p.goto(B + path);
  await p.waitForTimeout(wait);
  return p;
}
/** Rows outside the window are not laid out (content-visibility), so read textContent, not innerText */
export const near = (a, b, d = 1.5) => Math.abs(a - b) <= d;
export async function until(f, ms = 4000) { const t = Date.now(); let v; do { v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 60)); } while (Date.now() - t < ms); return v; }
export async function done() { await browser?.close(); console.log(bad ? `${bad} problem(s)` : 'all good'); process.exit(bad ? 1 : 0); }
