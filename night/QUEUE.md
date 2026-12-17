# TeXTogether night queue

Each night (23:45 to about 09:45 IST) the night build works through every `todo` item, top to bottom, publishing each one
separately (see NIGHT.md). It marks items `published`, `held` (needs the owner) or `blocked`, with the date and commit.
Reorder, add or remove lines whenever you like.

| # | Status | Item | Size | Notes |
|---|--------|------|------|-------|
| 1 | published 2026-12-17 | Symbol palette | S | Button in the editor toolbar area or Ctrl+P command; grid of Greek letters, arrows, relations, operators, sets; click inserts the command at the cursor (math-mode aware is a bonus). Searchable by name ("alpha", "arrow"). |
| 2 | published 2026-12-17 | Insert figure and Insert table | M | Insert figure: pick an image already in the project (or upload) → writes a figure block with \includegraphics, \caption, \label. Insert table: small grid (rows x columns) builds a tabular with booktabs; also paste cells copied from Excel / Google Sheets (tab-separated) to make a table. |
| 3 | published 2026-12-17 | Whole-project versions | M | In History: "Save a version of the whole project" (one label, all text files at once) and a list of project versions with "Restore all files to this version" (saves a "Before restore" version first). Per-file history stays as it is. |
| 4 | held 2026-12-17 (branch claude/night-held-2026-12-17-tags-archive, b72da75): owner must paste the userprefs rule into Firebase, then merge | Tags and Archive on the projects page | M | Per person, not shared: store in a doc only that person can read and write (for example userprefs/{uid}); needs a firestore.rules addition, which the user must paste into Firebase, so say so in the report. Tags: create, colour, assign from the row menu, filter by tag. Archive: hide a project from All without deleting; an Archived tab. |
| 5 | published 2026-12-17 | More templates | S | Poster (A0, tikzposter or beamerposter), Lab report, Homework / assignment. Same format as src/templates.js, plus first-page thumbnails in templates/*.webp (see NIGHT.md). |

## Later (talk with the owner first; night runs never start these)
- arXiv-ready download: a zip that arXiv accepts (unused files left out, .bbl included if the compile server can return it).
- AI features: "fix this error" button, AI writing panel, photo to LaTeX (cost decision first).
- Share by link, PDF link for supervisors, own domain, automatic backups, usage page, error alerts.

## Tests added
(Each item adds its test file name here; every later item runs them all.)
- symbols.mjs (item 1)
- insert.mjs (item 2)
- projver.mjs (item 3; stub.mjs now also keeps saved versions)
- tags.mjs (item 4; exists only on the held branch until it is merged)
- tpl.mjs (item 5; compiles every template when latexmk is installed)
