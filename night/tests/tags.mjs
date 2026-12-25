// Tags and Archive: private to a person, in the sidebar, by menu, by dragging.
import { open, ok, until, done } from './kit.mjs';
const p = await open();
const names = () => p.locator('.proj-card .name').allTextContents(), row = (t) => p.locator(`.proj-card:has-text("${t}")`);
const menu = async (t) => { await row(t).hover(); await row(t).locator('[data-menu]').click(); await p.waitForTimeout(50); }, act = async (t, a) => { await menu(t); await p.click(`.menu [data-act=${a}]`); await p.waitForTimeout(120); };
const saved = () => p.evaluate(() => (window.__s || []).filter(([path]) => path === 'userprefs/u1').map(([, d]) => d).at(-1));
const all = (await names()).length;
await p.hover('#dash-nav h3'); await p.click('#tag-add'); ok('a new tag is typed in the sidebar', await p.evaluate(() => document.activeElement.className) === 'np-in');
await p.keyboard.type('Thesis'); await p.keyboard.press('Enter'); await p.waitForTimeout(120);
ok('it is there, with a colour', /Thesis/.test(await p.innerText('#dash-nav')) && /^#/.test((await saved()).tags[0].color));
await p.hover('#dash-nav h3'); await p.click('#tag-add'); await p.keyboard.type('thesis'); await p.keyboard.press('Enter'); await p.waitForTimeout(80); ok('the same name twice is refused, next to the field', /already have a tag/.test(await p.innerText('.np-err'))); await p.keyboard.press('Escape');
await act('PhD thesis', 'tags'); await p.click('.menu [role=menuitemcheckbox]'); await p.waitForTimeout(80); ok('the tag menu stays open and shows the tick', await p.getAttribute('.menu [role=menuitemcheckbox]', 'aria-checked') === 'true');
await p.click('.menu [data-act=newtag]'); await p.keyboard.type('Paper'); await p.keyboard.press('Enter'); await p.waitForTimeout(120);
ok('a tag made from a project goes on it', /Thesis/.test(await row('PhD thesis').textContent()) && /Paper/.test(await row('PhD thesis').textContent()));
let s = await saved(); ok('stored in the person\'s own document, in the old form', s.tags.length === 2 && s.assign.p2.length === 2 && Array.isArray(s.archived) && Object.keys(s).sort().join() === 'archived,assign,tags', s);
await act('PhD thesis', 'tags'); await p.click('.menu [role=menuitemcheckbox] >> nth=1'); await p.keyboard.press('Escape');
await act('Group meeting', 'tags'); await p.click('.menu [role=menuitemcheckbox] >> nth=1'); await p.keyboard.press('Escape');
await p.click('#dash-nav [data-tag] >> nth=0'); let n = await names(); ok('a tag filters', n.length === 1 && n[0] === 'PhD thesis' && await p.innerText('#dash-title') === 'Thesis', n);
await p.click('#dash-nav [data-tag] >> nth=1'); n = await names(); ok('another tag', n.length === 1 && n[0].startsWith('Group'), n);
await p.click('#dash-nav [data-f=all]'); await p.fill('#dash-search', 'paper'); n = await names(); ok('search finds tags', n.length === 1 && n[0].startsWith('Group'), n); await p.fill('#dash-search', '');
await row('Travel').dragTo(p.locator('#dash-nav [data-tag] >> nth=1')); await p.waitForTimeout(150); ok('dragging a project onto a tag', /Paper/.test(await row('Travel').textContent()));
// the tag's own menu
await p.click('#dash-nav [data-tag] >> nth=0', { button: 'right' }); await p.click('.swatches [data-c="#a855d8"]'); await p.waitForTimeout(100); ok('recolour', (await saved()).tags[0].color === '#a855d8');
await p.click('#dash-nav [data-tag] >> nth=0', { button: 'right' }); await p.click('.menu [data-act=tag-rename]'); await p.keyboard.type('Dissertation'); await p.keyboard.press('Enter'); await p.waitForTimeout(120); ok('rename', /Dissertation/.test(await row('PhD thesis').textContent()));
await p.click('#dash-nav [data-tag] >> nth=1', { button: 'right' }); await p.click('.menu [data-act=tag-delete]'); await p.waitForTimeout(120); ok('delete at once', !/Paper/.test(await row('Travel').textContent()) && (await saved()).tags.length === 1);
await p.click('#toast .btn'); await p.waitForTimeout(120); ok('Undo brings the tag back on its projects', /Paper/.test(await row('Travel').textContent()) && /Paper/.test(await row('Group').textContent()));
// tags from before the new design keep working
await p.evaluate(() => window.__put('userprefs/u1', { tags: [{ id: 'o', name: 'Old', color: '#1b4bc2' }], assign: { p2: ['o'] }, archived: [] })); await p.waitForTimeout(100); ok('an old tag is shown in the new blue and stays as it is stored', /0a84ff/.test(await row('PhD thesis').locator('.dot').getAttribute('style')));
// archive
await act('PhD thesis', 'archive'); ok('archiving takes it out of All', !(await names()).includes('PhD thesis') && (await names()).length === all - 1 && (await saved()).archived.includes('p2'));
await p.click('#dash-nav [data-f=mine]'); ok('and out of Owned', !(await names()).includes('PhD thesis'));
await p.click('#dash-nav [data-f=archived]'); ok('Archived lists it', (await names()).join() === 'PhD thesis');
await act('PhD thesis', 'unarchive'); await p.click('#dash-nav [data-f=all]'); ok('and it comes back', (await names()).includes('PhD thesis'));
await row('Travel').dragTo(p.locator('#dash-nav [data-f=archived]')); await p.waitForTimeout(150); ok('dragging onto Archived', !(await names()).includes('Travel grant letter')); await p.click('#toast .btn'); await p.waitForTimeout(100); ok('Undo', (await names()).includes('Travel grant letter'));
await menu('Response'); ok('a read-only project can be tagged and archived too', await p.isVisible('.menu [data-act=tags]') && await p.isVisible('.menu [data-act=archive]')); await p.keyboard.press('Escape');
// small windows have no sidebar: the title is the menu
const q = await open('?like', { w: 390, h: 844, touch: true });
await q.click('#dash-title'); await q.waitForTimeout(350); ok('phone: the title opens lists and tags', await q.isVisible('.menu.low') && /Journal/.test(await q.innerText('.menu')) && /Trash/.test(await q.innerText('.menu')));
await q.locator('.menu [role=menuitemcheckbox]', { hasText: 'Teaching' }).click(); await q.waitForTimeout(150); ok('phone: a tag filters', await q.innerText('#dash-title') === 'Teaching' && await q.locator('.proj-card').count() === 2);
await done();
