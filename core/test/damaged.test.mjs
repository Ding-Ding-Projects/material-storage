// A part that is damaged at a place, or was cut short there, counts as missing until a good one was sent again and read back. Until then
// the app never says that it can go, never shows the green dot for it, and never frees the good copy on this device.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bytesSource, memoryPlace, newVaultKey, openVault, ROOT } from '../src/index.js';
import { PlaceError } from '../src/places/memory.js';
import { nodePlatform } from '../src/platform/node.js';
import { random } from '../src/sodium.js';
import { createStorage } from '../src/storage.js';
import { registryStandIn } from './registry-stand-in.mjs';

const PW = 'purple otters dance 41', cost = { ops: 2, mem: 64 << 20 }, secret = { put: async (t) => Buffer.from(t).toString('base64'), get: async (t) => Buffer.from(t, 'base64').toString() }, open = [];
test.afterEach(async () => { for (const x of open.splice(0).reverse()) await x.close?.(); });
async function app(config, dir, { dir: own, spoil: change, ...more } = {}) { dir ??= own ?? mkdtempSync(join(tmpdir(), 'ms-damaged-')); const news = [], p = nodePlatform({ dir, secret, name: 'Phone', config, ...more }), s = (change?.(p), await createStorage(p, { cost, emit: (n, v) => news.push([n, v]) })); open.push(s); return Object.assign(s, { dir, checked: async () => { const { id } = await s.call('check'); for (let i = 0; i < 200; i++) { const w = (await s.call('work')).find((x) => x.id === id); if (w?.ended) break; await new Promise((ok) => setTimeout(ok, 20)); } return news.filter(([n]) => n === 'checked').at(-1)?.[1]; } }); }
const src = (b) => bytesSource(b), packs = (p) => [...p.m.keys()].filter((n) => n[0] === 'p'), flip = (b) => { const c = Buffer.from(b); c[c.length >> 1] ^= 1; return c; };
const vaultAt = async (places, o = {}) => { const v = await openVault({ vk: newVaultKey(), dev: 'aaa', local: memoryPlace('local'), places, copies: 1, ...o }); return v; };

for (const [what, hurt] of [['damaged', flip], ['cut short', (b) => b.subarray(0, 1000)]]) test(`a part that is ${what} at the only place: no yes, no green dot and nothing freed until a good one is there again`, async () => {
  const d = await registryStandIn(); open.push(d); const config = { docker: { registry: d.base, hub: d.base, gap: 0 } }, a = await app(config), { sheet } = await a.call('create', { email: 'a@b.co', password: PW, host: { kind: 'device' } }), bytes = random(300_000);
  await a.call('settings', { copies: 1 }).catch(() => {}); const { id } = await a.call('write', { name: 'photo.bin', bytes }); await a.call('place.docker', { user: 'sam', token: 'a token' }); await a.call('sync'); await a.call('key.have', { yes: true }); const dot = async () => (await a.call('item', { id })).stand.dot;
  assert.equal(await dot(), 'up'); assert.equal((await a.call('leave')).yes, true);
  const part = packs({ m: a.vault.places[0] && await a.vault.places[0].list() })[0], tag = [...d.tags.keys()].find((t) => t.startsWith(`${part}.`)), sha = tag.split('.')[2], good = d.blobs.get(sha); d.blobs.set(sha, hurt(good));

  // Sending is refused for now, so the damaged one stays.
  d.is.closed = true;
  const r = await a.checked(); assert.deepEqual([r.bad, r.lost, r.unread], [1, 0, 0]); await a.call('sync').catch(() => {}); await a.call('sync').catch(() => {});
  assert.notEqual(await dot(), 'up'); assert.equal((await a.call('leave')).yes, false); assert.equal((await a.call('makeRoom', { keep: 0 })).freed, 0); assert.deepEqual(Buffer.from(await a.call('read', { id })), Buffer.from(bytes));

  d.is.closed = false; await a.call('sync'); assert.deepEqual(Buffer.from(d.blobs.get(sha)), Buffer.from(good), 'the good one lies there again'); assert.equal(await dot(), 'up'); assert.equal((await a.call('leave')).yes, true); assert.ok((await a.call('makeRoom', { keep: 0 })).freed > 0); assert.deepEqual(Buffer.from(await a.call('read', { id })), Buffer.from(bytes));
  await a.close(); rmSync(a.dir, { recursive: true, force: true }); const b = await app(config); await b.call('fromPlace', { place: { kind: 'dockerhub', user: 'sam', token: 'a token' }, email: 'n@b.co', sheet, password: 'a whole new one 77' }); await b.call('sync'); assert.deepEqual(Buffer.from(await b.call('read', { id })), Buffer.from(bytes));
});

