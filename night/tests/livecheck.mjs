import { launch } from './browser.mjs';
// After publishing: waits for GitHub Pages to serve the new build, then checks the live site.
// Usage: node livecheck.mjs   (run from this folder). Exit code 0 = good, 1 = problem (details printed).
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const R = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const SITE = 'https://soumik969.github.io/latex_sim/';
// both stamps: a change of only the style leaves app.js as it was
const stamps = (h) => [/dist\/app\.js\?v=(\w+)/, /style\.css\?v=(\w+)/].map((r) => h.match(r)?.[1] || 'none').join(' and ');
const want = stamps(readFileSync(R + 'index.html', 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];

// 1. wait up to 10 minutes for the new index.html
let live = '';
for (let i = 0; i < 40; i++) {
  live = stamps(await (await fetch(`${SITE}index.html?nc=${Date.now()}`)).text());
  if (live === want) break;
  await sleep(15000);
}
if (live !== want) problems.push(`live site still serves app.js and style.css ${live}, expected ${want} after 10 minutes`);

// 2. the main files online are byte-identical to the repo
const sha = (b) => createHash('sha256').update(b).digest('hex');
for (const f of ['index.html', 'style.css', 'dist/app.js', 'sw.js']) {
  const a = sha(Buffer.from(await (await fetch(`${SITE}${f}?nc=${Date.now()}`)).arrayBuffer()));
  if (a !== sha(readFileSync(R + f))) problems.push(`${f} online differs from the repo`);
}

// the new design (branch claude/redesign) may only be at next/ until the owner says switch, see night/redesign/SWITCH.md
if (/name="tt-design"/.test(readFileSync(R + 'index.html', 'utf8')) && !/^Switched: yes/m.test(readFileSync(R + 'night/QUEUE.md', 'utf8'))) problems.push('the new design is at today\'s address, but the owner has not said switch: revert this push at once');

// 3. the page loads in a real browser without errors (signed out: the sign-in page must show)
const b = await launch();
const p = await (await b.newContext()).newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_BLOCKED_BY_CLIENT|interactive-widget/.test(m.text())) errs.push(m.text()); });
// a slow line is not a broken site: three patient tries
for (let i = 1; ; i++) { try { await p.goto(SITE, { timeout: 60000 }); break; } catch (e) { if (i === 3) { problems.push(`the page does not load: ${e.message.split('\n')[0]}`); break; } await sleep(5000); } }
await p.waitForTimeout(6000);
const view = await p.evaluate(() => [...document.querySelectorAll('.view')].find((v) => !v.classList.contains('hidden'))?.id);
if (view !== 'view-login') problems.push(`expected the sign-in page, got ${view}`);
if (errs.length) problems.push(`browser errors: ${errs.join(' | ')}`);
await b.close();

console.log(problems.length ? `LIVE CHECK FAILED\n- ${problems.join('\n- ')}` : `live check passed (app.js and style.css ${want})`);
process.exit(problems.length ? 1 : 0);
