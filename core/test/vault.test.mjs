import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bytesSource, memoryPlace, newVaultKey, openVault, ROOT, utf8, text } from '../src/index.js';
import { folderPlace } from '../src/places/folder.js';
import { random } from '../src/sodium.js';
import { SIZES } from '../src/object.js';

const vk = newVaultKey(), src = (s) => bytesSource(typeof s === 'string' ? utf8(s) : s);
const make = (o = {}) => openVault({ vk, dev: 'aaa', local: memoryPlace('local'), ...o });

test('a file comes back as it went in, whole and in parts', async () => {
  const v = await make(), big = random(3_500_000); big.fill(7, 1_000_000, 2_200_000);
  const id = await v.add(ROOT, 'big.bin', src(big));
  assert.deepEqual(await v.read(id), big);
  assert.deepEqual(await v.read(id, 1_048_570, 20), big.slice(1_048_570, 1_048_590));
  assert.deepEqual(await v.read(id, 3_499_990, 100), big.slice(3_499_990));
  const parts = []; for await (const c of v.stream(id)) parts.push(...[c.length]);
  assert.equal(parts.reduce((a, b) => a + b), big.length);
  const none = await v.add(ROOT, 'empty.txt', src(''));
  assert.equal((await v.read(none)).length, 0);
});

test('nothing readable reaches a place', async () => {
  const p = memoryPlace('p'), v = await make({ places: [p], copies: 1 });
  const secret = 'the plan for the summer house '.repeat(40);
  await v.add(ROOT, 'summer-house-plan.txt', src(secret)); await v.sync();
  assert.ok(p.m.size >= 2);
  for (const [name, b] of p.m) {
    assert.match(name, /^[pl][a-z2-7]{26}$/);
    const raw = Buffer.from(b).toString('latin1');
    for (const w of ['summer', 'house', 'plan', '.txt']) assert.ok(!raw.includes(w));
    assert.ok(SIZES.some((s) => b.length === 24 + s + Math.ceil(s / 262144) * 16), 'padded to one of the sizes');
  }
});

test('the same content is kept once, and a small change keeps the rest', async () => {
  const p = memoryPlace('p'), v = await make({ places: [p], copies: 1 }), a = random(4_000_000);
  await v.add(ROOT, 'a', src(a)); await v.sync(); const before = v.usage().places.p.bytes;
  await v.add(ROOT, 'b', src(a)); const c = a.slice(); c[0] ^= 1; const id = await v.add(ROOT, 'c', src(c)); await v.sync();
  assert.ok(v.usage().places.p.bytes - before < 4_500_000);
  assert.deepEqual(await v.read(id), c);
});

test('another device gets everything, and two devices merge', async () => {
  const p = memoryPlace('p'), q = memoryPlace('q');
  const a = await make({ dev: 'aaa', places: [p, q] }), dir = await a.folder(ROOT, 'Trips'), f = await a.add(dir, 'note.txt', src('one')); await a.sync();
  const b = await make({ dev: 'bbb', places: [p, q] }); await b.sync();
  assert.equal(text(await b.read(b.find('Trips/note.txt'))), 'one');
  await a.rename(f, 'first.txt'); await b.mark(f, 'star', true); await b.write(f, src('two')); await a.folder(ROOT, 'Same'); await b.folder(ROOT, 'Same');
  await a.sync(); await b.sync(); await a.sync();
  for (const v of [a, b]) { const it = v.item(f); assert.equal(it.name, 'first.txt'); assert.equal(it.star, true); assert.equal(text(await v.read(f)), 'two'); assert.equal(it.versions, 2); }
  assert.deepEqual(a.list().map((x) => x.name), b.list().map((x) => x.name));
  assert.deepEqual(a.list().map((x) => x.name).sort(), ['Same', 'Same (2)', 'Trips']);
});

