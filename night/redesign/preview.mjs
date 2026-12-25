// The preview address of the redesign: https://soumik969.github.io/latex_sim/next/
// The new design is built on the branch claude/redesign. This script copies the finished site of that branch into the
// folder next/ on main, and refuses to change anything else there. So today's site cannot change by accident.
//
//   node night/redesign/preview.mjs busy                     is another night run still working? (reads only)
//   node night/redesign/preview.mjs open                     gets the branch ready (with the newest main merged in) and a second copy of main
//   node night/redesign/preview.mjs note "what I am doing"   one line in the night report, so the other run sees that this one is alive
//   node night/redesign/preview.mjs publish "Piece 1: ..."   builds, copies the site to next/ on main, commits, pushes
//   node night/redesign/preview.mjs check                    waits for GitHub Pages, then opens the preview AND today's site
//
// The second copy of main lies outside this folder ("open" prints where). Edit night/QUEUE.md and the night report THERE:
// "publish" sends them along with the preview.
import { execFileSync, execSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const R = fileURLToPath(new URL('../../', import.meta.url));
const MAIN = process.env.TT_MAIN || join(tmpdir(), 'textogether-main');
const SITE = process.env.TT_SITE || 'https://soumik969.github.io/latex_sim/';
const BRANCH = 'claude/redesign';
const FILES = ['index.html', 'style.css', 'favicon.svg', 'firebase-config.js', 'dist', 'templates', 'icons', 'fonts', 'img']; // no sw.js, no manifest
const ME = ['-c', 'user.name=Claude', '-c', 'user.email=noreply@anthropic.com'];

const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1e8 }).trimEnd();
const can = (dir, ...a) => { try { git(dir, ...a); return true; } catch { return false; } };
const stop = (why) => { console.error(`STOPPED: ${why}`); process.exit(1); };
const changes = (dir) => git(dir, 'status', '--porcelain', '-uall').split('\n').filter(Boolean).map((l) => l.slice(3).replace(/^"|"$/g, ''));
const allowed = (f) => /^(next|night)\//.test(f);
const rev = (dir, r) => git(dir, 'rev-parse', r);
// everything that makes up today's site, as one fingerprint
const today = (dir) => createHash('sha256').update(git(dir, 'ls-tree', '-r', 'HEAD').split('\n').filter((l) => !allowed(l.split('\t')[1])).join('\n')).digest('hex');

function fetchAll() {
  if (git(R, 'rev-parse', '--is-shallow-repository') === 'true') git(R, 'fetch', '--unshallow', 'origin');
  git(R, 'fetch', 'origin', '+refs/heads/main:refs/remotes/origin/main');
  const there = !!git(R, 'ls-remote', '--heads', 'origin', BRANCH);
  if (there) git(R, 'fetch', 'origin', `+refs/heads/${BRANCH}:refs/remotes/origin/${BRANCH}`);
  return there;
}

function pushMain() {
  if (can(MAIN, 'push', '-q', 'origin', 'main')) return;
  git(MAIN, ...ME, 'pull', '-q', '--no-rebase', '--no-edit', 'origin', 'main'); // someone else pushed in between
  git(MAIN, 'push', '-q', 'origin', 'main');
}

function open() {
  if (changes(R).length) stop(`uncommitted changes here, commit them first:\n${changes(R).join('\n')}`);
  const there = fetchAll();
  if (can(R, 'rev-parse', '--verify', `refs/heads/${BRANCH}`)) {
    git(R, 'checkout', '-q', BRANCH);
    if (there && !can(R, 'merge', '--ff-only', `origin/${BRANCH}`) && !can(R, 'merge-base', '--is-ancestor', `origin/${BRANCH}`, 'HEAD')) stop(`${BRANCH} here and on GitHub have gone different ways. Merge origin/${BRANCH} by hand first.`);
  } else git(R, 'checkout', '-q', '--no-track', '-b', BRANCH, there ? `origin/${BRANCH}` : 'origin/main');
  if (!can(R, ...ME, 'merge', '--no-edit', 'origin/main')) {
    stop('merging the newest main into the redesign hit a conflict. Solve it (keep the new look AND whatever main added), then npm run build, commit, and run "open" again.');
  }
  git(R, 'push', '-q', '-u', 'origin', BRANCH);
  git(R, 'worktree', 'prune');
  if (!existsSync(join(MAIN, '.git'))) {
    if (!can(R, 'rev-parse', '--verify', 'refs/heads/main')) git(R, 'branch', '--no-track', 'main', 'origin/main');
    git(R, 'worktree', 'add', '-q', MAIN, 'main');
  }
  if (!can(MAIN, 'merge', '--ff-only', 'origin/main')) stop(`the copy of main in ${MAIN} cannot follow origin/main. Look at it with git status.`);
  console.log(`ready\n  redesign (branch ${BRANCH}): ${R}\n  main, for QUEUE.md and the report: ${MAIN}`);
}

