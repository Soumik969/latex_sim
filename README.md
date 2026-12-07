# TeXTogether

A free, collaborative LaTeX editor for your team, hosted on **GitHub Pages**.

- ✍️ Real-time editing together: everyone's changes merge live, with colored cursors and an "online" indicator.
- 📄 Full TeX Live compiler (pdfLaTeX, XeLaTeX, LuaLaTeX). The PDF preview sits next to the editor.
- 📧 Invite unlimited collaborators by **any email** (Gmail, university, …). The site gives you a ready-made Gmail draft to send the invite.
- 🔐 Sign in with **Google**, or with a **sign-in link sent by email**. Only invited people can open a project.
- 📁 Multi-file projects (`.tex`, `.bib`, `.sty`, `.cls`, …), with a main file of your choice.
- 💸 $0. GitHub Pages hosts the site, Firebase's free plan stores data and handles logins, and [texlive.net](https://texlive.net) compiles.

## Setup (about 15 minutes, one time)

### 1. Create a free Firebase project
1. Go to <https://console.firebase.google.com> → **Add project** (Google Analytics is not needed).
2. **Build → Authentication → Get started → Sign-in method**:
   - Enable **Google**.
   - Enable **Email/Password**, then turn on **Email link (passwordless sign-in)**.
3. **Build → Realtime Database → Create database** → pick a location → start in **locked mode**.
   Open the **Rules** tab, replace everything with the contents of [`database.rules.json`](database.rules.json), and click **Publish**.
4. **Project settings (⚙️) → Your apps → Web (`</>`)** → register an app → copy the `firebaseConfig` values into
   [`firebase-config.js`](firebase-config.js). Make sure `databaseURL` is included. These values are **not secret**; the rules protect your data.

### 2. Put it on GitHub Pages
1. Create a **public** repository on GitHub (GitHub Pages is free for public repos) and push this folder to it.
2. Repository **Settings → Pages → Build and deployment**: Source = *Deploy from a branch*, Branch = `main`, folder `/ (root)` → Save.
3. After about 1 minute your site is live at `https://<your-username>.github.io/<repo-name>/`.

### 3. Allow your site to sign people in
Firebase console → **Authentication → Settings → Authorized domains → Add domain** → `<your-username>.github.io`

That's it. Open the site, sign in, and create a project.

## Using it
- **New project:** creates `main.tex` from a template.
- **Compile:** click ▶ Compile or press `Ctrl/Cmd + S`. Tick **Auto** to recompile 2 seconds after you stop typing.
- **Share:** enter any number of emails (separated by commas or new lines) → **Add & invite** → **Send with Gmail**. Invited people sign in with that same email address and the project shows up in their list. Any member can invite others; only the owner can remove people or delete the project.
- **Files:** **+** adds a file. Hover a file to rename it, delete it, or make it the main (★) file. Use `\input{chapter1}` and `\bibliography{refs}` as usual.

## Limits of the free setup (good to know)
| Thing | Limit |
|---|---|
| Collaborators per project | Unlimited |
| People online at the same time | 100 (Firebase free plan) |
| Storage | 1 GB of text, which is thousands of papers |
| Email-link sign-in | Firebase's free plan sends only a small number of link emails per day. **Google sign-in has no limit**, and most university accounts are Google accounts. |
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
- `src/app.js` uses CodeMirror 6 for the editor and Yjs (a CRDT) to merge edits. Each edit is stored as a small update in the Firebase Realtime Database under `content/<project>/<file>`. Updates are periodically compacted into a single snapshot.
- `database.rules.json` makes sure only signed-in users whose verified email is in a project's member list can read or write it.
- Compiling posts all project files to `https://texlive.net/cgi-bin/latexcgi`, with the main file renamed to `document.tex`, and shows the result in the right-hand panel.