test('folders moved into each other on two devices never vanish', async () => {
  const p = memoryPlace('p'), a = await make({ dev: 'aaa', places: [p], copies: 1 }), x = await a.folder(ROOT, 'x'), y = await a.folder(ROOT, 'y'); await a.sync();
  const b = await make({ dev: 'bbb', places: [p], copies: 1 }); await b.sync();
  await a.move(x, y); await b.move(y, x); await a.sync(); await b.sync(); await a.sync();
  assert.deepEqual(a.tree.all().map((i) => [i.name, i.parent]), b.tree.all().map((i) => [i.name, i.parent]));
  assert.equal(a.list().length, 1); assert.equal(a.tree.under(ROOT).length, 2);
  await assert.rejects(a.move(a.list()[0].id, a.tree.under(ROOT)[1]), /itself/);
});

test('losing a place loses nothing, and the copy is made again', async () => {
  const p = memoryPlace('p'), q = memoryPlace('q'), a = await make({ places: [p, q] }), data = random(2_000_000), id = await a.add(ROOT, 'x', src(data)); await a.sync();
  assert.ok(await a.makeRoom() > 0); p.m.clear(); await a.sync();
  assert.deepEqual(await a.read(id), data); assert.equal([...p.m.keys()].filter((n) => n[0] === 'p').length, 1);
  q.down = true; const r = await a.sync(); assert.equal(r.errors[0].place, 'q'); assert.deepEqual(await a.read(id), data);
});

test('a list is not sent before the contents it names', async () => {
  const p = memoryPlace('p'), put = p.put; let refuse = true; p.put = function (n, b) { if (refuse && n[0] === 'p') throw new Error('full'); return put.call(this, n, b); };
  const a = await make({ places: [p], copies: 1 }); await a.add(ROOT, 'x', src('hello')); const r = await a.sync();
  assert.equal(r.safe, false); assert.equal(p.m.size, 0);
  refuse = false; assert.equal((await a.sync()).safe, true); assert.equal(p.m.size, 2);
});

test('a changed, swapped or cut part does not open', async () => {
  const p = memoryPlace('p'), a = await make({ places: [p], copies: 1 }), id = await a.add(ROOT, 'x', src(random(900_000))), other = await a.add(ROOT, 'y', src(random(900_000))); await a.sync(); await a.makeRoom();
  const names = [...p.m.keys()].filter((n) => n[0] === 'p'), keep = new Map(p.m);
  const bad = async () => { await assert.rejects(a.read(id)); for (const [k, v] of keep) p.m.set(k, v); assert.equal((await a.read(id)).length, 900_000); };
  for (const n of names) { const b = keep.get(n).slice(); b[5000] ^= 1; p.m.set(n, b); } await bad();
  p.m.set(names[0], keep.get(names[1])); p.m.set(names[1], keep.get(names[0])); await bad();
  for (const n of names) p.m.set(n, keep.get(n).slice(0, 262144 + 24)); await bad();
  assert.ok(other);
});

test('bin, versions, copies and paths', async () => {
  const v = await make(), d = await v.folders(ROOT, ['a', 'b']), id = await v.add(d, 'n.txt', src('1')); await v.write(id, src('22'));
  assert.equal(await v.folders(ROOT, ['A', 'B']), d);
  await v.bringBack(id, v.versions(id)[1].id); assert.equal(text(await v.read(id)), '1');
  await assert.rejects(v.read(id, 0, Infinity, 'x'.repeat(8)), /That version is not there/);
  const top = v.find('a'), c = await v.copy(top, ROOT, 'copy'); assert.equal(text(await v.read(v.find('copy/b/n.txt'))), '1');
  await v.trash(top); assert.equal(v.find('a'), null); assert.ok(v.tree.inTrash(id)); assert.equal(v.list(ROOT, { trash: true }).length, 1);
  await v.trash(top, false); assert.deepEqual(v.tree.path(id), ['a', 'b', 'n.txt']);
  for (const n of ['', '..', 'a/b', 'x'.repeat(300)]) await assert.rejects(v.folder(ROOT, n));
  assert.ok(c);
});

