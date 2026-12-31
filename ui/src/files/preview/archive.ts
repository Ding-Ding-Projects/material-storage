// What is inside an archive, read from as little of it as the format allows: a ZIP and a 7z from their list
// at the end, a TAR from header to header, and a packed TAR by unpacking it as a stream up to a limit.
import { Gunzip } from 'fflate';
import { Decompress } from 'fzstd';
import { tp } from '../../i18n';
import { clip, damaged, join, locked, Src, tooLarge } from './source';
import { unlzma } from './lzma';
import { openZip } from './zip';

export interface Entry { name: string; size: number; time: number; dir: boolean }
export interface Listing { entries: Entry[]; total: number; bytes?: number; note?: string }

export const SHOWN = 1000;
const COUNTED = 50_000, PACKED_MOST = 200 << 20, UNPACKED_MOST = 300 << 20, HEADER_MOST = 32 << 20, WINDOW_MOST = 128 << 20;
// What a packed file may take in before anything at all comes out of it.
const SILENT_MOST = 1 << 20;
const DAMAGED = damaged;
const partial = () => tp('The archive is very large, so only the start of its list is shown.', '個壓縮檔好大，清單淨係顯示開頭。');

/** Reads TAR headers out of whatever pieces arrive, and says how much of a file's contents can be jumped over. */
class Tar {
  entries: Entry[] = []; total = 0; bytes = 0; done = false; skip = 0;
  private buf: Uint8Array = new Uint8Array(0); private long = ''; private headers = 0;
  push(c: Uint8Array): void {
    if (this.done) return;
    const jumped = Math.min(this.skip, c.length); this.skip -= jumped; c = c.subarray(jumped);
    if (!c.length) return;
    this.buf = this.buf.length ? join([this.buf, c]) : c;
    let at = 0;
    const text = (from: number, n: number) => new TextDecoder().decode(this.buf.subarray(at + from, at + from + n)).replace(/\0[\s\S]*$/, '');
    while (at + 512 <= this.buf.length && this.total < COUNTED) {
      if (!this.buf[at]) { this.done = true; break; }
      // Headers that name no file count too, or an archive of nothing but them would be read for ever.
      if (++this.headers > COUNTED * 2) { this.done = true; break; }
      let sum = 256; for (let i = 0; i < 512; i++) if (i < 148 || i >= 156) sum += this.buf[at + i];
      if (parseInt(text(148, 8).trim(), 8) !== sum) throw DAMAGED();
      let size = parseInt(text(124, 12).trim() || '0', 8);
      if (this.buf[at + 124] & 0x80) { size = 0; for (let i = 125; i < 136; i++) size = size * 256 + this.buf[at + i]; }
      if (!Number.isFinite(size) || size < 0) throw DAMAGED();
      const type = text(156, 1), padded = Math.ceil(size / 512) * 512;
      if (type === 'L' || type === 'x') {
        if (size > 1 << 20) throw DAMAGED();
        if (at + 512 + padded > this.buf.length) break;
        const data = new TextDecoder().decode(this.buf.subarray(at + 512, at + 512 + size));
        this.long = type === 'L' ? data.replace(/\0[\s\S]*$/, '') : /(?:^|\n)\d{1,12} path=([^\n]*)\n/.exec(data)?.[1] ?? this.long;
        at += 512 + padded; continue;
      }
      if (type !== 'g' && type !== 'K') {
        const prefix = text(345, 155), name = this.long || (prefix ? `${prefix}/` : '') + text(0, 100), dir = type === '5';
        this.total++; this.bytes += dir ? 0 : size; this.long = '';
        if (this.entries.length < SHOWN) this.entries.push({ name: clip(name), size, time: parseInt(text(136, 12).trim() || '0', 8) * 1000, dir });
      }
      at += 512;
      const have = Math.min(padded, this.buf.length - at); at += have; this.skip = padded - have;
    }
    if (this.total >= COUNTED) this.done = true;
    this.buf = this.buf.slice(at);
  }
  result(cut: boolean): Listing { return { entries: this.entries, total: this.total, bytes: this.bytes, note: cut || this.total >= COUNTED || this.headers > COUNTED * 2 ? partial() : undefined }; }
}

