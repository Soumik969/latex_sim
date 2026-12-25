# Night build: how it works

The owner wants the queue finished in one 10-hour night window (23:45 to about 09:45 IST, two usage windows back to back).
A cloud task starts at 23:45 IST and again at 04:45 IST. Each run works through `night/QUEUE.md` from the top, one item
after another: build, test, publish, check the live site, then the next item, until the queue is done or the run is cut
off by the usage limit (the 04:45 run then carries on). GitHub Pages serves the `main` branch at
https://soumik969.github.io/latex_sim/. The owner gave full control to publish on 2026-12-17, on one condition: the live site
must never be left broken. The owner is not a programmer; write reports in plain words.

**Since 2026-12-25 the queue has two kinds of items.** The numbered rows (`todo`) are changes to the site people use: everything below
applies. Rows R1 to R9 (`ready`) are the **redesign**: they are built on a branch, shown at a preview address, and never pushed to
today's site. When no `todo` row is left, go on with them, as described under "Redesign items". Where that part says something
different from the rest, it wins.

## Hard rules
- Every item is built, tested, committed, published and live-checked ON ITS OWN before the next one starts, so a cut-off
  run never leaves half a feature live. Publish only with a normal `git push origin main` (never force-push, never
  rewrite history), and only after every test passes.
- Items that need the owner (a `firestore.rules` change pasted into Firebase, a change to the compile server in `server/`
  that must be deployed over SSH, anything that costs money, or a product decision) are built and tested but NOT
  published: push them to a branch `claude/night-held-<YYYY-MM-DD>-<item>` and explain in the report what the owner must do.
  Then go on with the next item from main.
- Only `todo` items, and the redesign rows as described below. Never start anything from the "Later" list in QUEUE.md: those wait for a talk with the owner.
- Never touch Firebase, the Oracle server, GitHub settings or other repos. The repo is public: no personal data
  (names, emails, IDs of real people or projects) in code, tests, reports or commit messages.
- If something is unclear or risky, do not publish it: hold it (as above) and explain, then continue with the next item.
- Commit with `git -c user.name=Claude -c user.email=noreply@anthropic.com commit`, message ending with
  `Co-Authored-By: Claude <noreply@anthropic.com>`.

## Is another run still busy? (check first)
Both runs push to main, so they must not work at the same time. At the start run `node night/redesign/preview.mjs busy`:
- `free`: go ahead. If the last run was cut off, go on with what it left.
- `MAYBE BUSY`: another run is still working, or it was cut off a short while ago. A run that works leaves a sign at least every 30
  minutes, so wait 45 minutes (`sleep 540`, five times) and run it again. A newer sign: stop at once without changing anything. No newer sign:
  the other run is gone, go ahead.

Right after that commit + push your report file `night/reports/<YYYY-MM-DD-HHMM>.md` (IST start time) with the line "Run started" so the
other run can see you. Push the report again after every item (it is part of each item's commit), and whenever 30 minutes have passed.

## Steps
1. Read this file and `night/QUEUE.md`. Do the busy check above. If there is no `todo` row, go to "Redesign items". If nothing is
   `change`, `building` or `ready` there either (or it says `pause`), end the report with `RUN FINISHED` (nothing to do), push it, and stop.
2. Setup: `npm ci` in the repo root; `npm ci` in `night/tests`. The tests use the Chromium already installed on the cloud
   machine (/opt/pw-browsers, found by night/tests/browser.mjs); the cloud blocks Playwright's own download, so do not try
   `playwright install`. If no browser is found, say so in the report and do not publish anything.
3. For each `todo` item, top to bottom:
   a. `git pull` (stay on main). Build the item in `src/`, `style.css`, `index.html` as needed, following the design rules below.
   b. `npm run build` in the repo root. It stamps `?v=<hash>` on the links in index.html: always commit index.html with dist/.
   c. Test (fake Firebase, no real data) in `night/tests`:
      - All at once, in about a minute: `node night/redesign/test.mjs` from the repo root (builds the test site, starts the server, runs every
        test listed in it, stops the server). Or by hand:
      - `node build.mjs`, then `node serve.mjs &` (port 8080; remember the PID).
      - Run `dashtest.mjs trash.mjs errs.mjs find.mjs mathprev.mjs pwa.mjs mix.mjs` and every test added by earlier items
        (listed under "Tests added" in QUEUE.md). Each must end with "all good" / "all passed"; mix.mjs must end
        "with the fix: ... no errors". (use.mjs has one known stale check, "search on two rows", that also fails on the
        published site; ignore only that one if you run it.)
      - Write a new test file for the item in the same style, add its name under "Tests added" in QUEUE.md and to `TESTS` in
        `night/redesign/test.mjs`, and run it.
      - Take screenshots of the new feature (light and dark, 1366px and 390px wide) and LOOK at them; fix anything ugly.
        Screenshots are not committed (*.png is ignored).
      - Stop the server.
   d. Commit the item (one commit) together with the updated QUEUE.md (status published / held / blocked, date, short
      commit id) and your report file. If the item needs the owner, push it to its held branch instead (see hard rules),
      `git checkout main`, and record it in QUEUE.md and the report on main.
   e. Publish: `git push origin main`, then `node night/tests/livecheck.mjs` (waits up to 10 minutes for GitHub Pages,
      compares the live files with the repo, loads the live site in a browser). Exit code 0 = good.
      - If it fails: `git revert --no-edit HEAD`, push again, run livecheck.mjs again to confirm the old version is back,
        push the item to `claude/night-held-<date>-<item>`, mark it held in QUEUE.md with why, and STOP the run (something is
        wrong; the owner should look before more is published). End the report with `RUN FINISHED` and push.
      - If the push itself is refused (permissions), push to `claude/night-<date>` instead, say so at the top of the report,
        and stop.
4. When no `todo` row is left, do the redesign rows of this run (next part), then end the report with a line `RUN FINISHED` and push.

## Redesign items (rows R1 to R9 in QUEUE.md)
The owner approved a new design and wants to see it at a second address first: https://soumik969.github.io/latex_sim/next/ (the same
accounts and projects). **Today's site must not change until the owner says switch.** Everything is explained in
`night/redesign/README.md`: read it before you start, then only the file of the piece you are on.

