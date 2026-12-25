# TeXTogether compile server

Your own LaTeX compiler for the site. It removes the 1 MB limit of the free public compiler and adds:

- **Big projects:** files up to 50 MB each (configurable), with no limit on project size.
- **Faster recompiles:** files are cached by content, so only changed files are uploaded. Each project keeps its build files (aux, bbl), and `latexmk` reruns only what is needed.
- **Cached preamble (pdfLaTeX):** once a project's preamble (everything before `\begin{document}`) has stayed the same for two compiles, the server saves the loaded packages to a format file in the background (with `mylatexformat`). Later compiles skip loading the packages, often 2–3× faster. It is rebuilt automatically when the preamble, a file it reads (e.g. `\input{macros}`), a local `.sty`/`.cls` or TeX Live changes. Preambles that open extra files or need shell-escape (`\makeindex`, glossaries, biblatex, minted, …) are not cached, and if a cached preamble ever fails the server compiles normally and doesn't use it again. The compile details (click the compile time in the status bar) say whether it was used; turn it off with `PREAMBLE_CACHE=0`.
- **Faster images (pdfLaTeX):** PNGs with transparency, a colour palette or interlacing (screenshots and pasted images usually are) cost pdfLaTeX about half a second each on every run, because it has to re-encode them. The server converts each such image once, in the background, into a one-page PDF holding exactly the picture pdfLaTeX would make, and later compiles use that. The pictures in the PDF are identical; a document with 30 screenshots compiles many seconds faster. Documents that change pdfTeX's image settings (`\pdfimageresolution`, gamma) or attach files are left alone. Turn it off with `IMAGE_CACHE=0`.
- **Fast preview:** the *Fast preview* button above the PDF (also in Settings) draws every picture as a box of the right size while you edit, like graphicx's `draft` option. LaTeX then doesn't read the pictures at all, so documents with many or large pictures compile much faster. The server switches it on only in its own copy of the main file, right after `\begin{document}` on the same line, so your files, line numbers, the cached preamble and SyncTeX are unaffected. Switch it off for the final PDF. An older server ignores the setting, and the website then says the server needs updating.
- **SyncTeX:** "Show in PDF →" jumps from your cursor to the PDF, and double-clicking the PDF jumps to the source.
- **Full TeX Live:** every package and font, BibTeX/Biber, makeindex, glossaries, and `.eps` via epstopdf.
- **Security:** only signed-in, email-verified users of your Firebase project can compile, and only projects they are members of (checked against Firestore with their own login). TeX cannot read or write outside the project folder, there's no unrestricted shell-escape, and runs time out after 3 minutes.

After deploying, put the server address in `firebase-config.js` (`window.COMPILER_URL = "https://…"`) and push.
Anyone can also try a server first via **Settings → Compile server** (saved only in their browser).

---

## Option A: Google Cloud Run (easiest, uses your Firebase project)

You need the **Blaze (pay-as-you-go)** plan on your Firebase project (Firebase console → ⚙️ → Usage and billing → Modify plan).
The free tier covers ~18,000 compiles a month (2 vCPU × ~5 s each); idle time costs nothing.
The only expected cost is storing the ~5 GB TeX Live image in Artifact Registry: **about $0.50/month**.
Set a budget alert at $1 (Billing → Budgets & alerts) for peace of mind.

1. Open **Google Cloud Shell** (nothing to install): https://shell.cloud.google.com/?show=terminal
2. Paste these commands:

```bash
git clone https://github.com/Soumik969/latex_sim && cd latex_sim/server
gcloud config set project my-latex969
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com
gcloud run deploy textogether-compiler --source . --region asia-south1 \
  --allow-unauthenticated --memory 2Gi --cpu 2 --concurrency 8 --max-instances 1 --timeout 300 \
  --set-env-vars FIREBASE_PROJECT_ID=my-latex969,ALLOWED_ORIGINS=https://soumik969.github.io
```