test('tidy removes what nobody needs, and the vault still opens elsewhere', async () => {
  const p = memoryPlace('p'), a = await make({ places: [p], copies: 1 }), gone = await a.add(ROOT, 'gone', src(random(2_000_000))), kept = random(1_500_000), k = await a.add(ROOT, 'kept', src(kept)); await a.sync();
  const before = p.m.size; await a.forget(gone); await a.sync(); assert.equal((await a.tidy()).dropped, 0, 'only marked at first'); assert.equal((await a.tidy({ force: true, grace: 0 })).dropped, 1); assert.ok(p.m.size < before);
  const b = await make({ dev: 'bbb', places: [p], copies: 1 }); const r = await b.sync(); assert.deepEqual(r.holes, []); assert.deepEqual(await b.read(k), kept); assert.equal(b.list().length, 1);
  await b.add(ROOT, 'more', src('m')); await b.sync(); await a.sync(); assert.equal(a.list().length, 2);
  await a.add(ROOT, 'again', src('n')); await a.sync(); await b.sync(); assert.equal(b.list().length, 3);
});

test('a part dropped by one device while another starts to use it is put back', async () => {
  const p = memoryPlace('p'), data = random(1_500_000), a = await make({ places: [p], copies: 1 }), id = await a.add(ROOT, 'x', src(data)); await a.sync();
  const b = await make({ dev: 'bbb', places: [p], copies: 1 }); await b.sync(); await b.read(id);
  const b2 = await make({ dev: 'bbb', places: [p], copies: 1, local: memoryPlace('b2') }); await b2.sync(); const again = await b2.add(ROOT, 'y', src(data)); for (const [n, x] of p.m) if (n[0] === 'p') await b2.hold(n);
  await a.forget(id); await a.tidy({ grace: 0 }); await a.sync();
  await b2.sync(); await a.sync(); assert.deepEqual(await a.read(again), data);
});

test('a held-back list is noticed', async () => {
  const p = memoryPlace('p'), a = await make({ places: [p], copies: 1 }); await a.add(ROOT, '1', src('1')); await a.sync(); const first = [...p.m.keys()].find((n) => n[0] === 'l'); await a.add(ROOT, '2', src('2')); await a.sync();
  p.m.delete(first); const b = await make({ dev: 'bbb', places: [p], copies: 1 }); assert.equal((await b.sync()).holes.length, 1);
});

test('a folder on disk keeps the vault over a restart', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ms-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const a = await make({ local: folderPlace(dir) }), data = random(1_200_000), id = await a.add(ROOT, 'x', src(data));
  const b = await make({ local: folderPlace(dir) }); assert.deepEqual(await b.read(id), data); await b.folder(ROOT, 'y');
  const c = await make({ local: folderPlace(dir) }); assert.equal(c.list().length, 2);
});

// Two tabs of the web app: each has its own worker with its own picture of the files, over one store.
test('a writer in a second window is noticed, and both are kept', async () => {
  const local = memoryPlace('local'), first = await openVault({ vk, dev: 'aaa', local });
  const id = await first.add(ROOT, 'note.txt', src('start'));
  const second = await (await openVault({ vk, dev: 'aaa', local })).load(), base = second.item(id).version;
  await first.writeIf(id, first.item(id).version, 'note (mine).txt', src('written in window one'));
  const r = await second.writeIf(id, base, 'note (mine).txt', src('written in window two'));
  assert.equal(r.kept, true);
  assert.equal(text(await second.read(id)), 'written in window one');
  assert.equal(text(await second.read(r.id)), 'written in window two');
  // And after a restart, with everything that both wrote.
  const after = await (await openVault({ vk, dev: 'aaa', local })).load();
  assert.deepEqual([text(await after.read(id)), text(await after.read(r.id))], ['written in window one', 'written in window two']);
});

