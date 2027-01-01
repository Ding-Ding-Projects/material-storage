// The examples that the iPhone's Files app is tested with still mean what the core means. If this fails, the stored
// format changed, and with it every vault that exists.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { b64, concat, unb64 } from '../src/bytes.js';
import { vaultKeys } from '../src/keys.js';
import { FRAME, HEAD, keyOf, open, openRangeWith, seal, TAG } from '../src/object.js';
import { hash } from '../src/sodium.js';
import { inflate } from '../src/squeeze.js';
import { served, sha } from './reader-vectors.mjs';

const v = JSON.parse(readFileSync(new URL('./reader-vectors.json', import.meta.url), 'utf8')), keys = vaultKeys(unb64(v.vk)), places = served(v);
/** What vault.js does for one piece: the copies in turn, until one is right. */
async function piece(chunk, key) {
  let last = new Error('No copy.');
  for (const c of chunk.copies) try {
    const o = v.objects[c.object], sent = places.get(o.name), b = await openRangeWith(unb64(key ?? o.key), o.size, c.off, c.len, async (from, to) => sent.subarray(from, to)), out = c.z ? await inflate(b) : b;
    if (out.length !== chunk.plain || b64(hash(16, unb64(v.idKey), out)) !== chunk.id) throw new Error('Another piece.');
    return out;
  } catch (e) { last = e; }
  throw last;
}

test('the core still locks the examples to the very same bytes', () => {
  assert.equal(b64(keys.id), v.idKey); let same = 0;
  for (const o of v.objects) {
    if (o.of) continue; assert.equal(b64(keyOf(keys.obj, o.name)), o.key); const stored = new Uint8Array(Buffer.from(o.b64, 'base64')); assert.equal(stored.length, o.size);
    if (o.wrongMark) { assert.throws(() => open(keys.obj, o.name, stored)); continue; }
    const content = open(keys.obj, o.name, stored); assert.equal(content.length, o.length); assert.equal(sha(content), o.content);
    assert.equal(Buffer.compare(seal(keys.obj, o.name, content, unb64(o.salt)), stored), 0); same++;
  }
  assert.equal(same, 4);
});

test('the examples hold every way a piece can lie', () => {
  const [big] = v.objects, frameOf = (x) => Math.floor((x + 8) / FRAME), last = (big.size - HEAD) / (FRAME + TAG) - 1, at = v.files[0].chunks.map((c) => c.copies[0]), over = (c) => frameOf(c.off) !== frameOf(c.off + c.len - 1);
  assert.equal(last, 3); assert.ok(at.some((c) => over(c) && !c.z)); assert.ok(at.some((c) => over(c) && c.z)); assert.ok(at.some((c) => c.z && !over(c))); assert.ok(at.some((c) => frameOf(c.off) === last));
  assert.ok(v.files.some((f) => !f.size && !f.chunks.length)); assert.ok(v.files.some((f) => f.chunks[0]?.copies.length === 2 && v.objects[f.chunks[0].copies[0].object].hurt));
});

for (const f of v.files) test(`${f.name} opens`, async () => {
  const b = concat(...await Promise.all(f.chunks.map((c) => piece(c)))); assert.equal(b.length, f.size); assert.equal(sha(b), f.sha256);
});
test('the damaged first copy alone does not open', async () => { const c = v.files.find((f) => f.name.startsWith('first copy')).chunks[0]; await assert.rejects(piece({ ...c, copies: c.copies.slice(0, 1) })); });
for (const w of v.wrong) test(`refused: ${w.why}`, async () => { await assert.rejects(piece(w.chunk, w.key)); });
