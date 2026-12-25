// TeXTogether compile server: runs TeX Live (latexmk) for signed-in users of the site.
// - Files are content-addressed (SHA-256): the browser only uploads files the server does not have yet.
// - Each project keeps its own working folder, so aux/bbl files are reused and recompiles are fast.
// - SyncTeX lookups (PDF ↔ source) use the last build of the project.
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import os from 'node:os';
import Busboy from 'busboy';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import nodemailer from 'nodemailer';

const env = process.env;
// Local mode (`npm run local`): run on your own computer for fast compiles. Listens only on this
// computer (127.0.0.1), for the TeXTogether website, and still checks the user's sign-in and project membership.
const LOCAL = process.argv.includes('--local') || env.LOCAL === '1';
const IS_WIN = process.platform === 'win32';
if (LOCAL) {
  env.PORT ||= '4790';
  env.FIREBASE_PROJECT_ID ||= 'my-latex969';
  env.ALLOWED_ORIGINS ||= 'https://soumik969.github.io,http://localhost:8080';
  env.DATA_DIR ||= path.join(os.homedir(), '.textogether-compiler');
}
const HOST = env.HOST || (LOCAL ? '127.0.0.1' : undefined);
const PORT = Number(env.PORT || 8080);
const PROJECT_ID = env.FIREBASE_PROJECT_ID || '';
const AUTH_DISABLED = env.AUTH_DISABLED === '1'; // local testing only
const ORIGINS = (env.ALLOWED_ORIGINS || '*').split(',').map((s) => s.trim()).filter(Boolean);
const ALLOWED_EMAILS = (env.ALLOWED_EMAILS || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
const ALLOWED_DOMAINS = (env.ALLOWED_DOMAINS || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
const DATA = env.DATA_DIR || path.join(os.tmpdir(), 'textogether');
const MAX_FILE = Number(env.MAX_FILE_MB || 50) * 1024 * 1024;
const MAX_REQUEST = Number(env.MAX_REQUEST_MB || 300) * 1024 * 1024;
const TIMEOUT = Number(env.COMPILE_TIMEOUT_S || 180) * 1000;
const MAX_PARALLEL = Number(env.MAX_PARALLEL || Math.max(1, os.cpus().length));
// Invitation emails (optional): any SMTP account, e.g. Gmail with an app password
const SITE_URL = (env.SITE_URL || 'https://soumik969.github.io/latex_sim/').replace(/\/?$/, '/');
const FIRESTORE = env.FIRESTORE_URL || 'https://firestore.googleapis.com'; // the emulator URL when testing
const MAIL_FROM = env.MAIL_FROM || env.SMTP_USER || '';
const mailer = LOCAL ? null : env.MAIL_TEST_DIR
  ? nodemailer.createTransport({ streamTransport: true, buffer: true })
  : env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS
    ? nodemailer.createTransport({ host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 587), secure: Number(env.SMTP_PORT) === 465, auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } })
    : null;

if (!PROJECT_ID && !AUTH_DISABLED) {
  console.error('Set FIREBASE_PROJECT_ID (e.g. my-latex969), or AUTH_DISABLED=1 for local testing.');
  process.exit(1);
}
const BLOBS = path.join(DATA, 'blobs');
const WORK = path.join(DATA, 'work');
const BUILDS = path.join(DATA, 'builds');
const IMGS = path.join(DATA, 'images'); // slow PNGs converted once (see "Faster images")
for (const d of [BLOBS, WORK, BUILDS, IMGS]) fs.mkdirSync(d, { recursive: true });

const PATH_RE = /^([A-Za-z0-9_-][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*\.[A-Za-z0-9]+$/;
const HASH_RE = /^[0-9a-f]{64}$/;
const ENGINES = { pdflatex: '-pdf', xelatex: '-xelatex', lualatex: '-lualatex' };

// ---------- helpers ----------
const JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
async function authUser(req) {
  if (AUTH_DISABLED) return { uid: 'local', email: String(req.headers['x-test-email'] || 'local@test').toLowerCase(), testEmail: !!req.headers['x-test-email'], token: 'owner' };
  const m = (req.headers.authorization || '').match(/^Bearer (.+)$/);
  if (!m) throw httpError(401, 'Not signed in');
  let payload;
  try {
    ({ payload } = await jwtVerify(m[1], JWKS, { issuer: `https://securetoken.google.com/${PROJECT_ID}`, audience: PROJECT_ID }));
  } catch {
    throw httpError(401, 'Invalid or expired sign-in token');
  }
  const email = String(payload.email || '').toLowerCase();
  if (!payload.email_verified) throw httpError(403, 'Email not verified');
  if (ALLOWED_EMAILS.length || ALLOWED_DOMAINS.length) {
    const ok = ALLOWED_EMAILS.includes(email) || ALLOWED_DOMAINS.some((d) => email.endsWith(`@${d}`));
    if (!ok) throw httpError(403, 'This account is not allowed to use this compiler');
  }
  return { uid: payload.sub, email, name: String(payload.name || ''), token: m[1] };
}
function httpError(status, message) { const e = new Error(message); e.status = status; return e; }

function cors(req, res) {
  const origin = req.headers.origin;
  if (ORIGINS.includes('*')) res.setHeader('Access-Control-Allow-Origin', '*');
  else if (origin && ORIGINS.includes(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Project-Id');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Max-Age', '86400');
  // Chrome asks before a website may talk to a program on this computer; this header says the program agrees
  if (req.headers['access-control-request-private-network'] === 'true') res.setHeader('Access-Control-Allow-Private-Network', 'true');
}
function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}
async function readJson(req, limit = 2 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > limit) throw httpError(413, 'Request too large'); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw httpError(400, 'Bad JSON'); }
}
const workdirFor = (uid, projectId) => path.join(WORK, crypto.createHash('sha256').update(`${uid}:${projectId}`).digest('hex').slice(0, 32));
const exists = (p) => fsp.access(p).then(() => true, () => false);

