// Which browser the tests use: Microsoft Edge on Windows; elsewhere a Chromium that is already installed
// (the cloud machine has one in /opt/pw-browsers and blocks Playwright's own download), else Playwright's own.
// Another engine: TT_BROWSER=firefox or TT_BROWSER=webkit (Safari's), after `npx playwright-core install firefox webkit` in this folder.
import { chromium, firefox, webkit } from 'playwright-core';
import { existsSync, readdirSync } from 'node:fs';

function installedChromium() {
  const base = process.env.PLAYWRIGHT_BROWSERS_PATH || '/opt/pw-browsers';
  if (!existsSync(base)) return undefined;
  const exes = ['chrome-linux/chrome', 'chrome-linux64/chrome', 'chrome-headless-shell-linux64/chrome-headless-shell'];
  for (const d of readdirSync(base).sort().reverse()) {
    for (const e of exes) if (existsSync(`${base}/${d}/${e}`)) return `${base}/${d}/${e}`;
  }
  return undefined;
}

export const ENGINE = process.env.TT_BROWSER || 'chromium';
export async function launch() {
  const other = { firefox, webkit }[ENGINE];
  if (!other) return chromium.launch(process.platform === 'win32' ? { channel: 'msedge', headless: true } : { headless: true, executablePath: installedChromium() });
  const b = await other.launch({ headless: true });
  if (ENGINE === 'firefox') { // it cannot play a phone: a narrow window with touch has to do
    const make = b.newContext.bind(b);
    b.newContext = ({ isMobile, ...o } = {}) => make(o);
  }
  return b;
}
