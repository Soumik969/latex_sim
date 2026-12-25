// Templates: each one compiles (where LaTeX is installed), and the chooser makes projects of them.
import { open, ok, until, done } from './kit.mjs';
import { TEMPLATES } from '../../src/templates.js';
import { execFile, execFileSync } from 'child_process'; import { promisify } from 'util';
import fs from 'fs'; import os from 'os'; import path from 'path';
// every template compiles (skipped with a note when TeX is not installed on this machine)
let haveTex = true;
try { execFileSync('latexmk', ['-v'], { stdio: 'ignore' }); } catch { haveTex = false; }
if (!haveTex) console.log('note: latexmk not installed here, templates were not compiled');
const ids = TEMPLATES.map((x) => x.id), left = [...TEMPLATES], tex = promisify(execFile);
for (const t of TEMPLATES) {
  ok(`${t.id}: unique id, title, description`, ids.indexOf(t.id) === ids.lastIndexOf(t.id) && t.title && t.desc && t.files[0].name === 'main.tex');
  if (t.id !== 'blank') ok(`${t.id}: its page is there`, fs.existsSync(new URL(`../../templates/${t.id}.webp`, import.meta.url)));
}
if (haveTex) await Promise.all([1, 2, 3].map(async () => { // three at a time
  for (let t = left.shift(); t; t = left.shift()) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tpl-'));
    for (const f of t.files) { fs.mkdirSync(path.dirname(path.join(dir, f.name)), { recursive: true }); fs.writeFileSync(path.join(dir, f.name), f.text); }
    let good = true, log = '';
    try { await tex('latexmk', ['-pdf', '-interaction=nonstopmode', '-halt-on-error', 'main.tex'], { cwd: dir, timeout: 240000, maxBuffer: 1e8 }); } catch (e) { good = false; log = String(e.stdout).slice(-300); }
    const pdf = good && fs.existsSync(path.join(dir, 'main.pdf'));
    // blank has no page, and ieee needs a class that is not in every TeX install: those two are only noted
    if (['blank', 'ieee'].includes(t.id) && !pdf) console.log(`note ${t.id}: did not compile on this machine (expected: ${t.id === 'blank' ? 'empty document' : 'IEEEtran class not installed'})`);
    else ok(`${t.id}: compiles`, pdf, log);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}));
const p = await open();
const titles = async () => (await p.locator('#template-list .tpl').allInnerTexts()).map((t) => t.trim()), wrote = () => p.evaluate(() => JSON.stringify([...(window.__b || []), ...(window.__s || [])]));
await p.click('#btn-new'); await p.waitForTimeout(200);
let t = await titles();
ok('all templates, Article is chosen', t.length === TEMPLATES.length && ['Poster', 'Lab report', 'Homework', 'Blank'].every((x) => t.includes(x)) && /article/i.test(await p.getAttribute('#template-list .sel', 'data-tpl')), t);
const imgs = await p.evaluate(async () => { const out = {}; for (const i of document.querySelectorAll('#template-list img')) { await i.decode().catch(() => {}); out[i.src.split('/').pop()] = i.naturalWidth; } return out; });
ok('every template has its page', Object.keys(imgs).length === TEMPLATES.length - 1 && Object.values(imgs).every((w) => w >= 300), imgs);
await p.click('#tpl-groups [data-g=Teaching]'); t = await titles(); ok('groups', t.length >= 2 && t.includes('Homework') && !t.includes('Poster'), t); await p.click('#tpl-groups button >> nth=0');
await p.focus('#template-list .sel'); await p.keyboard.press('ArrowRight'); ok('arrows choose', await p.getAttribute('#template-list .sel', 'data-tpl') !== 'article');
const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#btn-import')]); ok('Upload a .zip opens the file window', !!fc);
await p.click('#template-list [data-tpl=poster]'); await p.evaluate(() => { window.__b = []; window.__s = []; }); await p.click('#new-create');
ok('Create makes the project and opens it', await until(async () => /#\/p\//.test(p.url())) && /"name":"Untitled/.test(await wrote()) && /main\.tex/.test(await wrote()) && await p.evaluate(() => localStorage['tt-last-template']) === 'poster', p.url());
ok('its name is ready to be typed', await until(() => p.isVisible('.np-in')) && await p.inputValue('.np-in') === 'Untitled');
// uploading: a main file inside a folder is found
const q = await open(); const { zipSync, strToU8 } = await import('fflate').catch(() => import('../../node_modules/fflate/esm/index.mjs'));
await q.click('#btn-new'); const zip = Buffer.from(zipSync({ 'paper/main.tex': strToU8('\\documentclass{article}\\begin{document}Hello\\end{document}'), 'paper/refs.bib': strToU8('@a{b}'), '__MACOSX/x': strToU8('no') }));
await q.setInputFiles('#zip-input', { name: 'My paper.zip', mimeType: 'application/zip', buffer: zip });
ok('a .zip becomes a project, without the outer folder', await until(() => q.evaluate(() => { const a = [...(window.__b || []), ...(window.__s || [])], names = a.filter(([k]) => /files\/[^/]+$/.test(k)).map(([, d]) => d.name); return names.includes('main.tex') && names.includes('refs.bib') && !names.some((x) => /MACOSX/.test(x)) && a.some(([k, d]) => /^projects\/[^/]+$/.test(k) && d.name === 'My paper'); })), await q.evaluate(() => [...(window.__b || []), ...(window.__s || [])].map(([k, d]) => `${k} ${d.name}`)));
await done();
