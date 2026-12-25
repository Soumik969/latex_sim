// Photos of every screen, to see what a change really changed.
//   node night/redesign/shots.mjs take before        photos into night/redesign/shots/before
//   node night/redesign/shots.mjs take after
//   node night/redesign/shots.mjs compare before after   lists what differs, and puts both side by side in shots/diff
// When a piece moves a button, update the step here in the same commit: a step that fails is listed at the end.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pool, start } from './site.mjs';

const DIR = fileURLToPath(new URL('./shots/', import.meta.url));
const [, , cmd, a, b] = process.argv;
const S = await start(), failed = [];
if (cmd === 'take' && a) {
  const out = DIR + a; rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
  let n = 0;
  const snap = async (p, name) => { await p.evaluate(() => document.fonts.ready.then(() => 0)); await p.waitForTimeout(260); await p.screenshot({ path: `${out}/${name}.png`, animations: 'disabled', caret: 'hide' }); n++; };
  const step = async (name, f) => { try { await f(); } catch (e) { failed.push(`${name}: ${e.message.split('\n')[0]}`); } };
  const down = (p, y) => p.evaluate((v) => { const e = document.querySelector('#view-dash'); (e.querySelector('main') && getComputedStyle(e.querySelector('main')).overflowY === 'auto' ? e.querySelector('main') : e).scrollTop = v; }, y);
  const group = (name, path, w, h, o, f) => async () => { let p; await step(name, async () => { p = await S.open(path, w, h, o); await f(p, (s, g) => step(`${name}, ${s}`, async () => { await g(); await snap(p, s); })); }); await p?.context().close(); };
  const phone = { touch: true, dpr: 2 }, jobs = [
    group('sign-in', '?login', 1440, 900, {}, async (p, s) => { await s('login-light', async () => {}); await s('login-1024', () => p.setViewportSize({ width: 1024, height: 768 })); }),
    group('sign-in dark', '?login', 1440, 900, { dark: true }, async (p, s) => s('login-dark', async () => {})),
    group('sign-in phone', '?login', 390, 844, phone, async (p, s) => s('login-phone', async () => {})),
    group('check your email', '?verify', 1440, 900, {}, async (p, s) => s('verify', async () => {})),
    group('no projects', '?empty', 1440, 900, {}, async (p, s) => s('dash-empty', () => down(p, 420))),
    group('trash', '', 1440, 900, {}, async (p, s) => s('dash-trash', async () => { await p.click('[data-f=trash]'); await down(p, 420); })),
    group('projects tablet', '', 820, 1100, {}, async (p, s) => s('dash-820', async () => {})),
    group('editor small', '#/p/demo', 1100, 760, {}, async (p, s) => { await S.showPdf(p); await s('editor-1100', async () => {}); await s('editor-820', () => p.setViewportSize({ width: 820, height: 1100 })); }),
  ];
  for (const dark of [false, true]) {
    const t = dark ? 'dark' : 'light';
    jobs.push(group(`projects ${t}`, '', 1440, 900, { dark }, async (p, s) => {
      await s(`dash-${t}`, async () => {}); await s(`dash-${t}-list`, () => down(p, 420));
      await s(`dash-${t}-menu`, async () => { const r = p.locator('.proj-card').first(); await r.hover(); await r.locator('[data-menu]').click(); }); await p.keyboard.press('Escape'); await down(p, 0);
      await s(`dash-${t}-account`, () => p.click('#btn-me')); await p.keyboard.press('Escape');
      await s(`dash-${t}-new`, () => p.click('#btn-new'));
    }));
    jobs.push(group(`projects phone ${t}`, '', 390, 844, { ...phone, dark }, async (p, s) => { await s(`dash-phone-${t}`, async () => {}); await s(`dash-phone-${t}-2`, () => down(p, 330)); }));
    jobs.push(group(`editor ${t}`, '#/p/demo', 1440, 900, { dark }, async (p, s) => {
      await s(`editor-${t}-nopdf`, async () => {}); await s(`editor-${t}`, () => S.showPdf(p));
      for (const n of ['review', 'history', 'chat', 'search', 'issues', 'settings']) await s(`panel-${n}-${t}`, () => p.evaluate((x) => window.__t.openPanel(x), n));
    }));
    jobs.push(group(`editor windows ${t}`, '#/p/demo', 1440, 900, { dark }, async (p, s) => {
      await S.showPdf(p);
      await s(`share-${t}`, () => p.click('#btn-share')); await p.keyboard.press('Escape');
      await s(`goto-${t}`, async () => { await p.click('.cm-content'); await p.keyboard.press('Control+p'); }); await p.keyboard.press('Escape');
      await s(`symbols-${t}`, () => p.click('#btn-symbols')); await p.keyboard.press('Escape');
      await s(`figure-${t}`, () => p.click('#btn-fig')); await p.keyboard.press('Escape');
      await s(`table-${t}`, () => p.click('#btn-tab'));
    }));
    jobs.push(group(`editor phone ${t}`, '#/p/demo', 390, 844, { ...phone, dark }, async (p, s) => {
      await s(`phone-source-${t}`, async () => {}); await s(`phone-files-${t}`, () => p.click('#mobile-nav [data-pane=files]'));
      await s(`phone-pdf-${t}`, async () => { await p.goBack(); await p.waitForTimeout(350); await S.showPdf(p); await p.click('#mobile-nav [data-pane=pdf]'); }); await s(`phone-settings-${t}`, () => p.evaluate(() => window.__t.openPanel('settings')));
    }));
  }
  await pool(jobs);
  console.log(`${n} photos in ${out}`);
} else if (cmd === 'compare' && a && b) {
  const D = DIR + 'diff'; rmSync(D, { recursive: true, force: true }); mkdirSync(D, { recursive: true });
  const A = new Set(readdirSync(DIR + a)), B = new Set(readdirSync(DIR + b)), res = [];
  const p = await (await S.browser.newContext()).newPage(), uri = (f) => `data:image/png;base64,${readFileSync(f).toString('base64')}`;
  for (const f of [...A].filter((x) => B.has(x))) {
    const r = await p.evaluate(async ([x, y]) => {
      const im = async (u) => { const i = new Image(); i.src = u; await i.decode(); return i; }, [i, j] = await Promise.all([im(x), im(y)]);
      const w = Math.max(i.width, j.width), h = Math.max(i.height, j.height), c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
      const px = (m) => { c.clearRect(0, 0, w, h); c.drawImage(m, 0, 0); return c.getImageData(0, 0, w, h).data; }, d = px(i), e = px(j); let n = 0;
      for (let k = 0; k < d.length; k += 4) if (Math.abs(d[k] - e[k]) + Math.abs(d[k + 1] - e[k + 1]) + Math.abs(d[k + 2] - e[k + 2]) > 24) n++;
      if (!n) return [0];
      const s = document.createElement('canvas'); s.width = i.width + j.width + 16; s.height = h; const g = s.getContext('2d'); g.fillStyle = '#777'; g.fillRect(0, 0, s.width, h); g.drawImage(i, 0, 0); g.drawImage(j, i.width + 16, 0);
      return [(100 * n) / (w * h), s.toDataURL('image/jpeg', 0.85).split(',')[1]];
    }, [uri(`${DIR}${a}/${f}`), uri(`${DIR}${b}/${f}`)]);
    if (r[0]) { res.push([f, r[0]]); writeFileSync(`${D}/${f.replace('.png', '.jpg')}`, Buffer.from(r[1], 'base64')); }
  }
  res.sort((x, y) => y[1] - x[1]);
  console.log(res.length ? `${res.length} screens differ (left ${a}, right ${b}, in ${D}):\n${res.map(([f, v]) => `  ${v.toFixed(2).padStart(6)}%  ${f}`).join('\n')}` : 'no screen differs');
  for (const f of A) if (!B.has(f)) console.log(`  missing now: ${f}`); for (const f of B) if (!A.has(f)) console.log(`  new: ${f}`);
} else console.log('use: take <name>   or   compare <name> <name>');
if (S.notes.length) console.log([...new Set(S.notes)].join('\n'));
if (failed.length) console.log(`STEPS THAT FAILED (update them if a button moved):\n- ${failed.join('\n- ')}`);
await S.close(); process.exit(failed.length ? 1 : 0);