export async function tarList(s: Src): Promise<Listing> {
  const tar = new Tar(); let at = 0;
  while (at < s.size && !tar.done) {
    const c = await s.read(at, 64 << 10); if (!c.length) break;
    tar.push(c); at += c.length + tar.skip; tar.skip = 0;
  }
  if (!tar.total && !tar.done) throw DAMAGED();
  return tar.result(false);
}

/** The room a Zstandard frame asks for at its start, which the unpacker sets aside before reading on. */
function window(b: Uint8Array, at: number): number {
  const flags = b[at + 4];
  if (!(flags & 32)) return 2 ** (10 + (b[at + 5] >> 3)) * (1 + (b[at + 5] & 7) / 8);
  const wide = flags >> 6 ? 1 << (flags >> 6) : 1, from = at + 5 + [0, 1, 2, 4][flags & 3];
  let n = 0; for (let i = wide - 1; i >= 0; i--) n = n * 256 + (b[from + i] ?? 0);
  return wide === 2 ? n + 256 : n;
}

/** A .gz or .zst: a TAR inside is listed, and a single file is named with its size. */
export async function packedList(s: Src, kind: 'gzip' | 'zstd'): Promise<Listing> {
  const tar = new Tar(), ENOUGH = new Error('enough'); let got = 0, isTar: boolean | undefined, first: Uint8Array[] = [], enough = false;
  const chunk = (c: Uint8Array) => {
    got += c.length;
    if (isTar === undefined) {
      first.push(c.slice()); if (got < 512) return;
      const h = join(first); isTar = String.fromCharCode(...h.subarray(257, 262)) === 'ustar'; first = [];
      if (isTar) tar.push(h);
    } else if (isTar) tar.push(c.slice());
    // Thrown, so that the unpacker stops here and does not go on through the rest of this piece of input.
    // A single GZIP file says its size at its end; a Zstandard one is counted through.
    if (got > UNPACKED_MOST || tar.done || (isTar === false && kind === 'gzip')) throw ENOUGH;
  };
  const z: { push(c: Uint8Array, final?: boolean): void } = kind === 'gzip' ? new Gunzip(chunk) : new Decompress(chunk);
  const most = Math.min(s.size, PACKED_MOST); let at = 0, tail: Uint8Array = new Uint8Array(0);
  while (at < most && !enough) {
    const c = await s.read(at, 32 << 10); if (!c.length) break;
    at += c.length;
    if (kind === 'zstd') {
      const look = join([tail, c]);
      for (let i = look.indexOf(0x28); i >= 0 && i + 6 <= look.length; i = look.indexOf(0x28, i + 1)) if (look[i + 1] === 0xb5 && look[i + 2] === 0x2f && look[i + 3] === 0xfd && window(look, i) > WINDOW_MOST) throw tooLarge(WINDOW_MOST);
      tail = look.slice(-17);
    }
    try { z.push(c, at >= s.size); } catch (e) { if (e === ENOUGH) { enough = true; break; } if ((e as Error).message === DAMAGED().message) throw e; throw DAMAGED(); }
    if (!got && at > SILENT_MOST) throw DAMAGED();
  }
  if (isTar) return tar.result(!tar.done);
  if (at >= s.size && isTar === undefined) { const h = join(first); if (String.fromCharCode(...h.subarray(257, 262)) === 'ustar') { tar.push(h); return tar.result(false); } }
  const name = clip(s.name.replace(/\.(t?gz|zst)$/i, '') || s.name);
  // The last four bytes of a gzip file give the size of what is inside.
  let size = got;
  if (kind === 'gzip') { const t = await s.read(s.size - 4, 4); if (t.length === 4) size = (t[0] | (t[1] << 8) | (t[2] << 16) | (t[3] << 24)) >>> 0; }
  return { entries: [{ name, size, time: 0, dir: false }], total: 1, bytes: size, note: kind === 'zstd' && (enough || at < s.size) ? partial() : undefined };
}

export async function zipListing(s: Src): Promise<Listing> {
  const z = await openZip(s);
  return { entries: z.entries.slice(0, SHOWN).map((e) => ({ ...e, name: clip(e.name) })), total: z.total, bytes: z.entries.reduce((n, e) => n + e.size, 0), note: z.total > z.entries.length ? partial() : undefined };
}

