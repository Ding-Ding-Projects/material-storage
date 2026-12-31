import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryPlace, newVaultKey, openVault, bytesSource, ROOT, utf8 } from '../src/index.js';
import { PIECE, pieces, radiclePlace } from '../src/places/radicle.js';
import { random } from '../src/sodium.js';

const RID = 'rad:z3gqcJUoA1n9HaHKufZs5FCSGazv5';
/** A repository in memory, and a server that hands out its files the way the public ones do: 4 MiB at most. */
function repo() {
  const files = new Map(), parts = {};
  const writer = { index: async () => ({ ...parts }), read: async (n, i) => files.get(`parts/${n}/${i}`), record: async () => files.get('record.json'), async put(n, b) { for (let i = 0; i < pieces(b.length); i++) files.set(`parts/${n}/${i}`, b.slice(i * PIECE, (i + 1) * PIECE)); parts[n] = b.length; }, async remove(n) { delete parts[n]; }, async keepRecord(b) { files.set('record.json', b); }, async settle() { files.set('index.json', utf8(JSON.stringify({ parts }))); } };
  const asked = [], fetch = async (url) => { asked.push(url); const path = /^https:\/\/one\.example\/raw\/(rad:z\w+)\/head\/(.+)$/.exec(url); if (!path || path[1] !== RID) return new Response('', { status: 502 }); const b = files.get(path[2]); return !b ? new Response('', { status: 404 }) : b.length > 4 << 20 ? new Response('', { status: 413 }) : new Response(b); };
  return { files, writer, fetch, asked };
}
const vk = newVaultKey(), make = (o) => openVault({ vk, dev: 'aaa', local: memoryPlace('local'), ...o });

test('Radicle takes starred files only, on top of the copies, and any device reads them there', async () => {
  const r = repo(), one = memoryPlace('one'), rad = radiclePlace({ rid: RID, writer: r.writer }), v = await make({ places: [one, rad], copies: 2 });
  const big = random(7_000_000), plain = random(6_000_000), a = await v.add(ROOT, 'star.bin', bytesSource(big)); await v.sync(); const b = await v.add(ROOT, 'plain.bin', bytesSource(plain)); await v.sync();
  assert.equal(v.whereIs(a).places[rad.id], 0, 'nothing is starred yet'); assert.equal((await v.sync()).errors.length, 0);
  await v.mark([a], 'star', true); const s = await v.sync(); assert.deepEqual(s.errors, []); assert.equal(v.whereIs(a).places[rad.id], v.whereIs(a).packs); assert.equal(v.whereIs(b).places[rad.id], 0); await rad.settle();
  const other = await make({ dev: 'bbb', places: [radiclePlace({ rid: RID, fetch: r.fetch, seeds: ['https://down.example', 'https://one.example'] })] }); await other.sync();
  assert.deepEqual(await other.read(a), big); assert.deepEqual(await other.read(a, 6_999_000, 500), big.slice(6_999_000, 6_999_500)); await assert.rejects(other.read(b));
  // A device that only reads there never tries to write, and says so when it is made to.
  await other.add(ROOT, 'new.txt', bytesSource(utf8('x'))); assert.deepEqual((await other.sync()).errors, []); await assert.rejects(other.places[0].put('p', big), /Only the computer/);
  assert.ok(![...r.files.values()].some((f) => Buffer.from(f).includes('star.bin')));
});

test('a damaged piece and a wrong name are refused', async () => {
  const r = repo(), rad = radiclePlace({ rid: RID, writer: r.writer }), v = await make({ places: [rad] }), a = await v.add(ROOT, 'a', bytesSource(random(500_000))); await v.mark([a], 'star', true); await v.sync(); await rad.settle();
  const n = [...r.files.keys()].find((k) => k.startsWith('parts/p')); r.files.set(n, r.files.get(n).slice(1));
  await assert.rejects(radiclePlace({ rid: RID, fetch: r.fetch, seeds: ['https://one.example'] }).get(n.split('/')[1]), /damaged/); assert.throws(() => radiclePlace({ rid: 'rad:../x' }), /not a Radicle/);
});
