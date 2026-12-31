// Section 6: files locked with a key of their own that is only in the link, after the "#". A link that
// begins with 1 is one file in one object. One that begins with 2 is a list of files, cut into pieces.
import { b64, concat, nameOf, text, unb64, utf8 } from './bytes.js';
import { isName, MOST, newName, open, openRangeWith, openWith, seal, sealedSize, sealWith } from './object.js';
import { hash, random } from './sodium.js';
import { PlaceError } from './places/memory.js';
import { inflate } from './squeeze.js';

export const PAGE = 'https://ding-ding-projects.github.io/material-storage/open/';
const TYPES = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', heic: 'image/heic', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac', txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json', zip: 'application/zip', html: 'text/html' };
export const typeOf = (name) => TYPES[/\.(\w+)$/.exec(name)?.[1]?.toLowerCase()] ?? 'application/octet-stream';

/** Tries the places in turn and gives { id, place, link }. */
export async function makeShare({ name, bytes, type = typeOf(name) }, places, { page = PAGE } = {}) {
  const head = utf8(JSON.stringify({ v: 1, name, type })), content = concat(head, new Uint8Array(1), bytes);
  if (content.length > MOST) throw new PlaceError('A shared file can have up to 64 MB. Export a larger one instead.', { code: 'large' });
  const key = random(32), id = newName('s'), box = sealWith(key, content); let last;
  const can = places.filter((p) => p.putShared); if (!can.length) throw new PlaceError('Connect GitHub or your own host first. A shared link needs one of them.', { code: 'place' });
  for (const p of can) try { const at = await p.putShared(id, box); return { id, place: p.id, link: `${at.page ?? page}#1.${b64(utf8(JSON.stringify(at.where)))}.${id}.${b64(key)}` }; } catch (e) { last = e; }
  throw last;
}

// ---- Several files, or a large one ----
/** What one piece holds, so that it fills its object exactly and a browser may fetch it from GitHub. */
export const CUT = 2 ** 23 - 8;
const partName = (key, i) => `s${nameOf(hash(16, key, utf8(`part ${i}`)))}`;
const listOf = ({ title, made, until, look, cut, parts, files, folders, objects }) => utf8(JSON.stringify({ v: 2, title, made, ...(until ? { until } : {}), ...(look ? { look } : {}), cut, parts, files, ...(objects?.length ? { objects } : {}), ...(folders?.length ? { folders: folders.map((p) => p.join('/')) } : {}) }));
/** Every object of a share: the list first, then its pieces. */
export const partsOf = ({ id, key, parts }) => [id, ...Array.from({ length: parts }, (_, i) => partName(typeof key === 'string' ? unb64(key) : key, i))];
/** `files`: { path: [names], size, mtime, stream() }. `put(name, bytes)` keeps one object. The list goes last, so a link never works by half.
 *  A file with `lies` is not copied: that is a list with one entry for each of its chunks, { name, key, size, off, len, plain, z } for one
 *  that is read from a locked object at a storage place, or the number of its bytes for one that is copied like the rest. */
