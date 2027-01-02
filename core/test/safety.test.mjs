// What may be called safe. A file is safe at a place only when the place has said yes to every part of it and to the lists that name it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bytesSource, memoryPlace, newVaultKey, openVault, ROOT, utf8 } from '../src/index.js';
import { PlaceError } from '../src/places/memory.js';
import { nodePlatform } from '../src/platform/node.js';
import { random } from '../src/sodium.js';
import { createStorage } from '../src/storage.js';

const vk = newVaultKey(), src = (s) => bytesSource(typeof s === 'string' ? utf8(s) : s), MB = 1 << 20;
const make = (o = {}) => openVault({ vk, dev: 'aaa', local: memoryPlace('local'), copies: 1, ...o });
/** A place that can be told to say no: `no(name)` gives the error, or nothing. */
const picky = (id, no) => { const p = memoryPlace(id), put = p.put.bind(p); p.no = no; p.put = async (n, b, o) => { const e = p.no?.(n); if (e) throw e; return put(n, b, o); }; return p; };
const refused = () => new PlaceError('GitHub did not accept that.', { status: 422 });

test('all parts without the list that names them is not safe, and it says so', async () => {
  const p = picky('p', (n) => (n[0] === 'l' ? new PlaceError('GitHub could not be reached. Check the connection.', { again: true }) : null)), v = await make({ places: [p] }), id = await v.add(ROOT, 'a.bin', src(random(3 * MB)));
  assert.equal(v.stand(id).s, 'wait'); await v.sync();
  const w = v.whereIs(id), e = v.standsAt(id).p; assert.equal(w.places.p, w.packs, 'every part is there'); assert.equal(e.parts, e.of); assert.equal(e.here, true); assert.equal(e.safe, false);
  assert.equal(v.stand(id).s, 'list'); assert.equal(v.survey().safe, 0); assert.equal(v.survey().waiting, 1);
  p.no = null; await v.sync(); assert.deepEqual([v.stand(id).s, v.stand(id).at], ['safe', ['p']]); assert.equal(v.survey().safe, 1); assert.ok(v.standsAt(id).p.since > 0);
});

test('an empty file needs its list too', async () => {
  const p = memoryPlace('p'), v = await make({ places: [p] }), id = await v.add(ROOT, 'none.txt', src('')); assert.equal(v.stand(id).s === 'safe', false); await v.sync(); assert.equal(v.stand(id).s, 'safe');
});

test('a list that vanished from the place takes the word safe with it', async () => {
  const p = memoryPlace('p'), v = await make({ places: [p] }), id = await v.add(ROOT, 'a.txt', src('hello')); await v.sync(); assert.equal(v.stand(id).s, 'safe');
  for (const n of [...p.m.keys()]) if (n[0] === 'l') p.m.delete(n); p.no = null; const put = p.put; p.put = async () => { throw refused(); }; await v.sync(); assert.equal(v.stand(id).s, 'fail'); assert.equal(v.stand(id).why.place, 'p'); p.put = put; await v.sync(); assert.equal(v.stand(id).s, 'safe');
});

test('only what the place said yes to is counted as sent', async () => {
  let n = 0; const p = picky('p', (x) => (x[0] === 'p' && ++n === 2 ? refused() : null)), v = await make({ places: [p] }), ids = []; for (const k of ['a', 'b', 'c']) { ids.push(await v.add(ROOT, k, src(random(2 * MB)))); }
  const steps = [], r = await v.sync({ onPart: (o) => steps.push(o) }); assert.equal(r.errors.length >= 1, true);
  assert.equal(r.sent, 1); assert.equal(Math.max(...steps.map((s) => s.done)), 1); assert.deepEqual(steps.filter((s) => s.sent).length, 1); assert.equal(steps[0].stage, 'checking');
  assert.equal([...p.m.keys()].filter((x) => x[0] === 'p').length, 1);
});

