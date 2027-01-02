// More parts than one repository at Docker Hub should hold: the next one makes itself, and all of them stay one storage place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStorage } from '../src/storage.js';
import { nodePlatform } from '../src/platform/node.js';
import { bytesSource, memoryPlace, newVaultKey, openVault, ROOT } from '../src/index.js';
import { dockerPlace, isMore, moreName, spare } from '../src/places/dockerhub.js';
import { hiddenNames, veiled } from '../src/nook.js';
import { newName } from '../src/object.js';
import { random } from '../src/sodium.js';
import { registryStandIn } from './registry-stand-in.mjs';

const ONE = 'sam/material-storage-files', TWO = `${ONE}_more-2`, THREE = `${ONE}_more-3`, DAY = 86_400_000, LIMIT = 10;
async function start(t, o) { const r = await registryStandIn(o); t.after(r.close); const place = (x = {}) => dockerPlace({ user: 'sam', token: 'a token', registry: r.base, hub: r.base, gap: 0, limit: 10, table: async () => ({ images: [], about: { short: 'short', full: 'full' } }), ...x }); return { r, place, count: (n) => (r.repos.has(n) ? r.real(r.repos.get(n)).length : 0) }; }
/** The most tags that one of the following repositories ever had. The first one also names the others, which is a lot for a limit as small as this. */
const most = (r) => Math.max(...Object.entries(r.most).filter(([n]) => n !== ONE).map(([, n]) => n));
const many = async (p, n, size = 50) => { const l = []; for (let i = 0; i < n; i++) { const x = newName('p'); await p.put(x, random(size + i)); l.push(x); } return l; };
const same = (a, b) => assert.deepEqual([...a].sort(), [...b].sort());

