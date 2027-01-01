// Opens every page of the real app at several widths, in English, Cantonese and the plain look, and
// lists what is cut off, runs out of the window or lies over something else.
//   npm run build && npm run prepare-ui --workspace desktop && xvfb-run -a -s "-screen 0 1500x1000x24" node scripts/layout-check.mjs English [part of an address]
// The look is English, Cantonese or plain. Give each its own display: a covered window stops drawing.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The browser's own helpers go on writing for a moment after it ended, so its throwaway folder is tried again. */
const clear = async (dir) => { for (let i = 0; i < 20; i++) { try { return rmSync(dir, { recursive: true, force: true }); } catch { await wait(300); } } console.log(`${dir} could not be cleared.`); };
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), SETTINGS = 'material-storage.settings.v1';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const list = ['home', 'files', 'files/FOLDER', 'drives', 'photos', 'shared', 'recent', 'starred', 'bin', 'search', 'places', 'vault:new', 'vault:limits', 'vault:door', 'vault:in', 'vault:settings', 'vault:bin', 'downloads', 'vpn', 'host', 'account', 'activity', 'notifications', 'tools', 'resets', 'locks', 'confusion', 'changelog', 'problems', 'data-folder'];
const more = ['settings', 'help/faq', 'help', 'updates', 'history', 'tickets', 'draw', 'extensions', 'appearance', 'authenticator', 'tools', 'tools/converter', 'tools/base64', 'tools/types', 'tools/json', 'tools/api', 'tools/writer', 'tools/regex', 'tools/colour', 'tools/machines', 'tools/machines/disks', 'tools/machines/vms', 'tools/servers', 'tools/models/find', 'tools/models/chat', 'tools/models/settings', 'help/articles.vpn'];
// The third word is part of an address, or 1/3, 2/3 and so on for a share of all pages.
const only = process.argv[3], share = /^(\d+)\/(\d+)$/.exec(only ?? ''), pages = [...new Set([...list, ...more])].filter((a, i) => (share ? i % share[2] === share[1] - 1 : !only || a.includes(only)));
const LOOKS = [['English', { language: 'en', look: 'modern' }], ['Cantonese', { language: 'yue', look: 'modern' }], ['plain', { language: 'en', look: 'plain' }], ['words', { language: 'en', look: 'modern' }]];
// With words of a person's own loaded, made up here: each of them has to be seen everywhere, and never in what a person wrote.
const ownWords = process.argv[2] === 'words', WIDTHS = ownWords ? [390] : [1500, 960, 560, 390];
const OWN = Object.fromEntries('home files file folder folders photos photo shared share more type changed place places search settings account close open copy delete download downloads upload add remove help tools page storage device password link computer phone version updates history docker machine server disk picture colour sound language look stop ready working waiting save cancel sort filter view show hide edit rename move bin starred recent activity notifications lock locked email recovery nothing problem problems question questions'.split(' ').map((w) => [w, `⟦${w}⟧`]));

