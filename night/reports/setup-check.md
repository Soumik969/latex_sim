# Night build setup check (2026-12-17)

**Result: setup works. All 7 tests passed. Publishing to main was tested by this very commit.**

- Setup took about 2 minutes. `npm ci` worked in both places.
- `npx playwright-core install chromium` FAILED: the cloud network blocks the download host (cdn.playwright.dev, HTTP 403).
  Fix (environment only): the machine already has Chromium in /opt/pw-browsers. I set `PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers`
  and added a symlink `chromium_headless_shell-1259` -> `chromium_headless_shell-1243` there, because the installed Playwright
  wants build 1259. Chromium then starts fine. Future nights must repeat this (the machine is fresh each time), and `--with-deps`
  is not needed.
- `npm run build` in the repo root left `git status` clean: the committed dist/ matches.
- Tests (fake Firebase): dashtest all passed; trash all good; errs all good; find all good; mathprev all good;
  pwa all good; mix ended "with the fix: 9 projects -> 6 projects no errors" (its "published now" line shows the old problem, as intended).
- Harmless noise: mathprev logs one blocked external request (network policy), and mix mentions one blocked host. Neither failed a test.
- Note: the cloud network may block the live site too, so the live check could fail for network reasons rather than site reasons.
