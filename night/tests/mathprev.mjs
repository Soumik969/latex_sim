import { launch } from './browser.mjs';
import { chromium } from 'playwright-core';
let bad = 0;
const ok = (n, v, x = '') => { if (!v) bad++; console.log((v ? 'ok   ' : 'FAIL ') + n, x); };
const b = await launch();
const c = await b.newContext({ viewport: { width: 1400, height: 900 } });
const p = await c.newPage();
p.on('pageerror', (e) => { bad++; console.log('ERR', e.message); });
p.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text()); });
await p.goto('http://127.0.0.1:8080/#/p/demo'); await p.waitForTimeout(1500);
const put = (s, k = 2) => p.evaluate(([s, k]) => { const v = window.__t.P().view; const i = v.state.doc.toString().indexOf(s); v.dispatch({ selection: { anchor: i + k } }); v.focus(); }, [s, k]);
await put('varepsilon(T)'); await p.waitForTimeout(1500);
ok('preview shows inside equation', await p.isVisible('.math-preview .katex'));
await p.screenshot({ path: 'mathprev.png' });
const fontsOk = await p.evaluate(() => document.fonts.check('16px KaTeX_Main'));
ok('KaTeX fonts loaded', fontsOk);
ok('KaTeX css loaded', await p.evaluate(() => [...document.styleSheets].some((s) => (s.href || '').includes('katex.min.css'))));
await put('the lever arm'); await p.waitForTimeout(300);
ok('hidden outside maths', !(await p.isVisible('.math-preview')));
await put('alpha$ is', 5); await p.waitForTimeout(400);
ok('inline maths', await p.isVisible('.math-preview .katex'));
// typing inside updates and keeps the same box
const id1 = await p.evaluate(() => { const el = document.querySelector('.math-preview'); el.dataset.t = 'x'; return 1; });
await p.keyboard.type('^2'); await p.waitForTimeout(400);
ok('same box, updated', await p.evaluate(() => document.querySelector('.math-preview')?.dataset.t === 'x' && /2/.test(document.querySelector('.math-preview .katex-mathml')?.textContent || '')));
// bad formula
await p.keyboard.type('\\frac{'); await p.waitForTimeout(400);
ok('broken formula explained', /Can't preview yet/.test(await p.innerText('.math-preview')), await p.innerText('.math-preview'));
// setting off
await p.evaluate(() => window.__t.openPanel('settings')); await p.waitForTimeout(200);
await p.click('label:has(#set-mathprev)'); await p.waitForTimeout(300);
await put('varepsilon(T)'); await p.waitForTimeout(400);
ok('setting turns it off', !(await p.isVisible('.math-preview')));
await b.close();
console.log(bad ? `${bad} problem(s)` : 'all good');
