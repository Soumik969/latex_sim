// Which browser the tests use: Microsoft Edge on Windows; elsewhere a Chromium that is already installed
// (the cloud machine has one in /opt/pw-browsers and blocks Playwright's own download), else Playwright's own.
import { chromium } from 'playwright-core';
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

export const launch = () => chromium.launch(process.platform === 'win32'
  ? { channel: 'msedge', headless: true }
  : { headless: true, executablePath: installedChromium() });