test('while a part is on its way the file says so, with the share that is there', async () => {
  const p = memoryPlace('p'), v = await make({ places: [p] }), id = await v.add(ROOT, 'big.bin', src(random(40 * MB))), seen = [];
  const put = p.put.bind(p); p.put = async (n, b) => { seen.push([n[0], v.stand(id)]); return put(n, b); }; await v.sync();
  const parts = seen.filter(([k]) => k === 'p').map(([, s]) => s); assert.ok(parts.length > 1); assert.ok(parts.every((s) => s.s === 'send' && s.place === 'p')); assert.equal(parts[0].share, 0); assert.ok(parts[1].share > 0 && parts[1].share < 1);
  assert.equal(seen.find(([k]) => k === 'l')[1].s, 'list'); assert.equal(v.stand(id).s, 'safe');
});

test('after a start nobody knows yet, and nothing is called safe or waiting', async () => {
  const p = memoryPlace('p'), local = memoryPlace('local'), a = await make({ places: [p], local }), id = await a.add(ROOT, 'a.txt', src('hello')); await a.sync();
  const b = await make({ places: [p], local }); assert.equal(b.stand(id).s, 'check'); const s = b.survey(); assert.deepEqual([s.checked, s.unknown, s.safe, s.waiting], [false, 1, 0, 0]);
  const two = await b.add(ROOT, 'b.txt', src('made now')); assert.equal(b.stand(two).s, 'wait', 'what was made since the start is surely not there');
  await b.sync(); assert.equal(b.stand(id).s, 'safe'); assert.equal(b.survey().checked, true);
});

test('a snapshot counts as the list', async () => {
  const p = memoryPlace('p'), v = await make({ places: [p] }), id = await v.add(ROOT, 'a.bin', src(random(MB))); await v.sync(); const before = [...p.m.keys()].filter((n) => n[0] === 'l');
  assert.equal((await v.tidy({ force: true })).done, true); const after = [...p.m.keys()].filter((n) => n[0] === 'l'); assert.equal(after.length, 1); assert.ok(!before.includes(after[0])); assert.equal(v.stand(id).s, 'safe');
  const q = memoryPlace('q'); v.setPlaces([p, q], 2); await v.sync(); assert.deepEqual(v.stand(id).at, ['p', 'q']);
  p.m.delete(after[0]); await v.sync(); assert.deepEqual(v.stand(id).at, ['p', 'q'], 'it was put back');
});

test('parts spread over several places are safe only together', async () => {
  const p = memoryPlace('p'), q = memoryPlace('q'), v = await make({ places: [p, q], copies: 2 }), id = await v.add(ROOT, 'big.bin', src(random(40 * MB))); await v.sync(); assert.deepEqual(v.stand(id).at, ['p', 'q']);
  const packs = [...p.m.keys()].filter((n) => n[0] === 'p'); assert.ok(packs.length > 1); packs.forEach((n, i) => (i % 2 ? p : q).m.delete(n)); v.setPlaces([p, q], 1); await v.makeRoom(); await v.sync();
  const s = v.stand(id); assert.equal(s.s, 'spread'); assert.deepEqual(s.at, ['p', 'q']); assert.equal(s.done, true, 'one copy was asked for and it is there'); assert.equal(v.survey().undone.length, 0);
});

test('a second copy is counted as waiting, and what is safe stays safe', async () => {
  const p = memoryPlace('p'), q = picky('q', () => new PlaceError('The disk is full.', { full: true })), v = await make({ places: [p, q], copies: 2 }), id = await v.add(ROOT, 'a.bin', src(random(MB))); await v.sync();
  const s = v.stand(id); assert.deepEqual([s.s, s.at, s.short, s.copies], ['safe', ['p'], true, 1]); assert.equal(v.survey().short, 1); assert.equal(v.standsAt(id).q.error.full, true);
  q.no = null; await v.sync(); assert.deepEqual(v.stand(id).at, ['p', 'q']); assert.equal(v.survey().short, 0);
});

