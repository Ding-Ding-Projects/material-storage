// Takes the pictures in docs/pictures from the running app, with made-up files in a throwaway account.
//   npm run build && npm run prepare-ui -w desktop && xvfb-run -a -s "-screen 0 1500x1000x24" node scripts/take-pictures.mjs
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)), out = join(root, 'docs/pictures'), work = mkdtempSync(join(tmpdir(), 'ms-pictures-')), port = 9700 + Math.floor(Math.random() * 90), wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(out, { recursive: true });
const app = spawn(createRequire(join(root, 'package.json'))('electron'), ['--no-sandbox', `--remote-debugging-port=${port}`, '.'], { cwd: join(root, 'desktop'), stdio: 'ignore', env: { ...process.env, MS_PROFILE: join(work, 'profile') } });
try {
  let page; for (let i = 0; i < 120 && !page; i++) { page = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((x) => x.type === 'page' && x.url.startsWith('app://ui')), () => undefined); if (!page) await wait(250); }
  if (!page) throw new Error('The app did not open.');
  const ws = new WebSocket(page.webSocketDebuggerUrl), waiting = new Map(); let n = 0; await new Promise((r) => { ws.onopen = r; }); ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result.result.value; };
  const call = async (op, o = {}) => { const r = JSON.parse(await js(`materialStorage.storage.call(${JSON.stringify(op)}, ${JSON.stringify(o)}).then((r) => JSON.stringify(r))`)); if (r.failed) throw new Error(`${op}: ${r.failed.message}`); return r.value; };
  const look = async (o) => { if (made) await call('settings', { ...JSON.parse(await js(`localStorage.getItem('material-storage.settings.v1') || '{}'`)), ...o }); await js(`localStorage.setItem('material-storage.settings.v1', JSON.stringify({ ...JSON.parse(localStorage.getItem('material-storage.settings.v1') || '{}'), onboarded: true, tourDone: true, reducedMotion: 'on', theme: 'light', language: 'en', look: 'modern', ...${JSON.stringify(o)} })); setTimeout(() => location.reload(), 0)`); await wait(2600); await js(`document.querySelectorAll('.dimsum, .dim-sum, [class*=dimsum]').forEach((e) => e.remove())`); };
  // The account keeps the settings too, and its copy wins at the start.
  let made = false;
  const shot = async (name, hash, width = 1360, height = 850) => { await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }); await js(`(document.getElementById('as-phone') ?? document.head.appendChild(Object.assign(document.createElement('style'), { id: 'as-phone' }))).textContent = innerWidth < 500 ? '.window-controls { display: none !important; }' : ''; location.hash = '#/${hash}'`); await wait(1400); const r = await send('Page.captureScreenshot', { format: 'webp', quality: 82 }); writeFileSync(join(out, `${name}.webp`), Buffer.from(r.result.data, 'base64')); };
  await wait(1200); await look({});
  await call('create', { email: 'you@example.org', password: 'a throwaway pass 5', host: { kind: 'device' } }); made = true;
  // Pictures are painted here, so no picture of anyone is needed.
  const painted = join(work, 'Photos'); mkdirSync(painted);
  for (const [i, [name, a, b]] of [['Harbour at dusk', '#1b2a6b', '#f08a5d'], ['Peak path', '#2d6a4f', '#d8f3dc'], ['Tram stop', '#9d0208', '#ffba08'], ['Morning ferry', '#0077b6', '#caf0f8'], ['Night market', '#3c096c', '#ff9e00'], ['Rooftops', '#6c757d', '#ffd6a5']].entries()) writeFileSync(join(painted, `${name}.jpg`), Buffer.from((await js(`(() => { const c = document.createElement('canvas'); c.width = 960; c.height = 640; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 640); g.addColorStop(0, '${a}'); g.addColorStop(1, '${b}'); x.fillStyle = g; x.fillRect(0, 0, 960, 640); x.fillStyle = '#ffffff66'; x.beginPath(); x.arc(${200 + i * 110}, ${170 + (i % 3) * 50}, 60, 0, 7); x.fill(); x.fillStyle = '#00000055'; for (let k = 0; k < 9; k++) { const h = 90 + ((k * 73 + ${i} * 41) % 190); x.fillRect(k * 110 - 20, 640 - h, 86, h); } return c.toDataURL('image/jpeg', 0.85).split(',')[1]; })()`)), 'base64'));
  await call('bring', { from: { paths: [painted] } }); for (const name of ['Rent and bills', 'Recipes', 'Work', 'Trip to Kyoto']) await call('folder', { name });
  const text = async (name, t) => (await call('write', { parent: 'root', name, text: t })).id; const star = await text('Packing list.md', '# Packing list\n\n- Passport\n- Rail pass\n- Umbrella\n- Charger\n'); await text('Budget 2027.csv', 'Month,Rent,Food\nJanuary,900,310\nFebruary,900,295\nMarch,900,330\n'); await text('hello.py', 'def hello(name):\n    print(f"Hello, {name}!")\n\nhello("world")\n'); await call('mark', { ids: [star], field: 'star', value: true });
  for (const p of painted ? ['Harbour at dusk', 'Tram stop'] : []) { const f = (await call('everything')).items.find((x) => x.name === `${p}.jpg`); if (f) await call('copy', { ids: [f.id], parent: 'root' }); }
  await look({}); await js(`[...document.querySelectorAll('.f-gate button, .f-gate md-text-button, .f-gate md-filled-button')].at(-1)?.click()`); await wait(500); await js(`[...document.querySelectorAll('[role=alertdialog] button, [role=dialog] .actions button, [role=dialog] md-filled-button')].at(-1)?.click()`); await wait(500);
  await shot('home', 'home'); await shot('files', 'files'); await shot('places', 'places'); await shot('drives', 'drives'); await shot('photos', 'photos');
  await shot('phone-files', 'files', 390, 800); await look({ theme: 'dark' }); await shot('files-dark', 'files'); await shot('phone-dark', 'home', 390, 800); await look({ language: 'yue' }); await shot('files-cantonese', 'files'); await look({ look: 'plain' }); await shot('files-plain', 'files');
  console.log(readdirSync(out).join(', '));
} finally { app.kill('SIGKILL'); await wait(500); try { rmSync(work, { recursive: true, force: true }); } catch { /* still writing */ } }
process.exit(0);
