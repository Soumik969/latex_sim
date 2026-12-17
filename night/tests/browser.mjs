// Which browser the tests use: Microsoft Edge on Windows, Playwright's own Chromium elsewhere
// (install it once with: npx playwright-core install chromium).
import { chromium } from 'playwright-core';
export const launch = () => chromium.launch(process.platform === 'win32' ? { channel: 'msedge', headless: true } : { headless: true });
