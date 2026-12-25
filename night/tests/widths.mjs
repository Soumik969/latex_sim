// Nothing sticks out, nothing is cut off, at any width: sign-in, projects, editor.
import { open, ok, done } from './kit.mjs';
const W = [320, 360, 390, 480, 600, 700, 760, 761, 820, 900, 1000, 1024, 1100, 1200, 1280, 1366, 1440, 1920, 2560], left = W.flatMap((w) => [['sign-in', '?login'], ['projects', '?like'], ['editor', '#/p/demo']].map(([n, u]) => [w, n, u])); let seen = 0;
await Promise.all([1, 2, 3, 4].map(async () => {
  for (let x = left.shift(); x; x = left.shift()) {
    const [w, n, u] = x, p = await open(u, { w, h: 800, touch: w <= 820, wait: n === 'editor' ? 1300 : 700 });
    const r = await p.evaluate(() => {
      const R = innerWidth, out = [...document.querySelectorAll('body *')].filter((e) => e.getClientRects().length && !e.closest('svg, .cut, .cm-editor, #pdfview, #tabs, #keyrow, .shot, [hidden]') && getComputedStyle(e).visibility !== 'hidden' && e.getBoundingClientRect().right > R + 1 && e.getBoundingClientRect().left < R + 400).map((e) => e.id || e.className || e.tagName);
      const bar = [...document.querySelectorAll('header.tb, #dash-head, .fbar')].find((e) => e.getClientRects().length), kids = bar ? [...bar.querySelectorAll('button, a, h1, .cc, .seg')].filter((e) => e.getClientRects().length && e.getBoundingClientRect().width) : [], hit = [];
      for (const a of kids) for (const b of kids) { if (a === b || a.contains(b) || b.contains(a)) continue; const p = a.getBoundingClientRect(), q = b.getBoundingClientRect(); if (p.left < q.left && p.right > q.left + 1.5 && p.top < q.bottom && p.bottom > q.top) hit.push(`${a.id || a.className} over ${b.id || b.className}`); }
      return { over: document.documentElement.scrollWidth - R, tall: document.documentElement.scrollHeight - innerHeight, out: out.slice(0, 4), hit: hit.slice(0, 4) };
    });
    seen++; if (r.over > 0 || r.out.length || r.hit.length || (n === 'editor' && r.tall > 0)) ok(`${n} at ${w}`, false, r);
    await p.context().close();
  }
}));
ok(`${seen} pages looked at`, seen === W.length * 3); await done();
