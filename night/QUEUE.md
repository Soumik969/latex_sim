# TeXTogether night queue

Each night (23:45 to about 09:45 IST) the night build works through every `todo` item, top to bottom, publishing each one
separately (see NIGHT.md). It marks items `published`, `held` (needs the owner) or `blocked`, with the date and commit.
Reorder, add or remove lines whenever you like.

| # | Status | Item | Size | Notes |
|---|--------|------|------|-------|
| 1 | published 2026-12-17 | Symbol palette | S | Button in the editor toolbar area or Ctrl+P command; grid of Greek letters, arrows, relations, operators, sets; click inserts the command at the cursor (math-mode aware is a bonus). Searchable by name ("alpha", "arrow"). |
| 2 | published 2026-12-17 | Insert figure and Insert table | M | Insert figure: pick an image already in the project (or upload) → writes a figure block with \includegraphics, \caption, \label. Insert table: small grid (rows x columns) builds a tabular with booktabs; also paste cells copied from Excel / Google Sheets (tab-separated) to make a table. |
| 3 | published 2026-12-17 | Whole-project versions | M | In History: "Save a version of the whole project" (one label, all text files at once) and a list of project versions with "Restore all files to this version" (saves a "Before restore" version first). Per-file history stays as it is. |
| 4 | published 2026-12-18 (rules pasted by the owner, branch merged) | Tags and Archive on the projects page | M | Per person, not shared: store in a doc only that person can read and write (for example userprefs/{uid}); needs a firestore.rules addition, which the user must paste into Firebase, so say so in the report. Tags: create, colour, assign from the row menu, filter by tag. Archive: hide a project from All without deleting; an Archived tab. |
| 5 | published 2026-12-17 | More templates | S | Poster (A0, tikzposter or beamerposter), Lab report, Homework / assignment. Same format as src/templates.js, plus first-page thumbnails in templates/*.webp (see NIGHT.md). |

## The redesign (live since 2026-12-25)

Redesign: done

Switched: yes

(On 2026-12-25 the owner said to make it live. Since then the new design is at the normal address, and `next/` only forwards there. Nothing is left to build here.)

| # | Status | Piece | Size | What the owner will see |
|---|--------|-------|------|-------------------------|
| R0 | live 2026-12-25 | Safety net | S | Nothing new. The preview address, photos of all 58 screens, one command for all tests. |
| R1 | live 2026-12-25 | One look (`night/redesign/pieces/1.md`) | M | New colours, type, spacing and corners on both pages. Buttons answer a press. Dark mode follows the computer. |
| R2 | live 2026-12-25 | No more browser boxes (`pieces/2.md`) | M | Names typed in place, Undo instead of questions, our own menus and hints. |
| R3 | live 2026-12-25 | Projects and New project (`pieces/3.md`) | L | Sidebar, list with first pages, templates inside New project. |
| R4 | live 2026-12-25 | Editor sidebar (`pieces/4.md`) | M | Six panels on the left; files and outline by keyboard. |
| R5 | live 2026-12-25 | Compile capsule and PDF (`pieces/5.md`) | L | The capsule with Stop, three view buttons, PDF tools that float, errors in plain words. |
| R6 | live 2026-12-25 | Comments, sharing, settings, history (`pieces/6.md`) | L | Cards beside the text, the people list, the settings window, history by day. |
| R7 | live 2026-12-25 | Phone and tablet (`pieces/7.md`) | L | The phone screens; source and PDF side by side on a tablet. Afterwards the owner tries a real iPhone and Android phone. |
| R8 | live 2026-12-25 | Sign-in (`pieces/8.md`) | S | The new front page, the email check that goes on by itself, the app icon. |
| R9 | live 2026-12-25 | Speed and last check (`pieces/9.md`) | M | Sign-in and projects open without loading the editor. |
| | live 2026-12-25 | Switch (`night/redesign/SWITCH.md`) | | The new design replaces today's site. Only when the owner says so, never at night. |

Status of a piece: `ready` (on purpose not `todo`: these rows never go to today's site), `building <date>`, `preview <date> <commit>`, `blocked <why>`, `live <date>`. A wish of the owner after looking at the preview becomes its own row with the
status `change`, above the next piece. To stop for a while, write `Redesign: pause`.

## Later (talk with the owner first; night runs never start these)
- arXiv-ready download: a zip that arXiv accepts (unused files left out, .bbl included if the compile server can return it).
- AI features: "fix this error" button, AI writing panel, photo to LaTeX (cost decision first).
- Share by link, PDF link for supervisors, own domain, automatic backups, usage page, error alerts.

## Tests added
(Each item adds its test file name here; every later item runs them all.)
- symbols.mjs (item 1)
- insert.mjs (item 2)
- projver.mjs (item 3; stub.mjs now also keeps saved versions)
- tags.mjs (item 4)
- tpl.mjs (item 5; compiles every template when latexmk is installed)
- keep.mjs (every command behind Ctrl P is there and does something)
- previewsafe.mjs (opening the preview never replaces the offline copy of today's site; starts its own server)
- figures.mjs (From my figures, comments on pictures; uses port 4791, so close a running figkeep gallery first)
