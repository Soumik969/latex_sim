// TeXTogether: a collaborative LaTeX editor that runs as a static site (GitHub Pages).
// Firebase Authentication (email and password, Google) signs people in; Cloud Firestore stores and syncs everything
// (edits are Yjs updates, so edits made at the same time merge cleanly); our own server, this computer or texlive.net compiles.
//
// This file is the start: signing in, and which page is shown. The projects page is in projects.js. The editor (editor.js)
// is big, so it is loaded when a project opens, and quietly before that once the projects are on the screen.
import {
  GoogleAuthProvider, signInWithPopup, createUserWithEmailAndPassword, signInWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, onAuthStateChanged, signOut,
} from 'firebase/auth';
import { $, $$, ic, esc, show, auth, user, setUser, EMAIL_RE, niceError, applyTheme } from './base.js';
import { store, PREVIEW } from './store.js';
import { toast } from './ui.js';
import { showProjects, closeProjects, forget } from './projects.js';

applyTheme();

// ---------- Something may come from the owner's notes app (received.js) ----------
let inbox = null, known = false; // known: Firebase has said who is here, or that nobody is
const withInbox = (f) => import('./received.js').then((m) => { inbox = m; return f(m); }).catch(() => {}), again = () => { if (known) route(); };
let left = null;
try { left = sessionStorage.getItem('tt-received'); } catch { /* not allowed here: nothing was kept */ }
if (location.hash === '#from-notes' || left) withInbox((m) => m.start(again));