3. The first build takes ~10 minutes (it downloads TeX Live). At the end it prints a URL like
   `https://textogether-compiler-xxxxx.asia-south1.run.app`. That is your `COMPILER_URL`.

`--allow-unauthenticated` only means the URL is reachable from browsers; the server itself checks every request's Firebase sign-in.
`--max-instances 1` keeps each project's build cache and SyncTeX data on one machine.
The first compile after a quiet period takes ~10–20 s longer while the server starts.

## Option B: a free Oracle Cloud VM (always free, no monthly cost)

Oracle's *Always Free* tier includes an ARM server with 4 CPUs and 24 GB RAM. It's more setup, but it's free forever.

1. Create an account at https://www.oracle.com/cloud/free/ (a card is needed for identity checks; Always Free resources are never charged).
2. Create a VM: *Compute → Instances → Create* → image **Ubuntu 24.04**, shape **VM.Standard.A1.Flex** (4 OCPU, 24 GB). Download the SSH key.
3. In the VM's *Virtual Cloud Network → Security List*, add ingress rules for TCP ports **80** and **443** from `0.0.0.0/0`.
4. SSH in and run:

```bash
sudo apt-get update && sudo apt-get install -y docker.io docker-compose-v2 git
sudo iptables -I INPUT -p tcp -m multiport --dports 80,443 -j ACCEPT && sudo netfilter-persistent save
git clone https://github.com/Soumik969/latex_sim && cd latex_sim/server
# use the VM's public IP with dashes, e.g. 140.238.1.2 → 140-238-1-2.sslip.io (free hostname, no domain needed)
sudo DOMAIN=140-238-1-2.sslip.io docker compose up -d --build
```

5. Your `COMPILER_URL` is `https://140-238-1-2.sslip.io` (with your IP). HTTPS certificates are set up automatically.

The same `docker compose` command works on any Linux machine with a public IP, such as a university server.

**Speed:** the free AMD shape (VM.Standard.E2.1.Micro) has only **1/8 of a CPU** sustained and 1 GB RAM, so compiles are several times slower than on a laptop. The free **A1.Flex** (ARM, up to 4 CPUs and 24 GB) is far faster. It is often "out of capacity": try again at another time of day, or in another availability domain. Upgrading the account to *Pay As You Go* usually gives access to A1 capacity, and Always Free resources stay free (set a budget alert to be safe). To move to a new VM: set it up as above, then change `COMPILER_URL` in `firebase-config.js` to the new address, push, and copy `server/.env` (email settings) across.

## Compile on your own computer (fastest)

Anyone can run this compiler on their own laptop and turn on **Settings → Compile on this computer** in the website. Only compiling moves to the laptop: editing, comments, sharing and emails stay online, and other people are not affected. If the laptop's compiler isn't running, compiles go to the normal server automatically.

