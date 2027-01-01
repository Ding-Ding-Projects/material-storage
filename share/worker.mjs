// The work behind the page: it fetches the locked parts, opens them and saves, piece by piece, so the page stays
// quick and nothing large is ever in memory. The key stays in this browser.
import { openBundle } from '../core/src/share.js';
import { zip } from '../core/src/export.js';
import { planOf, whenOf as when } from './disk.mjs';
import { crc32, zipNames } from './zip-tools.mjs';
import { sodium } from '../core/src/sodium.js';

let bundle, held = null, stop = new AbortController(); const say = (o, move) => postMessage(o, move ?? []);
const pass = async () => { if (held) await held.promise; stop.signal.throwIfAborted(); };
const onWait = (n, why) => say({ type: 'wait', n, why });
async function load(link) { bundle = await openBundle(link, { onWait }); return bundle; }
const facts = (b) => ({ id: b.id, title: b.title, made: b.made, until: b.until, look: b.look, live: b.live, total: b.total, folders: b.folders, files: b.files.map((f) => ({ name: f.name, path: f.path, type: f.type, size: f.size, mtime: f.mtime })) });
class Bad extends Error { constructor(i) { super('damaged'); this.file = i; } }
const failed = (e) => ({ code: e?.name === 'AbortError' || stop.signal.aborted ? 'stopped' : e?.name === 'QuotaExceededError' ? 'room' : (typeof e?.code === 'string' ? e.code : undefined) ?? ( e?.status === 404 || e?.status === 410 ? 'gone' : ''), status: e?.status, message: String(e?.message ?? e), file: e?.file });

