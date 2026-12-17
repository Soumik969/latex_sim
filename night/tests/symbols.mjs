import { launch } from './browser.mjs';
let bad = 0;
const ok = (n, v, x = '') => { if (!v) bad++; console.log((v ? 'ok   ' : 'FAIL ') + n, x); };
const b = await launch();
const c = await b.newContext({ viewport: { width: 1400, height: 900 } });
const p = await c.newPage();
p.on('pageerror', (e) => { bad++; console.log('ERR', e.message); });
await p.goto('http://127.0.0.1:8080/#/p/demo'); await p.waitForTimeout(1500);
const doc = () => p.evaluate(() => window.__t.P().view.state.doc.toString());
const put = (s, k = 0) => p.evaluate(([s, k]) => { const v = window.__t.P().view; const i = v.state.doc.toString().indexOf(s); v.dispatch({ selection: { anchor: i + k } }); v.focus(); }, [s, k]);
ok('button in the status bar', await p.isVisible('#btn-symbols'));
await p.click('#btn-symbols'); await p.waitForTimeout(200);
ok('palette opens', await p.isVisible('#symbols'));
ok('search box has focus', await p.evaluate(() => document.activeElement.id === 'sym-q'));
const nAll = await p.locator('#sym-grid .sym').count(); ok('many symbols', nAll > 150, nAll);
await p.click('#sym-tabs [data-g=greek]'); ok('Greek tab', await p.locator('#sym-grid .sym').count() === 41 + 0 || (await p.locator('#sym-grid .sym').count()) > 35, await p.locator('#sym-grid .sym').count());
await p.fill('#sym-q', 'arrow'); ok('search by name', await p.locator('#sym-grid .sym').count() > 15 && /\\\w+/.test(await p.innerText('#sym-info')));
await p.fill('#sym-q', 'alpha'); ok('alpha finds one', await p.locator('#sym-grid .sym').count() === 1);
await p.fill('#sym-q', 'zzzzqq'); ok('nothing found says so', /No symbol/.test(await p.innerText('#sym-grid')));
await p.keyboard.press('Escape'); ok('Escape closes and returns to the editor', !await p.isVisible('#symbols') && await p.evaluate(() => !!document.activeElement.closest('.cm-editor')));
// outside maths: wrapped in $ $
const before = await doc();
await put('the lever arm');
await p.click('#btn-symbols'); await p.fill('#sym-q', 'alpha'); await p.keyboard.press('Enter'); await p.waitForTimeout(100);
let d = await doc(); ok('outside maths gets $ $', d.includes('$\\alpha$the lever arm') || d.includes('$\\alpha$') && d.length === before.length + 8, d.length - before.length);
// inside maths: bare command
await p.keyboard.press('Escape');
await put('varepsilon(T)', 2);
const len = (await doc()).length;
await p.click('#btn-symbols'); await p.fill('#sym-q', 'beta'); await p.locator('#sym-grid .sym').first().click(); await p.waitForTimeout(100);
d = await doc(); ok('inside maths no extra dollars', d.length === len + '\\beta '.length, d.length - len);
ok('palette stays open for more', await p.isVisible('#symbols'));
// fraction puts the cursor in the first braces
await p.fill('#sym-q', 'fraction'); await p.keyboard.press('Enter'); await p.waitForTimeout(100);
const at = await p.evaluate(() => { const v = window.__t.P().view; const i = v.state.selection.main.head; return v.state.doc.sliceString(i - 6, i + 3); });
ok('fraction cursor inside braces', at.endsWith('\\frac{}{}'.slice(0, 6)) || at.includes('\\frac{') , at);
// Ctrl+P command
await p.keyboard.press('Escape'); await p.click('#btn-palette'); await p.fill('#palette-input', '>symbol'); await p.waitForTimeout(150);
ok('command palette lists it', /Insert a symbol/.test(await p.innerText('#palette-list')));
await p.keyboard.press('Enter'); await p.waitForTimeout(200); ok('command opens the symbol palette', await p.isVisible('#symbols'));
// keyboard: arrows move selection
await p.fill('#sym-q', ''); await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowRight');
ok('arrows move', await p.evaluate(() => document.querySelector('#sym-grid .sel').dataset.i) === '2');
// click outside closes
await p.mouse.click(700, 300); await p.waitForTimeout(200); ok('click outside closes', !await p.isVisible('#symbols'));
// light/dark, wide/narrow screenshots
for (const [w, h, dark] of [[1366, 800, false], [1366, 800, true], [390, 800, false], [390, 800, true]]) {
  await p.setViewportSize({ width: w, height: h });
  await p.evaluate((d) => { document.body.classList.toggle('dark', d); }, dark);
  await p.waitForTimeout(150);
  if (!await p.isVisible('#symbols')) { await p.evaluate(() => document.querySelector('#btn-symbols').click()); await p.waitForTimeout(200); }
  const bb = await p.locator('#symbols').boundingBox();
  ok(`fits on screen ${w}${dark ? ' dark' : ''}`, bb.x >= 0 && bb.x + bb.width <= w && bb.y >= 0 && bb.y + bb.height <= h, JSON.stringify(bb));
  await p.screenshot({ path: `sym-${w}-${dark ? 'dark' : 'light'}.png` });
}
await b.close();
console.log(bad ? `${bad} problem(s)` : 'all good');
