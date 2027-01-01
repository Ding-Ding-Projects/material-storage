// The sign-in forms of a published app against the real shared host: a new account, a second clean device, a wrong
// password, no connection, a forgotten password up to the mail, a new password, signing out and in. One throwaway
// account with made-up words is used, and it is deleted again at the end, also when something failed on the way.
//   FIREBASE_API_KEY=… FIREBASE_PROJECT_ID=… node scripts/firebase-forms.mjs "<the app>"
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { firebaseHost } from '../core/src/accounts/firebase.js';
import { signIn } from '../core/src/accounts/index.js';
import { newKdf, passwordKeys, saltFor } from '../core/src/keys.js';

const exe = resolve(process.argv[2]), dir = mkdtempSync(join(tmpdir(), 'ms-forms-')), win = process.platform === 'win32', HOSTS = win ? 'C:\\Windows\\System32\\drivers\\etc\\hosts' : '/etc/hosts', wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const email = `try-${randomBytes(8).toString('hex')}@example.com`, first = `a made up pass ${randomBytes(4).toString('hex')}`, second = `another made up pass ${randomBytes(4).toString('hex')}`; let port = 9500, step = '';
const ok = (w) => console.log(`ok  ${w}`), must = (v, w) => { if (!v) throw new Error(w); ok(w); };
function device(name) {
  const d = { log: '' }; let ended, app, at;
  d.start = async () => { ended = undefined; at = ++port; app = spawn(exe, [`--remote-debugging-port=${at}`, ...(win ? [] : ['--no-sandbox'])], { env: { ...process.env, MS_PROFILE: join(dir, name), FIREBASE_API_KEY: '', FIREBASE_PROJECT_ID: '' }, stdio: ['ignore', 'pipe', 'pipe'] }); for (const s of [app.stdout, app.stderr]) s.on('data', (x) => { d.log += x; }); const mine = app; app.on('exit', (c) => { if (mine === app) ended = c ?? 'signal'; }); await d.until('the window', `document.querySelector('.f-gate, .rail-list')`, 90_000); };
  async function send(method, params) {
    const page = (await (await fetch(`http://127.0.0.1:${at}/json`)).json()).find((x) => x.type === 'page' && x.url.startsWith('app://ui')); if (!page) throw new Error('No window yet.'); const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('No answer.')); });
    try { const a = new Promise((r) => { ws.onmessage = (e) => r(JSON.parse(e.data)); }); ws.send(JSON.stringify({ id: 1, method, params })); const r = await a; if (r.error) throw new Error(r.error.message); return r.result; } finally { ws.close(); }
  }
  d.ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'It failed.'); return r.result.value; };
  d.until = async (what, code, ms = 45_000) => { let last; for (const end = Date.now() + ms; Date.now() < end && ended === undefined;) { try { const v = await d.ev(`(() => { const v = ${code}; return v instanceof Node ? true : v; })()`); if (v) return v; last = v; } catch (e) { last = e.message; } await wait(250); } throw new Error(`${name}: ${what} ${ended === undefined ? 'did not come' : `did not come, the app ended with ${ended}`}. Last: ${last}. On screen: ${(await d.ev('document.body.innerText').catch(() => '')).slice(0, 900)}`); };
  /** Typed and pressed like a person does. */
  d.type = async (id, text) => { await d.until(id, `document.getElementById('${id}')`); await d.ev(`(() => { const i = document.getElementById('${id}'); i.focus(); i.select(); })()`); await send('Input.insertText', { text }); };
  d.press = async (words, within = 'body') => { const find = `[...document.querySelectorAll('${within}')].flatMap((w) => [...w.querySelectorAll('button, summary, [role=button], md-filled-button, md-text-button, md-outlined-button, md-filled-tonal-button, md-elevated-button')]).filter((b) => b.offsetParent && !b.disabled && b.textContent.replace(/\\s+/g, ' ').includes(${JSON.stringify(words)})).pop()`; await d.until(`the button ${words}`, find); await d.ev(`${find}.scrollIntoView({ block: 'center' })`); const { x, y } = await d.ev(`(() => { const r = ${find}.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`); for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); };
  d.call = async (op, o = {}) => { const r = await d.ev(`materialStorage.storage.call(${JSON.stringify(op)}, ${JSON.stringify(o)})`); if (r.failed) throw new Error(`${op}: ${r.failed.message}`); return r.value; };
  d.wrong = () => d.until('what went wrong', `document.querySelector('.f-wrong')?.innerText`); d.signedIn = () => d.until('being signed in', `materialStorage.storage.call('state').then((r) => r.value?.signedIn && !r.value.locked)`.replace(/^/, 'void 0 || '));
  d.inside = async () => { for (let i = 0; i < 200; i++) { const s = await d.call('state'); if (s.signedIn && !s.locked && !s.opening) return s; await wait(250); } throw new Error(`${name} did not get in. On screen: ${await d.ev('document.body.innerText').catch(() => '')}`); };
  d.close = async () => { if (!app || ended !== undefined) return; const over = new Promise((r) => { app.once('exit', r); }); await Promise.race([d.ev('materialStorage.window.close()').catch(() => {}), wait(3000)]); await Promise.race([over, wait(15_000)]); if (ended === undefined) { app.kill(); await wait(1000); } };
  return d;
}
const a = device('first'), b = device('second'), hosts = readFileSync(HOSTS, 'utf8'); let bad = 0;
try {
  step = 'a new account'; await a.start(); const s0 = await a.call('state'); must(s0.ready.firebase, 'the published app knows the shared host'); must(await a.until('the line', `/shared host/i.test(document.querySelector('.f-where summary')?.innerText ?? '')`), 'it is chosen from the start'); console.log(`    the app is ${await a.ev('document.title')}, Google sign-in is ${s0.ready.google ? 'named' : 'not named'} in it`);
  await a.type('gate-email', 'not an address'); await a.type('gate-password', first); await a.press('Start', '.f-once form'); must(/not an email address/.test(await a.wrong()), 'a wrong email address is told');
  await a.type('gate-email', email); await a.type('gate-password', 'short'); await a.press('Start', '.f-once form'); const weak = await a.wrong(); ok(`a weak password is told: ${weak}`);
  await a.type('gate-password', first); await a.press('Start', '.f-once form'); await a.until('the recovery key', `document.querySelectorAll('.f-words span').length === 8`, 90_000); const sheet = (await a.ev(`[...document.querySelectorAll('.f-words span')].map((x) => x.textContent).join(' ')`)); ok('a new account was made, and the recovery key is shown'); await a.press('Copy', '.f-gate'); await a.press('Next', '.f-gate'); await a.until('the files', `location.hash === '#/files' && !document.querySelector('.f-gate')`);
  const s1 = await a.inside(); must(s1.host.kind === 'firebase' && s1.email === email, 'it lives at the shared host'); await a.call('copies', { n: 3 });
  step = 'after a restart'; await a.close(); await a.start(); must((await a.inside()).copies === 3, 'after a restart it is still signed in');
  step = 'the same email again'; await b.start(); await b.type('gate-email', email); await b.type('gate-password', second); await b.press('Start', '.f-once form'); must(/already/.test(await b.wrong()) && await b.until('the other side', `[...document.querySelectorAll('.f-seg button')].at(-1).getAttribute('aria-pressed') === 'true'`), 'an email that has an account leads to signing in');
  step = 'a wrong password'; await b.press('Sign in', '.f-once form'); await wait(300); await b.until('an answer', `!/Making the keys/.test(document.body.innerText) && document.querySelector('.f-wrong')`, 60_000); must(/do not belong together/.test(await b.wrong()), 'a wrong password is told, and nothing opens');
  step = 'no connection'; appendFileSync(HOSTS, '\n127.0.0.1 identitytoolkit.googleapis.com firestore.googleapis.com securetoken.googleapis.com\n'); if (win) await wait(1500); await b.type('gate-password', first); await b.press('Sign in', '.f-once form'); must(/could not be reached/.test(await b.wrong()), 'no connection is told, and the password stays in the form'); writeFileSync(HOSTS, hosts); await wait(2500);
  step = 'a second clean device'; await b.press('Sign in', '.f-once form'); const s2 = await b.inside(); must(s2.copies === 3 && s2.host.kind === 'firebase' && s2.devices.length === 2, 'a second clean device gets in with only the email and the password, and the settings came along');
  step = 'a new password'; await b.call('changePassword', { old: first, password: second }); ok('the password was changed on the second device');
  step = 'signing out'; await b.ev(`location.hash = '#/account'`); await b.press('Sign out'); await b.press('Sign out', 'dialog, .modal, [role=dialog], [role=alertdialog]'); await b.until('the sign-in', `document.querySelector('#gate-password') && materialStorage`); must(!(await b.call('state')).signedIn, 'signing out leads back to the form'); await b.type('gate-email', email); await b.type('gate-password', first); await b.press('Sign in', '.f-once form'); await b.until('an answer', `document.querySelector('.f-wrong')`, 60_000); must(/do not belong together/.test(await b.wrong()), 'the old password is refused'); await b.type('gate-password', second); await b.press('Sign in', '.f-once form'); await b.inside(); ok('the new one works');
  step = 'a forgotten password'; const c = device('third'); try { await c.start(); await c.press('I have an account'); await c.press('I forgot it'); await c.type('gate-email', email); await c.type('gate-sheet', sheet); await c.type('gate-link', 'https://example.com/?mode=resetPassword&oobCode=made-up-code'); await c.type('gate-password', `${first} again`); await c.press('Set it', '.f-once form'); must(/link from the email does not work/.test(await c.wrong()), 'the form for a forgotten password asks for the link from the mail, and a made-up link is refused'); } finally { await c.close(); }
} catch (e) { bad = 1; console.error(`NOT OK  ${step}: ${e.message}`); }
finally {
  writeFileSync(HOSTS, hosts); await wait(1500); await a.close().catch(() => {}); await b.close().catch(() => {});
  const host = firebaseHost({ apiKey: process.env.FIREBASE_API_KEY, projectId: process.env.FIREBASE_PROJECT_ID }); let gone = false, there = false;
  for (const p of [second, first]) try { const r = await signIn(host, { email, password: p }); there = true; await host.remove(r.session, { proof: passwordKeys(p, r.record.kdf ?? newKdf(saltFor(email))).proof }); gone = true; break; } catch (e) { if (e.code !== 'wrong') console.error(`    ${e.message}`); }
  if (gone) await signIn(host, { email, password: second }).then(() => { bad = 1; console.error('NOT OK  the account is still there'); }, (e) => (e.code === 'wrong' ? ok('the throwaway account was deleted again') : console.error(e.message))); else if (there || !bad) { bad = 1; console.error(`NOT OK  the throwaway account could not be deleted: ${email}`); }
}
process.exit(bad);
