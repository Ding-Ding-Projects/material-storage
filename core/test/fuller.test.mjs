// Many small files go out as a few full parts with one list, small parts that are there already are put together, and
// whatever happens in the middle of it, every file still opens.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bytesSource, memoryPlace, newVaultKey, openVault, ROOT } from '../src/index.js';
import { createStorage } from '../src/storage.js';
import { nodePlatform } from '../src/platform/node.js';
import { NOOK } from '../src/nook.js';
import { random } from '../src/sodium.js';
import './locks.mjs';

const vk = newVaultKey(), DAY = 86_400_000, KB = 1024, parts = (p) => [...p.m.keys()].filter((n) => n[0] === 'p'), lists = (p) => [...p.m.keys()].filter((n) => n[0] === 'l');
const make = (o = {}) => openVault({ vk, dev: 'aaa', local: memoryPlace('local'), ...o });
/** Each file is written down on its own, as when one photo after the other arrives. */
async function fill(v, n, size = 50 * KB, from = 0) { const all = []; for (let i = from; i < from + n; i++) { const b = random(size); all.push([await v.add(ROOT, `f${i}`, bytesSource(b)), b]); } return all; }
const same = async (v, all) => { for (const [id, b] of all) assert.deepEqual(await v.read(id), b); };
const other = async (places, o = {}) => { const b = await make({ dev: 'bbb', local: memoryPlace('b'), places, copies: 1, ...o }); const r = await b.sync(); assert.deepEqual([r.errors, r.holes], [[], []]); return b; };

test('files that were added one by one go out as a few full parts and one list, and another device opens them', async () => {
  const p = memoryPlace('p'), q = memoryPlace('q'), local = memoryPlace('local'), a = await make({ local, places: [p, q] }), all = await fill(a, 120);
  const r = await a.sync(); assert.deepEqual([r.errors, r.holes], [[], []]); for (const x of [p, q]) { assert.ok(parts(x).length <= 3, `${parts(x).length} parts`); assert.equal(lists(x).length, 1); }
  assert.deepEqual([...local.m.keys()].sort(), [...p.m.keys()].sort(), 'what was put together is not kept twice on this device');
  await same(a, all); const b = await other([q]); await same(b, all); assert.equal(b.list().length, 120);
  // What went out stays as it is.
  const before = [...p.m.keys()]; const more = await fill(a, 3, 50 * KB, 500); await a.sync(); for (const n of before) assert.ok(p.m.has(n)); assert.equal(lists(p).length, 2); await b.sync(); await same(b, [...all, ...more]);
});

test('each place has a line of its own: a slow one does not hold up the other, and what is held in memory stays small', async () => {
  // Hold the first slow write until the fast destination has made two writes.
  // A serialized sender must time out instead of passing on a fast machine.
  let release, writes = 0;
  const fastProgress = new Promise(resolve => { release = resolve; });
  let held = 0, most = 0, both = 0, now = 0; const slow = (id, ms) => { const p = memoryPlace(id), put = p.put.bind(p); p.put = async (n, b) => { held += b.length; now++; most = Math.max(most, held); both = Math.max(both, now); if (id === 'q' && !p.m.size) await fastProgress; await new Promise((ok) => setTimeout(ok, ms)); await put(n, b); if (id === 'p' && ++writes === 2) release(); held -= b.length; now--; }; return p; };
  const p = slow('p', 5), q = slow('q', 40), a = await make({ places: [p, q] }); for (let i = 0; i < 6; i++) await a.add(ROOT, `big${i}`, bytesSource(random(17_000_000))); const done = []; await a.sync({ onPart: (x) => { if (x.sent) done.push(x.sent.place); } });
  assert.equal(both, 2); assert.ok(most <= 80 * 1024 * KB, `${most}`); assert.ok(done.indexOf('q') >= 2 && done.slice(0, 2).every(x => x === 'p'), done.join()); assert.deepEqual([...p.m.keys()].sort(), [...q.m.keys()].sort());
});

