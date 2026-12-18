import { launch } from './browser.mjs';
let bad = 0;
const ok = (n, v, x = '') => { if (!v) bad++; console.log((v ? 'ok   ' : 'FAIL ') + n, x); };
const b = await launch();
const c = await b.newContext({ viewport: { width: 1300, height: 900 } });
const p = await c.newPage();
p.on('pageerror', (e) => { bad++; console.log('ERR', e.message); });
let answer = null; let confirmed = true;
p.on('dialog', (d) => { if (d.type() === 'prompt') d.accept(answer ?? ''); else confirmed ? d.accept() : d.dismiss(); });
await p.goto('http://127.0.0.1:8080/'); await p.waitForTimeout(1200);
const names = () => p.locator('.proj-card a').allInnerTexts();
const row = (t) => p.locator(`.proj-card:has-text("${t}")`);
const menu = async (t) => { await row(t).locator('[data-menu]').click(); await p.waitForTimeout(80); };
const act = async (t, a) => { await menu(t); await p.click(`#row-menu [data-act=${a}]`); await p.waitForTimeout(200); };
const prefsWrites = () => p.evaluate(() => (window.__s || []).filter(([path]) => path === 'userprefs/u1').map(([, d]) => d));
ok('no tag bar and no Archived tab at first', !await p.isVisible('#tag-bar') && !await p.isVisible('#dash-nav [data-f=archived]'));
const all0 = (await names()).length;
await menu('PhD thesis');
ok('menu has Tags and Archive', await p.locator('#row-menu [data-act=tags]').count() === 1 && await p.locator('#row-menu [data-act=archive]').count() === 1);
await p.click('#row-menu [data-act=tags]'); await p.waitForTimeout(200);
ok('tag dialog opens', await p.isVisible('#tag-dlg') && /PhD thesis/.test(await p.innerText('#tag-title')));
await p.fill('#tag-name', 'Thesis'); await p.click('#tag-colors [data-c="#2f855a"]'); await p.click('#tag-new button.primary'); await p.waitForTimeout(200);
ok('new tag listed and ticked for this project', await p.locator('#tag-list input:checked').count() === 1 && /Thesis/.test(await p.innerText('#tag-list')));
let w = (await prefsWrites()).at(-1);
ok('saved in the person\'s own doc, with colour', w && w.tags[0].name === 'Thesis' && w.tags[0].color === '#2f855a' && w.assign.p2.length === 1 && Array.isArray(w.archived), JSON.stringify(w));
await p.fill('#tag-name', 'Thesis'); await p.click('#tag-new button.primary'); await p.waitForTimeout(150);
ok('same name twice refused', await p.locator('#tag-list .tag-row').count() === 1);
await p.fill('#tag-name', 'Paper'); await p.click('#tag-colors [data-c="#c53030"]'); await p.click('#tag-new button.primary'); await p.waitForTimeout(150);
await p.click('#tag-list [data-t]:nth-of-type(1) >> nth=1'); await p.waitForTimeout(100); // untick the second tag again
await p.click('#tag-close'); await p.waitForTimeout(150);
ok('tag shown on the row', /Thesis/.test(await row('PhD thesis').innerText()) && !/Paper/.test(await row('PhD thesis').innerText()));
ok('tag bar appears with both tags', await p.locator('#tag-bar .tag-chip').count() === 2);
await act('Group meeting', 'tags'); await p.locator('#tag-list label:has-text("Paper") input').check(); await p.click('#tag-close'); await p.waitForTimeout(150);
await p.click('#tag-bar [data-tag] >> nth=0'); await p.waitForTimeout(150);
let n = await names(); ok('filter by tag', n.length === 1 && n[0] === 'PhD thesis', n.join());
await p.click('#tag-bar .tag-chip >> nth=1'); n = await names(); ok('switch tag', n.length === 1 && n[0].startsWith('Group meeting'), n.join());
await p.click('#tag-bar .tag-chip >> nth=1'); ok('click again clears', (await names()).length === all0);
await p.fill('#dash-search', 'paper'); await p.waitForTimeout(150); n = await names(); ok('search finds tag names', n.length === 1 && n[0].startsWith('Group meeting'), n.join()); await p.fill('#dash-search', '');
// archive
await act('PhD thesis', 'archive'); await p.waitForTimeout(150);
ok('archived project leaves All', !(await names()).includes('PhD thesis') && (await names()).length === all0 - 1);
ok('Archived tab appears with a count', await p.isVisible('#dash-nav [data-f=archived]') && (await p.innerText('#dash-nav [data-f=archived]')).includes('1'));
ok('Owned and Shared hide it too', (await (async () => { await p.click('#dash-nav [data-f=mine]'); return names(); })()).every((x) => x !== 'PhD thesis'));
await p.click('#dash-nav [data-f=archived]'); n = await names(); ok('Archived tab lists it', n.length === 1 && n[0] === 'PhD thesis' && /Thesis/.test(await row('PhD thesis').innerText()));
ok('explains itself', /Archived projects are hidden/.test(await p.innerText('#dash-sub')));
await menu('PhD thesis'); ok('menu offers Unarchive', await p.locator('#row-menu [data-act=unarchive]').count() === 1); await p.keyboard.press('Escape');
w = (await prefsWrites()).at(-1); ok('archive saved', w.archived.includes('p2'));
await p.screenshot({ path: 'tags-archived-1300-light.png' });
await act('PhD thesis', 'unarchive'); await p.waitForTimeout(150);
ok('unarchive returns it and the tab goes', (await names()).includes('PhD thesis') && !await p.isVisible('#dash-nav [data-f=archived]'), (await names()).join());
await p.click('#dash-nav [data-f=all]'); ok('back in All', (await names()).includes('PhD thesis') && (await names()).length === all0);
// read-only project can still be tagged and archived (private to the viewer)
await menu('Response'); ok('view-only project: tags and archive available', await p.locator('#row-menu [data-act=tags]').count() === 1 && await p.locator('#row-menu [data-act=archive]').count() === 1); await p.keyboard.press('Escape');
// trash unchanged, delete a tag
await act('Group meeting', 'tags'); p.once('dialog', () => {});
await p.click('#tag-list [data-del] >> nth=1'); await p.waitForTimeout(200); await p.click('#tag-close'); await p.waitForTimeout(150);
ok('deleting a tag removes it from rows and bar', await p.locator('#tag-bar .tag-chip').count() === 1 && !/Paper/.test(await row('Group meeting').innerText()));
w = (await prefsWrites()).at(-1); ok('saved without it', w.tags.length === 1 && Object.values(w.assign).flat().every((id) => w.tags.some((x) => x.id === id)));
answer = 'Dissertation'; await act('PhD thesis', 'tags'); await p.click('#tag-list [data-ren]'); await p.waitForTimeout(200);
ok('rename tag', /Dissertation/.test(await p.innerText('#tag-list'))); await p.click('#tag-close');
await p.screenshot({ path: 'tags-1300-light.png' });
// look
for (const [wd, ht, dark] of [[1300, 800, true], [390, 800, false], [390, 800, true]]) {
  await p.setViewportSize({ width: wd, height: ht }); await p.evaluate((d) => document.body.classList.toggle('dark', d), dark); await p.waitForTimeout(150);
  await p.screenshot({ path: `tags-${wd}-${dark ? 'dark' : 'light'}.png` });
  await act('PhD thesis', 'tags'); await p.waitForTimeout(150);
  const bb = await p.locator('#tag-dlg').boundingBox(); ok(`dialog fits ${wd}${dark ? ' dark' : ''}`, bb.x >= 0 && bb.x + bb.width <= wd && bb.y >= 0 && bb.y + bb.height <= ht, JSON.stringify(bb));
  await p.screenshot({ path: `tags-dlg-${wd}-${dark ? 'dark' : 'light'}.png` }); await p.keyboard.press('Escape');
}
await b.close();
console.log(bad ? `${bad} problem(s)` : 'all good');