test('what was found damaged is still known after a start', async () => {
  const d = await registryStandIn(); open.push(d); const config = { docker: { registry: d.base, hub: d.base, gap: 0 } }, a = await app(config); await a.call('create', { email: 'a@b.co', password: PW, host: { kind: 'device' } }); const { id } = await a.call('write', { name: 'photo.bin', bytes: random(300_000) }); await a.call('place.docker', { user: 'sam', token: 'a token' }); await a.call('sync'); await a.call('key.have', { yes: true });
  const part = packs({ m: await a.vault.places[0].list() })[0], sha = [...d.tags.keys()].find((t) => t.startsWith(`${part}.`)).split('.')[2]; d.blobs.set(sha, flip(d.blobs.get(sha))); d.is.closed = true; await a.checked(); await a.call('sync').catch(() => {}); await a.close();
  const b = await app(config, a.dir); for (let i = 0; i < 100 && !b.vault; i++) await new Promise((ok) => setTimeout(ok, 20)); await b.call('sync').catch(() => {});
  assert.notEqual((await b.call('item', { id })).stand.dot, 'up'); assert.equal((await b.call('leave')).yes, false); assert.equal((await b.call('makeRoom', { keep: 0 })).freed, 0);
});

test('a place that names a part with another size does not have it, and gets it again', async () => {
  const p = memoryPlace('p'), v = await vaultAt([p]), bytes = random(300_000), id = await v.add(ROOT, 'a.bin', src(bytes)); await v.sync(); const [n] = packs(p), good = p.m.get(n); p.m.set(n, good.slice(0, 1000)); const put = p.put; p.put = async () => { throw new PlaceError('No.', { only: true }); };
  await v.sync(); assert.notEqual(v.stand(id).s, 'safe'); assert.equal(v.without(['p']).parts, 1); assert.equal(v.damaged(['p']).parts, 1); assert.equal(await v.makeRoom(), 0); p.put = put; await v.sync(); assert.deepEqual(Buffer.from(p.m.get(n)), Buffer.from(good)); assert.equal(v.stand(id).s, 'safe'); assert.equal(v.damaged(['p']).parts, 0);
});

test('a place that keeps the one it has under a name is asked to take the bad one away first', async () => {
  const p = memoryPlace('p'), put = p.put; p.put = async function (n, b) { if (!this.m.has(n)) await put.call(this, n, b); }; const v = await vaultAt([p]); await v.add(ROOT, 'a.bin', src(random(300_000))); await v.sync(); const [n] = packs(p), good = p.m.get(n); p.m.set(n, flip(good));
  assert.equal((await v.verify()).length, 1); await v.sync(); assert.deepEqual(Buffer.from(p.m.get(n)), Buffer.from(good)); assert.equal(v.damaged(['p']).parts, 0);
});

test('a place that keeps the bad one whatever is sent never counts, and the good copy stays here', async () => {
  const p = memoryPlace('p'), put = p.put, v = await vaultAt([p]), id = await v.add(ROOT, 'a.bin', src(random(300_000))); await v.sync(); const [n] = packs(p); p.m.set(n, flip(p.m.get(n))); p.remove = async () => false; let sent = 0; p.put = async function (m, b) { if (m === n) sent++; else await put.call(this, m, b); };
  await v.verify(); for (let i = 0; i < 5; i++) await v.sync(); assert.equal(sent, 2, 'not over and over'); assert.notEqual(v.stand(id).s, 'safe'); assert.equal(await v.makeRoom(), 0); v.hurry(); await v.sync(); assert.equal(sent, 3, 'again when somebody asks');
});

