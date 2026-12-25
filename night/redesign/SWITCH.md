# Switching to the new design

**Done on 2026-12-25** on the owner's word ("Yes, make it live"), merge `f56fb2e`. The way back is step 6: `git revert -m 1 f56fb2e`, push, livecheck.

Only when the owner says so in a chat, in a normal session with somebody watching. Never in a night run.

1. `node night/redesign/preview.mjs open`, then all of `test.mjs`, `contrast.mjs`, `values.mjs`. Also `node night/tests/mix.mjs origin/main`: a visitor who still has today's files in the browser gets the new page and must see
   the projects.
2. Remember the way back: `git rev-parse origin/main`.
3. In the second copy of `main`: `git merge --no-ff claude/redesign` (message: what changes for people). Write `Switched: yes` on a line of its own in `night/QUEUE.md`: until then `livecheck.mjs` refuses the new
   design at today's address (it looks for the mark `tt-design` in `index.html`). `manifest.webmanifest` gets the new colours. `README.md` describes the new places of things.
4. `next/`: delete everything except `index.html`, which becomes a tiny page that forwards to `../` and keeps what stands after the `#`, so old bookmarks work. The two lines about `next/` in `sw.js` stay.
5. `npm run build` changes nothing, commit, push, `node night/tests/livecheck.mjs`.
6. If anything is wrong: `git revert -m 1 <the merge>`, push, livecheck. Today's site is back within minutes. The data is the same for both, nothing has to be converted.
7. What the preview remembered in people's browsers (`next-tt-…`) is not needed any more; the first start of the new site removes those entries.
8. Afterwards: the "Design rules" in `night/NIGHT.md` become the ones of `night/redesign/README.md`, the tests of the branch become the normal tests (`test.mjs` in NIGHT.md), the queue says `live`.