// limit parallel compiles; one compile at a time per project folder
let running = 0;
const waiting = [];
async function slot() {
  if (running < MAX_PARALLEL) { running++; return; }
  await new Promise((r) => waiting.push(r));
  running++;
}
function release() { running--; const n = waiting.shift(); if (n) n(); }
const locks = new Map();
async function withLock(key, fn) {
  const prev = locks.get(key) || Promise.resolve();
  let done;
  const p = new Promise((r) => { done = r; });
  locks.set(key, prev.then(() => p));
  await prev;
  try { return await fn(); } finally { done(); if (locks.get(key) === p) locks.delete(key); }
}

// ---------- Stop ----------
// When somebody presses Stop (or closes the page) the browser hangs up. LaTeX has to end then, too: otherwise the next
// compile of the same project would wait until the one nobody wants any more is finished.
function hangsUp(res) {
  const c = new AbortController();
  res.on('close', () => { if (!res.writableEnded) c.abort(); });
  return c.signal;
}
const stopped = () => httpError(499, 'Stopped');
// LaTeX's own notes (.aux, .toc, ...) are half written when it is ended in the middle. They are kept in memory before a run
// and put back after a stop, so that the next compile starts from good ones instead of from broken ones or from nothing.
const NOTES_RE = /\.(aux|bbl|blg|fdb_latexmk|fls|out|toc|lof|lot|bcf|run\.xml|nav|snm|idx|ind|ilg)$/;
const notesIn = async (dir, sources) => (await fsp.readdir(dir, { recursive: true }).catch(() => [])).filter((f) => NOTES_RE.test(f) && !sources[f.split(path.sep).join('/')]);
async function keepNotes(dir, sources) {
  const kept = new Map();
  let size = 0;
  for (const f of await notesIn(dir, sources)) {
    const b = await fsp.readFile(path.join(dir, f)).catch(() => null);
    if (!b) continue;
    size += b.length;
    if (size > 30e6) return null; // very large: after a stop the next compile simply starts from nothing
    kept.set(f, b);
  }
  return kept;
}
async function putNotesBack(dir, sources, kept, base) {
  for (const f of await notesIn(dir, sources)) if (!kept?.has(f)) await fsp.rm(path.join(dir, f), { force: true });
  for (const [f, b] of kept || []) await fsp.writeFile(path.join(dir, f), b);
  // the PDF may be cut off in the middle: without one, latexmk runs LaTeX again
  for (const x of ['.pdf', '.xdv', '.synctex.gz', '.synctex(busy)', '.synctex']) await fsp.rm(path.join(dir, base + x), { force: true });
}

// ---------- Cached preamble (pdfLaTeX) ----------
// Loading packages is often most of a compile. Once a project's preamble (everything before
// \begin{document}) has stayed the same for two compiles, it is "dumped" into a format file with
// mylatexformat, and later compiles start from it instead of loading every package again.
// Preambles that open files or need shell-escape are never cached; any failure falls back to a normal compile.
const FMT_OFF = env.PREAMBLE_CACHE === '0';
const FMT_RISKY = /\\(?:makeindex|makeglossaries|makenoidxglossaries|makenomenclature|newwrite|openout|immediate|endofdump|externaldocument|tikzexternalize|DTLloaddb|DTLloadrawdb|includeonly|pdfximage|special)\b|\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{[^}]*\b(?:biblatex|minted|svg|imakeidx|glossaries|glossaries-extra|nomencl|pythontex|shellesc|bashful|epstopdf|auto-pst-pdf|pstool|subfiles|standalone|xr|xr-hyper|datatool|todonotes|fontspec|polyglossia|luacode|tikzscale|catchfile|currfile|docmute|filecontents)\b/;
const fmtState = new Map(); // project folder -> { last: name of the preamble seen last time, bad: Set }
let texliveId = null;
async function texlive() {
  if (texliveId == null) {
    const r = await run('kpsewhich', ['-engine=pdftex', 'pdflatex.fmt'], os.tmpdir(), 15000);
    const f = r.out.trim().split('\n')[0];
    const st = f ? await fsp.stat(f).catch(() => null) : null;
    texliveId = st ? `${f}:${st.size}:${st.mtimeMs}` : '';
  }
  return texliveId;
}
async function preambleFormat(dir, m, files, engine) {
  if (FMT_OFF) return { why: 'turned off on this compiler' };
  if (engine !== 'pdflatex') return { why: `only works with pdfLaTeX (this project uses ${engine === 'xelatex' ? 'XeLaTeX' : 'LuaLaTeX'})` };
  if (m.main.includes('/')) return { why: 'the compiled file is in a folder' };
  const text = await fsp.readFile(path.join(dir, m.main), 'utf8').catch(() => '');
  if (text.startsWith('%&')) return { why: 'the file chooses its own format (%&)' };
  const code = text.replace(/(^|[^\\])%.*$/gm, '$1');
  const b = code.search(/\\begin\s*\{document\}/);
  if (b < 0) return { why: 'no \\begin{document} in the compiled file' };
  const pre = code.slice(0, b);
  if (!/\\documentclass/.test(pre)) return { why: 'no \\documentclass in the compiled file' };
  const risky = pre.match(FMT_RISKY);
  if (risky) return { why: `the preamble uses ${risky[0].replace(/\s+/g, ' ').slice(0, 60)}, which can't be cached` };
  const id = await texlive();
  if (!id) return { why: 'could not identify the TeX installation' };
  const h = crypto.createHash('sha256').update(id).update('\0').update(pre);
  // local files the preamble may read: anything it names, and all local packages and classes
  for (const f of files) {
    if (f.path === m.main) continue;
    const bare = f.path.replace(/\.[^./]+$/, '');
    if (/\.(sty|cls|def|cfg|clo|fd|ldf|dtx|ins)$/i.test(f.path) || pre.includes(f.path) || pre.includes(bare)) h.update(`\0${f.path}:${f.hash}`);
  }
  return { name: `ttpre-${h.digest('hex').slice(0, 20)}` };
}
async function removeFormats(dir, keep) {
  for (const e of await fsp.readdir(dir).catch(() => [])) if (/^ttpre-[0-9a-f]+\.(fmt|log|fls)$/.test(e) && !e.startsWith(`${keep}.`)) await fsp.rm(path.join(dir, e), { force: true });
}
async function buildFormat(dir, main, name) {
  await removeFormats(dir, name);
  await slot();
  try {
    await run('pdftex', ['-ini', '-interaction=nonstopmode', '-halt-on-error', `-jobname=${name}`, '&pdflatex', 'mylatexformat.ltx', main], dir, 120000);
  } finally { release(); }
  const ok = await exists(path.join(dir, `${name}.fmt`));
  if (!ok) (fmtState.get(dir) || fmtState.set(dir, { bad: new Set() }).get(dir)).bad.add(name);
  return ok;
}

