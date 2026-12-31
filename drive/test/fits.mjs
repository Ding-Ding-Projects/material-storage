// Setup and the small window at many sizes: nothing may run off the side, be cut, or lie over something else.
//   node drive/test/fits.mjs [chrome]     (after the pages are built)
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

const PRESS = `[...document.querySelectorAll('.s-right md-filled-button, .s-right .plain-btn.primary, .s-left md-filled-button, .s-left .plain-btn.primary')].at(-1)?.click()`;
const PAGES = [['setup.html', ''], ['setup.html?where=more', PRESS], ['setup.html?where=first', PRESS], ['setup.html?wrong', PRESS], ['setup.html?stay', PRESS], ['setup.html?leaving', ''], ['small.html', ''], ['small.html?out', '']];
const jobs = []; for (const [page, act] of PAGES) for (const language of ['en', 'yue', 'both']) for (const look of ['modern', 'plain']) for (const [w, h] of page.startsWith('small') ? [[404, 600]] : [[1040, 740], [700, 620], [440, 520]]) for (const fontScale of [1, 1.6]) jobs.push({ page, act, language, look, w, h, fontScale });
const LOOK = `(() => { const out = [], W = innerWidth, H = innerHeight, name = (e) => e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.split(' ')[0] : '') + ' "' + (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40) + '"';
  const shown = (e) => e.checkVisibility({ visibilityProperty: true }) && e.getClientRects().length && !e.closest('.sr-only');
  if (!document.querySelector('.setup main > *, .small > *')) out.push('the page is empty');
  for (const e of document.querySelectorAll('#app *')) { if (!shown(e)) continue; const r = e.getBoundingClientRect(), s = getComputedStyle(e), words = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()); if (r.width < 2) continue;
    if ((words || e.matches('button, a, md-icon-button, md-switch, md-filled-button, mr-select')) && (r.right > W + 1 || r.left < -1)) out.push('off the side: ' + name(e));
    if (words && e.scrollWidth > e.clientWidth + 2 && s.overflowX === 'hidden' && s.textOverflow !== 'ellipsis' && e.tagName !== 'MD-ICON') out.push('cut: ' + name(e)); }
  const foot = document.querySelector('footer')?.getBoundingClientRect(), head = document.querySelector('header')?.getBoundingClientRect(), main = document.querySelector('.setup main, .small section')?.getBoundingClientRect();
  const all = document.querySelector('main.small'), slides = all && all.scrollHeight > all.clientHeight + 1;
  if (foot && foot.bottom > H + 1 && !slides) out.push('the foot is below the window by ' + Math.round(foot.bottom - H)); if (main && foot && main.bottom > foot.top + 1) out.push('the middle lies over the foot'); if (main && head && main.top < head.bottom - 1) out.push('the middle lies over the top'); if (main && main.height < 60) out.push('no room for the middle: ' + Math.round(main.height));
  const press = [...document.querySelectorAll('#app :is(button, a, md-icon-button, md-switch, md-filled-button, md-filled-tonal-button, md-outlined-button, md-text-button, mr-select)')].filter(shown).map((e) => [e, e.getBoundingClientRect()]);
  for (let i = 0; i < press.length; i++) for (let j = i + 1; j < press.length; j++) { const [a, p] = press[i], [b, q] = press[j]; if (a.contains(b) || b.contains(a) || !!a.closest('footer, header') !== !!b.closest('footer, header')) continue; const x = Math.min(p.right, q.right) - Math.max(p.left, q.left), y = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top); if (x > 3 && y > 3) out.push('one over the other: ' + name(a) + ' and ' + name(b)); }
  return [...new Set(out)].slice(0, 5); })()`;
const bad = []; let left = jobs.length, next = 0;
async function tab() {
  const { browserContextId } = await send('Target.createBrowserContext'), { targetId } = await send('Target.createTarget', { url: `${at}/icon.svg`, browserContextId }), { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true });
  const run = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, s); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; }; await wait(400);
  for (let j; (j = jobs[next++]);) {
    await send('Emulation.setDeviceMetricsOverride', { width: j.w, height: j.h, deviceScaleFactor: 1, mobile: false }, s);
    await run(`localStorage.setItem('material-storage.settings.v1', JSON.stringify(${JSON.stringify({ onboarded: true, tourDone: true, language: j.language, look: j.look, fontScale: j.fontScale, reducedMotion: 'on' })})), localStorage.setItem('setup-seen', '1')`);
    await send('Page.navigate', { url: `${at}/${j.page}` }, s); for (let i = 0; i < 60; i++) { await wait(60); if (await run(`location.href.includes(${JSON.stringify(j.page)}) && !!document.querySelector('.setup main > *, .small > *')`).catch(() => false)) break; }
    await wait(120); if (j.act) { await run(`(${j.act}, null)`); await wait(j.page.includes('stay') ? 420 : 750); }
    const out = await run(LOOK); if (out.length) bad.push(`${j.page} ${j.language} ${j.look} ${j.w}x${j.h} text ${j.fontScale}: ${out.join('; ')}`); left--;
  }
}
try { await Promise.all(Array.from({ length: 6 }, tab)); } finally { ws.close(); chrome.kill(); web.close(); await wait(300); try { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } catch { /* the browser still writes for a moment */ } }
for (const b of bad) console.log(b); console.log(bad.length ? `FAILED ${bad.length} of ${jobs.length}` : `fits: good, ${jobs.length} looks`); process.exit(bad.length || left ? 1 : 0);
