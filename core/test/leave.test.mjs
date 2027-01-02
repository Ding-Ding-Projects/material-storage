// The dots beside files and folders, what many files say together, and the question whether the app can go from this device.
// The last one has to be true: the test deletes everything here and opens it on an empty device with the recovery key alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bytesSource, memoryPlace, newVaultKey, openVault, ROOT, utf8 } from '../src/index.js';
import { dotOf, dotOfAll } from '../src/dot.js';
import { PlaceError } from '../src/places/memory.js';
import { nodePlatform } from '../src/platform/node.js';
import { random } from '../src/sodium.js';
import { createStorage } from '../src/storage.js';
import { githubStandIn } from './github-stand-in.mjs';
import { googleStandIn } from './google-stand-in.mjs';
import { registryStandIn } from './registry-stand-in.mjs';

const MB = 1 << 20, PW = 'purple otters dance 41', cost = { ops: 2, mem: 64 << 20 }, secret = { put: async (t) => Buffer.from(t).toString('base64'), get: async (t) => Buffer.from(t, 'base64').toString() }, wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const open = []; test.afterEach(async () => { for (const x of open.splice(0).reverse()) await x.close?.(); });
const tmp = () => { const dir = mkdtempSync(join(tmpdir(), 'ms-leave-')); return dir; };
async function app({ dir = tmp(), config = {}, more = {}, patience } = {}) { const news = [], s = await createStorage(Object.assign(nodePlatform({ dir, secret, name: 'Phone', config }), more), { cost, patience, emit: (n, v) => news.push([n, v]) }); open.push(s); return Object.assign(s, { dir, news, dots: () => news.filter(([n]) => n === 'dots').map(([, v]) => v), why: async (o) => (await s.call('leave', o)).why.map((w) => w.code) }); }
const begin = async (o) => { const a = await app(o), { sheet } = await a.call('create', { email: 'a@b.co', password: PW, host: { kind: 'device' } }); return Object.assign(a, { sheet }); };
const docker = async () => { const d = await registryStandIn(); open.push(d); return { ...d, config: { docker: { registry: d.base, hub: d.base, gap: 0 } }, place: { user: 'sam', token: 'a token' } }; };

test('a dot has four states, and each comes from the one true word of the engine', () => {
  const of = (o) => dotOf({ at: [], ...o });
  assert.equal(of({ s: 'safe', done: true }), 'up'); assert.equal(of({ s: 'spread', done: true }), 'up'); assert.equal(of({ s: 'safe', done: false }), 'not', 'fewer copies than were asked for'); for (const s of ['safe', 'spread']) assert.equal(of({ s, done: true, short: true }), 'not', 'the same when the next copy cannot be made'); assert.equal(of({ s: 'safe', done: false, next: { place: 'q' } }), 'go');
  assert.equal(of({ s: 'send' }), 'go'); assert.equal(of({ s: 'list' }), 'go'); assert.equal(of({ s: 'list', idle: true }), 'not'); for (const s of ['here', 'wait', 'part']) assert.equal(of({ s }), 'not'); assert.equal(of({ s: 'fail' }), 'bad'); assert.equal(of({ s: 'check' }), 'check'); assert.equal(dotOf(null), undefined);
  const f = (o) => dotOfAll({ files: 9, up: 0, go: 0, not: 0, bad: 0, unknown: 0, ...o }); assert.equal(f({ up: 8, bad: 1, go: 3 }), 'bad'); assert.equal(f({ up: 5, go: 1, not: 3 }), 'go'); assert.equal(f({ up: 8, not: 1 }), 'not'); assert.equal(f({ up: 8, unknown: 1 }), 'check'); assert.equal(f({ up: 9 }), 'up'); assert.equal(dotOfAll({ files: 0 }), undefined);
});

test('the circle is the share of bytes that the places accepted: it only grows, over all the copies, and ends before the word safe', async () => {
  const p = memoryPlace('p'), q = memoryPlace('q'), v = await openVault({ vk: newVaultKey(), dev: 'aaa', local: memoryPlace('local'), places: [p, q], copies: 2 }), id = await v.add(ROOT, 'big.bin', bytesSource(random(40 * MB))), small = await v.add(ROOT, 'small.txt', bytesSource(utf8('hello'))), seen = [];
  for (const x of [p, q]) { const put = x.put.bind(x); x.put = async (n, b) => { seen.push({ kind: n[0], s: v.stand(id), small: v.stand(small), there: [...p.m.entries(), ...q.m.entries()].filter(([k]) => k[0] === 'p').reduce((k, [, y]) => k + y.length, 0) }); return put(n, b); }; }
  assert.equal(v.stand(id).share, 0); assert.equal(v.stand(small).share, undefined, 'one part says nothing until it is there'); await v.sync();
  const shares = seen.map((x) => (x.s.next ?? x.s).share ?? x.s.share); for (let i = 1; i < shares.length; i++) assert.ok(shares[i] >= shares[i - 1], `${shares}`); assert.equal(shares[0], 0); assert.ok(new Set(shares).size > 3);
  const packs = [...p.m.entries()].filter(([k]) => k[0] === 'p'), total = packs.reduce((n, [, b]) => n + b.length, 0) * 2; for (const x of seen.filter((y) => y.kind === 'p')) assert.ok(Math.abs(((x.s.next ?? x.s).share ?? 0) - x.there / total) < 0.02, 'the same number as the bytes at the places');
  const lists = seen.filter((x) => x.kind === 'l'); assert.equal(lists[0].s.s, 'list'); assert.equal(lists[0].s.share, 1); assert.equal(dotOf(lists[0].s), 'go', 'full, and still not safe'); assert.equal(dotOf(v.stand(id)), 'up'); assert.equal(v.stand(id).sent, 40 * MB);
});

