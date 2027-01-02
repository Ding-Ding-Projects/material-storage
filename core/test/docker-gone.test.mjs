// Repositories at Docker Hub that somebody deletes, or makes again, while this app uses them: what lay there is said to be
// missing, by every reader and by the one that is sending. It never looks like a storage place with fewer files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHost } from '../../host/src/server.js';
import { createStorage } from '../src/storage.js';
import { nodePlatform } from '../src/platform/node.js';
import { bytesSource, memoryPlace, newVaultKey, openVault, ROOT } from '../src/index.js';
import { dockerPlace } from '../src/places/dockerhub.js';
import { NOOK } from '../src/nook.js';
import { newName } from '../src/object.js';
import { random } from '../src/sodium.js';
import { registryStandIn } from './registry-stand-in.mjs';

const ONE = 'sam/material-storage-files', TWO = `${ONE}_more-2`, THREE = `${ONE}_more-3`, ID = `docker ${ONE}`;
async function start(t, o) { const r = await registryStandIn(o); t.after(r.close); const place = (x = {}) => dockerPlace({ user: 'sam', token: 'a token', registry: r.base, hub: r.base, gap: 0, limit: 10, wait: async () => {}, table: async () => ({ images: [], about: { short: 'short', full: 'full' } }), ...x }); return { r, place, tags: (n) => (r.repos.has(n) ? r.real(r.repos.get(n)) : []) }; }
const many = async (p, n) => { const l = []; for (let i = 0; i < n; i++) { const x = newName('p'); await p.put(x, random(50 + i)); l.push(x); } return l; }, same = (a, b) => assert.deepEqual([...a].sort(), [...b].sort());
/** Deletes a repository and makes it again with these tags in it. */
const remake = (r, name, tags = []) => { r.repos.delete(name); const x = r.make(name, true); for (const n of tags) x.tags.set(n, { type: 'x', body: Buffer.from(n) }); return x; };
const wrote = (r, name) => r.got.filter((x) => /^(PUT|POST|DELETE|PATCH)/.test(x.line) && x.line.includes(`/${name}/`));

