// Files going out: as they are, or packed. Zip and tar are written while they are read, so their size does
// not matter. 7z, xz and bzip2 come from 7-Zip itself, which needs everything in memory first.
import { concat, utf8 } from './bytes.js';

const GB = 2 ** 30;
/** `most`: how much can go in. `lock`: whether it can have a password. `one`: packs one file, not a folder. */
export const FORMATS = [
  { id: 'plain', ext: '', name: 'As they are' },
  { id: 'zip', ext: 'zip', name: 'Zip', lock: true, most: 1.5 * GB },
  { id: '7z', ext: '7z', name: '7z', lock: true, most: 1.5 * GB, heavy: true },
  { id: 'tar', ext: 'tar', name: 'Tar' },
  { id: 'tar.gz', ext: 'tar.gz', name: 'Tar, gzip' },
  { id: 'tar.xz', ext: 'tar.xz', name: 'Tar, xz', most: 1.5 * GB, heavy: true },
  { id: 'tar.bz2', ext: 'tar.bz2', name: 'Tar, bzip2', most: 1.5 * GB, heavy: true },
  { id: 'tar.zst', ext: 'tar.zst', name: 'Tar, Zstandard', needs: 'zstd' },
  { id: 'tar.br', ext: 'tar.br', name: 'Tar, Brotli', needs: 'brotli' },
  { id: 'tar.lz4', ext: 'tar.lz4', name: 'Tar, LZ4' },
  { id: 'gz', ext: 'gz', name: 'Gzip', one: true },
];
const extOf = (id) => FORMATS.find((f) => f.id === id).ext;

// ---- CRC-32 ----
const T = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crcOf = (b, c = 0) => { c = ~c; for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };

// ---- Zip ----
const le = (...xs) => { const b = new Uint8Array(xs.reduce((n, [s]) => n + s, 0)), v = new DataView(b.buffer); let at = 0; for (const [s, x] of xs) { if (s === 2) v.setUint16(at, x, true); else if (s === 4) v.setUint32(at, x, true); else v.setBigUint64(at, BigInt(x), true); at += s; } return b; };
const dos = (ms) => { const d = new Date(Math.min(Math.max(ms, Date.UTC(1980, 0, 2)), Date.UTC(2107, 0, 1))); return [(d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()]; };
const PACKED = /\.(zip|7z|gz|xz|bz2|zst|br|rar|jpe?g|png|webp|gif|heic|avif|mp[34]|m4[av]|mov|mkv|webm|ogg|flac|docx|xlsx|pptx|epub|apk|jar)$/i;
/** `list` gives { kind, path, mtime, size, stream() }. Every size is written as 64 bits, so 4 GB is no wall. */
/** `onEntry(e, start)` says where each one begins, and at the end with null. `onBad(e, error)` may let one go that cannot be read: it is then not in the list of the zip. */
export async function* zip(list, { onEntry, onBad } = {}) {
  let at = 0; const dirs = [];
  for await (const e of list) {
    const folder = e.kind === 'folder', name = utf8(e.path.join('/') + (folder ? '/' : '')), [time, day] = dos(e.mtime ?? 0), how = folder || !e.size || e.store || PACKED.test(e.path.at(-1)) ? 0 : 8, flags = 0x0800 | (folder ? 0 : 8), start = at;
    const head = concat(le([4, 0x04034b50], [2, 45], [2, flags], [2, how], [2, time], [2, day], [4, 0], [4, folder ? 0 : 0xffffffff], [4, folder ? 0 : 0xffffffff], [2, name.length], [2, folder ? 0 : 20]), name, folder ? new Uint8Array(0) : le([2, 1], [2, 16], [8, 0], [8, 0]));
    onEntry?.(e, start); yield head; at += head.length; let crc = 0, size = 0, small = 0;
    if (!folder) try {
      const plain = (async function* () { for await (const c of e.stream()) { const b = await c; crc = crcOf(b, crc); size += b.length; yield b; } })();
      for await (const b of how ? through(plain, new CompressionStream('deflate-raw')) : plain) { small += b.length; yield b; }
      const tail = le([4, 0x08074b50], [4, crc], [8, small], [8, size]); yield tail; at += small + tail.length;
    } catch (x) { at += small; if (!onBad?.(e, x)) throw x; continue; }
    dirs.push([name, flags, how, time, day, crc, small, size, start, folder]);
  }
  const from = at; onEntry?.(null, at);
  for (const [name, flags, how, time, day, crc, small, size, start, folder] of dirs) { const b = concat(le([4, 0x02014b50], [2, 0x031e], [2, 45], [2, flags], [2, how], [2, time], [2, day], [4, crc], [4, 0xffffffff], [4, 0xffffffff], [2, name.length], [2, 28], [2, 0], [2, 0], [2, 0], [4, folder ? 0x41ed0010 : 0x81a40000], [4, 0xffffffff]), name, le([2, 1], [2, 24], [8, size], [8, small], [8, start])); yield b; at += b.length; }
  yield concat(le([4, 0x06064b50], [8, 44], [2, 0x031e], [2, 45], [4, 0], [4, 0], [8, dirs.length], [8, dirs.length], [8, at - from], [8, from]), le([4, 0x07064b50], [4, 0], [8, at], [4, 1]), le([4, 0x06054b50], [2, 0], [2, 0], [2, 0xffff], [2, 0xffff], [4, 0xffffffff], [4, 0xffffffff], [2, 0]));
}

// ---- Tar ----
function block(name, size, mtime, type) {
  const b = new Uint8Array(512), put = (s, i) => b.set(utf8(s), i), oct = (n, l) => `${Math.max(0, Math.floor(n)).toString(8).padStart(l - 1, '0')}\0`;
  put(name.slice(0, 100), 0); put(oct(type === '5' ? 0o755 : 0o644, 8), 100); put(oct(0, 8), 108); put(oct(0, 8), 116); put(size < 8 ** 11 ? oct(size, 12) : '00000000000\0', 124); put(oct(mtime / 1000, 12), 136); put('        ', 148); put(type, 156); put('ustar\x0000', 257);
  put(`${b.reduce((n, x) => n + x, 0).toString(8).padStart(6, '0')}\0 `, 148); return b;
}
const fill = (n) => new Uint8Array((512 - (n % 512)) % 512);
const pax = (o) => Object.entries(o).map(([k, v]) => { const rest = ` ${k}=${v}\n`, len = utf8(rest).length; let n = len + String(len).length; if (String(n).length + len !== n) n = len + String(n).length; return `${n}${rest}`; }).join('');
export async function* tar(list) {
  for await (const e of list) {
    const folder = e.kind === 'folder', name = e.path.join('/') + (folder ? '/' : ''), size = folder ? 0 : e.size, more = {};
    if (utf8(name).length > 100 || /[^\x20-\x7e]/.test(name)) more.path = name; if (size >= 8 ** 11) more.size = size;
    if (Object.keys(more).length) { const p = utf8(pax(more)); yield concat(block('PaxHeader', p.length, e.mtime ?? 0, 'x'), p, fill(p.length)); }
    yield block(name.replace(/[^\x20-\x7e]/g, '_'), size, e.mtime ?? 0, folder ? '5' : '0');
    if (!folder) { for await (const c of e.stream()) yield await c; const f = fill(size); if (f.length) yield f; }
  }
  yield new Uint8Array(1024);
}

/** Runs pieces through a stream of the platform. */
export async function* through(pieces, { readable, writable }) {
  const w = writable.getWriter(), r = readable.getReader(); let bad;
  const feed = (async () => { try { for await (const p of pieces) { await w.ready; await w.write(p); } await w.close(); } catch (e) { bad = e; await w.abort(e).catch(() => {}); } })();
  try { for (;;) { const { done, value } = await r.read().catch((e) => { throw bad ?? e; }); if (done) break; yield value; } await feed; if (bad) throw bad; } finally { await r.cancel().catch(() => {}); }
}

// ---- LZ4 frames: blocks that are copied or packed with a small greedy search ----
const rotl = (x, r) => (x << r) | (x >>> (32 - r)), P1 = 0x9e3779b1, P2 = 0x85ebca77, P3 = 0xc2b2ae3d, P4 = 0x27d4eb2f, P5 = 0x165667b1;
function xxh(b, seed = 0) { let h = (seed + P5) | 0; let i = 0; const v = new DataView(b.buffer, b.byteOffset, b.length); if (b.length >= 16) { let a = (seed + P1 + P2) | 0, c = (seed + P2) | 0, d = seed | 0, e = (seed - P1) | 0; const m = (x, y) => Math.imul(rotl((x + Math.imul(y, P2)) | 0, 13), P1); for (; i <= b.length - 16; i += 16) { a = m(a, v.getUint32(i, true)); c = m(c, v.getUint32(i + 4, true)); d = m(d, v.getUint32(i + 8, true)); e = m(e, v.getUint32(i + 12, true)); } h = (rotl(a, 1) + rotl(c, 7) + rotl(d, 12) + rotl(e, 18)) | 0; } h = (h + b.length) | 0; for (; i <= b.length - 4; i += 4) h = Math.imul(rotl((h + Math.imul(v.getUint32(i, true), P3)) | 0, 17), P4); for (; i < b.length; i++) h = Math.imul(rotl((h + Math.imul(b[i], P5)) | 0, 11), P1); h ^= h >>> 15; h = Math.imul(h, P2); h ^= h >>> 13; h = Math.imul(h, P3); return (h ^ (h >>> 16)) >>> 0; }
function lz4Block(s) {
  const out = new Uint8Array(s.length), seen = new Int32Array(65536).fill(-1), v = new DataView(s.buffer, s.byteOffset, s.length); let o = 0, i = 0, from = 0; const end = s.length;
  const put = (lit, len, off) => { const need = len + 9 + (len / 255 | 0) + (lit / 255 | 0); if (o + need + 8 > out.length) return false; const t = o++; out[t] = Math.min(len, 15) << 4; if (len >= 15) { let n = len - 15; while (n >= 255) { out[o++] = 255; n -= 255; } out[o++] = n; } out.set(s.subarray(from, from + len), o); o += len; if (off) { out[o++] = off & 255; out[o++] = off >> 8; let m = lit - 4; out[t] |= Math.min(m, 15); if (m >= 15) { m -= 15; while (m >= 255) { out[o++] = 255; m -= 255; } out[o++] = m; } } return true; };
  while (i < end - 12) { const x = v.getUint32(i, true), h = Math.imul(x, 2654435761) >>> 16, p = seen[h]; seen[h] = i; if (p < 0 || i - p > 65535 || v.getUint32(p, true) !== x) { i++; continue; } let m = 4; while (i + m < end - 5 && s[p + m] === s[i + m]) m++; if (!put(m, i - from, i - p)) return null; i += m; from = i; }
  return put(0, end - from, 0) ? out.subarray(0, o) : null;
}
async function* even(pieces, size) { let have = [], n = 0; for await (const p of pieces) { have.push(p); n += p.length; while (n >= size) { const b = concat(...have); yield b.slice(0, size); have = [b.slice(size)]; n -= size; } } if (n) yield concat(...have); }
export async function* lz4(pieces) { const d = new Uint8Array([0x60, 0x60]); yield new Uint8Array([4, 0x22, 0x4d, 0x18, ...d, (xxh(d) >> 8) & 255]); for await (const b of even(pieces, 1 << 20)) { const s = lz4Block(b); yield s && s.length < b.length ? concat(le([4, s.length]), s) : concat(le([4, (b.length | 0x80000000) >>> 0]), b); } yield new Uint8Array(4); }

// ---- 7-Zip ----
async function* sevenZip(load, kind, list, { name, password, level, step }) {
  const make = await load('7z'), said = [], z = await make({ print: (s) => said.push(s), printErr: (s) => said.push(s) }), fs = z.FS;
  const put = async (path, pieces) => { const f = fs.open(path, 'w+'); try { for await (const p of pieces) { const b = await p; fs.write(f, b, 0, b.length); } } finally { fs.close(f); } };
  const args = [`-mx=${level ?? 5}`]; let ext = kind;
  if (kind === '7z' || kind === 'zip') {
    fs.mkdir('/in'); for (const e of list) { const p = `/in/${e.path.join('/')}`; if (e.kind === 'folder') fs.mkdir(p); else { await put(p, e.stream()); fs.utime?.(p, e.mtime, e.mtime); } }
    if (password) args.push(`-p${password}`, kind === '7z' ? '-mhe=on' : '-mem=AES256'); if (kind === 'zip') args.push('-tzip', '-mcu=on'); fs.chdir('/in'); args.push('/out', '--', '*');
  } else { fs.mkdir('/in'); await put(`/in/${name}.tar`, tar(list)); ext = kind === 'tar.xz' ? 'xz' : 'bzip2'; args.push(`-t${ext}`, '/out', `/in/${name}.tar`); fs.chdir('/in'); }
  await step({ detail: 'packing' }); z.callMain(['a', ...args]);
  const out = ['/out', `/out.${ext}`, '/out.7z', '/out.zip', '/out.xz', '/out.bz2'].find((p) => { try { return fs.stat(p).size > 0; } catch { return false; } });
  if (!out) throw new Error(`7-Zip could not pack this. ${said.filter((l) => /error/i.test(l)).join(' ')}`.trim());
  const size = fs.stat(out).size, f = fs.open(out, 'r'); for (let i = 0; i < size; i += 1 << 20) { const b = new Uint8Array(Math.min(1 << 20, size - i)); fs.read(f, b, 0, b.length, i); yield b; } fs.close(f);
}

const bareName = (e) => e.path.at(-1);
/** `out` is where it goes: file(path, { mtime }) gives { write(bytes), close() }. */
export async function exportAs(format, list, out, { password, level, total = 0, step = async () => {}, signal, load } = {}) {
  const f = FORMATS.find((x) => x.id === format); if (!f) throw new Error('That format is not known.');
  if (f.one && (list.length !== 1 || list[0].kind !== 'file')) throw new Error('Gzip holds one file. Use Tar, gzip for a folder.');
  if (password && !f.lock) throw new Error('This format cannot have a password. Zip and 7z can.');
  if (f.most && (f.heavy || password) && total > f.most) throw new Error('This format works with up to 1.5 GB. Use Zip without a password, or Tar.');
  let done = 0, n = 0; const files = list.filter((e) => e.kind === 'file').length;
  const counted = list.map((e) => (e.kind === 'folder' ? e : { ...e, stream: async function* () { for await (const c of e.stream()) { const b = await c; signal?.throwIfAborted(); done += b.length; await step({ done, total, item: bareName(e), items: { done: n, total: files } }); yield b; } n++; } }));
  if (format === 'plain') { for (const e of counted) { if (e.kind === 'folder') { await out.folder?.(e.path, e); continue; } const w = await out.file(e.path, e); try { for await (const b of e.stream()) await w.write(b); } catch (x) { await w.abort?.(); throw x; } await w.close(); } return { files }; }
  const name = out.name ?? bareName(list[0]), base = name.replace(/\.tar(\..+)?$/, ''), path = [f.one ? `${bareName(list[0])}.gz` : `${base}.${extOf(format)}`];
  const pieces = f.one ? through(counted[0].stream(), new CompressionStream('gzip'))
    : format === 'zip' && !password ? zip(counted) : f.heavy || password ? sevenZip(load, format, counted, { name: base, password, level, step })
      : format === 'tar' ? tar(counted) : format === 'tar.gz' ? through(tar(counted), new CompressionStream('gzip')) : format === 'tar.lz4' ? lz4(tar(counted)) : (await load(f.needs))(tar(counted), level);
  const w = await out.file(path, { mtime: Date.now() }); try { for await (const b of pieces) { signal?.throwIfAborted(); await w.write(b); } } catch (e) { await w.abort?.(); throw e; } await w.close();
  return { files, path };
}