test('a list that waits with nobody sending is not on its way', async () => {
  const p = memoryPlace('p'), put = p.put; p.put = async (n, b) => { if (n[0] === 'l') throw new PlaceError('GitHub could not be reached. Check the connection.', { again: true }); return put.call(p, n, b); };
  const v = await openVault({ vk: newVaultKey(), dev: 'aaa', local: memoryPlace('local'), places: [p], copies: 1 }), id = await v.add(ROOT, 'a.bin', bytesSource(random(MB))); await v.sync(); assert.equal(v.stand(id).s, 'list'); assert.equal(dotOf(v.stand(id)), 'not'); p.put = put; await v.sync(); assert.equal(dotOf(v.stand(id)), 'up');
});

test('only the dots that changed are told, a few times a second at most, folders deep down included', async () => {
  const d = await docker(), a = await begin({ config: d.config }), { id: out } = await a.call('folder', { name: 'Trip' }), { id: deep } = await a.call('folder', { parent: out, name: 'Day 1' }), { id: other } = await a.call('folder', { name: 'Empty' });
  const { id: one } = await a.call('write', { parent: deep, name: 'one.txt', text: 'x' }); await wait(400); let l = (await a.call('list')).items; const at = (id) => l.find((x) => x.id === id).stand;
  assert.deepEqual([at(out).dot, at(out).not, at(out).up, at(other).dot], ['not', 1, 0, undefined]); await a.call('place.docker', d.place); await a.call('sync'); await wait(700);
  l = (await a.call('list')).items; assert.deepEqual([at(out).dot, at(out).up, at(out).not, at(out).share], ['up', 1, 0, 1]);
  const before = a.dots().length, { id: two } = await a.call('write', { name: 'two.bin', bytes: random(20 * MB) }); await a.call('sync'); await wait(700); const told = a.dots().slice(before), ids = new Set(told.flatMap((x) => x.items?.map(([id]) => id) ?? [])); assert.ok(!told.some((x) => x.all), JSON.stringify(told).slice(0, 900)); assert.deepEqual([...ids], [two], 'nothing is said about a file or folder that stayed as it was'); assert.equal(told.at(-1).items.at(-1)[1].dot, 'up');
  await a.call('write', { id: one, text: 'changed' }); await wait(700); await a.call('sync'); await wait(700); const last = a.dots().slice(before + told.length).flatMap((x) => x.items.map(([id]) => id)); for (const id of [one, deep, out]) assert.ok(last.includes(id)); assert.ok(!last.includes(two));
  const ticks = a.dots().map((x) => x.t); assert.deepEqual(ticks, [...ticks].sort((x, y) => x - y)); assert.ok((await a.call('everything')).items.every((x) => x.id === other || x.stand.dot === 'up'), 'the search has them too');
});

test('thousands of files deep down: the folder states cost one short walk, and a second look costs next to nothing', async (t) => {
  const a = await begin(), v = a.vault, ids = []; for (let i = 0; i < 6000; i++) ids.push(await v.add(ROOT, `${i}.txt`, bytesSource(utf8(`${i % 50}`)), { more: true })); let at = ROOT; for (let i = 0; i < 5; i++) at = await v.folder(at, `Level ${i}`); for (const n of ids) v.tree.apply({ o: 'set', n, f: 'parent', x: at, t: v.tree.tick() });
  let t0 = performance.now(); const [top] = (await a.call('list')).items, first = performance.now() - t0; assert.deepEqual([top.stand.dot, top.stand.files, top.stand.not], ['not', 6000, 6000]); t0 = performance.now(); await a.call('list'); const again = performance.now() - t0; t.diagnostic(`first ${Math.round(first)} ms, again ${Math.round(again)} ms`); assert.ok(first < 3000); assert.ok(again < 100);
});