/** Runs in the page: what is wrong with what is on the screen now. */
const LOOK = `(() => {
  const out = [], W = innerWidth, seen = new Set();
  const shown = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getClientRects().length;
  const name = (e) => (e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\\s+/).slice(0, 2).join('.') : '') + ' "' + (e.getAttribute('aria-label') || e.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 34) + '"');
  const say = (what, e) => { const k = what + name(e); if (!seen.has(k)) { seen.add(k); out.push(what + ': ' + name(e)); } };
  const scrolls = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if ((o === 'auto' || o === 'scroll') && p.scrollWidth > p.clientWidth) return true; } return false; };
  /** The part of it that can be seen: a list that scrolls hides the rest. */
  const part = (e) => { let { left, right, top, bottom } = e.getBoundingClientRect(); for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (s.overflowY !== 'visible' || s.overflowX !== 'visible') { const r = p.getBoundingClientRect(); left = Math.max(left, r.left); right = Math.min(right, r.right); top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom); } } return { left, right, top, bottom }; };
  const all = [...document.querySelectorAll('body *')].filter((e) => !e.closest('svg, .context-menu, .sr-only, .skip-link, site-canvas, .toast, .dv-tab:not(.dv-active-tab)') && shown(e));
  for (const e of all) {
    const s = getComputedStyle(e), r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || s.position === 'fixed') continue;
    const words = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (words && s.overflowX !== 'visible' && s.overflowX !== 'auto' && s.overflowX !== 'scroll' && e.scrollWidth > e.clientWidth + 2 && s.textOverflow !== 'ellipsis') say('cut at the side', e);
    if (words && e.tagName !== 'MD-ICON' && (s.overflowY === 'hidden' || s.overflowY === 'clip') && e.scrollHeight > e.clientHeight + 3 && s.webkitLineClamp === 'none') say('cut below', e);
    if ((words || e.matches('button, a[href], input, textarea, mr-select, md-switch, md-outlined-text-field')) && (r.right > W + 1 || r.left < -1) && !scrolls(e)) say('out of the window', e);
  }
  const press = all.filter((e) => !e.closest('.rail') && e.matches('button, a[href], input:not([type=file]), mr-select, md-switch, md-filled-button, md-outlined-button, md-text-button, md-icon-button') && !e.parentElement.closest('button, a[href], mr-select, md-outlined-text-field'));
  for (let i = 0; i < press.length; i++) { const a = part(press[i]); for (let j = i + 1; j < Math.min(press.length, i + 12); j++) { if (press[i].contains(press[j])) continue; const b = part(press[j]); const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); if (w > 6 && h > 6 && getComputedStyle(press[i]).position !== 'fixed' && getComputedStyle(press[j]).position !== 'fixed') say('lies over ' + name(press[j]), press[i]); } }
  if (document.documentElement.scrollWidth > W + 1) out.push('the whole window scrolls sideways');
  return out.slice(0, 12);
})()`;

/** Runs in the page: wording of the app that a person's own words did not reach. */
const WORDS = `(() => {
  const own = ${JSON.stringify(Object.keys(OWN))}, app = new Set(${JSON.stringify(Object.keys(JSON.parse(readFileSync(join(root, 'ui/src/yue.json'), 'utf8'))).filter((k) => !/\{/.test(k) && k.length > 3))}), out = new Set();
  const plain = new RegExp('(?<![A-Za-z0-9_.@/⟦-])(' + own.join('|') + ')(s|es)?(?![A-Za-z0-9_@/⟧:-]|\\.[a-z])', 'i');
  const THEIRS = '[data-user-text], [translate=no], code, pre, kbd, samp, script, style, textarea, md-icon, [contenteditable]:not([contenteditable=false])';
  const theirs = (el) => { for (let e = el; e;) { const c = e.closest(THEIRS); if (c) return c; const r = e.getRootNode(); e = r instanceof ShadowRoot ? r.host : null; } return null; };
  const look = (what, text, e) => { const t = text.replace(/\\s+/g, ' ').trim(); if (!t || t.includes('A folder with quite a long name') || t.includes('A very long file name')) return; const c = theirs(e); if (!c) { if (plain.test(t)) out.add(what + ' "' + t.slice(0, 110) + '"'); } else if (/⟦/.test(t)) out.add('changed in what a person wrote "' + t.slice(0, 110) + '"'); else if (c.matches('[data-user-text]') && app.has(t) && plain.test(t)) out.add('marked as written by a person, but it is the app that says "' + t.slice(0, 110) + '"'); };
  const walk = (root) => { for (const e of root.querySelectorAll('*')) { if (e.shadowRoot) walk(e.shadowRoot); if (e.matches('script, style, md-icon')) continue;
    for (const a of ['aria-label', 'title', 'placeholder', 'label', 'supporting-text', 'alt', 'aria-valuetext']) if (!(a === 'aria-label' && e.localName.startsWith('md-')) && e.hasAttribute(a)) look(a, e.getAttribute(a), e);
    for (const n of e.childNodes) if (n.nodeType === 3) look('text', n.data, e); } };
  walk(document.body); if (!/⟦/.test(document.body.textContent)) out.add('none of the words are in the page at all'); return [...out].slice(0, 12);
})()`;