// ---- 7z ----
const SEVEN = [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c];
interface Folder { coders: { id: string; props: Uint8Array }[]; sizes: number[]; out: number; crc: boolean; files: number }
interface Streams { pos: number; packs: number[]; folders: Folder[]; sizes: number[] }

class Bytes {
  at = 0; constructor(readonly b: Uint8Array) {}
  byte(): number { if (this.at >= this.b.length) throw DAMAGED(); return this.b[this.at++]; }
  take(n: number): Uint8Array { if (n < 0 || this.at + n > this.b.length) throw DAMAGED(); const r = this.b.subarray(this.at, this.at + n); this.at += n; return r; }
  /** A number of one to nine bytes; the first byte's top bits say how many follow. */
  num(): number {
    const first = this.byte(); let mask = 0x80, value = 0;
    for (let i = 0; i < 8; i++, mask >>= 1) { if (!(first & mask)) return value + (first & (mask - 1)) * 256 ** i; value += this.byte() * 256 ** i; }
    return value;
  }
  count(): number { const n = this.num(); if (n > COUNTED * 2) throw tooLarge(HEADER_MOST); return n; }
  bits(n: number): boolean[] { const out: boolean[] = []; let v = 0, mask = 0; for (let i = 0; i < n; i++) { if (!mask) { v = this.byte(); mask = 0x80; } out.push(!!(v & mask)); mask >>= 1; } return out; }
  defined(n: number): boolean[] { return this.byte() ? Array<boolean>(n).fill(true) : this.bits(n); }
}

function streams(r: Bytes): Streams {
  const s: Streams = { pos: 0, packs: [], folders: [], sizes: [] };
  let id = r.byte();
  if (id === 6) {
    s.pos = r.num(); const n = r.count();
    for (id = r.byte(); id; id = r.byte()) {
      if (id === 9) for (let i = 0; i < n; i++) s.packs.push(r.num());
      else if (id === 10) { const d = r.defined(n); r.take(4 * d.filter(Boolean).length); }
      else throw DAMAGED();
    }
    id = r.byte();
  }
  if (id === 7) {
    if (r.byte() !== 11) throw DAMAGED();
    const n = r.count(); if (r.byte()) throw DAMAGED();
    for (let i = 0; i < n; i++) {
      const coders: Folder['coders'] = []; let ins = 0, outs = 0;
      for (let k = r.count(); k > 0; k--) {
        const flag = r.byte(), cid = Array.from(r.take(flag & 15), (x) => x.toString(16).padStart(2, '0')).join('');
        if (flag & 16) { ins += r.count(); outs += r.count(); } else { ins++; outs++; }
        coders.push({ id: cid, props: flag & 32 ? r.take(r.num()) : new Uint8Array(0) });
      }
      const bound = new Set<number>(); for (let k = 0; k < outs - 1; k++) { r.num(); bound.add(r.num()); }
      if (ins - (outs - 1) > 1) for (let k = 0; k < ins - (outs - 1); k++) r.num();
      let out = 0; while (bound.has(out)) out++;
      s.folders.push({ coders, sizes: Array(outs).fill(0), out, crc: false, files: 1 });
    }
    if (r.byte() !== 12) throw DAMAGED();
    for (const f of s.folders) for (let i = 0; i < f.sizes.length; i++) f.sizes[i] = r.num();
    for (id = r.byte(); id; id = r.byte()) { if (id !== 10) throw DAMAGED(); const d = r.defined(n); s.folders.forEach((f, i) => { f.crc = d[i]; }); r.take(4 * d.filter(Boolean).length); }
    id = r.byte();
  }
  if (id === 8) {
    id = r.byte();
    if (id === 13) { for (const f of s.folders) f.files = r.count(); id = r.byte(); }
    for (const f of s.folders) {
      if (!f.files) continue;
      let left = f.sizes[f.out];
      if (id === 9) for (let i = 1; i < f.files; i++) { const n = r.num(); s.sizes.push(n); left -= n; }
      else if (f.files > 1) throw DAMAGED();
      s.sizes.push(left);
    }
    if (id === 9) id = r.byte();
    if (id === 10) { const n = s.folders.reduce((a, f) => a + (f.files === 1 && f.crc ? 0 : f.files), 0), d = r.defined(n); r.take(4 * d.filter(Boolean).length); id = r.byte(); }
    if (id) throw DAMAGED();
    id = r.byte();
  } else s.sizes = s.folders.map((f) => f.sizes[f.out]);
  if (id) throw DAMAGED();
  return s;
}