test('many picked ones together: each file once, sizes, kinds, dates and how many are complete at each place', async () => {
  const d = await docker(), a = await begin({ config: d.config }), { id: f } = await a.call('folder', { name: 'Trip' }), { id: x } = await a.call('write', { parent: f, name: 'a.JPG', text: 'aaaa' }), { id: y } = await a.call('write', { name: 'b.pdf', text: 'bb' }); await a.call('write', { id: y, text: 'bbb' });
  let t = await a.call('about', { ids: [f, x, y] }); assert.deepEqual([t.files, t.folders, t.size, t.versions, t.kinds], [2, 1, 7, 3, { jpg: 1, pdf: 1 }]); assert.deepEqual([t.stand.dot, t.stand.not, t.stand.kept], ['not', 2, {}]); assert.ok(t.newest >= t.oldest && t.oldest > 0);
  await a.call('place.docker', d.place); await a.call('sync'); t = await a.call('about', { ids: [f, y] }); const [place] = (await a.call('state')).places; assert.deepEqual([t.stand.dot, t.stand.up, t.stand.kept], ['up', 2, { [place.id]: 2 }]);
});

test('can the app go? No, and exactly what is missing, until nothing is', async () => {
  const d = await docker(), a = await begin({ config: d.config }); await a.call('write', { name: 'a.txt', text: 'hello' });
  assert.deepEqual(await a.why(), ['place', 'key']); await a.call('place.folder', { dir: tmp() }); await a.call('sync'); assert.deepEqual(await a.why(), ['inside', 'key'], 'a folder on this device goes with it');
  await a.call('copies', { n: 1 }); await a.call('place.docker', d.place); for (const p of (await a.call('state')).places) if (p.kind === 'folder') await a.call('place.remove', { id: p.id, now: true }); await a.call('sync'); assert.deepEqual(await a.why(), ['key'], 'nobody knows whether the key is still there');
  await a.call('key.have', { yes: true }); let r = await a.call('leave'); assert.equal(r.yes, true); assert.deepEqual([r.way.by, r.way.sign, r.key.how, r.files], ['key', r.places, 'said', 1]);
  await a.call('key.have', { yes: false }); assert.deepEqual(await a.why(), ['key']);
  const wrong = `${a.sheet.slice(0, -4)}${a.sheet.endsWith('AAAA') ? 'BBBB' : 'AAAA'}`; await assert.rejects(a.call('key.check', { sheet: wrong }), { code: 'wrong' }); assert.deepEqual(await a.why(), ['key']); await a.call('key.check', { sheet: a.sheet.toLowerCase() }); r = await a.call('leave'); assert.deepEqual([r.yes, r.key.how, (await a.call('state')).key.how], [true, 'typed', 'typed']);
  assert.ok(!JSON.stringify([a.me.data, a.me.record]).includes(a.sheet), 'the key itself is not kept');
  // Something new that did not go out yet, also while the place does not answer.
  const p = a.vault.places[0], put = p.put, list = p.list; p.put = async () => { throw new PlaceError('The disk is full.', { full: true }); }; await a.call('write', { name: 'b.txt', text: 'more' }); await a.call('sync'); assert.deepEqual(await a.why(), ['failed', 'answer']); p.put = put; await a.call('sync'); assert.equal((await a.call('leave')).yes, true);
  p.list = async () => { throw new PlaceError('GitHub could not be reached. Check the connection.', { again: true, code: 'reach' }); }; assert.ok((await a.why()).includes('answer')); p.list = list; assert.equal((await a.call('leave')).yes, true);
  // A file in the bin and an older version count as well: they would be gone for good.
  const w = p.writeRecord; p.writeRecord = async () => { throw new PlaceError('No.', {}); }; await a.call('settings', { theme: 'dark' }); assert.deepEqual(await a.why(), ['record'], 'the copy of the account there is an older one'); p.writeRecord = w; assert.equal((await a.call('leave')).yes, true);
});

test('another recovery key, for who lost the old one: what was said about the old one no longer counts', async () => {
  const d = await docker(), a = await begin({ config: d.config }); await a.call('write', { name: 'a.txt', text: 'hello' }); await a.call('place.docker', d.place); await a.call('sync'); await a.call('key.check', { sheet: a.sheet });
  await assert.rejects(a.call('key.new', { password: 'not it at all' }), { code: 'wrong' }); const { sheet } = await a.call('key.new', { password: PW }); assert.notEqual(sheet, a.sheet); assert.equal((await a.call('state')).key, null); await a.call('sync'); assert.deepEqual(await a.why(), ['key']);
  await assert.rejects(a.call('key.check', { sheet: a.sheet }), { code: 'wrong' }); await a.call('key.check', { sheet }); assert.equal((await a.call('leave')).yes, true); await a.call('lock'); await a.call('unlock', { password: PW });
  const b = await app({ config: d.config }), from = (s) => b.call('fromPlace', { place: { kind: 'dockerhub', ...d.place }, email: 'a@b.co', sheet: s, password: 'another long one 7' }); await assert.rejects(from(a.sheet)); await from(sheet); assert.equal((await b.call('state')).key.how, 'typed');
});

