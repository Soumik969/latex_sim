// The editor's sidebar and layout: files (making, naming, moving, deleting, Undo, keyboard), outline, tabs, sizes, views, quick open.
import { open, ok, near, until, done } from './kit.mjs';
const p = await open('#/p/demo', { w: 1440, wait: 1500 });
const rows = () => p.locator('#file-list li[role] .fname').allInnerTexts(), li = (t) => p.locator('#file-list li[role]', { has: p.locator(`.fname:text-is("${t}")`) }), wrote = () => p.evaluate(() => (window.__w || []).filter((w) => /files\/[^/]+$/.test(w[0])).map((w) => [w[0].split('/').pop(), w[2]]));
const width = (s) => p.locator(s).boundingBox().then((b) => Math.round(b?.width || 0)), menu = async (t, a) => { await li(t).hover(); await li(t).locator('[data-act=more]').click(); await p.click(`.menu [data-act=${a}]`); await p.waitForTimeout(80); };
let r = await rows(); ok('folders first, then files', r.join() === 'figures,sections,main.tex,references.bib', r);
await li('sections').click(); ok('a folder opens', (await rows()).includes('methods.tex')); await li('sections').click(); ok('and closes', !(await rows()).includes('methods.tex')); await li('sections').click();
// naming in place
await menu('methods.tex', 'rename'); ok('the name without its ending is chosen', await p.evaluate(() => { const i = document.activeElement; return `${i.value.slice(i.selectionStart, i.selectionEnd)}|${i.value}`; }) === 'methods|methods.tex');
await p.keyboard.type('My methods'); await p.keyboard.press('Enter'); await p.waitForTimeout(80); ok('a name with a space is explained, with one that works', /spaces/.test(await p.innerText('.np-err')) && /My-methods/.test(await p.innerText('.np-err')), await p.innerText('.np-err'));
ok('the field stays open', await p.isVisible('.np-in')); await p.click('.np-err button');
ok('the proposal is taken with one click', await until(async () => (await rows()).includes('My-methods.tex')), await rows()); ok('saved with its folder', (await wrote()).some(([, d]) => d.name === 'sections/My-methods.tex'), await wrote());
await menu('main.tex', 'rename'); await p.keyboard.press('Escape'); await p.waitForTimeout(80); ok('Esc keeps the name', (await rows()).includes('main.tex') && await p.evaluate(() => !!document.activeElement.closest('#file-list')));
// new file, new folder
await p.click('#btn-add'); await p.click('.menu [data-act=newfile]'); await p.keyboard.type('appendix'); await p.keyboard.press('Enter'); ok('a new file gets .tex and opens', await until(async () => /appendix\.tex/.test(await p.innerText('#tabs .on, #tabs [aria-selected=true]'))), await p.innerText('#tabs'));
await p.click('#btn-add'); await p.click('.menu [data-act=newfolder]'); await p.keyboard.type('tables'); await p.keyboard.press('Enter'); ok('a new folder', await until(async () => (await rows()).includes('tables')));
await p.click('#btn-add'); await p.click('.menu [data-act=newfile]'); await p.keyboard.type('main.tex'); await p.keyboard.press('Enter'); await p.waitForTimeout(60); ok('a name that is taken is refused', /already/.test(await p.innerText('.np-err'))); await p.keyboard.press('Escape');
// deleting and Undo
await menu('appendix.tex', 'delete'); ok('deleted at once, with Undo', !(await rows()).includes('appendix.tex') && /Deleted appendix\.tex/.test(await p.innerText('#toast-undo'))); ok('nothing is deleted for good yet', !await p.evaluate(() => (window.__d || []).some((x) => /files\//.test(x))));
await p.click('#toast-undo .btn'); await p.waitForTimeout(100); ok('Undo', (await rows()).includes('appendix.tex')); await li('appendix.tex').click(); await p.waitForTimeout(80);
await li('main.tex').hover(); await li('main.tex').locator('[data-act=more]').click(); ok('the main file cannot be deleted, and it says why', await p.getAttribute('.menu [data-act=delete]', 'aria-disabled') === 'true' && /main file/.test(await p.evaluate(() => { const b = document.querySelector('.menu [data-act=delete]'); return b.title || b.dataset.tip || b.textContent; }))); await p.keyboard.press('Escape');
// moving
await li('references.bib').dragTo(li('tables')); ok('dragging onto a folder moves', await until(async () => (await wrote()).some(([, d]) => d.name === 'tables/references.bib')), await wrote()); await p.waitForTimeout(80);
// keyboard only
await li('main.tex').click(); await li('main.tex').focus(); await p.keyboard.press('Home'); ok('Home goes to the first', await p.evaluate(() => document.activeElement.dataset.folder) === 'figures'); await p.keyboard.press('ArrowRight'); ok('right opens a folder', (await rows()).includes('stability.png')); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowLeft'); ok('left goes to its folder', await p.evaluate(() => document.activeElement.dataset.folder) === 'figures'); await p.keyboard.press('ArrowLeft'); ok('and closes it', !(await rows()).includes('stability.png'));
await p.keyboard.type('ma'); ok('typing jumps to a name', await p.evaluate(() => document.activeElement.textContent).then((t) => t.includes('main.tex'))); await p.keyboard.press('F2'); ok('F2 renames', await p.isVisible('.np-in')); await p.keyboard.press('Escape'); await p.waitForTimeout(80);
// uploading
await p.setInputFiles('#upload-input', [{ name: 'notes.tex', mimeType: 'text/plain', buffer: Buffer.from('Hello') }, { name: 'plot.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') }]);
ok('uploading a text and a picture', await until(async () => { const x = await rows(); return x.includes('notes.tex') && x.includes('plot.png'); }), await rows()); await li('plot.png').click(); ok('the picture is shown', await until(() => p.locator('#editor img').count())); await li('main.tex').click(); await p.waitForTimeout(250);
// tabs, outline, quick open
ok('open files have tabs', /main\.tex/.test(await p.innerText('#tabs'))); await p.locator('#tabs > *', { hasText: 'plot.png' }).hover(); await p.locator('#tabs [aria-label="Close plot.png"]').click(); await p.waitForTimeout(80); ok('a tab closes', !/plot\.png/.test(await p.innerText('#tabs')));
await p.click('#outline-list li:has-text("Results")'); await p.waitForTimeout(200); ok('the outline goes to a section', /Line 28/.test(await p.innerText('#statusbar')), await p.innerText('#statusbar'));
await p.click('.cm-content'); await p.keyboard.press('Control+p'); await p.keyboard.type('method'); await p.keyboard.press('Enter'); await p.waitForTimeout(250); ok('Ctrl+P goes to a file', /methods\.tex/.test(await p.innerText('#tabs [aria-selected=true]')), await p.innerText('#tabs'));
// sizes
const s0 = await width('#sidebar'), g = await p.locator('.grip[data-g=side]').boundingBox(); await p.mouse.move(g.x + g.width / 2, 400); await p.mouse.down(); await p.mouse.move(g.x + g.width / 2 + 60, 400, { steps: 4 }); await p.mouse.up(); ok('dragging the edge of the sidebar', near(await width('#sidebar'), s0 + 60, 4), [s0, await width('#sidebar')]);
const f0 = await width('#pdf-pane'), h = await p.locator('.grip[data-g=pdf]').boundingBox(); await p.mouse.move(h.x + h.width / 2, 400); await p.mouse.down(); await p.mouse.move(h.x + h.width / 2 - 80, 400, { steps: 4 }); await p.mouse.up(); ok('dragging the edge of the PDF', near(await width('#pdf-pane'), f0 + 80, 5), [f0, await width('#pdf-pane')]);
await p.keyboard.press('Control+b'); await p.waitForTimeout(350); ok('Ctrl+B hides the sidebar', !await p.isVisible('#panel-files') || await width('#sidebar') === 0); await p.click('#btn-show-side'); await p.waitForTimeout(350); ok('its button brings it back', await p.isVisible('#file-list'));
await p.click('#view-seg [data-v=src]'); await p.waitForTimeout(80); ok('source only', !await p.isVisible('#pdf-pane') && await p.isVisible('.cm-content')); await p.click('#view-seg [data-v=pdf]'); await p.waitForTimeout(80); ok('PDF only', await p.isVisible('#pdf-pane') && !await p.isVisible('.cm-content')); await p.click('#view-seg [data-v=split]'); await p.waitForTimeout(80); ok('both', await p.isVisible('#pdf-pane') && await p.isVisible('.cm-content'));
await p.reload(); await p.waitForTimeout(1500); ok('the sizes are remembered', near(await width('#sidebar'), s0 + 60, 5), [s0, await width('#sidebar')]);
// panels
for (const n of ['search', 'issues', 'review', 'history', 'chat', 'files']) { await p.click(`#tab-${n}`); await p.waitForTimeout(60); ok(`panel ${n}`, await p.isVisible(`#panel-${n}`) && await p.locator('#sidebar .panel:visible').count() === 1); }
await p.focus('#tab-files'); await p.keyboard.press('ArrowRight'); ok('arrows go through the panels', await p.isVisible('#panel-search'));
await p.fill('#find-q', 'dot'); await p.click('#tab-chat'); await p.click('#tab-search'); ok('a panel keeps what was typed', await p.inputValue('#find-q') === 'dot');
await done();
