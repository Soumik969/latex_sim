// The two pictures of the editor on the sign-in page, made from the real editor with invented people and text.
//   node night/tests/frontpic.mjs      (needs port 8080 free; run it again after the editor looks different)
import { mkdirSync, writeFileSync } from 'node:fs';
import { start } from '../redesign/site.mjs';
const W = 1180, H = 720, dir = new URL('../../img/', import.meta.url);
mkdirSync(dir, { recursive: true });
const S = await start();
for (const dark of [false, true]) {
  const p = await S.open('#/p/demo', W, H, { dark, dpr: 2 });
  await S.showPdf(p);
  await p.waitForTimeout(500);
  await p.mouse.move(W - 4, H - 4);
  const png = (await p.screenshot()).toString('base64');
  const out = await p.evaluate(async ([b, w, h]) => {
    const img = new Image(); img.src = `data:image/png;base64,${b}`; await img.decode();
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h }); c.getContext('2d').drawImage(img, 0, 0, w, h);
    for (const q of [0.86, 0.8, 0.72, 0.64, 0.55]) { const s = c.toDataURL('image/webp', q).split(',')[1]; if (s.length * 0.75 < 120_000 || q < 0.6) return [s, q]; }
    return null;
  }, [png, W * 2, H * 2]);
  const name = `editor-${dark ? 'dark' : 'light'}.webp`, data = Buffer.from(out[0], 'base64');
  writeFileSync(new URL(name, dir), data);
  console.log(name, `${Math.round(data.length / 1024)} KB`, `quality ${out[1]}`);
}
await S.close();
