// Very many files at once: fast however many are there already, one bad one is no reason to stop, a lock or a closed app
// does not end it, and picking the same again makes no second copies.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStorage } from '../src/storage.js';
import { nodePlatform } from '../src/platform/node.js';
import { look } from '../src/platform/web.js';
import { lookPicked } from '../src/platform/phone.js';
import { createTree, ROOT } from '../src/tree.js';

const tmp = (n) => mkdtempSync(join(tmpdir(), `ms-${n}-`)), PW = 'purple otters dance 41', cost = { ops: 2, mem: 64 << 20 };
const secret = { put: async (t) => Buffer.from(t).toString('base64'), get: async (t) => Buffer.from(t, 'base64').toString() }, open = [];
test.afterEach(async () => { for (const x of open.splice(0)) await x.close(); });
async function app(dir = tmp('many'), more = {}) { const s = await createStorage({ ...nodePlatform({ dir, secret, name: 'Test' }), ...more }, { cost, emit: () => {} }); open.push(s); return Object.assign(s, { dir, ended: async (id) => { for (;;) { const w = (await s.call('work')).find((x) => (id ? x.id === id : x.kind === 'in')); if (w?.ended) return w; await new Promise((ok) => setTimeout(ok, 15)); } } }); }
const begin = async (...o) => { const a = await app(...o); await a.call('create', { email: 'a@b.co', password: PW, host: { kind: 'device' } }); return a; };
const until = async (f) => { for (let i = 0; i < 600; i++) { const v = await f(); if (v) return v; await new Promise((ok) => setTimeout(ok, 10)); } throw new Error('It did not come.'); };

test('a tree that takes in one item after another looks the same as one that is worked out at once', () => {
  let seed = 7; const any = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 60; round++) {
    const ops = [], grown = createTree('a'), ids = [ROOT]; const set = (n, f, x) => { const o = { o: 'set', n, f, x, t: grown.tick() }; ops.push(o); grown.apply(o); };
    for (let i = 0; i < 40; i++) {
      const what = any(10), id = `n${round}-${String(any(1e6)).padStart(6, '0')}-${i}`;
      if (what < 7) { const kind = any(3) ? 'file' : 'folder', late = any(6) === 0; if (!late) set(id, 'kind', kind); set(id, 'name', ['a.txt', 'A.txt', 'b', 'a (2).txt', `x${i}`][any(5)]); if (any(3)) set(id, 'parent', any(8) ? ids[any(ids.length)] : `n${round}-not-there`); if (late) { grown.list(); set(id, 'kind', kind); } ids.push(id); }
      else if (what === 7) set(ids[any(ids.length)], 'name', `new ${any(4)}`); else if (what === 8) set(ids[any(ids.length)], 'parent', ids[any(ids.length)]); else { const o = { o: 'forget', n: ids[any(ids.length)], t: grown.tick() }; if (o.n !== ROOT) { ops.push(o); grown.apply(o); } }
      if (any(2)) grown.list(ids[any(ids.length)]);
    }
    const whole = createTree('a'); for (const o of ops) whole.apply(o);
    for (const id of ids) { assert.deepEqual(grown.list(id).map((x) => [x.id, x.name, x.parent]), whole.list(id).map((x) => [x.id, x.name, x.parent]), `round ${round}`); for (const x of whole.list(id)) assert.equal(grown.named(id, x.name)?.id, x.id); }
  }
});

test('twice as many files take about twice as long, not four times', async () => {
  const time = async (n) => { const t = createTree('a'), at = process.hrtime.bigint(); for (let i = 0; i < n; i++) { const id = `f${String(i).padStart(7, '0')}`; for (const [f, x] of [['kind', 'file'], ['name', `IMG_${i}.jpg`]]) t.apply({ o: 'set', n: id, f, x, t: t.tick() }); assert.equal(t.named(ROOT, `IMG_${i}.jpg`).id, id); } return Number(process.hrtime.bigint() - at) / 1e6; };
  await time(500); const few = await time(4000), many = await time(16000); assert.ok(many < few * 10 + 200, `${few} ms, then ${many} ms`);
});

