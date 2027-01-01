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

test('the app says which file is damaged here, that it is no fault of the place, and never Yes', async () => {
  const d = await registryStandIn(); open.push(d); const config = { docker: { registry: d.base, hub: d.base, gap: 0 } }; let part, own; const a = await app(config, undefined, { spoil: (p) => { const parts = p.parts; p.parts = async (v) => { own = await parts.call(p, v); const get = own.get; own.get = async (n, ...o) => (n === part ? flip(await get.call(own, n, ...o)) : get.call(own, n, ...o)); return own; }; } }); await a.call('create', FIRST); await a.call('copies', { n: 1 }); const { id } = await a.call('write', { name: 'photo.bin', bytes: random(300_000) });
  [part] = a.vault.tree.packs();
  await a.call('place.docker', { user: 'sam', token: 'a token' }); await a.call('sync').catch(() => {}); await a.call('key.have', { yes: true }); await a.call('sync').catch(() => {});
  const x = await a.call('item', { id }); assert.equal(x.stand.dot, 'bad'); assert.equal(x.stand.why.reason, 'hurt'); const r = await a.call('leave'); assert.equal(r.yes, false); assert.deepEqual(r.why.map((w) => w.code), ['failed']); const s = await a.call('state'); assert.deepEqual(s.places.map((y) => y.trouble), [undefined]); assert.ok(![...d.tags.keys()].some((t) => t.startsWith(`${part}.`)));
});
