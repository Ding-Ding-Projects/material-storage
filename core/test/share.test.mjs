import test from 'node:test';
import assert from 'node:assert/strict';
import { linkOf, makeBundle, makeShare, openBundle, partsOf, planBundle, readLink } from '../src/share.js';
import { zip } from '../src/export.js';

const enc = (s) => new TextEncoder().encode(s), all = async (it) => { const o = []; for await (const c of it) o.push(c); return Buffer.concat(o); };
const file = (path, bytes, mtime = 5) => ({ path, size: bytes.length, mtime, async* stream() { for (let i = 0; i < bytes.length; i += 777) yield bytes.subarray(i, i + 777); }, read: async (a, b) => bytes.subarray(a, b) });
const big = new Uint8Array(200_000).map((_, i) => (i * 31) ^ (i >> 7)), files = [file(['Trip', 'a.txt'], enc('hello')), file(['Trip', 'empty'], new Uint8Array(0)), file(['Trip', 'deep', 'é 早晨.bin'], big), file(['z.html'], enc('<b>z</b>'))];
const site = (box) => async (url) => { const n = /\/(s[a-z2-7]{26})(\.bin)?$/.exec(String(url))[1], b = typeof box === 'function' ? await box(n) : box.get(n); return b ? new Response(b) : new Response('', { status: 404 }); };

test('several files come back whole through one link, whole and piece by piece', async () => {
  const box = new Map(), s = await makeBundle({ title: 'Trip', files, until: 99 }, async (n, b) => { box.set(n, b); }, { cut: 65528 }), link = linkOf({ ...s, where: { g: ['someone', 'vault'] } });
  assert.deepEqual([...box.keys()].sort(), partsOf(s).sort()); assert.equal(partsOf(s)[0], s.id); assert.ok(link.length < 230, String(link.length));
  for (const b of box.values()) for (const w of ['Trip', 'hello', '早晨']) assert.ok(!Buffer.from(b).includes(w));
  const o = await openBundle(link, { fetch: site(box) }); assert.equal(o.title, 'Trip'); assert.equal(o.until, 99); assert.equal(o.total, files.reduce((n, f) => n + f.size, 0)); assert.deepEqual(o.files.map((f) => f.path.join('/')), ['Trip/a.txt', 'Trip/empty', 'Trip/deep/é 早晨.bin', 'z.html']);
  assert.deepEqual(await all(o.files[2].stream()), Buffer.from(big)); assert.equal((await all(o.files[0].stream())).toString(), 'hello'); assert.equal((await all(o.files[1].stream())).length, 0);
  const z = await all(zip(o.files.map((f) => ({ kind: 'file', ...f })))); assert.equal(z.readUInt32LE(0), 0x04034b50);
  // One piece in another's place is not taken for it.
  const [, p0, p1] = partsOf(s), mixed = new Map(box); mixed.set(p0, box.get(p1)); mixed.set(p1, box.get(p0)); await assert.rejects(all((await openBundle(link, { fetch: site(mixed) })).files[2].stream()));
  await assert.rejects(openBundle(link.replace(/.{3}$/, 'AAA'), { fetch: site(box) })); await assert.rejects(openBundle(link, { fetch: site(new Map()) }), /switched off/);
});
test('a share without a copy gives the same files, and nothing by another name', async () => {
  const s = planBundle({ title: 'Trip', files }, { cut: 65528 }), link = linkOf({ ...s, where: { s: 1 } }, 'https://x-y.trycloudflare.com/'); assert.match(readLink(link).url, /^https:\/\/x-y\.trycloudflare\.com\/p\/s[a-z2-7]{26}\.bin$/);
  const o = await openBundle(link, { fetch: site(s.part) }); assert.deepEqual(await all(o.files[2].stream()), Buffer.from(big)); for (const n of [0, 1, 999, big.length >> 1, big.length - 1, big.length]) assert.deepEqual(await all(o.files[2].stream(undefined, n)), Buffer.from(big.subarray(n)), `from byte ${n} on`); assert.equal((await all(o.files[3].stream())).toString(), '<b>z</b>'); assert.equal(await s.part(`s${'a'.repeat(26)}`), null);
});
test('a broken connection is tried again and goes on where it was', async () => {
  const s = planBundle({ title: 'Trip', files }, { cut: 65528 }), link = linkOf({ ...s, where: { s: 1 } }, 'https://x.example/'), good = site(s.part), seen = new Map(), waits = []; let n = 0;
  const o = await openBundle(link, { fetch: async (u) => { seen.set(u, (seen.get(u) ?? 0) + 1); if (++n === 3) throw new TypeError('gone'); if (n === 4) return new Response('', { status: 502 }); return good(u); }, onWait: (i) => waits.push(i) });
  assert.deepEqual(await all(o.files[2].stream()), Buffer.from(big)); assert.ok(waits.length >= 2 && waits.at(-1) === 0); assert.ok([...seen.values()].every((x) => x <= 3));
  const off = await openBundle(link, { fetch: async (u) => (seen.set('x', 0), (++n % 2 ? good(u) : new Response('', { status: 404 }))), onWait: () => assert.fail('a link that is off is not waited for') }).catch((e) => e); assert.ok(off);
});
test('names from someone else stay inside the folder, and an old link opens the same way', async () => {
  const s = planBundle({ title: '../up', files: [file(['..', '..', 'etc', 'x'], enc('1')), file(['a\\b'], enc('2')), file(['A_b'], enc('3'))] }), o = await openBundle(linkOf({ ...s, where: { s: 1 } }, 'https://x.example/'), { fetch: site(s.part) });
  assert.deepEqual(o.files.map((f) => f.path.join('/')), ['etc/x', 'a_b', 'A_b (2)']); assert.ok(!/[\\/]/.test(o.title));
  let box; const one = await makeShare({ name: 'n.txt', bytes: enc('old') }, [{ id: 'x', putShared: async (n, b) => { box = new Map([[n, b]]); return { where: { g: ['a', 'b'] } }; } }]), p = await openBundle(one.link, { fetch: site(box) }); assert.equal(p.files.length, 1); assert.equal((await all(p.files[0].stream())).toString(), 'old');
});
test('sixty gigabytes are planned at once and made part by part', async () => {
  const s = planBundle({ title: 'x', files: [{ path: ['x'], size: 60 * 2 ** 30, read: async (a, b) => new Uint8Array(b - a).fill(7) }] }); assert.ok(s.parts > 7000);
  const end = partsOf(s).at(-1), b = await s.part(end); assert.ok(b.length > 1000);
});