// A run that is alive leaves a sign at least every 30 minutes: a line in the report on main, or a commit on the branch.
function busy() {
  const there = fetchAll(), names = git(R, 'ls-tree', '--name-only', 'origin/main', 'night/reports/').split('\n').filter((f) => /\/\d{4}-\d\d-\d\d-\d{4}\.md$/.test(f)).sort();
  const last = names.at(-1);
  if (!last || /RUN FINISHED\s*$/.test(git(R, 'show', `origin/main:${last}`))) return console.log('free: the last run finished');
  const times = [git(R, 'log', '-1', '--format=%ct', 'origin/main', '--', 'night/reports'), there && git(R, 'log', '-1', '--format=%ct', `origin/${BRANCH}`)].filter(Boolean).map(Number);
  const min = Math.round((Date.now() / 1000 - Math.max(...times)) / 60);
  if (min >= 120) return console.log(`free: ${last} never finished, and its last sign of life is ${min} minutes old. Go on with what it left`);
  console.log(`MAYBE BUSY: ${last} is not finished, last sign of life ${min} minutes ago`);
  process.exit(2);
}

function note(text) {
  if (!text) stop('say in a few words what you are doing');
  if (!existsSync(join(MAIN, '.git'))) stop('no copy of main yet; run "open" first');
  const dir = join(MAIN, 'night/reports'), report = existsSync(dir) && readdirSync(dir).filter((f) => /^\d{4}-\d\d-\d\d-\d{4}\.md$/.test(f)).sort().at(-1);
  if (!report) stop('no night report yet');
  appendFileSync(join(dir, report), `- ${new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })} ${text}\n`);
  git(MAIN, 'add', 'night'); // never next/: that is what publish is for
  git(MAIN, ...ME, 'commit', '-q', '-m', `Night report: ${text}`, '-m', 'Co-Authored-By: Claude <noreply@anthropic.com>');
  pushMain();
  if (git(R, 'branch', '--show-current') === BRANCH && !changes(R).length) can(R, 'push', '-q', 'origin', BRANCH);
  console.log(`added to night/reports/${report}`);
}