test('with an account at a host nobody needs the recovery key, and a host that is gone is named', async () => {
  const g = await googleStandIn(), d = await docker(); open.push(g); const a = await app({ config: { ...g.config, ...d.config } }); await a.call('create', { email: g.email, password: PW, host: { kind: 'firebase' } }); await a.call('write', { name: 'a.txt', text: 'hello' }); await a.call('place.docker', d.place); await a.call('sync');
  let r = await a.call('leave'); assert.deepEqual([r.yes, r.way.by, r.way.email, r.way.password, r.way.sign], [true, 'host', g.email, true, []]); const load = a.me.host.load; a.me.host.load = async () => { throw new Error('away'); }; assert.deepEqual(await a.why(), ['host']);
  // The recovery key is then the other way in.
  await a.call('key.have', { yes: true }).catch(() => {}); a.me.host.load = load; await a.call('key.have', { yes: true }); await a.call('sync'); a.me.host.load = async () => { throw new Error('away'); }; r = await a.call('leave'); assert.deepEqual([r.yes, r.way.by], [true, 'key']); a.me.host.load = load;
});

test('the app said yes, so everything here is thrown away, and an empty device opens all of it with the recovery key alone', async () => {
  const d = await docker(), a = await begin({ config: d.config }), big = random(40 * MB), { id: f } = await a.call('folder', { name: 'Holidays' }), { id: deep } = await a.call('folder', { parent: f, name: 'Day 1' });
  await a.call('place.docker', d.place); await a.call('write', { parent: deep, name: 'film.bin', bytes: big }); const { id: note } = await a.call('write', { parent: f, name: 'note.txt', text: 'first' }); await a.call('write', { id: note, text: 'second' }); await a.call('write', { name: 'none.txt', text: '' }); const { id: old } = await a.call('write', { name: 'old.txt', text: 'in the bin' }); await a.call('trash', { ids: [old] }); await a.call('settings', { theme: 'dark' });
  assert.equal((await a.call('leave')).yes, false); await a.call('sync'); await a.call('key.check', { sheet: a.sheet });
  // A file that Make room took off this device is still safe, and the answer stays yes.
  const { freed } = await a.call('makeRoom', { keep: 0 }); assert.ok(freed > 30 * MB); const film = a.vault.find('Holidays/Day 1/film.bin') ?? a.vault.list(deep)[0].id, x = await a.call('item', { id: film }); assert.deepEqual([x.here, x.stand.dot, x.where.here], [false, 'up', 0]);
  const r = await a.call('leave'); assert.deepEqual([r.yes, r.why, r.files], [true, [], 3]); assert.equal(r.way.sign.length, 1); await a.close(); rmSync(a.dir, { recursive: true, force: true });

  const b = await app({ config: d.config }); assert.equal((await b.call('state')).signedIn, false); await b.call('fromPlace', { place: { kind: 'dockerhub', ...d.place }, email: 'new@b.co', sheet: a.sheet, password: 'a whole new one 77' }); await b.call('sync');
  const tree = b.vault, text = async (id, version) => Buffer.from(await b.call('read', { id, version })).toString(), root = (await b.call('list')).items.map((i) => i.name).sort(); assert.deepEqual(root, ['Holidays', 'none.txt']);
  assert.deepEqual(Buffer.from(await b.call('read', { id: tree.list(deep)[0].id })), Buffer.from(big)); assert.equal(await text(note), 'second'); const h = (await b.call('item', { id: note })).history; assert.equal(h.length, 2); assert.equal(await text(note, h.find((v) => !v.now).id), 'first', 'the older version too');
  assert.deepEqual((await b.call('bin')).map((i) => i.name), ['old.txt']); assert.equal(await text(old), 'in the bin'); const s = await b.call('state'); assert.equal(s.settings.theme, 'dark'); assert.equal(s.key.how, 'typed'); assert.equal((await b.call('leave')).yes, true);
});

test('one copy of the two that were asked for is amber, whatever is the matter with the second place', async () => {
  for (const [what, more] of [['full', { full: true }], ['signed out', { signIn: true }], ['away', { again: true, code: 'reach' }]]) {
    const p = memoryPlace('p'), q = memoryPlace('q'), v = await openVault({ vk: newVaultKey(), dev: 'aaa', local: memoryPlace('local'), places: [p, q], copies: 2 }), { put, list } = q, id = await v.add(ROOT, 'a.bin', bytesSource(random(MB)));
    q.put = async () => { throw new PlaceError('No.', more); }; if (!more.full) q.list = async () => { throw new PlaceError('No.', more); };
    await v.sync(); const s = v.stand(id); assert.deepEqual([s.s, s.at, s.copies, s.short, dotOf(s)], ['safe', ['p'], 1, true, 'not'], what); q.put = put; q.list = list; await v.sync(); assert.equal(dotOf(v.stand(id)), 'up', what);
  }
  const p = memoryPlace('p'), v = await openVault({ vk: newVaultKey(), dev: 'aaa', local: memoryPlace('local'), places: [p], copies: 2 }), id = await v.add(ROOT, 'a.txt', bytesSource(utf8('x'))); await v.sync(); assert.equal(dotOf(v.stand(id)), 'up', 'with one place there is no second one to wait for');
});

