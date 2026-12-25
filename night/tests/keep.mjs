// Nothing gets lost in the redesign: every command behind Ctrl P is still there and still does something.
// If a command gets a new name, change its line here on purpose. Never delete a line without the owner's word.
import { launch } from './browser.mjs';
let bad = 0;
const ok = (n, v, x = '') => { if (!v) bad++; console.log((v ? 'ok   ' : 'FAIL ') + n, v ? '' : x); };
const WANT = [
  /^Compile$/, /^Compile on (this computer|the server)/, /^Show or hide the (file tree|sidebar)$/, /^Show or hide the PDF$/, /^Show or hide the outline$/, /^Show only the outline/, /^Focus on writing/, /^Reset the layout$/,
  /^Fold everything$/, /^Unfold everything$/, /^Insert a symbol/, /^Insert a figure/, /^Insert from my figures/, /^Insert a table/, /^Go to line/, /^Go to section/, /^Search in all files$/, /^Comments$/, /^(Track|Suggest) changes$/, /^History$/,
  /^Chat$/, /^Share$/, /^Settings/, /^Word count$/, /^Check grammar$/, /^Download( the)? PDF$/, /^Download( the)? source/, /^Show the (compile|full) log$/, /^New file$/, /^Make a copy of this project$/,
];
const b = await launch(), c = await b.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
await c.route((u) => /sslip\.io$|texlive\.net$|languagetool/.test(u.hostname) || /^479\d$/.test(u.port), (r) => r.abort());
// a fresh page for every command, a few at a time
const labels = await (async () => { const p = await c.newPage(); await p.goto('http://127.0.0.1:8080/#/p/demo'); await p.waitForTimeout(1500); await p.keyboard.press('Control+Shift+P'); await p.waitForTimeout(200); const l = await p.locator('#palette-list li .pl-label').allTextContents(); await p.close(); return l; })();
ok(`${labels.length} commands`, labels.length >= WANT.length, labels.join(' | '));
const run = async (re) => {
  const name = labels.find((l) => re.test(l));
  if (!name) return ok(`command ${re}`, false, 'missing');
  const p = await c.newPage(); let seen = '', err = '';
  p.on('pageerror', (e) => { err = e.message; }); p.on('dialog', (d) => { seen = 'a question'; d.dismiss(); }); p.on('download', () => { seen = 'a download'; }); p.on('popup', () => { seen = 'a window'; });
  await p.goto('http://127.0.0.1:8080/#/p/demo'); await p.waitForTimeout(1500);
  if (/^Reset/.test(name)) { await p.keyboard.press('Control+b'); await p.waitForTimeout(150); }
  if (/^Unfold/.test(name)) { await p.keyboard.press('Control+Alt+['); await p.waitForTimeout(150); }
  await p.keyboard.press('Control+Shift+P'); await p.waitForTimeout(120);
  await p.keyboard.type(name.replace(/…$/, ''));
  await p.evaluate(() => { window.__n = 0; new MutationObserver((l) => { window.__n += l.filter((m) => !(m.target.nodeType === 1 ? m.target : m.target.parentElement)?.closest('#palette, .statusbar')).length; }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true }); });
  await p.keyboard.press('Enter'); await p.waitForTimeout(700);
  if (/^Go to/.test(name)) seen = await p.isVisible('#palette') ? 'the list' : ''; else if (!seen && await p.evaluate(() => window.__n) > 0) seen = 'something moved';
  ok(`command "${name}"`, seen && !err, err || 'nothing happened');
  await p.close();
};
const left = [...WANT]; await Promise.all(Array.from({ length: 5 }, async () => { while (left.length) await run(left.shift()); }));
await b.close();
console.log(bad ? `${bad} problem(s)` : 'all good'); process.exit(bad ? 1 : 0);
