# Progress (only on the branch `claude/redesign`)

The next run reads this first. Keep it short and true: what works, what is half done, what was decided and why.

## Pieces
| Piece | State | Notes |
|---|---|---|
| 0 Safety net | done 2026-12-25 | see below |
| 1 One look | | |
| 2 No more browser boxes | | |
| 3 Projects and New project | | |
| 4 Editor sidebar | | |
| 5 Compile capsule and PDF | | |
| 6 Comments, sharing, settings, history | | |
| 7 Phone and tablet | | |
| 8 Sign-in | | |
| 9 Speed and last check | | |

## Piece 0, what is there
- `src/store.js`: `store` instead of `localStorage` everywhere, `PREVIEW` (are we at `/next/`), `HOME` (today's address).
- At `/next/`: no service worker, no install, links that people share go to today's address, "Back to today's design" in the menu under your picture (`#btn-today`).
- `fonts/`: Inter, JetBrains Mono and Libertinus as our own files, not used by the page yet (piece 1). The mockups use them.
- `<meta name="tt-design" content="2">` in `index.html` marks the new design. The live check refuses it at today's address.
- Tests: `keep.mjs` (all 30 commands), `nextpage.mjs` (the preview leaves today's settings alone), `previewsafe.mjs`. `mix.mjs <commit>` can start from any older version.

## Decisions
(date, piece, decision, reason)

## KEEP.md, ticked
(copy the lines of a piece here once they work in the new design)