test('a repository that follows, deleted and made again: nobody takes it for the one that was there', async (t) => {
  for (const inside of [[], ['latest'], [`${newName('p')}.4.${'a'.repeat(64)}`]]) {
    const { r, place, tags } = await start(t), p = place(), l = await many(p, 20), there = l.filter((n) => p.publicAt(n).repo !== TWO); assert.ok(r.repos.has(THREE)); const two = remake(r, TWO, inside); r.got.length = 0;
    for (const q of [p, place(), place({ token: undefined })]) await assert.rejects(q.list(), { code: 'repo-missing', repo: TWO, n: 2 });
    await assert.rejects(many(p, 1), { code: 'repo-missing', n: 2 }); await assert.rejects(many(place(), 1), { code: 'repo-missing', n: 2 }); same(tags(TWO), inside); assert.deepEqual(wrote(r, TWO), []);
    // The person goes on without it. Somebody's own things in it stay, also when everything is taken away.
    await p.without(2); const q = place(); same((await q.list()).keys(), there); same((await p.list()).keys(), there); const m = await many(q, 6); same((await place().list()).keys(), [...there, ...m]); for (const n of (await q.list()).keys()) assert.equal(await q.remove(n), true); await q.finish(); same(r.real(two).filter((x) => inside.includes(x)), inside); if (inside.length) assert.deepEqual(wrote(r, TWO), []);
  }
});
test('the first repository deleted while a device sends: that device and every reader say so', async (t) => {
  const send = { part: (p) => many(p, 1), list: (p) => p.put(newName('l'), random(9)), record: (p) => p.writeRecord({ rev: 2, a: 2 }) };
  for (const may of ['manage', 'write']) for (const [what, f] of Object.entries(send)) {
    const { r, place, tags } = await start(t, { may }), p = place(), l = await many(p, 20); await p.writeRecord({ rev: 1, a: 1 }); if (what === 'part') for (const n of l.slice(0, 6)) { const x = r.repos.get(ONE); r.drop(x, r.real(x).find((y) => y.startsWith(n))); } const left = l.filter((n) => p.publicAt(n).repo !== ONE); if (what === 'part') await p.list(); r.repos.delete(ONE);
    await assert.rejects(f(p), { code: 'repo-missing', repo: ONE, n: 1 }, `${what} ${may}`); if (may === 'manage') assert.deepEqual(tags(ONE), [], 'what made it again was taken back');
    for (const q of [p, place(), place({ token: undefined })]) { await assert.rejects(q.list(), { code: 'repo-missing', repo: ONE, n: 1 }, `${what} ${may}`); await assert.rejects(f(q === p ? p : place()), { code: 'repo-missing', n: 1 }); }
    if (what !== 'record' && may === 'manage') await assert.rejects(place().readRecord(), { code: 'repo-missing', n: 1 }, 'recovery does not say that there is nothing');
    await p.without(1); const now = await place().list(); assert.ok(left.every((n) => now.has(n))); await f(p); assert.ok((await place({ token: undefined }).list()).size >= left.length); assert.equal((await p.list()).size, (await place().list()).size);
  }
});
test('an app from before makes the first repository again, and a new device still sees what is missing', async (t) => {
  const { r, place } = await start(t), p = place(), l = await many(p, 20); r.repos.delete(ONE); const old = place({ limit: 1e9, fetch: async (u, o) => (/_more-/.test(u) && !/token/.test(u) ? new Response('{}', { status: 404 }) : fetch(u, o)) }); await many(old, 2); await old.writeRecord({ rev: 9 });
  for (const q of [p, place(), place({ token: undefined })]) await assert.rejects(q.list(), (e) => e.code === 'repo-missing' && e.n === 1 && /made again/.test(e.message)); r.repos.get(TWO).open = r.repos.get(THREE).open = false; r.hides = true; await assert.rejects(place().list(), { code: 'repo-missing', n: 1 }, 'also when Docker Hub holds the private ones back from its list'); void l;
});
test('a repository that follows, deleted while a device sends, with the real limit', async (t) => {
  const { r, place, tags } = await start(t), x = r.make(ONE, true), old = Array.from({ length: 800 }, () => `${newName('p')}.1.${'0'.repeat(64)}`); for (const n of old) x.tags.set(n, { type: 'x', body: Buffer.from(n) });
  const p = place({ limit: 1000 }); await many(p, 30); assert.equal(tags(TWO).length, 31); r.repos.delete(TWO); await assert.rejects(many(p, 1), { code: 'repo-missing', repo: TWO, n: 2 }); assert.deepEqual(tags(TWO), []); for (const q of [p, place({ limit: 1000 }), place({ token: undefined })]) await assert.rejects(q.list(), { code: 'repo-missing', n: 2 });
  await p.without(2); assert.equal((await place().list()).size, 800); await many(p, 2); assert.equal((await place({ token: undefined }).list()).size, 802);
});
test('a whole vault: the first repository goes in the middle of a sync, and no device shows fewer files without a word', async (t) => {
  const { r, place, tags } = await start(t), vk = newVaultKey(), device = (dev) => openVault({ vk, dev, local: memoryPlace(), places: [place()], copies: 1 }), a = await device('a'), files = new Map(), add = async (i) => { const b = random(70_000 + i); files.set(await a.add(ROOT, `f${i}`, bytesSource(b)), b); };
  for (let i = 0; i < 12; i++) { await add(i); await a.sync(); } for (let i = 12; i < 15; i++) await add(i); let parts = 0; r.fail = (m, path) => { if (m === 'PUT' && /manifests\/p/.test(path) && parts++ === 1) r.repos.delete(ONE); }; // Keep the three pending objects separate so the second write actually exercises the outage.
  const s = await a.sync({ together: false }); r.fail = null; assert.ok(parts >= 2); assert.deepEqual(tags(ONE), []);
  assert.equal(s.errors[0].error.code, 'repo-missing'); const b = await device('b'); assert.equal((await b.sync()).errors[0]?.error.code, 'repo-missing'); assert.equal((await a.sync()).errors[0]?.error.code, 'repo-missing');
  await a.places[0].without(1); for (let i = 0; i < 3; i++) assert.deepEqual((await a.sync()).errors, []); assert.deepEqual((await b.sync()).errors, []); const c = await device('c'); assert.deepEqual((await c.sync()).errors, []); for (const [id, x] of files) assert.deepEqual(await c.read(id), x);
});
test('a gap in the numbers does not hide the ones behind it', async (t) => {
  const { r, place } = await start(t); r.make(TWO, true).tags.set('latest', { type: 'x', body: Buffer.from('mine') }); const p = place(); await many(p, 20); assert.ok(r.repos.has(THREE)); const one = r.repos.get(ONE); r.repos.delete(ONE);
  for (const q of [p, place()]) { await assert.rejects(q.list(), { code: 'repo-missing', n: 1 }); await assert.rejects(q.readRecord(), { code: 'repo-missing', n: 1 }); } await assert.rejects(place({ token: undefined }).list()); r.repos.set(ONE, one); assert.equal((await place().list()).size, 20);
  // One that was given up leaves a gap as well, and a place where nothing was ever sent is still just empty.
  const b = await start(t), q = b.place(); await many(q, 20); for (const n of [TWO, `${ONE}_more-3`]) { b.r.repos.delete(n); await q.without(Number(n.at(-1))); } await many(q, 0); b.r.repos.delete(ONE); if (b.r.repos.size) await assert.rejects(b.place().list(), { code: 'repo-missing', n: 1 }); assert.equal((await (await start(t)).place().list()).size, 0);
});
test('a search that fails is an error and not an empty place', async (t) => {
  const { r, place } = await start(t); await many(place(), 20); r.repos.delete(ONE); for (const code of [429, 500, 'cut']) { r.fail = (m, path) => path === `/v2/${TWO}/tags/list` && code; await assert.rejects(place().list(), { again: true }, String(code)); } r.fail = (m, path) => path.startsWith('/v2/namespaces/') && 500; await assert.rejects(place().list(), { code: 'repo-missing', n: 1 }, 'without the list at Docker Hub the numbers are tried');
});
test('where the next repository cannot be made, those that are there are used as far as they go', async (t) => {
  const { r, place, tags } = await start(t, { may: 'write', fresh: 'private' }); r.make(ONE, true); r.make('sam/other', false); let at = Date.now(); const p = place({ now: () => at }), l = []; let e; while (!e) await many(p, 1).then((x) => l.push(...x), (x) => { e = x; });
  assert.equal(l.length, 9, 'not only the 8 after which the next one begins'); assert.equal(e.code, 'repo-more'); assert.match(e.message, /_more-2/); assert.equal(tags(ONE).length, 9); await p.list(); assert.deepEqual(p.repos().blocked, { name: TWO, web: 'https://hub.docker.com/repositories/sam', to: 9 }); await p.put(newName('l'), random(5)); await p.writeRecord({ rev: 1 });
  r.make(TWO, true); at += 11 * 60_000; await many(p, 2); assert.equal(tags(TWO).length, 3); assert.equal(p.repos().blocked, undefined); assert.equal((await place().list()).size, 12);
});
test('another device sends something while this one takes the last marks away: it stays and is found', async (t) => {
  for (const when of ['more', 'follows']) { const { r, place } = await start(t), p = place(), l = await many(p, 12), q = place(); await q.list(); for (const n of l) await p.remove(n); await p.list(); let sent; r.fail = (m, path) => { if (m === 'DELETE' && path.includes(`/${when}`) && !sent) { const n = newName('p'); sent = n; r.repos.get(TWO).tags.set(`${n}.3.${'b'.repeat(64)}`, { type: 'x', body: Buffer.from(n) }); } }; await p.finish(); r.fail = null; assert.ok(sent); same((await place().list()).keys(), [sent]); same((await p.list()).keys(), [sent]); }
});