// ---------- Faster images (pdfLaTeX) ----------
// pdfLaTeX has to decode and re-compress PNGs with transparency, a palette or interlacing on every
// run (screenshots and pasted images usually are such PNGs): about half a second per image per run.
// Each such image is converted once, in the background, into a one-page PDF holding exactly the
// image pdfLaTeX would have made from it; later compiles put that PDF in the project folder under the
// PNG's name (pdfTeX recognises a file by its contents), and it is copied into the PDF as it is.
// The pictures in the PDF are the same, pixel for pixel.
const IMG_OFF = env.IMAGE_CACHE === '0';
const IMG_MIN_BYTES = 64 * 1024;
const IMG_BLOCK = /\\pdfimage(?:resolution|gamma|applygamma|hicolor)\b|\binterpolate\s*=\s*true\b|\\(?:textattachfile|attachfile|embedfile|noattachfile)\b|\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{[^}]*\b(?:attachfile2?|embedfile|navigator|media9|movie15|pdfx)\b/;
const IMG_TEX = String.raw`\pdfoutput=1 \pdfminorversion=4 \pdfcompresslevel=9
\pdfximage{img.png}\setbox0=\hbox{\pdfrefximage\pdflastximage}
\pdfhorigin=0pt \pdfvorigin=0pt \pdfpagewidth=\wd0 \pdfpageheight=\ht0
\shipout\box0 \end
`;
const imgModeCache = new Map(); // project folder -> { key, mode }

// ---------- Fast preview ----------
// Pictures become empty boxes of the same size (graphicx's draft mode), so LaTeX doesn't read them at
// all; the layout, page numbers and references stay the same. The compiler's working copy of the main
// file gets the switch right after \begin{document}, on the same line, so line numbers are unchanged
// (errors, SyncTeX), and it works with the cached preamble, every engine and every latexmk.
const DRAFT_TEX = '\\csname Gin@drafttrue\\endcsname{}'; // {} ends the command name even if letters follow
function withDraft(buf) {
  const text = buf.toString('latin1'); // byte for byte, whatever the file's encoding
  const re = /\\begin\s*\{document\}/g;
  for (let mm; (mm = re.exec(text));) {
    const before = text.slice(text.lastIndexOf('\n', mm.index) + 1, mm.index);
    if (/(^|[^\\])(\\\\)*%/.test(before)) continue; // commented out
    const at = mm.index + mm[0].length;
    return Buffer.from(text.slice(0, at) + DRAFT_TEX + text.slice(at), 'latin1');
  }
  return null;
}
async function imageMode(dir, engine, files) {
  if (IMG_OFF) return { why: 'turned off on this compiler' };
  if (engine !== 'pdflatex') return { why: `only works with pdfLaTeX (this project uses ${engine === 'xelatex' ? 'XeLaTeX' : 'LuaLaTeX'})` };
  const texts = files.filter((f) => /\.(tex|sty|cls|ltx|cfg|def)$/i.test(f.path));
  const key = texts.map((f) => f.hash).join();
  const c = imgModeCache.get(dir);
  if (c?.key === key) return c.mode;
  let mode = { ok: true };
  for (const f of texts) {
    const hit = (await fsp.readFile(path.join(BLOBS, f.hash), 'latin1').catch(() => '')).replace(/(^|[^\\])%.*$/gm, '$1').match(IMG_BLOCK);
    if (hit) { mode = { why: `${f.path} uses ${hit[0].replace(/\s+/g, ' ').slice(0, 50)}` }; break; }
  }
  imgModeCache.set(dir, { key, mode });
  if (imgModeCache.size > 2000) imgModeCache.clear();
  return mode;
}
const slowCache = new Map(); // blob hash -> is a PNG pdfLaTeX is slow with
async function slowPng(hash) {
  if (slowCache.has(hash)) return slowCache.get(hash);
  let slow = false;
  const fh = await fsp.open(path.join(BLOBS, hash)).catch(() => null);
  if (fh) {
    try {
      const { size } = await fh.stat();
      const b = Buffer.alloc(33);
      await fh.read(b, 0, 33, 0);
      // PNG signature, IHDR: bit depth (24), colour type (25), interlace (28)
      if (size >= IMG_MIN_BYTES && b.readUInt32BE(0) === 0x89504e47 && b.toString('latin1', 12, 16) === 'IHDR' && b[24] <= 8) {
        slow = [3, 4, 6].includes(b[25]) || b[28] === 1;
      }
    } finally { await fh.close(); }
  }
  if (slow && await exists(path.join(IMGS, `${hash}.skip`))) slow = false;
  slowCache.set(hash, slow);
  if (slowCache.size > 50000) slowCache.clear();
  return slow;
}
const imgQueue = [];
const imgQueued = new Set();
let imgBusy = false;
function queueImages(hashes) {
  for (const h of hashes) if (!imgQueued.has(h)) { imgQueued.add(h); imgQueue.push(h); }
  if (!imgBusy) pumpImages();
}
async function pumpImages() {
  imgBusy = true;
  while (imgQueue.length) {
    const h = imgQueue.shift();
    await convertImage(h).catch((e) => console.warn('image', h.slice(0, 12), e.message));
    imgQueued.delete(h);
  }
  imgBusy = false;
}
async function convertImage(hash) {
  const out = path.join(IMGS, `${hash}.pdf`);
  if (await exists(out)) return;
  const tmp = await fsp.mkdtemp(path.join(IMGS, 'tmp-'));
  try {
    await fsp.copyFile(path.join(BLOBS, hash), path.join(tmp, 'img.png'));
    await fsp.writeFile(path.join(tmp, 'img2pdf.tex'), IMG_TEX);
    await slot(); // one at a time, and never more than the compiles allowed in parallel
    try { await run('pdftex', ['-interaction=nonstopmode', '-halt-on-error', 'img2pdf.tex'], tmp, 120000); } finally { release(); }
    const pdf = path.join(tmp, 'img2pdf.pdf');
    if (await exists(pdf)) await fsp.rename(pdf, out);
    else { await fsp.writeFile(path.join(IMGS, `${hash}.skip`), ''); slowCache.set(hash, false); }
  } finally { await fsp.rm(tmp, { recursive: true, force: true }); }
}

