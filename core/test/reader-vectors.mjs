// The examples in reader-vectors.json: single stored objects with fixed keys, and files that lie in them in every
// way a file can lie. The reader of the iPhone's Files app opens the same examples, so it and the core cannot differ.
import { createHash } from 'node:crypto';
import { b64, concat, nameOf, u64, utf8 } from '../src/bytes.js';
import { vaultKeys } from '../src/keys.js';
import { FRAME, HEAD, keyOf, seal, TAG } from '../src/object.js';
import { hash, lock } from '../src/sodium.js';
import { deflate } from '../src/squeeze.js';

const fixed = (n, from) => Uint8Array.from({ length: n }, (_, i) => (from + i * 7) & 255);
const full64 = (b) => Buffer.from(b).toString('base64');
export const sha = (b) => createHash('sha256').update(b).digest('hex');
/** Bytes that do not get smaller, and are the same each time. */
function noise(n, seed) { const out = new Uint8Array(n); let x = seed; for (let i = 0; i < n; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; out[i] = x >>> 11; } return out; }
/** Bytes that get a little smaller: every third one is a zero. */
const thin = (n, seed) => noise(n, seed).map((x, i) => (i % 3 ? x : 0));

/** What a place sends for an object that was changed on the way. */
export function changed(bytes, how) {
  const b = bytes.slice(), step = FRAME + TAG;
  if (how.flip !== undefined) b[how.flip] ^= 1;
  if (how.swap) { const [x, y] = how.swap.map((i) => bytes.subarray(HEAD + i * step, HEAD + (i + 1) * step)); b.set(y, HEAD + how.swap[0] * step); b.set(x, HEAD + how.swap[1] * step); }
  return how.cut === undefined ? b : b.subarray(0, how.cut);
}
/** Every object by the name it is fetched under, as a place would send it. */
export const served = (v) => new Map(v.objects.map((o) => { const b = new Uint8Array(Buffer.from((o.of ? v.objects.find((x) => x.name === o.of) : o).b64, 'base64')); return [o.name, o.hurt ? changed(b, o.hurt) : b]; }));