test('with a good copy at another place nothing is freed and the bad one is mended from there', async () => {
  const p = memoryPlace('p'), q = memoryPlace('q'), v = await vaultAt([p, q], { copies: 2 }), bytes = random(300_000), id = await v.add(ROOT, 'a.bin', src(bytes)); await v.sync(); const [n] = packs(p), good = p.m.get(n); assert.ok(await v.makeRoom() > 0); p.m.set(n, flip(good));
  assert.deepEqual(Buffer.from(await v.read(id)), Buffer.from(bytes), 'read from the good one'); assert.equal(v.damaged(['p', 'q']).parts, 1); await v.sync(); assert.deepEqual(Buffer.from(p.m.get(n)), Buffer.from(good)); assert.equal(v.damaged(['p', 'q']).parts, 0);
});

test('no good copy anywhere: it is said, and it never turns safe', async () => {
  const p = memoryPlace('p'), v = await vaultAt([p]), id = await v.add(ROOT, 'a.bin', src(random(300_000))); await v.sync(); await v.makeRoom(); const [n] = packs(p); p.m.set(n, flip(p.m.get(n))); const [b] = await v.verify(); assert.equal(b.lost, true); await v.sync(); await v.sync(); assert.equal(v.stand(id).s, 'fail'); assert.ok(p.m.has(n), 'the only one is not thrown away');
});

test('a place that does not answer is no damage', async () => {
  const p = memoryPlace('p'), v = await vaultAt([p]), id = await v.add(ROOT, 'a.bin', src(random(300_000))); await v.sync(); p.down = true; const bad = await v.verify(); assert.ok(bad.length && bad.every((b) => b.unread)); p.down = false; assert.equal(v.stand(id).s, 'safe'); assert.equal(v.damaged(['p']).parts, 0);
});

test('a damaged list of changes is mended too', async () => {
  const p = memoryPlace('p'), v = await vaultAt([p]); await v.add(ROOT, 'a.bin', src(random(1000))); await v.sync(); const n = [...p.m.keys()].find((x) => x[0] === 'l'), good = p.m.get(n); p.m.set(n, flip(good)); assert.equal((await v.verify()).length, 1); assert.ok(v.without(['p']).lists); await v.sync(); assert.deepEqual(Buffer.from(p.m.get(n)), Buffer.from(good)); assert.equal(v.damaged(['p']).parts, 0);
});

// ---- Over signing out, another account and a book that cannot be written ----
const guard = () => ({ on: async () => ({ yes: true, bound: true }), ask: async () => ({ yes: true }), seal: async ({ text }) => Buffer.from(text).toString('base64'), open: async ({ box }) => ({ yes: true, text: Buffer.from(box, 'base64').toString() }), drop: async () => {} });
const HERE = { kind: 'device' }, FIRST = { email: 'a@b.co', password: PW, host: HERE };
/** An account on this device with one file, whose only copy at the registry was good and is damaged now. The place takes nothing. `before` runs while all is still well. */
async function hurtApp({ more, before } = {}) {
  const d = await registryStandIn(); open.push(d); const config = { docker: { registry: d.base, hub: d.base, gap: 0 } }, a = await app(config, undefined, more), bytes = random(300_000);
  await a.call('create', FIRST); const { id } = await a.call('write', { name: 'photo.bin', bytes }); await a.call('copies', { n: 1 }); await a.call('place.docker', { user: 'sam', token: 'a token' }); await a.call('sync'); await a.call('key.have', { yes: true }); await a.call('sync'); await before?.(a);
  const part = packs({ m: await a.vault.places[0].list() })[0], sha = [...d.tags.keys()].find((t) => t.startsWith(`${part}.`)).split('.')[2]; d.blobs.set(sha, flip(d.blobs.get(sha))); d.is.closed = true; assert.equal((await a.checked()).bad, 1); await a.call('sync').catch(() => {});
  const dot = async () => (await a.call('item', { id })).stand.dot, reads = async () => Buffer.from(await a.call('read', { id })).equals(Buffer.from(bytes));
  /** Nothing counts while the place refuses, and once it takes the part again all is well, with the file whole all the time. */
  const holds = async (what) => {
    await a.call('sync').catch(() => {}); assert.notEqual(await dot(), 'up', what); assert.equal((await a.call('leave')).yes, false, what); assert.equal((await a.call('makeRoom', { keep: 0 })).freed, 0, what);
    d.is.closed = false; await a.call('sync'); assert.equal(await dot(), 'up', what); assert.ok((await a.call('makeRoom', { keep: 0 })).freed > 0, what); assert.ok(await reads(), what);
  };
  return Object.assign(a, { d, config, id, dot, reads, holds });
}

