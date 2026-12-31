// Records docs/pictures/walkthrough.webp from the running app: its own window only, with made-up files in a
// throwaway account. From the first start to a file that was found again, pressed and typed like a person does.
//   npm run build && npm run prepare-ui -w desktop && xvfb-run -a -s "-screen 0 1300x900x24" node scripts/record.mjs
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)), to = join(root, 'docs/pictures/walkthrough.webp'), work = mkdtempSync(join(tmpdir(), 'ms-record-')), port = 9800 + Math.floor(Math.random() * 90), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const app = spawn(createRequire(join(root, 'package.json'))('electron'), ['--no-sandbox', `--remote-debugging-port=${port}`, '.'], { cwd: join(root, 'desktop'), stdio: 'ignore', env: { ...process.env, MS_PROFILE: join(work, 'profile') } });
try {
  let page; for (let i = 0; i < 120 && !page; i++) { page = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((x) => x.type === 'page' && x.url.startsWith('app://ui')), () => undefined); if (!page) await wait(250); }
  if (!page) throw new Error('The app did not open.');
  const frames = [], ws = new WebSocket(page.webSocketDebuggerUrl), waiting = new Map(); let n = 0; await new Promise((r) => { ws.onopen = r; });
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); } else if (m.method === 'Page.screencastFrame') { frames.push([m.params.metadata.timestamp, m.params.data]); void send('Page.screencastFrameAck', { sessionId: m.params.sessionId }); } };
  const js = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result.result.value; };
  const call = async (op, o = {}) => { const r = JSON.parse(await js(`materialStorage.storage.call(${JSON.stringify(op)}, ${JSON.stringify(o)}).then((r) => JSON.stringify(r))`)); if (r.failed) throw new Error(`${op}: ${r.failed.message}`); return r.value; };
  const ANY = 'button, a, summary, [role=menuitem], [role=option], .f-item, md-filled-button, md-text-button, md-outlined-button, md-filled-tonal-button';
  /** Presses what shows this text, with the mouse, where a person sees it. A ring shows where. */
  const press = async (text, { sel = ANY, twice = false, may = false } = {}) => {
    await wait(500); let at; for (let i = 0; i < 40 && !at; i++) { at = await js(`(() => { const t = ${JSON.stringify(text)}, l = [...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => { const r = e.getBoundingClientRect(); return r.width && ((e.textContent ?? '').includes(t) || (e.getAttribute('aria-label') ?? '').includes(t)); }).sort((a, b) => (a.textContent ?? '').length - (b.textContent ?? '').length), e = l[0]; if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; const o = Object.assign(document.createElement('i'), { style: 'position:fixed;z-index:9999;pointer-events:none;width:44px;height:44px;border-radius:50%;border:3px solid #0b57d0;background:#0b57d033;left:' + (x - 25) + 'px;top:' + (y - 25) + 'px' }); (document.querySelector('dialog[open]') ?? document.body).append(o); setTimeout(() => o.remove(), 700); return [x, y]; })()`); if (!at) await wait(150); }
    if (!at) { if (may) return false; throw new Error(`Nothing shows "${text}".`); }
    await wait(450); for (let c = 1; c <= (twice ? 2 : 1); c++) for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: c }); await wait(700); return true;
  };
  const type = async (sel, text) => { await js(`document.querySelector(${JSON.stringify(sel)}).focus()`); for (const ch of text) { await send('Input.insertText', { text: ch }); await wait(35); } await wait(300); };

  await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1120, height: 720, deviceScaleFactor: 1, mobile: false }); await wait(1500);
  await send('Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: 1120, maxHeight: 720, everyNthFrame: 1 }); await wait(800);
  await type('#gate-email', 'you@example.org'); await press('Make one for me'); await press('Start', { sel: '.f-go md-filled-button, .f-go button' });
  await js(`new Promise((ok) => { const t = setInterval(() => { if (document.querySelector('.f-words')) { clearInterval(t); ok(); } }, 100); })`); await wait(1200);
  await press('Next'); await press('Go on', { may: true }); await wait(900); await press('Skip setup', { may: true });
  const painted = join(work, 'Photos'); mkdirSync(painted);
  for (const [i, [name, a, b]] of [['Harbour at dusk', '#1b2a6b', '#f08a5d'], ['Peak path', '#2d6a4f', '#d8f3dc'], ['Tram stop', '#9d0208', '#ffba08'], ['Night market', '#3c096c', '#ff9e00']].entries()) writeFileSync(join(painted, `${name}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="1200" height="800" fill="url(#g)"/><circle cx="${300 + i * 180}" cy="300" r="90" fill="#fff" opacity=".8"/><path d="M0 620 300 430 620 640 900 460 1200 640V800H0z" fill="${a}" opacity=".75"/></svg>`);
  await js(`location.hash = '#/files'`); await wait(900); await call('bring', { from: { paths: [painted] } }); await wait(1800); // the same call that dropping a folder on the window makes
  await press('Photos', { sel: '.f-item, .f-items [role=option], .f-items tr', twice: true }); await wait(900); await press('Harbour', { sel: '.f-item, .f-items [role=option], .f-items tr', twice: true }); await wait(1600);
  for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 }); await wait(1300);
  for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await wait(800);
  for (const h of ['drives', 'places', 'search']) { await js(`location.hash = '#/${h}'`); await wait(1700); }
  await type('#files-search', 'tram'); await wait(1800); await send('Page.stopScreencast');

  // Each frame stays until the next one came; standing still costs nothing in this format.
  frames.forEach(([, d], i) => writeFileSync(join(work, `${i}.jpg`), Buffer.from(d, 'base64')));
  writeFileSync(join(work, 'list.txt'), `${frames.map(([t], i) => `file '${i}.jpg'\nduration ${Math.min(2.5, Math.max(0.02, (frames[i + 1]?.[0] ?? t + 2) - t)).toFixed(3)}`).join('\n')}\nfile '${frames.length - 1}.jpg'\n`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(work, 'list.txt'), '-vf', 'fps=8,scale=900:-2', '-c:v', 'libwebp_anim', '-lossless', '0', '-q:v', '62', '-loop', '0', '-an', to]);
  if (process.env.KEEP) execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(work, 'list.txt'), '-vf', 'fps=1/2.5,scale=440:-2,tile=4x5', '-frames:v', '1', process.env.KEEP]);
  console.log(`${frames.length} frames, ${Math.round(frames.at(-1)[0] - frames[0][0])} s, ${Math.round(statSync(to).size / 1000)} kB`);
} finally { app.kill('SIGKILL'); await wait(500); try { rmSync(work, { recursive: true, force: true }); } catch { /* still writing */ } }
process.exit(0);
