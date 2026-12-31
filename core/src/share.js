// Section 6: files locked with a key of their own that is only in the link, after the "#". A link that
// begins with 1 is one file in one object. One that begins with 2 is a list of files, cut into pieces.
import { b64, concat, nameOf, text, unb64, utf8 } from './bytes.js';
import { isName, MOST, newName, open, openWith, seal, sealedSize, sealWith } from './object.js';
import { hash, random } from './sodium.js';
import { PlaceError } from './places/memory.js';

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
const listOf = ({ title, made, until, look, cut, parts, files, folders }) => utf8(JSON.stringify({ v: 2, title, made, ...(until ? { until } : {}), ...(look ? { look } : {}), cut, parts, files, ...(folders?.length ? { folders: folders.map((p) => p.join('/')) } : {}) }));
/** Every object of a share: the list first, then its pieces. */
export const partsOf = ({ id, key, parts }) => [id, ...Array.from({ length: parts }, (_, i) => partName(typeof key === 'string' ? unb64(key) : key, i))];
/** `files`: { path: [names], size, mtime, stream() }. `put(name, bytes)` keeps one object. The list goes last, so a link never works by half. */
export async function makeBundle({ title, files, folders, until, look }, put, { signal, onPart = () => {}, cut = CUT, made = Date.now() } = {}) {
  const key = random(32), id = newName('s'), total = files.reduce((n, f) => n + f.size, 0), rows = []; let at = 0, held = new Uint8Array(cut), n = 0, parts = 0;
  const flush = async () => { signal?.throwIfAborted(); const name = partName(key, parts); await put(name, seal(key, name, held.subarray(0, n))); parts++; n = 0; onPart(Math.min(at, total), total); };
  for (const f of files) {
    rows.push([f.path.join('/'), f.size, Math.round(f.mtime ?? 0), at]); const from = at;
    for await (const c of f.stream()) { const b = await c; for (let i = 0; i < b.length;) { const k = Math.min(cut - n, b.length - i); held.set(b.subarray(i, i + k), n); n += k; i += k; at += k; if (n === cut) await flush(); } }
    if (at - from !== f.size) throw new Error('The file changed while it was read.');
  }
  if (n) await flush(); held = null;
  const list = listOf({ title, made, until, look, cut, parts, files: rows, folders }); if (list.length > MOST) throw new PlaceError('That is too many files for one link.', { code: 'large' });
  await put(id, seal(key, id, list)); return { id, key: b64(key), parts, total };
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
async function fetchPart(url, fetch, config, signal) {
  let res; try { res = await fetch(config.shared ? config.shared(url) : url, { signal }); } catch (e) { signal?.throwIfAborted(); throw new PlaceError('The shared file could not be fetched. Check the connection.', { again: true, cause: e }); }
  if (!res.ok) throw new PlaceError(res.status === 404 || res.status === 410 ? 'This link has been switched off, or it is not whole.' : 'The shared file could not be fetched.', { status: res.status });
  return new Uint8Array(await res.arrayBuffer());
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
/** Opens either kind of link the same way: { title, until, total, live, files: [{ name, path, type, size, mtime, stream(signal) }] }. */
export async function openBundle(link, { fetch = (...a) => globalThis.fetch(...a), config = {}, onWait, ahead = 2 } = {}) {
  const l = readLink(link);
  if (l.v === 1) { const f = await openShare(link, { fetch, config }), one = { name: f.name, path: [f.name], type: typeOf(f.name), size: f.size, mtime: 0, async* stream() { yield f.bytes; }, parts: () => [] }; return { id: l.id, folders: [], title: f.name, total: f.size, files: [one], live: false }; }
  let o; const box = await fetchPart(l.url, fetch, config); o = JSON.parse(text(open(l.key, l.id, box)));
  const l0 = l.key; if (o.v !== 2 || !Array.isArray(o.files) || !(o.cut > 0 && o.cut <= MOST)) throw bad();
  // A few pieces are kept: two files often meet in one, and the next ones are fetched while this one is used.
  const near = new Map(), get = (i, signal) => { if (!near.has(i)) { const name = partName(l.key, i), p = patient(async () => { const b = await fetchPart(l.at(name), fetch, config, signal); try { return open(l.key, name, b); } catch { throw new PlaceError('A part of this file is damaged where it is kept.', { code: 'damaged', again: true }); } }, { signal, onWait }); near.set(i, p); p.catch(() => near.delete(i)); while (near.size > ahead + 2) near.delete(near.keys().next().value); } return near.get(i); };
  const piece = (i, signal, end) => { const p = get(i, signal); for (let k = i + 1; k <= Math.min(end, i + ahead); k++) get(k, signal); return p; };
  const used = new Set(), files = o.files.map(([p, size, mtime, at]) => {
    let path = cleanPath(p); if (!path.length) path = ['File']; for (let i = 2, b = path.at(-1); used.has(path.join('/').toLowerCase()); i++) { const d = b.lastIndexOf('.'); path[path.length - 1] = d > 0 ? `${b.slice(0, d)} (${i})${b.slice(d)}` : `${b} (${i})`; } used.add(path.join('/').toLowerCase());
    return { name: path.at(-1), path, type: typeOf(path.at(-1)), size: Number(size), mtime: Number(mtime), async* stream(signal) { for (let x = at; x < at + size;) { const i = Math.floor(x / o.cut), from = x - i * o.cut, k = Math.min(o.cut - from, at + size - x), b = await piece(i, signal, Math.floor((at + size - 1) / o.cut)); if (b.length < from + k) throw new PlaceError('This link has been switched off, or it is not whole.'); yield b.subarray(from, from + k); x += k; } },
      /** The names of the objects this file lies in. */
      parts: () => { const l = []; for (let i = Math.floor(at / o.cut); size && i <= Math.floor((at + size - 1) / o.cut); i++) l.push(partName(l0, i)); return l; } };
  });
  return { id: l.id, title: clean(o.title ?? 'Files'), made: o.made, until: o.until, look: o.look, folders: (o.folders ?? []).map(cleanPath).filter((p) => p.length), total: files.reduce((n, f) => n + f.size, 0), files, live: l.live };
}
