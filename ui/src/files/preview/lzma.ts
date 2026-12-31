// LZMA, unpacking only, after the public domain description of the format. 7-Zip packs the list of
// files of an archive with it, so this is what reading that list takes. The output size is fixed in advance.
import { damaged } from './source';

const probs = (n: number) => new Uint16Array(n).fill(1024);

export function unlzma(data: Uint8Array, props: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  let pos = 0, p = 0, range = 0, code = 0, lc = 3, lp = 0, pb = 2, state = 0, r0 = 0, r1 = 0, r2 = 0, r3 = 0;
  let isMatch = probs(0), isRep = probs(0), g0 = probs(0), g1 = probs(0), g2 = probs(0), long = probs(0), slots = probs(0), special = probs(0), align = probs(0), literal = probs(0);
  let len: Uint16Array[] = [], rep: Uint16Array[] = [];
  const byte = () => { if (p >= data.length) throw damaged(); return data[p++]; };
  if (props[0] >= 225) throw damaged();
  lc = props[0] % 9; lp = Math.floor(props[0] / 9) % 5; pb = Math.floor(props[0] / 45); if (lc + lp > 12) throw damaged();
  const lengths = () => [probs(2), probs(128), probs(128), probs(256)];
  isMatch = probs(192); isRep = probs(12); g0 = probs(12); g1 = probs(12); g2 = probs(12); long = probs(192); slots = probs(256); special = probs(115); align = probs(16); literal = probs(0x300 << (lc + lp));
  len = lengths(); rep = lengths();
  const begin = () => { byte(); range = 0xffffffff; code = 0; for (let i = 0; i < 4; i++) code = ((code << 8) | byte()) >>> 0; };
  const normalize = () => { if (range < 0x1000000) { range = (range << 8) >>> 0; code = ((code << 8) | byte()) >>> 0; } };
  const bit = (a: Uint16Array, i: number): number => {
    const v = a[i], bound = (range >>> 11) * v; let b = 0;
    if (code < bound) { range = bound; a[i] = v + ((2048 - v) >> 5); }
    else { a[i] = v - (v >> 5); code -= bound; range -= bound; b = 1; }
    normalize(); return b;
  };
  const tree = (a: Uint16Array, base: number, n: number) => { let m = 1; for (let i = 0; i < n; i++) m = (m << 1) + bit(a, base + m); return m - (1 << n); };
  const backwards = (a: Uint16Array, base: number, n: number) => { let m = 1, s = 0; for (let i = 0; i < n; i++) { const b = bit(a, base + m); m = (m << 1) + b; s |= b << i; } return s; };
  const plain = (n: number) => { let r = 0; for (let i = 0; i < n; i++) { range >>>= 1; let b = 0; if (code >= range) { code -= range; b = 1; } normalize(); r = r * 2 + b; } return r; };
  const length = (l: Uint16Array[], ps: number) => (!bit(l[0], 0) ? tree(l[1], ps * 8, 3) : !bit(l[0], 1) ? 8 + tree(l[2], ps * 8, 3) : 16 + tree(l[3], 0, 8));
  begin();
  {
    while (pos < size) {
      const at = pos, ps = at & ((1 << pb) - 1);
      if (!bit(isMatch, (state << 4) + ps)) {
        const prev = at ? out[pos - 1] : 0, base = 0x300 * (((at & ((1 << lp) - 1)) << lc) + (prev >> (8 - lc))); let s = 1;
        if (state >= 7) { let m = out[pos - r0 - 1]; do { const mb = (m >> 7) & 1; m <<= 1; const b = bit(literal, base + ((1 + mb) << 8) + s); s = (s << 1) | b; if (mb !== b) break; } while (s < 256); }
        while (s < 256) s = (s << 1) | bit(literal, base + s);
        out[pos++] = s - 256; state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6; continue;
      }
      let n: number;
      if (bit(isRep, state)) {
        if (!at) throw damaged();
        if (!bit(g0, state)) { if (!bit(long, (state << 4) + ps)) { state = state < 7 ? 9 : 11; out[pos] = out[pos - r0 - 1]; pos++; continue; } }
        else { let d: number; if (!bit(g1, state)) d = r1; else { if (!bit(g2, state)) d = r2; else { d = r3; r3 = r2; } r2 = r1; } r1 = r0; r0 = d; }
        n = length(rep, ps); state = state < 7 ? 8 : 11;
      } else {
        r3 = r2; r2 = r1; r1 = r0; n = length(len, ps); state = state < 7 ? 7 : 10;
        const slot = tree(slots, Math.min(n, 3) * 64, 6);
        if (slot < 4) r0 = slot;
        else {
          const d = (slot >> 1) - 1; r0 = (2 | (slot & 1)) * 2 ** d;
          if (slot < 14) r0 += backwards(special, r0 - slot, d); else { r0 += plain(d - 4) * 16; r0 += backwards(align, 0, 4); }
        }
        if (r0 === 0xffffffff) break;
      }
      if (r0 >= pos) throw damaged();
      for (let i = 0; i < n + 2 && pos < size; i++, pos++) out[pos] = out[pos - r0 - 1];
    }
  }
  if (pos !== size) throw damaged();
  return out;
}