test('a round that is stopped in the middle ends both lines, and the next one goes on', async () => {
  const p = memoryPlace('p'), q = memoryPlace('q'), stop = new AbortController(); let n = 0; for (const x of [p, q]) { const put = x.put.bind(x); x.put = async (...a) => { await new Promise((ok) => setTimeout(ok, 5)); if (++n === 3) stop.abort(); await put(...a); }; }
  const a = await make({ places: [p, q] }), all = []; for (let i = 0; i < 4; i++) { const b = random(17_000_000); all.push([await a.add(ROOT, `${i}`, bytesSource(b)), b]); } await assert.rejects(a.sync({ signal: stop.signal })); const at = n; await new Promise((ok) => setTimeout(ok, 30)); assert.equal(n, at, 'nothing goes on behind it');
  assert.equal(lists(p).length, 0, 'no list before its contents'); const r = await a.sync(); assert.deepEqual(r.errors, []); await same(await other([p]), all);
});

test('wherever it breaks off while small parts are put together, nothing is lost', async () => {
  for (const [what, at] of [['put', 1], ['put', 2], ['put', 3], ['remove', 1], ['remove', 2], ['remove', 9]]) {
    const local = memoryPlace('local'), p = memoryPlace('p'), a = await make({ local, places: [p], copies: 1 }), all = await fill(a, 30), real = local[what].bind(local); let n = 0, dead = false;
    // The app is closed right there: nothing reaches this device's store from that moment on.
    const end = () => { if (dead || ++n === at) { dead = true; throw new Error('closed'); } }; for (const k of ['put', 'remove']) { const f = k === what ? real : local[k].bind(local); local[k] = async (...x) => { if (k === what) end(); else if (dead) throw new Error('closed'); return f(...x); }; } p.down = true;
    await a.sync().catch(() => {}); const left = memoryPlace('local'); for (const [k, v] of local.m) left.m.set(k, v); p.down = false; p.m.clear();
    const again = await make({ local: left, places: [p], copies: 1 }); await same(again, all); const r = await again.sync(); assert.deepEqual([r.errors, r.holes], [[], []], `${what} ${at}`); await same(await other([p]), all);
  }
});

test('a store that is full while they are put together changes nothing, and they go out as they are', async () => {
  const local = memoryPlace('local'), p = memoryPlace('p'), a = await make({ local, places: [p], copies: 1 }), all = await fill(a, 30), put = local.put.bind(local); let n = 0; local.put = async (...x) => { if (++n > 1) throw new Error('full'); return put(...x); };
  assert.deepEqual((await a.sync()).errors, []); assert.equal(parts(p).length, 30); await same(await other([p]), all);
});

test('what an earlier run wrote and never offered is put together too, and what was offered is not', async () => {
  let n; const mark = { get: async () => n, set: async (x) => { n = x; } }, local = memoryPlace('local'), p = memoryPlace('p'); const a = await make({ local, mark }), all = await fill(a, 40); assert.equal(n, 0);
  const b = await make({ local, mark, places: [p], copies: 1 }); await same(b, all); await b.sync(); assert.ok(parts(p).length <= 2); assert.equal(lists(p).length, 1); assert.ok(n > 0); await same(await other([p]), all);
  const more = await fill(b, 1, 50 * KB, 90); p.put = async () => { throw new Error('no'); }; await b.sync(); delete p.put; const was = [...local.m.keys()].sort(); Object.assign(p, { put: memoryPlace('x').put.bind({ up() {}, m: p.m }) });
  const c = await make({ local, mark, places: [p], copies: 1 }); const q = [...local.m.keys()].sort(); assert.deepEqual(q, was); void more;
  // `mark` is not known at all, as after an update of the app: everything that is there stays as it is.
  const d = await make({ local: a.local ?? local, mark: { get: async () => undefined, set: async () => {} }, places: [p], copies: 1 }); await d.sync(); await same(d, [...all, ...more]); void c;
});

test('a second window learns that parts were put together, and both go on', async () => {
  const local = memoryPlace('local'), ears = new Set(); let line = Promise.resolve(); local.alone = (f) => { const r = line.then(f); line = r.catch(() => {}); return r; };
  const view = () => { let f0; const me = { ...local, get m() { return local.m; }, tell: (l) => { for (const f of ears) if (f !== f0) f(structuredClone(l)); }, hear: (f) => { f0 = f; ears.add(f); }, only: async () => ears.size < 2 }; return me; };
  const p = memoryPlace('p'), a = await openVault({ vk, dev: 'aaa', local: view(), places: [p], copies: 1 }), b = await openVault({ vk, dev: 'aaa', local: view(), places: [p], copies: 1 });
  const one = await fill(a, 25), two = await fill(b, 25, 50 * KB, 100); await new Promise((ok) => setTimeout(ok, 30)); await same(b, one);
  const r = await Promise.all([a.sync(), b.sync()]); assert.deepEqual(r.flatMap((x) => x.errors), []); await new Promise((ok) => setTimeout(ok, 30)); for (const v of [a, b]) { assert.deepEqual((await v.sync()).errors, []); await same(v, [...one, ...two]); }
  await same(await other([p]), [...one, ...two]); const late = await fill(b, 1, 9 * KB, 300); await b.sync(); await a.sync(); await same(a, late);
});