function run(cmd, args, cwd, timeout = TIMEOUT, onLine = null, signal = null) {
  return new Promise((resolve) => {
    const texEnv = {
      TEXMFOUTPUT: cwd,
      openin_any: 'p', openout_any: 'p', // TeX may not read/write outside the project folder
      shell_escape: 'p', // only TeX Live's safe list of programs
      max_print_line: '10000',
    };
    const child = spawn(cmd, args, {
      cwd,
      // on a server: a minimal environment; on your own computer: your normal one (Windows and MiKTeX need it, and font caches are shared)
      env: LOCAL || IS_WIN ? { ...env, ...texEnv } : { PATH: env.PATH, HOME: cwd, ...texEnv },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: !IS_WIN,
      windowsHide: true,
    });
    let out = '';
    const add = (d) => { if (out.length < 2e6) out += d; };
    let part = '';
    child.stdout.on('data', (d) => {
      add(d);
      if (!onLine) return;
      part += d;
      let i;
      while ((i = part.indexOf('\n')) >= 0) { onLine(part.slice(0, i)); part = part.slice(i + 1); }
      if (part.length > 1e5) part = '';
    });
    child.stderr.on('data', add);
    const kill = () => { // with everything it has started
      try {
        if (IS_WIN) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
        else process.kill(-child.pid, 'SIGKILL');
      } catch { /* gone */ }
    };
    const timer = setTimeout(() => { kill(); out += '\n[compile timed out]\n'; }, timeout);
    if (signal?.aborted) kill(); else signal?.addEventListener('abort', kill, { once: true });
    const end = (r) => { clearTimeout(timer); signal?.removeEventListener('abort', kill); resolve(r); };
    child.on('close', (code) => end({ code, out }));
    child.on('error', (e) => end({ code: -1, out: String(e) }));
  });
}

// ---------- endpoints ----------
async function handleMissing(req, res) {
  await authUser(req);
  const { hashes = [] } = await readJson(req);
  if (!Array.isArray(hashes) || hashes.length > 5000) throw httpError(400, 'Bad request');
  const missing = [];
  for (const h of hashes) {
    if (!HASH_RE.test(h)) throw httpError(400, 'Bad hash');
    const p = path.join(BLOBS, h);
    if (await exists(p)) { const t = new Date(); fsp.utimes(p, t, t).catch(() => {}); } else missing.push(h);
  }
  sendJson(res, 200, { missing });
}

// multipart: field "manifest" (JSON) + files named "blob" whose filename is their SHA-256
function parseCompileRequest(req) {
  return new Promise((resolve, reject) => {
    let bb;
    try { bb = Busboy({ headers: req.headers, limits: { fileSize: MAX_FILE, files: 5000, fields: 5, fieldSize: 4 * 1024 * 1024 } }); } catch { reject(httpError(400, 'Expected multipart form')); return; }
    let manifest = null;
    const pending = [];
    let total = 0;
    bb.on('field', (name, val) => { if (name === 'manifest') { try { manifest = JSON.parse(val); } catch { reject(httpError(400, 'Bad manifest')); } } });
    bb.on('file', (name, stream, info) => {
      const hash = info.filename;
      if (name !== 'blob' || !HASH_RE.test(hash)) { stream.resume(); return; }
      const tmp = path.join(BLOBS, `.tmp-${crypto.randomUUID()}`);
      const h = crypto.createHash('sha256');
      const ws = fs.createWriteStream(tmp);
      stream.on('data', (d) => { h.update(d); total += d.length; if (total > MAX_REQUEST) req.destroy(); });
      stream.pipe(ws);
      pending.push(new Promise((ok, bad) => {
        ws.on('finish', async () => {
          if (stream.truncated) { await fsp.rm(tmp, { force: true }); bad(httpError(413, `A file is larger than ${MAX_FILE / 1048576} MB`)); return; }
          if (h.digest('hex') !== hash) { await fsp.rm(tmp, { force: true }); bad(httpError(400, 'File hash mismatch')); return; }
          await fsp.rename(tmp, path.join(BLOBS, hash));
          ok();
        });
        ws.on('error', bad);
      }));
    });
    bb.on('close', () => Promise.all(pending).then(() => resolve(manifest), reject));
    bb.on('error', reject);
    req.pipe(bb);
  });
}

// Read a project with the caller's own sign-in, so Firestore's security rules decide access.
async function readProject(user, pid) {
  if (!/^[A-Za-z0-9]{10,40}$/.test(pid)) throw httpError(400, 'Bad project');
  const r = await fetch(`${FIRESTORE}/v1/projects/${PROJECT_ID || 'demo-tex'}/databases/(default)/documents/projects/${pid}`, { headers: { Authorization: `Bearer ${user.token}` } });
  if (!r.ok) throw httpError(403, 'You are not a member of this project');
  const f = (await r.json()).fields || {};
  const list = (k) => (f[k]?.arrayValue?.values || []).map((v) => String(v.stringValue || '').toLowerCase());
  return { f, list, members: list('members') };
}
// only members of a project may compile it (checked once per 10 minutes per user and project)
const memberCache = new Map();
async function requireMember(user, pid) {
  if (AUTH_DISABLED && !user.testEmail) return;
  const key = `${user.uid}:${user.email}:${pid}`;
  if ((memberCache.get(key) || 0) > Date.now()) return;
  const { members } = await readProject(user, pid);
  if (!members.includes(user.email)) throw httpError(403, 'You are not a member of this project');
  memberCache.set(key, Date.now() + 600e3);
  if (memberCache.size > 5000) memberCache.clear();
}

