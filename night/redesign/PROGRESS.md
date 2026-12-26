# Progress (only on the branch `claude/redesign`)

The next run reads this first. Keep it short and true: what works, what is half done, what was decided and why.

## Pieces
| Piece | State | Notes |
|---|---|---|
| 0 Safety net | done 2026-12-25 | see below |
| 1 One look | done 2026-12-25 | colours, type, buttons, dark mode: `contrast.mjs` and `values.mjs` are clean |
| 2 No more browser boxes | done 2026-12-25 | `src/ui.js`: names typed in place, Undo, sheets, menus, hints; `kit.mjs` fails a test when a browser box appears |
| 3 Projects and New project | done 2026-12-25 | `src/projects.js`; tests `dashtest`, `trash`, `tags`, `tpl` |
| 4 Editor sidebar | done 2026-12-25 | `src/editor.js`; tests `sidebar`, `find`, `errs`, `projver` |
| 5 Compile capsule and PDF | done 2026-12-25 | test `compile` with a stand-in for the server: Stop, no quiet change of compiler, errors, this computer |
| 6 Comments, sharing, settings, history | done 2026-12-25 | test `people`: two pages in one room of the stand-in database |
| 7 Phone and tablet | done 2026-12-25 | tests `phone`, `widths`; a real iPhone and Android phone were not tried yet |
| 8 Sign-in | done 2026-12-25 | test `signin`; pictures by `night/tests/frontpic.mjs`, icons by `night/tests/icons.mjs` |
| 9 Speed and last check | done 2026-12-25 | the first page loads about half of what it did (251 KB instead of 495 KB, packed); the editor is loaded when it is needed |

## Piece 0, what is there
- `src/store.js`: `store` instead of `localStorage` everywhere, `PREVIEW` (are we at `/next/`), `HOME` (today's address).
- At `/next/`: no service worker, no install, links that people share go to today's address, "Back to today's design" in the menu under your picture (`#btn-today`).
- `fonts/`: Inter, JetBrains Mono and Libertinus as our own files, not used by the page yet (piece 1). The mockups use them.
- `<meta name="tt-design" content="2">` in `index.html` marks the new design. The live check refuses it at today's address.
- Tests: `keep.mjs` (all 30 commands), `nextpage.mjs` (the preview leaves today's settings alone), `previewsafe.mjs`. `mix.mjs <commit>` can start from any older version.

## Decisions
- 2026-12-25: all pieces were built in one day session, on the owner's word ("finish it like a final product"), and the night run is paused.
- 2026-12-25: `src/app.js` was split: `base.js`, `ui.js`, `files.js`, `projects.js`, `editor.js`. The editor is a file of its own that is loaded later; when it is gone after an update, the page starts again once.
- 2026-12-25: a new field `thumb` on a project (page 1 as a small picture, under 40 KB, at most every 10 minutes). Old versions ignore it; the database rules did not change.
- 2026-12-25, live: with animation effects switched off in the system, the rule for less movement made the typing cursor race. Endless animations have
  their own duration in that rule now, and `theme.mjs` counts the blinks.
- 2026-12-25, live: nothing waits for the answer of the server any more where the browser keeps the change anyway (`soon` in `src/base.js`): Trash and its
  Undo, a new file, resolving a comment, replacing everywhere. `slowline.mjs` tests a slow line, no connection, and a server that says no.
- 2026-12-25: tested in Firefox 162 and WebKit 27.2 (Safari's engine) too. `TT_BROWSER=firefox node night/redesign/test.mjs`, or `webkit`, after
  `npx playwright-core install firefox webkit` in `night/tests` (about 200 MB; set `PLAYWRIGHT_BROWSERS_PATH` to keep them out of the way). What was found:
  - Safari types into the text also when a file in the list or a menu has the focus: `beforeinput` stops that (`src/editor.js`).
  - pdf.js: the `legacy` build plus `Promise.withResolvers`, or older iPhones only get the browser's own viewer. At most 16 million dots per page on touch devices.
  - Firefox does not draw the blur behind menus on every computer: they are solid there. `field-sizing: content` lines the choices up.
  - Safari blocks `http://127.0.0.1` from the site, so the compiler on one's own computer cannot work there: the site says so.
  - An iPhone's keyboard lies over the page: the editor ends above it (`keyRow`). Tested with an imitated keyboard, not yet on a real phone.
  - These test builds never draw blur, and Playwright's Firefox cannot play a phone (`isMobile`).
- 2026-12-25, wish of the owner ("this kinda filing and the glass effect", seen in their notes app): a third view of the projects, covers to glide through
  (`src/glide.js`), and glass in three kinds (`data-glass` on `<html>`: clear, tinted, solid). No background pictures; the covers themselves glide behind
  the floating glass sidebar. The cover is page 1 of the main file: small in the project (`thumb`), sharp in `files/<main file>/chunks/cover`
  (`src/covers.js`), so no new database rules were needed. A project without one is compiled quietly from the covers view, one at a time.
- 2026-12-26: "Send to TeXTogether" from the owner's notes app (`src/received.js`, test `fromnotes`). The two pages talk with `postMessage` at the exact address
  `https://soumik-notes.github.io`; on one's own computer also `http://localhost:4870` (their test) and `:4880` (ours). Form: `{ texfig: 1, name, files, tex }`,
  answers `{ texfig: 1, ready }` and `{ texfig: 1, got: true | false }`. Nothing is added by itself; the bar above the text asks for the place. The notes app
  uses the tab name `textogether`, so a second figure comes into the open tab as a `hashchange`: the address is put back and the open project is not touched.
- 2026-12-25: `server/server.js` ends LaTeX when the browser hangs up (Stop, or a closed page) and puts LaTeX's notes back as they were. `serverstop.mjs` tests it
  with real LaTeX. It works once the owner has installed it: on the server and in the compiler on their own computer.
- 2026-12-25: the preview at `next/` becomes a small page that forwards to the real address after the switch (`forward.html`).

## KEEP.md, ticked
(copy the lines of a piece here once they work in the new design)
