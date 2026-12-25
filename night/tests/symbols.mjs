// The symbol palette.
import { open, ok, done } from './kit.mjs';
const p = await open('#/p/demo', { w: 1440, wait: 1500 });
const doc = () => p.evaluate(() => window.__t.P().view.state.doc.toString()), n = () => p.locator('#sym-grid .sym').count();
const put = (s, k = 0) => p.evaluate(([s, k]) => { const v = window.__t.P().view, i = v.state.doc.toString().indexOf(s); v.dispatch({ selection: { anchor: i + k } }); v.focus(); }, [s, k]);
await p.click('#btn-symbols'); await p.waitForTimeout(150);
ok('opens, the search has the focus', await p.isVisible('#symbols') && await p.evaluate(() => document.activeElement.id) === 'sym-q');
const all = await n(); ok('many symbols', all > 150, all);
await p.click('#sym-tabs [data-g=greek]'); ok('Greek', await n() > 35 && await n() < all, await n());
await p.fill('#sym-q', 'arrow'); ok('search by name', await n() > 15 && /\\\w+/.test(await p.innerText('#sym-info')));
await p.fill('#sym-q', 'alpha'); ok('alpha is one', await n() === 1);
await p.fill('#sym-q', 'zzzzqq'); ok('nothing found says so', /No symbol/.test(await p.innerText('#sym-grid')));
await p.keyboard.press('Escape'); await p.waitForTimeout(60); ok('Esc closes, the text has the focus', !await p.isVisible('#symbols') && await p.evaluate(() => !!document.activeElement.closest('.cm-editor')));
const before = await doc();
await put('the lever arm'); await p.click('#btn-symbols'); await p.fill('#sym-q', 'alpha'); await p.keyboard.press('Enter'); await p.waitForTimeout(80);
let d = await doc(); ok('outside maths it gets $ $', d.includes('$\\alpha$') && d.length === before.length + 8, d.length - before.length);
await p.keyboard.press('Escape'); await put('varepsilon(T)', 2); const len = (await doc()).length;
await p.click('#btn-symbols'); await p.fill('#sym-q', 'beta'); await p.locator('#sym-grid .sym').first().click(); await p.waitForTimeout(80);
ok('inside maths it does not', (await doc()).length === len + '\\beta '.length); ok('stays open for more', await p.isVisible('#symbols'));
await p.fill('#sym-q', 'fraction'); await p.keyboard.press('Enter'); await p.waitForTimeout(80);
const at = await p.evaluate(() => { const v = window.__t.P().view, i = v.state.selection.main.head; return v.state.doc.sliceString(i - 6, i + 3); }); ok('a fraction: the cursor is in the first braces', at.includes('\\frac{'), at);
await p.fill('#sym-q', ''); await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowRight'); ok('arrows move', await p.evaluate(() => document.querySelector('#sym-grid .sel').dataset.i) === '2');
await p.mouse.click(400, 500); await p.waitForTimeout(80); ok('a click outside closes it', !await p.isVisible('#symbols'));
await p.keyboard.press('Control+Shift+P'); await p.keyboard.type('symbol'); await p.waitForTimeout(100); await p.keyboard.press('Enter'); await p.waitForTimeout(150); ok('also by Ctrl+Shift+P', await p.isVisible('#symbols')); await p.keyboard.press('Escape');
for (const [w, h] of [[1024, 600], [820, 1180], [390, 844]]) {
  const q = await open('#/p/demo', { w, h, touch: w < 900, wait: 1400 });
  if (w < 760) { await q.click('#mobile-nav [data-pane=editor]').catch(() => {}); await q.click('#btn-menu'); await q.waitForTimeout(250); await q.click('.menu [data-act=symbols]'); await q.waitForTimeout(350); } else await q.click('#btn-symbols');
  const bb = await q.locator('#symbols').boundingBox(); ok(`fits on ${w} × ${h}`, bb && bb.x >= -1 && bb.x + bb.width <= w + 1 && bb.y >= 0 && bb.y + bb.height <= h + 1, bb);
}
await done();
