// A Windows disk file (VHDX) with files in it, written from front to back like a zip: no disk is attached, no program of
// Windows is needed and no administrator. Inside is one exFAT volume, which Windows opens by itself. Every size is known
// before the first byte, so the whole layout is planned first and the same files always give the same disk, byte for byte.
import { concat, utf8 } from './bytes.js';
import { sodium } from './sodium.js';

const MB = 1 << 20, SECTOR = 512, KB = 1024;
const C32 = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0x82f63b78 ^ (n >>> 1) : n >>> 1; return n; }), Z32 = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc = (T, b) => { let c = ~0; for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
const view = (b) => new DataView(b.buffer, b.byteOffset, b.length), u64 = (v, at, n) => v.setBigUint64(at, BigInt(n), true), up = (n, to) => Math.ceil(n / to) * to;
/** A GUID from its usual writing, in the order of bytes that disks use. */
const guid = (s) => { const h = s.replace(/-/g, ''), b = new Uint8Array(16).map((_, i) => parseInt(h.slice(i * 2, i * 2 + 2), 16)); return new Uint8Array([b[3], b[2], b[1], b[0], b[5], b[4], b[7], b[6], ...b.slice(8)]); };
const wide = (s) => { const b = new Uint8Array(s.length * 2); for (let i = 0; i < s.length; i++) { b[i * 2] = s.charCodeAt(i) & 255; b[i * 2 + 1] = s.charCodeAt(i) >> 8; } return b; };

// ---- exFAT ----
/** Capital letters as the volume itself lists them. Only letters that have been settled for decades, so every browser makes the same list. */
const CAPS = (() => { const t = new Uint16Array(65536).map((_, i) => i); for (const [a, b] of [[0x61, 0x7b], [0xe0, 0x587], [0x1e00, 0x2000], [0x2170, 0x2180], [0x24d0, 0x24ea], [0xff41, 0xff5b]]) for (let i = a; i < b; i++) { const u = String.fromCharCode(i).toUpperCase(); if (u.length === 1) t[i] = u.charCodeAt(0); } return t; })();
function capsTable() { const o = []; for (let i = 0; i < 65536;) { let n = 0; while (i + n < 65536 && CAPS[i + n] === i + n && n < 65535) n++; if (n > 2) { o.push(0xffff, n); i += n; } else o.push(CAPS[i++]); } const b = new Uint8Array(o.length * 2), v = view(b); o.forEach((x, i) => v.setUint16(i * 2, x, true)); return b; }
const capsOf = (n) => { let s = ''; for (let i = 0; i < n.length; i++) s += String.fromCharCode(CAPS[n.charCodeAt(i)]); return s; };
const sum32 = (b, skip = () => false) => { let c = 0; for (let i = 0; i < b.length; i++) if (!skip(i)) c = ((c << 31) | (c >>> 1)) + b[i] >>> 0; return c >>> 0; };
const sum16 = (b, skip = () => false) => { let c = 0; for (let i = 0; i < b.length; i++) if (!skip(i)) c = (((c << 15) | (c >>> 1)) + b[i]) & 0xffff; return c; };
const stamp = (ms) => { const d = new Date(Math.min(Math.max(ms || 0, Date.UTC(1980, 0, 1)), Date.UTC(2107, 11, 31))); return ((d.getUTCFullYear() - 1980) << 25 | (d.getUTCMonth() + 1) << 21 | d.getUTCDate() << 16 | d.getUTCHours() << 11 | d.getUTCMinutes() << 5 | d.getUTCSeconds() >> 1) >>> 0; };
/** The rows that describe one file or folder. */
function rows(e) {
  const names = Math.ceil(e.name.length / 15), b = new Uint8Array(32 * (2 + names)), v = view(b), t = stamp(e.mtime); b[0] = 0x85; b[1] = 1 + names; v.setUint16(4, e.kids ? 0x10 : 0x20, true); for (const i of [8, 12, 16]) v.setUint32(i, t, true); for (const i of [22, 23, 24]) b[i] = 0x80;
  b[32] = 0xc0; b[33] = e.first ? 3 : 1; b[35] = e.name.length; v.setUint16(36, sum16(wide(capsOf(e.name))), true); u64(v, 40, e.length); v.setUint32(52, e.first ?? 0, true); u64(v, 56, e.length);
  for (let i = 0; i < names; i++) { b[64 + i * 32] = 0xc1; b.set(wide(e.name.slice(i * 15, i * 15 + 15)), 66 + i * 32); } v.setUint16(2, sum16(b, (i) => i === 2 || i === 3), true); return b;
}
const short = (n, room = 255) => { if (n.length <= room) return n; const d = n.lastIndexOf('.'), end = d > 0 && n.length - d <= 20 ? n.slice(d) : ''; return n.slice(0, room - end.length).replace(/[\ud800-\udbff]$/, '') + end; };

/**
 * `list`: { kind, path, size, mtime }, with names Windows takes. Gives the size of the file and where each one of the list
 * begins in it, and `pieces(open)` writes it: open(entry, n) gives the bytes of the n-th of the list, exactly as many as it said.
 */
export function planDisk(list, { title = 'Files', seed = '', mtime = 0 } = {}) {
  const mark = (n) => { const b = sodium.crypto_generichash(16, `${seed} ${n} ${list.length}`).slice(); b[7] = (b[7] & 15) | 0x40; b[8] = (b[8] & 63) | 0x80; return b; };
  // ---- What is in which folder. Names that differ only in capitals are one folder, and two files never share a name. ----
  const root = { kids: new Map(), name: '', mtime }, way = (p, t) => p.reduce((d, n) => { const k = capsOf(short(n)); let x = d.kids.get(k); if (!x?.kids) { x = { name: free(d, short(n)), kids: new Map(), mtime: t }; d.kids.set(capsOf(x.name), x); } return x; }, root);
  function free(d, n) { if (!d.kids.has(capsOf(n))) return n; const i = n.lastIndexOf('.'), a = i > 0 ? n.slice(0, i) : n, z = i > 0 ? n.slice(i) : ''; for (let k = 2; ; k++) { const m = ` (${k})${z}`, x = a.slice(0, 255 - m.length) + m; if (!d.kids.has(capsOf(x))) return x; } }
  const files = []; for (const e of list) if (e.kind === 'folder') way(e.path, e.mtime ?? mtime); for (const [k, e] of list.entries()) if (e.kind !== 'folder') { const d = way(e.path.slice(0, -1), mtime), f = { name: free(d, short(e.path.at(-1))), mtime: e.mtime ?? mtime, length: e.size, k, e }; d.kids.set(capsOf(f.name), f); files.push(f); }
  const dirs = []; (function walk(d) { dirs.push(d); d.rows = [...d.kids.values()].reduce((n, x) => n + 32 * (2 + Math.ceil(x.name.length / 15)), 0); for (const x of d.kids.values()) if (x.kids) walk(x); })(root);
  const data = files.reduce((n, f) => n + f.length, 0), cluster = data > 32 * 1024 * MB ? 128 * KB : data > 200 * MB ? 32 * KB : 4 * KB, inC = (n) => Math.ceil(n / cluster), caps = capsTable();
  // ---- Where everything lies. Room for more is there too and costs nothing, because it is not in the file until it is used. ----
  let count = 0; const used = inC(caps.length) + dirs.reduce((n, d) => n + Math.max(1, inC(d.rows + (d === root ? 96 : 0) + 32)), 0) + files.reduce((n, f) => n + inC(f.length), 0); count = used + inC(Math.max(64 * MB, data / 10)); count += inC(Math.ceil((count + 64) / 8));
  const fatAt = MB / 2, fatLen = up((count + 2) * 4, SECTOR), heap = up(fatAt + fatLen, MB), volume = heap + count * cluster, disk = up(MB + volume, MB) + MB, map = new Uint8Array(Math.ceil(count / 8)); let next = 2; const take = (n) => { const c = next; next += n; return c; }, placeOf = (c) => MB + heap + (c - 2) * cluster;
  const mapAt = take(inC(map.length)), capsAt = take(inC(caps.length)); for (const d of dirs) { d.length = Math.max(1, inC(d.rows + (d === root ? 96 : 0) + 32)) * cluster; d.first = take(d.length / cluster); } for (const f of files) { f.first = f.length ? take(inC(f.length)) : undefined; f.at = f.length ? placeOf(f.first) : 0; }
  for (let i = 0; i < next - 2; i++) map[i >> 3] |= 1 << (i & 7);
  const fat = new Uint32Array((fatLen / 4) | 0); fat[0] = 0xfffffff8; fat[1] = 0xffffffff; for (const [a, n] of [[mapAt, inC(map.length)], [capsAt, inC(caps.length)], [root.first, root.length / cluster]]) for (let i = 0; i < n; i++) fat[a + i] = i === n - 1 ? 0xffffffff : a + i + 1;
  const boot = new Uint8Array(12 * SECTOR), bv = view(boot); boot.set([0xeb, 0x76, 0x90]); boot.set(utf8('EXFAT   '), 3); u64(bv, 64, MB / SECTOR); u64(bv, 72, volume / SECTOR); for (const [at, n] of [[80, fatAt / SECTOR], [84, fatLen / SECTOR], [88, heap / SECTOR], [92, count], [96, root.first]]) bv.setUint32(at, n, true); boot.set(mark('volume').slice(0, 4), 100); bv.setUint16(104, 0x0100, true); boot[108] = 9; boot[109] = Math.log2(cluster / SECTOR); boot[110] = 1; boot[111] = 0x80; boot[112] = Math.floor(((next - 2) / count) * 100); boot.fill(0xf4, 120, 510); for (let s = 0; s < 9; s++) { boot[s * SECTOR + 510] = 0x55; boot[s * SECTOR + 511] = 0xaa; }
  const bs = sum32(boot.subarray(0, 11 * SECTOR), (i) => i === 106 || i === 107 || i === 112); for (let i = 0; i < 128; i++) bv.setUint32(11 * SECTOR + i * 4, bs, true);
  const label = short(title.replace(/["*/:<>?\\|\u0000-\u001f]/g, ' ').trim() || 'Files', 11), rootHead = new Uint8Array(96), rv = view(rootHead); rootHead[0] = 0x83; rootHead[1] = label.length; rootHead.set(wide(label), 2); rootHead[32] = 0x81; rv.setUint32(52, mapAt, true); u64(rv, 56, map.length); rootHead[64] = 0x82; rv.setUint32(68, sum32(caps), true); rv.setUint32(84, capsAt, true); u64(rv, 88, caps.length);
  // ---- The list of partitions, in front and once more at the end. ----
  const sectors = disk / SECTOR, parts = new Uint8Array(32 * SECTOR), pv = view(parts); parts.set(guid('EBD0A0A2-B9E5-4433-87C0-68B6B72699C7')); parts.set(mark('partition'), 16); u64(pv, 32, MB / SECTOR); u64(pv, 40, (MB + volume) / SECTOR - 1); parts.set(wide('Files'), 56); const pc = crc(Z32, parts);
  const gpt = (mine, other, at) => { const b = new Uint8Array(SECTOR), v = view(b); b.set(utf8('EFI PART')); v.setUint32(8, 0x10000, true); v.setUint32(12, 92, true); u64(v, 24, mine); u64(v, 32, other); u64(v, 40, 34); u64(v, 48, sectors - 34); b.set(mark('disk'), 56); u64(v, 72, at); v.setUint32(80, 128, true); v.setUint32(84, 128, true); v.setUint32(88, pc, true); v.setUint32(16, crc(Z32, b.subarray(0, 92)), true); return b; };
  const front = new Uint8Array(MB), fv = view(front); front.set([0, 0, 2, 0, 0xee, 0xff, 0xff, 0xff], 446); fv.setUint32(454, 1, true); fv.setUint32(458, Math.min(0xffffffff, sectors - 1), true); front[510] = 0x55; front[511] = 0xaa; front.set(gpt(1, sectors - 1, 2), SECTOR); front.set(parts, 2 * SECTOR);
  const back = new Uint8Array(MB); back.set(parts, MB - 33 * SECTOR); back.set(gpt(sectors - 1, 1, sectors - 33), MB - SECTOR);
  // ---- The file around it: only what is used lies in it, one megabyte after the other. ----
  const full = up(placeOf(next), MB) / MB, blocks = disk / MB, ratio = 4096, slots = blocks + Math.floor((blocks - 1) / ratio), batLen = up(slots * 8, MB), start = 3 * MB + batLen, size = start + (full + 1) * MB, bat = new Uint8Array(batLen), tv = view(bat); const put = (b, at) => u64(tv, (b + Math.floor(b / ratio)) * 8, (BigInt(at / MB) << 20n) | 6n); for (let b = 0; b < full; b++) put(b, start + b * MB); put(blocks - 1, start + full * MB);
  const top = new Uint8Array(3 * MB), hv = view(top); top.set(utf8('vhdxfile')); top.set(wide('Material Storage'), 8);
  for (const [n, at] of [[1, 64 * KB], [2, 128 * KB]]) { const b = top.subarray(at, at + 4 * KB), v = view(b); b.set(utf8('head')); u64(v, 8, n); b.set(mark('write'), 16); b.set(mark('data'), 32); v.setUint16(66, 1, true); v.setUint32(68, MB, true); u64(v, 72, MB); v.setUint32(4, crc(C32, b), true); }
  for (const at of [192 * KB, 256 * KB]) { const b = top.subarray(at, at + 64 * KB), v = view(b); b.set(utf8('regi')); v.setUint32(8, 2, true); for (const [i, g, where, len] of [[0, '2DC27766-F623-4200-9D64-115E9BFD4A08', 3 * MB, batLen], [1, '8B7CA206-4790-4B9A-B8FE-575F050F886E', 2 * MB, MB]]) { b.set(guid(g), 16 + i * 32); u64(v, 32 + i * 32, where); v.setUint32(40 + i * 32, len, true); v.setUint32(44 + i * 32, 1, true); } v.setUint32(4, crc(C32, b), true); }
  const num = (n, l) => { const b = new Uint8Array(l); if (l === 8) u64(view(b), 0, n); else view(b).setUint32(0, n, true); return b; }, M = 2 * MB; top.set(utf8('metadata'), M); hv.setUint16(M + 10, 5, true); let to = 64 * KB;
  for (const [i, [g, b, flags]] of [['CAA16737-FA36-4D43-B3B6-33F0AA44E76B', concat(num(MB, 4), num(0, 4)), 4], ['2FA54224-CD1B-4876-B211-5DBED83BF4B8', num(disk, 8), 6], ['BECA12AB-B2E6-4523-93EF-C309E000C746', mark('page'), 6], ['8141BF1D-A96F-4709-BA47-F233A8FAAB5F', num(SECTOR, 4), 6], ['CDA348C7-445D-4471-9CC9-E9885251C556', num(4096, 4), 6]].entries()) { const at = M + 32 + i * 32; top.set(guid(g), at); hv.setUint32(at + 16, to, true); hv.setUint32(at + 20, b.length, true); hv.setUint32(at + 24, flags, true); top.set(b, M + to); to += b.length; }
  const where = (f) => start + f.at, zeros = function* (n) { const z = new Uint8Array(Math.min(n, 64 * KB)); for (; n > 0; n -= z.length) yield z.subarray(0, Math.min(n, z.length)); };
  for (const d of dirs) { let at = start + placeOf(d.first) + (d === root ? 96 : 0); for (const x of d.kids.values()) { x.row = at; at += 32 * (2 + Math.ceil(x.name.length / 15)); } }
  return {
    size, name: (n) => files.find((f) => f.k === n)?.name, places: new Map(files.map((f) => [f.k, f.length ? where(f) : 0])),
    async *pieces(open) {
      yield top; yield bat; yield front; let at = MB; const fill = function* (to2) { yield* zeros(to2 - at); at = to2; }, lay = function* (b) { for (let i = 0; i < b.length; i += MB) yield b.subarray(i, i + MB); at += b.length; };
      yield* lay(boot); yield* lay(boot); yield* fill(MB + fatAt); yield* lay(new Uint8Array(fat.buffer)); yield* fill(placeOf(mapAt)); yield* lay(map); yield* fill(placeOf(capsAt)); yield* lay(caps);
      for (const d of dirs) { yield* fill(placeOf(d.first)); if (d === root) yield* lay(rootHead); for (const x of d.kids.values()) yield* lay(rows(x)); }
      for (const f of files) if (f.length) { yield* fill(f.at); let n = 0; for await (const c of open(f.e, f.k)) { const b = await c; n += b.length; yield b; } if (n !== f.length) throw new Error('A file is not as large as it said.'); at += n; }
      yield* fill(full * MB); yield back;
    },
    /** What to write over to take a file out again that could not be read: its rows are marked as free, and so is its room. Give all of them at once. */
    without(gone) {
      const out = [], m = map.slice(); for (const k of gone) { const f = files.find((x) => x.k === k), b = rows(f); for (let i = 0; i < b.length; i += 32) b[i] &= 0x7f; out.push([f.row, b]); for (let c = 0; c < inC(f.length); c++) m[(f.first - 2 + c) >> 3] &= ~(1 << ((f.first - 2 + c) & 7)); }
      if (gone.length) out.push([start + placeOf(mapAt), m]); return out;
    },
  };
}
