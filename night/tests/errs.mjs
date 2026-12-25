// Mistakes and warnings: next to the lines, in the Issues panel, in the full log.
import { open, ok, done } from './kit.mjs';
const p = await open('#/p/demo', { w: 1440, wait: 1500 });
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
await p.evaluate((l) => window.__t.setLog(l, true), LOG); await p.waitForTimeout(250);
ok('a mark at both lines', await p.locator('.cm-errs .err-dot').count() === 2, await p.locator('.cm-errs .err-dot').count());
ok('the line with mistakes is tinted, the one with a warning too', await p.locator('.cm-err-line').count() === 1 && await p.locator('.cm-warn-line').count() === 1);
const tip = await p.evaluate(() => { const d = document.querySelector('.err-dot.error'); return `${d.title || ''} ${d.dataset.tip || ''} ${d.getAttribute('aria-label') || ''}`; });
ok('its hint says both in plain words', /foo/.test(tip) && /maths|\$/.test(tip), tip);
ok('the sidebar says how many', /2 errors/.test(await p.evaluate(() => { const b = document.querySelector('#tab-issues'); return `${b.title} ${b.dataset.tip || ''} ${b.getAttribute('aria-label')}`; })));
await p.click('.err-dot.warning'); await p.waitForTimeout(250);
ok('clicking a mark opens Issues at that card', await p.isVisible('#panel-issues') && await p.locator('#panel-issues .log-item.flash').count() === 1);
const cards = await p.locator('#panel-issues .log-item').allInnerTexts();
ok('every card says what happened and where', cards.length === 3 && cards.every((t) => /line \d+/.test(t)), cards);
ok('grouped: errors, then warnings', /2 errors[\s\S]*1 warning/.test(await p.innerText('#panel-issues')));
await p.click('#panel-issues .log-item >> nth=0'); await p.waitForTimeout(200);
ok('a card goes to its line', await p.evaluate(() => { const v = window.__t.P().view; return v.state.doc.lineAt(v.state.selection.main.head).number; }) === 5);
await p.click('#show-log'); ok('the full log', await p.isVisible('#logview') && /This is pdfTeX/.test(await p.innerText('#log-text'))); await p.click('#log-close'); ok('and back to the PDF', !await p.isVisible('#logview'));
// marks follow the text
await p.click('.cm-content'); await p.keyboard.press('Control+Home'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
const ln = await p.evaluate(() => { const v = window.__t.P().view, l = document.querySelector('.cm-err-line'); return v.state.doc.lineAt(v.posAtDOM(l)).number; });
ok('marks move with the text', ln === 6, ln);
await p.evaluate(() => window.__t.setLog(null)); await p.waitForTimeout(100);
ok('and go with the log', await p.locator('.err-dot').count() === 0);
await done();
