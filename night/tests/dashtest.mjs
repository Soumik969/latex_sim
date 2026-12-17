import { launch } from './browser.mjs';
import { chromium } from 'playwright-core';
let bad = 0;
const ok = (n, v, x = '') => { if (!v) bad++; console.log((v ? 'ok   ' : 'FAIL ') + n, x); };
const b = await launch();
const c = await b.newContext({ viewport: { width: 1300, height: 900 }, acceptDownloads: true });
const p = await c.newPage();
p.on('pageerror', (e) => { bad++; console.log('ERR', e.message); });
let answer = null, asked = '';
p.on('dialog', (d) => { asked = d.message(); answer === null ? d.dismiss() : d.accept(answer); });
const B = 'http://127.0.0.1:8080/';
const names = () => p.locator('.proj-card a').allInnerTexts();
const writes = () => p.evaluate(() => window.__w || []);
const row = (t) => p.locator(`.proj-card:has-text("${t}")`);
const menu = async (t) => { await row(t).locator('[data-menu]').click(); await p.waitForTimeout(80); };
const act = async (t, a) => { await menu(t); await p.click(`#row-menu [data-act=${a}]`); await p.waitForTimeout(200); };
await p.goto(B); await p.waitForTimeout(1000);
let n = await names();
ok('newest change first', n[0].startsWith('Thermal') && n[1] === 'PhD thesis' && n.at(-1) === 'Travel grant letter');
await p.click('#dash-nav [data-f=mine]'); ok('Owned by you', (await names()).length === 4);
await p.click('#dash-nav [data-f=shared]'); ok('Shared with you', (await names()).length === 2);
ok('count line', /2 of 6 projects/.test(await p.innerText('#dash-sub')));
await p.click('#dash-nav [data-f=all]');
await p.selectOption('#dash-sort', 'name'); n = await names(); ok('sort by name', n[0].startsWith('GaAs') && n.at(-1) === 'Travel grant letter');
await p.reload(); await p.waitForTimeout(1000); ok('sort remembered', (await names())[0].startsWith('GaAs') && await p.inputValue('#dash-sort') === 'name');
await p.selectOption('#dash-sort', 'owner'); ok('sort by owner', (await names()).length === 6); await p.selectOption('#dash-sort', 'when');
// menus
await menu('PhD thesis'); ok('menu opens', await p.isVisible('#row-menu'));
await p.keyboard.press('ArrowDown'); ok('arrow keys move in the menu', await p.evaluate(() => document.activeElement.dataset.act) === 'rename');
await p.keyboard.press('Escape'); ok('Escape closes it', !await p.isVisible('#row-menu') && await p.evaluate(() => 'menu' in document.activeElement.dataset));
await menu('PhD thesis'); await p.mouse.click(40, 400); ok('clicking elsewhere closes it', !await p.isVisible('#row-menu') && !p.url().includes('/p/'));
await menu('Response'); ok('view-only project: no rename or invite', await p.locator('#row-menu [data-act=rename],#row-menu [data-act=invite],#row-menu [data-act=delete]').count() === 0); await p.keyboard.press('Escape');
await menu('Travel'); const m = await p.locator('#row-menu').boundingBox(); ok('menu stays on screen in the last row', m.y >= 0 && m.y + m.height <= 900 && m.x + m.width <= 1300); await p.keyboard.press('Escape');
answer = 'My thesis'; await act('PhD thesis', 'rename'); ok('rename saves', (await writes()).some((w) => w[0] === 'projects/p2' && w[1] === 'name') && !p.url().includes('/p/'));
answer = null; const n0 = (await writes()).length; await act('Group meeting', 'leave'); ok('leave asks; cancel does nothing', /Leave "Group/.test(asked) && (await writes()).length === n0);
answer = ''; await act('Group meeting', 'leave'); ok('leave removes only me', (await writes()).some((w) => w[0] === 'projects/p3' && w[1] === 'members,viewers,commenters'));
answer = null; await act('Travel', 'delete'); ok('delete moves to Trash', !(await names()).includes('Travel grant letter') && !p.url().includes('/p/'));
const dl = async (f, to) => { const [d] = await Promise.all([p.waitForEvent('download'), f()]); await d.saveAs(to); return d.suggestedFilename(); };
let f = await dl(() => act('Thermal', 'zip'), 'one.zip'); ok('download one', f === 'Thermal_drift_in_gated_quantum_dots.zip', f);
await p.setViewportSize({ width: 1300, height: 500 }); await menu('Thermal'); await p.evaluate(() => { document.querySelector('#view-dash').scrollTop += 60; }); await p.waitForTimeout(100);
const g = await p.evaluate(() => { const m = document.querySelector('#row-menu').getBoundingClientRect(), q = document.querySelector('[data-menu].on')?.getBoundingClientRect(); return q ? Math.min(Math.abs(m.top - q.bottom), Math.abs(q.top - m.bottom)) : -1; });
ok('menu follows its button while scrolling', g >= 0 && g < 12, g); await p.keyboard.press('Escape'); await p.setViewportSize({ width: 1300, height: 900 });
// ticking
await row('Thermal').locator('input').click(); await row('Group').locator('.c-pick').click({ position: { x: 3, y: 5 } });
ok('two ticked', (await p.innerText('#pick-bar')).startsWith('2 selected') && !p.url().includes('/p/'));
f = await dl(() => p.click('#pick-zip'), 'two.zip'); ok('download ticked', f === 'TeXTogether-projects.zip', f);
await p.click('#pick-all'); ok('tick all', (await p.innerText('#pick-bar b')) === '5 selected'); await p.click('#pick-clear'); ok('clear', !await p.isVisible('#pick-bar'));
await p.click('#btn-me'); f = await dl(() => p.click('#btn-backup-all'), 'all.zip'); ok('back up all', /^TeXTogether-backup-/.test(f), f);
// starting
ok('6 starts shown', await p.locator('.start:visible').count() === 6); await p.click('#btn-more-starts'); ok('show all templates', await p.locator('.start:visible').count() === 11);
ok('template pictures load', await p.evaluate(async () => { const i = [...document.querySelectorAll('.start img')]; await Promise.all(i.map((x) => x.decode())); return i.every((x) => x.naturalWidth); }));
await p.click('.start[data-tpl=cv]'); ok('template is preselected', await p.isVisible('#new-dlg') && await p.locator('.tpl.sel').getAttribute('data-tpl') === 'cv'); await p.keyboard.press('Escape');
const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('.start[data-zip]')]); ok('zip card opens the file picker', !!fc);
// invite, open, last modified
await act('Thermal', 'invite'); await p.waitForTimeout(1200); ok('invite opens the share window', p.url().endsWith('#/p/demo') && await p.locator('dialog[open]').count() === 1);
await p.keyboard.press('Escape'); await p.goto(B + '#/'); await p.waitForTimeout(700);
await row('Thermal').locator('.c-when').click(); await p.waitForTimeout(1200); ok('clicking the row opens it, no share window', p.url().endsWith('#/p/demo') && await p.locator('dialog[open]').count() === 0);
ok('editor keeps its own font', /Source Sans/.test(await p.evaluate(() => getComputedStyle(document.querySelector('#view-editor .topbar')).fontFamily)));
const W = async () => (await writes()).filter((w) => w[0] === 'projects/demo' && w[1] === 'updated,updatedBy').length;
ok('just opening does not count as a change', await W() === 0);
await p.click('.cm-content'); await p.keyboard.type('a'); await p.waitForTimeout(1500); ok('first edit is recorded', await W() === 1);
for (let i = 0; i < 3; i++) { await p.keyboard.type('b'); await p.waitForTimeout(1200); } ok('more typing adds no writes', await W() === 1);
await p.goto(B + '#/'); await p.waitForTimeout(700); ok('leaving records the latest edit', await W() === 2);
ok('row then says just now by you', /just now\s+by you/.test(await row('Thermal').locator('.c-when').innerText()), JSON.stringify(await row('Thermal').locator('.c-when').innerText()));
// no sideways scrolling at any width
for (const w of [320, 360, 390, 480, 600, 760, 761, 820, 900, 901, 1024, 1280, 1920]) {
  await p.setViewportSize({ width: w, height: 800 }); await p.waitForTimeout(60);
  const o = await p.evaluate(() => { const v = document.querySelector('#view-dash'); const R = v.clientWidth; const out = [...v.querySelectorAll('.dash *, .topbar *')].filter((e) => !e.closest('.starts, svg, .menu, .proj-card a') && e.getClientRects().length && e.getBoundingClientRect().right > R + 1).map((e) => e.className || e.tagName); return [v.scrollWidth - v.clientWidth, out.slice(0, 3)]; });
  if (o[0] > 0 || o[1].length) ok('fits at ' + w, false, JSON.stringify(o));
}
console.log(bad ? bad + ' FAILED' : 'all passed');
await b.close();
