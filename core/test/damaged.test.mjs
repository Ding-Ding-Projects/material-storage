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
async function app(config, dir = mkdtempSync(join(tmpdir(), 'ms-damaged-'))) { const news = [], s = await createStorage(nodePlatform({ dir, secret, name: 'Phone', config }), { cost, emit: (n, v) => news.push([n, v]) }); open.push(s); return Object.assign(s, { dir, checked: async () => { const { id } = await s.call('check'); for (let i = 0; i < 200; i++) { const w = (await s.call('work')).find((x) => x.id === id); if (w?.ended) break; await new Promise((ok) => setTimeout(ok, 20)); } return news.filter(([n]) => n === 'checked').at(-1)?.[1]; } }); }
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