async function handleCompile(req, res) {
  const signal = hangsUp(res);
  const user = await authUser(req);
  const hp = String(req.headers['x-project-id'] || '');
  if (!hp) throw httpError(400, 'Please reload the website (it is out of date)');
  await requireMember(user, hp); // before accepting any uploads
  const m = await parseCompileRequest(req);
  if (!m || typeof m.projectId !== 'string' || m.projectId !== hp) throw httpError(400, 'Bad manifest');
  const files = Array.isArray(m.files) ? m.files : [];
  if (!files.length || files.length > 5000) throw httpError(400, 'No files');
  for (const f of files) if (!PATH_RE.test(f.path) || !HASH_RE.test(f.hash)) throw httpError(400, `Bad file entry: ${f.path}`);
  if (!files.some((f) => f.path === m.main) || !m.main.endsWith('.tex')) throw httpError(400, 'Main file missing');
  const engine = ENGINES[m.engine] ? m.engine : 'pdflatex';
  const missing = [];
  for (const f of files) if (!(await exists(path.join(BLOBS, f.hash)))) missing.push(f.hash);
  if (missing.length) return sendJson(res, 409, { missing });

  const dir = workdirFor(user.uid, m.projectId);
  let buildFmt = null;
  const slowImgs = [];
  const result = await withLock(dir, async () => {
    if (signal.aborted) throw stopped(); // stopped while it waited for its turn
    await fsp.mkdir(dir, { recursive: true });
    // sync sources: write changed files, remove sources that were deleted from the project
    const manPath = path.join(dir, '.sources.json');
    const prev = JSON.parse(await fsp.readFile(manPath, 'utf8').catch(() => '{}'));
    const now = {};
    const im = await imageMode(dir, engine, files);
    const images = { fast: 0, preparing: 0, slow: 0, why: im.why };
    let draft = false;
    let draftNote;
    for (const f of files) {
      let src = path.join(BLOBS, f.hash);
      let key = f.hash;
      let data = null;
      if (m.draft === true && f.path === m.main) {
        data = withDraft(await fsp.readFile(src));
        if (data) { key = `${f.hash}:draft`; draft = true; } else draftNote = 'the main file has no \\begin{document}';
      }
      if (/\.png$/i.test(f.path) && await slowPng(f.hash)) {
        images.slow++;
        const conv = path.join(IMGS, `${f.hash}.pdf`);
        if (im.ok && await exists(conv)) {
          src = conv; key = `${f.hash}:pdf`; images.fast++;
          const t = new Date(); fsp.utimes(conv, t, t).catch(() => {});
        } else if (im.ok) { slowImgs.push(f.hash); images.preparing++; }
      }
      now[f.path] = key;
      if (prev[f.path] === key && await exists(path.join(dir, f.path))) continue;
      const dest = path.join(dir, f.path);
      if (!dest.startsWith(dir + path.sep)) throw httpError(400, 'Bad path');
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      if (data) await fsp.writeFile(dest, data); else await fsp.copyFile(src, dest);
    }
    for (const p of Object.keys(prev)) if (!now[p]) await fsp.rm(path.join(dir, p), { force: true });
    await fsp.writeFile(manPath, JSON.stringify(now));
    if (m.clean) {
      await removeFormats(dir, null);
      for (const e of await fsp.readdir(dir, { recursive: true })) {
        if (/\.(aux|bbl|blg|fdb_latexmk|fls|log|out|toc|lof|lot|synctex\.gz|bcf|run\.xml|nav|snm|idx|ind|ilg|xdv)$/.test(e) && !now[e]) await fsp.rm(path.join(dir, e), { force: true });
      }
    }
    const base = m.main.replace(/\.tex$/, '');
    const pdf = path.join(dir, `${base}.pdf`);
    // cached preamble: use it if it is ready; build it after this compile once the preamble has stayed the same twice
    const pf = await preambleFormat(dir, m, files, engine).catch((e) => ({ why: String(e.message || e) }));
    const fmt = pf.name || null;
    const st = fmtState.get(dir) || { bad: new Set() };
    fmtState.set(dir, st);
    let useFmt = fmt && !st.bad.has(fmt) && await exists(path.join(dir, `${fmt}.fmt`)) ? fmt : null;
    buildFmt = fmt && !useFmt && !st.bad.has(fmt) && st.last === fmt ? fmt : null;
    let cacheNote = useFmt ? 'used' : pf.why ? `not used: ${pf.why}`
      : st.bad.has(fmt) ? 'not used: it did not work for this document'
        : buildFmt ? 'being prepared now; the next compile will use it' : 'will be prepared after the next compile with the same preamble';
    st.last = fmt;
    // time each step latexmk runs (LaTeX, BibTeX, ...): it announces each one as it starts
    let steps = [];
    let cur = null;
    const onLine = (line) => {
      const mm = line.match(/^Run number \d+ of rule '([^']+)'/);
      if (mm) { cur = { rule: mm[1].replace(/^(?:pdf|xe|lua)?latex$/, 'latex').replace(/^cusdep .*/, 'convert'), t: Date.now() }; steps.push(cur); return; }
      if (cur && /^Latexmk: /.test(line)) { cur.s = (Date.now() - cur.t) / 1000; cur = null; }
    };
    const latexmk = async (withFmt, force = false) => {
      steps = []; cur = null;
      const r = await run('latexmk', ['-norc', ENGINES[engine], '-f', ...(force ? ['-g'] : []), '-interaction=nonstopmode', '-file-line-error', '-synctex=1', '-bibtex-cond',
        ...(withFmt ? [`-pdflatex=pdflatex -fmt=${withFmt} %O %S`] : []), m.main], dir, TIMEOUT, onLine, signal);
      if (signal.aborted) throw stopped();
      if (cur) cur.s = (Date.now() - cur.t) / 1000;
      return r;
    };
    // keep the last PDF: when nothing changed, latexmk has nothing to do and the compile takes a moment
    const mtime = () => fsp.stat(pdf).then((x) => x.mtimeMs, () => 0);
    const before = await mtime();
    const produced = async (out) => { const after = await mtime(); return !!after && (after !== before || /All targets .* (are )?up-to-date/i.test(out)); };
    const notes = await keepNotes(dir, now);
    await slot();
    const t0 = Date.now();
    let r;
    let ok;
    try {
      if (signal.aborted) throw stopped();
      r = await latexmk(useFmt);
      ok = await produced(r.out);
      if (useFmt && !ok) { // the cached preamble didn't work for this document: never use it again
        st.bad.add(useFmt);
        await removeFormats(dir, null);
        useFmt = null;
        cacheNote = 'not used: it did not work for this document';
        r = await latexmk(null, true); // -g: latexmk would otherwise skip a rule that just failed
        ok = await produced(r.out);
      }
    } catch (e) {
      if (signal.aborted) await putNotesBack(dir, now, notes, base);
      throw e;
    } finally { release(); }
    const log = await fsp.readFile(path.join(dir, `${base}.log`), 'latin1').catch(() => r.out);
    // how many times LaTeX ran, and which files made latexmk run it again
    const runs = (r.out.match(/Run number \d+ of rule '(?:pdf|xe|lua)?latex'/g) || []).length;
    const bibRuns = (r.out.match(/Run number \d+ of rule '(?:bibtex|biber)/g) || []).length;
    const rerunBecause = [...new Set([...r.out.matchAll(/Changed files or newly in use\/created:\s*\n((?:[ \t]+\S.*\n)+)/g)].flatMap((x) => x[1].trim().split(/\s*\n\s*/)))]
      .filter((f) => !/\.(tex|bib|sty|cls|png|jpe?g|pdf|eps|svg)$/i.test(f)).slice(0, 8);
    let build = null;
    if (ok) {
      build = crypto.randomUUID();
      await fsp.copyFile(pdf, path.join(BUILDS, `${build}.pdf`));
      await fsp.writeFile(path.join(dir, '.last-build'), JSON.stringify({ build, base }));
    }
    const written = [...log.matchAll(/Output written on .*?\((\d+) pages?, (\d+) bytes\)/g)].pop();
    return {
      status: build ? (/^! |:\d+: /m.test(log) ? 'errors' : 'success') : 'failure', build, log, latexmk: r.out.slice(-4000), ms: Date.now() - t0, cachedPreamble: !!useFmt, cacheNote, runs, bibRuns, rerunBecause,
      steps: steps.map((x) => ({ rule: x.rule, s: Math.round((x.s || 0) * 10) / 10 })), pages: written ? Number(written[1]) : undefined, pdfBytes: written ? Number(written[2]) : undefined, images, draft, draftNote,
    };
  });
  sendJson(res, 200, result);
  if (buildFmt) withLock(dir, () => buildFormat(dir, m.main, buildFmt)).catch((e) => console.warn('preamble cache', e));
  if (slowImgs.length) queueImages(slowImgs);
}

async function handleBuild(req, res, id) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw httpError(404, 'Not found');
  const p = path.join(BUILDS, `${id}.pdf`);
  if (!(await exists(p))) throw httpError(404, 'Build expired, compile again');
  res.writeHead(200, { 'Content-Type': 'application/pdf', 'Cache-Control': 'private, max-age=3600' });
  fs.createReadStream(p).pipe(res);
}