test('a place that says nothing is never called safe: what was known before the question does not count', async () => {
  const d = await docker(), a = await begin({ config: d.config, patience: 600 }); await a.call('copies', { n: 1 }); await a.call('write', { name: 'a.txt', text: 'hello' }); await a.call('place.docker', d.place); await a.call('sync'); await a.call('key.have', { yes: true }); await a.call('sync'); assert.equal((await a.call('leave')).yes, true);
  // Everything there is gone, and the place takes every question without a word.
  d.tags.clear(); d.blobs.clear(); d.is.silent = /./; const t0 = Date.now(); let r = await a.call('leave'); assert.ok(Date.now() - t0 < 5000); assert.equal(r.yes, false); assert.deepEqual(r.why, [{ code: 'answer', places: [a.vault.places[0].id] }]); assert.deepEqual(r.places, []);
  // Asked again while that round still waits.
  assert.deepEqual(await a.why(), ['answer']); assert.deepEqual(await a.why({ fresh: false }), ['answer'], 'and what was seen before it does not count after the key was asked about either');
});

test('only the list of what is there never comes: the same answer, and yes again once it does', async () => {
  const d = await docker(), a = await begin({ config: d.config, patience: 600 }); await a.call('write', { name: 'a.txt', text: 'hello' }); await a.call('place.docker', d.place); await a.call('sync'); await a.call('key.have', { yes: true }); await a.call('sync');
  const p = a.vault.places[0], list = p.list; let go; const held = new Promise((ok) => { go = ok; }); open.push({ close: go }); p.list = async (o) => { await held; return list.call(p, o); };
  assert.deepEqual(await a.why(), ['answer']); p.list = list; go(); assert.equal((await a.call('leave')).yes, true);
});

test('a round that began before the question proves nothing, so the place is asked once more', async () => {
  const d = await docker(), a = await begin({ config: d.config, patience: 4000 }); await a.call('write', { name: 'a.txt', text: 'hello' }); await a.call('place.docker', d.place); await a.call('sync'); await a.call('key.have', { yes: true }); await a.call('sync');
  // The place has given its list to a round that is not over yet. Then it loses everything, and says nothing more.
  const p = a.vault.places[0], list = p.list; let first = true, seen, go; const told = new Promise((ok) => { seen = ok; }), held = new Promise((ok) => { go = ok; }); open.push({ close: () => go() });
  p.list = async (o) => { if (!first) return new Promise((_, no) => { o.signal.addEventListener('abort', () => no(o.signal.reason)); }); first = false; const l = await list.call(p, o); seen(); await held; return l; }; void a.call('sync').catch(() => {}); await told; const q = a.call('leave'); go(); const r = await q; assert.deepEqual([r.yes, r.why.map((w) => w.code)], [false, ['answer']]);
});

test('the copy of the account is read back from the place: one that is gone is written again, and without it the answer is no', async () => {
  const d = await docker(), a = await begin({ config: d.config }); await a.call('write', { name: 'a.txt', text: 'hello' }); await a.call('place.docker', d.place); await a.call('sync'); await a.call('key.have', { yes: true }); await a.call('sync'); assert.equal((await a.call('leave')).yes, true);
  const drop = () => { for (const k of [...d.tags.keys()]) if (k.startsWith('record-')) d.tags.delete(k); }, there = () => [...d.tags.keys()].some((k) => k.startsWith('record-')); drop(); assert.equal((await a.call('leave')).yes, true); assert.ok(there(), 'it lies there again');
  const p = a.vault.places[0], w = p.writeRecord; drop(); p.writeRecord = async () => {}; assert.deepEqual(await a.why(), ['record'], 'a place that only says it took it'); p.writeRecord = w; assert.equal((await a.call('leave')).yes, true);
});

/** A phone that says yes to everything and keeps one key. */
const guard = () => { let key = 0; return { on: async () => ({ yes: true, bound: true }), ask: async () => ({ yes: true }), seal: async ({ text }) => { key ||= 1; return Buffer.from(text).toString('base64'); }, open: async ({ box }) => ({ yes: true, text: Buffer.from(box, 'base64').toString() }), drop: async () => { key = 0; } }; };
/** Signs in, or makes the account, with a place of its own for it. */
const made = async (a, email) => { await a.call('create', { email, password: PW, host: { kind: 'device' } }); };
const secure = async (a, d) => { await a.call('place.docker', d.place); await a.call('sync'); await a.call('key.have', { yes: true }); await a.call('sync'); };