test('the next repository makes itself, every reader finds all of them, and none gets too many', async (t) => {
  const { r, place, count } = await start(t), p = place(), l = await many(p, 30); assert.equal(spare(1000), 200); assert.deepEqual(r.made, [TWO, THREE, `${ONE}_more-4`, `${ONE}_more-5`]); assert.ok(most(r) <= 10, `${most(r)} tags`);
  const q = place(); same((await q.list()).keys(), l); const open = place({ token: undefined }); same((await open.list()).keys(), l); for (const n of l) assert.equal((await open.get(n)).length, (await q.list()).get(n)); assert.equal(open.publicAt(l.at(-1)).repo, `${ONE}_more-5`);
  await p.writeRecord({ rev: 1, a: 1 }); await p.writeRecord({ rev: 2, a: 2 }); assert.deepEqual(await place({ token: undefined }).readRecord(), { rev: 2, a: 2 }); assert.ok(r.real(r.repos.get(ONE)).some((x) => x.startsWith('record-2.')));
  const s = q.repos(); assert.equal(s.list.length, 5); assert.equal(s.next, `${ONE}_more-6`); assert.equal(s.list.reduce((n, x) => n + x.parts, 0), 30); assert.equal(s.list[1].tags, count(TWO)); assert.equal(r.repos.get(TWO).about.full_description, 'full');
  // Room that becomes free is used again.
  for (const n of l.slice(0, 6)) await q.remove(n); await q.list(); const [n] = await many(q, 1); assert.equal(q.publicAt(n).repo, ONE);
});
test('lists of changes and the record stay in the first repository, also when it is full, and so do hidden ones', async (t) => {
  const { r, place } = await start(t), p = place(); await many(p, 20); const a = newName('l'), names = hiddenNames(newVaultKey()), v = veiled(p, names), b = names.make('l'), c = names.make('p'); await p.put(a, random(9)); await v.put(b, random(9)); await v.put(c, random(9)); assert.equal(p.publicAt(a).repo, ONE); assert.equal(p.publicAt(names.out(b)).repo, ONE); assert.notEqual(p.publicAt(c).repo, ONE); same((await v.list()).keys(), [b, c]); assert.ok(r.repos.size > 2);
});
test('a repository that had more than the limit already is left as it is', async (t) => {
  const { r, place, count } = await start(t), l = await many(place({ limit: 1000 }), 25); assert.equal(count(ONE), 25); const p = place(), m = await many(p, 3); assert.equal(count(ONE), 26, 'only the mark was added'); assert.equal(count(TWO), 4); same((await place().list()).keys(), [...l, ...m]); assert.ok(!r.got.some((x) => x.line.startsWith('DELETE')));
});
test('a list that is not whole is an error, never a shorter one', async (t) => {
  const { r, place } = await start(t), p = place(), l = await many(p, 20), all = await p.list(); assert.equal(all.size, 20);
  for (const name of [ONE, TWO, THREE]) for (const code of [401, 403, 429, 500, 503, 'cut']) { r.fail = (m, path) => path === `/v2/${name}/tags/list` && code; const q = place({ wait: async () => {} }); await assert.rejects(q.list(), (e) => e.name === 'PlaceError' && !e.missing, `${name} ${code}`); await assert.rejects(place({ token: undefined }).list()); r.fail = null; }
  // What was known stays known while a list fails.
  r.fail = (m, path) => path === `/v2/${TWO}/tags/list` && 500; await assert.rejects(p.list(), { again: true }); assert.ok(l.every((n) => p.publicAt(n))); r.fail = null;
  const two = r.repos.get(TWO); r.repos.delete(TWO); await assert.rejects(place().list(), { code: 'repo-missing', repo: TWO, n: 2 }); await assert.rejects(p.list(), { code: 'repo-missing' }); await assert.rejects(place({ token: undefined }).list(), { code: 'repo-private' }); await assert.rejects(many(place(), 1), { code: 'repo-missing' });
  r.repos.set(TWO, two); const one = r.repos.get(ONE); r.repos.delete(ONE); await assert.rejects(place().list(), { code: 'repo-missing', repo: ONE, n: 1 }); await assert.rejects(place().readRecord(), { code: 'repo-missing' }); r.repos.set(ONE, one); assert.equal((await place().list()).size, 20);
  two.open = false; await assert.rejects(place({ token: undefined }).list(), { code: 'repo-private', repo: TWO }); assert.equal((await place().list()).size, 20);
});
test('a repository that was taken away by hand: the person says so, and the rest goes on', async (t) => {
  const { r, place } = await start(t), p = place(), l = await many(p, 20), lost = l.filter((n) => p.publicAt(n).repo === TWO); await assert.rejects(p.without(2), /there again/); r.repos.delete(TWO); await p.without(2); const q = place(); same((await q.list()).keys(), l.filter((n) => !lost.includes(n))); const m = await many(q, 8); assert.ok(m.some((n) => q.publicAt(n).repo === TWO), 'and the name is used again');
  r.repos.delete(ONE); await assert.rejects(place().list(), { n: 1 }); await place().without(1); const left = await place().list(); assert.ok(m.filter((n) => q.publicAt(n).repo !== ONE).every((n) => left.has(n)));
});
test("somebody's own images are never written to, emptied or counted", async (t) => {
  const { r, place } = await start(t), own = r.make(TWO, true); own.tags.set('latest', { type: 'x', body: Buffer.from('mine') }); const other = r.make(THREE, true), part = `${newName('p')}.4.${'a'.repeat(64)}`; other.tags.set(part, { type: 'x', body: Buffer.from('theirs') });
  const p = place(), l = await many(p, 12); same((await place().list()).keys(), l); assert.ok(r.repos.has(`${ONE}_more-4`)); assert.deepEqual([...own.tags.keys()], ['latest']); assert.deepEqual([...other.tags.keys()], [part]); for (const n of (await p.list()).keys()) await p.remove(n); await p.finish(); assert.equal(own.tags.size, 1); assert.equal(other.tags.size, 1);
  assert.ok(!r.got.some((x) => /^(PUT|POST|DELETE|PATCH)/.test(x.line) && /_more-[23]\//.test(x.line)));
  // The names of other drives of the account end in a dash and letters or digits, so they are never one of these.
  for (const n of ['material-storage-files-k3x9qa', 'material-storage-files-more-2', 'material-storage-files']) assert.ok(!isMore(n)); assert.ok(isMore(moreName('a', 12)));
});
test('public or private: made public where the token may, otherwise used as it is, and said plainly', async (t) => {
  const a = await start(t, { may: 'write', fresh: 'private' }); a.r.make(ONE, true); const p = a.place(); await many(p, 12); assert.equal(a.r.repos.get(TWO).open, false); assert.equal(p.repos().list[1].open, false); assert.equal((await a.place().list()).size, 12, 'with the sign-in it works'); await assert.rejects(many(p, 10), { code: 'repo-more', repo: THREE }); assert.match(await many(p, 1).catch((e) => e.message), /one private repository only/); assert.equal((await a.place().list()).size >= 12, true);
  a.r.repos.get(TWO).open = true; let at = Date.now(); const q = a.place({ now: () => at }); await q.list(); await q.look(); assert.deepEqual(q.repos().list.map((x) => x.open), [true, true]);
  const b = await start(t, { fresh: 'private' }), o = b.place(); await many(o, 12); assert.equal(b.r.repos.get(ONE).open, false, 'the first one is as the person set it'); assert.equal(b.r.repos.get(TWO).open, true); assert.equal(o.repos().list[1].open, true);
});
test('two devices make the same next repository at the same moment, and both go on', async (t) => {
  for (const may of ['manage', 'write']) { const { r, place } = await start(t, { may, slow: 2 }), a = place(), b = place(), l = await many(a, 7); await b.list(); const got = await Promise.all([many(a, 5), many(b, 5), many(place(), 3)]); const all = [...l, ...got.flat()]; same((await place().list()).keys(), all); assert.equal([...r.repos.keys()].filter((x) => x === TWO).length, 1); assert.ok(most(r) <= 10, `${most(r)} tags`); }
});
test('one part twice, as an older app may send it: both are read as one and taken away together', async (t) => {
  const { r, place } = await start(t), p = place(), l = await many(p, 12), n = l.at(-1), b = await p.get(n); assert.equal(p.publicAt(n).repo, TWO); const old = dockerPlace({ user: 'sam', token: 'a token', registry: r.base, hub: r.base, gap: 0, limit: 1e9, table: async () => ({ images: [], about: {} }) }); r.fail = null; const [[tag]] = [[...r.repos.get(TWO).tags].find(([x]) => x.startsWith(n))]; r.repos.get(ONE).tags.set(tag, r.repos.get(TWO).tags.get(tag)); r.repos.get(ONE).blobs.set(tag.split('.')[2], Buffer.from(b));
  const q = place(); assert.equal((await q.list()).size, 12); assert.deepEqual(await q.get(n), b); r.repos.get(ONE).blobs.delete(tag.split('.')[2]); assert.deepEqual(await q.get(n), b, 'from the other one'); await q.remove(n); assert.ok(!(await place().list()).has(n)); void old;
});
test('after everything was taken away the marks go too, and a place that is added again starts anew', async (t) => {
  const { r, place, count } = await start(t), p = place(); await many(p, 20); const q = place(); for (const n of (await q.list()).keys()) await q.remove(n); assert.ok(count(TWO) === 1); await q.finish(); for (const n of r.repos.keys()) assert.equal(count(n), 0, n); assert.equal((await place().list()).size, 0); await many(place(), 9); assert.equal((await place().list()).size, 9);
});
const device = async (place, vk, dev, now) => { const v = await openVault({ vk, dev, local: memoryPlace(), places: [place()], copies: 1, now }); return v; };
test('two devices send, remove and tidy in random order, and nothing that somebody needs is ever lost', async (t) => {
  for (let seed = 1; seed <= 12; seed++) {
    let x = seed * 7919; const dice = (n) => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor((x / 2147483648) * n); }, { r, place } = await start(t, { may: seed % 2 ? 'manage' : 'delete' }), vk = newVaultKey(); let at = Date.now(); const now = () => at, d = [await device(() => place({ now }), vk, 'a', now), await device(() => place({ now }), vk, 'b', now)], files = new Map(); let n = 0;
    for (let i = 0; i < 45; i++) {
      const v = d[dice(2)]; at += 1000; switch (dice(7)) {
        case 0: case 1: case 2: { const b = random(70_000 + dice(9000)), id = await v.add(ROOT, `f${++n}`, bytesSource(b)); files.set(id, b); break; }
        case 3: { const id = [...files.keys()][dice(files.size)]; if (id && v.item(id)) { await v.forget([id]); files.delete(id); } break; }
        case 4: at += 15 * DAY; await v.tidy().catch((e) => assert.fail(e)); break;
        case 5: await Promise.all(d.map((y) => y.sync())); break; default: assert.deepEqual((await v.sync()).errors.filter((e) => !e.error.only), []); // one that tidied tells the other only when it sends next
      }
    }
    for (let i = 0; i < 3; i++) for (const v of d) { const e = (await v.sync()).errors; if (i) assert.deepEqual(e, []); } const c = await device(() => place({ now, token: undefined }), vk, 'c', now); assert.deepEqual((await c.sync()).errors, []); assert.deepEqual((await c.sync()).holes, []);
    for (const [id, b] of files) assert.deepEqual(await c.read(id), b, `seed ${seed}`); assert.equal(c.list(ROOT).length, files.size);
    at += 20 * DAY; await d[0].tidy(); at += 20 * DAY; await d[0].sync(); await d[0].tidy(); const seen = await place().list(), packs = new Set(d[0].tree.packs()); assert.deepEqual([...seen.keys()].filter((y) => y[0] === 'p' && !packs.has(y)), [], `seed ${seed}: no part is left behind`);
    for (const [name, repo] of r.repos) if (name !== ONE) assert.ok(r.real(repo).length <= 10, `${name}: ${r.real(repo).length}`);
  }
});
test('what it costs to list ten repositories', async (t) => {
  const { r, place } = await start(t); await many(place(), 70); assert.equal(r.repos.size, 10); r.slow = 60; const q = place(); r.got.length = 0; let a = performance.now(); assert.equal((await q.list()).size, 70); const first = [r.got.length, Math.round(performance.now() - a)]; r.got.length = 0; a = performance.now(); await q.list(); const again = [r.got.length, Math.round(performance.now() - a)];
  t.diagnostic(`ten repositories, every answer 60 ms late: ${first[0]} requests and ${first[1]} ms the first time, ${again[0]} requests and ${again[1]} ms after that`); assert.equal(first[0], 29); assert.equal(again[0], 10); // the first time also asks for the person's list and looks three numbers further
});
/** An app from before this: it sees the first repository only, and sends everything there. */
const before = (r, x = {}) => dockerPlace({ user: 'sam', token: 'a token', registry: r.base, hub: r.base, gap: 0, limit: 1e9, table: async () => ({ images: [], about: { short: '', full: '' } }), fetch: async (u, o) => { if (/_more-/.test(u) && !/token/.test(u)) return new Response('{}', { status: 404 }); const a = await fetch(u, o); if (!String(u).includes('/tags/list') || !a.ok) return a; return new Response(JSON.stringify({ tags: ((await a.json()).tags ?? []).filter((y) => !/^more-/.test(y)) }), { headers: a.headers }); }, ...x });
test('while a device of the account has an app that knows only the first repository, everything goes there', async (t) => {
  const { r, place, count } = await start(t); let older = ['Old phone']; const p = place({ older: () => older }), l = await many(p, 14); assert.deepEqual([...r.repos.keys()], [ONE]); assert.equal(count(ONE), 14); assert.deepEqual(p.repos(), undefined); await p.list(); assert.deepEqual(p.repos().waits, ['Old phone']); same((await before(r).list()).keys(), l);
  older = []; await many(p, 2); assert.equal(count(ONE), 15); assert.equal(count(TWO), 3); older = ['Old phone']; const [n] = await many(p, 1); assert.equal(p.publicAt(n).repo, ONE); assert.equal((await before(r).list()).size, 15); assert.equal((await place().list()).size, 17);
  // One that comes later: what it cannot see is copied to where it looks, and nothing is given up before that is done.
  assert.equal(p.keepAll(), true); await p.home({ most: 1 }); assert.equal(p.keepAll(), true); await p.home(); assert.equal(p.keepAll(), false); same((await before(r).list()).keys(), (await place().list()).keys()); older = []; await p.list(); assert.equal(p.keepAll(), false); for (const x of (await p.list()).keys()) await p.remove(x); assert.equal((await place().list()).size, 0);
});
test('an older app beside a storage that has more repositories already deletes nothing that is needed', async (t) => {
  const { r, place } = await start(t), vk = newVaultKey(); let at = Date.now(); const now = () => at, a = await device(() => place({ now }), vk, 'a', now), old = await device(() => before(r, { now }), vk, 'old', now), files = new Map(), add = async (v, n) => { const b = random(80_000); files.set(await v.add(ROOT, n, bytesSource(b)), b); };
  for (let i = 0; i < 12; i++) { await add(a, `a${i}`); await a.sync(); } await old.sync(); assert.equal(old.list(ROOT).length, 12, 'it sees every change'); await add(old, 'o'); await old.sync(); for (let i = 0; i < 4; i++) { at += 16 * DAY; await old.tidy({ force: true }); await old.sync(); await a.sync(); }
  const c = await device(() => place({ now }), vk, 'c', now); await c.sync(); for (const [id, b] of files) assert.deepEqual(await (c.item(id) ? c : old).read(id), b);
});
test('from the app: one place, told as it is, emptied, moved away, and found again with the recovery key alone', async (t) => {
  const { r, count } = await start(t), secret = { put: async (x) => Buffer.from(x).toString('base64'), get: async (x) => Buffer.from(x, 'base64').toString() }, config = { docker: { registry: r.base, hub: r.base, gap: 0, limit: LIMIT } }, tmp = () => mkdtempSync(join(tmpdir(), 'ms-more-')), email = 'a@b.co', password = 'purple otters dance 41', place = { kind: 'dockerhub', user: 'sam', token: 'a token' };
  const app = async () => { const s = await createStorage(nodePlatform({ dir: tmp(), secret, name: 'Test', config }), { cost: { ops: 2, mem: 64 << 20 }, emit: () => {} }); t.after(() => s.close?.()); return s; }, src = tmp(), a = await app(), { sheet } = await a.call('create', { email, password, host: { kind: 'device' } });
  await assert.rejects(a.call('place.docker', { ...place, repo: 'photos_more-2' }), /kept for a repository that follows/); await a.call('place.docker', place); const files = new Map(), id = 'docker sam/material-storage-files', mine = async (s) => (await s.call('state')).places.find((p) => p.id === id);
  for (let i = 0; i < 14; i++) { const b = Buffer.from(random(70_000 + i)), at = join(src, `f${i}`); writeFileSync(at, b); files.set(`f${i}`, b); const w = await a.call('bring', { from: { paths: [at] } }); for (;;) { const x = (await a.call('work')).find((y) => y.id === w.work); if (!x || x.ended) break; await new Promise((ok) => setTimeout(ok, 10)); } await a.call('sync'); }
  let p = await mine(a); assert.ok(p.repos.list.length > 1); assert.deepEqual(p.repos.waits, []); assert.equal(p.repos.from, LIMIT - spare(LIMIT)); assert.equal(p.repos.list[1].open, true); assert.equal(p.repos.list[1].tags, count(TWO)); assert.equal(p.trouble, undefined); assert.equal((await a.call('state')).devices[0].repos, 1);
  const b = await app(); await b.call('fromPlace', { place, email, sheet, password: 'another long password 7' }); await b.call('sync'); for (const [n, x] of files) assert.deepEqual(Buffer.from(await b.call('read', { id: b.vault.find(n) })), x);
  // One that was taken away is said, not taken for missing files, until the person goes on without it.
  const two = r.repos.get(TWO); r.repos.delete(TWO); await a.call('sync'); p = await mine(a); assert.deepEqual([p.trouble.code, p.trouble.repo, p.trouble.n], ['repo-missing', TWO, 2]); r.repos.set(TWO, two); await a.call('sync'); assert.equal((await mine(a)).trouble, undefined);
  const dir = tmp(); await a.call('place.folder', { dir }); await a.call('place.remove', { id, clear: true }); for (const n of r.repos.keys()) assert.equal(r.real(r.repos.get(n)).filter((x) => !x.startsWith('record-')).length, 0, n); for (const [n, x] of files) assert.deepEqual(Buffer.from(await a.call('read', { id: a.vault.find(n) })), x);
});