const secret = { put: async (x) => Buffer.from(x).toString('base64'), get: async (x) => Buffer.from(x, 'base64').toString() }, tmp = () => mkdtempSync(join(tmpdir(), 'ms-gone-')), email = 'a@b.co', password = 'purple otters dance 41';
async function apps(t, limit = 10) {
  const w = await start(t), h = await createHost({ dir: tmp() }), { port } = await h.listen(0, '127.0.0.1'); t.after(() => h.close()); const open = new Set(); t.after(async () => { for (const s of open) await s.close(); });
  return { ...w, host: { kind: 'own', base: `http://127.0.0.1:${port}` }, place: w.place, app: async (dir = tmp()) => { const s = await createStorage(nodePlatform({ dir, secret, name: 'Test', config: { docker: { registry: w.r.base, hub: w.r.base, gap: 0, limit } } }), { cost: { ops: 2, mem: 64 << 20 }, emit: () => {} }); open.add(s); return Object.assign(s, { dir, done: async () => { open.delete(s); await s.close(); } }); } };
}
const mine = async (s) => (await s.call('state')).places.find((p) => p.id === ID);
test('apps that are updated where they are say so in the account, and then the next repository is used', async (t) => {
  const { r, host, app, tags } = await apps(t), a = await app(); await a.call('create', { email, password, host }); const b = await app(); await b.call('signIn', { email, password, host }); await a.call('place.docker', { user: 'sam', token: 'a token' }); await b.call('sync'); await b.inside.change((d) => d);
  // As an app from before leaves it: both are in the list, and neither says anything about more repositories.
  await a.call('sync'); await a.inside.change((d) => ({ ...d, devices: d.devices.map(({ repos, ...x }) => ({ ...x, kept: 'as it was' })) })); await a.done(); await b.done(); const c = await app(a.dir), d = await app(b.dir);
  const add = async (s, i) => { await s.vault.add(ROOT, `f${i}`, bytesSource(random(70_000 + i))); const x = await s.call('sync'); assert.deepEqual(x.errors, []); }; await c.call('sync'); assert.deepEqual((await mine(c)).repos.waits, ['Test'], 'the other one was not started yet'); await d.call('sync'); await c.call('sync');
  for (let i = 0; i < 16; i++) await add(i % 2 ? c : d, i); assert.deepEqual((await c.call('state')).devices.map((x) => [x.repos, x.kept]), [[1, 'as it was'], [1, 'as it was']]); assert.deepEqual([(await mine(c)).repos.waits, (await mine(d)).repos.waits], [[], []]); assert.ok(r.repos.has(THREE)); assert.ok(tags(TWO).length <= 10);
});
test('a large private vault that moves to Docker Hub is spread like everything else', async (t) => {
  const { r, app, place } = await apps(t), a = await app(), dir = tmp(); await a.call('create', { email, password, host: { kind: 'device' } }); await a.call('copies', { n: 1 }); await a.call('place.folder', { dir }); const { sheet } = await a.call('nook.plan', { kind: 'pin', code: '482915' }); await a.call('nook.make', { last: sheet.slice(-4) }); const src = tmp(), ids = [];
  for (let i = 0; i < 14; i++) { ids.push((await a.call('write', { parent: NOOK, name: `${i}.txt`, text: 'x'.repeat(50) + i })).id); await a.call('sync'); } void src; await a.call('nook.shut'); for (const end = Date.now() + 15_000; ;) { const n = (await a.call('state')).nook; if (!n.busy && !n.open) break; assert.ok(Date.now() < end); await new Promise((ok) => setTimeout(ok, 20)); }
  await a.call('place.docker', { user: 'sam', token: 'a token' }); await a.call('sync'); await a.call('place.remove', { id: a.vault.places.find((p) => p.kind === 'folder').id, clear: true }); assert.ok((await place().list()).size >= 14); assert.ok(r.repos.has(TWO)); // Its 14 lists stay in the first repository, beside the record and the names of the two that follow. Its parts do not.
  for (const [n, x] of r.repos) assert.ok(r.real(x).length <= (n === ONE ? 14 + 3 : 10), `${n} ${r.real(x).length}`);
  await a.call('nook.open', { code: '482915' }); await a.call('makeRoom'); assert.equal(Buffer.from(await a.call('read', { id: ids[13] })).toString(), 'x'.repeat(50) + 13);
});
