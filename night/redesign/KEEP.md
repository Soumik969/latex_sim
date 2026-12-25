# Everything the site can do today

Nothing on this list may get lost. Each piece ticks its lines in `PROGRESS.md` once they work in the new design. Written down on 2026-12-25, commit `09750ee`. If `main` gets a new feature meanwhile, add it here.

## Signing in
Google · email and password · create an account · confirm the email, send it again · forgot password · an invitation link opened while signed out leads to that project afterwards · sign out

## Projects page
All, Owned, Shared, Archived, Trash with counts · tags: create, colour, rename, delete, assign, filter · search in names, owners and tags · sort by date, name, owner · last changed when and by whom · people with owner first · role shown (view, comment) ·
row menu: Open, Rename, Make a copy, Download as .zip, Invite collaborators, Tags, Archive and Unarchive, Move to Trash or Leave · choose several and download them as one .zip · Trash: Restore, Download, Delete forever (type the name), gone by itself after 30 days, nobody
can open it meanwhile · new project from Blank and nine templates · upload a .zip (common top folder removed, skipped files named, main file found) · people who may not create projects are told so ·
Team access: who may create projects (domains, addresses, admins) · Install as an app · Back up all projects · light and dark

## Files
Folders, folder arrows remembered · new file, new folder, upload (button, drop, whole folders, up to 50 MB) · rename, move by typing a folder · delete (not the main file) · choose the main file · files over 400 KB as read-only text · pictures and PDFs shown, download · newer figure mark ·
outline over all included files with the current section · tabs, middle click, remembered per project · fold the list or the outline, resize, reset

## Writing
Typing together, cursors with names, who is here and in which file · saved, saving, offline, waiting, not saved · suggestions for commands, `\cite`, `\ref`, environments, file names, own commands · folding · equation preview · errors marked in the text ·
paste or drop a picture · symbols · insert a figure (pick, upload, From my figures) · insert a table (grid, paste from Excel) · find and replace · Vim · spelling · grammar check · fonts and sizes · read-only and commenter views

## Compiling
Own server, this computer, public compiler (with its form mode) · engine · main file or the open complete document · Ctrl S and Ctrl Enter · compile while typing · Fast preview · upload of changed files only · announced change from this computer to the server, with the reason ·
details: times, how often and why LaTeX ran, pages, pictures, cache, tips · plain-word errors and warnings, click to jump · raw log · steps to set up this computer, state of both compilers · reset compiler mode

## PDF
Zoom, fit, page number · keeps its place after compiling · select text, links · source to PDF and back · download with all pictures · the browser's own viewer as a fallback

## Reviewing
Comments on text, in several files, reply, resolve, reopen, delete, show resolved · comments on pictures, with the version they are about · mentions and emails · suggest changes, accept, reject, all at once · history of a file (every 10 minutes, named, compare, copy, restore) · versions of the whole project · chat with unread mark

## People
Add many addresses at once with a right · change a right, remove, leave · invitation by the server or by yourself (Gmail, mail app, copy the link) · wrong addresses named

## Settings and tools
Everything in Settings: main file, compiler, auto-compile, Fast preview, this computer, compile server, theme, font, own font, size, key bindings, spelling, equation preview · word count · GitHub: repository, branch, token, push, pull · shortcuts · .zip and PDF download

## Commands behind Ctrl P (30), and `@` sections, `:` line, file names
Compile · Compile on this computer / on the server · Show or hide the file tree · the PDF · the outline · Show only the outline · Focus on writing · Reset the layout · Fold everything · Unfold everything · Insert a symbol, a figure, from my figures, a table · Go to line, to section · Search in all
files · Comments · Track changes · History · Chat · Share · Settings · Word count · Check grammar · Download PDF · Download source · Show the compile log · New file · Make a copy of this project

## Shortcuts
Ctrl S, Ctrl Enter · Ctrl P, Ctrl Shift P · Ctrl Shift O · Ctrl G · Ctrl Shift F · Ctrl B · Ctrl Alt B · Ctrl Alt [ and ] · Ctrl F · Ctrl Z, Y · Ctrl / · Alt ↑ ↓ · Ctrl D · Ctrl ] and [ · Ctrl Shift M (after a grammar check) · with Vim on, Ctrl B and Ctrl G belong to Vim · ⌘ on a Mac

## Always
Opens without a connection and keeps typing · works on phones · nothing is lost when the tab closes · tests: 16 in `test.mjs`
