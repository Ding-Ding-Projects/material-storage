// Section 3: what is stored at a place. Each object is locked in frames of 256 KiB, so any part can be
// read by itself, and it is filled up to the next power of two.
import { concat, nameOf, readU64, u64, utf8 } from './bytes.js';
import { Damaged } from './keys.js';
import { hash, lock, random, unlock } from './sodium.js';

export const FRAME = 262144, TAG = 16, HEAD = 24;
export const SIZES = Array.from({ length: 11 }, (_, i) => 2 ** (16 + i));
/** The most one object can hold. */
export const MOST = SIZES.at(-1) - 8;
export const fits = (n) => SIZES.find((s) => s >= n + 8);
const MAGIC = new Uint8Array([0x4d, 0x53, 0x56, 0x31, 1, 0, 0, 0]), LAST = new Uint8Array([1]), MORE = new Uint8Array([0]);

export const newName = (kind) => kind + nameOf(random(16));
export const isName = (n) => /^[plrs][a-z2-7]{26}$/.test(n);
export const keyOf = (objKey, name) => hash(32, objKey, utf8(name));
const nonce = (n, i) => concat(n, u64(i));

export function sealWith(key, content, salt = random(16)) {
  const size = fits(content.length);
  if (!size) throw new Error('That is too much for one object.');
  const plain = new Uint8Array(size); plain.set(u64(content.length)); plain.set(content, 8);
  const frames = Math.ceil(size / FRAME), out = new Uint8Array(HEAD + size + frames * TAG);
  out.set(MAGIC); out.set(salt, 8);
  for (let i = 0; i < frames; i++) out.set(lock(key, nonce(salt, i), i === frames - 1 ? LAST : MORE, plain.subarray(i * FRAME, (i + 1) * FRAME)), HEAD + i * (FRAME + TAG));
  return out;
}
/** How many bytes a content of this length has once it is locked. */
export const sealedSize = (n) => { const size = fits(n); return HEAD + size + Math.ceil(size / FRAME) * TAG; };
export const seal = (objKey, name, content, salt) => sealWith(keyOf(objKey, name), content, salt);

function head(b) { if (b.length < HEAD || MAGIC.some((x, i) => b[i] !== x)) throw new Damaged('This is not something this app stored.'); return b.subarray(8, HEAD); }
export function openWith(key, bytes) {
  const salt = head(bytes), body = bytes.length - HEAD, frames = Math.ceil(body / (FRAME + TAG)), plain = new Uint8Array(Math.max(0, body - frames * TAG));
  if (!SIZES.includes(plain.length)) throw new Damaged();
  for (let i = 0; i < frames; i++) {
    const p = unlock(key, nonce(salt, i), i === frames - 1 ? LAST : MORE, bytes.subarray(HEAD + i * (FRAME + TAG), HEAD + (i + 1) * (FRAME + TAG)));
    if (!p) throw new Damaged();
    plain.set(p, i * FRAME);
  }
  const n = readU64(plain); if (n > plain.length - 8) throw new Damaged();
  return plain.subarray(8, 8 + n);
}
/** Whether all of it opens. One frame at a time, so a large part needs no second room of its size in memory, and with a pause every few
 *  frames, so a screen that asks for something meanwhile does not wait until the end. */
export async function sound(objKey, name, bytes) {
  const size = bytes.length - HEAD - Math.ceil((bytes.length - HEAD) / (FRAME + TAG)) * TAG; if (!SIZES.includes(size) || MAGIC.some((x, i) => bytes[i] !== x)) return false;
  const key = keyOf(objKey, name), salt = bytes.subarray(8, HEAD), frames = Math.ceil(size / FRAME);
  for (let i = 0; i < frames; i++) {
    const p = unlock(key, nonce(salt, i), i === frames - 1 ? LAST : MORE, bytes.subarray(HEAD + i * (FRAME + TAG), HEAD + (i + 1) * (FRAME + TAG)));
    if (!p || (!i && readU64(p) > size - 8)) return false; if (i % 16 === 15 && i < frames - 1) await new Promise((ok) => setTimeout(ok));
  }
  return true;
}
export const open = (objKey, name, bytes) => openWith(keyOf(objKey, name), bytes);

/** Reads `length` bytes of the content from `from` on. `get(a, b)` gives the stored bytes a up to b. */
export const openRange = (objKey, name, ...rest) => openRangeWith(keyOf(objKey, name), ...rest);
export async function openRangeWith(key, size, from, length, get) {
  if (!length) return new Uint8Array(0);
  const frames = Math.ceil((size - HEAD) / (FRAME + TAG)), a = Math.floor((from + 8) / FRAME), b = Math.floor((from + 8 + length - 1) / FRAME);
  if (b >= frames) throw new Damaged();
  const start = HEAD + a * (FRAME + TAG), end = Math.min(size, HEAD + (b + 1) * (FRAME + TAG));
  const [first, part] = await Promise.all([get(0, HEAD), get(start, end)]), salt = head(first), out = [];
  if (part.length !== end - start) throw new Damaged();
  for (let i = a; i <= b; i++) {
    const p = unlock(key, nonce(salt, i), i === frames - 1 ? LAST : MORE, part.subarray((i - a) * (FRAME + TAG), (i - a + 1) * (FRAME + TAG)));
    if (!p) throw new Damaged();
    out.push(p);
  }
  const all = out.length === 1 ? out[0] : concat(...out), at = from + 8 - a * FRAME;
  return all.subarray(at, at + length);
}
