// The Proxmox manager in the web version: a real browser window signs in at a real host, which hands everything on to a
// pretend Proxmox server. Looks at the machines, a picture console and a text console, and that nothing was stopped.
//   xvfb-run -a -s "-screen 0 1500x1000x24" node scripts/proxmox-web-check.mjs [folder for pictures]
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nodePlatform } from '../core/src/platform/node.js';
import { pinnedHost } from '../core/src/platform/pinned-host.js';
import { createStorage } from '../core/src/storage.js';
import { startStandIn } from '../core/test/proxmox/stand-in.mjs';
import { hasServer, startServer } from '../core/test/ssh/server.mjs';
import { createHost } from '../host/src/server.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), shots = process.argv[2], wait = (ms) => new Promise((r) => setTimeout(r, ms)), work = mkdtempSync(join(tmpdir(), 'ms-pve-web-')), s = await startStandIn({ slow: 50 }), host = await createHost({ dir: join(work, 'host'), web: join(root, 'ui/dist') }), at = await host.listen(0, '127.0.0.1'), base = `http://127.0.0.1:${at.port}`;
const who = { email: 'check@example.org', password: 'a throwaway pass 5', host: { kind: 'own', base } }, secret = { put: async (t) => t, get: async (t) => t }; if (shots) mkdirSync(shots, { recursive: true });
// The owner makes the account and puts the server on the list from another device. The browser only signs in.
let token; const seen = (input, o) => { const a = new Headers(o?.headers).get('authorization'); if (a && String(input).startsWith(base)) token = a.slice(7); return fetch(input, o); }, device = await createStorage({ ...nodePlatform({ dir: join(work, 'device'), secret, name: 'Check' }), fetch: seen });
await device.call('create', who); await device.call('sync'); const way = pinnedHost({ session: () => ({ base, token }) }); await way.allow({ host: '127.0.0.1', port: s.port });
const c = await device.call('pve.look', { address: `127.0.0.1:${s.port}` }), to = { host: c.host, port: c.port, pin: c.pin }, { session } = await device.call('pve.sign', { ...to, user: 'root@pam', password: 'correct horse' }), { id } = await device.call('pve.add', { session, name: 'Home cluster', rights: 'all' });
const box = hasServer ? await startServer() : undefined; let boxId; if (box) { const k = await device.call('ssh.key.make', { name: 'Mine' }); box.allow(k.public); await device.call('ssh.known.add', { text: `[127.0.0.1]:${box.port} ${box.public('ed25519')}\n` }); ({ id: boxId } = await device.call('ssh.save', { host: { name: 'garden-pi', host: '127.0.0.1', port: box.port, user: box.user, keys: [k.id] } })); await device.call('sync'); } await device.close();
writeFileSync(join(work, 'main.cjs'), `const { app, BrowserWindow } = require('electron'); app.setPath('userData', ${JSON.stringify(join(work, 'profile'))}); app.whenReady().then(() => new BrowserWindow({ width: 1400, height: 950 }).loadURL(${JSON.stringify(base)}));`);
const port = 9750 + Math.floor(Math.random() * 40), app = spawn(createRequire(join(root, 'package.json'))('electron'), ['--no-sandbox', `--remote-debugging-port=${port}`, join(work, 'main.cjs')], { stdio: 'ignore' }), wrong = [];
try {
  let page; for (let i = 0; i < 80 && !page; i++) { page = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((x) => x.type === 'page' && x.url.startsWith(base)), () => undefined); if (!page) await wait(250); } if (!page) throw new Error('The window did not open.');
  const ws = new WebSocket(page.webSocketDebuggerUrl), waiting = new Map(); let n = 0; await new Promise((r) => { ws.onopen = r; }); ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && !/build\.json/.test(m.params.entry.url ?? '')) wrong.push(`${m.params.entry.text} ${m.params.entry.url ?? ''}`); if (m.method === 'Runtime.exceptionThrown') wrong.push(m.params.exceptionDetails.exception?.description ?? 'an error'); waiting.get(m.id)?.(m); waiting.delete(m.id); };
  const send = (method, params = {}) => new Promise((r) => { const k = ++n; waiting.set(k, r); ws.send(JSON.stringify({ id: k, method, params })); }), js = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result.result.value; };
  const until = async (what, f) => { for (let i = 0; i < 100; i++) { if (await js(f)) return; await wait(100); } await picture('stuck'); throw new Error(`${what} never came. The page says: ${(await js('document.body.innerText')).replace(/\s+/g, ' ').slice(0, 500)}`); }, picture = async (name) => { if (shots) writeFileSync(join(shots, `${name}.png`), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); };
  await js(`localStorage.setItem('material-storage.settings.v1', JSON.stringify({ onboarded: true, tourDone: true, reducedMotion: 'on', language: 'en' })); location.reload()`).catch(() => {}); await wait(1500); await send('Log.enable'); await send('Runtime.enable'); await picture('first');
  const say = (sel, v) => js(`(() => { const f = document.querySelector(${JSON.stringify(sel)}); f.value = ${JSON.stringify(v)}; for (const t of ['input', 'change']) f.dispatchEvent(new Event(t, { bubbles: true })); })()`), press = (w) => js(`(() => { const b = [...document.querySelectorAll('md-filled-button, md-filled-tonal-button, md-outlined-button, md-text-button, button, a')].find((x) => x.getClientRects().length && new RegExp(${JSON.stringify(w)}).test(x.textContent.trim())); b?.click(); return !!b; })()`);
  await say('#gate-email', who.email); await say('#gate-password', who.password); await wait(100); if (!(await press('^Sign in$'))) throw new Error('There is no button to sign in.');
  await until('The app after signing in', `!document.querySelector('#gate-password')`); await wait(800); await press('Skip setup'); await js(`location.hash = '#/tools/proxmox/${id}'`);
  await until('The list of machines', `/desk-win/.test(document.querySelector('.pv-main')?.textContent ?? '')`); await picture('machines');
  await js(`location.hash = '#/tools/proxmox/${id}/vm/102/screen'`); await until('The text console', `/login/.test(document.querySelector('.pv-stage')?.textContent ?? '')`); await picture('text');
  await js(`location.hash = '#/tools/proxmox/${id}/vm/100/screen'`); await until('The picture of the screen', `!!document.querySelector('.pv-stage[data-state=on] canvas')`); await wait(300); await picture('screen');
  // The same host carries SSH, once its owner let it.
  if (box) { await js(`location.hash = '#/tools/ssh/files/${boxId}/${encodeURIComponent(box.dir)}'`); await until('The question whether the host may', `!!document.querySelector('#ssh-allow')`); await picture('allow'); await js(`document.querySelector('#ssh-allow').click()`); await until('The files of the server', `/host-ed25519/.test(document.querySelector('.ssh')?.textContent ?? '')`); await picture('files'); }
} finally { box?.close(); app.kill(); await host.close(); await s.close(); await wait(400); for (let i = 0; i < 10; i++) try { rmSync(work, { recursive: true, force: true }); break; } catch { await wait(300); } }
for (const w of wrong) console.log(w); console.log(`The web version: ${wrong.length} things went wrong.`); process.exit(wrong.length ? 1 : 0);
