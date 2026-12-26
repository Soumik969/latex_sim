# TeXTogether

A free, collaborative LaTeX editor for your team, hosted on **GitHub Pages**: https://soumik969.github.io/latex_sim/

**Writing**
- Real-time editing together: everyone's changes merge live, with colored cursors and the faces of the people who are here.
- Projects with **folders**, text files (`.tex`, `.bib`, `.sty`, `.cls`, …) and **images** (`.png`, `.jpg`, `.svg`, `.gif`, `.webp`, `.pdf`). Drag & drop files or whole folders.
- **Templates**, shown as pages: Article, IEEE conference, Thesis, Slides, Poster, Lab report, Homework, CV, Letter, Blank.
- **Projects page**: as a list, as small pages, or as **covers to glide through** (each shows page 1 of its main file and makes it by itself when it is missing), with search, private tags, an archive, and a Trash that keeps everything for 30 days. **Upload a .zip** as a new project, and **download** one or several projects as `.zip`.
- **Tabs** for open files, and a clickable **outline** of chapters and sections (across `\input`/`\include` files).
- **One sidebar with six panels**: Files, Search, Issues, Review, History and Chat. Drag its edge or the edge of the PDF; hide the sidebar (`Ctrl+B`) or the PDF (`Ctrl+Alt+B`); the three buttons at the top right show the source, both, or the PDF. Your layout is remembered.
- **Names are typed where they stand**, and things happen at once with **Undo** instead of a question. Only what cannot be undone asks first.
- **Go to anything** (`Ctrl+P`): jump to a file by typing part of its name; `>` (or `Ctrl+Shift+P`) for commands, `@` (or `Ctrl+Shift+O`) for sections, `:` (or `Ctrl+G`) for a line.
- **Folding**: fold sections and `\begin…\end` environments from the gutter, or fold everything from `Ctrl+P` → `>fold`.
- **Autocomplete**: `\cite{` suggests keys from your `.bib` files, `\ref{` suggests labels, `\begin{` inserts whole environments (figure, table, align, …), plus about 150 commands, your own `\newcommand`s, file names and images.
- **Paste or drop an image** straight into the editor: it's uploaded to `figures/` and a figure block is inserted.
- **From my figures**: take plots from figkeep, a program that keeps your Python figures on your own computer. The PDF goes into `figures/`; when you make the plot again, the file is marked and one click brings the new version under the same name.
- **From your notes**: the notes app of this site's owner has "Send to TeXTogether". A handwritten figure, an equation or a typed text opens here, is shown first, and goes into the project and place you choose.
- **Save status** at the top ("Saved", "Saving…", "Offline: changes are kept on this device").
- Spell check, **grammar check** (LanguageTool), word count, light and dark (or like your computer), **choice of editor font** and size, **Vim** keybindings, find & replace.
- **Glass**: sidebars, menus and small controls let a little shine through. Clear, Tinted or Solid, in the menu of your account.
- Works in Chrome, Edge, Firefox and Safari, from versions of 2023 on. (Safari does not let websites use the compiler on your own computer; everything else works there.)
- Works on **phones** and tablets: one view at a time (Files, Source, PDF), menus that come up from below, and a row of LaTeX keys above the keyboard.

**Compiling**
- Full TeX Live: pdfLaTeX, XeLaTeX or LuaLaTeX, with BibTeX/Biber run automatically.
- **Stop** a compile at any time. Built-in PDF viewer with zoom that keeps your place when you recompile.
- **Errors and warnings in plain words**, next to the line and in *Issues*, with a proposal when a command is misspelled. Click one to jump to it.
- **Compile details**: click the time beside *Compile* to see where the time went (upload, LaTeX, PDF), how often LaTeX ran and why, and tips when something is slow. The main file, the engine and where to compile are chosen there too.
- **Fast preview** (with your own compile server or the compiler on your laptop): pictures are drawn as boxes while you edit, so documents with many pictures compile several times faster. Switch it off for the final PDF.

**Reviewing**
- **Comments** beside the words they are about, with replies and resolve.
- **Comments on pictures**: open a picture and press *Comments*. A comment remembers which version of the picture it is about.
- **Suggest changes**: when switched on, edits become suggestions that others **accept or reject**.
- **History**: automatic versions every 10 minutes while editing, plus named versions. Compare with the current file and restore.
- **Chat** per project.
- **@mentions**: type `@` in a comment to mention someone; they get an email (and comment authors get an email when someone replies), when the compile server has email set up.