// ---- The same, as the screens hear it ----
const cost = { ops: 2, mem: 64 << 20 }, tmp = () => mkdtempSync(join(tmpdir(), 'ms-safe-')), secret = { put: async (t) => Buffer.from(t).toString('base64'), get: async (t) => Buffer.from(t, 'base64').toString() };
const open = []; test.afterEach(async () => { for (const x of open.splice(0)) await x.close(); });
async function app(dir) { const ends = [], s = await createStorage(nodePlatform({ dir, secret, name: 'Test' }), { cost, emit: (n, v) => { if (n === 'state' && v.standing?.finished && !ends.some((x) => x.no === v.standing.finished.no)) ends.push(v.standing.finished); } }); open.push(s); return Object.assign(s, { ends, dir, now: async () => (await s.call('state')).standing }); }
const begin = async () => { const a = await app(tmp()); await a.call('create', { email: 'a@b.co', password: 'purple otters dance 41', host: { kind: 'device' } }); return a; };

test('the numbers for the screens: only here, on the way, safe with a time, and the end of a batch told once', async () => {
  const a = await begin(), { id } = await a.call('write', { name: 'a.txt', text: 'hello' }); await a.call('write', { name: 'b.txt', text: 'more' });
  let it = await a.call('item', { id }); assert.equal(it.stand.s, 'here'); assert.equal(it.safe, 0);
  const to = tmp(); await a.call('place.folder', { dir: to }); await a.call('sync'); const s = await a.now(), place = s.places[0];
  assert.deepEqual([s.files, s.waiting, s.open, s.everywhere, s.batch], [2, 0, 0, [place], null]); assert.ok(s.since > 0); assert.equal(s.finished.files, 2); assert.deepEqual(s.finished.places, [place]);
  it = await a.call('item', { id }); assert.deepEqual([it.stand.s, it.stand.at, it.safe], ['safe', [place], 1]); assert.ok(it.where.each[place].safe && it.where.each[place].since > 0);
  const l = await a.call('sync.files'); assert.deepEqual(l.finished.map((x) => x.name).sort(), ['a.txt', 'b.txt']); assert.equal(l.waiting.count + l.sending.count + l.failed.count, 0);
  await a.call('sync'); await new Promise((ok) => setTimeout(ok, 80)); assert.equal(a.ends.length, 1);
  const { id: third } = await a.call('write', { name: 'c.txt', text: 'third' }); const n = await a.now(); assert.equal(n.waiting, 1, 'counted at once, before a round begins'); assert.equal(n.batch.files, 1); assert.equal((await a.call('sync.files')).waiting.items[0].id, third);
});

test('the time at a place stays as it was after a round that went wrong there, also after a restart', async () => {
  const a = await begin(), to = tmp(); await a.call('place.folder', { dir: to }); await a.call('write', { name: 'a.txt', text: 'hello' }); await a.call('sync');
  const was = (await a.call('state')).places[0].safeAt; assert.ok(was > 0); await new Promise((ok) => setTimeout(ok, 15));
  const place = a.vault.places[0], list = place.list; place.list = async () => { throw new PlaceError('GitHub could not be reached. Check the connection.', { again: true }); }; await a.call('sync'); assert.equal((await a.call('state')).places[0].safeAt, was); place.list = list;
  await a.close(); const b = await app(a.dir), s = await b.call('state'); assert.equal(s.places[0].safeAt, was); assert.equal(s.standing.checked, false); assert.equal(s.standing.unknown, 1); await b.call('sync'); assert.ok((await b.call('state')).places[0].safeAt > was); assert.equal((await b.now()).finished, null, 'nothing was sent, so nothing is told');
});