const found = {}; let count = 0;
async function walk([look, o], at) {
  const work = mkdtempSync(join(tmpdir(), 'ms-layout-')), port = 9800 + (share ? share[1] * 200 : 0) + at * 50 + Math.floor(Math.random() * 45); // Shares run at the same time, so each has its own range.
  const app = spawn(createRequire(join(root, 'package.json'))('electron'), ['--no-sandbox', `--remote-debugging-port=${port}`, '.'], { cwd: join(root, 'desktop'), stdio: 'ignore', env: { ...process.env, MS_PROFILE: join(work, 'profile') } });
  try {
    let page;
    for (let i = 0; i < 120 && !page; i++) { page = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((x) => x.type === 'page' && x.url.startsWith('app://ui')), () => undefined); if (!page) await wait(250); }
    if (!page) throw new Error('The app did not open.');
    const ws = new WebSocket(page.webSocketDebuggerUrl), waiting = new Map(); let n = 0;
    await new Promise((r) => { ws.onopen = r; });
    ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
    const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
    const js = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result.result.value; };
    await wait(1200);
    await js(`localStorage.setItem('${SETTINGS}', JSON.stringify({ ...JSON.parse(localStorage.getItem('${SETTINGS}') || '{}'), onboarded: true, tourDone: true, reducedMotion: 'on', ...${JSON.stringify(o)} })); ${ownWords ? `localStorage.setItem('material-storage.vocabulary.v1', ${JSON.stringify(JSON.stringify({ entries: OWN }))});` : ''} localStorage.setItem('material-storage.vault.try', 'on'); setTimeout(() => location.reload(), 0)`);
    await wait(2500);
    // A throwaway account with a folder, files of several kinds and long names.
    const call = async (op, o = {}) => { const r = JSON.parse(await js(`materialStorage.storage.call(${JSON.stringify(op)}, ${JSON.stringify(o)}).then((r) => JSON.stringify(r))`)); if (r.failed) throw new Error(`${op}: ${r.failed.message}`); return r.value; };
    await call('create', { email: 'someone.with.a.long.name@example.org', password: 'a throwaway pass 5', host: { kind: 'device' } });
    const folder = (await call('folder', { name: 'A folder with quite a long name for a holiday in 2026' })).id; for (const n of ['早晨.txt', 'A very long file name that never seems to end, second draft, final.docx', 'photo.jpg', 'main.py']) for (const parent of ['root', folder]) await call('write', { parent, name: n, text: 'hello there\n'.repeat(40) });
    await call('mark', { ids: [folder], field: 'star', value: true }); await call('trash', { ids: [(await call('list')).items.find((x) => x.name === 'main.py').id] });
    await wait(1500); await js(`[...document.querySelectorAll('md-filled-button, button')].find((b) => /kept|written|saved it/i.test(b.textContent))?.click()`); await js('location.reload()').catch(() => {}); await wait(2500);
    const is = await js(`JSON.parse(localStorage.getItem('${SETTINGS}')).language + ' ' + JSON.parse(localStorage.getItem('${SETTINGS}')).look + ' ' + document.querySelectorAll('.menu-bar, [role=menubar]').length + ' ' + /我的檔案/.test(document.body.innerText)`); console.log(`Looking at: ${is}`); if (!is.startsWith(`${o.language} ${o.look}`) || is.endsWith('true') !== (o.language === 'yue')) throw new Error('The app is not in the look that was asked for.');
    for (let i = 0; i < pages.length; i++) pages[i] = pages[i].replace('FOLDER', folder);
    // Anything the page policy stops is a part of the app that silently does not work.
    await js(`window.__stopped = []; addEventListener('securitypolicyviolation', (e) => window.__stopped.push(e.effectiveDirective + ' ' + e.blockedURI.slice(0, 80)))`);
    /** The private vault looks different before it is made, at its closed door, and open. */
    const vault = async (what) => {
      if (what === 'new' || what === 'limits') return; const now = async () => (await call('state')).nook;
      if (!(await now()).made) { const { sheet } = await call('nook.plan', { kind: 'pin', code: '482915' }); await call('nook.make', { last: sheet.slice(-4) }); for (const n of ['A very long file name that never seems to end, second draft, final.docx', 'photo.jpg']) await call('write', { parent: 'nook', name: n, text: 'hello there' }); await call('folder', { parent: 'nook', name: 'Papers' }); await call('trash', { ids: [(await call('write', { parent: 'nook', name: 'old.txt', text: 'x' })).id] }); }
      if (what === 'door') await call('nook.shut'); else if (!(await now()).open) await call('nook.open', { code: '482915' }); await wait(400);
    };
    for (let address of pages) {
      const shown = address;
      if (address.startsWith('vault:')) { const what = address.slice(6); await vault(what); address = ['limits', 'settings', 'bin'].includes(what) ? `vault/${what}` : 'vault'; }
      await js(`location.hash = '#/${address}'`);
      await wait(address.startsWith('tools/') ? 450 : 260);
      for (const width of WIDTHS) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: 950, deviceScaleFactor: 1, mobile: false });
        count++;
        // At the width of a phone there is no window around the page, so its buttons do not count.
        await js(`(document.getElementById('as-phone') ?? document.head.appendChild(Object.assign(document.createElement('style'), { id: 'as-phone' }))).textContent = innerWidth < 500 ? '.window-controls { display: none !important; }' : ''`);
        // What moves into place is not a fault: only what is still there when all has settled counts.
        let bad = [];
        for (let i = 0; i < 25; i++) { await wait(i ? 200 : 120); const now = await js(ownWords ? WORDS : LOOK); bad = i ? bad.filter((x) => now.includes(x)) : now; if (!bad.length) break; }
        // Which way the bar of tabs stands says why its open tab is out of sight.
        if (bad.some((x) => x.includes('mr-tab-title'))) console.log(`tabs at ${address} ${width} ${look}: ${await js(`[...document.querySelectorAll('.dv-tabs-container')].map((b) => { const a = b.querySelector('.dv-active-tab'), r = a?.getBoundingClientRect(), q = b.getBoundingClientRect(); return JSON.stringify({ tab: r && [r.left | 0, r.right | 0], bar: [q.left | 0, q.right | 0], scroll: b.scrollLeft | 0, most: b.scrollWidth - b.clientWidth, tabs: b.children.length, shown: b.checkVisibility() }); }).join(' ')`)}`);
        // LAYOUT_SHOTS keeps a picture of each view, to look at with your own eyes.
        if (process.env.LAYOUT_SHOTS) { const shot = await send('Page.captureScreenshot', { format: 'png' }), data = shot.result?.data ?? shot.data; mkdirSync(process.env.LAYOUT_SHOTS, { recursive: true }); writeFileSync(join(process.env.LAYOUT_SHOTS, `${look}-${String(width).padStart(4, '0')}-${shown.replace(/\W+/g, '-')}.png`), Buffer.from(data, 'base64')); }
        for (const x of bad) (found[x] ??= []).push(`${address} ${width} ${look}`);
      }
      for (const x of await js('window.__stopped.splice(0)')) (found[`stopped by the page policy: ${x}`] ??= []).push(`${address} ${look}`);
    }
  } finally { app.kill(); if (process.platform !== 'win32') app.kill('SIGKILL'); await wait(400); await clear(work); }
}
const at = LOOKS.findIndex(([n]) => n === process.argv[2]);
if (at < 0) throw new Error('Say which look: English, Cantonese, plain or words.');
await walk(LOOKS[at], at);
const all = Object.entries(found).sort((a, b) => b[1].length - a[1].length);
for (const [what, where] of all) console.log(`${String(where.length).padStart(4)}  ${what}   [${where.slice(0, 2).join('; ')}]`);
console.log(`${count} views looked at, ${all.length} things to mend.`);
if (process.env.LAYOUT_OUT) writeFileSync(process.env.LAYOUT_OUT, JSON.stringify(found, null, 1));
process.exit(all.length ? 1 : 0);