export async function makeBundle({ title, files, folders, until, look }, put, { signal, onPart = () => {}, cut = CUT, made = Date.now() } = {}) {
  const key = random(32), id = newName('s'), total = files.reduce((n, f) => n + f.size, 0), rows = [], objects = [], known = new Map(), copied = files.reduce((n, f) => n + (f.lies ? f.lies.reduce((k, x) => k + (typeof x === 'number' ? x : 0), 0) : f.size), 0); let at = 0, held = new Uint8Array(cut), n = 0, parts = 0;
  const flush = async () => { signal?.throwIfAborted(); const name = partName(key, parts); await put(name, seal(key, name, held.subarray(0, n))); parts++; n = 0; onPart(Math.min(at, copied), copied); };
  const take = (o) => { if (!known.has(o.name)) { known.set(o.name, objects.length); objects.push([o.name, b64(o.key), o.size]); } return [known.get(o.name), o.off, o.len, o.plain, o.z ? 1 : 0]; };
  const own = async function* (f) { let x = 0; for (const c of f.lies) { const k = typeof c === 'number' ? c : c.plain; if (typeof c === 'number') yield f.read(x, x + k); x += k; } };
  for (const f of files) {
    rows.push([f.path.join('/'), f.size, Math.round(f.mtime ?? 0), at, ...(f.lies ? [f.lies.map((x) => (typeof x === 'number' ? x : take(x)))] : [])]); const from = at, want = f.lies ? f.lies.reduce((k, x) => k + (typeof x === 'number' ? x : 0), 0) : f.size;
    for await (const c of f.lies ? own(f) : f.stream()) { const b = await c; for (let i = 0; i < b.length;) { const k = Math.min(cut - n, b.length - i); held.set(b.subarray(i, i + k), n); n += k; i += k; at += k; if (n === cut) await flush(); } }
    if (at - from !== want) throw new Error('The file changed while it was read.');
  }
  if (n) await flush(); held = null;
  const list = listOf({ title, made, until, look, cut, parts, files: rows, folders, objects }); if (list.length > MOST) throw new PlaceError('That is too many files for one link.', { code: 'large' });
  await put(id, seal(key, id, list)); return { id, key: b64(key), parts, total, copied };
}
/** The same share without a copy of it: each object is made when it is asked for. `files` have read(from, to) here. */
export function planBundle({ title, files, folders, until, look }, { cut = CUT, made = Date.now() } = {}) {
  const key = random(32), id = newName('s'), rows = []; let at = 0; for (const f of files) { rows.push([f.path.join('/'), f.size, Math.round(f.mtime ?? 0), at]); at += f.size; }
  const total = at, parts = Math.ceil(total / cut), list = listOf({ title, made, until, look, cut, parts, files: rows, folders }); if (list.length > MOST) throw new PlaceError('That is too many files for one link.', { code: 'large' });
  const numbers = new Map(Array.from({ length: parts }, (_, i) => [partName(key, i), i])), first = seal(key, id, list);
  const upTo = (x) => { let a = 0, b = rows.length; while (a < b) { const m = (a + b) >> 1; if (rows[m][3] + rows[m][1] <= x) a = m + 1; else b = m; } return a; };
  return { id, key: b64(key), parts, total,
    /** How large an object will be, or undefined for a name that is not part of this share. */
    size: (name) => { if (name === id) return first.length; const i = numbers.get(name); return i === undefined ? undefined : sealedSize(Math.min(cut, total - i * cut)); },
    /** The bytes of one object, or null for a name that is not part of this share. */
    async part(name) {
      if (name === id) return first; const i = numbers.get(name); if (i === undefined) return null;
      const from = i * cut, to = Math.min(total, from + cut), out = new Uint8Array(to - from);
      for (let f = upTo(from); f < rows.length && rows[f][3] < to; f++) { const [, size, , start] = rows[f], a = Math.max(from, start), b = Math.min(to, start + size); if (a < b) out.set(await files[f].read(a - start, b - start), a - from); }
      return seal(key, name, out);
    } };
}
export const linkOf = ({ where, id, key }, page = PAGE) => `${page}#2.${b64(utf8(JSON.stringify(where)))}.${id}.${key}`;

