import { launch } from './browser.mjs';
let bad = 0;
const ok = (n, v, x = '') => { if (!v) bad++; console.log((v ? 'ok   ' : 'FAIL ') + n, x); };
const b = await launch();
const c = await b.newContext({ viewport: { width: 1400, height: 900 } });
const p = await c.newPage();
p.on('pageerror', (e) => { bad++; console.log('ERR', e.message); });
let answer = '', asked = '', confirmed = true;
p.on('dialog', (d) => { asked = d.message(); if (d.type() === 'prompt') d.accept(answer); else confirmed ? d.accept() : d.dismiss(); });
await p.goto('http://127.0.0.1:8080/#/p/demo'); await p.waitForTimeout(1500);
const text = (name) => p.evaluate((n) => { const P = window.__t.P(); return [...P.files.values()].find((F) => F.name === n)?.ytext.toString(); }, name);
const edit = (name, s) => p.evaluate(([n, s]) => { const P = window.__t.P(); const F = [...P.files.values()].find((F) => F.name === n); F.ytext.insert(0, s); }, [name, s]);
await p.evaluate(() => window.__t.openPanel('history')); await p.waitForTimeout(400);
ok('two tabs in History', await p.isVisible('.hist-tabs [data-t=file]') && await p.isVisible('.hist-tabs [data-t=project]'));
ok('per-file history still shows its list', await p.locator('#ver-list .ver').count() >= 2);
await p.click('.hist-tabs [data-t=project]'); await p.waitForTimeout(400);
ok('project tab starts empty', /No project versions yet/.test(await p.innerText('#pv-list')));
const main0 = await text('main.tex'), bib0 = await text('references.bib');
answer = 'Sent to supervisor';
await p.click('#pv-save'); await p.waitForTimeout(600);
ok('asks for a name', /Name this version/.test(asked));
ok('listed with the name and file count', /Sent to supervisor/.test(await p.innerText('#pv-list')) && /\d+ files?/.test(await p.innerText('#pv-list')), (await p.innerText('#pv-list')).replace(/\n/g, ' | '));
const stored = await p.evaluate(() => (window.__b || []).concat(window.__s || []).filter(([path]) => /\/versions\//.test(path)));
const files = stored.filter(([, d]) => d.snapId);
ok('every text file stored once with the same id', new Set(files.map(([, d]) => d.snapId)).size === 1 && files.length >= 2 && files.filter(([, d]) => d.snap === true).length === 1, files.map(([path]) => path).join(' '));
ok('manifest is written last', files.at(-1)[1].snap === true);
// change things, then restore
await edit('main.tex', 'AAA '); await edit('references.bib', '% changed\n');
await p.click('#pv-list .ver'); await p.waitForTimeout(500);
ok('dialog explains what changed', await p.isVisible('#ver-dlg') && /main\.tex: will be replaced/.test(await p.innerText('#ver-diff')) && /references\.bib: will be replaced/.test(await p.innerText('#ver-diff')), (await p.innerText('#ver-diff')).replace(/\n/g, ' | '));
ok('button says restore all', /Restore all files/.test(await p.innerText('#ver-restore')) && !await p.isVisible('#ver-copy'));
await p.screenshot({ path: 'pv-dialog-light.png' });
await p.click('#ver-restore'); await p.waitForTimeout(800);
ok('asked first, mentioning the safety version', /Before restore/.test(asked));
ok('main.tex is back', await text('main.tex') === main0);
ok('references.bib is back', await text('references.bib') === bib0);
ok('toast says how many', /Restored 2 files/.test(await p.innerText('.toast')), await p.innerText('.toast'));
const list = await p.innerText('#pv-list');
ok('a "Before restore" project version was saved', /Before restore/.test(list), list.replace(/\n/g, ' | '));
// cancelling does nothing
await edit('main.tex', 'BBB '); confirmed = false;
await p.locator('#pv-list .ver', { hasText: 'Sent to supervisor' }).click(); await p.waitForTimeout(400);
await p.click('#ver-restore'); await p.waitForTimeout(300);
ok('cancel keeps current text', (await text('main.tex')).startsWith('BBB '));
await p.keyboard.press('Escape'); confirmed = true;
// unchanged project: nothing to restore
await p.evaluate(() => { const P = window.__t.P(); const F = [...P.files.values()].find((F) => F.name === 'main.tex'); F.ytext.delete(0, 4); });
await p.locator('#pv-list .ver', { hasText: 'Sent to supervisor' }).click(); await p.waitForTimeout(400);
ok('identical project: restore hidden', !await p.isVisible('#ver-restore'), (await p.innerText('#ver-diff')).replace(/\n/g, ' | '));
await p.keyboard.press('Escape');
// per-file restore still works with its own labels
await p.click('.hist-tabs [data-t=file]'); await p.waitForTimeout(400);
ok('per-file list shows the project versions under their name', /Project: Sent to supervisor/.test(await p.innerText('#ver-list')));
await p.locator('#ver-list .ver').first().click(); await p.waitForTimeout(300);
ok('per-file dialog has its own buttons back', await p.isVisible('#ver-copy') && /Restore this version/.test(await p.innerText('#ver-restore')) || !await p.isVisible('#ver-restore'));
await p.keyboard.press('Escape');
// screenshots
for (const [w, h, dark] of [[1366, 800, false], [1366, 800, true], [390, 800, false], [390, 800, true]]) {
  await p.setViewportSize({ width: w, height: h }); await p.evaluate((d) => document.body.classList.toggle('dark', d), dark);
  await p.evaluate(() => window.__t.openPanel('history')); await p.waitForTimeout(200);
  if (await p.isVisible('.hist-tabs [data-t=project]')) await p.click('.hist-tabs [data-t=project]'); await p.waitForTimeout(400);
  await p.screenshot({ path: `pv-${w}-${dark ? 'dark' : 'light'}.png` });
}
await b.close();
console.log(bad ? `${bad} problem(s)` : 'all good');