test('a folder counts what is in it, also deeper down', async () => {
  const a = await begin(), { id: out } = await a.call('folder', { name: 'Trip' }), { id: deep } = await a.call('folder', { parent: out, name: 'Day 1' }); await a.call('write', { parent: deep, name: 'a.txt', text: 'x' }); await a.call('place.folder', { dir: tmp() });
  const one = async () => (await a.call('list')).items.find((x) => x.id === out).stand; assert.deepEqual([(await one()).files, (await one()).open], [1, 1]); await a.call('sync'); const s = await one(); assert.deepEqual([s.files, s.open, s.at.length], [1, 0, 1]);
});

// ---- A place that is gone, one that comes back with nothing, and numbers that hold ----
const nowhere = () => new PlaceError('GitHub has nothing there.', { missing: true, status: 404 });
test('a place that is not there any more takes the word safe with it, and gives it back when it is there again', async () => {
  const p = memoryPlace('p'), v = await make({ places: [p] }), id = await v.add(ROOT, 'a.txt', src('hello')); await v.sync(); assert.equal(v.stand(id).s, 'safe');
  const list = p.list; p.list = async () => { throw nowhere(); }; for (let i = 0; i < 2; i++) { await v.sync(); const s = v.survey(); assert.equal(v.stand(id).s, 'fail'); assert.equal(v.stand(id).why.error.status, 404); assert.deepEqual([s.everywhere, s.safe, s.unknown, s.checked], [[], 0, 0, true]); }
  assert.equal(await v.makeRoom(0), 0, 'what is here now is the only one'); p.list = list; await v.sync(); assert.equal(v.stand(id).s, 'safe');
});
test('a file that is read asks a place again that was not there', async () => {
  const p = memoryPlace('p'), v = await make({ places: [p] }), id = await v.add(ROOT, 'a.bin', src(random(MB))); await v.sync(); assert.ok(await v.makeRoom(0) > 0);
  const list = p.list; p.list = async () => { throw nowhere(); }; await v.sync(); p.list = list; assert.equal((await v.read(id)).length, MB);
});
test('a place that was taken away and comes back is not known, and nothing here is deleted for it', async () => {
  const p = memoryPlace('p'), v = await make({ places: [p] }), id = await v.add(ROOT, 'a.bin', src(random(MB))); await v.sync(); assert.equal(v.stand(id).s, 'safe');
  const q = memoryPlace('p'); q.down = true; v.setPlaces([]); v.setPlaces([q]); assert.equal(v.stand(id).s === 'safe', false); await v.sync(); assert.equal(v.stand(id).s === 'safe', false); assert.deepEqual(v.survey().everywhere, []); assert.equal(v.standsAt(id).p.known, false);
  assert.equal(await v.makeRoom(0), 0); assert.equal((await v.read(id)).length, MB); q.down = false; await v.sync(); assert.equal(v.stand(id).s, 'safe'); assert.ok(q.m.size > 0);
});
test('a round that still talks to a place that was taken away says nothing about the new one', async () => {
  const p = memoryPlace('p'), q = memoryPlace('p'), v = await make({ places: [p] }), id = await v.add(ROOT, 'big.bin', src(random(40 * MB))), put = p.put.bind(p); let n = 0;
  p.put = async (name, b) => { await put(name, b); if (++n === 1) { v.setPlaces([]); v.setPlaces([q]); } }; const r = await v.sync();
  assert.deepEqual(r.errors, []); assert.equal(n, 1, 'the old one gets nothing more'); assert.equal(v.standsAt(id).p.parts, 0); assert.equal(v.stand(id).s === 'safe', false); await v.sync(); assert.equal(v.stand(id).s, 'safe');
});
test('what lies in the bin and older versions count for how much is left, so the whole stays the same while it sends', async () => {
  const a = await begin(), big = await a.vault.add(ROOT, 'old.bin', src(random(40 * MB))); await a.vault.trash(big); const two = await a.vault.add(ROOT, 'two.bin', src(random(3 * MB))); await a.vault.write(two, src(random(MB))); const to = tmp(); await a.call('place.folder', { dir: to });
  const sync = a.vault.sync, seen = []; a.vault.sync = (o) => sync({ ...o, onPart: (x) => { o.onPart(x); if (x.stage !== 'checking') seen.push(a.call('state').then((s) => s.standing.batch)); } }); await a.call('sync');
  const l = (await Promise.all(seen)).filter(Boolean), total = Math.max(...l.map((b) => b.total)); assert.ok(l.length > 3); assert.ok(total > 43 * MB, `${total}`);
  const during = l.filter((b) => b.parts < b.of); assert.ok(during.length > 2); for (const b of during) { assert.equal(b.total, total); assert.equal(b.of, l.at(-1).of); } assert.ok(during[0].bytes / total < 0.5);
});
test('the names of the places do not lie open on this device, and the time is there again after a lock', async () => {
  const a = await begin(), to = tmp(); await a.call('place.folder', { dir: to }); await a.call('write', { name: 'a.txt', text: 'hello' }); await a.call('sync'); const was = (await a.call('state')).places[0].safeAt; assert.ok(was > 0);
  const every = () => readdirSync(a.dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => readFileSync(join(f.parentPath, f.name), 'latin1')).join('\n'), name = to.split(/[\\/]/).pop();
  await a.call('lock'); assert.equal(every().includes(name), false); await a.call('unlock', { password: 'purple otters dance 41' }); assert.equal((await a.call('state')).places[0].safeAt, was);
});
test('a place that was taken away loses its time', async () => {
  const a = await begin(), to = tmp(); await a.call('place.folder', { dir: to }); await a.call('sync'); const { id, safeAt } = (await a.call('state')).places[0]; assert.ok(safeAt > 0);
  await a.call('place.remove', { id, now: true }); await a.call('place.folder', { dir: to }); assert.equal((await a.call('state')).places[0].safeAt, undefined);
});

