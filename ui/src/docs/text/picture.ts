// Which pictures are shown. Only bytes that are inside the document, of a kind a browser draws without running
// anything, and no larger in dots than the limit. No SVG, and nothing from another place.
import { LIMITS } from './limits';

export const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/gif': 'gif', 'image/bmp': 'bmp', 'image/webp': 'webp' };

/** The kind and size read from the first bytes, or null when the picture is not one to show. */
export function sniff(b: Uint8Array): { mime: string; width: number; height: number } | null {
  // One picture can be pointed at from very many places, and is looked through once.
  let known = seen.get(b);
  if (known === undefined) seen.set(b, (known = read(b)));
  return known;
}
const seen = new WeakMap<Uint8Array, ReturnType<typeof read>>();
function read(b: Uint8Array): { mime: string; width: number; height: number } | null {
  const be = (i: number, n: number) => { let x = 0; for (let k = 0; k < n; k++) x = x * 256 + (b[i + k] ?? 0); return x; };
  const le = (i: number, n: number) => { let x = 0; for (let k = n - 1; k >= 0; k--) x = x * 256 + (b[i + k] ?? 0); return x; };
  let mime = '', width = 0, height = 0;
  if (be(0, 4) === 0x89504e47) { mime = 'image/png'; width = be(16, 4); height = be(20, 4); }
  else if (be(0, 3) === 0x474946) { mime = 'image/gif'; width = le(6, 2); height = le(8, 2); }
  else if (be(0, 2) === 0x424d) { mime = 'image/bmp'; width = le(18, 4); height = Math.abs(le(22, 4) | 0); }
  else if (be(0, 2) === 0xffd8) {
    mime = 'image/jpeg';
    for (let i = 2; i + 9 < b.length && b[i] === 0xff;) {
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { height = be(i + 5, 2); width = be(i + 7, 2); break; }
      i += m === 0xff ? 1 : 2 + be(i + 2, 2);
    }
  } else if (be(0, 4) === 0x52494646 && be(8, 4) === 0x57454250) {
    mime = 'image/webp';
    if (be(12, 4) === 0x56503858) { width = le(24, 3) + 1; height = le(27, 3) + 1; }
    else if (be(12, 4) === 0x5650384c) { const x = le(21, 4); width = (x & 0x3fff) + 1; height = ((x >>> 14) & 0x3fff) + 1; }
    else { width = le(26, 2) & 0x3fff; height = le(28, 2) & 0x3fff; }
  }
  if (!mime || !width || !height || width * height > LIMITS.pixels) return null;
  return { mime, width, height };
}