test('another account on this phone with files that are nowhere else: no, and it is named', async () => {
  for (const face of [true, false]) {
    const one = await docker(), two = await docker(), config = { docker: { ...one.config.docker } }, at = (d) => Object.assign(config.docker, d.config.docker), a = await app({ config, more: { guard: guard() } }), into = (email) => a.call('signIn', { email, password: PW, host: { kind: 'device' } });
    await made(a, 'first@b.co'); await a.call('write', { name: 'only-here.txt', text: 'one' }); if (face) await a.call('face.on'); await a.call('signOut'); assert.equal((await a.call('state')).kept.length, face ? 1 : 0);
    at(two); await made(a, 'second@b.co'); await a.call('write', { name: 'b.txt', text: 'two' }); await secure(a, two);
    let r = await a.call('leave'); assert.deepEqual([r.yes, r.why, r.others], [false, [{ code: 'kept', n: 1, accounts: ['first@b.co'] }], []], face ? 'behind the face' : 'an account of this device, closed with its password');
    // The same question there, until that one is safe as well.
    await a.call('signOut'); at(one); if (face) await a.call('kept.open'); else await into('first@b.co'); assert.deepEqual(await a.why(), ['place', 'key'], 'the second one was found safe just before it signed out'); await secure(a, one);
    r = await a.call('leave'); assert.deepEqual([r.yes, r.why, r.others.map((x) => x.email)], [true, [], ['second@b.co']]);
    // Something new in this one after that answer: once it is closed, what was seen of it does not count any more.
    await a.call('write', { name: 'late.txt', text: 'late' }); await a.call('signOut'); at(two); await into('second@b.co'); r = await a.call('leave'); assert.deepEqual(r.why.map((w) => [w.code, w.accounts]), [['kept', ['first@b.co']]]); await a.close();
  }
});

test('what was seen of another account counts for an hour', async () => {
  const d = await docker(); let t = Date.now(); const dir = tmp(), a = await createStorage(nodePlatform({ dir, secret, name: 'Phone', config: d.config }), { cost, now: () => t }); open.push(a);
  await made(a, 'first@b.co'); await secure(a, d); assert.equal((await a.call('leave')).yes, true); await a.call('signOut'); await made(a, 'second@b.co'); const named = async () => (await a.call('leave')).why.some((w) => w.code === 'kept'); assert.equal(await named(), false); t += 3_600_001; assert.equal(await named(), true);
});

test('a copy of the account from before stays readable at a place that takes nothing away, and the new one still comes first', async () => {
  const d = await docker(), a = await begin({ config: d.config }); await a.call('write', { name: 'a.txt', text: 'hello' }); await a.call('place.docker', d.place); for (const theme of ['dark', 'light', 'dark', 'light']) await a.call('settings', { theme }); await a.call('sync'); const p = a.vault.places[0], old = await p.readRecord(); assert.ok(old.rev > 4);
  const b = await app({ config: d.config }); await b.call('fromPlace', { place: { kind: 'dockerhub', ...d.place }, email: 'new@b.co', sheet: a.sheet, password: 'a whole new one 77' }); await b.call('sync'); const now = await b.vault.places[0].readRecord(); assert.ok(now.rev > old.rev, `${now.rev} after ${old.rev}`); assert.deepEqual(now.slots.recovery, b.me.record.slots.recovery);
});

test('words of a document that are not saved yet go with the app, so they are named', async () => {
  const d = await docker(), a = await begin({ config: d.config }), { id } = await a.call('write', { name: 'a.txt', text: 'hello' }); await a.call('place.docker', d.place); await a.call('sync'); await a.call('key.have', { yes: true }); await a.call('sync');
  await a.call('draft.keep', { key: 'k1', id, parent: ROOT, name: 'a.txt', base: 'x', bytes: utf8('hello you') }); let r = await a.call('leave'); assert.deepEqual([r.yes, r.why], [false, [{ code: 'draft', n: 1, drafts: [{ id, name: 'a.txt' }] }]]); await a.call('draft.drop', { key: 'k1' }); assert.equal((await a.call('leave')).yes, true);
});

// ---- What stays known of an account that signed out ----
const MINUTE = 60_000;
/** One account that got its Yes, on a clock that the test moves. `next` opens a second one that is safe at the same registry. */
async function afterYes({ patience } = {}) {
  const d = await docker(), c = { t: Date.now() }, a = await createStorage(nodePlatform({ dir: tmp(), secret, name: 'Phone', config: d.config }), { cost, patience, now: () => c.t }); open.push(a);
  await made(a, 'first@b.co'); await a.call('write', { name: 'a.txt', text: 'one' }); await secure(a, d); assert.equal((await a.call('leave')).yes, true);
  const next = async () => { const e = await docker(); Object.assign(d.config.docker, e.config.docker); await made(a, 'second@b.co'); await a.call('write', { name: 'b.txt', text: 'two' }); await secure(a, e); return a.call('leave'); };
  return { a, d, c, next };
}
const codes = (r) => r.why.map((w) => w.code);

