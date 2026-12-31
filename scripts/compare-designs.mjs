// Opens the screen that follows each design in the running app, and fails when one of the parts they share is not
// there. With a folder it also puts every design beside its screen, as one page to look through.
//   npm run build && npm run prepare-ui -w desktop && xvfb-run -a -s "-screen 0 1500x1200x24" node scripts/compare-designs.mjs [folder] [design ...]
// The visitor's pages are compared by share/test/browsers.mjs, and the extension by scripts/extension-check.mjs.
import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { missing, parity, SHOWN } from './parity.mjs';

const root = fileURLToPath(new URL('..', import.meta.url)), [out, ...only] = process.argv.slice(2), wait = (ms) => new Promise((r) => { setTimeout(r, ms); }), SETTINGS = 'material-storage.settings.v1', dump = process.env.DUMP;
const boards = Object.entries(parity()).filter(([k, b]) => b.by === 'app' && (!only.length || only.includes(k))); if (out) mkdirSync(out, { recursive: true });
// What the screens need beside the app: a site with files, and a stand-in for Ollama.
const site = createServer(async (q, r) => { const from = Number(/bytes=(\d+)-/.exec(q.headers.range ?? '')?.[1] ?? 0), n = q.url === '/Poster.png' ? 42_000 : 2_400_000_000; r.setMaxListeners(0); r.writeHead(206, { 'content-range': `bytes ${from}-${n - 1}/${n}`, 'content-length': n - from, etag: '"1"' }); const b = Buffer.alloc(65_536, 7); for (let i = from; i < n; i += b.length) { if (r.destroyed) return; if (!r.write(b.subarray(0, Math.min(b.length, n - i)))) await new Promise((ok) => { r.once('drain', ok); r.once('close', ok); }); if (n > 1e6) await wait(20); } r.end(); });
const ollama = createServer(async (q, r) => { const j = (x) => r.end(JSON.stringify(x)); for await (const _ of q); if (q.url === '/api/version') return j({ version: '0.14.2' }); if (q.url === '/api/tags') return j({ models: [['qwen3:4b', 2.5e9], ['gemma3:4b', 3.3e9]].map(([name, size]) => ({ name, size, details: { parameter_size: '4B' } })) }); if (q.url === '/api/ps') return j({ models: [] }); if (q.url === '/api/chat') { r.write(`${JSON.stringify({ message: { content: 'Start with what likes a cool, bright place: pea shoots.' } })}\n`); return r.end(`${JSON.stringify({ done: true, eval_count: 12, eval_duration: 1e9 })}\n`); } return j({}); });
const listen = (s) => new Promise((r) => { s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${s.address().port}`)); }), files = await listen(site), model = await listen(ollama);
const work = mkdtempSync(join(tmpdir(), 'ms-designs-')), port = 9600 + Math.floor(Math.random() * 90), app = spawn(createRequire(join(root, 'package.json'))('electron'), ['--no-sandbox', `--remote-debugging-port=${port}`, '.'], { cwd: join(root, 'desktop'), stdio: 'ignore', env: { ...process.env, MS_PROFILE: join(work, 'profile'), OLLAMA_URL: model, OLLAMA_HOST: model } });
async function connect(at, tries = 160) {
  let t; for (let i = 0; i < tries && !t; i++) { t = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((x) => x.type === 'page' && x.url.startsWith(at)), () => undefined); if (!t) await wait(250); } if (!t) throw new Error(`${at} did not open.`);
  const ws = new WebSocket(t.webSocketDebuggerUrl), waiting = new Map(); let n = 0; await new Promise((r) => { ws.onopen = r; }); ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  return { send, js: async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? expression); return r.result.result.value; } };
}
const bad = []; let done = 0;
try {
  const { send, js } = await connect('app://ui'); await wait(1500);
  const call = async (op, o = {}) => { const r = JSON.parse(await js(`materialStorage.storage.call(${JSON.stringify(op)}, ${JSON.stringify(o)}).then((r) => JSON.stringify(r))`)); if (r.failed) throw new Error(`${op}: ${r.failed.message}`); return r.value; };
  let made = false, look = '{}'; const set = async (o) => { const s = { onboarded: true, tourDone: true, reducedMotion: 'on', look: 'modern', theme: 'light', language: 'en', ...o }; if (JSON.stringify(s) === look) return; look = JSON.stringify(s); if (made) await call('settings', { ...JSON.parse(await js(`localStorage.getItem('${SETTINGS}') || '{}'`)), ...s }); await js(`localStorage.setItem('${SETTINGS}', JSON.stringify({ ...JSON.parse(localStorage.getItem('${SETTINGS}') || '{}'), ...${look} })); setTimeout(() => location.reload(), 30); 1`); await wait(2600); };
  const press = async (name) => { const at = `[...document.querySelectorAll('button, a, summary, [role=menuitem], md-filled-button, md-filled-tonal-button, md-text-button, md-outlined-button, md-icon-button')].filter((e) => e.checkVisibility() && [e.getAttribute('aria-label') ?? '', e.textContent.trim()].some((x) => x === ${JSON.stringify(name)} || x.endsWith(${JSON.stringify(name)}) || x.startsWith(${JSON.stringify(name)}))).at(-1)`; for (let i = 0; i < 20; i++) { if (await js(`!!${at}`)) break; await wait(200); } if (!(await js(`!!${at}`))) throw new Error(`nothing named ${name} to press`); await js(`${at}.click(); 1`); await wait(700); };
  const steps = { press, wait: (ms) => wait(Number(ms)), hash: async (h) => { await js(`location.hash = '#/${h}'`); await wait(700); }, say: async (t) => { await js(`(() => { const e = document.querySelector('.o-say textarea'); e.value = ${JSON.stringify(t)}; e.dispatchEvent(new Event('input', { bubbles: true })); })()`); await press('Send'); await wait(1200); }, fill: async (x) => { const [id, v] = x.split('='); await js(`(() => { const e = document.querySelector('#${id}') ?? document.querySelector('[name="${id}"]'); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input', { bubbles: true })); })()`); await wait(300); }, menu: async (n) => { await js(`(() => { const e = [...document.querySelectorAll('.f-tile, .f-row, [data-id]')].find((x) => x.textContent.includes(${JSON.stringify(n)})); const r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 20 })); })()`); await wait(500); }, pick: async (n) => { await js(`(() => { const e = [...document.querySelectorAll('.f-tile, .f-row, [data-id]')].find((x) => x.textContent.includes(${JSON.stringify(n)})); e.click(); })()`); await wait(600); } };
  async function prepare() {
    const pick = async (n) => (await call('everything')).items.find((x) => x.name === n)?.id; await call('create', { email: 'sam@example.org', password: 'a throwaway pass 5', host: { kind: 'device' } }); made = true;
    const h = (await call('folder', { name: 'Holidays' })).id; for (const n of ['Japan 2026', 'Family', 'Tickets', 'Maps']) await call('folder', { parent: h, name: n }); for (const n of ['Budget', 'Recipes']) await call('folder', { name: n });
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAE0lEQVR4nGNkaPjPgA0wYRUdtBIAO/8Bn565mEEAAAAASUVORK5CYII='; for (const [parent, name] of [[h, 'Lake at dawn.png'], [h, 'Train window.png'], ['root', 'Poster.png']]) await js(`materialStorage.storage.call('write', { parent: ${JSON.stringify(parent)}, name: ${JSON.stringify(name)}, data: Uint8Array.from(atob('${png}'), (c) => c.charCodeAt(0)), text: 'x' }).then(() => 1)`);
    await call('write', { parent: h, name: 'Packing list.md', text: '# Packing list\n\n- Passport\n' }); await call('mark', { ids: [h], field: 'star', value: true });
    const key = `${'A'.repeat(43)}=`; await call('vpn.add', { files: [{ name: 'z.conf', as: 'Zurich', text: `[Interface]\nPrivateKey = ${key}\nAddress = 10.5.0.2/16\nDNS = 10.5.0.1\n[Peer]\nPublicKey = ${key}\nAllowedIPs = 0.0.0.0/0\nEndpoint = 127.0.0.1:9\n` }] });
    await call('web.start', { url: `${files}/Poster.png` }); for (const n of ['Lecture 4.mp4', 'Dataset.zip', 'Manual.pdf']) await call('web.start', { url: `${files}/${encodeURIComponent(n)}`, size: 18e6 }); return { HOLIDAYS: h, LAKE: await pick('Lake at dawn.png') };
  }
  let ids = {}, stage = '';
  for (const [k, b] of [...boards].sort((x, y) => ['gate', 'sheet', undefined, 'locked'].indexOf(x[1].stage) - ['gate', 'sheet', undefined, 'locked'].indexOf(y[1].stage) || String(x[1].look).localeCompare(String(y[1].look)))) {
    try {
      if (!b.stage && !made) { ids = await prepare(); await wait(1200); await js(`[...document.querySelectorAll('.f-gate button, .f-gate md-text-button, .f-gate md-filled-button')].at(-1)?.click(); 1`); await wait(500); await js(`[...document.querySelectorAll('[role=alertdialog] button, [role=dialog] .actions button')].at(-1)?.click(); 1`); }
      if (b.stage === 'locked' && stage !== 'locked') { if (!made) ids = await prepare(); await call('lock'); await wait(900); } stage = b.stage ?? '';
      await set(b.look ?? {}); await send('Emulation.setDeviceMetricsOverride', { width: b.width, height: b.height, deviceScaleFactor: 1, mobile: b.width < 500 }); if (b.width < 500) await js(`(document.getElementById('as-phone') ?? document.head.appendChild(Object.assign(document.createElement('style'), { id: 'as-phone' }))).textContent = '.window-controls { display: none !important }'; 1`);
      let page = { send, js }; const fill = (s) => s.replace(/\b(HOLIDAYS|LAKE)\b/g, (m) => ids[m]).replace('SITE', files);
      if (b.window) { await js(`materialStorage.links.open('${files}/Lecture%204.mp4'); 1`); page = await connect('app://handoff', 40); await wait(900); if (b.window === 'done') { await page.js(`document.querySelector('.x').click(); 1`).catch(() => {}); await call('web.start', { url: `${files}/Poster.png` }); await wait(2500); page = await connect('app://handoff', 40); await wait(700); } }
      else if (b.screen) { await js(`location.hash = '#/${fill(b.screen)}'`); await wait(1300); }
      for (const s of b.steps ?? []) { const [, what, text] = /^(\w+):(.*)$/s.exec(fill(s)); await steps[what](text); }
      const text = await page.js(SHOWN); if (dump) console.log(`\n${k} ${Math.round(performance.now() / 1000)}s: ${text.slice(0, Number(dump) || 1500)}`);
      const lost = missing(k, text); if (lost.length) bad.push(`${k}: the screen does not show ${lost.map((x) => `"${x}"`).join(', ')}`); done++;
      if (out) { writeFileSync(join(out, `${k}.png`), Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); copyFileSync(join(root, 'design', 'boards', `${k}.dc.html`), join(out, `${k}.dc.html`)); }
      if (b.window) await page.js(`document.querySelector('.x').click(); 1`).catch(() => {}); else { for (let i = 0; i < 3; i++) await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); document.querySelector('.sheet-close')?.click(); 1`); await wait(300); }
    } catch (e) { bad.push(`${k}: ${e.message}`); if (out) writeFileSync(join(out, `${k}.png`), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); }
  }
} finally { app.kill('SIGKILL'); for (const s of [site, ollama]) { s.closeAllConnections(); s.close(); } await wait(500); for (let i = 0; i < 20; i++) try { rmSync(work, { recursive: true, force: true }); break; } catch { await wait(300); } }
console.log(`${done} of ${boards.length} designs beside their screens. ${bad.length ? '' : 'Every shared part is there.'}`); for (const b of bad) console.log(`- ${b}`);
process.exit(bad.length ? 1 : 0);