1. Install LaTeX: TeX Live (Windows/Linux), MacTeX (Mac), or MiKTeX plus [Strawberry Perl](https://strawberryperl.com/) (latexmk needs Perl). Skip if LaTeX already works on the laptop.
2. Install [Node.js](https://nodejs.org/) (LTS).
3. [Download this repository](https://github.com/Soumik969/latex_sim/archive/refs/heads/main.zip) and unzip it (or `git clone`).
4. In the `server` folder, double-click **`start-local.cmd`** (Windows) or **`start-local.command`** (Mac; right-click → Open the first time), or run `./start-local.sh` / `npm install && npm run local`. Keep the window open.
5. In the website, open **Settings** (the sliders button at the top right) and switch on **Compile on this computer**. If the browser asks whether the site may use apps on this device, choose **Allow**. The status bar then shows *This computer*; click it to switch back and forth.

**Start it automatically (Windows):** in the `server` folder, double-click **`autostart-on.cmd`** once instead of step 4. It copies the compiler to `%LOCALAPPDATA%\TeXTogether`, starts it without a window, and puts a shortcut in your Startup folder so it starts every time you sign in. It needs no administrator rights. **`autostart-off.cmd`** stops it and removes both.

**Updating:** download the zip again (step 3), close the old compiler window, and start `start-local` from the new `server` folder. With automatic start, run `autostart-on.cmd` from the new folder instead.

**Why is a compile slow?** Click the compile time in the status bar (for example *Compiled in 4.1 s*). It shows how long each part took (each LaTeX run separately), how many times LaTeX ran and why (for example `main.aux` kept changing), the PDF's size, whether slow images were sped up, and whether the cached preamble was used and, if not, why. Compiling again without changes doesn't run LaTeX at all. XeLaTeX and LuaLaTeX never use the preamble cache, so pdfLaTeX is usually fastest. With many pictures, turn on *Fast preview* while writing.

Local mode (`--local`) listens only on `127.0.0.1:4790`, accepts requests only from the TeXTogether website, still checks the user's sign-in and project membership, sends no email, and keeps its files in `~/.textogether-compiler`. Set `PORT`, `FIREBASE_PROJECT_ID`, `ALLOWED_ORIGINS` or `DATA_DIR` to change the defaults; in the website, `localStorage['tt-local-url']` changes the address it looks for.

## Invitation emails (optional)
When someone clicks **Share → Add & invite**, the server can email the invitation directly, with an **Open project** button.
It only emails people who were just added to that project, so it can't be used to send mail to anyone else.
It works with any email account that allows SMTP. With Gmail:

1. Turn on 2-Step Verification for the Gmail account, then create an **app password** at https://myaccount.google.com/apppasswords (name it `TeXTogether`). You get 16 letters.
2. On the server, create `server/.env` (it is never committed to git):

```bash
cd ~/latex_sim/server && nano .env
```

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=yourname@gmail.com
SMTP_PASS=the16letterapppassword
```

3. Save (Ctrl+O, Enter, Ctrl+X), then restart: `chmod 600 .env && sudo DOMAIN=… docker compose up -d --build`.
4. `https://…/health` now shows `"mail":true`.

Gmail allows about 500 emails a day. Emails come from that Gmail address, with the inviter's name and their address as Reply-To.

The same email setup also sends **@mention** emails (to members mentioned in a comment) and **reply** emails (to the comment's author). The server checks that both people are members of the project. Limits: 100 invitations and 300 notifications per person per day.

## Settings (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `FIREBASE_PROJECT_ID` | (required) | Only users of this Firebase project can compile |
| `ALLOWED_ORIGINS` | `*` | Websites allowed to call the server (comma-separated) |
| `ALLOWED_DOMAINS` / `ALLOWED_EMAILS` | (anyone signed in) | Restrict to e.g. `university.edu,gmail.com` or specific emails |
| `MAX_FILE_MB` | `50` | Largest single file |
| `COMPILE_TIMEOUT_S` | `180` | Stop runaway compiles |
| `MAX_PARALLEL` | number of CPUs | Compiles running at the same time |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | (off) | Send invitation and mention emails (see above) |
| `PREAMBLE_CACHE` | on | `0` turns off the cached preamble |
| `IMAGE_CACHE` | on | `0` turns off the faster images |
| `SITE_URL` | `https://soumik969.github.io/latex_sim/` | Link used in emails |
| `MAIL_FROM` | `SMTP_USER` | Sender address shown in emails |

## Updating
*New on 25 December 2026:* **Stop** on the website also ends LaTeX here, so the next compile starts at once instead of waiting for the old one. With an older version Stop only gives the button back.


Cloud Run: run the `gcloud run deploy …` command again after `git pull`.
Docker: `git pull && sudo DOMAIN=… docker compose up -d --build`.
Your own computer: download the zip again, close the old compiler window, and start `start-local` from the new `server` folder.

## Local testing

```bash
npm install
AUTH_DISABLED=1 node server.js     # needs TeX Live + latexmk installed; never use AUTH_DISABLED on a public server
```
