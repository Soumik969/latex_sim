# The redesign: how it was built, and the rules of the look

**Live since 2026-12-25** (`f56fb2e`). Everything below was written before the work: "today's site" means the old design, and "the preview" the address
`next/`. The rules of the look still hold for every change: sizes, colours, corners, times and wording. Run `values.mjs` and `contrast.mjs` after
changing `style.css`.

TeXTogether gets a new design that follows apps Apple already makes: **Finder** for the projects page, **Xcode and Pages** for the
editor. White paper, quiet tools, one blue button. The owner approved the plan and the mockups on 2026-12-25. This folder has
everything needed to build it. Read this page once per run, then only the file of the piece you are on.

| Here | What it is |
|---|---|
| `mock/*.html`, `mock/ui.css`, `mock/ui.js` | The approved mockups. Real web pages: **copy sizes, colours, spacing, times and icons from them, never invent values.** |
| `pieces/1.md` … `pieces/9.md` | One file per piece: what to build, what to watch out for, what "done" means |
| `KEEP.md` | Everything the site can do today. Nothing on it may get lost |
| `PROGRESS.md` (only on the branch) | What is finished, half finished or decided, so the next run can go on |
| `preview.mjs`, `test.mjs`, `shots.mjs`, `beside.mjs`, `contrast.mjs`, `values.mjs` | The tools, see below |
| `SWITCH.md` | How the new design replaces today's site. **Only when the owner says so. A night run never does this** |

## What the owner cares about
- Apple's care for small things. They decide here: a press that is answered, text that lines up, a list that does not jump, words
  that fit.
- Rejected before: designs that look invented or AI-made. When the mockup leaves something open, do what Finder, Pages, Xcode,
  Notes or System Settings does. No gradients, no emoji (line icons only), no decoration, no second accent colour, no boxes in boxes.
- The owner is not a programmer. Reports say in plain words what is new and what to try.

## The two sites
- **Today's site** (the files in the root of `main`) must not change at all until the owner says switch. People use it every day.
- **The preview** is https://soumik969.github.io/latex_sim/next/ with the same accounts and the same real projects. It is built on the
  branch `claude/redesign`; `preview.mjs` copies the finished site into `next/` on `main` and refuses to touch anything else.
- The folder `next/` is that copy. Only `preview.mjs` writes it. Never edit it by hand, and leave it out when you search the code.

Because both work on the same real projects, the redesign may **never**:
1. change `firestore.rules`, `server/`, `firebase-config.js`, `sw.js` or `manifest.webmanifest`;
2. change how anything is stored. Today's site must be able to read everything the preview writes. The one new field is `thumb` on a
   project (piece 3). `userprefs` accepts only `tags`, `assign` and `archived`; everything else about a person's view stays in the browser;
3. use `localStorage` directly. Use `store` from `src/store.js`: in the preview it reads today's values but writes its own. If a value
   changes its meaning, give it a new name and read the old one once to carry the choice over;
