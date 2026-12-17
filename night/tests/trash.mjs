import { launch } from './browser.mjs';
import { chromium } from 'playwright-core';
let bad = 0;
const ok = (n, v, x = '') => { if (!v) bad++; console.log((v ? 'ok   ' : 'FAIL ') + n, x); };
const b = await launch();
const c = await b.newContext({ viewport: { width: 1300, height: 900 } });
const p = await c.newPage();
p.on('pageerror', (e) => { bad++; console.log('ERR', e.message); });
let answer = null, asked = '';
p.on('dialog', (d) => { asked = d.message(); answer === null ? d.dismiss() : d.accept(answer); });
const B = 'http://127.0.0.1:8080/';
const names = () => p.locator('.proj-card :is(a,.name)').allInnerTexts();
const row = (t) => p.locator(`.proj-card:has-text("${t}")`);
const act = async (t, a) => { await row(t).locator('[data-menu]').click(); await p.waitForTimeout(80); await p.click(`#row-menu [data-act=${a}]`); await p.waitForTimeout(300); };
await p.goto(B); await p.waitForTimeout(1200);
let n = await names();
ok('trashed projects hidden from All', !n.includes('Old poster draft') && !n.includes('Their trashed thing'), n.join('|'));
ok('31-day-old trash purged', (await p.evaluate(() => window.__d || [])).includes('projects/p8'));
ok('Trash tab shown with count', await p.isVisible('#dash-nav [data-f=trash]') && (await p.innerText('#dash-nav [data-f=trash] span')) === '1');
await p.click('#dash-nav [data-f=trash]'); await p.waitForTimeout(100);
n = await names();
ok('Trash lists only my trashed project', n.length === 1 && n[0] === 'Old poster draft', n.join('|'));
ok('Trash row says gone in 27 days', /Deleted 3 days ago\s*gone in 27 days/.test(await row('Old poster draft').locator('.c-when').innerText()), await row('Old poster draft').locator('.c-when').innerText());
await row('Old poster draft').locator('.c-title').click(); await p.waitForTimeout(100);
ok('clicking a trash row opens its menu', (await p.locator('#row-menu:not(.hidden) [data-act]').allInnerTexts()).join('|') === 'Restore|Download as .zip|Delete forever');
await p.keyboard.press('Escape');
await act('Old poster draft', 'restore'); await p.waitForTimeout(300);
ok('restore goes back to All when Trash empties', (await p.getAttribute('#dash-nav [data-f=all]', 'class')).includes('on') && (await names()).includes('Old poster draft'));
ok('Trash tab hidden when empty', !(await p.isVisible('#dash-nav [data-f=trash]')));
// move to trash with undo
await act('Travel grant letter', 'delete');
ok('moved to trash', !(await names()).includes('Travel grant letter'));
ok('toast has Undo', (await p.innerText('#toast')).includes('Moved "Travel grant letter" to Trash') && await p.isVisible('#toast .toast-act'));
await p.click('#toast .toast-act'); await p.waitForTimeout(300);
ok('undo restores', (await names()).includes('Travel grant letter'));
// row menu items for a normal own project
await row('PhD thesis').locator('[data-menu]').click(); await p.waitForTimeout(80);
ok('menu items', (await p.locator('#row-menu:not(.hidden) [data-act]').allInnerTexts()).join('|'), (await p.locator('#row-menu:not(.hidden) [data-act]').allInnerTexts()).join('|'));
await p.keyboard.press('Escape');
// delete forever from trash
await act('Travel grant letter', 'delete');
await p.click('#dash-nav [data-f=trash]'); await p.waitForTimeout(100);
answer = 'wrong'; await act('Travel grant letter', 'purge');
ok('wrong name keeps it', (await names()).includes('Travel grant letter') && /Delete "Travel grant letter" forever/.test(asked));
answer = 'Travel grant letter'; await act('Travel grant letter', 'purge'); await p.waitForTimeout(500);
ok('delete forever removes it', (await p.evaluate(() => window.__d || [])).includes('projects/p6'));
await p.click('#dash-nav [data-f=all]');
// copy
answer = 'Thesis copy'; await act('Thermal drift', 'copy'); await p.waitForTimeout(800);
const s = await p.evaluate(() => (window.__s || []).filter(([k]) => /^projects\/[^/]+$/.test(k)).map(([k, d]) => [k, d.name, d.engine, d.mainFile]));
ok('copy created', s.some((x) => x[1] === 'Thesis copy'), JSON.stringify(s)); const fs2 = await p.evaluate(() => (window.__s || []).filter(([k]) => /files\/[^/]+$/.test(k)).map(([k, d]) => d.name)); ok('copy has files', fs2.length, JSON.stringify(fs2)); ok('copy opened', /#\/p\//.test(await p.evaluate(() => location.hash)), await p.evaluate(() => location.hash));
// opening a trashed project by link
await p.goto(B + '#/p/p9'); await p.waitForTimeout(800);
ok('trashed project link refused', /was deleted by its owner/.test(await p.innerText('#toast')) && (await p.evaluate(() => location.hash)) === '#/', await p.innerText('#toast'));
await p.screenshot({ path: 'trash.png' });
await b.close();
console.log(bad ? `${bad} problem(s)` : 'all good');
