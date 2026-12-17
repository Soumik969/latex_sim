import { launch } from './browser.mjs';
import { TEMPLATES } from '../../src/templates.js';
import { execFileSync } from 'child_process';
import fs from 'fs'; import os from 'os'; import path from 'path';
let bad = 0;
const ok = (n, v, x = '') => { if (!v) bad++; console.log((v ? 'ok   ' : 'FAIL ') + n, x); };
// every template compiles (skipped with a note when TeX is not installed on this machine)
let haveTex = true;
try { execFileSync('latexmk', ['-v'], { stdio: 'ignore' }); } catch { haveTex = false; }
if (!haveTex) console.log('note: latexmk not installed here, templates were not compiled');
for (const t of TEMPLATES) {
  const ids = TEMPLATES.map((x) => x.id);
  ok(`${t.id}: unique id, title, description`, ids.indexOf(t.id) === ids.lastIndexOf(t.id) && t.title && t.desc && t.files[0].name === 'main.tex');
  if (t.id !== 'blank') ok(`${t.id}: thumbnail exists`, fs.existsSync(new URL(`../../templates/${t.id}.webp`, import.meta.url)));
  if (!haveTex) continue;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tpl-'));
  for (const f of t.files) { fs.mkdirSync(path.dirname(path.join(dir, f.name)), { recursive: true }); fs.writeFileSync(path.join(dir, f.name), f.text); }
  let good = true, log = '';
  try { execFileSync('latexmk', ['-pdf', '-interaction=nonstopmode', '-halt-on-error', 'main.tex'], { cwd: dir, stdio: 'pipe', timeout: 240000 }); } catch (e) { good = false; log = String(e.stdout).slice(-300); }
  const pdf = good && fs.existsSync(path.join(dir, 'main.pdf'));
  // blank has no page, and ieee needs a class that is not in every TeX install: those two are only noted
  if (['blank', 'ieee'].includes(t.id) && !pdf) console.log(`note ${t.id}: did not compile on this machine (expected: ${t.id === 'blank' ? 'empty document' : 'IEEEtran class not installed'})`);
  else ok(`${t.id}: compiles`, pdf, log);
  fs.rmSync(dir, { recursive: true, force: true });
}
const b = await launch();
const c = await b.newContext({ viewport: { width: 1300, height: 900 } });
const p = await c.newPage();
p.on('pageerror', (e) => { bad++; console.log('ERR', e.message); });
await p.goto('http://127.0.0.1:8080/'); await p.waitForTimeout(1200);
await p.click('#btn-more-starts'); await p.waitForTimeout(300);
const starts = await p.locator('#start-list .start b').allInnerTexts();
ok('new templates on the start page', ['Poster', 'Lab report', 'Homework'].every((x) => starts.includes(x)), starts.join(', '));
await p.screenshot({ path: 'tpl-starts-1300.png' });
await p.click('#btn-new'); await p.waitForTimeout(500);
const titles = await p.locator('#template-list .tpl b').allInnerTexts();
ok('new templates in the New project window', ['Poster', 'Lab report', 'Homework'].every((x) => titles.includes(x)) && titles.at(-1) === 'Blank', titles.join(', '));
const imgs = await p.evaluate(async () => { const out = {}; for (const i of document.querySelectorAll('#template-list img')) { await i.decode().catch(() => {}); out[i.src.split('/').pop()] = i.naturalWidth; } return out; });
ok('all thumbnails load', Object.keys(imgs).length === 9 && Object.values(imgs).every((w) => w === 400), JSON.stringify(imgs));
await p.screenshot({ path: 'tpl-dialog-1300.png' });
await p.click('#template-list [data-tpl=poster]'); await p.fill('#new-name', 'My poster');
await p.evaluate(() => { window.__b = []; window.__s = []; });
await p.click('#new-form button.primary'); await p.waitForTimeout(800);
const wrote = await p.evaluate(() => JSON.stringify([...(window.__b || []), ...(window.__s || [])]));
ok('creating a poster writes the project and its main.tex', /My poster/.test(wrote) && /main\.tex/.test(wrote), wrote.slice(0, 200));
await p.setViewportSize({ width: 390, height: 800 }); await p.evaluate(() => document.body.classList.add('dark')); await p.goto('http://127.0.0.1:8080/'); await p.waitForTimeout(1000);
if (await p.isVisible('#btn-more-starts')) await p.click('#btn-more-starts'); await p.waitForTimeout(300); await p.screenshot({ path: 'tpl-starts-390-dark.png' });
await b.close();
console.log(bad ? `${bad} problem(s)` : 'all good');