export async function readerVectors() {
  const vk = fixed(32, 1), keys = vaultKeys(vk), objects = [], cs = 200_000;
  const nameAt = (i) => `p${nameOf(fixed(16, 40 + i * 11))}`, saltAt = (i) => fixed(16, 90 + i * 13);
  const add = (content, more = {}) => { const i = objects.length, name = nameAt(i), bytes = more.bytes ?? seal(keys.obj, name, content, saltAt(i)); delete more.bytes; objects.push({ name, key: b64(keyOf(keys.obj, name)), salt: b64(saltAt(i)), size: bytes.length, content: sha(content), length: content.length, b64: full64(bytes), ...more }); return i; };
  const store = async (plain, squeeze) => ({ id: b64(hash(16, keys.id, plain)), plain: plain.length, z: squeeze ? 1 : 0, body: squeeze ? await deflate(plain) : plain });
  const lay = (chunks, object) => { let off = 0; return chunks.map(({ body, ...c }) => { const at = { object, off, len: body.length, z: c.z }; off += body.length; return { id: c.id, plain: c.plain, copies: [at] }; }); };

  // Four frames. The second piece goes over the edge of a frame, the fourth does so while it is compressed, and the last lies in the last frame.
  const big = [noise(cs, 11), noise(cs, 12), utf8('The same line again and again. '.repeat(8000)).subarray(0, cs), thin(cs, 13), noise(cs, 14), noise(cs, 15), noise(70_000, 16)];
  const bigParts = []; for (const [i, p] of big.entries()) bigParts.push(await store(p, i === 2 || i === 3));
  const a = add(concat(...bigParts.map((c) => c.body))), pieces = lay(bigParts, a);
  const note = utf8('A short note, 一封短信. '.repeat(40)), noteParts = [await store(note, true)];
  const n = add(concat(...noteParts.map((c) => c.body)));
  const twice = noise(60_000, 17), one = [await store(twice, false)];
  const first = add(twice, { hurt: { flip: HEAD + 20_000 } }), second = add(concat(noise(99, 18), twice));
  // The only frame says that more frames follow.
  const markName = nameAt(objects.length), markSalt = saltAt(objects.length), markPlain = new Uint8Array(65536); markPlain.set(u64(twice.length)); markPlain.set(twice, 8);
  const head = seal(keys.obj, markName, twice, markSalt).subarray(0, HEAD);
  const mark = add(twice, { wrongMark: true, bytes: concat(head, lock(keyOf(keys.obj, markName), concat(markSalt, u64(0)), new Uint8Array([0]), markPlain)) });
  const frame = (i, at = 50) => HEAD + i * (FRAME + TAG) + at;
  // An object with `of` is a changed copy of another one, so its bytes are not written twice.
  const wrong = [], bad = (why, chunk, more = {}) => wrong.push({ why, chunk, ...more }), hurt = (why, how, chunk, more) => { const o = objects[a], i = objects.length; objects.push({ name: nameAt(i), of: o.name, key: o.key, size: more?.size ?? o.size, hurt: how }); bad(why, { ...chunk, copies: chunk.copies.map((c) => ({ ...c, object: i })) }); };
  hurt('one byte was changed', { flip: frame(1) }, pieces[1]);
  hurt('the first two frames were swapped', { swap: [0, 1] }, pieces[1]);
  hurt('the last two frames were swapped', { swap: [2, 3] }, pieces[6]);
  hurt('one byte of the salt was changed', { flip: 9 }, pieces[6]);
  hurt('it does not begin like something this app stored', { flip: 0 }, pieces[0]);
  hurt('the end was cut off, and the size was changed to match', { cut: HEAD + 2 * (FRAME + TAG) }, pieces[1], { size: HEAD + 2 * (FRAME + TAG) });
  hurt('the end was cut off', { cut: HEAD + 3 * (FRAME + TAG) + 9000 }, pieces[6]);
  bad('the last frame has the mark of one in the middle', { ...lay(one, mark)[0] });
  bad('the key belongs to another object', pieces[0], { key: objects[n].key });
  bad('the name of the piece is another one', { ...pieces[0], id: pieces[1].id });
  bad('a compressed piece is named as a plain one', { ...pieces[2], plain: pieces[2].copies[0].len, copies: [{ ...pieces[2].copies[0], z: 0 }] });
  bad('a plain piece is named as a compressed one', { ...pieces[0], copies: [{ ...pieces[0].copies[0], z: 1 }] });
  bad('a compressed piece holds more than it should', { ...pieces[2], plain: 1000 });
  bad('a compressed piece holds less than it should', { ...pieces[2], plain: cs + 1 });
  bad('a compressed piece ends too early', { ...pieces[3], copies: [{ ...pieces[3].copies[0], len: pieces[3].copies[0].len - 500 }] });
  bad('something follows a compressed piece', { ...pieces[3], copies: [{ ...pieces[3].copies[0], len: pieces[3].copies[0].len + 500 }] });
  bad('the piece lies behind the end of the object', { ...pieces[6], copies: [{ ...pieces[6].copies[0], off: 1048568 - 69_999 }] });
  return {
    note: 'Examples for programs that read stored objects, with fixed keys. Made by core/test/make-vectors.mjs. Nothing here protects anything.',
    vk: b64(vk), idKey: b64(keys.id), objects,
    files: [
      { name: 'pieces.bin', size: big.reduce((k, p) => k + p.length, 0), sha256: sha(concat(...big)), chunks: pieces },
      { name: 'note.txt', size: note.length, sha256: sha(note), chunks: lay(noteParts, n) },
      { name: 'nothing.txt', size: 0, sha256: sha(new Uint8Array(0)), chunks: [] },
      { name: 'first copy damaged.bin', size: twice.length, sha256: sha(twice), chunks: [{ id: one[0].id, plain: twice.length, copies: [{ object: first, off: 0, len: twice.length, z: 0 }, { object: second, off: 99, len: twice.length, z: 0 }] }] },
    ], wrong,
  };
}
