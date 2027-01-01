// The extra copy at Hugging Face, against a small stand-in that checks every signature like the real gateway would.
import test from 'node:test';
import assert from 'node:assert/strict';
import { signed } from '../src/places/huggingface.js';
import { bucketStandIn } from './bucket-stand-in.mjs';
import { newName } from '../src/object.js';
import { bytesSource, memoryPlace, newVaultKey, openVault, ROOT } from '../src/index.js';
import { random } from '../src/sodium.js';

test('the signature is the one in Amazon’s own example', () => {
  const h = signed({ method: 'GET', url: 'https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J', keyId: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', at: Date.UTC(2013, 4, 24) });
  assert.equal(h.authorization.split('Signature=')[1], '34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7');
});
test('parts go in and out, in pages, and a wrong key, a public bucket and a full plan are told apart', async (t) => {
  const h = await bucketStandIn(); t.after(h.close); const p = h.place(), a = []; await p.check(); assert.match(h.s.files.get('README.md').toString(), /not a model and not a data set/); for (let i = 0; i < 8; i++) { a.push(newName('p')); await p.put(a[i], random(100 + i)); } assert.equal((await h.place().list()).size, 8); const x = random(5000); await p.put(a[0], x); assert.deepEqual(await p.get(a[0]), x); assert.deepEqual(await p.get(a[0], 10, 20), x.slice(10, 20)); await p.remove(a[0]); await assert.rejects(p.get(a[0]), { missing: true }); assert.equal(await p.readRecord(), null); await p.writeRecord({ rev: 2 }); assert.deepEqual(await p.readRecord(), { rev: 2 });
  await assert.rejects(h.place({ secret: 'wrong' }).check(), { signIn: true }); h.s.open = true; await assert.rejects(p.check(), { code: 'public' }); h.s.full = true; await assert.rejects(p.put(a[1], x), { full: true }); h.s.there = false; await assert.rejects(p.check(), { code: 'bucket' });
});
test('it gets everything as an extra copy and never counts as one', async (t) => {
  const h = await bucketStandIn(); t.after(h.close); const main = Object.assign(memoryPlace('main'), { id: 'main' }), v = await openVault({ vk: newVaultKey(), dev: 'a', local: memoryPlace(), places: [h.place()], copies: 1 }), f = await v.add(ROOT, 'x', bytesSource(random(300_000))); assert.deepEqual((await v.sync()).errors, []); const w = v.whereIs(f?.id ?? v.find('x')); assert.equal(w.places[h.place().id], w.packs); assert.equal(await v.makeRoom(), 0, 'with nothing but this copy nothing leaves the device'); v.setPlaces([h.place(), main], 1); await v.sync(); assert.ok(await v.makeRoom() > 0);
});