**People**
- Invite unlimited collaborators by **any email** (Gmail, university, …), as **editors**, **commenters** (read and comment) or **read-only viewers**. Invitations are emailed automatically when the compile server has email set up; otherwise the site gives you a ready-made Gmail draft.
- Sign in with **Google** or **email + password** (with verification and password reset). Only invited people can open a project.
- **Team access**: limit who can create projects to your domains (e.g. `iitb.ac.in`) or a list of emails.

**Backups**
- **Back up all projects** as one `.zip` from the menu of your account (your picture, top right).
- **GitHub sync**: push a project to a GitHub repository (one commit per push) and pull changes back.

Cost: $0. GitHub Pages hosts the site, Firebase (Authentication + Firestore, free Spark plan) handles logins and data, and [texlive.net](https://texlive.net) compiles.

## Setup (Firebase project `my-latex969`)

### 1. Register the web app and copy its config
Firebase console → **my-latex969** → **Project settings (⚙️)** → **Your apps** → **Add app → Web (`</>`)** → give it a nickname (e.g. `latex_sim`) → **Register app**.
Copy the `firebaseConfig` values into [`firebase-config.js`](firebase-config.js). They are **not secret**; the rules protect your data.

### 2. Turn on sign-in methods
**Build → Authentication → Get started → Sign-in method**:
- **Email/Password** → Enable (leave "Email link" off) → Save
- **Google** → Enable → choose a support email → Save

Then **Authentication → Settings → Authorized domains → Add domain** → `soumik969.github.io`

### 3. Create Firestore and publish the rules
**Build → Firestore Database → Create database** → Standard edition, choose a location close to you → **Start in production mode**.
Open the **Rules** tab, replace everything with the contents of [`firestore.rules`](firestore.rules) → **Publish**.
(Or, with the Firebase CLI: `firebase deploy --only firestore:rules`.)

### 4. GitHub Pages
Repository **Settings → Pages** → Source *Deploy from a branch*, branch `main`, folder `/ (root)` → Save.
Site: `https://soumik969.github.io/latex_sim/`

## Using it
- **New project:** choose a template, or press **Upload a .zip…** there to import an existing project. The name is typed right in the title.
- **Compile:** press **Compile** or `Ctrl/Cmd + S`. *Compile while typing* is in the details beside it and in **Settings → Compiling**. If there are errors, **Issues** opens; click one to jump to that line.
- **Files:** press **+** above the list (new file, new folder, upload) or drag & drop. The dots at a file (or a right click) rename, download or delete it, or make it the main file. Drag a file onto a folder to move it. With the keyboard: arrows, `F2`, `Del`.
- **Images:** upload them, then use `\includegraphics[width=\linewidth]{figures/plot.png}`.
- **Comments:** select text, press the comment button above the text (or `Ctrl+Alt+M`) and write. All of them are in **Review**.
- **Suggest changes:** switch it on in **Review**. Everyone's edits become suggestions; accept or reject each one, or all at once.
- **History:** **History** → click a version to see what changed, then *Restore* it.
- **Share:** press **Share**, type emails, choose *Can edit*, *Can comment* or *Can view*, and press **Add**. Any editor can invite people. Only the owner can change roles, remove people or delete the project.
- **Settings** (`Ctrl+,` or the dots at the top right): font and size, key bindings, equation preview, spelling, grammar, appearance, compiling, shortcuts, and for this project the main file, engine, people, downloads and the GitHub backup.
- **Layout:** drag any edge; drag the sidebar almost shut to hide it; double-click an edge for the usual size. Click **Files** or **Outline** to collapse that section. On a Mac, use ⌘ instead of Ctrl.
- **Which file compiles:** the open file if it is a complete document (has `\documentclass`), otherwise the main file (it says *Main* in the list). Its name stands beside **Compile**.
- **Team access** (your picture at the top right → **Team access…**): the first person to open it becomes its admin. Turn off "Anyone can create projects", then list allowed domains and emails. People who aren't allowed can still open projects they're invited to. **Set this up right after deploying**, before anyone else claims it.
- **GitHub sync** (Settings → GitHub): create a repository on GitHub, then a [fine-grained token](https://github.com/settings/personal-access-tokens/new) with access to only that repository and **Contents: Read and write**. Paste the repository and token, then **Save to GitHub**. The token is kept only in your browser. Push makes the branch match the project (files you deleted in the project are deleted on GitHub); Pull replaces files that exist in both with the GitHub version and keeps the rest (old versions stay in History).
- **Grammar check** (Settings → Check grammar): checks the open file with the free [LanguageTool](https://languagetool.org) service. Math, citations and commands are hidden first; the text is sent to languagetool.org, so don't use it on confidential work. Click an underline to see suggestions.
- **Mentions:** type `@` in a comment or reply and pick a person.

## Heavy projects: your own compile server
The free public compiler accepts about **1 MB per compile**. For big theses, many images or large PDF figures, run your own compile server ([`server/`](server/README.md)). It has no practical size limit, recompiles faster (only changed files are uploaded), and adds **SyncTeX** (Show in PDF → / double-click the PDF to jump to the source).
Deploy it on Google Cloud Run in your Firebase project (about $0.50/month) or free on an Oracle Cloud VM. Then set `window.COMPILER_URL` in `firebase-config.js`.

**Compile on your own laptop:** turn on *Settings → Compile on this computer* and run the same compiler locally (double-click `server/start-local.cmd` on Windows or `start-local.command` on a Mac; see [server/README.md](server/README.md#compile-on-your-own-computer-fastest)). Only compiling moves to your computer; everything else stays online, and if it isn't running, compiles go to the server as usual.

Large files are stored in pieces in Firestore, so uploads of up to **50 MB per file** work with either compiler.

## Limits of the free setup (good to know)
| Thing | Limit |
|---|---|
| Collaborators per project | Unlimited |
| Firestore free quota | 20,000 writes and 50,000 reads **per day**. Typing is saved about once per second, so a small team writing a few hours a day fits. If you hit it, saving stops until midnight Pacific time; upgrading to the pay-as-you-go Blaze plan removes the limit and usually costs cents. |
| File size | Up to 50 MB per file (stored in pieces). Text files over 400 KB are stored read-only. Firestore's free storage is 1 GB in total. |
| Free compiler (texlive.net) | About 1 MB per compile; images are shrunk automatically. **No limit with your own compile server.** |
| Compiler | texlive.net is a free community service. Documents are sent to it to compile (they aren't published), so don't use it for highly confidential work. |
| Emails (invites, @mentions) | Need your own compile server with email set up; Gmail sends about 500 a day. |
| Grammar check | Free LanguageTool: about 20 requests a minute and 20 KB of text per request (longer files are checked in parts). |
| Not available | Overleaf's visual "rich text" editor. SyncTeX needs your own compile server. |

## Developing
```bash
npm install
npm run build     # bundles src/ → dist/ (commit dist/!)
python3 -m http.server 8080   # then open http://localhost:8080
```
`dist/` is committed so that GitHub Pages needs no build step. Rebuild it after changing anything in `src/`.

### How it works
- `src/app.js` is the start (signing in, which page is shown), `src/projects.js` the projects page, and `src/editor.js` the editor, which is loaded only when it is needed. `src/ui.js` has the menus, sheets, names typed in place and Undo; `src/base.js` what all of them share. The editor uses CodeMirror 6, and Yjs (a CRDT) to merge edits. Each batch of edits is stored as a small update document in Firestore under `projects/<id>/files/<id>/updates`. Updates are periodically compacted into a single snapshot.
- `firestore.rules` makes sure only signed-in users whose verified email is in a project's member list can read or write it, enforces roles (editors, commenters, viewers), and checks `config/access` (team access) before a project is created.
- `src/received.js` takes what the notes app hands over (`…/#from-notes`, from window to window with `postMessage`). It listens to that one address only, reads the kind of a file from its content, and keeps what came in this browser (IndexedDB) until it is in a project.
- `src/complete.js` (autocomplete), `src/grammar.js` (LanguageTool), `src/github.js` (GitHub sync through the REST API: only changed files are uploaded).
- Compiling posts all project files to `https://texlive.net/cgi-bin/latexcgi`. The main file is renamed to `document.tex`, folders are flattened (`chapters/intro.tex` → `chapters__intro.tex`) with references rewritten to match, and images are converted in the browser into ASCII-only PDFs (`src/images.js`), because the service accepts text files only.
- Comments and tracked changes are anchored with Yjs relative positions, so they stay attached to the right text while people edit.
