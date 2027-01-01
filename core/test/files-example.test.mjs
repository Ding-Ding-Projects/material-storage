// The example that the iPhone test version shows in the Files app holds what its list says, and opens with the core.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { contents, folder } from '../../phone/ios/TestFlight/make-example.mjs';
import { b64, unb64 } from '../src/bytes.js';
import { openRangeWith } from '../src/object.js';
import { hash } from '../src/sodium.js';
import { inflate } from '../src/squeeze.js';

const plan = JSON.parse(readFileSync(new URL('example.json', folder), 'utf8')), stored = plan.objects.map((o) => new Uint8Array(readFileSync(new URL(o.name, folder))));
async function open(row) {
  const o = plan.objects[row.object], b = await openRangeWith(unb64(o.key), o.size, row.off, row.len, async (from, to) => stored[row.object].subarray(from, to)), out = row.z ? await inflate(b) : b;
  assert.equal(out.length, row.plain); assert.equal(b64(hash(16, unb64(plan.idKey), out)), row.id); return out;
}

test('every locked piece of the example opens', async () => {
  assert.deepEqual(readdirSync(folder).sort(), ['example.json', ...plan.objects.map((o) => o.name)].sort()); plan.objects.forEach((o, i) => assert.equal(stored[i].length, o.size));
  const c = contents(), pool = []; for (const [i, row] of plan.pool.entries()) { pool.push(await open(row)); assert.equal(Buffer.compare(pool[i], c.pool[i].plain), 0); }
  assert.ok(plan.pool.some((r) => r.z) && plan.pool.some((r) => !r.z));
  for (const [f, want] of [[plan.hello, c.hello], [plan.many, c.entry]]) { const b = await open(f.piece); assert.equal(Buffer.compare(b, want.plain), 0); assert.equal(createHash('sha256').update(b).digest('hex'), f.sha256); }
  assert.deepEqual(plan.large.map((f) => f.size), [2 ** 30, 2 ** 29]);
  for (const f of plan.large) { const h = createHash('sha256'); let n = 0; for (let i = 0; i < f.repeat; i++) { h.update(pool[i % pool.length]); n += pool[i % pool.length].length; } const end = await open(f.end); assert.equal(n + end.length, f.size); assert.equal(h.update(end).digest('hex'), f.sha256); }
});