// ---- What is there already ----
/** As an older version of the app left it: each small file a part and a list of its own. */
async function old(n, o = {}) { const a = await make(o), all = []; for (let i = 0; i < n; i++) { all.push(...await fill(a, 1, 50 * KB, i)); await a.sync({ together: false }); } return { a, all }; }
const work = async (a, o) => { for (let i = 0; i < 20; i++) { await a.sync(); await a.tidy(o); if (!(await a.join()).joined) { await a.sync(); await a.tidy(o); return i; } } throw new Error('It never ends.'); };

test('small parts that are there become one full part, the old ones go after two weeks, and it ends', async () => {
  let t = Date.now(); const now = () => t, p = memoryPlace('p'), q = memoryPlace('q'), { a, all } = await old(40, { places: [p, q], now }); assert.equal(parts(p).length, 40); const was = new Set(parts(p));
  assert.equal(a.loose(), true); const steps = await work(a); assert.ok(steps < 4); assert.equal(a.loose(), false); assert.equal(parts(p).length, 40 + steps); await same(a, all); await same(await other([q]), all);
  t += 13 * DAY; await a.sync(); await a.tidy(); assert.equal(parts(p).length, 40 + steps); t += 2 * DAY; await a.sync(); await a.tidy(); for (const x of [p, q]) { assert.equal(parts(x).length, steps); assert.ok(parts(x).every((n) => !was.has(n)), "an old one is left"); assert.ok(lists(x).length <= 17, `${lists(x).length} lists`); }
  await a.sync(); await same(a, all); await same(await other([p]), all); assert.equal(a.loose(), false);
});

test('an old part stays until the full one was read back from every place, and a bad one never counts', async () => {
  let t = Date.now(); const p = memoryPlace('p'), q = memoryPlace('q'), { a, all } = await old(12, { places: [p, q], now: () => t }); await a.join(); await a.sync(); const big = parts(q).find((n) => q.m.get(n).length > 500 * KB), good = q.m.get(big), idle = () => a.tree.packs().filter((n) => a.tree.idle(n) !== undefined).length;
  const bad = good.slice(); bad[90_000] ^= 1; q.m.set(big, bad); await a.tidy(); assert.equal(idle(), 0, 'none is given up for a part that does not open at one of them');
  q.down = true; await a.sync(); await a.tidy(); assert.equal(idle(), 0, 'nor while that place does not answer'); q.down = false; for (let i = 0; i < 3; i++) { await a.sync(); await a.tidy(); } assert.equal(idle(), 12); assert.deepEqual(q.m.get(big), good, 'it was mended first'); t += 15 * DAY; await a.sync(); await a.tidy(); await same(await other([q]), all);
});

test('a part that holds mostly what nobody needs any more is written anew without it', async () => {
  let t = Date.now(); const p = memoryPlace('p'), a = await make({ places: [p], copies: 1, now: () => t }), all = []; for (let i = 0; i < 30; i++) { const b = random(500 * KB); all.push([await a.add(ROOT, `${i}`, bytesSource(b), { more: true }), b]); } await a.done(); await a.sync(); const size = () => parts(p).reduce((n, x) => n + p.m.get(x).length, 0), was = size();
  await a.forget(all.splice(0, 26).map(([id]) => id)); await work(a); t += 15 * DAY; await a.sync(); await a.tidy(); await a.sync(); assert.ok(size() < was / 3, `${size()} of ${was}`); await same(await other([p]), all);
});

