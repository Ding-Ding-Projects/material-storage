// Tries a built app the way a person would: opens it with a throwaway profile, makes an account on this
// device, puts a file and a folder in, exports them, closes the app, opens it again and reads the file.
// A package that opens to an empty window, or that lost a part on the way, fails here.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const exe = resolve(process.argv[2]), dir = mkdtempSync(join(tmpdir(), 'ms-start-')), wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const src = join(dir, 'src'), out = join(dir, 'out'); mkdirSync(join(src, 'Folder'), { recursive: true }); mkdirSync(out); const big = Buffer.alloc(5_000_000).map((_, i) => (i * 2654435761) >>> 24); writeFileSync(join(src, 'Folder', 'big.bin'), big); writeFileSync(join(src, 'Folder', '早晨.txt'), 'good morning');
let app, log = '', ended, port = 9335; // a new one for each start, because the last one can stay taken for a moment
function start() { ended = undefined; port++; app = spawn(exe, [`--remote-debugging-port=${port}`, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, MS_PROFILE: join(dir, 'profile') }, stdio: ['ignore', 'pipe', 'pipe'] }); for (const s of [app.stdout, app.stderr]) s.on('data', (d) => { log += d; }); const mine = app; app.on('exit', (c) => { if (mine === app) ended = c ?? 'signal'; }); }
async function ev(code) {
  const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page' && x.url.startsWith('app://ui')); if (!page) throw new Error('No window yet.');
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('No answer.')); });
  try { const a = new Promise((r) => { ws.onmessage = (e) => r(JSON.parse(e.data)); }); ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { returnByValue: true, awaitPromise: true, expression: code } })); const r = (await a).result; if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'It failed.'); return r.result.value; } finally { ws.close(); }
}
async function until(what, code, ms = 60_000) { let last; for (const end = Date.now() + ms; Date.now() < end && ended === undefined;) { try { const v = await ev(code); if (v) return v; last = v; } catch (e) { last = e.message; } await wait(400); } throw new Error(`${what} ${ended === undefined ? 'did not happen' : `did not happen, the app ended with ${ended}`}. Last: ${last}`); }
const call = async (op, o = {}) => { const r = JSON.parse(await ev(`materialStorage.storage.call(${JSON.stringify(op)}, ${JSON.stringify(o)}).then((r) => JSON.stringify(r.value instanceof Uint8Array ? { value: new TextDecoder().decode(r.value) } : r))`)); if (r.failed) throw new Error(`${op}: ${r.failed.message}`); return r.value; };
const done = async (id) => { for (let i = 0; i < 200; i++) { const w = (await call('work')).find((x) => x.id === id); if (w?.state === 'done') return w; if (w?.ended) throw new Error(`${w.title}: ${w.error}`); await wait(150); } throw new Error('It took too long.'); };
const close = async () => { const over = new Promise((r) => { if (ended !== undefined) r(); app.once('exit', r); }); await Promise.race([ev('materialStorage.window.close()').catch(() => {}), wait(3000)]); await Promise.race([over, wait(15_000)]); if (ended === undefined) { app.kill(); await wait(1000); } };
try {
  start(); console.log('The app opened:', await until('The sign-in screen', `document.querySelector('.f-once') && document.body.innerText.length > 100 && document.title`));
  await call('create', { email: 'check@example.org', password: 'a throwaway pass 5', host: { kind: 'device' } }); const b = await call('bring', { from: { paths: [join(src, 'Folder')] } }); await done(b.work); console.log('A folder went in:', b.count, 'files');
  const top = (await call('list')).items[0]; await until('The window', `document.querySelector('.rail-list') || /key/i.test(document.body.innerText)`);
  for (const format of ['zip', '7z', 'tar.zst']) { const w = await call('send', { ids: [top.id], format, to: { dir: out } }); await done(w.work ?? w); } console.log('Exported:', readdirSync(out).join(', ')); if (readdirSync(out).length !== 3) throw new Error('An export is missing.');
  await close(); start(); await until('The second start', `materialStorage?.storage.call('state').then((r) => r.value?.signedIn)`);
  if ((await call('state')).locked) await call('unlock', { password: 'a throwaway pass 5' });
  const l = (await call('list', { id: top.id })).items, t = l.find((x) => x.name === '早晨.txt'); if ((await call('read', { id: t.id })) !== 'good morning') throw new Error('The text came back changed.');
  const w = await call('send', { ids: [top.id], format: 'plain', to: { dir: join(out, 'again') } }); await done(w.work ?? w); if (!readFileSync(join(out, 'again', 'Folder', 'big.bin')).equals(big)) throw new Error('The large file came back changed.'); console.log('After a restart everything came back the same.');
  console.log('Drive:', JSON.stringify(await call('drive.state')));
  if (process.argv.includes('--drive')) { const at = (await call('drive.on')).at; const root = process.platform === 'win32' ? `${at}\\` : at; console.log('On the drive:', readdirSync(root).join(', ')); writeFileSync(join(root, 'from-a-program.txt'), 'saved on the drive'); await wait(4000); const x = (await call('list')).items.find((i) => i.name === 'from-a-program.txt'); if ((await call('read', { id: x.id })) !== 'saved on the drive') throw new Error('The drive did not save.'); if (!readFileSync(join(root, 'Folder', 'big.bin')).equals(big)) throw new Error('The drive gave something else.'); await call('drive.off'); console.log('The drive reads and writes.'); }
  await close(); process.exit(0);
} catch (e) { console.error(`${e.message}\n${log.slice(-3000)}`); app?.kill(); await wait(500); process.exit(1); }
