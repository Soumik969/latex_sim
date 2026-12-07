# TeXTogether

A free, collaborative LaTeX editor for your team, hosted on **GitHub Pages**.

- ✍️ Real-time editing together: everyone's changes merge live, with colored cursors and an "online" indicator.
- 📄 Full TeX Live compiler (pdfLaTeX, XeLaTeX, LuaLaTeX). The PDF preview sits next to the editor.
- 📧 Invite unlimited collaborators by **any email** (Gmail, university, …). The site gives you a ready-made Gmail draft to send the invite.
- 🔐 Sign in with **Google** or **email + password** (with email verification and password reset). Only invited people can open a project.
- 📁 Multi-file projects (`.tex`, `.bib`, `.sty`, `.cls`, …), with a main file of your choice.
- 💸 $0. GitHub Pages hosts the site, Firebase (Authentication + Firestore, free Spark plan) handles logins and data, and [texlive.net](https://texlive.net) compiles.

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
- **New project:** creates `main.tex` from a template.
- **Compile:** click ▶ Compile or press `Ctrl/Cmd + S`. Tick **Auto** to recompile 2 seconds after you stop typing.
- **Share:** enter any number of emails (separated by commas or new lines) → **Add & invite** → **Send with Gmail**. Invited people sign in with Google or create an account with that same email address and the project shows up in their list. Any member can invite others; only the owner can remove people or delete the project.
- **Files:** **+** adds a file. Hover a file to rename it, delete it, or make it the main (★) file. Use `\input{chapter1}` and `\bibliography{refs}` as usual.

## Limits of the free setup (good to know)
| Thing | Limit |
|---|---|
| Collaborators per project | Unlimited |
| Firestore free quota | 20,000 writes and 50,000 reads **per day**. Typing is saved about once per second while someone types, so a small team writing for a few hours a day fits. A large team typing all day may hit the limit (the site then stops saving until midnight Pacific time). Upgrading to the pay-as-you-go Blaze plan removes it and usually costs cents. |
| Storage | 1 GiB, which is thousands of papers |
| Images (`.png`, `.pdf` figures) | **Not supported yet.** The compiler accepts text files only. TikZ/pgfplots figures work. |
| Compiler | texlive.net is a free community service. Documents are sent to it to compile (they aren't published), so don't use it for highly confidential work. |

## Developing
```bash
npm install
npm run build     # bundles src/app.js → app.bundle.js (commit this file!)
python3 -m http.server 8080   # then open http://localhost:8080
```
`app.bundle.js` is committed so that GitHub Pages needs no build step. Rebuild it after changing `src/app.js`.

### How it works
- `src/app.js` uses CodeMirror 6 for the editor and Yjs (a CRDT) to merge edits. Each batch of edits is stored as a small update document in Firestore under `projects/<id>/files/<id>/updates`. Updates are periodically compacted into a single snapshot.
- `firestore.rules` makes sure only signed-in users whose verified email is in a project's member list can read or write it.
- Compiling posts all project files to `https://texlive.net/cgi-bin/latexcgi`, with the main file renamed to `document.tex`, and shows the result in the right-hand panel.