test('two devices that do it at the same moment lose nothing', async () => {
  let t = Date.now(); const now = () => t, p = memoryPlace('p'), { a, all } = await old(20, { places: [p], copies: 1, now }), b = await make({ dev: 'bbb', local: memoryPlace('b'), places: [p], copies: 1, now }); await b.sync(); await Promise.all([a.join(), b.join({ far: true })]);
  for (let i = 0; i < 3; i++) for (const v of [a, b]) { await v.sync(); await v.tidy(); } t += 15 * DAY; for (let i = 0; i < 3; i++) for (const v of [a, b]) { assert.deepEqual((await v.sync()).errors, []); await v.tidy(); } assert.equal(parts(p).length, 1); await same(a, all); await same(await other([p]), all);
});

// ---- The whole app ----
const PW = 'purple otters dance 41', cost = { ops: 2, mem: 64 << 20 }, secret = { put: async (x) => Buffer.from(x).toString('base64'), get: async (x) => Buffer.from(x, 'base64').toString() }, tmp = (n) => mkdtempSync(join(tmpdir(), `ms-${n}-`)), open = []; test.afterEach(async () => { for (const x of open.splice(0)) await x.close(); });
async function app(now) { const s = await createStorage(nodePlatform({ dir: tmp('app'), secret, name: 'Test', config: { joinPace: 0 } }), { cost, now, emit: () => {} }); open.push(s); await s.call('create', { email: 'a@b.co', password: PW, host: { kind: 'device' } }); await s.call('place.folder', { dir: tmp('disk') }); return s; }

test('the app puts small parts together by itself, and only when no other device is at it', async () => {
  // The app also sends by itself now and then, so that must not put them together here either.
  const a = await app(), sync = a.vault.sync; a.vault.sync = (o) => sync({ ...o, together: false }); for (let i = 0; i < 12; i++) { await a.call('write', { name: `${i}.bin`, text: Buffer.from(random(30_000)).toString('hex') }); await a.vault.sync(); } a.vault.sync = sync; const small = () => a.vault.tree.packs().filter((n) => a.vault.tree.idle(n) === undefined).length; assert.equal(small(), 12);
  await a.inside.change((d) => ({ ...d, joining: { dev: 'somebody else', until: Date.now() + 600_000 } })); for (let i = 0; i < 3; i++) await a.call('sync'); assert.equal(small(), 12, 'the other device has its turn');
  await a.inside.change((d) => ({ ...d, joining: { dev: 'somebody else', until: Date.now() - 1 } })); for (let i = 0; i < 5; i++) await a.call('sync'); assert.equal(small(), 1); assert.deepEqual((await a.call('state')).sync.errors, []);
  for (const x of (await a.call('list')).items) assert.equal((await a.call('read', { id: x.id })).length, 60_000);
});

test('a file that moves into the private vault leaves only when it is safe there, also after its parts were put together', async () => {
  const a = await app(), { sheet } = await a.call('nook.plan', { kind: 'pin', code: '482915' }); await a.call('nook.make', { last: sheet.slice(-4) }); const ids = []; for (let i = 0; i < 9; i++) ids.push((await a.call('write', { name: `${i}.txt`, text: `number ${i}` })).id);
  const { work: w } = await a.call('move', { ids, parent: NOOK }); for (;;) { const x = (await a.call('work')).find((y) => y.id === w); if (!x || x.ended || ['done', 'failed'].includes(x.state)) { assert.ok(!x || x.state !== 'failed', x?.error); break; } await new Promise((ok) => setTimeout(ok, 20)); }
  for (let i = 0; i < 4; i++) await a.call('sync'); assert.equal((await a.call('list')).items.length, 0); const l = (await a.call('list', { id: NOOK })).items; assert.equal(l.length, 9); for (const x of l) assert.match(Buffer.from(await a.call('read', { id: x.id })).toString(), /^number \d$/);
});

test('a part that was marked before its file was written down is not given up, and joins the others', async () => {
  let t = Date.now(); const p = memoryPlace('p'), { a, all } = await old(10, { places: [p], copies: 1, now: () => t }); const odd = a.tree.packs()[0]; a.tree.apply({ o: 'idle', p: odd, t: [t - 30 * DAY, 'aaa'] });
  await work(a); assert.equal(a.tree.idle(odd), t, 'its two weeks begin when something stands in for it'); assert.ok(p.m.has(odd)); t += 15 * DAY; await a.sync(); await a.tidy(); await a.sync(); assert.equal(parts(p).length, 1); await same(await other([p]), all);
});
