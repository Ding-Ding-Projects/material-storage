// Starts the app again and again the way an iPhone does, with a stand-in for everything the phone does itself, and looks
// whether the files come back: after the lock, after a long time away, with the private vault, in the middle of adding.
//   npx electron scripts/iphone-start.cjs <address of the pages> <folder for the pictures> [case ...]
const { app, BrowserWindow } = require('electron'), fs = require('fs'), path = require('path');
const [url, out, ...only] = process.argv.slice(process.argv.findIndex((a) => a.endsWith('iphone-start.cjs')) + 1);
app.commandLine.appendSwitch('force-prefers-reduced-motion'); app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'iphone-start-')));
const STAND_IN = `(() => {
  globalThis.told = []; globalThis.asked = []; globalThis.did = () => {}; const listeners = {};
  let book; const db = () => (book ??= new Promise((ok, no) => { const r = indexedDB.open('the phone', 1); r.onupgradeneeded = () => r.result.createObjectStore('kept'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }));
  const run = async (mode, f) => { const t = (await db()).transaction('kept', mode), r = f(t.objectStore('kept')); return new Promise((ok, no) => { t.oncomplete = () => ok(r?.result); t.onerror = () => no(t.error); }); };
  const un = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)), b64 = (b) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
  const STORAGE = {
    about: () => ({ name: 'iPhone', biometric: true, way: 'face-id', denied: false, pad: false }), seal: (o) => ({ box: btoa(encodeURIComponent(o.text)) }), open: (o) => ({ text: decodeURIComponent(atob(o.box)) }), ask: () => ({ yes: true }),
    guardOn: () => ({ yes: true, bound: true }), guardSeal: (o) => ({ box: btoa(encodeURIComponent(o.text)) }), guardOpen: (o) => ({ yes: true, text: decodeURIComponent(atob(o.box)) }), guardDrop: () => ({}), cover: () => ({}), uncovered: () => ({}), shared: () => ({ files: [] }),
    keepAppend: async (o) => { const k = o.dir + '/' + o.name, was = await run('readonly', (s) => s.get(k)) ?? new Uint8Array(), b = un(o.data), all = new Uint8Array(was.length + b.length); all.set(was); all.set(b, was.length); await run('readwrite', (s) => s.put(all, k)); return {}; },
    keepMove: async (o) => { const b = await run('readonly', (s) => s.get(o.dir + '/' + o.from)); if (!b) throw new Error('no such file'); await run('readwrite', (s) => { s.delete(o.dir + '/' + o.from); return s.put(b, o.dir + '/' + o.name); }); return {}; },
    keepRead: async (o) => { const b = await run('readonly', (s) => s.get(o.dir + '/' + o.name)); return b ? { size: b.length, data: b64(b.subarray(o.at, o.at + Math.min(4 << 20, o.length))) } : { missing: true }; },
    keepList: async (o) => { const keys = (await run('readonly', (s) => s.getAllKeys())).filter((k) => k.startsWith(o.dir + '/') && !k.endsWith('.part')), files = []; for (const k of keys) files.push([k.slice(o.dir.length + 1), (await run('readonly', (s) => s.get(k))).length]); return { files }; },
    keepDrop: async (o) => { await run('readwrite', (s) => (o.name ? s.delete(o.dir + '/' + o.name) : s.delete(IDBKeyRange.bound(o.dir + '/', o.dir + '/\\uffff')))); return {}; },
    request: () => { throw new Error('The phone is offline.'); },
  };
  const VAULT = { about: () => ({ way: 'face-id' }), keep: async (o) => { await run('readwrite', (s) => s.put(o.text, 'face ' + o.id)); return { yes: true, box: 'keychain' }; }, open: async (o) => { const text = await run('readonly', (s) => s.get('face ' + o.id)); return text ? { yes: true, text } : { yes: false, why: 'new' }; }, drop: async (o) => { await run('readwrite', (s) => s.delete('face ' + o.id)); return {}; }, cover: () => ({}), seen: () => ({}) };
  const names = ['Look', 'Storage', 'Vault', 'Work', 'Live', 'Pick', 'App'];
  globalThis.Capacitor = { getPlatform: () => 'ios', isNativePlatform: () => true, isPluginAvailable: (n) => names.includes(n), convertFileSrc: (p) => p, PluginHeaders: names.map((name) => ({ name })),
    addListener: (p, e, f) => { (listeners[p + ' ' + e] ??= []).push(f); if (p === 'Look') globalThis.did = (what, o = {}) => f({ ...o, what }); return Promise.resolve({ remove() {} }); },
    nativePromise: async (p, w, o = {}) => { if (p === 'Look') { told.push(o.json ? { ...o, json: undefined, it: JSON.parse(o.json) } : o); return {}; } asked.push(p + '.' + w); const f = (p === 'Storage' ? STORAGE : p === 'Vault' ? VAULT : {})[w]; if (globalThis.silent?.includes(p + '.' + w)) return new Promise(() => {}); return f ? f(o) : {}; } };
})();`;
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  let bad = 0; const wrong = (s) => { bad++; console.log(`WRONG ${s}`); }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'start.js'), STAND_IN);
  const open = () => { const w = new BrowserWindow({ width: 390, height: 844, useContentSize: true, show: true, frame: false, webPreferences: { preload: path.resolve(out, 'start.js'), contextIsolation: false, nodeIntegration: false, sandbox: false } }); w.webContents.on('console-message', (e) => { if (process.env.ALL || /error|uncaught/i.test(e.level + e.message) && !/favicon|Autofill/.test(e.message)) console.log('  page says:', e.message.slice(0, 600)); }); return w; };
  let w = open(); const js = (s) => w.webContents.executeJavaScript(`(async () => { ${s} })()`, true);
  const stands = () => js(`const s = await import('/src/files/state.ts'); return { ready: s.ready(), signedIn: s.me().signedIn, locked: !!s.me().locked, gate: told.filter((t) => t.what === 'gate').at(-1)?.on, text: document.querySelector('#content')?.innerText.trim().slice(0, 700) ?? '', asked: asked.slice(-3) }`);
  const shot = async (name) => fs.writeFileSync(path.join(out, `${name}.png`), (await w.webContents.capturePage()).toPNG());
  /** The app is closed and opened. It has to show its files, or a page that says what it waits for. */
  const again = async (name, want = 'files', words) => { const from = Date.now(); w.destroy(); w = open(); await w.loadURL(url); let s; for (;;) { await wait(150); s = await stands().catch((e) => ({ e: e.message })); if (want === 'files' ? s.gate === false : s.text?.length > 20 && (!words || words.test(s.text))) break; if (Date.now() - from > (words ? 15_000 : 9000)) break; } await shot(name); const ok = want === 'files' ? s.gate === false : s.text?.length > 20; console.log(`${name}: ${ok ? 'there' : 'BLANK'} after ${Date.now() - from} ms ${JSON.stringify({ ...s, text: s.text?.slice(0, 120) })}`); if (!ok) wrong(`${name} stays empty`); return s; };
  await w.loadURL(url); await wait(1500);
  const ask = (op, o = {}) => js(`const { call } = await import('/src/files/client.ts'); return call(${JSON.stringify(op)}, ${JSON.stringify(o)})`);
  await js(`const { settings } = await import('/src/settings.ts'); settings.set({ onboarded: true }); localStorage.setItem('material-storage.face.v1', 'later')`);
  await ask('create', { email: 'check@example.org', password: 'a throwaway pass 5', host: { kind: 'device' } }); await js(`const a = await import('/src/files/auth.ts'); a.keptSheet?.()`).catch(() => {}); await wait(500);
  await js(`const { bringFiles } = await import('/src/files/actions.ts'); await bringFiles('root', Array.from({ length: 12 }, (_, i) => new File(['file ' + i], 'File ' + i + '.txt')))`).catch((e) => console.log('bring', e.message)); await wait(1200);
  const CASES = {
    plain: async () => { await again('1-plain'); },
    vault: async () => { const { sheet } = await ask('nook.plan', { kind: 'pin', code: '482915' }); await ask('nook.make', { last: sheet.replace(/\\s+/g, ' ').trim().split(/[ -]/).at(-1) }).catch((e) => wrong('vault ' + e.message)); await ask('nook.faceOn', { why: 'x' }).catch((e) => console.log('faceOn', e.message)); await wait(600); await again('2-vault'); },
    silent: async () => { for (const what of (process.env.SILENT ?? 'Live.can,Storage.about,Vault.about,Storage.keepRead').split(',')) { fs.writeFileSync(path.join(out, 'start.js'), STAND_IN + `;globalThis.silent = ['${what}'];`); const must = !/about|^Live/.test(what), s = await again(`8-without-${what.replace('.', '-')}`, must ? 'text' : 'files', must ? /takes too long|等得太耐/ : undefined); if (must && !/Try again/.test(s.text ?? '')) wrong(`${what}: no way to try again`); } fs.writeFileSync(path.join(out, 'start.js'), STAND_IN); },
    drive: async () => { await ask('drives.add', { name: 'Second', use: 'none' }); await wait(900); await again('3-drive'); },
    idle: async () => { await js(`localStorage.setItem('material-storage.idle.v1', '-1'); localStorage.setItem('material-storage.idle.left', String(Date.now() - 3600e3))`); await again('4-away', 'text'); await again('4-away-again', 'text'); await js(`localStorage.setItem('material-storage.idle.v1', '0'); localStorage.removeItem('material-storage.idle.left')`); await ask('unlock', { password: 'a throwaway pass 5' }); await wait(700); },
    face: async () => { await ask('face.on', { why: 'x' }); await js(`localStorage.setItem('material-storage.face.v1', 'on'); localStorage.setItem('material-storage.idle.v1', '5'); localStorage.setItem('material-storage.idle.left', String(Date.now() - 3600e3))`); await again('7-face-away', 'text'); await again('7-face-away-again', 'text'); console.log(JSON.stringify(await ask('face.open', { why: 'x' }))); await wait(700); await js(`localStorage.setItem('material-storage.idle.v1', '0')`); await again('7-face-open'); await ask('signOut'); await wait(600); await again('7-signed-out', 'text'); await js(`localStorage.setItem('material-storage.face.v1', 'on')`); await ask('kept.open', { why: 'x' }); await wait(900); await again('7-face-back'); },
    locked: async () => { await again('5-before'); await ask('lock'); await wait(600); await again('5-locked', 'text'); await again('5-locked-again', 'text'); await ask('unlock', { password: 'a throwaway pass 5' }); await wait(800); await again('5-unlocked'); },
    busy: async () => { await js(`const { bringFiles } = await import('/src/files/actions.ts'); void bringFiles('root', Array.from({ length: 400 }, (_, i) => new File([new Uint8Array(40000).fill(i)], 'Big ' + i + '.bin')))`); await wait(700); await again('6-busy'); },
  };
  for (const [k, f] of Object.entries(CASES)) if (!only.length || only.includes(k)) try { await f(); } catch (e) { wrong(`${k}: ${e.message}`); }
  console.log(bad ? `${bad} wrong` : 'All as it should be.'); app.exit(bad ? 1 : 0);
}).catch((e) => { console.log('WRONG', e.stack); app.exit(1); });
