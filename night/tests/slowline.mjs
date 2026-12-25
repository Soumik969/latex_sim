// A slow line, no connection at all, and a server that says no: things still happen at once, nothing keeps spinning, nothing is lost.
import { open, ok, until, done } from './kit.mjs';
const quick = async (x, f, ms = 700) => { const t = Date.now(), v = await until(f, ms); return v ? Date.now() - t : 0; };
const names = (x) => x.locator('.proj-card .name').allTextContents(), menu = async (x, t, a) => { const r = x.locator(`.proj-card:has-text("${t}")`); await r.hover(); await r.locator('[data-menu]').click(); await x.click(`.menu [data-act=${a}]`); };
// projects, every answer takes 4 seconds
const p = await open('?slow=4000', { wait: 5200 });
await menu(p, 'Travel', 'delete'); ok('Trash: gone at once, with Undo', await quick(p, async () => !(await names(p)).includes('Travel grant letter') && await p.isVisible('#toast .btn')));
await p.waitForTimeout(4300); ok('and it does not come back when the server answers', !(await names(p)).includes('Travel grant letter') && /Trash\s*2/.test(await p.innerText('#dash-nav [data-f=trash]')), await p.innerText('#dash-nav'));
await p.click('#toast .btn'); ok('Undo brings it back at once', await quick(p, async () => (await names(p)).includes('Travel grant letter')));
await menu(p, 'PhD', 'rename'); await p.keyboard.type('A new name'); await p.keyboard.press('Enter'); ok('a new name is there at once', await quick(p, async () => (await names(p)).includes('A new name')));
// editor without a connection: the server never answers
const e = await open('#/p/demo', { w: 1440, wait: 1500 }); await e.evaluate(() => { window.__offline = true; });
const rows = () => e.locator('#file-list .fname').allTextContents(), text = () => e.evaluate(() => { const P = window.__t.P(); return P.files.get(P.meta.mainFile).ytext.toString(); });
await e.click('#btn-add'); await e.click('.menu [data-act=newfile]'); await e.keyboard.type('offline'); await e.keyboard.press('Enter'); ok('a new file opens without waiting', await quick(e, async () => (await rows()).includes('offline.tex') && /offline\.tex/.test(await e.innerText('#tabs [aria-selected=true]')), 900));
await e.click('.cm-content'); await e.keyboard.type('Written on a train'); ok('and can be written in', /Written on a train/.test(await e.innerText('.cm-content')));
await e.locator('#file-list li[role]', { hasText: 'main.tex' }).click(); await e.waitForTimeout(200);
await e.evaluate(() => window.__t.openPanel('review')); const c = e.locator('#panel-review .cmt').first(), n = await e.locator('#panel-review .cmt').count(); await c.locator('[data-cact=resolve]').click(); ok('a comment is resolved at once, with Undo', await quick(e, async () => await e.locator('#panel-review .cmt').count() === n - 1 && await e.isVisible('#toast .btn'))); await e.click('#toast .btn'); ok('Undo', await quick(e, async () => await e.locator('#panel-review .cmt').count() === n));
const was = await text(); await e.evaluate(() => window.__t.openPanel('search')); await e.fill('#find-q', 'lipsum'); await e.waitForTimeout(260); await e.fill('#find-rep', 'blindtext'); await e.click('#find-rep-all'); ok('replacing in all files does not hang', await until(async () => !(await text()).includes('lipsum') && await e.evaluate(() => !document.querySelector('#find-rep-all').classList.contains('busy')), 9000)); await e.click('#toast .btn'); ok('Undo', await quick(e, async () => await text() === was));
ok('it says that changes are kept here', /sav|kept|offline|wait/i.test(await e.innerText('#save-state')), await e.innerText('#save-state'));
// the server says no: the old state comes back and it is said
const r = await open(''); await r.evaluate(() => { window.__refuse = 'permission-denied'; });
await menu(r, 'Travel', 'delete'); ok('refused: the project is back', await until(async () => (await names(r)).includes('Travel grant letter'), 2000) && !/auth|permission-denied/.test(await r.innerText('#toast')) && (await r.innerText('#toast')).length > 10, await r.innerText('#toast'));
await menu(r, 'PhD', 'rename'); await r.keyboard.type('Not allowed'); await r.keyboard.press('Enter'); ok('refused: the old name is back', await until(async () => (await names(r)).includes('PhD thesis'), 2500), await names(r));
await done();
