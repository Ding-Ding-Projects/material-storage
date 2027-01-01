// A browser over the built pages of the drive, for the tests that need no Windows: several tabs, each with its own storage.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
const root = new URL('../ui/dist/', import.meta.url), TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json' };
const web = http.createServer(async (q, r) => { try { const p = new URL(q.url, 'http://x').pathname; const b = await readFile(new URL(`.${p}`, root)); r.writeHead(200, { 'content-type': TYPES[extname(p)] ?? 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404); r.end(); } }); await new Promise((k) => web.listen(0, '127.0.0.1', k)); const at = `http://127.0.0.1:${web.address().port}`;
const dir = mkdtempSync(join(tmpdir(), 'fits-')), wait = (ms) => new Promise((k) => setTimeout(k, ms));
const chrome = spawn(process.argv[2] ?? 'google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=0', `--user-data-dir=${dir}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const url = await new Promise((k, no) => { let s = ''; chrome.stderr.on('data', (d) => { s += d; const m = /ws:\/\/\S+/.exec(s); if (m) k(m[0]); }); chrome.on('exit', () => no(new Error(`The browser did not start: ${s.slice(-400)}`))); });
const ws = new WebSocket(url), open = new Map(); let id = 0; await new Promise((k) => { ws.onopen = k; }); ws.onmessage = ({ data }) => { const m = JSON.parse(data), w = open.get(m.id); if (w) { open.delete(m.id); if (m.error) w.no(new Error(m.error.message)); else w.ok(m.result); } };
const send = (method, params = {}, sessionId) => new Promise((ok, no) => { open.set(++id, { ok, no }); ws.send(JSON.stringify({ id, method, params, sessionId })); });
/** Opens a page as someone with these settings, waits until it is drawn, and gives the function that runs a line in it. */
async function tab() {
  const { browserContextId } = await send('Target.createBrowserContext'), { targetId } = await send('Target.createTarget', { url: `${at}/icon.svg`, browserContextId }), { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true });
  const run = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, s); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; }; await wait(400);
  return { run, async open(page, { w = 1280, h = 860, drawn = 'true', ...settings } = {}) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }, s);
    await run(`localStorage.setItem('material-storage.settings.v1', JSON.stringify(${JSON.stringify({ onboarded: true, tourDone: true, language: 'en', reducedMotion: 'on', funnyEn: 1, funnyYue: 1, ...settings })})), localStorage.setItem('setup-seen', '1')`);
    await send('Page.navigate', { url: `${at}/icon.svg` }, s); await wait(60); await send('Page.navigate', { url: `${at}/${page}` }, s); for (let i = 0; i < 70; i++) { await wait(60); if (await run(`location.href.includes(${JSON.stringify(page.split('#')[0])}) && !!(${drawn})`).catch(() => false)) break; } await wait(120);
  } };
}
/** Shares the jobs among a few tabs and puts everything away afterwards, unless there is `more` to do. */
export async function each(jobs, f, tabs = 6, more = false) {
  let next = 0; const left = [...jobs];
  try { await Promise.all(Array.from({ length: Math.min(tabs, jobs.length) }, async () => { const t = await tab(); while (next < left.length) await f(left[next++], t); })); }
  finally { if (!more) { ws.close(); chrome.kill(); web.close(); await wait(300); try { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } catch { /* the browser still writes for a moment */ } } }
}
export { wait };
