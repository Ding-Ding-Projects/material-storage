const T = Array.from({ length: 8 }, () => new Uint32Array(256));
for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; T[0][i] = c; }
for (let i = 0; i < 256; i++) for (let t = 1; t < 8; t++) T[t][i] = T[0][T[t - 1][i] & 255] ^ (T[t - 1][i] >>> 8);
/** CRC-32, eight bytes at a time, so checking many gigabytes stays quick. */
export function crc32(b, crc = 0) {
  let c = ~crc, i = 0; const n = b.length - 7, [t0, t1, t2, t3, t4, t5, t6, t7] = T;
  for (; i < n; i += 8) { c ^= b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24); c = t7[c & 255] ^ t6[(c >>> 8) & 255] ^ t5[(c >>> 16) & 255] ^ t4[c >>> 24] ^ t3[b[i + 4]] ^ t2[b[i + 5]] ^ t1[b[i + 6]] ^ t0[b[i + 7]]; }
  for (; i < b.length; i++) c = t0[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0;
}
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;
export const winName = (n) => { let s = n.normalize('NFC').replace(/[<>:"|?*\\/\u0000-\u001f]/g, '_').replace(/[. ]+$/, '') || '_'; if (RESERVED.test(s)) s = `_${s}`; return s; };
/** Names that every system can unpack: nothing Windows refuses, and no two that differ only in capitals. */
export function zipNames(files, folders = []) {
  const used = new Set(), free = (p) => { const q = p.map(winName); const b = q.at(-1), d = b.lastIndexOf('.'); for (let i = 2; used.has(q.join('/').toLowerCase()); i++) q[q.length - 1] = d > 0 ? `${b.slice(0, d)} (${i})${b.slice(d)}` : `${b} (${i})`; used.add(q.join('/').toLowerCase()); return q; };
  const f = files.map(free); return { files: f, folders: folders.map((p) => p.map(winName)).filter((p) => !used.has(p.join('/').toLowerCase())) };
}
