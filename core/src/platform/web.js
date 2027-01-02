// What the app needs from a browser or a phone: its own data in IndexedDB, parts in the private file
// store of the page (OPFS) where there is one, files from a picker, and finished files as downloads.
import { Stopped } from '../work.js';
import { isName } from '../object.js';
import { PlaceError } from '../places/memory.js';

// Phones that are a few years old do not have this one yet.
AbortSignal.any ??= (list) => { const c = new AbortController(); for (const s of list) { if (s.aborted) { c.abort(s.reason); break; } s.addEventListener('abort', () => c.abort(s.reason), { once: true, signal: c.signal }); } return c.signal; };

const ask = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
export async function openBook(name = 'material-storage') {
  const r = indexedDB.open(name, 1); r.onupgradeneeded = () => { for (const s of ['app', 'parts', 'keys']) r.result.createObjectStore(s); };
  const db = await ask(r), run = (store, mode, f) => { const t = db.transaction(store, mode), v = ask(f(t.objectStore(store))); return mode === 'readonly' ? v : v.then((x) => new Promise((ok, no) => { if (t.error) no(t.error); t.oncomplete = () => ok(x); t.onabort = t.onerror = () => no(t.error); })); };
  return {
    db, get: (s, k) => run(s, 'readonly', (o) => o.get(k)), set: (s, k, v) => run(s, 'readwrite', (o) => o.put(v, k)), delete: (s, k) => run(s, 'readwrite', (o) => o.delete(k)),
    keys: (s, range) => run(s, 'readonly', (o) => o.getAllKeys(range)), clear: (s, range) => run(s, 'readwrite', (o) => (range ? o.delete(range) : o.clear())),
  };
}
const full = (e) => (e?.name === 'QuotaExceededError' ? new PlaceError('This device has no room left for the app.', { full: true, cause: e }) : e);
/** One tab at a time for what has to be looked at and then written. Pages over plain http have no locks. */
const turns = (vault) => (work) => (globalThis.navigator?.locks ? navigator.locks.request(`material-storage parts ${vault}`, work) : work());
/** Each page or worker that has these files open holds a lock of its own, so one of them can tell whether it is the only one. */
const company = (vault) => {
  const name = `material-storage open ${vault}`, l = globalThis.navigator?.locks; let on; const held1 = new Promise((ok) => { on = ok; }); if (l) void l.request(name, { mode: 'shared' }, () => { on(true); return new Promise(() => {}); }).catch(() => on(false));
  return async () => { if (!l?.query || !(await held1)) return false; const { held } = await l.query(); return new Set(held.filter((x) => x.name === name).map((x) => x.clientId)).size < 2; };
};
/** What one tab wrote is told to the others, so their lists of files are never older than the store. */
const news = (vault) => {
  const line = typeof BroadcastChannel === 'function' ? new BroadcastChannel(`material-storage parts ${vault}`) : null; line?.unref?.();
  return { tell: (names) => line?.postMessage(names), hear: (f) => { if (line) line.onmessage = (e) => f(e.data); } };
};
/** Parts as rows of a table. Every browser can do this. */
export function tableParts(book, vault) {
  const at = (n) => `${vault} ${n}`, range = IDBKeyRange.bound(`${vault} `, `${vault} \uffff`);
  return {
    id: 'here', kind: 'table', alone: turns(vault), only: company(vault), ...news(vault),
    async list({ known } = {}) { const out = new Map(); for (const k of await book.keys('parts', range)) { const n = k.slice(vault.length + 1); if (isName(n) && !known?.has(n)) out.set(n, (await book.get('app', `size ${k}`)) ?? (await book.get('parts', k)).size); } return out; },
    async put(n, b) { try { await book.set('parts', at(n), new Blob([b])); } catch (e) { throw full(e); } },
    async get(n, from = 0, to = Infinity) { const b = await book.get('parts', at(n)); if (!b) throw new PlaceError('This part is not there.', { missing: true }); return new Uint8Array(await b.slice(from, Math.min(to, b.size)).arrayBuffer()); },
    async remove(n) { await book.delete('parts', at(n)); return true; },
    wipe: () => book.clear('parts', range),
  };
}
/** Parts as real files of the page. Faster, and with more room. */
export async function fileParts(vault) {
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('files', { create: true }), dir = await root.getDirectoryHandle(vault, { create: true });
  const handle = async (n, create = false) => { try { return await dir.getFileHandle(n, { create }); } catch (e) { if (e.name === 'NotFoundError') throw new PlaceError('This part is not there.', { missing: true }); throw full(e); } };
  return {
    id: 'here', kind: 'files', alone: turns(vault), only: company(vault), ...news(vault),
    /** Without what is `known`. Halves that a closed page left are cleared away only when everything is asked for: another tab may be writing one. */
    async list({ known } = {}) { const out = new Map(); for await (const [n, h] of dir.entries()) { if (known && (known.has(n) || !isName(n))) continue; if (isName(n)) { const s = (await h.getFile()).size; if (s) out.set(n, s); } else await dir.removeEntry(n).catch(() => {}); } return out; },
    async put(n, b) {
      // Written under another name first, so a closed page never leaves half a part under a real one.
      const t = `${n}.${Math.random().toString(36).slice(2)}.part`, h = await handle(t, true);
      try { if (h.createSyncAccessHandle) { const s = await h.createSyncAccessHandle(); try { s.truncate(0); let at = 0; while (at < b.length) at += s.write(b.subarray(at), { at }); s.flush(); } finally { s.close(); } } else { const w = await h.createWritable(); await w.write(b); await w.close(); } if (h.move) await h.move(n); else { const to = await handle(n, true), w = await to.createSyncAccessHandle(); try { w.truncate(0); w.write(b, { at: 0 }); w.flush(); } finally { w.close(); } await dir.removeEntry(t); } }
      catch (e) { await dir.removeEntry(t).catch(() => {}); throw full(e); }
    },
    async get(n, from = 0, to = Infinity) { const f = await (await handle(n)).getFile(); return new Uint8Array(await f.slice(from, Math.min(to, f.size)).arrayBuffer()); },
    async remove(n) { await dir.removeEntry(n).catch((e) => { if (e.name !== 'NotFoundError') throw e; }); return true; },
    wipe: () => root.removeEntry(vault, { recursive: true }).catch(() => {}),
  };
}
/** Keeps the sign-in under a key that the browser never gives out, not even to this page. */
async function boxFor(book) {
  // A page over plain http has no such key. The sign-in then lasts until the page is closed.
  if (!crypto.subtle) { const mine = new Map(); return { put: async (t) => { const k = `kept-${mine.size}-${Date.now()}`; mine.set(k, t); return k; }, get: async (k) => { if (!mine.has(k)) throw new Error('Please type the password again.'); return mine.get(k); } }; }
  let key = await book.get('keys', 'box'); if (!key) { key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); await book.set('keys', 'box', key); }
  return {
    put: async (text) => { const iv = crypto.getRandomValues(new Uint8Array(12)); return { iv, box: new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text))) }; },
    get: async ({ iv, box }) => new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, box)),
  };
}
const parted = (p) => p.split('/').filter((x) => x && x !== '.' && x !== '..');
export function look({ files = [] }) {
  const l = files.map((f) => ({ file: f.file, path: parted(f.path) })).filter((f) => f.path.length && !/^(\.DS_Store|Thumbs\.db|desktop\.ini)$/.test(f.path.at(-1)));
  return { files: l.length, folders: 0, bytes: l.reduce((n, f) => n + f.file.size, 0), title: l.length === 1 ? l[0].path.at(-1) : new Set(l.map((f) => f.path[0])).size === 1 && l[0]?.path.length > 1 ? l[0].path[0] : `${l.length} files`, entries: (async function* () { for (const { file, path } of l) yield { kind: 'file', path, mtime: file.lastModified, source: { size: file.size, read: async (a, b) => new Uint8Array(await file.slice(a, b).arrayBuffer()) } }; })() };
}
/** Collects one finished file and gives it to `save`. More than one file is packed before it comes here. */
const collect = (save) => async (to) => {
  const made = [];
  return { async file(path) { const parts = []; return { write: (b) => { parts.push(b.slice ? b.slice() : b); }, close: () => { made.push({ name: path.at(-1), blob: new Blob(parts) }); }, abort() { parts.length = 0; } }; }, async folder() {}, async done() { for (const m of made) if ((await save({ ...m, to })) === false) throw new Stopped(); return { name: made[0]?.name }; } };
};
export async function webPlatform({ save, name, kind = 'web', config, load, can, base = 'material-storage', store }) {
  const able = { folder: false, drive: false, radicle: false, disk: false, ...can };
  if (store) return { ...store, name, kind, config, look, load, target: collect(save), can: able }; // a phone keeps everything itself, see phone.js
  const book = await openBook(base), made = new Map(); let files = false;
  // Some phones offer the private file store and then refuse to write there, so it is tried once and the answer kept.
  const kept = await book.get('app', 'parts-kept-as');
  if (kept) files = kept === 'files';
  else {
    try { if (typeof FileSystemFileHandle !== 'undefined' && 'createSyncAccessHandle' in FileSystemFileHandle.prototype) { const t = await fileParts('try'), b = new Uint8Array([1, 2, 3]); await t.put('p-try', b); files = (await t.get('p-try')).length === 3; await t.wipe(); } } catch { files = false; }
    await book.set('app', 'parts-kept-as', files ? 'files' : 'table');
  }
  const parts = async (v) => { if (!made.has(v)) made.set(v, files ? await fileParts(v) : tableParts(book, v)); return made.get(v); };
  return {
    kv: { get: (k) => book.get('app', k), set: (k, v) => book.set('app', k, v), delete: (k) => book.delete('app', k), keys: async (start = '') => (await book.keys('app')).filter((k) => String(k).startsWith(start)) }, secret: await boxFor(book), name, kind, config, look, load, parts,
    wipe: async (v) => { await (await parts(v)).wipe(); made.delete(v); }, target: collect(save), can: able,
  };
}