test('what a second window saved is there when the first one opens the file', async () => {
  const local = memoryPlace('local'), heard = []; local.alone = (f) => f();
  const first = await openVault({ vk, dev: 'aaa', local }), id = await first.add(ROOT, 'note.txt', src('start'));
  const second = await openVault({ vk, dev: 'aaa', local, emit: (e) => heard.push(e) });
  await first.writeIf(id, first.item(id).version, 'note (mine).txt', src('the newer words'));
  await second.fresh();
  assert.equal(text(await second.read(id)), 'the newer words');
  assert.deepEqual(heard, [{ type: 'changed', heard: true }]);
  // So a save on top of it is one of the same file, and no second file is made.
  assert.equal((await second.writeIf(id, second.item(id).version, 'note (mine).txt', src('newer still'))).kept, false);
  // Nothing new says nothing, and only names that are not known yet are asked for.
  const asked = [], list = local.list.bind(local); local.list = (o) => { asked.push(o?.known?.size > 0); return list(o); };
  heard.length = 0; await second.fresh(); assert.deepEqual([heard, asked], [[], [true]]);
});

test('a window tells the others what it wrote, and they read it at once', async () => {
  const shared = memoryPlace('local'), ears = [], window = () => { const me = {}; ears.push(me); return { ...shared, tell: (names) => { for (const e of ears) if (e !== me) e.f?.(structuredClone(names)); }, hear: (f) => { me.f = f; } }; };
  const first = await openVault({ vk, dev: 'aaa', local: window() }), second = await openVault({ vk, dev: 'aaa', local: window() });
  const id = await first.add(ROOT, 'note.txt', src('start')); await second.done();
  assert.equal(text(await second.read(id)), 'start');
  await second.write(id, src('from the second')); await first.done();
  assert.equal(text(await first.read(id)), 'from the second');
});

test('two tabs over the store of the browser know of each other', async () => {
  const { tableParts } = await import('../src/platform/web.js'), tables = { parts: new Map(), app: new Map() };
  globalThis.IDBKeyRange ??= { bound: (from, to) => ({ from, to }) };
  const book = { get: async (s, k) => tables[s].get(k), set: async (s, k, v) => { tables[s].set(k, v); }, keys: async (s) => [...tables[s].keys()] };
  const first = await openVault({ vk, dev: 'aaa', local: tableParts(book, 'v1') }), heard = [];
  const second = await openVault({ vk, dev: 'aaa', local: tableParts(book, 'v1'), emit: (e) => heard.push(e) });
  const id = await first.add(ROOT, 'note.txt', src('told at once'));
  for (let i = 0; i < 100 && !second.item(id); i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(text(await second.read(id)), 'told at once');
  assert.deepEqual(heard, [{ type: 'changed', heard: true }]);
  // Somebody who missed it finds it when a file is opened.
  const third = await openVault({ vk, dev: 'aaa', local: { ...tableParts(book, 'v1'), hear: undefined } });
  await first.writeIf(id, first.item(id).version, 'x.txt', src('found later')); assert.equal(text(await third.read(id)), 'told at once');
  await third.fresh(); assert.equal(text(await third.read(id)), 'found later');
});

test('two windows saving at the same moment take turns', async () => {
  const local = memoryPlace('local'); let line = Promise.resolve();
  local.alone = (f) => { const r = line.then(f); line = r.catch(() => {}); return r; };
  const first = await openVault({ vk, dev: 'aaa', local }), id = await first.add(ROOT, 'note.txt', src('start'));
  const second = await (await openVault({ vk, dev: 'aaa', local })).load(), base = second.item(id).version;
  const both = await Promise.all([first.writeIf(id, base, 'note (mine).txt', src('one')), second.writeIf(id, base, 'note (mine).txt', src('two'))]);
  assert.deepEqual(both.map((r) => r.kept).sort(), [false, true]);
});

test('a sync sends what another window wrote into the same store', async () => {
  const local = memoryPlace('local'), p = memoryPlace('p'), first = await openVault({ vk, dev: 'aaa', local });
  const second = await openVault({ vk, dev: 'aaa', local, places: [p], copies: 1 });
  const id = await first.add(ROOT, 'note.txt', src('only the first window knows this'));
  assert.deepEqual((await second.sync()).errors, []);
  const other = await openVault({ vk, dev: 'bbb', local: memoryPlace('other'), places: [p], copies: 1 });
  await other.sync();
  assert.equal(text(await other.read(id)), 'only the first window knows this');
});