- **Order:** first all normal `todo` rows, one by one, as described above. Then `change` rows of the redesign (wishes of the owner after looking at
  the preview), then the first R row that is `building` or `ready`. Never skip ahead: each piece stands on the one before.
- **How much:** one large piece (L) per run, or up to two small or medium ones (S, M). Then stop, even if time is left: the owner looks at the
  preview in between. If the line `Redesign:` above the table says `pause`, do no R rows at all.
- **Where:** on the branch `claude/redesign`, never on main (the sentence "commit, git push origin main" in your task is about the numbered
  rows). `node night/redesign/preview.mjs open` prepares the branch and a second copy of main in the folder `.main`; from then on edit
  `QUEUE.md` and the report only there (`.main/night/…`). `preview.mjs publish` copies the finished site into `next/` on main and refuses to touch
  anything else. `preview.mjs check` replaces `livecheck.mjs`. Both fail if the new design turns up at today's address; then revert that
  push at once.
- **Large pieces take long.** Set the row to `building <date>` when you start. After every step that works: commit and push the branch and write a line
  into `night/redesign/PROGRESS.md` (on the branch), so that the next run can go on if you are cut off. When 30 minutes pass without a
  push: `preview.mjs note "what you are doing"`, or the other run thinks you are gone (see "Is another run still busy?").
- **Finished** means: every point under "Done when" of the piece, all tests, the photos and the side-by-side pictures looked at. Then publish to the
  preview, check, and set the row to `preview <date> <commit>`. Not finished when the run ends: leave it `building` with a note what is
  missing; do not publish half a piece.
- **If the preview fails** and cannot be repaired: publish the last good commit of the branch again, mark the piece `blocked` with the reason, and stop
  the run. If `check` says that *today's site* differs from the repo, stop at once and put that at the top of the report.
- **Never** in a night run: `night/redesign/SWITCH.md`, a merge of `claude/redesign` into main, changes to `firestore.rules`, `server/`, `sw.js` or the stored data.
- **In the report**, for each piece: the address of the preview, three to six things to look at, in plain words ("Press Compile and watch the
  capsule in the middle"), what is not there yet, and questions if there are any.

## Report (night/reports/YYYY-MM-DD-HHMM.md)
Top: one line per item: **PREVIEW** (redesign, with the address), **PUBLISHED**, **HELD (what the owner must do)**, **BLOCKED (why)** or **ROLLED BACK (why)**.
Then, per item, in plain words: what was built, how to try it on the live site (press Ctrl+Shift+R once to get the new
version), and anything uncertain. Short. Last line `RUN FINISHED` once the run is done (missing = cut off or still busy).

## Design rules and lessons (keep these)
(The look comes from `night/redesign/README.md`: colours, sizes and parts. `values.mjs`, `contrast.mjs` and the mockups there show when something leaves the family.)
- Look: like Apple's own apps. White or near-black, soft greys, one blue (#0071e3), Inter for the page, JetBrains Mono for the source. No gradients,
  no boxes inside boxes, no emoji anywhere: use the line icons (`<symbol id="i-…">` in index.html; add new ones in the same Lucide style).
- Things happen at once with Undo; only what cannot be undone asks first, in our own sheet (`ask` in src/ui.js), never in a box of the browser.
  Names are typed where they stand (`nameInPlace`). Menus, windows and sheets come from src/ui.js, so that Esc, focus and phones work everywhere.
- The editor top bar stays on one line; Compile is the only filled button there.
- For new UI, copy how a familiar real product does it (Overleaf first). The owner rejected invented designs as "AI-looking".
- GitHub Pages caches files for 10 minutes. An update once made browsers run old app.js with new index.html and the
  projects list looked deleted. That is why build stamps ?v=; mix.mjs tests the old-to-new visit.
- CodeMirror panels have z-index 300: pop-ups and toasts need more.
- Compiles to the local compiler (127.0.0.1) must use fetch, not XMLHttpRequest. Any fallback must be announced to the user.
- The editor's active-line highlight must stay see-through, or it hides the text selection.
- Fast preview inserts its switch on the same line as \begin{document}, so line numbers and SyncTeX stay right.
- Compile server: keep-alive 65 s on purpose; every endpoint checks project membership with the caller's own Firestore sign-in.
- Projects have `updated`/`updatedBy` (last modified) and `trashed`/`trashedBy` (Trash, purged after 30 days).
- templates/*.webp are first pages of src/templates.js: compile with latexmk, `pdftoppm -r 110 -png -singlefile` into
  night/tests/tpl/<id>.png, then `python night/tests/thumbs.py` (add the id to its table). If TeX is not available, say so
  in the report and hold the item.
- The equation preview (src/mathpreview.js) loads KaTeX lazily; the build copies its css and woff2 fonts to dist/katex/.
- sw.js is network-first and only handles this site's own files; keep it that way. It leaves `next/` alone on purpose: it keeps one copy of
  the page for working offline, and a visit to the preview would replace it (`previewsafe.mjs` tests this).
