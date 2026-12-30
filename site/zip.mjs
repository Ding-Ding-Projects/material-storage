// A zip file from [name, text or bytes] pairs, with nothing but Node.
import { deflateRawSync } from 'node:zlib';
const T = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (b) => { let c = ~0; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
export function zip(files, when = new Date()) {
  const time = (when.getUTCHours() << 11) | (when.getUTCMinutes() << 5) | (when.getUTCSeconds() >> 1), date = ((when.getUTCFullYear() - 1980) << 9) | ((when.getUTCMonth() + 1) << 5) | when.getUTCDate(), out = [], end = []; let at = 0;
  for (const [name, data] of files) {
    const n = Buffer.from(name), raw = Buffer.from(data), body = deflateRawSync(raw, { level: 9 }), h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(8, 4); h.writeUInt16LE(time, 6); h.writeUInt16LE(date, 8); h.writeUInt32LE(crc(raw), 10); h.writeUInt32LE(body.length, 14); h.writeUInt32LE(raw.length, 18); h.writeUInt16LE(n.length, 22);
    const tail = Buffer.alloc(14); tail.writeUInt32LE(at, 10);
    out.push(Buffer.from('PK\x03\x04'), h, n, body); end.push(Buffer.from('PK\x01\x02\x14\x00'), h, tail, n); at += 30 + n.length + body.length;
  }
  const dir = Buffer.concat(end), e = Buffer.alloc(22); e.write('PK\x05\x06', 0, 'latin1'); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(dir.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...out, dir, e]);
}
// The markup of this page, written so that it is also valid inside an SVG file.
const EMPTY = /^(?:br|hr|img|input|link|meta|source|wbr|area|base|col|embed|track)$/i;
export const xhtml = (s) => s.replace(/&nbsp;/g, '&#160;').replace(/<([a-z][\w-]*)((?:\s+[^\s=>/"]+(?:="[^"]*")?)*)\s*(\/?)>/gi, (m, tag, attrs, close) => `<${tag}${attrs.replace(/(\s+)([^\s=>/"]+)(?:="([^"]*)")?/g, (a, gap, k, v) => `${gap}${k}="${v ?? ''}"`)}${close || EMPTY.test(tag) ? '/' : ''}>`);