// ---- What the screens are told by themselves, without asking ----
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** A full round is over and every file is safe. `last()` is the last state that was told. */
async function calm() {
  let told; const s = await createStorage(nodePlatform({ dir: tmp(), secret, name: 'Test' }), { cost, emit: (n, v) => { if (n === 'state') told = v; } }); open.push(s);
  await s.call('create', { email: 'a@b.co', password: 'purple otters dance 41', host: { kind: 'device' } }); await s.call('place.folder', { dir: tmp() }); await s.call('write', { name: 'first.txt', text: 'hello' }); await s.call('sync'); await wait(120);
  assert.deepEqual([told.standing.files, told.standing.waiting, told.standing.everywhere.length], [1, 0, 1]); return Object.assign(s, { last: () => told.standing });
}
test('a file that was just added is told at once, long before a round begins, also while more keep coming', async () => {
  const s = await calm(); for (let i = 1; i <= 8; i++) { await s.call('write', { name: `${i}.txt`, text: `file ${i}` }); await wait(150); assert.deepEqual([s.last().files, s.last().waiting], [1 + i, i], `after file ${i}`); }
});
test('a slow count is not a reason to call a new file safe, and files that keep coming are not counted without a pause', async () => {
  const s = await calm(), survey = s.vault.survey; let n = 0, slow = true; s.vault.survey = () => { n++; if (slow) for (const end = performance.now() + 60; performance.now() < end;); return survey(); };
  await s.call('copies', { n: 1 }); await s.call('sync'); await wait(400); n = 0; await s.call('write', { name: 'a.txt', text: 'a' }); await wait(450); assert.equal(s.last().waiting, 1);
  n = 0; const from = performance.now(); let i = 0; while (performance.now() - from < 1000) { await s.call('write', { name: `n${i++}.txt`, text: `${i}` }); await wait(10); } const took = performance.now() - from; assert.ok(n <= 4 + took / 150 && n < i / 2, `${n} counts in ${Math.round(took)} ms for ${i} files`); await wait(450); assert.equal(s.last().waiting, 1 + i); slow = false;
});

