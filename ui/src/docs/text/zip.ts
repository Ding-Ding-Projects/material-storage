// The ZIP around a document. Parts that are not changed are copied still packed, so they come out as they went in.
import { deflateSync, Inflate } from 'fflate';
import { damaged, DocError, LIMITS, tooBig } from './limits';

export interface Entry { name: string; raw: Uint8Array; method: number; flags: number; time: number; crc: number; packed: Uint8Array; data: Uint8Array; outer: number }
export interface Zip { bytes: Uint8Array; entries: Entry[] }

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
export const crc32 = (b: Uint8Array) => { let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };

/** Unpacks no further than the size the ZIP itself promises, so a small file cannot grow without end. */
function inflate(packed: Uint8Array, size: number, name: string): Uint8Array {
  const out = new Uint8Array(size);
  let at = 0, done = false;
  const stream = new Inflate((chunk, final) => {
    if (at + chunk.length > size) throw damaged(`${name} is larger than it says`, `${name} 大過佢報稱嘅大小`);
    out.set(chunk, at); at += chunk.length; done ||= final;
  });
  try { for (let i = 0; i < packed.length || i === 0; i += 16384) stream.push(packed.subarray(i, i + 16384), i + 16384 >= packed.length); }
  catch (e) { throw e instanceof DocError ? e : damaged(`${name} cannot be unpacked`, `${name} 解唔到壓`); }
  if (!done || at !== size) throw damaged(`${name} is cut short`, `${name} 斷咗、唔齊`);
  return out;
}

export function readZip(bytes: Uint8Array): Zip {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && end > bytes.length - 22 - 65536 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || v.getUint32(end, true) !== 0x06054b50) throw damaged('it is not a complete ZIP package', '唔係完整嘅 ZIP 壓縮包');
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  if (count === 0xffff || at === 0xffffffff) throw tooBig('the ZIP64 package', 'ZIP64 壓縮包');
  if (count > LIMITS.entries) throw tooBig('the number of files inside', '入面嘅檔案數目');
  const entries: Entry[] = [], names = new Set<string>(), spans: [number, number][] = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || v.getUint32(at, true) !== 0x02014b50) throw damaged('its list of files is wrong', '入面嘅檔案清單有錯');
    const flags = v.getUint16(at + 8, true), method = v.getUint16(at + 10, true), n = v.getUint16(at + 28, true);
    const time = v.getUint32(at + 12, true), crc = v.getUint32(at + 16, true), csize = v.getUint32(at + 20, true), usize = v.getUint32(at + 24, true);
    const outer = v.getUint32(at + 38, true), local = v.getUint32(at + 42, true);
    const raw = bytes.subarray(at + 46, at + 46 + n), name = new TextDecoder().decode(raw);
    at += 46 + n + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    if (flags & 1) throw new DocError('This document is locked with a password, so it cannot be opened.', '呢份文件有密碼鎖住，開唔到。');
    if (method !== 0 && method !== 8) throw damaged('it is packed in a way that is not used in documents', '用咗文件唔會用嘅壓縮方法');
    if (!name || name.startsWith('/') || name.includes('\\') || name.includes('\0') || /^[a-z]:/i.test(name) || name.split('/').includes('..')) throw new DocError(`This document is refused because it holds an unsafe file name: ${name}`, `呢份文件唔開得，入面有危險檔名：${name}`);
    if (names.has(name.toLowerCase())) throw damaged(`it holds two files called ${name}`, `入面有兩個都叫 ${name} 嘅檔案`);
    names.add(name.toLowerCase());
    total += usize;
    if (usize > LIMITS.part || total > LIMITS.total) throw tooBig('the unpacked size', '解壓後嘅大小');
    if (usize > 5_000_000 && usize > csize * LIMITS.ratio) throw tooBig(`how far ${name} grows when unpacked`, `${name} 解壓後脹大嘅倍數`);
    if (local + 30 > bytes.length || v.getUint32(local, true) !== 0x04034b50) throw damaged(`${name} is not where the list says`, `${name} 唔喺清單講嘅位置`);
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    if (start + csize > bytes.length) throw damaged(`${name} is cut short`, `${name} 斷咗、唔齊`);
    spans.push([local, start + csize]);
    const packed = bytes.subarray(start, start + csize);
    const data = method ? inflate(packed, usize, name) : packed;
    if (data.length !== usize || crc32(data) !== crc) throw damaged(`the checksum of ${name} does not match`, `${name} 嘅校驗碼對唔上`);
    entries.push({ name, raw, method, flags, time, crc, packed, data, outer });
  }
  spans.sort((a, b) => a[0] - b[0]);
  // Files that share the same bytes are the trick behind the largest ZIP bombs.
  for (let i = 1; i < spans.length; i++) if (spans[i][0] < spans[i - 1][1]) throw damaged('files inside it overlap', '入面嘅檔案互相重疊');
  return { bytes, entries };
}

const found = new WeakMap<Zip, Map<string, Uint8Array>>();
export function part(zip: Zip, name: string): Uint8Array | undefined {
  let names = found.get(zip);
  if (!names) found.set(zip, (names = new Map(zip.entries.map((e) => [e.name, e.data]))));
  return names.get(name);
}

/** The package again with `changes` put in. With nothing changed it is the very same file. */
export function writeZip(zip: Zip, changes: Map<string, Uint8Array>): Uint8Array {
  for (const [name, data] of changes) { const old = part(zip, name); if (old && old.length === data.length && old.every((x, i) => x === data[i])) changes.delete(name); }
  if (!changes.size) return zip.bytes.slice();
  const list: Entry[] = zip.entries.map((e) => {
    const data = changes.get(e.name);
    return data ? { ...e, method: 8, packed: deflateSync(data), data, crc: crc32(data) } : e;
  });
  for (const [name, data] of changes) if (!part(zip, name)) list.push({ name, raw: new TextEncoder().encode(name), method: 8, flags: 0, time: 0x00210000, outer: 0, packed: deflateSync(data), data, crc: crc32(data) });
  const chunks: Uint8Array[] = [], central: Uint8Array[] = [];
  let at = 0;
  for (const e of list) {
    const name = e.raw;
    const head = (size: number, sign: number) => { const h = new Uint8Array(size + name.length), v = new DataView(h.buffer); v.setUint32(0, sign, true); h.set(name, size); return { h, v }; };
    const fields = (v: DataView, o: number) => {
      v.setUint16(o, 20, true); v.setUint16(o + 2, e.flags & 0x800, true); v.setUint16(o + 4, e.method, true); v.setUint32(o + 6, e.time, true);
      v.setUint32(o + 10, e.crc, true); v.setUint32(o + 14, e.packed.length, true); v.setUint32(o + 18, e.data.length, true); v.setUint16(o + 22, name.length, true);
    };
    const l = head(30, 0x04034b50); fields(l.v, 4);
    const c = head(46, 0x02014b50); c.v.setUint16(4, 20, true); fields(c.v, 6); c.v.setUint32(38, e.outer, true); c.v.setUint32(42, at, true);
    chunks.push(l.h, e.packed); central.push(c.h);
    at += l.h.length + e.packed.length;
  }
  const size = central.reduce((n, c) => n + c.length, 0), tail = new Uint8Array(22), v = new DataView(tail.buffer);
  v.setUint32(0, 0x06054b50, true); v.setUint16(8, list.length, true); v.setUint16(10, list.length, true); v.setUint32(12, size, true); v.setUint32(16, at, true);
  const all = [...chunks, ...central, tail], out = new Uint8Array(at + size + 22);
  let o = 0;
  for (const c of all) { out.set(c, o); o += c.length; }
  return out;
}
