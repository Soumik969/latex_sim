# Night build: how it works

A cloud task runs every night at 23:40 IST. It builds ONE item from `night/QUEUE.md`, tests it, and publishes it to the live
site (GitHub Pages serves the `main` branch at https://soumik969.github.io/latex_sim/). The owner gave full control to publish
on 2026-12-17, on one condition: the live site must never be left broken. The owner is not a programmer; write reports in plain words.

## Hard rules
- One item per night. Publish only after every test passes, only with a normal `git push origin main`
  (never force-push, never rewrite history).
- Items that need the owner (a `firestore.rules` change pasted into Firebase, a change to the compile server in `server/`
  that must be deployed over SSH, anything that costs money, or a product decision) are built and tested but NOT
  published: push them to a branch `claude/night-held-<YYYY-MM-DD>` and explain in the report what the owner must do.
- Never touch Firebase, the Oracle server, GitHub settings or other repos. The repo is public: no personal data
  (names, emails, IDs of real people or projects) in code, tests, reports or commit messages.
- If something is unclear or risky, do not publish. Push the work to `claude/night-held-<date>` and explain.
- Commit with `git -c user.name=Claude -c user.email=noreply@anthropic.com commit`, message ending with
  `Co-Authored-By: Claude <noreply@anthropic.com>`.

## Steps
1. Read this file and `night/QUEUE.md`. Take the first `todo` item. If none is left, write a one-line report and stop.
2. Setup: `npm ci` in the repo root; `npm ci` in `night/tests`. The tests use the Chromium already installed on the cloud
   machine (/opt/pw-browsers, found by night/tests/browser.mjs); the cloud blocks Playwright's own download, so do not try
   `playwright install`. If no browser is found, say so in the report and do not publish.
3. Build the item in `src/`, `style.css`, `index.html` as needed, following the design rules below.
4. `npm run build` in the repo root. It stamps `?v=<hash>` on the links in index.html: always commit index.html together with dist/.
5. Test (fake Firebase, no real data) in `night/tests`:
   - `node build.mjs`, then `node serve.mjs &` (port 8080; remember the PID).
   - Run `dashtest.mjs trash.mjs errs.mjs find.mjs mathprev.mjs pwa.mjs mix.mjs`. Each must end with "all good" / "all passed";
     mix.mjs must end "with the fix: ... no errors". (use.mjs has one known stale check, "search on two rows", that also
     fails on the published site; ignore only that one if you run it.)
   - Write a new test file for the item in the same style, add it to this list, and run it.
   - Take screenshots of the new feature (light and dark, 1366px and 390px wide) and LOOK at them; fix anything ugly.
     Screenshots are not committed (*.png is ignored).
   - Stop the server.
6. Commit the item on main (one commit). Update `night/QUEUE.md` (published / held / blocked, date, short commit id) and add
   `night/reports/<YYYY-MM-DD>.md` (see below) in the same commit.
7. Publish: `git push origin main`, then `node night/tests/livecheck.mjs` (waits up to 10 minutes for GitHub Pages, compares
   the live files with the repo, loads the live site in a browser). Exit code 0 = good.
   - If it fails: `git revert --no-edit HEAD`, push again, run livecheck.mjs again to confirm the old version is back, and
     push the item to `claude/night-held-<date>`. Add a short `night/reports/<date>-rollback.md` saying what failed.
   - If the push itself is refused (permissions), push to `claude/night-<date>` instead and say so at the top of the report.

## Report (night/reports/YYYY-MM-DD.md)
First line: **PUBLISHED**, **NOT PUBLISHED (why)** or **ROLLED BACK (why)**. Then, in plain words: what was built, how to
try it on the live site (press Ctrl+Shift+R once to get the new version), test results, anything the owner must do, and
anything uncertain. Short.

## Design rules and lessons (keep these)
- Look: black on white with one blue (#1b4bc2), no gradients, no boxes inside boxes, no emoji anywhere: use the line icons
  (`<symbol id="i-…">` in index.html; add new ones in the same Lucide style). Titles in Libertinus Serif, editor UI in
  Source Sans 3; the projects page copies app.inscrive.io's layout in Inter with dark greys.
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
- sw.js is network-first and only handles this site's own files; keep it that way.
