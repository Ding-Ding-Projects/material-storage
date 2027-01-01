// Camera raw files carry a finished JPEG the camera made. It is found through the file's own list where that
// is a TIFF list (DNG, NEF, CR2, ARW and more), and by looking for it in the first part otherwise.
import { Src } from './source';

const SCAN = 16 << 20, JPEG_MOST = 64 << 20;

/** What earlier looks through the same bytes found out, so that no part is gone through twice: the places
 *  already walked, and the place from which there is no end mark any more. */
export interface Seen { walked: Uint8Array; noEnd: number }
export const fresh = (b: Uint8Array): Seen => ({ walked: new Uint8Array(b.length), noEnd: b.length });

/** Where the JPEG starting at `at` ends, or 0 when it is not one that a browser can draw. After a find,
 *  only look again from its end onwards. */
export function jpegEnd(b: Uint8Array, at: number, seen: Seen = fresh(b)): number {
  if (b[at] !== 0xff || b[at + 1] !== 0xd8 || b[at + 2] !== 0xff) return 0;
  let p = at + 2;
  while (p + 4 <= b.length && b[p] === 0xff) {
    if (seen.walked[p]) return 0; // another start came through here and it led nowhere
    seen.walked[p] = 1;
    const m = b[p + 1];
    if (m === 0xc3) return 0; // the lossless kind is the sensor's own data, not a picture to show
    if (m === 0xda) {
      const from = p + 2;
      for (p = from; p < seen.noEnd && p + 1 < b.length; p++) if (b[p] === 0xff && b[p + 1] === 0xd9) return p + 2;
      seen.noEnd = Math.min(seen.noEnd, from); return 0;
    }
    if (m === 0xff) { p++; continue; }
    p += 2 + ((b[p + 2] << 8) | b[p + 3]);
  }
  return 0;
}

async function listed(s: Src): Promise<[number, number][]> {
  const h = await s.read(0, 8), little = h[0] === 0x49 && h[1] === 0x49;
  if (!little && !(h[0] === 0x4d && h[1] === 0x4d)) return [];
  const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
  const todo = [view(h).getUint32(4, little)], seen = new Set<number>(), found: [number, number][] = [];
  while (todo.length && seen.size < 64) {
    const at = todo.shift()!; if (!at || at >= s.size || seen.has(at)) continue; seen.add(at);
    const n0 = await s.read(at, 2); if (n0.length < 2) continue;
    const n = view(n0).getUint16(0, little); if (n > 1000) continue;
    const list = await s.read(at + 2, n * 12 + 4); if (list.length < n * 12) continue;
    const v = view(list), tags = new Map<number, { type: number; count: number; value: number }>();
    for (let i = 0; i < n; i++) {
      const type = v.getUint16(i * 12 + 2, little), count = v.getUint32(i * 12 + 4, little);
      tags.set(v.getUint16(i * 12, little), { type, count, value: type === 3 && count === 1 ? v.getUint16(i * 12 + 8, little) : v.getUint32(i * 12 + 8, little) });
    }
    if (list.length >= n * 12 + 4) todo.push(v.getUint32(n * 12, little));
    const sub = tags.get(0x14a);
    if (sub) { if (sub.count === 1) todo.push(sub.value); else { const b = await s.read(sub.value, Math.min(sub.count, 16) * 4); for (let i = 0; i + 4 <= b.length; i += 4) todo.push(view(b).getUint32(i, little)); } }
    const one = tags.get(0x201), length = tags.get(0x202), strip = tags.get(0x111), size = tags.get(0x117), packing = tags.get(0x103)?.value, whole = tags.get(0x2e);
    if (one && length) found.push([one.value, length.value]);
    if ((packing === 6 || packing === 7) && strip?.count === 1 && size) found.push([strip.value, size.value]);
    if (whole) found.push([whole.value, whole.count]);
  }
  return found;
}

/** The largest JPEG inside, or undefined. */
export async function insideRaw(s: Src): Promise<Uint8Array | undefined> {
  // A real file lists a handful of pictures; a hostile one could list hundreds, each megabytes long.
  for (const [at, length] of (await listed(s)).sort((a, b) => b[1] - a[1]).slice(0, 8)) {
    if (length < 4 || length > JPEG_MOST || at + length > s.size) continue;
    const head = await s.read(at, Math.min(length, 256 << 10));
    if (head[0] !== 0xff || head[1] !== 0xd8) continue;
    const all = await s.read(at, length);
    if (jpegEnd(all, 0)) return all;
  }
  const first = await s.read(0, Math.min(s.size, SCAN));
  let best: Uint8Array | undefined;
  const seen = fresh(first);
  // Looked for by the second byte of its start, which is far rarer than the first: a file of one byte over
  // and over would otherwise be gone through one call at a time.
  for (let d = first.indexOf(0xd8, 1); d > 0 && d + 2 < first.length; d = first.indexOf(0xd8, d + 1)) {
    const i = d - 1; if (first[i] !== 0xff) continue;
    const end = jpegEnd(first, i, seen); if (!end) continue;
    if (end - i > (best?.length ?? 0)) best = first.subarray(i, end);
    d = end - 1;
  }
  return best;
}