4. update packages, above all `firebase` (a newer one could change the offline data that today's site also uses), or add packages that
   run in the browser without a very good reason;
5. delete, move or rewrite anything in a real project by itself.

## One piece, step by step
```bash
node night/redesign/preview.mjs open            # branch ready, newest main merged in; a second copy of main lies in .main/
node night/tests/build.mjs                      # the test site, built from the branch (fake Firebase, invented people)
node night/redesign/shots.mjs take before       # photos of all screens before you start
```
1. Read `PROGRESS.md`, then the file of the piece, then the mockup states it names. Open the mockup with `beside.mjs` and LOOK at it.
2. Build in the order given in the piece. After every step that works: `npm run build`, `git add -A`, commit on `claude/redesign`,
   `git push origin claude/redesign`, and one line in `PROGRESS.md`. A run can be cut off at any moment; nothing may be lost.
3. Whenever 30 minutes pass without a push: `node night/redesign/preview.mjs note "what you are doing"`. It adds a line to the night report, so
   that the other run knows you are still working.
4. Check (all of it, every time; give the tests and `preview.mjs check` a time limit of ten minutes):
```bash
node night/redesign/test.mjs                    # every automatic test, about a minute. One red test = nothing is published
node night/redesign/contrast.mjs                # must end with "all text is strong enough" (from piece 1 on)
node night/redesign/values.mjs                  # must end with "one family" (from piece 1 on)
node night/redesign/shots.mjs take after        # then: compare before after. Only what you meant to change may differ
node night/redesign/beside.mjs night/redesign/shots/review.png 1440x900 "editor.html#state=review" "#/p/demo" "window.__t.openPanel('comments')"
```
   `beside.mjs` puts the mockup (left) and the real page (right) in one picture. Make one for every mockup state the piece names, light
   and dark (`--dark`), and open the pictures (pictures belong into `night/redesign/shots/`, git ignores that folder). Compare: text size and weight, heights, gaps, alignment, icon size, colours. Fix what differs. Then
   look at 390, 820, 1100 and 1920 wide, a very long project name, 0 items and 200 items (`night/tests/stub.mjs` makes the invented data; `?empty`,
   `?login` and `?verify` in the address change it, add what you need).
5. Do it once with the keyboard only, and tick the lines of `KEEP.md` that the piece touches (in `PROGRESS.md`).
6. `npm run build`, `git add -A`, commit, push the branch. In the second copy of `main`: set the row in `.main/night/QUEUE.md`, write the
   report in `.main/night/reports/`. Then:
```bash
node night/redesign/preview.mjs publish "Piece 1: One look"
node night/redesign/preview.mjs check           # waits for GitHub Pages; opens the preview and today's site
```
   If `check` fails because of the preview: fix it or publish the last good commit again. If it says today's site differs from the
   repo: stop the run and put that at the top of the report.

Commit messages end with `Co-Authored-By: Claude <noreply@anthropic.com>`; commit with
`git -c user.name=Claude -c user.email=noreply@anthropic.com commit`. Always `git add -A` before a commit: the build makes new files.

## The rules of the look
**Values.** `mock/ui.css` holds them all: colours for light, dark and "more contrast", two typefaces, corners, shadows, times.
- Text sizes: 11, 12, 13 (most of the interface), 14 (names, window titles), 17 (sheet titles), 21, 28 (page title), 60 (sign-in). Weights
  400, 500, 600. On a phone 16 for text and fields, 13 for small text, 31 for the page title.
- Spacing in steps of 4. Rows: 28 (file list), 40 (settings), 56 (projects), 70 (projects on a phone). Top bar 52. Buttons 32, small ones 28 or 26.
- Corners: 7 small, 12 medium, 18 large, capsules for buttons. An inner corner is the outer corner minus the gap between the two.
- Colour: blue only for the button to press and for what is chosen. Green, amber, red only for a state. Never colour as decoration.
- Glass (`--glass` with blur) only for small things that float: menus, the PDF tools, the message at the bottom. Never for panes or sheets.
- Icons: the `<symbol id="i-…">` sprite in index.html, drawn as in `mock/ui.js`, stroke 1.6, 16 px (17 in tool buttons).

**Every control has all of its states**: at rest, pointed at, pressed (`:active`), chosen, focused by keyboard (the 3 px ring, only
`:focus-visible`), disabled, busy (keeps its words and its width), light and dark, and on touch at least 44 × 44 to hit (28 × 28 is the
smallest allowed, for things that matter less).

**Motion**: 80 ms for a press, 160 for menus and switches, 240 for panels, 320 for sheets, curve `cubic-bezier(.4,0,.6,1)`. Typing, changing files,
filtering and sorting do not move at all. `prefers-reduced-motion` stops everything.

**Nothing jumps**: a list that is redrawn because somebody else changed something must not lose the scroll position, the focus, an open
menu or a name being typed. `renderDash`, `renderFiles` and `renderPanel` run on every change anybody makes.

**Waiting**: under 200 ms show nothing. After that, grey shapes in the form of what will come. **Empty places** say what belongs there and offer the
first step. **Errors** stand next to what failed, say what is wrong in one plain sentence, and offer the way out.

**Words**: short, calm, no jargon, no exclamation marks, no "please", no "successfully". A button says what it does, and the message
afterwards uses the same word: Move to Trash, then Moved to Trash. Sentence case. "…" only when more has to be filled in. Dates: `14 min ago`,
`Yesterday`, `9 Dec`, with the exact time as a hint. People by name, "You" for yourself.

**Accessibility**: real `<button>`, `<a>`, `<input>`, `<dialog>`. Every icon button has an `aria-label`. Lists: Tab reaches the list, arrows move
inside it. Esc closes the topmost thing and the focus goes back to where it came from. Messages use `role="status"`, errors `role="alert"`.

## The code
- `src/app.js` is one long file. New parts go into new files where that is natural (`src/ui.js` for menus, sheets, messages, naming in
  place; `src/projects.js` for the projects page). No framework. Small functions, comments that say why, like the code that is there.
- Names in the mockups (`.row`, `.side`, `.card`, `.menu`, `.find`, `.panel` …) may exist in `style.css` with another meaning. Search before you copy
  a class, and delete old rules when nothing uses them any more. The style sheet should get shorter, not longer.
- The tests and tools find things by id and class (`#btn-new`, `.proj-card`, `[data-menu]`, `#btn-share`, `#btn-compile`, `#btn-symbols` …) and call
  `window.__t` (see `night/tests/build.mjs`): `openPanel`, `showPdf`, `openPalette`, `setLog`. Keep these names on the new things. Where that makes no
  sense, change the test or the photo step in the same commit. Never make a test weaker to get it green.
- The rules under "Design rules and lessons" in `night/NIGHT.md` about technique still count (stamps, z-index, 127.0.0.1, the
  see-through line highlight, Fast preview). The ones about the look (blue #1b4bc2, Libertinus and Source Sans, the copied projects
  page, "Compile is the only filled button in the top bar" as a single line) are replaced by this page.

## If something is unclear
Look at the mockup, then at what Apple's app does. Still unclear, small: decide, and write the decision into `PROGRESS.md` and the
report. Unclear and big (a feature would disappear, data would change, money, the server): do not build that part, put it into the
report as a question to the owner, go on with the rest.