// ---------- Which page ----------
let E = null; // the editor, once it is there
const loadEditor = async () => (E ||= await import('./editor.js'));
async function route() {
  if (!user) {
    E?.closeProject(); closeProjects();
    if (location.hash.startsWith('#/p/')) store.setItem('afterLogin', location.hash); // an invitation: go there after signing in
    show('login');
    const sent = inbox?.waiting();
    $('#login-sent').textContent = sent ? `Your notes sent “${sent}”. It goes on from here as soon as you are signed in.` : '';
    return;
  }
  if (!user.emailVerified) {
    E?.closeProject(); closeProjects();
    $('#verify-email').textContent = user.email;
    show('verify');
    watchMail();
    return;
  }
  const after = store.getItem('afterLogin');
  if (after) {
    store.removeItem('afterLogin');
    if (location.hash !== after) { location.hash = after; return; }
  }
  const pid = location.hash.match(/^#\/p\/([\w-]+)/)?.[1];
  if (!pid) {
    E?.closeProject();
    showProjects();
    inbox?.offer();
    if (!E) (window.requestIdleCallback || setTimeout)(() => setTimeout(() => loadEditor().catch(() => {}), 900));
    return;
  }
  const slow = E ? null : setTimeout(() => { closeProjects(); show('loading'); }, 150);
  try { await loadEditor(); } catch (e) {
    // the site was updated while this page was open, and its old files are gone: a fresh start brings the new ones
    clearTimeout(slow);
    if (navigator.onLine && !sessionStorage.getItem('tt-again')) { sessionStorage.setItem('tt-again', '1'); location.reload(); return; }
    showProjects();
    toast('The editor could not be loaded. Check your connection.', 9000, { label: 'Try again', run: () => location.reload() });
    return;
  }
  clearTimeout(slow);
  sessionStorage.removeItem('tt-again');
  if (location.hash.match(/^#\/p\/([\w-]+)/)?.[1] !== pid || !user) return; // left again meanwhile
  closeProjects();
  E.openProject(pid);
  inbox?.offer();
}
addEventListener('hashchange', (e) => {
  if (location.hash !== '#from-notes') { route(); return; }
  // sent into the tab that is open already: only the address has changed. It is put back, so the project and everything in it stays
  const old = new URL(e.oldURL).hash;
  history.replaceState(history.state, '', location.pathname + location.search + (old === '#from-notes' ? '' : old));
  withInbox((m) => m.receive(again));
});
onAuthStateChanged(auth, (u) => { known = true; if (!u || u.uid !== user?.uid) forget(); setUser(u); route(); });

// ---------- Signing in ----------
let mode = 'in'; // 'in' or 'new' (creating an account)
const email = $('#login-email'), pass = $('#login-pass'), msg = $('#login-msg');
function say(text = '', field = null, calm = false) {
  msg.innerHTML = text ? `${calm ? '' : ic('err')}<span>${esc(text)}</span>` : '';
  msg.style.color = calm ? 'var(--ink2)' : '';
  for (const f of [email, pass]) { if (f === field) f.setAttribute('aria-invalid', 'true'); else f.removeAttribute('aria-invalid'); }
  field?.focus();
}
function setMode(m) {
  mode = m;
  $('#btn-signin span').textContent = m === 'in' ? 'Sign in' : 'Create account';
  $('#btn-signup').textContent = m === 'in' ? 'Create an account' : 'I have an account';
  $('#btn-reset').classList.toggle('hidden', m !== 'in');
  pass.autocomplete = m === 'in' ? 'current-password' : 'new-password';
  pass.placeholder = m === 'in' ? '' : 'At least 6 characters';
  say();
}
function withEmail(on) {
  $('#login-start').classList.toggle('hidden', on);
  $('#form-email').classList.toggle('hidden', !on);
  $('#login-note').textContent = '';
  setMode('in');
  if (on) email.focus(); else $('#btn-google').focus();
}
$('#btn-use-email').onclick = () => withEmail(true);
$('#btn-login-back').onclick = () => { withEmail(false); google(); };
$('#btn-signup').onclick = () => { setMode(mode === 'in' ? 'new' : 'in'); (email.value ? pass : email).focus(); };
for (const f of [email, pass]) f.addEventListener('input', () => { if (f.hasAttribute('aria-invalid')) say(); });
async function google() {
  const b = $('#btn-google'), note = $('#login-note');
  note.textContent = '';
  b.classList.add('busy');
  try { await signInWithPopup(auth, new GoogleAuthProvider()); } catch (e) { note.innerHTML = `${ic('err')}<span>${esc(niceError(e))}</span>`; }
  b.classList.remove('busy');
}
$('#btn-google').onclick = google;
$('#form-email').onsubmit = async (ev) => {
  ev.preventDefault();
  const who = email.value.trim().toLowerCase(), word = pass.value, b = $('#btn-signin'), label = $('span', b);
  if (!EMAIL_RE.test(who)) return say(who ? 'This does not look like an email address.' : 'Type your email address first.', email);
  if (!word) return say('Type your password.', pass);
  if (mode === 'new' && word.length < 6) return say('The password needs at least 6 characters.', pass);
  say();
  b.style.minWidth = `${b.offsetWidth}px`;
  b.classList.add('busy');
  label.textContent = mode === 'in' ? 'Signing in…' : 'Creating…';
  try {
    if (mode === 'in') await signInWithEmailAndPassword(auth, who, word);
    else { const { user: u } = await createUserWithEmailAndPassword(auth, who, word); await sendEmailVerification(u, { url: location.origin + location.pathname }); }
    pass.value = ''; // whoever signs out later on this computer leaves no password behind
  } catch (e) {
    const wrong = ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-login-credentials'];
    if (wrong.includes(e?.code)) say('Wrong email or password. Try again, or reset the password.', pass);
    else if (e?.code === 'auth/email-already-in-use') { setMode('in'); say('There is already an account with this email. Sign in instead.', pass); }
    else if (e?.code === 'auth/invalid-email') say('This does not look like an email address.', email);
    else if (e?.code === 'auth/weak-password') say('The password needs at least 6 characters.', pass);
    else say(niceError(e), pass);
  }
  b.classList.remove('busy');
  label.textContent = mode === 'in' ? 'Sign in' : 'Create account';
};
$('#btn-reset').onclick = async () => {
  const who = email.value.trim().toLowerCase();
  if (!EMAIL_RE.test(who)) return say('Type your email address above, then press Reset password again.', email);
  try { await sendPasswordResetEmail(auth, who); say(`If there is an account for ${who}, an email with a link is on its way. Look in the spam folder too.`, null, true); } catch (e) { say(niceError(e), email); }
};

// ---------- "Check your email" goes on by itself ----------
// Accounts with a password must confirm their address before they can open projects,
// otherwise anyone could sign up with somebody else's address and see their invitations.
let mailTimer = null, mailSince = 0;
function watchMail() {
  clearTimeout(mailTimer);
  mailSince ||= Date.now();
  const look = async () => {
    clearTimeout(mailTimer);
    if (!user || user.emailVerified || $('#view-verify').classList.contains('hidden')) return;
    if (!document.hidden) {
      try {
        await user.reload();
        const u = auth.currentUser;
        if (u?.emailVerified) { await u.getIdToken(true); setUser(u); mailSince = 0; route(); return; }
      } catch { /* try again */ }
    }
    mailTimer = setTimeout(look, Date.now() - mailSince > 600_000 ? 15_000 : 4000);
  };
  mailTimer = setTimeout(look, 2500);
  document.onvisibilitychange = () => { if (!document.hidden) look(); };
}
$('#btn-resend').onclick = async (ev) => {
  const b = ev.currentTarget;
  b.disabled = true;
  try { await sendEmailVerification(user, { url: location.origin + location.pathname }); $('#verify-msg').textContent = 'Sent. Look in the spam folder too.'; } catch (e) { $('#verify-msg').textContent = niceError(e); }
  for (let n = 30; n > 0; n--) { b.textContent = `Send it again in ${n} s`; await new Promise((r) => setTimeout(r, 1000)); }
  b.textContent = 'Send it again';
  b.disabled = false;
};
$('#btn-verify-logout').onclick = () => signOut(auth);

// ---------- Works without a connection ----------
// The service worker (sw.js) makes the site installable and lets it open without a connection. The preview has none.
if (!PREVIEW && 'serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
}
if (!PREVIEW) try { Object.keys(localStorage).filter((k) => k.startsWith('next-tt-')).forEach((k) => localStorage.removeItem(k)); } catch { /* the preview's memory is not needed here */ }
