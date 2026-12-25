// The projects page: lists, sorting, menus, choosing several, keyboard, downloads, "last modified", widths.
import { open, ok, near, until, done, B } from './kit.mjs';
const p = await open();
const names = () => p.locator('.proj-card .name').allTextContents();
const writes = () => p.evaluate(() => window.__w || []);
const row = (t) => p.locator(`.proj-card:has-text("${t}")`);
const menu = async (t) => { await row(t).hover(); await row(t).locator('[data-menu]').click(); await p.waitForTimeout(60); };
const act = async (t, a) => { await menu(t); await p.click(`.menu [data-act=${a}]`); await p.waitForTimeout(150); };
const dl = async (f) => { const [d] = await Promise.all([p.waitForEvent('download'), f()]); return d.suggestedFilename(); };
let n = await names();
ok('newest change first', n[0].startsWith('Thermal') && n[1] === 'PhD thesis' && n.at(-1) === 'Travel grant letter', n);
await p.click('#dash-nav [data-f=mine]'); ok('owned by me', (await names()).length === 4 && await p.innerText('#dash-title') === 'Owned by me');
await p.click('#dash-nav [data-f=shared]'); ok('shared with me', (await names()).length === 2);
await p.click('#dash-nav [data-f=all]');
ok('counts in the sidebar', /All projects\s*6/.test(await p.innerText('#dash-nav [data-f=all]')) && /Trash\s*1/.test(await p.innerText('#dash-nav [data-f=trash]')));
await p.click('#dash-cols [data-sort=name]'); n = await names(); ok('sort by name', n[0].startsWith('GaAs') && n.at(-1) === 'Travel grant letter', n);
await p.reload(); await p.waitForTimeout(900); ok('sorting is remembered', (await names())[0].startsWith('GaAs') && /on/.test(await p.getAttribute('#dash-cols [data-sort=name]', 'class')));
await p.click('#dash-cols [data-sort=owner]'); ok('sort by owner', (await names()).length === 6 && (await names()).at(-1).startsWith('Group')); await p.click('#dash-cols [data-sort=when]');
// search
await p.keyboard.press('/'); ok('/ goes to the search', await p.evaluate(() => document.activeElement.id) === 'dash-search');
await p.keyboard.type('okafor'); await p.waitForTimeout(80); ok('search finds owners', (await names()).length === 1); await p.keyboard.press('Escape'); ok('Esc clears the search', (await names()).length === 6);
await p.fill('#dash-search', 'zzz'); ok('nothing found says so', /No projects match “zzz”/.test(await p.innerText('#dash-empty'))); await p.click('#dash-empty button'); ok('and offers the way out', (await names()).length === 6 && await p.inputValue('#dash-search') === '');
// menus
await menu('PhD thesis'); ok('menu opens', await p.isVisible('.menu'));
await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); ok('arrow keys move in the menu', await p.evaluate(() => document.activeElement.dataset.act) === 'rename');
await p.keyboard.press('Escape'); ok('Esc closes it and the focus goes back', !await p.isVisible('.menu') && await p.evaluate(() => 'menu' in document.activeElement.dataset));
await menu('PhD thesis'); await row('PhD thesis').locator('[data-menu]').click(); ok('pressing the button again closes it', !await p.isVisible('.menu'));
await menu('PhD thesis'); await p.mouse.click(700, 700); ok('clicking elsewhere closes it', !await p.isVisible('.menu') && !p.url().includes('/p/'));
await menu('Response'); ok('read-only project: no rename, share or Trash', await p.locator('.menu :is([data-act=rename],[data-act=invite],[data-act=delete])').count() === 0 && await p.isVisible('.menu [data-act=leave]')); await p.keyboard.press('Escape');
await p.setViewportSize({ width: 1300, height: 460 }); await menu('Travel'); const m = await p.locator('.menu').boundingBox(); ok('menu stays on the screen', m.y >= 0 && m.y + m.height <= 460 && m.x + m.width <= 1300, m); await p.keyboard.press('Escape'); await p.setViewportSize({ width: 1300, height: 900 });
await row('GaAs').locator('.name').click({ button: 'right' }); ok('right click opens the menu at the pointer', await p.isVisible('.menu')); await p.keyboard.press('Escape');
// names, leaving
await act('PhD thesis', 'rename'); ok('the name is typed where it stands', await p.evaluate(() => document.activeElement.className) === 'np-in' && await p.inputValue('.np-in') === 'PhD thesis');
await p.evaluate(() => window.__put('projects/p3', { name: 'Group meeting slides, winter' })); await p.waitForTimeout(100); ok('a change by somebody else does not close the field', await p.isVisible('.np-in'));
await p.keyboard.type('My thesis'); await p.keyboard.press('Enter'); await p.waitForTimeout(120); ok('rename saves', (await writes()).some((w) => w[0] === 'projects/p2' && w[1] === 'name' && w[2].name === 'My thesis') && (await names()).includes('My thesis') && !p.url().includes('/p/'));
ok('and the other change is there', (await names()).includes('Group meeting slides, winter'));
await act('My thesis', 'rename'); await p.keyboard.type('Nope'); await p.keyboard.press('Escape'); await p.waitForTimeout(80); ok('Esc keeps the old name', (await names()).includes('My thesis'));
const n0 = (await writes()).length; await act('Group meeting', 'leave'); ok('leaving asks first', /Leave “Group/.test(await p.innerText('dialog[open]'))); await p.click('dialog[open] [data-v=cancel]'); await p.waitForTimeout(80); ok('cancel does nothing', (await writes()).length === n0);
await act('Group meeting', 'leave'); await p.click('dialog[open] [data-v=go]'); await p.waitForTimeout(150); ok('leaving takes only me out', (await writes()).some((w) => w[0] === 'projects/p3' && w[1] === 'members,viewers,commenters') && !(await names()).some((x) => x.startsWith('Group')));
let f = await dl(() => act('Thermal', 'zip')); ok('download one', f === 'Thermal_drift_in_gated_quantum_dots.zip', f);
// several
await row('Thermal').locator('.pic').click(); await row('Response').locator('.pic').click();
ok('two chosen', (await p.innerText('#pick-bar')).startsWith('2 selected') && !p.url().includes('/p/'));
ok('Trash is grey with somebody else\'s project, and says why', await p.getAttribute('#pick-bar [data-b=trash]', 'aria-disabled') === 'true' && /own projects/.test(await p.evaluate(() => { const b = document.querySelector('#pick-bar [data-b=trash]'); return b.title || b.dataset.tip; })));
f = await dl(() => p.click('#pick-bar [data-b=zip]')); ok('download several as one', f === 'TeXTogether-projects.zip', f);
await until(async () => !await p.isVisible('#pick-bar'));
await row('Thermal').locator('.pic').click(); await row('Travel').locator('.pic').click({ modifiers: ['Shift'] }); ok('Shift chooses a range', (await p.innerText('#pick-bar b')) === '5 selected', await p.innerText('#pick-bar b')); await p.keyboard.press('Escape'); ok('Esc clears', !await p.isVisible('#pick-bar'));
// keyboard only
await p.focus('.proj-card .nm'); await p.keyboard.press('ArrowDown'); ok('arrows move in the list', await p.evaluate(() => document.activeElement.closest('.proj-card').dataset.pid) === 'p2');
await p.keyboard.press(' '); ok('Space chooses', await p.isVisible('#pick-bar')); await p.keyboard.press('Escape');
await p.keyboard.press('F2'); ok('F2 renames', await p.isVisible('.np-in')); await p.keyboard.press('Escape'); await p.waitForTimeout(50); ok('the focus is back on the row', await p.evaluate(() => document.activeElement.closest('.proj-card')?.dataset.pid) === 'p2');
await p.keyboard.press('Enter'); await p.waitForTimeout(500); ok('Enter opens', p.url().endsWith('#/p/p2')); await p.goto(`${B}#/`); await p.waitForTimeout(500);
await p.click('#btn-me'); f = await dl(() => p.click('.menu [data-act=backup]')); ok('back up all', /^TeXTogether-backup-/.test(f), f);
// share, open, last modified
await act('Thermal', 'invite'); await p.waitForTimeout(1200); ok('Share… opens the project with Share showing', p.url().endsWith('#/p/demo') && await p.isVisible('#share-pop'));
await p.goto(`${B}#/`); await p.waitForTimeout(500);
const wb = await row('Thermal').locator('.when').boundingBox(); await p.mouse.click(wb.x + 20, wb.y + 8); await p.waitForTimeout(900); ok('the whole row opens it, without Share', p.url().endsWith('#/p/demo') && !await p.isVisible('#share-pop'));
const W = async () => (await writes()).filter((w) => w[0] === 'projects/demo' && w[1] === 'updated,updatedBy').length;
ok('just opening is not a change', await W() === 0);
await p.click('.cm-content'); await p.keyboard.type('a'); await p.waitForTimeout(1400); ok('the first edit is recorded', await W() === 1);
for (let i = 0; i < 2; i++) { await p.keyboard.type('b'); await p.waitForTimeout(1150); } ok('more typing adds no writes', await W() === 1);
await p.goto(`${B}#/`); await p.waitForTimeout(500); ok('leaving records the latest edit', await W() === 2);
ok('the row says so', /Just now\s+You/.test(await row('Thermal').locator('.when').innerText()), await row('Thermal').locator('.when').innerText());
// drawing again by somebody else keeps the scroll and the focus
const q = await open('?projects=200', { h: 700 });
ok('200 projects', await q.locator('.proj-card').count() === 200);
await q.evaluate(() => { document.querySelector('#dash-main').scrollTop = 3000; }); await q.waitForTimeout(150);
await q.locator('.proj-card .nm').nth(60).focus(); const s0 = await q.evaluate(() => document.querySelector('[data-pid=n60]').getBoundingClientRect().top);
await q.evaluate(() => window.__put('projects/n61', { name: 'Changed by somebody' })); await q.waitForTimeout(120);
ok('nothing jumps when somebody else changes a project', near(await q.evaluate(() => document.querySelector('[data-pid=n60]').getBoundingClientRect().top), s0) && await q.evaluate(() => document.activeElement.matches('.nm')) && (await q.locator('.proj-card .name').allTextContents()).includes('Changed by somebody'));
ok('the head becomes small when you scroll', /small/.test(await q.getAttribute('#dash-head', 'class')) && near((await q.locator('#dash-head').boundingBox()).height, 52, 2));
const one = await open('?projects=1'); ok('one project', await one.locator('.proj-card').count() === 1);
const like = await open('?like', { w: 1440 }); ok('12 projects fit without scrolling', await like.evaluate(() => [...document.querySelectorAll('.proj-card')].filter((x) => x.getBoundingClientRect().bottom <= innerHeight).length) === 12);
// no sideways scrolling at any width
for (const w of [320, 360, 390, 480, 600, 760, 761, 820, 900, 1024, 1100, 1280, 1920]) {
  await p.setViewportSize({ width: w, height: 800 }); await p.waitForTimeout(60);
  const o = await p.evaluate(() => { const v = document.querySelector('#dash-main'), R = innerWidth; return [document.documentElement.scrollWidth - innerWidth, v.scrollWidth - v.clientWidth, [...v.querySelectorAll('*')].filter((e) => !e.closest('svg, .cut, .sub') && e.getClientRects().length && e.getBoundingClientRect().right > R + 1).map((e) => e.className || e.tagName).slice(0, 3)]; });
  if (o[0] > 0 || o[1] > 0 || o[2].length) ok(`fits at ${w}`, false, o);
}
await done();
