// The browser's extension and the app together, for real: a Chromium with the extension begins a download, the
// system hands it to the app, the app asks, the file comes in locked, and the small window says that it is there.
//   node scripts/extension-check.mjs <browser>   on Linux, with a display and xdg-utils
import { missing } from './parity.mjs';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); }), room = mkdtempSync(join(tmpdir(), 'ms-ext-')), root = resolve('.'), shots = process.env.SHOTS; let bad = 0; const started = [];
const step = async (what, f) => { try { const r = await f(); console.log(`ok   ${what}${typeof r === 'string' ? ` (${r})` : ''}`); return r ?? true; } catch (e) { bad++; console.log(`FAIL ${what}: ${e.message}`); return undefined; } };
const until = async (f, why, ms = 30_000) => { const end = Date.now() + ms; while (Date.now() < end) { const r = await f(); if (r) return r; await wait(250); } throw new Error(why); };
async function connect(port, match, ms) {
  const t = await until(async () => (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(3000) }).then((r) => r.json(), () => [])).find((x) => x.url.startsWith(match)), `nothing at ${match}`, ms), ws = new WebSocket(t.webSocketDebuggerUrl), waiting = new Map(); let n = 0;
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('it did not let the check in')); }); ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
  const send = (method, params = {}) => new Promise((ok, no) => { const id = ++n; waiting.set(id, ok); setTimeout(() => no(new Error(`no answer to ${method}`)), 25_000).unref(); ws.send(JSON.stringify({ id, method, params })); });
  return { send, js: async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.error || r.result.exceptionDetails) throw new Error(r.error?.message ?? r.result.exceptionDetails.exception?.description); return r.result.result.value; }, shot: async (name) => { if (!shots) return; mkdirSync(shots, { recursive: true }); const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(shots, `${name}.png`), Buffer.from(r.result.data, 'base64')); } };
}
// A made-up site: one file that is large enough to watch, and one that only a signed-in browser gets.
const FILE = randomBytes(24_000_000), site = createServer(async (q, r) => {
  const path = q.url.split('?')[0], from = Number(/bytes=(\d+)-/.exec(q.headers.range ?? '')?.[1] ?? 0), browser = !/Material-Storage/.test(q.headers['user-agent'] ?? '');
  if (path === '/') { r.writeHead(200, { 'content-type': 'text/html' }); return r.end('<title>A made-up site</title><h1>A made-up site</h1><a id="big" href="/get?key=1">Lecture</a> <a id="mine" href="/mine">Mine</a>'); }
  if (path === '/mine' && !browser) { r.writeHead(403); return r.end(); }
  const b = path === '/mine' ? FILE.subarray(0, 9000) : FILE; r.setMaxListeners(0); r.writeHead(q.headers.range ? 206 : 200, { ...(q.headers.range ? { 'content-range': `bytes ${from}-${b.length - 1}/${b.length}` } : {}), 'content-length': b.length - from, etag: '"1"', 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${path === '/mine' ? 'Statement.bin' : 'Lecture 4.bin'}"` });
  for (let i = from; i < b.length; i += 131_072) { if (r.destroyed) return; if (!r.write(b.subarray(i, i + 131_072))) await new Promise((ok) => { r.once('drain', ok); r.once('close', ok); }); await wait(12); } r.end();
});
await new Promise((r) => { site.listen(0, '127.0.0.1', r); }); const at = `http://127.0.0.1:${site.address().port}`;
try {
  // The system learns who answers the link, as the installed app tells it.
  const electron = join(root, 'node_modules', '.bin', 'electron'), profile = join(room, 'app'), run = join(room, 'open.sh'), apps = join(homedir(), '.local', 'share', 'applications'), env = { ...process.env, MS_PROFILE: profile };
  writeFileSync(run, `#!/bin/sh\nexport MS_PROFILE='${profile}'\nexec '${electron}' --no-sandbox '${join(root, 'desktop')}' "$@"\n`, { mode: 0o755 }); mkdirSync(apps, { recursive: true });
  writeFileSync(join(apps, 'material-storage-check.desktop'), `[Desktop Entry]\nType=Application\nName=Material Storage\nExec=${run} %u\nMimeType=x-scheme-handler/material-storage;\nNoDisplay=true\n`); execFileSync('xdg-mime', ['default', 'material-storage-check.desktop', 'x-scheme-handler/material-storage']);
  started.push(spawn(electron, ['--no-sandbox', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--remote-debugging-port=9461', join(root, 'desktop')], { env, stdio: 'ignore', detached: true }));
  const app = await connect(9461, 'app://ui', 90_000), call = (op, o = {}) => app.js(`materialStorage.storage.call(${JSON.stringify(op)}, ${JSON.stringify(o)}).then((r) => { if (r.failed) throw new Error(r.failed.message); return r.value; })`);
  await step('the app is open with made-up files', () => until(() => call('state').then(() => true, () => false), 'no answer').then(() => call('create', { email: 'a@b.co', password: 'made up for this check 7', host: { kind: 'device' } })).then(() => undefined));
  await app.js(`location.hash = '#/downloads'`);

  const browser = spawn(process.argv[2], [`--user-data-dir=${join(room, 'browser')}`, '--remote-debugging-port=9462', `--load-extension=${join(root, 'browser-extension')}`, '--disable-features=DisableLoadExtensionCommandLineSwitch', '--no-first-run', '--no-sandbox', '--lang=en-US', at], { stdio: ['ignore', 'ignore', 'pipe'], detached: true }); started.push(browser); let said = ''; browser.stderr.on('data', (d) => { said = (said + d).slice(-4000); });
  const id = [...createHash('sha256').update(join(root, 'browser-extension')).digest('hex').slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join(''), page = await connect(9462, at, 40_000);
  await step('the browser loads the extension', () => connect(9462, `chrome-extension://${id}/background.js`, 20_000).then(() => undefined, () => { throw new Error(said.slice(-600)); }));
  await fetch(`http://127.0.0.1:9462/json/new?chrome-extension://${id}/popup.html`, { method: 'PUT' }); const pop = await connect(9462, `chrome-extension://${id}/popup.html`); await until(() => pop.js(`!!document.querySelector('#take')?.textContent`), 'its window stays empty');
  await step('its menu is on links and pictures', () => pop.js(`Promise.all(['link', 'media'].map((i) => new Promise((ok, no) => chrome.contextMenus.update(i, {}, () => (chrome.runtime.lastError ? no(new Error(chrome.runtime.lastError.message)) : ok())))))`).then(() => undefined));
  await step('it is off until the person turns it on', async () => { if (await pop.js(`document.querySelector('#capture').checked`)) throw new Error('it was on'); await pop.js(`document.querySelector('#capture').click()`); await until(() => pop.js(`chrome.storage.local.get('capture').then((s) => s.capture)`), 'it was not kept'); });
  await pop.shot('extension'); const to = `http://127.0.0.1:9462/json/activate/${(await (await fetch('http://127.0.0.1:9462/json')).json()).find((x) => x.url.startsWith(at)).id}`; await fetch(to);

  // A real press of the mouse: a browser lets a page open another program only after one, once each time.
  const click = async (id) => { const { x, y } = await page.js(`(() => { const r = document.querySelector('${id}').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`); for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 }); };
  await click('#big');
  const ask = await step('the app asks before anything starts', async () => { const w = await connect(9461, 'app://handoff', 40_000); await until(() => w.js(`!!document.querySelector('button.main')`), 'the window stays empty'); const t = await w.js('document.body.innerText'); for (const x of ['Lecture 4.bin', '24 MB', '127.0.0.1']) if (!t.includes(x)) throw new Error(`${x} is not in: ${t}`); if ((await call('web.list')).length) throw new Error('it started by itself'); await w.shot('start'); return w; });
  if (!ask) throw new Error('nothing more can be checked without it');
  await step('the browser let go of it', () => until(() => pop.js(`chrome.downloads.search({}).then((l) => l.length === 0)`), 'the browser kept it').then(() => undefined));
  await ask.js(`document.querySelector('button.main').click()`);
  await step('the Downloads page shows it moving, and it can wait and go on', async () => {
    const w = await until(async () => (await call('work')).find((x) => x.kind === 'web' && x.done > 1e6), 'it does not move'); await until(() => app.js(`/Lecture 4\\.bin/.test(document.querySelector('.f-dls')?.innerText ?? '')`), 'the page does not show it'); const first = `[...document.querySelectorAll('.f-dls li')].find((x) => x.innerText.includes('Lecture 4.bin')).querySelector('md-icon-button, button').click()`; await app.js(first);
    const held = await until(async () => (await call('work')).find((x) => x.id === w.id && x.state === 'paused'), 'it did not pause'); await wait(1200); if ((await call('work')).find((x) => x.id === w.id).done !== held.done) throw new Error('it went on while it was paused'); await until(() => app.js(`/Paused at/.test(document.querySelector('.f-dls')?.innerText ?? '')`), 'the page does not say that it is paused'); await app.shot('downloading'); await app.js(first); return `paused at ${held.done} of ${held.total} bytes`;
  });
  await step('the small window says that it is there, and it is the same file', async () => {
    const r = await until(async () => (await call('web.list')).find((x) => x.name === 'Lecture 4.bin' && x.state === 'done'), 'it did not come', 60_000).catch(async (e) => { throw new Error(`${e.message}: ${JSON.stringify([await call('work'), await call('web.list')])}`); }), w = await until(() => connect(9461, 'app://handoff', 1000).catch(() => null), 'no window'); await until(() => w.js(`/Lecture 4\\.bin is here/.test(document.body.innerText)`), 'it says something else'); await w.shot('done');
    const got = await app.js(`materialStorage.storage.call('read', { id: ${JSON.stringify(r.item)} }).then((x) => crypto.subtle.digest('SHA-256', x.value)).then((h) => [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join(''))`); if (got !== createHash('sha256').update(FILE).digest('hex')) throw new Error('the bytes differ'); await w.js(`document.querySelector('.x').click()`).catch(() => {});
  });
  await step('no piece of it lies open on the disk', () => { for (const x of readdirSync(profile, { recursive: true, withFileTypes: true })) if (x.isFile()) { let b; try { b = readFileSync(join(x.parentPath ?? x.path, x.name)); } catch { continue; } if (b.includes(FILE.subarray(1000, 1064)) || b.includes(FILE.subarray(12_000_000, 12_000_064))) throw new Error(x.name); } });
  await step('a site that wants a sign-in is told apart, and the browser gets its download back', async () => {
    await fetch(to); await click('#mine'); const w = await connect(9461, 'app://handoff', 40_000); await until(() => w.js(`document.querySelector('button.main')?.textContent === 'Start'`), 'it does not ask'); await w.js(`document.querySelector('button.main').click()`); const r = await until(async () => (await call('web.list')).find((x) => x.name === 'Statement.bin' && x.state === 'failed'), 'it does not say so'); if (r.code !== 'signin') throw new Error(r.error);
    await pop.js('location.reload()'); await wait(1500); const again = await connect(9462, `chrome-extension://${id}/popup.html`); await until(() => again.js(`!!document.querySelector('#list button')`), 'nothing to give back'); await again.shot('given'); { const m = missing('Extension', await again.js(`document.body.innerText.replace(/\\s+/g, ' ')`)); if (m.length) throw new Error(`its design shows this and the window does not: ${m.join(', ')}`); } await again.js(`document.querySelector('#list button').click()`); return until(() => again.js(`chrome.downloads.search({}).then((l) => l.find((d) => d.state === 'complete')?.filename.split('/').pop())`), 'the browser did not fetch it');
  });
} catch (e) { bad++; console.log(`FAIL ${e.stack}`); } finally { for (const c of started) try { process.kill(-c.pid, 'SIGKILL'); } catch { /* gone */ } site.closeAllConnections(); site.close(); await wait(800); for (let i = 0; i < 20; i++) try { rmSync(room, { recursive: true, force: true }); break; } catch { await wait(300); } }
process.exit(bad ? 1 : 0);
