// Light, dark, automatic: remembered, without a flash, and the page of the PDF stays paper.
import { ENGINE, open, ok, until, done } from './kit.mjs';
const now = (x) => x.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.body).backgroundColor, document.querySelector('meta[name=theme-color]')?.content]);
const p = await open('', { dark: true }); let t = await now(p); ok('Automatic follows the computer', t[0] === 'dark', t);
await p.emulateMedia({ colorScheme: 'light' }); await p.waitForTimeout(80); t = await now(p); ok('and changes with it while the page is open', t[0] === 'light', t);
await p.click('#btn-me'); await p.click('.menu [data-t=dark]'); t = await now(p); ok('Dark by hand', t[0] === 'dark'); await p.keyboard.press('Escape');
await p.reload(); await p.waitForTimeout(600); ok('is remembered', (await now(p))[0] === 'dark');
// no flash: the colours are right before anything is painted
await p.addInitScript(() => { window.__first = null; new MutationObserver(() => { if (document.body && window.__first === null) window.__first = `${document.documentElement.dataset.theme}|${!!document.querySelector('script[type=module]')?.dataset.done}`; }).observe(document, { childList: true, subtree: true }); });
await p.reload(); await p.waitForTimeout(500); ok('known before the page is drawn', /^dark/.test(await p.evaluate(() => window.__first)), await p.evaluate(() => window.__first));
// the old switch of today's site is understood
const o = await open('', { before: (c, x) => x.addInitScript(() => localStorage.setItem('tt-settings', JSON.stringify({ theme: 'dark', fontSize: 15 }))) }); ok('the setting of today\'s site is taken over', (await now(o))[0] === 'dark');
// editor
const e = await open('#/p/demo', { w: 1440, dark: true, wait: 1500 }); const c = await e.evaluate(() => { const f = (s) => getComputedStyle(document.querySelector(s)); return { text: f('.cm-content').color, editor: f('.cm-editor').backgroundColor, page: document.querySelector('#pdfview canvas') ? getComputedStyle(document.querySelector('#pdfview canvas').closest('[class*=page]') || document.querySelector('#pdfview canvas')).backgroundColor : 'none' }; });
const lum = (s) => { const m = s.match(/[\d.]+/g)?.map(Number) || [0, 0, 0]; return (m[0] * 2 + m[1] * 5 + m[2]) / 8; }; ok('dark editor, light words', lum(c.text) > 150, c);
await e.keyboard.press('Control+,'); await e.click('#set-nav [data-p=look]'); await e.selectOption('#set-theme', 'light'); await e.waitForTimeout(80); ok('Settings changes it at once', (await now(e))[0] === 'light' && lum(await e.evaluate(() => getComputedStyle(document.querySelector('.cm-content')).color)) < 80);
// menus: nothing shines through where the blur may be missing (Firefox); choices are as wide as their text, so they line up on the right
const f = await open('?like', { dark: true }); await f.locator('.proj-card').nth(1).hover(); await f.locator('.proj-card [data-menu]').nth(1).click(); const back = await f.evaluate(() => getComputedStyle(document.querySelector('.menu')).backgroundColor); ok('nothing shines through a menu', ENGINE !== 'firefox' || !/rgba/.test(back), back);
await e.click('#set-nav [data-p=edit]'); const wide = await e.evaluate(() => ['set-family', 'set-font', 'set-keys'].map((x) => { const r = document.getElementById(x).getBoundingClientRect(); return [Math.round(r.width), Math.round(r.right)]; })); ok('choices line up and are as wide as their text', wide.every(([w, r]) => w < 100 && Math.abs(r - wide[0][1]) < 2) && wide[1][0] < 60, wide);
// less movement for people who asked for it
const r = await open('?like'); await r.emulateMedia({ reducedMotion: 'reduce' }); const slow = await r.evaluate(() => { const l = []; for (const x of document.querySelectorAll('*')) { const s = getComputedStyle(x); const d = Math.max(...`${s.transitionDuration},${s.animationDuration}`.split(',').map((y) => parseFloat(y) * (/ms/.test(y) ? 0.001 : 1))); if (d > 0.21) l.push(x.className || x.tagName); } return l.slice(0, 5); }); ok('with "less movement" nothing moves for long', !slow.length, slow);
// the typing cursor blinks calmly, also with "less movement" (once it raced there)
const k = await open('#/p/demo', { w: 1440, wait: 1500 });
for (const reducedMotion of ['reduce', 'no-preference']) {
  await k.emulateMedia({ reducedMotion }); await k.click('.cm-line >> nth=12'); await k.waitForTimeout(150);
  const b = await k.evaluate(async () => { const c = document.querySelector('.cm-cursorLayer'), s = getComputedStyle(c); let n = 0, was = s.opacity; const t0 = performance.now(); while (performance.now() - t0 < 2600) { await new Promise((r) => requestAnimationFrame(r)); if (s.opacity !== was) { n++; was = s.opacity; } } return { n, every: s.animationDuration, count: s.animationIterationCount }; });
  ok(`the cursor blinks calmly (${reducedMotion})`, b.n >= 2 && b.n <= 6 && b.every === '1.2s' && b.count === 'infinite', b);
  const racing = await k.evaluate(() => document.getAnimations().filter((x) => x.effect.getTiming().iterations === Infinity && x.effect.getTiming().duration < 500).map((x) => x.effect.target.className)); ok(`nothing races (${reducedMotion})`, !racing.length, racing);
}
await done();