test('an account that signed out counts from when its places answered, not from when it signed out', async () => {
  const { a, c, next } = await afterYes(), then = c.t; c.t += 50 * MINUTE; await a.call('signOut'); c.t += 5 * MINUTE;
  let r = await next(); assert.deepEqual([r.yes, r.others], [true, [{ email: 'first@b.co', at: then }]], 'the sheet shows when the places answered');
  c.t += 6 * MINUTE; r = await a.call('leave'); assert.deepEqual([r.yes, codes(r), r.others], [false, ['kept'], []], 'over an hour since a place said so');
});

test('a place that vanished, says nothing or refuses after the Yes: the account is not called safe any more once it signed out', async () => {
  for (const [what, hurt] of [['vanished', (d) => { d.tags.clear(); d.blobs.clear(); d.is.silent = /./; }], ['refuses', (d) => { d.tags.clear(); d.is.closed = true; }]]) {
    const { a, d, c, next } = await afterYes({ patience: 1500 }); hurt(d); c.t += 10 * MINUTE; const round = a.call('sync').catch(() => {}); if (what === 'refuses') await round; else await wait(300);
    await a.call('signOut'); const r = await next(); assert.deepEqual([r.yes, codes(r), r.others], [false, ['kept'], []], what);
  }
});

test('a clock that is set back makes no old answer new again', async () => {
  for (const [what, moves] of [['to before the answer', [20, -30]], ['to after the answer, once the hour was over', [50, 20, -55]], ['a little, while the hour runs', [40, -30]]]) {
    const { a, c, next } = await afterYes(); await a.call('signOut'); let r = await next(); assert.equal(r.yes, true, what);
    for (const m of moves) { c.t += m * MINUTE; await a.call('sync'); } r = await a.call('leave'); assert.deepEqual([r.yes, codes(r)], [false, ['kept']], what);
  }
  const { a, c, next } = await afterYes(); c.t -= 5 * MINUTE; await a.call('signOut'); assert.deepEqual(codes(await next()), ['kept'], 'set back before it signed out');
  // A clock that corrects itself by a few seconds is no reason to ask everything again.
  const b = await afterYes(); await b.a.call('signOut'); b.c.t += 5 * MINUTE; assert.equal((await b.next()).yes, true); b.c.t -= 3000; assert.equal((await b.a.call('leave')).yes, true);
});

test('chats and unfinished downloads of the other accounts are named, also when it was locked before it signed out', async () => {
  for (const lock of [false, true]) {
    const { a, next } = await afterYes(); for (const title of ['One', 'Two']) await a.call('chat.keep', { title, model: 'x:1b', turns: [{ role: 'user', content: 'Hello' }] }); await a.call('web.start', { url: 'http://127.0.0.1:9/big.zip' });
    if (lock) await a.call('lock'); await a.call('signOut'); let r = await next(); assert.deepEqual(r.gone.others, [{ email: 'first@b.co', chats: 2, downloads: 1 }], `locked: ${lock}`); assert.deepEqual([r.gone.chats, r.gone.downloads], [0, 0]);
  }
});

test('an account nobody counted is said to take its chats along, without a number', async () => {
  const d = await docker(), dir = tmp(), one = await app({ dir, config: d.config }); await made(one, 'first@b.co'); await one.call('signOut'); const p = nodePlatform({ dir, secret, name: 'Phone', config: d.config }); await p.kv.delete('left here'); await one.close();
  const a = await app({ dir, config: d.config }); await made(a, 'second@b.co'); const r = await a.call('leave'); assert.deepEqual(r.gone.others, [{ email: 'first@b.co', chats: undefined, downloads: undefined }]);
});

// ---- What the question itself must never do ----
const atGithub = async () => { const g = await githubStandIn(); open.push(g); const slow = { ms: 0 }, f = async (...a) => { if (slow.ms) await wait(slow.ms); return fetch(...a); }; return { g, slow, config: { github: { api: g.base, uploads: g.base, gap: 0 } }, fetch: f }; };
test('asking never writes over the copy of another account that lies at the place', async () => {
  const { g, slow, config, fetch: f } = await atGithub(), d = await docker(); Object.assign(config, d.config); const a = await begin({ config, more: { fetch: f } }); await a.call('write', { name: 'a.txt', text: 'hello' }); await a.call('place.github', { token: g.token }); await a.call('sync'); await a.call('key.check', { sheet: a.sheet }); const r0 = await a.call('leave'); assert.equal(r0.yes, true, JSON.stringify(r0.why));
  const name = [...g.s.repos.keys()][0], record = () => JSON.parse(g.s.repos.get(name).files.get('record.json').data.toString()), first = record().vault, opens = async () => { const b = await app({ config }); await b.call('fromPlace', { place: { kind: 'github', token: g.token }, email: 'n@b.co', sheet: a.sheet, password: 'a whole new one 77' }); await b.call('sync').catch(() => {}); const ok = (await b.call('list')).items.some((x) => x.name === 'a.txt'); await b.close(); return ok; };
  await a.call('signOut'); slow.ms = 400; await a.call('create', { email: 'second@b.co', password: PW, host: { kind: 'device' } }); await a.call('write', { name: 'b.txt', text: 'mine' }); await a.call('key.have', { yes: true }); await a.call('place.github', { token: g.token }); await wait(300); let r = await a.call('leave'); assert.equal(r.yes, false); assert.equal(record().vault, first, 'it is still the one of the first account'); await a.call('sync').catch(() => {}); r = await a.call('leave'); assert.equal(r.yes, false); slow.ms = 0; assert.equal(record().vault, first);
  // Then the second one goes elsewhere. The first one is only called safe because it still is.
  const [p] = (await a.call('state')).places; await a.call('place.remove', { id: p.id, now: true }); await a.call('copies', { n: 1 }); await a.call('place.docker', d.place); await a.call('sync'); r = await a.call('leave'); assert.equal(r.yes, true, JSON.stringify(r.why)); assert.deepEqual(r.others.map((x) => x.email), ['a@b.co']); assert.ok(await opens(), 'the recovery key of the first account still opens it');
});

