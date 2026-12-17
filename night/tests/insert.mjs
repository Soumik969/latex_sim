import { launch } from './browser.mjs';
import { buildFigure, buildTable, parseTsv, escapeCell, hasPackage, packageSpot, labelFrom } from '../../src/insert.js';
let bad = 0;
const ok = (n, v, x = '') => { if (!v) bad++; console.log((v ? 'ok   ' : 'FAIL ') + n, x); };
// pure parts
ok('Excel cells parse', JSON.stringify(parseTsv('a\tb\n1\t2\n')) === '[["a","b"],["1","2"]]');
ok('quoted cell with tab and newline', JSON.stringify(parseTsv('"x\ty\nz"\tq\n')) === '[["x y z","q"]]', JSON.stringify(parseTsv('"x\ty\nz"\tq\n')));
ok('uneven rows are padded', JSON.stringify(parseTsv('a\tb\tc\nd')) === '[["a","b","c"],["d","",""]]');
ok('special characters escaped', escapeCell('50% R&D_x #1') === '50\\% R\\&D\\_x \\#1', escapeCell('50% R&D_x #1'));
ok('maths cells keep their maths', escapeCell('$x_1$ & 5%') === '$x_1$ \\& 5\\%', escapeCell('$x_1$ & 5%'));
const t = buildTable({ cells: [['Name', 'Value'], ['a', '1.5'], ['b', '20']], header: true, caption: 'Results', label: 'tab:r' });
ok('table has booktabs rules and right-aligned numbers', t.includes('\\toprule') && t.includes('\\midrule') && t.includes('\\bottomrule') && t.includes('{lr}') && t.includes('Name & Value \\\\'), '\n' + t);
ok('table without heading', !buildTable({ cells: [['a'], ['b']], header: false }).includes('\\midrule'));
const f = buildFigure({ path: 'figures/x.png', width: '0.8', caption: 'Cap', label: 'fig:x' });
ok('figure block', f.includes('\\includegraphics[width=0.8\\linewidth]{figures/x.png}') && f.includes('\\caption{Cap}') && f.includes('\\label{fig:x}'), '\n' + f);
ok('full width and natural size', buildFigure({ path: 'a.png', width: '1' }).includes('[width=\\linewidth]') && buildFigure({ path: 'a.png', width: '' }).includes('\\includegraphics{a.png}'));
ok('label from file name', labelFrom('fig', 'figures/Stability Plot 2.png') === 'fig:stability-plot-2');
ok('package detection', hasPackage('\\usepackage{amsmath,booktabs}', 'booktabs') && !hasPackage('% \\usepackage{booktabs}', 'booktabs') && !hasPackage('\\usepackage{booktabsx}', 'booktabs'));
ok('package spot after documentclass', packageSpot('\\documentclass[11pt]{article}\n\\begin{document}') === 29);

