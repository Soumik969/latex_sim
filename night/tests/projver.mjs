// History: versions of one file and of the whole project; restoring, Undo.
import { open, ok, until, done } from './kit.mjs';
const p = await open('#/p/demo', { w: 1440, wait: 1500 });
const text = (name) => p.evaluate((n) => [...window.__t.P().files.values()].find((F) => F.name === n)?.ytext.toString(), name);
const edit = (name, s) => p.evaluate(([n, s]) => [...window.__t.P().files.values()].find((F) => F.name === n).ytext.insert(0, s), [name, s]);
const list = () => p.innerText('#ver-list'), tab = async (t) => { await p.click(`#panel-history [data-t=${t}]`); await p.waitForTimeout(300); };
await p.evaluate(() => window.__t.openPanel('history')); await p.waitForTimeout(350);
ok('two kinds of versions', await p.locator('#panel-history .seg button').count() === 2);
ok('this file: its versions are listed', await p.locator('#ver-list .ver').count() >= 2, await list());
ok('a version says what changed', await until(async () => /changed \d+ line|You|Okafor|Brandt/.test(await list())), await list());
// a version of the file
await p.fill('#ver-name', 'Before the abstract'); await p.click('#ver-save'); ok('a named version of the file', await until(async () => /Before the abstract/.test(await list())), await list());
await edit('main.tex', 'ZZZ '); await p.locator('#ver-list .ver', { hasText: 'Before the abstract' }).click(); await p.waitForTimeout(150);
ok('the sheet shows the difference and has Copy and Restore', await p.isVisible('#ver-dlg') && /ZZZ/.test(await p.innerText('#ver-diff')) && await p.isVisible('#ver-copy') && await p.innerText('#ver-restore') === 'Restore');
await p.click('#ver-restore'); await p.waitForTimeout(250); ok('restored at once', !(await text('main.tex')).startsWith('ZZZ')); await p.click('#toast .btn'); await p.waitForTimeout(120); ok('Undo takes the restore back', (await text('main.tex')).startsWith('ZZZ'));
await p.evaluate(() => [...window.__t.P().files.values()].find((F) => F.name === 'main.tex').ytext.delete(0, 4));
// the whole project
await tab('project'); ok('whole project: starts empty and says what it is for', /No versions of the whole project yet/.test(await list()));
const main0 = await text('main.tex'), bib0 = await text('references.bib');
await p.fill('#ver-name', 'Sent to supervisor'); await p.keyboard.press('Enter');
ok('listed with its name and the number of files', await until(async () => /Sent to supervisor[\s\S]*\d+ files/.test(await list())), await list());
const stored = await p.evaluate(() => [...(window.__b || []), ...(window.__s || [])].filter(([path, d]) => /\/versions\//.test(path) && d.snapId)); // batches first, as they are written first
ok('every text file is stored once under one id', new Set(stored.map(([, d]) => d.snapId)).size === 1 && stored.length >= 2 && stored.filter(([, d]) => d.snap === true).length === 1, stored.map(([x]) => x));
ok('in the old form, the list of files last', stored.at(-1)[1].snap === true && stored.at(-1)[1].label === 'Project: Sent to supervisor' && Array.isArray(stored.at(-1)[1].snapFiles));
await edit('main.tex', 'AAA '); await edit('references.bib', '% changed\n');
await p.click('#ver-list .ver'); await p.waitForTimeout(300);
ok('the sheet says what would change in each file', /main\.tex\s+1 line would come back/.test(await p.innerText('#ver-diff')) && /references\.bib/.test(await p.innerText('#ver-diff')) && await p.innerText('#ver-restore') === 'Restore all files' && !await p.isVisible('#ver-copy'), await p.innerText('#ver-diff'));
await p.click('#ver-restore'); ok('both files are back', await until(async () => await text('main.tex') === main0 && await text('references.bib') === bib0));
ok('and it says how many', /Restored 2 files/.test(await p.innerText('#toast')), await p.innerText('#toast'));
ok('the state before was kept as a version', await until(async () => /Before restore/.test(await list())), await list());
await p.click('#toast .btn'); await p.waitForTimeout(150); ok('Undo', (await text('main.tex')).startsWith('AAA ') && (await text('references.bib')).startsWith('% changed'));
await p.evaluate(() => { for (const [n, k] of [['main.tex', 4], ['references.bib', 10]]) [...window.__t.P().files.values()].find((F) => F.name === n).ytext.delete(0, k); });
await p.locator('#ver-list .ver', { hasText: 'Sent to supervisor' }).click(); await p.waitForTimeout(300); ok('nothing changed since: nothing to restore', !await p.isVisible('#ver-restore')); await p.keyboard.press('Escape');
await tab('file'); ok('the file lists it under its name', /Project: Sent to supervisor/.test(await list()), await list());
// somebody who may only read
const r = await open('?as=brandt#/p/demo', { w: 1440, wait: 1500 });
if (await r.evaluate(() => window.__t.P().readOnly)) { await r.evaluate(() => window.__t.openPanel('history')); await r.waitForTimeout(300); await r.click('#ver-list .ver >> nth=1'); await r.waitForTimeout(150); ok('a reader can look, not restore', await r.isVisible('#ver-dlg') && !await r.isVisible('#ver-restore') && !await r.isVisible('#ver-save')); }
await done();
