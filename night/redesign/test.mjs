// Runs every automatic test at once and says which ones failed.
//   node night/redesign/test.mjs             all tests (builds the test site first)
//   node night/redesign/test.mjs tags find   only these
//   node night/redesign/test.mjs --once tags find   while working: each runs once, what failed is shown at once
// A piece that adds a test adds its name to TESTS. Nothing may be published while one of them fails.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { pool } from './site.mjs';

const T = fileURLToPath(new URL('../tests/', import.meta.url));
const TESTS = ['tpl', 'people', 'covers', 'fromnotes', 'slowline', 'dashtest', 'figures', 'widths', 'keep', 'insert', 'phone', 'compile', 'signin', 'sidebar', 'symbols', 'theme', 'find', 'tags', 'pwa', 'projver', 'trash', 'mathprev', 'mix', 'nextpage', 'serverstop', 'errs', 'previewsafe']; // the slowest first
const once = process.argv.includes('--once'), only = process.argv.slice(2).filter((a) => a !== '--once'), list = (only.length ? only : TESTS).filter((n) => existsSync(`${T}${n}.mjs`) || console.log(`not here: ${n}.mjs (some tests exist only on the branch claude/redesign)`));
const run = (f) => new Promise((done) => {
  const c = spawn(process.execPath, [f], { cwd: T }); let out = '';
  c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
  const t = setTimeout(() => { out += '\n(stopped after 3 minutes)'; c.kill(); }, 180000);
  c.on('close', (code) => { clearTimeout(t); done({ code, out: out.trim() }); });
});
mkdirSync(`${T}after`, { recursive: true });
const built = await run('build.mjs');
if (built.code) { console.log(`the test site does not build:\n${built.out}`); process.exit(1); }
const srv = spawn(process.execPath, ['serve.mjs'], { cwd: T });
await new Promise((ok, no) => { srv.stdout.once('data', ok); srv.once('close', () => no(new Error('port 8080 is taken: stop the other test server first'))); });
const bad = [];
// mix.mjs shows the old failure on purpose first; only its second line counts
const good = (n, r) => r.code === 0 && (n === 'mix' ? /with the fix: .*no errors/.test(r.out) : /all good|all passed/.test(r.out.split('\n').at(-1))) && !/\bFAIL\b/.test(r.out);
const again = [];
await pool(list.map((n) => async () => {
  const s = Date.now(), r = await run(`${n}.mjs`), ok = good(n, r);
  if (!ok && !once) again.push([n, r]);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${n} (${Math.round((Date.now() - s) / 1000)} s)`);
  if (!ok && once) { bad.push(n); console.log(r.out.split('\n').filter((l) => !/^ok\b/.test(l) && !/^\s*$|\[2m\s+-/.test(l)).slice(0, 14).map((l) => `     ${l.slice(0, 400)}`).join('\n')); }
}), Math.max(2, Math.min(4, Math.floor(availableParallelism() / 2))));
// many browsers at once can make a slow machine miss a moment: what failed runs once more, alone, and that result counts
for (const [n, first] of again) {
  const r = await run(`${n}.mjs`), ok = good(n, r);
  console.log(ok ? `ok   ${n}, alone. It failed next to the others; if this happens every time, look into it` : `FAIL ${n}, also alone`);
  if (!ok) bad.push(`===== ${n}\n${(r.out || first.out).split('\n').filter((l) => !/^ok\b/.test(l)).slice(-25).join('\n')}`);
}
srv.kill();
console.log(bad.length ? `\n${bad.length} of ${list.length} FAILED\n${bad.join('\n')}` : `\nall ${list.length} tests passed`);
process.exit(bad.length ? 1 : 0);
