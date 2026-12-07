# TeXTogether

A free, collaborative LaTeX editor for your team, hosted on **GitHub Pages**: https://soumik969.github.io/latex_sim/

**Writing**
- ✍️ Real-time editing together: everyone's changes merge live, with colored cursors and an "online" indicator.
- 📁 Projects with **folders**, text files (`.tex`, `.bib`, `.sty`, `.cls`, …) and **images** (`.png`, `.jpg`, `.svg`, `.gif`, `.webp`, `.pdf`). Drag & drop files or whole folders.
- 🧩 **Templates**: Article, Thesis/Report, IEEE conference, Beamer presentation, CV, Letter, Blank.
- 🗜️ **Upload a .zip** as a new project, and **download** any project as `.zip`.
- 🔤 Spell check, word count, dark mode, font size, **Vim** keybindings, find & replace, autocomplete for brackets.

**Compiling**
- 📄 Full TeX Live: pdfLaTeX, XeLaTeX or LuaLaTeX, with BibTeX/Biber run automatically.
- 🧭 Built-in PDF viewer with zoom that keeps your place when you recompile.
- ⛔ **Readable errors and warnings** with file and line number. Click one to jump to it.

**Reviewing**
- 💬 **Comments** on selected text, with replies and resolve.
- ✍️ **Track changes**: when switched on, edits become suggestions that others **accept or reject**.
- 🕘 **History**: automatic versions every 10 minutes while editing, plus named versions. Compare with the current file and restore.
- 🗨️ **Chat** per project.

**People**
- 📧 Invite unlimited collaborators by **any email** (Gmail, university, …), as **editors**, **commenters** (read and comment) or **read-only viewers**. Invitations are emailed automatically when the compile server has email set up; otherwise the site gives you a ready-made Gmail draft.
- 🔐 Sign in with **Google** or **email + password** (with verification and password reset). Only invited people can open a project.

💸 $0: GitHub Pages hosts the site, Firebase (Authentication + Firestore, free Spark plan) handles logins and data, and [texlive.net](https://texlive.net) compiles.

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
- **New project:** choose a template, or click **Upload .zip** to import an existing project.
- **Compile:** ▶ Compile or `Ctrl/Cmd + S`. Turn on auto-compile in **☰ Menu**. If there are errors, the **Logs** tab opens; click an error to jump to that line.
- **Files:** use the buttons at the top of the file list (＋ new file, 📁 new folder, ⤒ upload) or drag & drop. Hover a file to rename/move it (type `folder/name.tex`), delete it, or make it the main (★) file.
- **Images:** upload them, then use `\includegraphics[width=\linewidth]{figures/plot.png}`.
- **Comments:** select text → 💬 Comments → write → *Comment on selection*.
- **Track changes:** ✍️ Review → switch on *Track changes*. Everyone's edits become suggestions; accept or reject each one, or all at once.
- **History:** 🕘 History → click a version to see what changed, then *Restore* it.
- **Share:** 👥 Share → enter emails → choose *Can edit*, *Can comment* or *Can view* → **Add & invite** → **Send with Gmail**. Any editor can invite people. Only the owner can change roles, remove people or delete the project.
- **☰ Menu:** main file, compiler, theme, font size, keybindings, spell check, word count, download PDF or `.zip`.

## Heavy projects: your own compile server
The free public compiler accepts about **1 MB per compile**. For big theses, many images or large PDF figures, run your own compile server ([`server/`](server/README.md)). It has no practical size limit, recompiles faster (only changed files are uploaded), and adds **SyncTeX** (Show in PDF → / double-click the PDF to jump to the source).
Deploy it on Google Cloud Run in your Firebase project (about $0.50/month) or free on an Oracle Cloud VM. Then set `window.COMPILER_URL` in `firebase-config.js`.

Large files are stored in pieces in Firestore, so uploads of up to **50 MB per file** work with either compiler.

## Limits of the free setup (good to know)
| Thing | Limit |
|---|---|
| Collaborators per project | Unlimited |
| Firestore free quota | 20,000 writes and 50,000 reads **per day**. Typing is saved about once per second, so a small team writing a few hours a day fits. If you hit it, saving stops until midnight Pacific time; upgrading to the pay-as-you-go Blaze plan removes the limit and usually costs cents. |
| File size | Up to 50 MB per file (stored in pieces). Text files over 400 KB are stored read-only. Firestore's free storage is 1 GB in total. |
| Free compiler (texlive.net) | About 1 MB per compile; images are shrunk automatically. **No limit with your own compile server.** |
| Compiler | texlive.net is a free community service. Documents are sent to it to compile (they aren't published), so don't use it for highly confidential work. |
| Not available | Overleaf's visual "rich text" editor. SyncTeX needs your own compile server. |

## Developing
```bash
npm install
npm run build     # bundles src/ → dist/ (commit dist/!)
python3 -m http.server 8080   # then open http://localhost:8080
```
`dist/` is committed so that GitHub Pages needs no build step. Rebuild it after changing anything in `src/`.

### How it works
- `src/app.js` uses CodeMirror 6 for the editor and Yjs (a CRDT) to merge edits. Each batch of edits is stored as a small update document in Firestore under `projects/<id>/files/<id>/updates`. Updates are periodically compacted into a single snapshot.
- `firestore.rules` makes sure only signed-in users whose verified email is in a project's member list can read or write it.
- Compiling posts all project files to `https://texlive.net/cgi-bin/latexcgi`. The main file is renamed to `document.tex`, folders are flattened (`chapters/intro.tex` → `chapters__intro.tex`) with references rewritten to match, and images are converted in the browser into ASCII-only PDFs (`src/images.js`), because the service accepts text files only.
- Comments and tracked changes are anchored with Yjs relative positions, so they stay attached to the right text while people edit.
