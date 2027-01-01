// Takes the pictures in docs/pictures from the running app, with made-up files in a throwaway account.
//   npm run build && npm run prepare-ui -w desktop && xvfb-run -a -s "-screen 0 1500x1000x24" node scripts/take-pictures.mjs
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const work0 = mkdtempSync(join(tmpdir(), 'ms-look-')), root = fileURLToPath(new URL('..', import.meta.url)), out = join(work0, 'out'), work = mkdtempSync(join(tmpdir(), 'ms-pictures-')), port = 9700 + Math.floor(Math.random() * 90), wait = (ms) => new Promise((r) => setTimeout(r, ms));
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

  const folder = join(work, 'place'), add = (name, color, icon, use = 'share') => call('drives.add', { name, color, icon, use }); mkdirSync(folder);
  const fill = async (n) => { for (let i = 0; i < n; i++) await call('write', { parent: 'root', name: `File ${i + 1}.txt`, text: `text ${i} `.repeat(4000) }); };
  await call('place.folder', { dir: folder }); await fill(4); const ids = {}; for (const [n, c, i, k] of [['Photos', 'pink', 'image', 5], ['Work', 'amber', 'work', 3], ['House papers', 'teal', 'home', 2], ['Music', 'purple', 'headphones', 2], ['School', 'green', 'school', 1], ['Game saves', 'red', 'game', 1]]) { ids[n] = (await add(n, c, i, n === 'Work' ? 'own' : 'share')).id; await fill(k); } const aside = (await add('Archive 2019 with a rather long name', 'blue', 'box')).id; await call('sync', { all: true }); await call('drives.aside', { id: aside, on: true }); await call('drives.show', { id: 'first' });
  const keepSheet = async () => { await js(`[...document.querySelectorAll('.f-gate button, .f-gate md-text-button, .f-gate md-filled-button')].at(-1)?.click()`); await wait(500); await js(`[...document.querySelectorAll('[role=alertdialog] button, [role=dialog] .actions button, [role=dialog] md-filled-button')].at(-1)?.click()`); await wait(500); };
  const press = async (sel, words = '') => { await js(`[...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => e.checkVisibility()).find((e) => (e.getAttribute('aria-label') || e.textContent).includes(${JSON.stringify(words)}))?.click()`); await wait(700); };
  await look({}); await keepSheet(); await shot('drives', 'drives'); await press('.f-who'); await shot('switch', 'drives'); await press('md-icon-button', 'Close');
  await press('.title-bar ~ * md-filled-button, md-filled-button', 'Add a drive'); await shot('add', 'drives', 1360, 980); await js(`document.querySelector('.scrim .sheet-close')?.click()`); await wait(400);
  await shot('one', `drives/${ids.Work}`, 1360, 980); await shot('account', 'account', 1360, 1100); await js(`[...document.querySelectorAll('.f-cur')][0]?.click()`); await wait(500); await press('.f-pick', 'Photos'); await wait(1500); await shot('files-photos', 'files'); await shot('places-photos', 'places', 1360, 1100);
  await shot('drives', 'drives'); await js(`[...document.querySelectorAll('.f-dcard')].find((e) => e.textContent.includes('Game saves')).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 500, clientY: 500 }))`); await wait(500); await shot('menu', 'drives'); await press('[role=menuitem]', 'Remove for good'); await shot('remove', 'drives', 1360, 1000); await js(`document.querySelector('.scrim .sheet-close')?.click()`); await wait(400);
  await shot('phone-drives', 'drives', 390, 844); await press('.f-who'); await shot('phone-switch', 'drives', 390, 844); await press('md-icon-button', 'Close'); await press('md-filled-button', 'Add a drive'); await shot('phone-add', 'drives', 390, 844); await js(`document.querySelector('.scrim .sheet-close')?.click()`); await wait(300); await shot('phone-one', `drives/${ids.Photos}`, 390, 844); await shot('phone-files', 'files', 390, 844);
  await look({ theme: 'dark' }); await shot('dark-drives', 'drives'); await shot('dark-files', 'files'); await look({ language: 'yue' }); await shot('yue-drives', 'drives'); await look({ look: 'plain' }); await shot('plain-drives', 'drives'); await press('.f-who'); await shot('plain-switch', 'drives');
  const { execFileSync } = await import('node:child_process'), { readFileSync } = await import('node:fs');
  for (const f of readdirSync(out)) console.log(`PICTURE ${f.replace(/\.\w+$/, '')} ${readFileSync(join(out, f)).toString('base64')}`); console.log('done, pictures');
} finally { app.kill('SIGKILL'); await wait(500); try { rmSync(work, { recursive: true, force: true }); } catch { /* still writing */ } }
process.exit(0);
