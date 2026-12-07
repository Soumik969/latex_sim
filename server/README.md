# TeXTogether compile server

Your own LaTeX compiler for the site. It removes the 1 MB limit of the free public compiler and adds:

- **Big projects:** files up to 50 MB each (configurable), with no limit on project size.
- **Faster recompiles:** files are cached by content, so only changed files are uploaded. Each project keeps its build files (aux, bbl), and `latexmk` reruns only what is needed.
- **SyncTeX:** "Show in PDF →" jumps from your cursor to the PDF, and double-clicking the PDF jumps to the source.
- **Full TeX Live:** every package and font, BibTeX/Biber, makeindex, glossaries, and `.eps` via epstopdf.
- **Security:** only signed-in, email-verified users of your Firebase project can compile. TeX cannot read or write outside the project folder, there's no unrestricted shell-escape, and runs time out after 3 minutes.

After deploying, put the server address in `firebase-config.js` (`window.COMPILER_URL = "https://…"`) and push.
Anyone can also try a server first via **☰ Menu → Compile server** (saved only in their browser).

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

## Settings (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `FIREBASE_PROJECT_ID` | (required) | Only users of this Firebase project can compile |
| `ALLOWED_ORIGINS` | `*` | Websites allowed to call the server (comma-separated) |
| `ALLOWED_DOMAINS` / `ALLOWED_EMAILS` | (anyone signed in) | Restrict to e.g. `university.edu,gmail.com` or specific emails |
| `MAX_FILE_MB` | `50` | Largest single file |
| `COMPILE_TIMEOUT_S` | `180` | Stop runaway compiles |
| `MAX_PARALLEL` | number of CPUs | Compiles running at the same time |

## Updating

Cloud Run: run the `gcloud run deploy …` command again after `git pull`.
Docker: `git pull && sudo DOMAIN=… docker compose up -d --build`.

## Local testing

```bash
npm install
AUTH_DISABLED=1 node server.js     # needs TeX Live + latexmk installed; never use AUTH_DISABLED on a public server
```