// SyncTeX: {projectId, dir: "view", file, line} → page/x/y   or   {projectId, dir: "edit", page, x, y} → file/line
async function handleSynctex(req, res) {
  const user = await authUser(req);
  const q = await readJson(req);
  const dir = workdirFor(user.uid, String(q.projectId || ''));
  const last = JSON.parse(await fsp.readFile(path.join(dir, '.last-build'), 'utf8').catch(() => 'null'));
  if (!last) throw httpError(404, 'Compile first');
  const pdf = `${last.base}.pdf`;
  if (q.dir === 'view') {
    if (!PATH_RE.test(String(q.file))) throw httpError(400, 'Bad file');
    const r = await run('synctex', ['view', '-i', `${Number(q.line) || 1}:${Number(q.column) || 0}:${path.join(dir, q.file)}`, '-o', pdf], dir, 15000);
    const boxes = [];
    let cur = null;
    for (const line of r.out.split('\n')) {
      const mm = line.match(/^(Page|x|y|h|v|W|H):(.*)$/);
      if (!mm) continue;
      if (mm[1] === 'Page') { cur = { page: Number(mm[2]) }; boxes.push(cur); } else if (cur) cur[mm[1]] = Number(mm[2]);
    }
    return sendJson(res, 200, { boxes });
  }
  if (q.dir === 'edit') {
    const r = await run('synctex', ['edit', '-o', `${Number(q.page) || 1}:${Number(q.x) || 0}:${Number(q.y) || 0}:${pdf}`], dir, 15000);
    const input = (r.out.match(/^Input:(.*)$/m) || [])[1];
    const line = Number((r.out.match(/^Line:(-?\d+)$/m) || [])[1]);
    if (!input) return sendJson(res, 200, {});
    let file = path.relative(dir, path.resolve(dir, input.trim())).split(path.sep).join('/');
    file = file.replace(/^\.\//, '');
    return sendJson(res, 200, { file, line });
  }
  throw httpError(400, 'Bad request');
}

// ---------- cleanup: old builds (2 h), idle project folders (14 days), unused files (30 days) ----------
async function cleanup() {
  const now = Date.now();
  const sweep = async (dir, maxAge) => {
    for (const e of await fsp.readdir(dir).catch(() => [])) {
      const p = path.join(dir, e);
      const st = await fsp.stat(p).catch(() => null);
      if (st && now - st.mtimeMs > maxAge) await fsp.rm(p, { recursive: true, force: true });
    }
  };
  await sweep(BUILDS, 2 * 3600e3);
  await sweep(WORK, 14 * 86400e3);
  await sweep(BLOBS, 30 * 86400e3);
  await sweep(IMGS, 30 * 86400e3);
}
setInterval(cleanup, 3600e3).unref();

// ---------- invitation emails ----------
// The browser adds people to the project in Firestore first; then it asks the server to email them.
// The server reads the project with the inviter's own sign-in (so Firestore's rules apply) and only
// emails addresses that are now members, so it cannot be used to send mail to arbitrary people.
const inviteCounts = new Map(); // uid -> {n, since}
const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ROLE_TEXT = { edit: 'edit', comment: 'comment on', view: 'view' };
async function handleInvite(req, res) {
  const user = await authUser(req);
  if (!mailer) throw httpError(501, 'Email is not set up on this server');
  const q = await readJson(req, 64 * 1024);
  const pid = String(q.projectId || '');
  const emails = [...new Set((Array.isArray(q.emails) ? q.emails : []).map((e) => String(e).trim().toLowerCase()))].slice(0, 50);
  const { f, list, members } = await readProject(user, pid);
  if (!members.includes(user.email) || list('viewers').includes(user.email) || list('commenters').includes(user.email)) throw httpError(403, 'Only editors can invite people');
  const to = emails.filter((e) => members.includes(e) && e !== user.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
  if (!to.length) return sendJson(res, 200, { sent: [] });
  const c = inviteCounts.get(user.uid) || { n: 0, since: Date.now() };
  if (Date.now() - c.since > 86400e3) { c.n = 0; c.since = Date.now(); }
  if (c.n + to.length > 100) throw httpError(429, 'Daily invitation limit reached (100 per person)');
  c.n += to.length; inviteCounts.set(user.uid, c);
  const name = String(f.name?.stringValue || 'a project').replace(/[\r\n]+/g, ' ').slice(0, 200);
  const inviter = String(q.inviterName || user.name || user.email).replace(/[\r\n<>"]/g, '').slice(0, 80) || user.email;
  const link = `${SITE_URL}#/p/${pid}`;
  const sent = [];
  const failed = [];
  for (const email of to) {
    const role = list('viewers').includes(email) ? 'view' : list('commenters').includes(email) ? 'comment' : 'edit';
    const text = `${inviter} (${user.email}) invited you to ${ROLE_TEXT[role]} the LaTeX project "${name}" on TeXTogether.\n\nOpen the project: ${link}\n\nSign in with Google, or create an account using this email address (${email}).\n`;
    const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px;color:#1f2328">
<h2 style="color:#1b4bc2;margin:0 0 16px">TeXTogether</h2>
<p style="font-size:15px"><b>${escHtml(inviter)}</b> (${escHtml(user.email)}) invited you to <b>${ROLE_TEXT[role]}</b> the LaTeX project</p>
<p style="font-size:18px;font-weight:bold;margin:8px 0 20px">${escHtml(name)}</p>
<p><a href="${escHtml(link)}" style="background:#1b4bc2;color:#fff;text-decoration:none;padding:12px 22px;border-radius:6px;display:inline-block;font-weight:bold">Open project</a></p>
<p style="font-size:13px;color:#667085;margin-top:24px">Sign in with Google, or create an account using this email address (${escHtml(email)}). If you weren't expecting this, you can ignore this email.</p>
</div>`;
    try {
      const info = await mailer.sendMail({ from: { name: `${inviter} via TeXTogether`, address: MAIL_FROM }, replyTo: user.email, to: email, subject: `${inviter} invited you to "${name}" on TeXTogether`, text, html });
      if (env.MAIL_TEST_DIR) await fsp.writeFile(path.join(env.MAIL_TEST_DIR, `${email}.eml`), info.message);
      sent.push(email);
    } catch (e) { console.error('mail failed', email, e.message); failed.push(email); }
  }
  sendJson(res, 200, { sent, failed });
}

// ---------- comment notifications ----------
// Emails people @mentioned in a comment or reply, and the comment's author when someone replies.
// Only project members are emailed, and only for a comment/reply the caller wrote.
const fsValue = (v) => (v == null ? null : 'stringValue' in v ? v.stringValue : 'integerValue' in v ? Number(v.integerValue) : 'arrayValue' in v ? (v.arrayValue.values || []).map(fsValue)
  : 'mapValue' in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, fsValue(x)])) : 'booleanValue' in v ? v.booleanValue : null);
async function handleNotify(req, res) {
  const user = await authUser(req);
  if (!mailer) throw httpError(501, 'Email is not set up on this server');
  const q = await readJson(req, 16 * 1024);
  const pid = String(q.projectId || '');
  const cid = String(q.commentId || '');
  if (!/^[A-Za-z0-9]{10,40}$/.test(cid)) throw httpError(400, 'Bad comment');
  const { f, members } = await readProject(user, pid);
  if (!members.includes(user.email)) throw httpError(403, 'You are not a member of this project');
  const r = await fetch(`${FIRESTORE}/v1/projects/${PROJECT_ID || 'demo-tex'}/databases/(default)/documents/projects/${pid}/comments/${cid}`, { headers: { Authorization: `Bearer ${user.token}` } });
  if (!r.ok) throw httpError(404, 'Comment not found');
  const c = Object.fromEntries(Object.entries((await r.json()).fields || {}).map(([k, v]) => [k, fsValue(v)]));
  let text;
  const to = new Set();
  if (q.kind === 'reply') {
    const mine = (c.replies || []).filter((x) => String(x?.email || '').toLowerCase() === user.email);
    if (!mine.length) throw httpError(403, 'No reply of yours on this comment');
    text = String(mine[mine.length - 1].text || '');
    if (c.byEmail) to.add(String(c.byEmail).toLowerCase());
  } else {
    if (String(c.byEmail || '').toLowerCase() !== user.email) throw httpError(403, 'Not your comment');
    text = String(c.text || '');
  }
  for (const m of text.matchAll(/(^|[\s(])@([\w.+-]+(?:@[\w-]+(?:\.[\w-]+)+)?)/g)) {
    const t = m[2].toLowerCase().replace(/\.$/, '');
    const hit = members.find((e) => e === t) || members.find((e) => e.split('@')[0] === t);
    if (hit) to.add(hit);
  }
  to.delete(user.email);
  const list = [...to].filter((e) => members.includes(e)).slice(0, 30);
  if (!list.length) return sendJson(res, 200, { sent: [] });
  const cnt = inviteCounts.get(`n:${user.uid}`) || { n: 0, since: Date.now() };
  if (Date.now() - cnt.since > 86400e3) { cnt.n = 0; cnt.since = Date.now(); }
  if (cnt.n + list.length > 300) throw httpError(429, 'Daily notification limit reached');
  cnt.n += list.length; inviteCounts.set(`n:${user.uid}`, cnt);
  const name = String(f.name?.stringValue || 'a project').replace(/[\r\n]+/g, ' ').slice(0, 200);
  const who = String(q.inviterName || user.email).replace(/[\r\n<>"]/g, '').slice(0, 80) || user.email;
  const link = `${SITE_URL}#/p/${pid}`;
  const quote = String(c.quote || '').slice(0, 300);
  const sent = [];
  for (const email of list) {
    const isAuthor = q.kind === 'reply' && email === String(c.byEmail || '').toLowerCase() && !text.toLowerCase().includes(`@${email.split('@')[0]}`);
    const what = isAuthor ? 'replied to your comment' : q.kind === 'reply' ? 'mentioned you in a reply' : 'mentioned you in a comment';
    const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px;color:#1f2328">
<h2 style="color:#1b4bc2;margin:0 0 16px">TeXTogether</h2>
<p style="font-size:15px"><b>${escHtml(who)}</b> ${what} on <b>${escHtml(name)}</b>:</p>
${quote ? `<p style="border-left:3px solid #d0d5dd;padding-left:10px;color:#667085;font-size:13px">${escHtml(quote)}</p>` : ''}
<p style="font-size:15px;background:#f6f7f9;padding:10px 12px;border-radius:6px">${escHtml(text)}</p>
<p><a href="${escHtml(link)}" style="background:#1b4bc2;color:#fff;text-decoration:none;padding:10px 20px;border-radius:6px;display:inline-block;font-weight:bold">Open project</a></p>
</div>`;
    try {
      const info = await mailer.sendMail({ from: { name: `${who} via TeXTogether`, address: MAIL_FROM }, replyTo: user.email, to: email, subject: `${who} ${what} on "${name}"`, text: `${who} ${what} on "${name}":\n\n${quote ? `> ${quote}\n\n` : ''}${text}\n\nOpen the project: ${link}\n`, html });
      if (env.MAIL_TEST_DIR) await fsp.writeFile(path.join(env.MAIL_TEST_DIR, `notify-${email}.eml`), info.message);
      sent.push(email);
    } catch (e) { console.error('mail failed', email, e.message); }
  }
  sendJson(res, 200, { sent });
}

// ---------- server ----------
const server = http.createServer(async (req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) return sendJson(res, 200, { ok: true, service: 'textogether-compiler', engines: Object.keys(ENGINES), maxFileMB: MAX_FILE / 1048576, mail: !!mailer, local: LOCAL, tex: texVersion });
    if (req.method === 'POST' && url.pathname === '/missing') return await handleMissing(req, res);
    if (req.method === 'POST' && url.pathname === '/compile') return await handleCompile(req, res);
    if (req.method === 'POST' && url.pathname === '/synctex') return await handleSynctex(req, res);
    if (req.method === 'POST' && url.pathname === '/invite') return await handleInvite(req, res);
    if (req.method === 'POST' && url.pathname === '/notify') return await handleNotify(req, res);
    const b = url.pathname.match(/^\/build\/([\w-]+)\.pdf$/);
    if (req.method === 'GET' && b) return await handleBuild(req, res, b[1]);
    throw httpError(404, 'Not found');
  } catch (e) {
    if (!res.headersSent) sendJson(res, e.status || 500, { error: e.status ? e.message : 'Server error' });
    if (!e.status) console.error(e);
  }
});
server.requestTimeout = 10 * 60e3;
// keep idle connections open longer than browsers reuse them: with Node's 5 s default, a compile sent just as the
// server closes the idle connection fails ("cannot reach the compile server"), which auto-compile made likely
server.keepAliveTimeout = 65e3;
server.headersTimeout = 66e3;
// which TeX is installed (shown in the website's Settings); in local mode, explain clearly what is missing
let texVersion = '';
(async () => {
  const v = await run('pdftex', ['--version'], os.tmpdir(), 20000);
  texVersion = v.code === 0 ? v.out.split('\n')[0].trim() : '';
  if (!LOCAL) return;
  const mk = await run('latexmk', ['-v'], os.tmpdir(), 20000);
  if (!texVersion) console.error('\n✗ LaTeX was not found. Install TeX Live (https://tug.org/texlive/) or MiKTeX (https://miktex.org/), or MacTeX on a Mac, then run this again.\n');
  else if (mk.code !== 0) console.error(`\n✗ latexmk does not run: ${mk.out.trim().split('\n').slice(-1)[0] || 'not found'}\n  latexmk needs Perl. TeX Live and MacTeX include it; with MiKTeX install Strawberry Perl (https://strawberryperl.com/) and restart.\n`);
  else console.log(`✓ Found ${texVersion}`);
})();
server.on('error', (e) => {
  if (LOCAL && e.code === 'EADDRINUSE') { console.log(`\nThe compiler is already running on this computer (port ${PORT}). You can close this window.\n`); process.exit(0); }
  throw e;
});
server.listen(PORT, HOST, () => {
  if (LOCAL) {
    console.log(`\nTeXTogether local compiler is running at http://127.0.0.1:${PORT}`);
    console.log('In TeXTogether, open Settings and turn on "Compile on this computer". Keep this window open while you work; close it (Ctrl+C) to stop.\n');
  } else console.log(`TeXTogether compiler listening on :${PORT} (data in ${DATA}, ${MAX_PARALLEL} parallel)`);
});
