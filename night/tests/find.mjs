// Search in all files, and replace.
import { open, ok, until, done } from './kit.mjs';
const p = await open('#/p/demo', { w: 1440, wait: 1500 });
const sum = () => p.innerText('#find-sum'), wait = () => p.waitForTimeout(260), opt = (o) => p.click(`#panel-search [data-o=${o}]`);
await p.click('.cm-content'); await p.keyboard.press('Control+Shift+F'); await p.waitForTimeout(200);
ok('Ctrl+Shift+F opens Search', await p.isVisible('#find-q') && await p.evaluate(() => document.activeElement.id) === 'find-q');
await p.fill('#find-q', 'section'); await wait();
ok('finds in several files', /in 2 files/.test(await sum()), await sum());
ok('one heading per file', (await p.locator('#find-list .h2 .cut').allInnerTexts()).join('|') === 'main.tex|sections/methods.tex', await p.locator('#find-list .h2').allInnerTexts());
await opt('case'); await p.fill('#find-q', 'Section'); await wait(); ok('capital letters', await sum() === 'Nothing found', await sum()); await opt('case'); await wait(); ok('and without', /in 2 files/.test(await sum()));
await opt('re'); await p.fill('#find-q', 'lipsum\\[[0-9]'); await wait(); ok('patterns', /^\d+ in/.test(await sum()), await sum());
await p.fill('#find-q', 'lipsum['); await wait(); ok('a broken pattern is explained', /not a valid/.test(await sum()), await sum()); await opt('re');
await p.fill('#find-q', 'Methods'); await wait(); await p.click('.hit'); await p.waitForTimeout(500);
const sel = await p.evaluate(() => { const P = window.__t.P(), r = P.view.state.selection.main; return [P.files.get(P.active).name, P.view.state.sliceDoc(r.from, r.to)]; });
ok('a result opens its file and selects the match', sel[0] === 'sections/methods.tex' && sel[1] === 'Methods', sel);
const all = () => p.evaluate(() => [...window.__t.P().files.values()].filter((F) => F.ytext).map((F) => F.ytext.toString()).join('\n')), was = await all();
await p.fill('#find-q', 'lipsum'); await wait(); const n = +(await sum()).match(/\d+/)[0];
await p.fill('#find-rep', 'blindtext'); await p.click('#find-rep-all');
ok(`replaced all ${n}`, await until(async () => { const t = await all(); return !t.includes('lipsum') && t.split('blindtext').length - 1 === n; }));
const kept = await p.evaluate(() => [...(window.__s || []), ...(window.__b || [])].filter(([k, d]) => /versions/.test(k) && d.label === 'Before replace all').length); ok('after keeping a version of the file', kept >= 1, kept);
await wait(); ok('the list is up to date', await sum() === 'Nothing found', await sum());
await p.click('#toast .btn'); await wait(); ok('Undo puts everything back', await all() === was);
await p.fill('#find-q', 'dot'); await wait(); const any = await sum(); await opt('word'); await wait(); ok('whole words', any !== await sum(), await sum()); await opt('word');
// "Suggest changes" is on: replacing everywhere would hide the changes from the others
const t = await open('?track#/p/demo', { w: 1440, wait: 1500 });
await t.evaluate(() => window.__t.openPanel('search')); await t.fill('#find-q', 'lipsum'); await t.waitForTimeout(260); const b0 = await t.evaluate(() => window.__t.P().files.get(window.__t.P().active).ytext.toString());
await t.click('#find-rep-all'); await t.waitForTimeout(200); ok('with Suggest changes on it says what to do instead', /Suggest changes/.test(await t.innerText('#toast')) && b0 === await t.evaluate(() => window.__t.P().files.get(window.__t.P().active).ytext.toString()));
await done();