// ---- What is missing lies at a place that rests ----
test('a part that only a resting place holds is not lost: the place is named, and using it again brings the file over', async () => {
  const s = await begin(), box = tmp(), usb = tmp(); await s.call('copies', { n: 1 }); const { id: one } = await s.call('place.folder', { dir: box }), { id } = await s.call('write', { name: 'a.txt', text: 'hello' }); await s.call('sync'); const { id: two } = await s.call('place.folder', { dir: usb }); await s.call('sync');
  assert.ok((await s.call('makeRoom', { keep: 0 })).freed > 0); await s.call('place.off', { id: one, off: true }); await s.call('sync');
  let n = await s.now(), it = await s.call('item', { id }); assert.deepEqual(n.fails, [{ place: one, reason: 'rest', n: 1 }]); assert.deepEqual(it.stand.why, { place: one, reason: 'rest' }); assert.deepEqual([it.where.each[two].why, it.where.each[two].whyAt], ['rest', one]);
  await s.call('place.off', { id: one, off: false }); n = await s.now(); assert.equal(n.failed, 0, 'nobody says that it is lost while it is looked for'); assert.equal((await s.call('state')).places.find((p) => p.id === two).trouble, undefined); await s.call('sync'); it = await s.call('item', { id }); assert.equal(it.stand.s, 'safe');
});
test('after a start nobody knows what a resting place holds, so it is only said that it may be there', async () => {
  const p = memoryPlace('p'), q = memoryPlace('q'), local = memoryPlace('local'), a = await make({ places: [p], local }), id = await a.add(ROOT, 'a.txt', src('hello')); await a.sync(); assert.ok(await a.makeRoom(0) > 0);
  const b = await make({ local }); b.setPlaces([q], 1, [{ id: 'p' }]); await b.sync(); assert.deepEqual(b.stand(id).why.rest, { place: 'p', sure: false });
  b.setPlaces([q], 1, [{ id: 'p', extra: true }]); assert.equal(b.stand(id).why.rest, undefined, 'a place for a few files only is not a guess'); b.setPlaces([q], 1); assert.equal(b.stand(id).why.rest, undefined); assert.equal(b.stand(id).why.error.only, true, 'then it is really missing');
});

// ---- A second place that only takes a little at a time ----
/** An app with two folders as places. `second(no)` lets the second one take one part in each round and then fail with `no()`. */
async function twoPlaces(files = 6) {
  const a = await begin(), one = tmp(), two = tmp(); await a.call('place.folder', { dir: one }); await a.call('place.folder', { dir: two }); await a.call('sync'); // The rounds begin only once the app has looked at its new places by itself.
  // This scenario needs six separate writes on successive retries.
  // Consolidated uploads have their own coverage in fuller.test.mjs.
  const sync = a.vault.sync.bind(a.vault);
  a.vault.sync = options => sync({ ...options, together: false });
  const q = a.vault.places[1], put = q.put; let left = 0, no = null;
  q.put = async (n, b, o) => { if (no && left-- <= 0) throw no(); return put(n, b, o); }; for (let i = 0; i < files; i++) await a.vault.add(ROOT, `${i}.bin`, src(random(3 * MB)));
  return Object.assign(a, { first: a.vault.places[0].id, second: q.id, round: async (error) => { no = error; left = 1; await a.call('sync'); await wait(80); return a.call('state'); } });
}
test('a second place that asks for a break again and again is waited for, and the end is told once', async () => {
  const a = await twoPlaces(), until = Date.now() + 600_000, pause = () => new PlaceError('GitHub asked for a pause.', { again: true, until }), bytes = [];
  for (let i = 0; i < 3; i++) {
    const s = await a.round(pause), c = s.standing; assert.deepEqual([c.waiting, c.short, c.open], [0, 6, 6], `round ${i}`); assert.deepEqual(c.everywhere, [a.first]); assert.deepEqual(c.held, [a.second], 'the place that is waited for is named'); assert.equal(s.places.find((p) => p.id === a.second).trouble.until, until);
    assert.equal(c.batch.files, 6, 'the same batch goes on'); bytes.push(c.batch.bytes); const l = await a.call('sync.files'); assert.equal(l.waiting.count, 6); assert.deepEqual(l.waiting.items[0].stand.at, [a.first]);
  }
  assert.ok(bytes[1] > bytes[0] && bytes[2] > bytes[1], `the count goes on: ${bytes}`); assert.deepEqual(a.ends, []);
  const c = (await a.round(null)).standing; assert.deepEqual([c.short, c.open, c.batch, c.held], [0, 0, null, []]); assert.equal(a.ends.length, 1); assert.equal(a.ends[0].files, 6); assert.deepEqual([...a.ends[0].places].sort(), [a.first, a.second].sort());
});
test('a second place that takes one part and then gives up for good does not make the same files news again', async () => {
  const a = await twoPlaces(), full = () => new PlaceError('The disk is full.', { full: true });
  for (let i = 0; i < 3; i++) { const c = (await a.round(full)).standing; assert.deepEqual([c.short, c.open], [6, 0]); }
  assert.deepEqual(a.ends.map((e) => [e.files, e.places]), [[6, [a.first]]]); assert.equal((await a.call('sync.files')).finished.length, 6);
  await a.round(null); assert.equal(a.ends.length, 2, 'the second copy is news'); assert.equal(a.ends[1].places.length, 2);
});