test('a place with the copy of another account is named for that, because asking it again would not help', async () => {
  // The first account has no files there yet, so nothing but its copy tells that the place is its own.
  const { g, config, fetch: f } = await atGithub(), a = await begin({ config, more: { fetch: f } }); await a.call('place.github', { token: g.token }); await a.call('sync'); const record = () => JSON.parse([...g.s.repos.values()][0].files.get('record.json').data.toString()).vault, first = record();
  await a.call('signOut'); await a.call('create', { email: 'second@b.co', password: PW, host: { kind: 'device' } }); await a.call('key.have', { yes: true }); await a.call('place.github', { token: g.token }); await a.call('sync'); const r = await a.call('leave'), [p] = (await a.call('state')).places;
  assert.equal(r.yes, false); assert.deepEqual(r.why.filter((w) => ['taken', 'record'].includes(w.code)), [{ code: 'taken', places: [p.id] }], JSON.stringify(r.why)); assert.equal(record(), first);
});

test('a change that could not be written down is not shown as done, and with any that waits there is no Yes', async () => {
  let full = false; const d = await docker(), dir = tmp(), a = await app({ dir, config: d.config, more: (() => { const p = nodePlatform({ dir, secret, name: 'Phone' }), parts = p.parts; return { parts: async (v) => { const own = await parts.call(p, v), put = own.put; own.put = async (...o) => { if (full) throw Object.assign(new Error('no room left'), { code: 'ENOSPC' }); return put.call(own, ...o); }; return own; } }; })() });
  await a.call('create', { email: 'a@b.co', password: PW, host: { kind: 'device' } }); const { id } = await a.call('write', { name: 'a.txt', text: 'hello' }), { id: other } = await a.call('write', { name: 'b.txt', text: 'more' }); await a.call('copies', { n: 1 }); await a.call('place.docker', d.place); await a.call('sync'); await a.call('key.have', { yes: true }); assert.equal((await a.call('leave')).yes, true);
  full = true; const was = JSON.stringify(a.vault.tree.dump()); for (const [op, o] of [['rename', { id, name: 'new.txt' }], ['trash', { ids: [other] }], ['star', { ids: [id] }], ['folder', { name: 'Trip' }], ['copy', { ids: [id] }]]) await assert.rejects(a.call(op, o), undefined, op);
  for (const f of [() => a.vault.forget([other]), () => a.vault.mark([id], 'star', true), () => a.vault.move([id], ROOT), () => a.vault.folders(ROOT, ['x', 'y'])]) await assert.rejects(f()); assert.equal((await a.call('item', { id })).name, 'a.txt'); assert.equal((await a.call('item', { id: other })).trash, false); assert.equal((await a.call('list')).items.length, 2); assert.equal(JSON.stringify(a.vault.tree.dump()), was, 'nothing of it stays');
  assert.equal((await a.call('leave', { fresh: false })).yes, true, 'all that is shown is safe'); await a.vault.add(ROOT, 'c.txt', bytesSource(new Uint8Array(0)), { more: true }); await assert.rejects(a.vault.done()); assert.equal((await a.call('leave', { fresh: false })).yes, false, 'this one waits to be written down');
  full = false; await a.call('rename', { id, name: 'new.txt' }); await a.call('sync'); assert.equal((await a.call('leave')).yes, true); assert.equal((await a.call('item', { id })).name, 'new.txt');
});

test('the answer and the state carry one number that goes up with every change, so a sheet knows when its answer is from before', async () => {
  const d = await docker(), a = await begin({ config: d.config }); await a.call('place.docker', d.place);
  await a.call('write', { name: 'a.txt', text: 'one' }); await a.call('sync'); const v = await a.call('leave'), now = async () => (await a.call('state')).standing.stamp; assert.ok(v.stamp > 0); assert.equal(await now(), v.stamp);
  await a.call('write', { name: 'b.txt', text: 'two' }); assert.ok(await now() > v.stamp); await a.call('sync'); assert.equal((await a.call('leave')).stamp, await now());
});