test('one file that cannot be read is named, and the others go in', async () => {
  const a = await begin(undefined, { look }), file = (name, text, bad) => ({ path: name, file: bad ? { size: 4, lastModified: 1, slice: () => ({ arrayBuffer: async () => { throw new Error('The photo is not on this phone.'); } }) } : new File([text], name) });
  const r = await a.call('bring', { from: { files: [file('1.jpg', 'one'), file('2.jpg', '', true), file('3.jpg', 'three')] } }), w = await a.ended(r.work);
  assert.equal(w.state, 'done'); assert.deepEqual(w.more.names, [{ name: '2.jpg', why: 'The photo is not on this phone.' }]); assert.deepEqual((await a.call('list')).items.map((x) => x.name), ['1.jpg', '3.jpg']); assert.deepEqual(w.items, { done: 3, total: 3 });
  const s = await a.ended((await a.call('bring', { from: { files: [file('4.jpg', '', true)] } })).work); assert.equal(s.state, 'failed'); assert.match(s.error, /4\.jpg could not be read/);
});

test('a file or a folder of the computer that cannot be read does not stop the rest', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async () => {
  const a = await begin(), src = tmp('src'); mkdirSync(join(src, 'Box/shut'), { recursive: true }); writeFileSync(join(src, 'Box/a.txt'), 'a'); writeFileSync(join(src, 'Box/b.txt'), 'b'); chmodSync(join(src, 'Box/b.txt'), 0); chmodSync(join(src, 'Box/shut'), 0);
  const w = await a.ended((await a.call('bring', { from: { paths: [join(src, 'Box'), join(src, 'gone.txt')] } })).work); chmodSync(join(src, 'Box/shut'), 0o700); assert.equal(w.state, 'done'); assert.equal(w.more.bad, 3);
});

test('picked a second time, what is here already is left as it is', async () => {
  const a = await begin(undefined, { look }), pick = (o) => Object.entries(o).map(([path, text]) => ({ path, file: new File([text], path) })); await a.ended((await a.call('bring', { from: { files: pick({ 'a.txt': 'aaa', 'b.txt': 'bbb' }) } })).work);
  assert.deepEqual(await a.call('clashes', { parent: 'root', names: ['a.txt', 'b.txt', 'c.txt'], sizes: [3, 9, 1] }), ['b.txt']);
  const w = await a.ended((await a.call('bring', { from: { files: pick({ 'a.txt': 'aaa', 'b.txt': 'BBB', 'c.txt': 'c' }) } })).work); assert.equal(w.more.same, 1);
  assert.deepEqual((await a.call('list')).items.map((x) => [x.name, x.versions]), [['a.txt', 1], ['b.txt', 2], ['c.txt', 1]]);
});

/** Files that come one at a time, so a test can stop between two of them. */
const slowly = (go) => ({ files = [], paths }) => { if (paths) return { files: paths.length, folders: 0, bytes: paths.length, title: 'many', entries: (async function* () { for (const p of paths) { await go(p); yield { kind: 'file', path: [p], mtime: 1, source: { size: 1, read: async () => new Uint8Array([p.charCodeAt(0)]) } }; } })() }; return look({ files }); };
test('a lock in the middle only pauses it, and after a closed app it goes on', async () => {
  let gate = Promise.resolve(), free = () => {}; const shut = () => { gate = new Promise((ok) => { free = ok; }); }, l = slowly((p) => (p === 'c' ? gate : undefined)), paths = ['a', 'b', 'c', 'd'];
  const a = await begin(undefined, { look: l }); shut(); await a.call('bring', { from: { paths } }); await until(async () => (await a.call('list')).items.length === 2);
  const locked = a.call('lock'); free(); await locked; await a.call('unlock', { password: PW }); await until(async () => (await a.call('list')).items.length === 4); assert.ok((await a.call('list')).items.every((x) => x.versions === 1));
  shut(); await a.call('bring', { from: { paths: ['c', 'e', 'f'] } }); const closed = a.close(); free(); await closed;
  const b = await app(a.dir, { look: l }); await until(async () => (await b.call('list')).items.length === 6); assert.ok((await b.call('list')).items.every((x) => x.versions === 1)); await b.ended(); await b.close();
  const c = await app(a.dir, { look: l }); assert.deepEqual((await c.call('work')).filter((w) => w.kind === 'in'), []); // it ended, so nothing begins anew
});
test('closing waits for the note of what is going in, also when it cannot be written at first', async () => {
  const slow = { puts: 0, get: secret.get, put: async (v) => { await new Promise((ok) => setTimeout(ok, 120)); if (++slow.puts === 2) throw new Error('held by another program'); return secret.put(v); } };
  const l = slowly(() => new Promise(() => {})), dir = tmp('slow'), a = await createStorage({ ...nodePlatform({ dir, secret: slow, name: 'T' }), look: l }, { cost }); open.push(a);
  await a.call('create', { email: 'a@b.co', password: PW, host: { kind: 'device' } }); slow.puts = 1; await a.call('bring', { from: { paths: ['a', 'b'] } }); await a.close(); assert.ok(slow.puts >= 3);
  const b = await app(dir, { look: slowly(() => undefined) }); await until(async () => (await b.call('list')).items.length === 2); await b.ended();
});
test('what only the closed app could read is told, with how far it came, and never again once it was seen', async () => {
  let gate = new Promise(() => {}); const a = await begin(undefined, { look: () => ({ files: 300, folders: 0, bytes: 300, title: '300 files', entries: (async function* () { for (let i = 0; i < 300; i++) { if (i === 60) await gate; yield { kind: 'file', path: [`${i}.jpg`], mtime: 1, source: { size: 1, read: async () => new Uint8Array([1]) } }; } })() }) });
  void a.call('bring', { from: { files: [] } }); await until(async () => (await a.call('list')).items.length === 60); await new Promise((ok) => setTimeout(ok, 80)); // and then the phone ends it
  const b = await app(a.dir, { look }), s = await until(async () => { const x = await b.call('state'); return x.cut && x; }); assert.deepEqual(s.cut, [{ title: '300 files', files: 300, done: 50 }]); await b.call('bring.seen'); assert.equal((await b.call('state')).cut, undefined);
});

