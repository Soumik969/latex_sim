// Signing in: Google, email and password, a new account, the confirmation page, what is said when something goes wrong.
import { open, ok, until, done, B } from './kit.mjs';
const p = await open('?login'), msg = () => p.innerText('#login-msg'), auth = (x = p) => x.evaluate(() => window.__auth || []);
ok('one line says what it is', await p.innerText('#view-login h1') === 'Write the paper together.' && await p.title() !== '');
await p.click('#btn-use-email'); ok('the fields open, the cursor is in the first', await p.isVisible('#form-email') && await p.evaluate(() => document.activeElement.id) === 'login-email');
await p.click('#btn-signin'); await p.waitForTimeout(80); ok('empty: it says what is missing', (await msg()).length > 5, await msg());
await p.fill('#login-email', 'priya.nair@example.edu'); await p.fill('#login-pass', 'wrong'); await p.keyboard.press('Enter'); ok('a wrong password, in plain words', await until(async () => /password|email/i.test(await msg()) && !/auth\//.test(await msg())), await msg());
await p.click('#btn-reset'); ok('reset the password', await until(async () => (await auth()).includes('reset priya.nair@example.edu')) && /sent|link|email/i.test(await msg()), await msg());
await p.fill('#login-pass', 'right-word'); await p.click('#btn-signin'); ok('signed in, the projects are there', await until(async () => await p.isVisible('#view-dash') && await p.locator('.proj-card').count() > 0));
await p.click('#btn-me'); await p.click('.menu [data-act=out], .menu >> text=/Sign out/'); ok('signed out, back to this page', await until(() => p.isVisible('#view-login')));
await p.click('#btn-google').catch(() => {}); ok('Google', await until(async () => (await auth()).includes('google') && await p.isVisible('#view-dash')));
// the window of Google is blocked, or closed by the person
const g = await open('?login'); await g.evaluate(() => { window.__popup = 'auth/popup-blocked'; }); await g.click('#btn-google'); ok('a blocked window is explained', await until(async () => /block|allow|window/i.test(await g.innerText('#login-note'))), await g.innerText('#login-note'));
await g.evaluate(() => { window.__popup = 'auth/popup-closed-by-user'; }); await g.click('#btn-google'); await g.waitForTimeout(350); ok('closed by the person: nothing is wrong, so nothing red', !/auth\//.test(await g.innerText('#login-note')) && (await g.innerText('#login-note')).length < 60, await g.innerText('#login-note')); ok('and the button works again', await g.isEnabled('#btn-google'));
// a new account has to be confirmed
const n = await open('?login'); await n.click('#btn-use-email'); await n.fill('#login-email', 'taken@example.org'); await n.fill('#login-pass', 'right-word'); await n.click('#btn-signup'); ok('an address that is taken', await until(async () => /already|exists/i.test(await n.innerText('#login-msg'))), await n.innerText('#login-msg'));
await n.fill('#login-email', 'new@example.org'); await n.click('#btn-signup'); ok('a new account: the page asks for the email', await until(() => n.isVisible('#view-verify')) && /new@example\.org/.test(await n.innerText('#view-verify')) && (await auth(n)).includes('mail'));
await n.click('#btn-resend'); ok('send it again', await until(async () => (await auth(n)).filter((x) => x === 'mail').length === 2) && (await n.innerText('#verify-msg')).length > 3, await n.innerText('#verify-msg'));
await n.evaluate(() => { window.__confirmed = true; }); ok('once it is confirmed the page goes on by itself', await until(() => n.isVisible('#view-dash'), 9000));
// a link to a project survives signing in
const l = await open('?login#/p/demo'); await l.click('#btn-google'); ok('a link to a project opens it after signing in', await until(() => l.isVisible('.cm-content'), 6000) && l.url().endsWith('#/p/demo'));
// both pictures exist and the right one is shown
for (const dark of [false, true]) { const x = await open('?login', { dark }); const im = await x.evaluate(async () => { const i = [...document.querySelectorAll('#view-login .shot')].filter((e) => getComputedStyle(e).display !== 'none'); for (const e of i) { e.loading = 'eager'; await e.decode().catch(() => {}); } return i.map((e) => [e.currentSrc.split('/').pop(), e.naturalWidth]); }); ok(`the picture of the editor, ${dark ? 'dark' : 'light'}`, im.length === 1 && im[0][0].includes(dark ? 'dark' : 'light') && im[0][1] >= 2000, im); }
await done();