const b = await launch();
const c = await b.newContext({ viewport: { width: 1400, height: 900 } });
const p = await c.newPage();
p.on('pageerror', (e) => { bad++; console.log('ERR', e.message); });
await p.goto('http://127.0.0.1:8080/#/p/demo'); await p.waitForTimeout(1500);
const doc = () => p.evaluate(() => window.__t.P().view.state.doc.toString());
const put = (s, k = 0) => p.evaluate(([s, k]) => { const v = window.__t.P().view; const i = v.state.doc.toString().indexOf(s); v.dispatch({ selection: { anchor: i + k } }); v.focus(); }, [s, k]);
ok('figure and table buttons', await p.isVisible('#btn-fig') && await p.isVisible('#btn-tab'));
// figure
await put('\\section{Model}'); await p.click('#btn-fig'); await p.waitForTimeout(200);
ok('dialog opens with the project picture', await p.isVisible('#ins-dlg') && (await p.innerText('#fig-pick')).includes('figures/stability.png'));
ok('label suggested', await p.inputValue('#ins-label') === 'fig:stability');
await p.fill('#ins-caption', 'Stability diagram'); await p.selectOption('#fig-width', '0.5');
await p.click('#ins-form button.primary'); await p.waitForTimeout(200);
let d = await doc();
ok('figure inserted at the cursor', d.includes('\\begin{figure}[htbp]\n  \\centering\n  \\includegraphics[width=0.5\\linewidth]{figures/stability.png}\n  \\caption{Stability diagram}\n  \\label{fig:stability}\n\\end{figure}\n\\section{Model}'));
ok('dialog closed', !await p.isVisible('#ins-dlg'));
// table typed by hand
await put('\\section{Results}'); await p.click('#btn-tab'); await p.waitForTimeout(200);
ok('3x3 grid', await p.locator('#tb-grid .tb-cell').count() === 9);
await p.fill('#tb-rows', '2'); await p.fill('#tb-cols', '2'); await p.press('#tb-cols', 'Tab'); await p.waitForTimeout(100);
ok('resized to 2x2', await p.locator('#tb-grid .tb-cell').count() === 4);
await p.fill('#tb-grid .tb-cell[data-r="0"][data-c="0"]', 'Gate'); await p.fill('#tb-grid .tb-cell[data-r="0"][data-c="1"]', 'V (mV)');
await p.fill('#tb-grid .tb-cell[data-r="1"][data-c="0"]', 'A & B'); await p.fill('#tb-grid .tb-cell[data-r="1"][data-c="1"]', '12.5');
await p.fill('#ins-caption', 'Gate voltages'); await p.click('#ins-form button.primary'); await p.waitForTimeout(200);
d = await doc();
ok('table inserted', d.includes('\\caption{Gate voltages}') && d.includes('Gate & V (mV) \\\\') && d.includes('A \\& B & 12.5 \\\\') && d.includes('{lr}') && d.includes('\\label{tab:gate-voltages}'));
// pasted from a spreadsheet
await put('\\section{Conclusion}'); await p.click('#btn-tab'); await p.waitForTimeout(200);
await p.focus('#tb-grid .tb-cell[data-r="0"][data-c="0"]');
await p.evaluate(() => { const el = document.querySelector('#tb-grid .tb-cell'); const dt = new DataTransfer(); dt.setData('text/plain', 'Sample\tT (K)\tError\nA\t4.2\t5%\nB\t77\t1%\nC\t300\t0.5%\n'); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
await p.waitForTimeout(200);
ok('paste fills and resizes the grid', await p.locator('#tb-grid .tb-cell').count() === 12 && await p.inputValue('#tb-grid .tb-cell[data-r="3"][data-c="1"]') === '300', await p.locator('#tb-grid .tb-cell').count());
ok('size boxes follow', await p.inputValue('#tb-rows') === '4' && await p.inputValue('#tb-cols') === '3');
await p.screenshot({ path: 'ins-table-1400-light.png' });
await p.click('#ins-form button.primary'); await p.waitForTimeout(200);
d = await doc(); ok('pasted table inserted with escaped percent', d.includes('A & 4.2 & 5\\% \\\\') && d.includes('{lrr}'));
// missing package gets added to the main file
await p.evaluate(() => { const P = window.__t.P(); const yt = P.files.get(P.meta.mainFile).ytext; const s = yt.toString(); const i = s.indexOf('booktabs,'); yt.delete(i, 9); });
await p.waitForTimeout(100);
ok('booktabs now missing', !/booktabs/.test((await doc()).split('\\begin{document}')[0]));
await put('\\section{Introduction}'); await p.click('#btn-tab'); await p.click('#ins-form button.primary'); await p.waitForTimeout(250);
d = await doc(); ok('\\usepackage{booktabs} added after \\documentclass', /\\documentclass\[11pt\]\{article\}\n\\usepackage\{booktabs\}/.test(d));
ok('says so', /Added \\usepackage\{booktabs\}/.test(await p.innerText('.toast')));
// palette commands
await p.click('#btn-palette'); await p.fill('#palette-input', '>insert'); await p.waitForTimeout(150);
const pl = await p.innerText('#palette-list'); ok('commands in Ctrl+P', /Insert a figure/.test(pl) && /Insert a table/.test(pl));
await p.keyboard.press('Escape');
// Cancel and Escape
await p.click('#btn-fig'); await p.click('#ins-cancel'); ok('cancel closes', !await p.isVisible('#ins-dlg'));
// screenshots
for (const [w, h, dark, kind] of [[1366, 800, false, 'fig'], [1366, 800, true, 'tab'], [390, 800, false, 'tab'], [390, 800, true, 'fig']]) {
  await p.setViewportSize({ width: w, height: h });
  await p.evaluate((dk) => document.body.classList.toggle('dark', dk), dark);
  await p.click(kind === 'fig' ? '#btn-fig' : '#btn-tab').catch(async () => { await p.evaluate((k) => window.__t.openInsert?.(k), kind); });
  await p.waitForTimeout(200);
  const vis = await p.isVisible('#ins-dlg');
  const bb = vis ? await p.locator('#ins-dlg').boundingBox() : null;
  ok(`dialog fits ${w} ${dark ? 'dark' : 'light'} ${kind}`, vis && bb.x >= 0 && bb.x + bb.width <= w && bb.y >= 0 && bb.y + bb.height <= h + 1, JSON.stringify(bb));
  await p.screenshot({ path: `ins-${kind}-${w}-${dark ? 'dark' : 'light'}.png` });
  await p.keyboard.press('Escape');
}
await b.close();
console.log(bad ? `${bad} problem(s)` : 'all good');
