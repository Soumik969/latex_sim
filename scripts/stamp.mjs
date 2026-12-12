// Puts a fingerprint of each file's contents on its link in index.html (style.css?v=1a2b3c4d), so a browser that
// saved the previous version fetches the new one. Without it, people get new HTML with old code for up to 10 minutes.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const page = new URL('../index.html', import.meta.url);
let html = readFileSync(page, 'utf8');
for (const file of ['favicon.svg', 'style.css', 'dist/app.js']) {
  const body = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const v = createHash('sha256').update(body).digest('hex').slice(0, 8);
  const link = new RegExp(`((?:href|src)="${file.replaceAll('.', '\\.')})(?:\\?v=\\w+)?"`);
  if (!link.test(html)) throw new Error(`index.html has no link to ${file}`);
  html = html.replace(link, `$1?v=${v}"`);
}
writeFileSync(page, html);
