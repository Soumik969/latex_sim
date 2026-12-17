import { launch } from './browser.mjs';
import { chromium } from 'playwright-core';
let bad = 0;
const ok = (n, v, x = '') => { if (!v) bad++; console.log((v ? 'ok   ' : 'FAIL ') + n, x); };
const b = await launch();
const c = await b.newContext({ viewport: { width: 1400, height: 900 } });
const p = await c.newPage();
p.on('pageerror', (e) => { bad++; console.log('ERR', e.message); });
await p.goto('http://127.0.0.1:8080/#/p/demo'); await p.waitForTimeout(1500);
const LOG = `This is pdfTeX
(./document.tex
LaTeX2e <2024-11-01>
! Undefined control sequence.
l.5 \\foo
       bar
LaTeX Warning: Citation \`smith' on page 1 undefined on input line 9.
! Missing $ inserted.
<inserted text>
l.5 x_1
)`;
await p.evaluate((l) => window.__t.setLog(l, true), LOG);
await p.waitForTimeout(300);
ok('two dots in gutter', (await p.locator('.cm-errs .err-dot').count()) === 2, String(await p.locator('.cm-errs .err-dot').count()));
ok('error line tinted', (await p.locator('.cm-err-line').count()) === 1);
ok('warning line tinted', (await p.locator('.cm-warn-line').count()) === 1);
const title = await p.getAttribute('.err-dot.error', 'title');
ok('tooltip has both errors and help', /Undefined control sequence/.test(title) && /Missing \$ inserted/.test(title) && /misspelled/.test(title), title.slice(0, 120));
ok('log shows help', (await p.locator('#logview .log-help').count()) === 3, String(await p.locator('#logview .log-help').count()));
await p.click('#tab-pdf');
await p.click('.err-dot.warning'); await p.waitForTimeout(300);
ok('click opens the log', await p.isVisible('#logview') && (await p.locator('#logview .log-item.flash').count()) === 1);
await p.screenshot({ path: 'errs.png' });
// marks follow edits
await p.click('.cm-content'); await p.keyboard.press('Control+Home'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
const ln = await p.evaluate(() => { const v = window.__t.P().view; const l = document.querySelector('.cm-err-line'); return v.state.doc.lineAt(v.posAtDOM(l)).number; });
ok('marks move with edits', ln === 6, String(ln));
await p.evaluate(() => window.__t.setLog(null));
await p.waitForTimeout(100);
ok('cleared with the log', (await p.locator('.err-dot').count()) === 0);
await b.close();
console.log(bad ? `${bad} problem(s)` : 'all good');
