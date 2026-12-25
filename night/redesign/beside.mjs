// The mockup and the real page side by side in one picture (mockup left), to compare sizes, colours and spacing by eye.
//   node night/redesign/beside.mjs night/redesign/shots/review.png 1440x900 "editor.html#state=review" "#/p/demo" "window.__t.openPanel('comments')"
//   arguments: picture, size, mockup page and state, path on the test site, optional code to run in the real page; add --dark for dark mode
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { start } from './site.mjs';
const dark = process.argv.includes('--dark'), [out, size, mock, path = '', code = ''] = process.argv.slice(2).filter((x) => x !== '--dark');
if (!mock) { console.log('see the first lines of this file'); process.exit(1); }
const [w, h] = size.split('x').map(Number), S = await start();
const [m, r] = await Promise.all([
  (async () => { const p = await S.open(`mock/${mock}${dark ? `${mock.includes('#') ? '&' : '#'}dark` : ''}`, w, h, { dark }); return p.screenshot({ animations: 'disabled' }); })(),
  (async () => { const p = await S.open(path, w, h, { dark, touch: w < 500 }); if (path.includes('/p/')) await S.showPdf(p); if (code) { await p.evaluate(code); await p.waitForTimeout(400); } return p.screenshot({ animations: 'disabled' }); })(),
]);
const p = await (await S.browser.newContext({ viewport: { width: w * 2 + 16, height: h } })).newPage(), u = (b) => `data:image/png;base64,${b.toString('base64')}`;
await p.setContent(`<body style="margin:0;background:#777;display:flex;gap:16px"><img src="${u(m)}" width="${w}"><img src="${u(r)}" width="${w}">`); await p.waitForTimeout(300);
mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, await p.screenshot()); console.log(`${out}: mockup left, real page right`); if (S.notes.length) console.log([...new Set(S.notes)].join('\n')); await S.close();