test('what was found damaged is still known after signing out and in, because the files stayed here', async () => {
  const a = await hurtApp(); await a.call('signOut'); await a.call('signIn', FIRST); await a.holds('place still refuses');
  const b = await hurtApp(); await b.call('signOut'); b.d.is.closed = false; await b.call('signIn', FIRST); await b.call('sync'); assert.equal(await b.dot(), 'up'); assert.ok((await b.call('makeRoom', { keep: 0 })).freed > 0); assert.ok(await b.reads(), 'mended before anything was freed');
});

test('the same when an account behind a face is taken off the list: its files stay here as well', async () => {
  const a = await hurtApp({ more: { guard: guard() } }); await a.call('face.on'); await a.call('signOut'); assert.equal((await a.call('state')).kept.length, 1); await a.call('kept.forget'); assert.equal((await a.call('state')).kept.length, 0); await a.call('signIn', FIRST); await a.holds('after kept.forget');
});

test('a yes from before does not count any more once a part was found damaged, also not in another account', async () => {
  for (const hurt of [true, false]) {
    const a = await hurtApp({ before: async (x) => { assert.equal((await x.call('leave')).yes, true); } }); if (!hurt) { a.d.is.closed = false; await a.call('sync'); } await a.call('signOut');
    const e = await registryStandIn(); open.push(e); Object.assign(a.config.docker, { registry: e.base, hub: e.base }); await a.call('create', { ...FIRST, email: 'second@b.co' }); await a.call('place.docker', { user: 'sam', token: 'a token' }); await a.call('sync'); await a.call('key.have', { yes: true }); await a.call('sync');
    const r = await a.call('leave'); assert.deepEqual([r.yes, r.why.map((w) => [w.code, w.accounts]), r.others.map((x) => x.email)], hurt ? [false, [['kept', ['a@b.co']]], []] : [true, [], ['a@b.co']], hurt ? 'damaged' : 'mended again'); await a.close();
  }
});