// ---- A disk that is out ----
async function usbOnly() {
  const s = await begin(), root = tmp(), usb = join(root, 'Usb'), box = join(root, 'Box'); await s.call('copies', { n: 1 }); const { id: one } = await s.call('place.folder', { dir: usb }), { id } = await s.call('write', { name: 'a.txt', text: 'hello' }); await s.call('sync'); const { id: two } = await s.call('place.folder', { dir: box }); await s.call('sync');
  assert.ok((await s.call('makeRoom', { keep: 0 })).freed > 0); return { s, usb, one, two, id, out: () => renameSync(usb, `${usb} away`), back: () => renameSync(`${usb} away`, usb) };
}
test('a folder whose disk is out is not an empty folder, and its files are not lost', async () => {
  const { s, usb, one, two, id, out, back } = await usbOnly(); out(); await s.call('sync');
  let st = await s.call('state'); assert.deepEqual([st.standing.failed, st.standing.fails, st.standing.waiting], [0, [], 0]); assert.equal(st.places.find((p) => p.id === one).trouble.code, 'unplugged'); assert.equal(st.places.find((p) => p.id === two).trouble, undefined, 'the other folder did nothing wrong'); assert.equal(existsSync(usb), false, 'no new folder is made in its place');
  assert.deepEqual((await s.call('item', { id })).stand.at, [one]); await assert.rejects(s.vault.read(id), (e) => e.code === 'unplugged');
  await s.call('copies', { n: 2 }); await s.call('sync'); st = await s.call('state'); assert.deepEqual([st.standing.open, st.standing.held, st.standing.fails], [1, [one], []], 'the next copy waits for the disk'); back(); await s.call('sync'); assert.deepEqual((await s.call('item', { id })).stand.at.sort(), [one, two].sort());
});
test('after a start with the disk out nobody calls its files lost either', async () => {
  const { s, one, two, id, out, back } = await usbOnly(); out(); await s.close(); const b = await app(s.dir); await b.call('sync'); let st = await b.call('state'); assert.deepEqual([st.standing.unknown, st.standing.fails, st.standing.held], [1, [], [one]]); assert.equal(st.places.find((p) => p.id === two).trouble, undefined); back(); await b.call('sync'); assert.equal((await b.call('item', { id })).stand.s, 'safe');
});
test('a part that no place has any more is still called missing', async () => {
  const { s, usb, id } = await usbOnly(); rmSync(usb, { recursive: true }); mkdirSync(usb); await s.call('sync'); assert.equal((await s.call('item', { id })).stand.why.reason, 'gone');
});