// ---- Where it is written ----
/** Three ways: a file the person picked, the browser's own private folder, or memory for small things. All three can be read back and mended. */
const BLOCK = 8 << 20, rest = (ms) => new Promise((ok) => setTimeout(ok, ms)), bags = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('bags', { create: true });
/** A bag in the browser's own folder. Beside it lies a list with the checksum of every finished block, so after a refresh what is there already is looked at and used, and only the rest is fetched. */
async function kept(name, fresh) {
  const dir = await bags(), grab = async (n) => { const h = await dir.getFileHandle(n, { create: true }); for (let i = 0; ; i++) try { return await h.createSyncAccessHandle(); } catch (e) { if (i > 11) throw e; await rest(250); } }; let s, j, d;
  // The page from before a refresh lets go a moment later. When another tab packs the same bag, this one makes its own.
  try { s = await grab(name); j = await grab(`${name}.log`); d = await grab(`${name}.bad`); } catch (e) { s?.close(); j?.close(); if (name.includes('~')) throw e; return kept(`${name}~${Date.now()}`, true); }
  if (fresh) for (const x of [s, j, d]) x.truncate(0); let gone = new Map(); try { const b = new Uint8Array(d.getSize()); d.read(b, { at: 0 }); if (b.length) gone = new Map(JSON.parse(new TextDecoder().decode(b))); } catch { s.truncate(0); j.truncate(0); }
  let have = Math.min(Math.floor(j.getSize() / 4) * BLOCK, s.getSize()), at = 0, full = 0, cur = -1, block; const old = new WeakSet();
  const look = (i) => { const b = new Uint8Array(Math.min(BLOCK, s.getSize() - i * BLOCK)); s.read(b, { at: i * BLOCK }); return b; }, sum = (i) => { const b = new Uint8Array(4); return j.read(b, { at: i * 4 }) === 4 ? new DataView(b.buffer).getUint32(0) : -1; }, note = (i) => { s.flush(); const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, crc32(look(i))); j.write(b, { at: i * 4 }); j.flush(); }, shut = () => { for (const x of [s, j, d]) try { x.close(); } catch { /* closed */ } };
  return {
    /** What is here already from this place on, one block at most, or nothing. */
    old(pos, len) { if (pos >= have || len <= 0) return null; const i = Math.floor(pos / BLOCK); if (cur !== i) { const b = look(i); if (crc32(b) !== sum(i)) { have = i * BLOCK; j.truncate(i * 4); return null; } cur = i; block = b; } const b = block.subarray(pos - i * BLOCK, pos - i * BLOCK + len); if (!b.length) return null; old.add(b); return b; },
    async write(b) { if (!old.has(b)) for (let n = 0; n < b.length;) { const k = s.write(b.subarray(n), { at: at + n }); if (!k) throw Object.assign(new Error('full'), { code: 'room' }); n += k; } at += b.length; for (; (full + 1) * BLOCK <= at; full++) if ((full + 1) * BLOCK > have) note(full); },
    /** Files that are damaged where they are kept, and how much of each came before it broke off. They are not asked for again, so everything behind them stays in its place. */
    gone, broke(k, n) { if (gone.get(k) === n) return; gone.set(k, n); have = Math.min(have, full * BLOCK); j.truncate(full * 4); j.flush(); const b = new TextEncoder().encode(JSON.stringify([...gone])); d.truncate(0); d.write(b, { at: 0 }); d.flush(); },
    async close() { s.truncate(at); if (at % BLOCK) note(full); j.truncate(Math.ceil(at / BLOCK) * 4); s.flush(); j.flush(); },
    read: async (a, b) => { const x = new Uint8Array(Math.max(0, Math.min(b, s.getSize()) - a)); s.read(x, { at: a }); return x; }, async mend(a, b) { s.write(b, { at: a }); s.flush(); },
    async done() { shut(); return { kept: name }; }, async leave() { shut(); }, async drop() { shut(); for (const n of [name, `${name}.log`, `${name}.bad`]) await dir.removeEntry(n).catch(() => {}); },
  };
}
async function target({ handle, name, memory, fresh }) {
  if (handle) { const w = await handle.createWritable(); let at = 0, open = true; return { write: async (b) => { await w.write(b); at += b.length; }, async close() { if (open) { open = false; await w.close(); } }, read: async (a, b) => new Uint8Array(await (await handle.getFile()).slice(a, b).arrayBuffer()), async mend(a, b) { const x = await handle.createWritable({ keepExistingData: true }); await x.write({ type: 'write', position: a, data: b }); await x.close(); }, done: async () => ({ saved: true }), async drop() { if (open) await w.abort().catch(() => {}); await handle.remove?.().catch(() => {}); } }; }
  if (memory) { const l = []; let at = 0; return { write: async (b) => { l.push(b.slice()); at += b.length; }, close: async () => {}, read: async (a, b) => new Uint8Array(await new Blob(l).slice(a, b).arrayBuffer()), async mend(a, b) { const x = new Uint8Array(await new Blob(l).arrayBuffer()); x.set(b, a); l.splice(0, l.length, x); }, done: async () => ({ blob: new Blob(l, { type: 'application/octet-stream' }) }), drop: async () => { l.length = 0; } }; }
  return kept(name, fresh);
}
/** One file. `from()` gives what an earlier try left of it, and then only the rest is fetched. */
async function* watched(i, count, from, { beyond = 0, gone } = {}) { const f = bundle.files[i]; let n = 0; say({ type: 'file', file: i, done: 0 }); try { for (let b; (b = from?.(n, (gone ?? f.size) - n));) { await pass(); n += b.length; count(b.length, true); say({ type: 'file', file: i, done: n }); yield b; } if (n === gone) throw new Bad(i); for await (const c of f.stream(stop.signal, n, beyond)) { await pass(); n += c.length; count(c.length); say({ type: 'file', file: i, done: n }); yield c; if (n === gone) throw new Bad(i); } } catch (e) { throw e?.code === 'damaged' ? new Bad(i) : e; } if (n !== f.size) throw new Bad(i); say({ type: 'file', file: i, done: n, whole: true }); }
// The same order gives the same zip, byte for byte, so no time of now goes in.
const whenOf = (i) => when(bundle, i);
const entryOf = (i, path, count, from, more) => ({ kind: 'file', path, size: bundle.files[i].size, mtime: whenOf(i), stream: () => watched(i, count, from?.(), more), store: true });
async function save({ files, folders = [], mode, name, handle, memory, fresh, harm }) {
  const total = files.reduce((n, i) => n + bundle.files[i].size, 0); let done = 0, told = 0, had = 0; const count = (n, here = false) => { done += n; if (here) had = done; const t = Date.now(); if (t - told > 120 || done >= total || (here && !told)) { told = t; say({ type: 'save', done, total, had, here }); } }, damaged = [], out = await target({ handle, name, memory, fresh });
  try {
    if (mode === 'one') { let crc = 0; for await (const c of watched(files[0], count, out.old)) { crc = crc32(c, crc); await out.write(c); } await out.close(); if (harm) await out.mend(0, new Uint8Array([(await out.read(0, 1))[0] ^ 255])); await check([{ start: 0, size: total, crc, file: files[0] }], out, async function* () { yield* watched(files[0], () => {}); }); return { ...(await out.done()), name, damaged }; }
    const names = zipNames(files.map((i) => bundle.files[i].path), folders), spans = [], after = files.map(() => 0); let at = 0, now = null;
    // Files that lie side by side: the pieces of the next ones are fetched while this one is packed.
    for (let k = files.length - 2; k >= 0; k--) if (files[k + 1] === files[k] + 1) after[k] = Math.min(64e6, bundle.files[files[k + 1]].size + after[k + 1]);
    if (mode === 'vhdx') return await disk();
    // A file that is damaged where it is kept is left out and named, so the others still come.
    const list = (async function* () { for (const f of names.folders) yield { kind: 'folder', path: f, mtime: whenOf() }; for (let k = 0; k < files.length; k++) yield { ...entryOf(files[k], names.files[k], count, () => { const start = at; return out.old && ((n, len) => out.old(start + n, len)); }, { beyond: after[k], gone: out.gone?.get(files[k]) }), k }; })();
    const got = new Map(), begin = (e, start) => { if (now) now.size = start - now.start; now = e ? { start, size: 0, crc: 0, k: e.k } : null; if (now) spans.push(now); };
    for await (const b of zip(list, { onEntry: begin, onBad: (e, bad) => { if (!(bad instanceof Bad)) return false; damaged.push(files[e.k]); out.broke?.(files[e.k], got.get(e.k) ?? 0); return true; } })) { if (now) now.crc = crc32(b, now.crc); await out.write(b); at += b.length; if (now?.k !== undefined && now.head) got.set(now.k, (got.get(now.k) ?? 0) + b.length); else if (now) now.head = true; }
    await out.close();
    if (harm) { const s = spans[Math.floor(spans.length / 2)], x = s.start + Math.floor(s.size / 2); await out.mend(x, new Uint8Array([(await out.read(x, x + 1))[0] ^ 255])); }
    await check(spans.filter((s) => s.k !== undefined && !damaged.includes(files[s.k])), out, async function* (s) { let left = s.size; for await (const b of zip([entryOf(files[s.k], names.files[s.k], () => {})])) { const x = b.subarray(0, Math.min(left, b.length)); left -= x.length; yield x; if (!left) return; } });
    return { ...(await out.done()), name, damaged, size: at };
    /** The same files as a disk for Windows. Where everything lies is known before the first byte, so a damaged file leaves a gap that is then taken off the list. */
    async function disk() {
      const plan = planOf(bundle, files, folders, names), head = []; let first = true;
      for await (const b of plan.pieces(async function* (e, n) {
        const k = e.k, start = at, s = { start, size: e.size, crc: 0, k }; spans.push(s); first = false;
        let n2 = 0; try { for await (const c of watched(files[k], count, out.old && ((x, len) => out.old(start + x, len)), { beyond: after[k], gone: out.gone?.get(files[k]) })) { s.crc = crc32(c, s.crc); n2 += c.length; yield c; } } catch (bad) { if (!(bad instanceof Bad)) throw bad; damaged.push(files[k]); out.broke?.(files[k], n2); const z = new Uint8Array(65536); for (; n2 < e.size; n2 += z.length) yield z.subarray(0, Math.min(z.length, e.size - n2)); }
      })) { if (first) head.push([at, b]); await out.write(b); at += b.length; }
      await out.close(); if (at !== plan.size) throw new Error('The disk came out with another size.');
      if (harm) { const s = spans[Math.floor(spans.length / 2)], x = s.start + Math.floor(s.size / 2); await out.mend(x, new Uint8Array([(await out.read(x, x + 1))[0] ^ 255])); }
      const front = { start: 0, size: head.reduce((n, [, b]) => n + b.length, 0), crc: head.reduce((c, [, b]) => crc32(b, c), 0), front: true };
      await check([front, ...spans.filter((s) => !damaged.includes(files[s.k]))], out, async function* (s) { if (s.front) for (const [, b] of head) yield b; else yield* watched(files[s.k], () => {}); });
      if (damaged.length) for (const [a, b] of plan.without(damaged.map((i) => plan.list.findIndex((e) => e.k === files.indexOf(i))))) await out.mend(a, b);
      return { ...(await out.done()), name, damaged, size: at };
    }
  } catch (e) { if (out.leave && !['torn', 'room'].includes(failed(e).code)) await out.leave(); else await out.drop().catch(() => {}); throw e; }
}
/** Reads what was written once more. A piece that came out wrong is made again, only that one. */
async function check(spans, out, again) {
  const total = spans.reduce((n, s) => n + s.size, 0); let done = 0, mended = 0;
  for (const s of spans) for (let turn = 0; ; turn++) {
    let crc = 0; for (let a = s.start; a < s.start + s.size; a += 4 << 20) { await pass(); const b = await out.read(a, Math.min(s.start + s.size, a + (4 << 20))); if (!b.length) break; crc = crc32(b, crc); if (!turn) { done += b.length; say({ type: 'check', done, total, mended }); } }
    if (crc === s.crc) break; if (turn > 2) throw Object.assign(new Error('torn'), { code: 'torn' });
    say({ type: 'mend', mended: ++mended }); let at = s.start; for await (const b of again(s)) { await out.mend(at, b); at += b.length; }
  }
  if (mended) say({ type: 'mended', mended });
}
const DO = {
  open: async ({ link }) => facts(await load(link)),
  parts: ({ files }) => [...new Set(files.flatMap((i) => bundle.files[i].parts()))],
  /** Which files are whole when these parts are there. */
  whole: ({ files, ready }) => { const r = new Set(ready); return files.map((i) => { const p = bundle.files[i].parts(); return [i, p.length ? p.filter((n) => r.has(n)).length / p.length : 1]; }); },
  from: ({ parts }) => { const r = new Set(parts); return bundle.files.flatMap((f, i) => (f.parts().every((n) => r.has(n)) ? [i] : [])); },
  async bytes({ file, most }) { const f = bundle.files[file]; if (f.size > most) throw Object.assign(new Error('large'), { code: 'large' }); const l = []; let n = 0; for await (const c of f.stream(stop.signal)) { l.push(c.slice()); n += c.length; say({ type: 'look', file, done: n, total: f.size }); } return new Blob(l, { type: f.type }); },
  save,
  /** How large the disk will be, before anything is fetched. */
  disk: ({ files, folders = [] }) => planOf(bundle, files, folders).size,
  /** Whether this browser really lets the page write to a folder of its own. Private windows often say so and then refuse. */
  async keeps() { try { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('bags', { create: true }), h = await d.getFileHandle('try', { create: true }), s = await h.createSyncAccessHandle(); const n = s.write(new Uint8Array([7]), { at: 0 }), b = new Uint8Array(1); s.read(b, { at: 0 }); s.close(); await d.removeEntry('try').catch(() => {}); return n === 1 && b[0] === 7; } catch { return false; } },
  /** How much of a bag is here already. */
  async held({ name }) { try { return (await (await (await bags()).getFileHandle(name)).getFile()).size; } catch { return 0; } },
  /** Grandma's puzzle: find a number that gives a hash with enough zeros in front. */
  puzzle({ seed, bits }) { for (let n = 0; ; n++) { const h = sodium.crypto_hash_sha256(`${seed}:${n}`); let z = 0; for (const x of h) { if (x) { z += Math.clz32(x) - 24; break; } z += 8; } if (z >= bits) return { seed, n }; } },
  pause() { if (!held) { let go; held = { promise: new Promise((ok) => { go = ok; }) }; held.go = () => { held = null; go(); }; } }, resume() { held?.go(); },
  stop() { stop.abort(); held?.go(); stop = new AbortController(); },
  async sweep({ keep = [] }) { try { const root = await navigator.storage.getDirectory(), dir = await root.getDirectoryHandle('bags', { create: true }); for await (const n of dir.keys()) if (!keep.includes(n.replace(/\.(log|bad)$/, ''))) await dir.removeEntry(n).catch(() => {}); } catch { /* this browser has no such folder */ } },
};
onmessage = async ({ data: { id, op, o } }) => { try { say({ id, value: await DO[op](o ?? {}) }); } catch (e) { say({ id, error: failed(e) }); } };
say({ type: 'up' }); // what is sent before this would be lost in some browsers