const AES = '06f10701';
async function unpackHeader(s: Src, r: Bytes): Promise<Uint8Array> {
  const info = streams(r), f = info.folders[0];
  if (!f) throw DAMAGED();
  if (f.coders.some((c) => c.id === AES)) throw locked();
  const size = f.sizes[f.out], packed = info.packs[0] ?? 0;
  if (size > HEADER_MOST || packed > HEADER_MOST) throw tooLarge(HEADER_MOST);
  const data = await s.read(32 + info.pos, packed), c = f.coders[0];
  if (f.coders.length === 1 && c.id === '00') return data;
  if (f.coders.length === 1 && c.id === '030101') return unlzma(data, c.props, size);
  throw new Error(tp('The list of this archive is packed in a way that cannot be read here.', '呢個壓縮檔嘅清單，呢度讀唔到。'));
}

export async function sevenList(s: Src): Promise<Listing> {
  const start = await s.read(0, 32);
  if (start.length < 32 || SEVEN.some((v, i) => start[i] !== v)) throw DAMAGED();
  const v = new DataView(start.buffer, start.byteOffset), offset = Number(v.getBigUint64(12, true)), size = Number(v.getBigUint64(20, true));
  if (!size) return { entries: [], total: 0, bytes: 0 };
  if (size > HEADER_MOST) throw tooLarge(HEADER_MOST);
  if (32 + offset + size > s.size) throw DAMAGED();
  let r = new Bytes(await s.read(32 + offset, size)), id = r.byte();
  if (id === 0x17) { r = new Bytes(await unpackHeader(s, r)); id = r.byte(); }
  if (id !== 1) throw DAMAGED();
  let info: Streams | undefined, names: string[] = [], files = 0, empty: boolean[] = [], emptyFile: boolean[] = [], times: number[] = [];
  id = r.byte();
  if (id === 2) { while (r.byte()) r.take(r.num()); id = r.byte(); }
  if (id === 3) { streams(r); id = r.byte(); }
  if (id === 4) { info = streams(r); id = r.byte(); }
  if (id === 5) {
    files = r.count();
    const said = new Set<number>();
    for (let type = r.byte(); type; type = r.byte()) {
      const part = new Bytes(r.take(r.num()));
      // Each fact is stated once. Said again and again, each a few bytes long, they would cost a pass over
      // every file every time. 25 is padding.
      if (type !== 25) { if (said.has(type)) throw DAMAGED(); said.add(type); }
      if (type === 14) empty = part.bits(files);
      else if (type === 15) emptyFile = part.bits(empty.filter(Boolean).length);
      else if (type === 17) { if (part.byte()) throw DAMAGED(); names = new TextDecoder('utf-16le').decode(part.b.subarray(1)).split('\0', files); }
      else if (type === 20) { const d = part.defined(files); if (!part.byte()) times = d.map((yes) => { if (!yes) return 0; const t = part.take(8), x = new DataView(t.buffer, t.byteOffset); return Number(x.getBigUint64(0, true) / 10000n) - 11644473600000; }); }
    }
  }
  const entries: Entry[] = []; let next = 0, hole = 0, bytes = 0;
  for (let i = 0; i < files; i++) {
    const none = !!empty[i], dir = none && !emptyFile[hole++], n = none ? 0 : info?.sizes[next++] ?? 0;
    bytes += n;
    if (entries.length < SHOWN) entries.push({ name: clip(names[i] ?? ''), size: n, time: times[i] ?? 0, dir });
  }
  return { entries, total: files, bytes };
}

export async function listArchive(s: Src): Promise<Listing> {
  const h = await s.read(0, 512), at = (from: number, ...sig: number[]) => sig.every((v, i) => h[from + i] === v);
  if (at(0, ...SEVEN)) return sevenList(s);
  if (at(0, 0x1f, 0x8b)) return packedList(s, 'gzip');
  if (at(0, 0x28, 0xb5, 0x2f, 0xfd)) return packedList(s, 'zstd');
  if (at(257, 0x75, 0x73, 0x74, 0x61, 0x72)) return tarList(s);
  if (/\.tar$/i.test(s.name)) return tarList(s);
  return zipListing(s);
}