const ok = (s) => typeof s === 'string' && /^[\w.-]{1,100}$/.test(s) && !/^\.+$/.test(s);
const bad = () => new PlaceError('That is not a whole link of Material Storage.');
export function readLink(link) {
  const m = /#([12])\.([\w-]+)\.([a-z0-9]+)\.([\w-]{43})(?:~[\w-]*)?$/.exec(String(link).trim()); let where; try { where = JSON.parse(text(unb64(m[2]))); } catch { where = null; }
  if (!where || !isName(m[3]) || m[3][0] !== 's') throw bad();
  let at;
  if (where.h) { const u = new URL(where.h); if (!/^https?:$/.test(u.protocol) || u.search || u.hash || u.username) throw bad(); const base = `${u.origin}${u.pathname.replace(/\/+$/, '')}/api/v1/shared/`; at = (n) => base + n; }
  else if (where.g?.length === 2 && where.g.every(ok)) at = (n) => `https://raw.githubusercontent.com/${where.g[0]}/${where.g[1]}/shared/${n}.bin`;
  else if (where.a?.length === 3 && where.a.slice(0, 2).every(ok) && /^\d+$/.test(where.a[2])) at = (n) => `https://github.com/${where.a[0]}/${where.a[1]}/releases/download/parts-${where.a[2]}/${n}.bin`;
  // Straight from a computer: the parts lie beside the page itself.
  else if (where.s === 1 && m[1] === '2') { const u = new URL(String(link).trim()); if (!/^https?:$/.test(u.protocol)) throw bad(); const base = new URL('p/', `${u.origin}${u.pathname}`).href; at = (n) => `${base}${n}.bin`; }
  else throw bad();
  return { v: Number(m[1]), at, url: at(m[3]), id: m[3], key: unb64(m[4]), live: where.s === 1 };
}
const clean = (s) => String(s).replace(/[\u0000-\u001f\u007f/\\]/g, '_').slice(0, 240) || 'File';
/** A name from someone else never leads out of the folder it is saved to. */
const cleanPath = (p) => String(p).split('/').filter((x) => x && x !== '.' && x !== '..').map(clean).slice(0, 60);
async function fetchPart(url, fetch, config, signal, range) {
  let res; try { res = await fetch(config.shared ? config.shared(url) : url, { signal, ...(range ? { headers: { range: `bytes=${range[0]}-${range[1] - 1}` } } : {}) }); } catch (e) { signal?.throwIfAborted(); throw new PlaceError('The shared file could not be fetched. Check the connection.', { again: true, cause: e }); }
  if (!res.ok) throw new PlaceError(res.status === 404 || res.status === 410 ? 'This link has been switched off, or it is not whole.' : 'The shared file could not be fetched.', { status: res.status });
  const b = new Uint8Array(await res.arrayBuffer()); return range && res.status !== 206 ? b.slice(...range) : b;
}
export async function openShare(link, { fetch = (...a) => globalThis.fetch(...a), config = {} } = {}) {
  const l = readLink(link); if (l.v !== 1) throw bad();
  const b = openWith(l.key, await fetchPart(l.url, fetch, config)), cut = b.indexOf(0), o = JSON.parse(text(b.subarray(0, cut)));
  return { name: clean(o.name), type: String(o.type), size: b.length - cut - 1, bytes: b.slice(cut + 1) };
}
/** A connection that breaks is tried again, for as long as `patience` lasts, so a large file goes on where it was. */
async function patient(go, { signal, onWait, patience = PATIENCE }) {
  for (let i = 0; ; i++) try { const r = await go(); if (i) onWait?.(0); return r; } catch (e) { signal?.throwIfAborted(); const again = e.again || e.status === 429 || e.status >= 500; if (!again || !onWait || i >= (e.code === 'damaged' ? 3 : patience)) throw e; onWait(i + 1, e.code === 'damaged' ? 'damaged' : e.status === 429 ? 'limit' : 'away'); await new Promise((ok) => { const t = setTimeout(ok, Math.min(30_000, 500 * 2 ** i)); signal?.addEventListener('abort', () => { clearTimeout(t); ok(); }, { once: true }); }); signal?.throwIfAborted(); }
}
const PATIENCE = 40;
/** Opens either kind of link the same way: { title, until, total, live, files: [{ name, path, type, size, mtime, stream(signal, from, beyond) }] }: from this byte on, and with so many bytes behind the file wanted next. */
export async function openBundle(link, { fetch = (...a) => globalThis.fetch(...a), config = {}, onWait, ahead = 2 } = {}) {
  const l = readLink(link);
  if (l.v === 1) { const f = await openShare(link, { fetch, config }), one = { name: f.name, path: [f.name], type: typeOf(f.name), size: f.size, mtime: 0, async* stream(_signal, from = 0) { yield f.bytes.subarray(from); }, parts: () => [] }; return { id: l.id, folders: [], title: f.name, total: f.size, files: [one], live: false }; }
  let o; const box = await fetchPart(l.url, fetch, config); o = JSON.parse(text(open(l.key, l.id, box)));
  const l0 = l.key; if (o.v !== 2 || !Array.isArray(o.files) || !(o.cut > 0 && o.cut <= MOST)) throw bad();
  // A few pieces are kept: two files often meet in one, and the next ones are fetched while this one is used.
  const near = new Map(), get = (i, signal) => { if (!near.has(i)) { const name = partName(l.key, i), p = patient(async () => { const b = await fetchPart(l.at(name), fetch, config, signal); try { return open(l.key, name, b); } catch { throw new PlaceError('A part of this file is damaged where it is kept.', { code: 'damaged', again: true }); } }, { signal, onWait }); near.set(i, p); p.catch(() => near.delete(i)); while (near.size > ahead + 2) near.delete(near.keys().next().value); } return near.get(i); };
  const piece = (i, signal, end) => { const p = get(i, signal); for (let k = i + 1; k <= Math.min(end, i + ahead); k++) get(k, signal); return p; };
  // Files that were not copied for this share: their chunks lie in locked objects at a storage place, and each has its key in the list.
  const objects = (o.objects ?? []).map(([name, k, size]) => { if (!/^p[a-z2-7]{26}$/.test(name) || !(size > 0)) throw bad(); return { name, key: unb64(k), size }; });
  const near2 = new Map(), chunk = (c, signal) => { const [n, off, len, plain, z] = c, w = objects[n], id = `${n} ${off}`; if (!w) throw bad();
    if (!near2.has(id)) { const p = patient(async () => { try { const b = await openRangeWith(w.key, w.size, off, len, (a, b) => (a ? fetchPart(l.at(w.name), fetch, config, signal, [a, b]) : (w.head ??= fetchPart(l.at(w.name), fetch, config, undefined, [a, b]).catch((e) => { w.head = undefined; throw e; })))), out = z ? await inflate(b) : b; if (out.length !== plain) throw new Error('length'); return out; } catch (e) { if (e instanceof PlaceError) throw e; signal?.throwIfAborted(); throw new PlaceError('A part of this file is damaged where it is kept.', { code: 'damaged', again: true }); } }, { signal, onWait }); near2.set(id, p); p.catch(() => near2.delete(id)); while (near2.size > ahead + 3) near2.delete(near2.keys().next().value); } return near2.get(id); };
  const used = new Set(), files = o.files.map(([p, size, mtime, at, runs]) => {
    let path = cleanPath(p); if (!path.length) path = ['File']; for (let i = 2, b = path.at(-1); used.has(path.join('/').toLowerCase()); i++) { const d = b.lastIndexOf('.'); path[path.length - 1] = d > 0 ? `${b.slice(0, d)} (${i})${b.slice(d)}` : `${b} (${i})`; } used.add(path.join('/').toLowerCase());
    return { name: path.at(-1), path, type: typeOf(path.at(-1)), size: Number(size), mtime: Number(mtime), async* stream(signal, from = 0, beyond = 0) {
        if (!runs) { yield* copied(at + from, size - from, signal, beyond); return; } let x = at, all = 0;
        for (let i = 0; i < runs.length; i++) { const r = runs[i], own = typeof r === 'number', n = own ? r : r[3], skip = Math.max(0, from - all); if (skip >= n) { if (own) x += n; all += n; continue; } if (own) { yield* copied(x + skip, r - skip, signal); x += r; all += r; continue; } const c = chunk(r, signal); for (let k = i + 1; k <= i + ahead + 1 && Array.isArray(runs[k]); k++) chunk(runs[k], signal); const b = await c; all += b.length; yield skip ? b.subarray(skip) : b; }
        if (all !== size) throw bad();
      },
      /** The names of the objects this file lies in. */
      parts: () => { const l = new Set(), own = runs ? runs.reduce((n, r) => n + (typeof r === 'number' ? r : 0), 0) : size; for (let i = Math.floor(at / o.cut); own && i <= Math.floor((at + own - 1) / o.cut); i++) l.add(partName(l0, i)); for (const r of runs ?? []) if (Array.isArray(r) && objects[r[0]]) l.add(objects[r[0]].name); return [...l]; } };
  });
  const lastPart = (o.parts > 0 ? o.parts : 1) - 1; async function* copied(at, size, signal, beyond = 0) { const near = Math.floor((at + size - 1) / o.cut), end = Math.max(near, Math.min(lastPart, Math.floor((at + size + beyond - 1) / o.cut))); for (let x = at; x < at + size;) { const i = Math.floor(x / o.cut), from = x - i * o.cut, k = Math.min(o.cut - from, at + size - x), b = await piece(i, signal, end); if (b.length < from + k) throw new PlaceError('This link has been switched off, or it is not whole.'); yield b.subarray(from, from + k); x += k; } }
  return { id: l.id, title: clean(o.title ?? 'Files'), made: o.made, until: o.until, look: o.look, folders: (o.folders ?? []).map(cleanPath).filter((p) => p.length), total: files.reduce((n, f) => n + f.size, 0), files, live: l.live };
}