test('a damaged part that could not be written down counts all the same, also over a lock and a sign-out, and is written later', async () => {
  for (const [what, go] of [['a round', async () => {}], ['a lock', async (a) => { await a.call('lock'); await a.call('unlock', { password: PW }); }], ['a sign-out', async (a) => { await a.call('signOut'); await a.call('signIn', FIRST); }]]) {
    const dir = mkdtempSync(join(tmpdir(), 'ms-damaged-')), { kv } = nodePlatform({ dir, secret }); let full = true, tried = 0;
    const a = await hurtApp({ more: { dir, kv: { ...kv, set: async (k, v) => { if (full && k.endsWith(' damaged')) { tried++; throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' }); } return kv.set(k, v); } } } });
    assert.ok(tried > 1, 'tried again'); assert.deepEqual(await kv.keys('safe-at').then((l) => l.filter((k) => k.endsWith(' damaged'))), []); await go(a); assert.notEqual(await a.dot(), 'up', what); assert.equal((await a.call('makeRoom', { keep: 0 })).freed, 0, what);
    full = false; await a.call('sync').catch(() => {}); assert.equal((await kv.keys('safe-at')).filter((k) => k.endsWith(' damaged')).length, 1, `written after ${what}`); await a.holds(what); await a.close();
  }
});

test('a write that fails once loses nothing, and a book that cannot be read frees nothing', async () => {
  let l = {}, fail = 1, blind = false; const book = { read: async () => { if (blind) throw new Error('EIO'); return structuredClone(l); }, change: async (id, n, on) => { if (fail-- > 0) throw new Error('EPERM'); const s = new Set(l[id]); if (on) s.add(n); else s.delete(n); l[id] = [...s]; } };
  const p = memoryPlace('p'), v = await vaultAt([p], { book }), id = await v.add(ROOT, 'a.bin', src(random(300_000))); await v.sync(); blind = true; assert.equal(await v.makeRoom(), 0); blind = false; const [n] = packs(p), put = p.put; p.m.set(n, flip(p.m.get(n))); p.put = async () => { throw new PlaceError('No.', { only: true }); };
  await v.verify(); await v.sync(); assert.notEqual(v.stand(id).s, 'safe'); assert.deepEqual(l, { p: [n] }); assert.equal(await v.makeRoom(), 0); p.put = put; fail = 1; v.hurry(); await v.sync(); assert.equal(v.stand(id).s, 'safe'); await v.settled(); assert.deepEqual(l, { p: [] }); assert.ok(await v.makeRoom() > 0);
});

// ---- Damaged on this device, before it was ever sent ----
const spoil = (local, n) => local.m.set(n, flip(local.m.get(n)));
const names = (v, id) => [...new Set(v.tree.versions(id).flatMap((x) => x.c.flatMap((c) => v.tree.where(c).map(([p]) => p))))];
const body = async (v, id) => Buffer.from(await v.read(id));

test('a part that went bad here before it was sent never goes out as a good one: its file is named and the others go', async () => {
  for (const how of [flip, (b) => b.subarray(0, 1000)]) {
    const local = memoryPlace('local'), p = memoryPlace('p'), v = await vaultAt([p], { local }), bad = await v.add(ROOT, 'bad.bin', src(random(9 << 20))); const [part] = packs(local); const good = await v.add(ROOT, 'good.bin', src(random(9 << 20)));
    local.m.set(part, how(local.m.get(part))); const r = await v.sync(); assert.equal(v.stand(bad).s, 'fail'); assert.equal(v.stand(bad).why.error.code, 'hurt'); assert.equal(v.stand(good).s, 'safe', JSON.stringify(v.stand(good)));
    assert.ok(!p.m.has(part), 'the damaged one stays here'); assert.deepEqual([v.holds('here', part), v.ruined(part)], [false, true]); assert.ok(r.errors.every((e) => e.error.code === 'hurt' && e.error.here) && r.errors.length > 0);
  }
});

test('a part that went bad here is mended from the other place that has a good one', async () => {
  const local = memoryPlace('local'), p = memoryPlace('p'), q = memoryPlace('q'), v = await vaultAt([p], { local, copies: 2 }), bytes = random(3 << 20), id = await v.add(ROOT, 'a.bin', src(bytes)); await v.sync(); const [part] = packs(p), good = Buffer.from(p.m.get(part));
  spoil(local, part); v.setPlaces([p, q], 2); await v.sync(); assert.ok(good.equals(Buffer.from(q.m.get(part))), 'the good one went to the second place'); assert.ok(good.equals(Buffer.from(local.m.get(part))), 'and it lies here again'); assert.equal(v.stand(id).s, 'safe');
});

test('small files that share a damaged part: only the one that does not open is lost, and adding it again mends it', async () => {
  const local = memoryPlace('local'), p = memoryPlace('p'), v = await vaultAt([p], { local }), made = []; for (let i = 0; i < 5; i++) { const b = random(600_000); made.push({ b, id: await v.add(ROOT, `${i}.bin`, src(b), { more: i < 4 }) }); }
  const [part] = packs(local); assert.ok(names(v, made[0].id).includes(part)); spoil(local, part); await v.sync(); await v.sync();
  const said = made.map((x) => v.stand(x.id).s), lost = made.filter((x, i) => said[i] === 'fail'); assert.ok(lost.length >= 1 && lost.length <= 2, said.join()); for (const x of made) if (!lost.includes(x)) { assert.equal(v.stand(x.id).s, 'safe'); assert.ok((await body(v, x.id)).equals(Buffer.from(x.b))); }
  for (const x of lost) await v.add(ROOT, 'again.bin', src(x.b)); await v.sync(); await v.sync(); for (const x of lost) { assert.equal(v.stand(x.id).s, 'safe'); assert.ok((await body(v, x.id)).equals(Buffer.from(x.b))); }
});

test('the original of a damaged file is not taken for one that is here already, so adding it again in its place mends it', async () => {
  const local = memoryPlace('local'), p = memoryPlace('p'), v = await vaultAt([p], { local }), b = random(600_000), id = await v.add(ROOT, 'One.bin', src(b)); assert.equal(await v.same(id, src(b)), true);
  spoil(local, packs(local)[0]); await v.sync(); assert.equal(v.stand(id).s, 'fail'); assert.equal(await v.same(id, src(b)), false, 'one that does not open is not had');
  await v.write(id, src(b)); await v.sync(); await v.sync(); assert.equal(v.stand(id).s, 'safe'); assert.equal(await v.same(id, src(b)), true); assert.ok((await body(v, id)).equals(Buffer.from(b)));
});

test('the app says which file is damaged here, that it is no fault of the place, and never Yes', async () => {
  const d = await registryStandIn(); open.push(d); const config = { docker: { registry: d.base, hub: d.base, gap: 0 } }; let part, own; const a = await app(config, undefined, { spoil: (p) => { const parts = p.parts; p.parts = async (v) => { own = await parts.call(p, v); const get = own.get; own.get = async (n, ...o) => (n === part ? flip(await get.call(own, n, ...o)) : get.call(own, n, ...o)); return own; }; } }); await a.call('create', FIRST); await a.call('copies', { n: 1 }); const { id } = await a.call('write', { name: 'photo.bin', bytes: random(300_000) });
  [part] = a.vault.tree.packs();
  await a.call('place.docker', { user: 'sam', token: 'a token' }); await a.call('sync').catch(() => {}); await a.call('key.have', { yes: true }); await a.call('sync').catch(() => {});
  const x = await a.call('item', { id }); assert.equal(x.stand.dot, 'bad'); assert.equal(x.stand.why.reason, 'hurt'); const r = await a.call('leave'); assert.equal(r.yes, false); assert.deepEqual(r.why.map((w) => w.code), ['failed']); const s = await a.call('state'); assert.deepEqual(s.places.map((y) => y.trouble), [undefined]); assert.ok(![...d.tags.keys()].some((t) => t.startsWith(`${part}.`)));
});

// ---- The pieces that were saved out of a damaged part ----
/** Five small files in one part, and that part damaged on this device before it was ever sent. Every list goes by a clock that can be moved. */
async function shared(o = {}) {
  const vk = newVaultKey(), local = memoryPlace('local'), p = memoryPlace('p'), c = { t: Date.now() }, now = () => c.t, v = await vaultAt([p], { vk, local, now, ...o }), made = []; for (let i = 0; i < 5; i++) { const b = random(600_000); made.push({ b, id: await v.add(ROOT, `${i}.bin`, src(b), { more: i < 4 }) }); }
  const [part] = packs(local); spoil(local, part); const other = (dev, l = memoryPlace(`local ${dev}`)) => vaultAt([p], { vk, dev, local: l, now }), reads = async (w) => { const out = []; for (const x of made) out.push((await body(w, x.id).catch(() => Buffer.alloc(0))).equals(Buffer.from(x.b)) ? 1 : 0); return out.join(''); };
  return { v, vk, local, p, c, part, made, other, reads, said: () => made.map((x) => v.stand(x.id).s), ids: made.map((x) => x.id) };
}

test('what was saved out of a damaged part is packed once: with tidying between the rounds nothing is made or sent again', async () => {
  const a = await shared(); for (let i = 0; i < 3; i++) { await a.v.sync(); await a.v.tidy(); } const here = packs(a.local).length, there = [...a.p.m.keys()].sort(), lists = a.local.m.size;
  for (let i = 0; i < 6; i++) { const r = await a.v.sync(); assert.ok(!r.more, 'no further round is asked for'); await a.v.tidy(); } assert.equal(packs(a.local).length, here); assert.equal(a.local.m.size, lists); assert.deepEqual([...a.p.m.keys()].sort(), there); assert.ok(here <= 3, 'the damaged one, and the new ones it was packed into');
});

test('the whole app comes to rest by itself after a shared part was damaged here', async () => {
  const d = await registryStandIn(); open.push(d); const config = { docker: { registry: d.base, hub: d.base, gap: 0 } }; let bad, own; const a = await app(config, undefined, { spoil: (p) => { const parts = p.parts; p.parts = async (v) => { own = await parts.call(p, v); const get = own.get; own.get = async (n, from = 0, to = Infinity) => { const b = await get.call(own, n, from, to); if (n === bad) { const i = 300_000 - from; if (i >= 0 && i < b.length) { const c = Buffer.from(b); c[i] ^= 1; return c; } } return b; }; return own; }; } });
  await a.call('create', FIRST); await a.call('copies', { n: 1 }); const ids = []; for (let i = 0; i < 5; i++) ids.push(await a.vault.add(ROOT, `${i}.bin`, src(random(600_000)), { more: true })); await a.vault.done(); const { tree } = a.vault; [bad] = tree.packs().sort((x, y) => tree.packChunks(y).length - tree.packChunks(x).length); assert.ok(tree.packChunks(bad).length > 1, 'it is shared, also when a save in between ended a part');
  await a.call('place.docker', { user: 'sam', token: 'a token' }); const rest = (ms) => new Promise((ok) => setTimeout(ok, ms)); await rest(2500); const then = [(await own.list()).size ?? (await own.list()).length, d.tags.size]; await rest(3000); assert.deepEqual([(await own.list()).size ?? (await own.list()).length, d.tags.size], then, 'nothing was made or sent meanwhile');
  const dots = []; for (const id of ids) dots.push((await a.call('item', { id })).stand.dot); assert.equal(dots.filter((x) => x === 'up').length, 4, dots.join()); assert.equal(dots.filter((x) => x === 'bad').length, 1);
});

test('a part with saved pieces is never given up for the damaged one, on no device and however much time goes by', async () => {
  const a = await shared(); await a.v.sync(); await a.v.sync(); await a.v.tidy(); await a.v.sync(); const good = await a.reads(a.v), b = await a.other('bbb'); await b.sync(); assert.equal(good.split('1').length - 1, a.said().filter((x) => x === 'safe').length); assert.equal(await a.reads(b), good);
  a.c.t += 15 * 86_400_000; for (const w of [b, a.v, b, a.v]) { await w.sync(); await w.tidy(); } a.c.t += 15 * 86_400_000; for (const w of [b, a.v]) { await w.sync(); await w.tidy(); } const c = await a.other('ccc'); await c.sync(); assert.equal(await a.reads(c), good, 'a new device still opens all of them');
});

test('nobody gives up a part because another one is known by name alone', async () => {
  // As an app without the mark would leave it: a list names a part with the same pieces that lies nowhere.
  const a = await shared(); a.local.m.clear(); const vk = newVaultKey(), p = memoryPlace('p'), c = { t: Date.now() }, now = () => c.t, v = await vaultAt([p], { vk, now }), bytes = random(600_000), id = await v.add(ROOT, 'a.bin', src(bytes)); await v.sync(); const [n] = packs(p);
  const ghost = `p${'A'.repeat(n.length - 1)}`; for (const w of [v]) { w.tree.apply({ o: 'pack', p: ghost, c: w.tree.packChunks(n) }); } await v.tidy(); assert.equal(v.tree.idle(n), undefined); c.t += 15 * 86_400_000; await v.tidy(); assert.ok(p.m.has(n)); assert.ok((await body(v, id)).equals(Buffer.from(bytes)));
});

test('a part that lies nowhere and holds one piece more, left without the mark by an older app, takes the place of no good one', async () => {
  // The older app saved a piece into a new part, sent that one, and let the damaged part stand as if it were good. Only the damaged one names the lost piece, so it is never spare.
  const p = memoryPlace('p'), c = { t: Date.now() }, v = await vaultAt([p], { now: () => c.t }), bytes = random(600_000), id = await v.add(ROOT, 'a.bin', src(bytes)); await v.sync(); const [n] = packs(p), lost = await v.add(ROOT, 'b.bin', src(random(600_000))), [m] = v.tree.packs().filter((x) => x !== n), ghost = `p${'A'.repeat(n.length - 1)}`, [[piece, , len, plain, z]] = v.tree.packChunks(m);
  v.tree.apply({ o: 'pack', p: ghost, c: [...v.tree.packChunks(n), [piece, 700_000, len, plain, z]] }); v.tree.apply({ o: 'drop', p: m, t: v.tree.tick() }); assert.deepEqual(v.tree.where(piece).map(([x]) => x), [ghost]); void lost;
  await v.tidy(); assert.equal(v.tree.idle(n), undefined, 'the only one that lies anywhere is not given up'); c.t += 15 * 86_400_000; await v.tidy(); assert.ok(p.m.has(n)); assert.ok((await body(v, id)).equals(Buffer.from(bytes)));
});

test('a removal that could not be written down counts as missing everywhere until it was', async () => {
  const local = memoryPlace('local'), p = memoryPlace('p'), v = await vaultAt([p], { local }), id = await v.add(ROOT, 'a.bin', src(random(1000))); await v.add(ROOT, 'b.bin', src(random(1000))); await v.sync(); assert.equal(v.without(['p']).lists, 0);
  const put = local.put; local.put = async () => { throw Object.assign(new Error('no room left'), { code: 'ENOSPC' }); }; await assert.rejects(v.loosen([id])); assert.ok(v.without(['p']).lists > 0, 'the places still name the file'); assert.deepEqual(v.without(['p']).whole, []); local.put = put; await v.sync(); assert.equal(v.without(['p']).lists, 0); assert.deepEqual(v.without(['p']).whole, ['p']);
});

test('of two parts that hold the same one goes after two weeks, and the one at the place stays', async () => {
  const p = memoryPlace('p'), c = { t: Date.now() }, v = await vaultAt([p], { now: () => c.t }), bytes = random(600_000), id = await v.add(ROOT, 'a.bin', src(bytes)); await v.sync(); const [n] = packs(p), twin = `p${'A'.repeat(n.length - 1)}`; v.tree.apply({ o: 'pack', p: twin, c: v.tree.packChunks(n) }); p.m.set(twin, p.m.get(n)); await v.sync(); await v.tidy();
  const idle = [n, twin].filter((x) => v.tree.idle(x) !== undefined); assert.equal(idle.length, 1, 'never both'); c.t += 15 * 86_400_000; await v.tidy(); assert.deepEqual(v.tree.packs().length, 1); void id;
});

test('a file added again on another device is really stored there, and not taken for the one that is damaged on the first', async () => {
  const a = await shared(); await a.v.sync(); await a.v.sync(); await a.v.tidy(); await a.v.sync(); const i = a.said().indexOf('fail'), b = await a.other('bbb'); await b.sync(); await b.add(ROOT, 'again.bin', src(a.made[i].b)); await b.sync(); assert.equal(await a.reads(b), '11111'); await a.v.sync(); assert.equal(a.v.stand(a.ids[i]).s, 'safe');
});

test('what still opens here is missing elsewhere until it was packed anew: a full disk makes no Yes of it', async () => {
  const local = memoryPlace('local'), p = memoryPlace('p'), v = await vaultAt([p], { local }), ids = []; for (let i = 0; i < 5; i++) ids.push(await v.add(ROOT, `${i}.bin`, src(random(600_000)), { more: i < 4 })); await v.sync(); await v.trash(ids); await v.sync(); assert.deepEqual([v.without(['p']).parts, v.without(['p']).lists], [0, 0]);
  const [part] = packs(p); p.m.delete(part); spoil(local, part); const put = local.put; local.put = async () => { throw Object.assign(new Error('no room left'), { code: 'ENOSPC' }); }; await v.sync().catch(() => {}); await v.sync().catch(() => {});
  assert.ok(v.without(['p']).parts > 0, 'pieces that open here lie nowhere else'); assert.deepEqual(v.without(['p']).whole, []); const open1 = []; for (const id of ids) open1.push(await v.read(id).then(() => 1, () => 0)); assert.deepEqual(v.spoiled().map((x) => x.id), ids.filter((_, i) => !open1[i]), 'only what does not open is called damaged');
  local.put = put; await v.sync(); await v.sync(); assert.deepEqual([v.without(['p']).parts, v.without(['p']).lists], [0, 0]); assert.equal(v.spoiled().length, open1.filter((x) => !x).length);
});

test('where the parts are: one that is damaged here and lies nowhere is said to be so, and a saved one counts as here', async () => {
  const a = await shared(); await a.v.sync(); await a.v.sync(); const said = a.said(); for (const [i, id] of a.ids.entries()) { const w = a.v.whereIs(id); assert.deepEqual([w.hurt > 0, w.here >= w.packs], said[i] === 'fail' ? [true, false] : [false, true], `${i} ${said[i]} ${JSON.stringify(w)}`); }
});