test('nothing is called copied before a place has said so, and the marks follow what it says', async () => {
  const dir = tmp('place'), news = []; const a = await createStorage(nodePlatform({ dir: tmp('a'), secret, name: 'T' }), { cost, emit: (n) => news.push(n) }); open.push(a);
  await a.call('create', { email: 'a@b.co', password: PW, host: { kind: 'device' } }); await a.call('write', { parent: 'root', name: 'x.txt', bytes: new Uint8Array([1, 2]) });
  await a.call('place.folder', { dir }); let s = await a.call('state'); assert.equal(s.sync.told, false); assert.equal(s.sync.open, 1); assert.equal((await a.call('list')).items[0].safe, undefined);
  await a.call('sync'); s = await a.call('state'); assert.equal(s.sync.told, true); assert.equal(s.sync.open, 0); assert.equal((await a.call('list')).items[0].safe, 1);
  // A new file is open until it was sent, and the screens hear of it once it was.
  await a.call('write', { parent: 'root', name: 'y.txt', bytes: new Uint8Array([3, 4]) }); assert.equal((await a.call('state')).sync.open, 1); news.length = 0; await a.call('sync'); await until(() => news.includes('files')); assert.equal((await a.call('list')).items.find((x) => x.name === 'y.txt').safe, 1);
});

test('photos picked on a phone come one by one, two are made ready ahead, and one that fails is only named', async () => {
  const asked = [], photos = { a: 'first', b: 'second', c: null, d: 'first' }; let open = 0, most = 0;
  const ask = async (op, o) => { asked.push(`${op} ${o.id ?? o.ids}`); if (op === 'pick.open') { if (!photos[o.id]) throw new Error('This photo is only in iCloud, and there is no internet.'); most = Math.max(most, ++open); return { size: photos[o.id].length, mtime: 5 }; } if (op === 'pick.read') return new TextEncoder().encode(photos[o.id]).slice(o.from, o.to).buffer; if (op === 'pick.close') open--; return {}; };
  const picked = lookPicked(ask), a = await begin(undefined, { look: (from) => picked(from.picked) }), list = [['a', 'IMG_1.HEIC'], ['b', 'IMG_1.HEIC'], ['c', 'IMG_3.HEIC'], ['d', 'IMG_4.HEIC']].map(([id, name]) => ({ id, name, path: [] }));
  const r = await a.call('bring', { clash: 'apart', from: { picked: list } }), w = await a.ended(r.work); assert.equal(r.count, 4); assert.equal(w.state, 'done'); assert.deepEqual(w.more.names, [{ name: 'IMG_3.HEIC', why: 'This photo is only in iCloud, and there is no internet.' }]);
  assert.deepEqual((await a.call('list')).items.map((x) => [x.name, x.versions, x.mtime]), [['IMG_1.HEIC', 1, 5], ['IMG_1 (2).HEIC', 1, 5], ['IMG_4.HEIC', 1, 5]]); assert.ok(most <= 3); assert.equal(open, 0); await until(() => asked.at(-1) === 'pick.done a,b,c,d');
  // The same ones again: nothing new, also for the two that share a name.
  const s = await a.ended((await a.call('bring', { clash: 'apart', from: { picked: list.slice(0, 2) } })).work); assert.equal(s.more.same, 2); assert.equal((await a.call('list')).items.length, 3);
});