function publish(what) {
  if (!what) stop('say what is new: node night/redesign/preview.mjs publish "Piece 1: One look"');
  if (git(R, 'branch', '--show-current') !== BRANCH) stop(`the redesign is built on ${BRANCH}; run "open" first`);
  if (!existsSync(join(MAIN, '.git'))) stop('no copy of main yet; run "open" first');
  if (changes(R).length) stop(`uncommitted changes in the redesign:\n${changes(R).join('\n')}`);
  execSync(`npm run build${process.platform === 'win32' ? ' --script-shell="C:\\Program Files\\Git\\bin\\bash.exe"' : ''}`, { cwd: R, stdio: 'pipe' });
  if (changes(R).length) stop(`the committed dist/ did not match src/. It is freshly built now: commit it, push the branch, publish again.\n(On Windows this also happens when git changes line endings: clone with -c core.autocrlf=false.)\n${changes(R).join('\n')}`);
  fetchAll();
  if (rev(R, 'HEAD') !== rev(R, `origin/${BRANCH}`)) stop(`push the branch first: git push origin ${BRANCH}`);
  if (!can(MAIN, 'merge', '--ff-only', 'origin/main')) stop(`the copy of main in ${MAIN} cannot follow origin/main`);
  const outside = changes(MAIN).filter((f) => !allowed(f));
  if (outside.length) stop(`only next/ and night/ may change on main. Undo these in ${MAIN}:\n${outside.join('\n')}`);

  if (/name="tt-design"/.test(readFileSync(join(MAIN, 'index.html'), 'utf8'))) stop('the new design is already at today\'s address on main. Has the owner said switch? If not, revert that commit');
  const before = today(MAIN), to = join(MAIN, 'next');
  rmSync(to, { recursive: true, force: true });
  for (const f of FILES) if (existsSync(join(R, f))) cpSync(join(R, f), join(to, f), { recursive: true });
  let html = readFileSync(join(to, 'index.html'), 'utf8');
  for (const [find, put] of [[/<title>TeXTogether<\/title>/, '<title>TeXTogether preview</title>\n  <meta name="robots" content="noindex">'], [/[ \t]*<link rel="manifest"[^>]*>\r?\n/, '']]) {
    if (!find.test(html)) stop(`index.html no longer has ${find}; adjust preview.mjs`);
    html = html.replace(find, put);
  }
  writeFileSync(join(to, 'index.html'), html);
  git(MAIN, 'add', '-A', 'next', 'night');
  if (!git(MAIN, 'diff', '--cached', '--name-only')) return console.log('nothing new to publish');
  git(MAIN, ...ME, 'commit', '-q', '-m', `Preview: ${what}`, '-m', 'Only next/ (the preview of the new design) and night/ change; today\'s site stays as it is.', '-m', 'Co-Authored-By: Claude <noreply@anthropic.com>');
  if (today(MAIN) !== before) { git(MAIN, 'reset', '-q', '--soft', 'HEAD~1'); stop('this commit would have changed today\'s site; it was not pushed'); }
  pushMain();
  console.log(`published to ${SITE}next/ (${rev(MAIN, 'HEAD').slice(0, 7)}). Now run: node night/redesign/preview.mjs check`);
}

async function check() {
  if (!existsSync(join(MAIN, 'next/index.html'))) stop('nothing published yet; run "open" and "publish" first');
  const { launch } = await import('../tests/browser.mjs');
  const repo = (f) => execFileSync('git', ['-C', MAIN, 'show', `HEAD:${f}`], { maxBuffer: 1e8 });
  const live = async (f) => Buffer.from(await (await fetch(`${SITE}${f}?nc=${Date.now()}`)).arrayBuffer());
  const stamp = (h) => h.toString().match(/dist\/app\.js\?v=(\w+)/)?.[1] + h.toString().match(/style\.css\?v=(\w+)/)?.[1];
  const want = stamp(repo('next/index.html')), bad = [];
  let got = '';
  for (let i = 0; i < 120; i++) { got = stamp(await live('next/index.html')); if (got === want) break; await new Promise((r) => setTimeout(r, 5000)); }
  if (got !== want) bad.push('GitHub Pages still serves an older preview after 10 minutes');
  await Promise.all(['next/index.html', 'next/style.css', 'next/dist/app.js', 'index.html', 'style.css', 'dist/app.js', 'sw.js'].map(async (f) => { if (!(await live(f)).equals(repo(f))) bad.push(`${f} online differs from the repo`); }));
  if (/name="tt-design"/.test(repo('index.html').toString())) bad.push('the new design is at today\'s address, but the owner has not said switch: revert that push at once');
  const b = await launch();
  await Promise.all([['today\'s site', SITE], ['the preview', `${SITE}next/`]].map(async ([name, url]) => {
    const p = await (await b.newContext()).newPage();
    p.on('pageerror', (e) => bad.push(`${name}: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_BLOCKED_BY_CLIENT/.test(m.text())) bad.push(`${name}: ${m.text()}`); });
    await p.goto(url);
    await p.locator('#btn-google').waitFor({ timeout: 20000 }).catch(() => bad.push(`${name}: the sign-in page does not show`));
    await p.waitForTimeout(1500);
  }));
  await b.close();
  console.log(bad.length ? `PREVIEW CHECK FAILED\n- ${bad.join('\n- ')}` : `preview check passed: ${SITE}next/ is up to date and today's site is unchanged`);
  process.exit(bad.length ? 1 : 0);
}

const [, , cmd, ...rest] = process.argv;
if (cmd === 'busy') busy(); else if (cmd === 'open') open(); else if (cmd === 'note') note(rest.join(' ')); else if (cmd === 'publish') publish(rest.join(' ')); else if (cmd === 'check') await check(); else stop('use busy, open, note, publish or check');
