# TeXTogether night queue

One item per night, top to bottom (see NIGHT.md). The night run marks an item `published`, `held` (needs the owner) or
`blocked`, with the date and commit. Reorder, add or remove lines whenever you like; the run always takes the first `todo`.

| # | Status | Item | Size | Notes |
|---|--------|------|------|-------|
| 1 | todo | Symbol palette | S | Button in the editor toolbar area or Ctrl+P command; grid of Greek letters, arrows, relations, operators, sets; click inserts the command at the cursor (math-mode aware is a bonus). Searchable by name ("alpha", "arrow"). |
| 2 | todo | Insert figure and Insert table | M | Insert figure: pick an image already in the project (or upload) → writes a figure block with \includegraphics, \caption, \label. Insert table: small grid (rows x columns) builds a tabular with booktabs; also paste cells copied from Excel / Google Sheets (tab-separated) to make a table. |
| 3 | todo | Whole-project versions | M | In History: "Save a version of the whole project" (one label, all text files at once) and a list of project versions with "Restore all files to this version" (saves a "Before restore" version first). Per-file history stays as it is. |
| 4 | todo | Tags and Archive on the projects page | M | Per person, not shared: store in a doc only that person can read and write (for example userprefs/{uid}); needs a firestore.rules addition, which the user must paste into Firebase, so say so in the report. Tags: create, colour, assign from the row menu, filter by tag. Archive: hide a project from All without deleting; an Archived tab. |
| 5 | todo | arXiv-ready download | S-M | Row menu and Settings: download a zip that arXiv accepts: main file renamed sensibly, unused files left out, comments optional, includes the .bbl if the compile server can return it (check server/server.js; if not, explain in the report what server change would be needed instead of changing the server). |
| 6 | todo | More templates | S | Poster (A0, tikzposter or beamerposter), Lab report, Homework / assignment. Same format as src/templates.js, plus first-page thumbnails in templates/*.webp (see NIGHT.md). |

Not for night runs (they need the user awake): AI features (cost decision), share by link (security), own domain (money),
automatic backups, usage page, error alerts (server changes over SSH), the A1 server move.
