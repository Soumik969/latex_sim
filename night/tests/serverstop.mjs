// Stop reaches the compile server: with real LaTeX, a document that never ends, Stop, and at once a normal compile.
// Without LaTeX or without the server's packages (npm ci in server/) this only says so. Another server.js can be given, to see the old behaviour.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
let bad = 0;
const ok = (n, v, x = '') => { if (!v) bad++; console.log((v ? 'ok   ' : 'FAIL ') + n, v ? '' : typeof x === 'string' ? x : JSON.stringify(x)); };
const dir = path.join(import.meta.dirname, '../../server'), has = (c, a) => { try { execFileSync(c, a, { stdio: 'ignore' }); return true; } catch { return false; } };
if (!existsSync(path.join(dir, 'node_modules')) || !has('latexmk', ['-v'])) { console.log('note: LaTeX or the packages of server/ are not installed here, so this was not tested'); console.log('all good'); process.exit(0); }
const data = mkdtempSync(path.join(os.tmpdir(), 'ttstop-')), U = 'http://127.0.0.1:4799';
const srv = spawn(process.execPath, [process.argv[2] || 'server.js'], { cwd: dir, env: { ...process.env, PORT: '4799', HOST: '127.0.0.1', LOCAL: '1', AUTH_DISABLED: '1', DATA_DIR: data, COMPILE_TIMEOUT_S: '16' }, stdio: ['ignore', 'pipe', 'pipe'] });
let said = ''; srv.stdout.on('data', (d) => { said += d; }); srv.stderr.on('data', (d) => { said += d; });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), since = (t) => (Date.now() - t) / 1000;
for (let i = 0; i < 60; i++) { if (await fetch(`${U}/health`).then((r) => r.ok, () => false)) break; await sleep(150); }
const texRuns = () => { try { return process.platform === 'win32' ? execFileSync('tasklist', ['/FI', 'IMAGENAME eq pdflatex.exe', '/NH'], { encoding: 'utf8' }).split('\n').filter((l) => /pdflatex/i.test(l)).length : execFileSync('pgrep', ['-c', 'pdflatex'], { encoding: 'utf8' }).trim() * 1; } catch { return 0; } };
async function compile(text, signal) {
  const hash = createHash('sha256').update(text).digest('hex'), fd = new FormData();
  fd.append('manifest', JSON.stringify({ projectId: 'stoptest01', main: 'main.tex', engine: 'pdflatex', files: [{ path: 'main.tex', hash }] }));
  fd.append('blob', new Blob([text]), hash);
  const r = await fetch(`${U}/compile`, { method: 'POST', body: fd, headers: { 'X-Project-Id': 'stoptest01' }, signal });
  return r.json();
}
const paper = (more = '') => `\\documentclass{article}\n\\begin{document}\n\\tableofcontents\n\\section{One}\\label{a}\nSee \\ref{b} on page \\pageref{b}.\n\\newpage\n\\section{Two}\\label{b}\nSee \\ref{a}.\n${more}\n\\end{document}\n`;
const good = (r) => r.status === 'success' && !/There were undefined references|undefined on input line/.test(r.log);
const before = texRuns();
let r = await compile(paper()); ok('a normal compile', good(r) && r.runs >= 2, [r.status, r.runs, String(r.log).slice(-300)]);
// Stop while LaTeX runs for ever
let c = new AbortController(), t = Date.now(); const endless = compile(paper('\\def\\x{\\x}\\x'), c.signal).catch((e) => e.name); await sleep(2600);
ok('the endless document is running', texRuns() > before, texRuns()); c.abort(); ok('Stop answers at once', await endless === 'AbortError');
t = Date.now(); r = await compile(paper()); const took = since(t);
ok('the next compile does not wait for the stopped one', took < 8, `${took.toFixed(1)} s`); ok('and it is right: contents and references are there', good(r) && r.build, [r.status, r.runs, String(r.log).slice(-400)]); ok('without starting from nothing', r.runs <= 2, r.runs);
ok('nothing of it goes on running', texRuns() <= before, texRuns());
const pdf = Buffer.from(await (await fetch(`${U}/build/${r.build}.pdf`)).arrayBuffer()); ok('the PDF is whole', pdf.subarray(0, 5).toString() === '%PDF-' && /%%EOF\s*$/.test(pdf.subarray(-20).toString('latin1')) && r.pages === 2, [pdf.length, r.pages]);
// stopped while it waits for its turn
c = new AbortController(); const c2 = new AbortController(), first = compile(paper('\\def\\y{\\y}\\y'), c.signal).catch((e) => e.name); await sleep(1500); const second = compile(paper('% waiting'), c2.signal).catch((e) => e.name); await sleep(300); c2.abort(); await second; c.abort(); await first;
t = Date.now(); r = await compile(paper('More text.')); ok('a compile that was stopped while waiting never runs', good(r) && since(t) < 8, `${since(t).toFixed(1)} s, ${r.status}`);
// nothing changed since the last good one: the saved PDF is used, not a half one
r = await compile(paper('More text.')); ok('nothing changed: the last PDF is used again', good(r) && r.runs === 0 && r.build, [r.status, r.runs]);
srv.kill(); await sleep(300); rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
if (bad) console.log(said.slice(-600));
console.log(bad ? `${bad} problem(s)` : 'all good'); process.exit(bad ? 1 : 0);
