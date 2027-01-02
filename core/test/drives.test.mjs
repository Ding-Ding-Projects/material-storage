// Many drives in one account: each keeps its files, its places and its key to itself, and what was there before stays as it was.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createDrives, packDrives, unpackDrives } from '../src/drives.js';
import { hiddenNames } from '../src/names.js';
import { unb64 } from '../src/bytes.js';
import { openVault } from '../src/vault.js';
import { open as openObject, isName } from '../src/object.js';
import { vaultKeys } from '../src/keys.js';
import { nodePlatform } from '../src/platform/node.js';
import { githubStandIn } from './github-stand-in.mjs';
import { createHost } from '../../host/src/server.js';

// With MS_OLD, the core of an earlier release stands in for the older app.
const { createStorage } = await import(process.env.MS_OLD ? pathToFileURL(join(process.env.MS_OLD, 'src/storage.js')).href : '../src/storage.js');
const cost = { ops: 2, mem: 64 << 20 }, PW = 'purple otters dance 41', tmp = (n) => mkdtempSync(join(tmpdir(), `ms-dr-${n}-`)), words = (b) => Buffer.from(b).toString();
const secret = { put: async (t) => Buffer.from(t).toString('base64'), get: async (t) => Buffer.from(t, 'base64').toString() };
const open = []; test.afterEach(async () => { for (const x of open.splice(0).reverse()) await x.close?.(); });
async function app(make, dir = tmp('app'), more = {}, o = {}) { const events = [], s = await make(nodePlatform({ dir, secret, name: 'Test', ...more }), { cost, emit: (n, v) => events.push([n, v]), ...o }); open.push(s); return Object.assign(s, { dir, events }); }
const many = (dir, more, o) => app(createDrives, dir, more, o), single = (dir, more, o) => app(createStorage, dir, more, o);
const local = (o = {}) => ({ email: 'a@b.co', password: PW, host: { kind: 'device' }, ...o });
const put = (s, name, t, o = {}) => s.call('write', { name, text: t, ...o }), names = async (s, o) => (await s.call('list', o)).items.map((x) => x.name).sort();
const files = (d) => (existsSync(d) ? readdirSync(d, { recursive: true }).map(String).filter((f) => isName(f.split(/[\\/]/).at(-1))).sort() : []);

test('a drive has its own files, its own key and its own look, and the first one is what was there', async () => {
  const s = await many(); await s.call('create', local()); await put(s, 'mine.txt', 'first drive');
  assert.deepEqual((await s.call('drives')).map((d) => [d.first, d.name, d.files]), [[true, '', 1]]);
  const { id } = await s.call('drives.add', { name: '  House papers ', color: 'teal', icon: 'home' }); assert.equal((await s.call('state')).drive, id);
  assert.deepEqual(await names(s), []); await put(s, 'deed.txt', 'second drive'); assert.deepEqual(await names(s), ['deed.txt']); assert.deepEqual(await names(s, { in: 'first' }), ['mine.txt']);
  const l = await s.call('drives'); assert.deepEqual(l.map((d) => [d.name, d.color, d.icon]), [['', '', ''], ['House papers', 'teal', 'home']]);
  await assert.rejects(s.call('drives.add', { name: 'house PAPERS' }), /already/); await assert.rejects(s.call('drives.add', { name: ' ' }), /name/);
  await s.call('drives.show', { id: 'first' }); assert.deepEqual(await names(s), ['mine.txt']);
  // Nobody finds a file of one drive from the other, by search or by its id.
  assert.deepEqual((await s.call('everything')).items.map((x) => x.name), ['mine.txt']); assert.deepEqual((await s.call('everything', { in: id })).items.map((x) => x.name), ['deed.txt']);
  assert.notEqual(Buffer.from(s.of(id).me.vk).toString('hex'), Buffer.from(s.me.vk).toString('hex'));
  await s.close(); const b = await many(s.dir); assert.deepEqual(await names(b), ['mine.txt']); assert.deepEqual(await names(b, { in: id }), ['deed.txt']);
  await b.call('drives.show', { id }); await b.close(); const c = await many(s.dir); assert.equal((await c.call('state')).drive, id); assert.deepEqual(await names(c), ['deed.txt']);
});

test('an account of today opens with nothing locked again or sent again, and the app of today still opens it afterwards', async () => {
  const shop = tmp('place'), a = await single(); await a.call('create', local()); await a.call('place.folder', { dir: shop }); for (let i = 0; i < 20; i++) await put(a, `f${i}.txt`, `text ${i} `.repeat(500)); await a.call('sync'); await a.close();
  const copy = tmp('copy'); cpSync(a.dir, copy, { recursive: true }); const before = new Map(files(shop).map((f) => [f, readFileSync(join(shop, f)).toString('base64')])), here = files(join(copy, 'files'));
  const s = await many(copy); assert.equal((await names(s)).length, 20); await s.call('sync'); assert.deepEqual(files(shop), [...before.keys()]); assert.deepEqual(files(join(copy, 'files')), here);
  const { id } = await s.call('drives.add', { name: 'Work' }); await put(s, 'plan.txt', 'for work only'); await s.call('sync'); for (const [f, b] of before) assert.equal(readFileSync(join(shop, f)).toString('base64'), b, 'a part of today was touched'); assert.ok(files(shop).length > before.size);
  await s.close();
  // The app without drives: reads, changes, tidies and checks. It knows nothing of the other drive and leaves it alone.
  const old = await single(copy); assert.equal((await names(old)).length, 20); await put(old, 'new.txt', 'from the older app'); await old.call('copies', { n: 1 }); await old.call('sync'); const w = await old.call('check'); for (;;) { const x = (await old.call('work')).find((y) => y.id === w.work); if (x.ended) { assert.equal(x.state, 'done'); break; } await new Promise((r) => setTimeout(r, 20)); }
  assert.deepEqual(old.events.filter(([n]) => n === 'checked').map(([, v]) => v.bad), [process.env.MS_OLD ? 2 : 0]); /* an earlier release calls them unreadable, and leaves them where they are */ await old.close();
  const t = await many(copy); assert.ok((await names(t, { in: 'first' })).includes('new.txt')); assert.deepEqual(await names(t, { in: id }), ['plan.txt']); assert.equal(words(await t.call('read', { in: id, id: (await t.call('list', { in: id })).items[0].id })), 'for work only'); assert.equal((await t.call('sync', { all: true })).errors.length, 0);
});

test('two drives in one repository: neither opens, lists, clears or checks a part of the other', async () => {
  const shop = tmp('place'), s = await many(); await s.call('create', local()); await s.call('place.folder', { dir: shop }); await put(s, 'one.txt', 'of the first '.repeat(300));
  const A = (await s.call('drives.add', { name: 'A' })).id; await put(s, 'a.txt', 'of A '.repeat(900)); const B = (await s.call('drives.add', { name: 'B' })).id; await put(s, 'b.txt', 'of B '.repeat(900)); await s.call('sync', { all: true });
  const all = files(shop).map((f) => [f.split(/[\\/]/).at(-1), new Uint8Array(readFileSync(join(shop, f)))]), vk = { first: s.me.vk, A: s.of(A).me.vk, B: s.of(B).me.vk }, can = {};
  // With each key alone: which objects does it open, under any name it could have?
  for (const [who, k] of Object.entries(vk)) can[who] = all.filter(([n, b]) => [n, `l${n.slice(1)}`].some((x) => { try { openObject(vaultKeys(k).obj, x, b); return true; } catch { return false; } })).map(([n]) => n);
  assert.equal(can.first.length + can.A.length + can.B.length, all.length, 'every object opens with exactly one key'); assert.equal(new Set(Object.values(can).flat()).size, all.length); for (const l of Object.values(can)) assert.ok(l.length >= 2);
  // From outside, the objects of the drives are all named alike: nobody tells lists from contents, or one drive from another.
  assert.ok([...can.A, ...can.B].every((n) => n[0] === 'p'));
  for (const [x, y] of [['A', 'B'], ['B', 'A'], ['first', 'A']]) { const h = hiddenNames(vk[x]); assert.deepEqual(can[y].filter((n) => h.read(n)), []); } const h = hiddenNames(vk.A); assert.equal(can.A.filter((n) => h.read(n)).length, can.A.length);
  for (const at of ['first', A, B]) { const r = await s.of(at).vault.verify(); assert.deepEqual(r, []); }
  // A removes its place and clears it: only its own parts go.
  const keep = all.filter(([n]) => !can.A.includes(n)).map(([n]) => n).sort(), other = tmp('other'); await s.call('place.folder', { dir: other, in: A }); await s.call('sync', { in: A }); await s.call('place.remove', { in: A, id: (await s.call('state', {})) && s.of(A).me.data.places[0].id, clear: true });
  assert.deepEqual(files(shop).map((f) => f.split(/[\\/]/).at(-1)).filter((n) => can.A.includes(n)), []); for (const n of keep) assert.ok(files(shop).some((f) => f.endsWith(n)), n); assert.equal(words(await s.call('read', { in: A, id: s.of(A).vault.find('a.txt') })).length, 4500);
  // And the first drive, which shares the repository with B, clears its own and leaves B's.
  await s.call('drives.show', { id: 'first' }); await s.call('place.folder', { dir: other }); await s.call('sync'); await s.call('place.remove', { id: s.me.data.places[0].id, clear: true }); const now = files(shop).map((f) => f.split(/[\\/]/).at(-1)).sort(); assert.deepEqual(now.filter((n) => can.first.includes(n)), []); for (const n of can.B) assert.ok(now.includes(n)); await s.of(B).call('makeRoom'); assert.equal(words(await s.call('read', { in: B, id: s.of(B).vault.find('b.txt') })).length, 4500);
});

test('the account host and the storage places see no names and no sign-ins of the drives', async () => {
  const shop = tmp('place'), s = await many(); await s.call('create', local()); await s.call('place.folder', { dir: shop }); await s.call('drives.add', { name: 'Secret garden' }); await s.call('sync', { all: true });
  const seen = [readFileSync(join(shop, 'record.json'), 'utf8'), ...readdirSync(join(s.dir, 'app')).map((f) => readFileSync(join(s.dir, 'app', f), 'utf8'))].join('\n'); assert.ok(!/garden/i.test(seen)); assert.ok(!/garden/i.test(readdirSync(shop, { recursive: true }).join()));
  const r = JSON.parse(readFileSync(join(shop, 'record.json'), 'utf8')); assert.deepEqual(Object.keys(r).sort(), ['data', 'rev', 'slots', 'v', 'vault']);
});

test('the list of drives keeps each sign-in once, outside of the list, and comes back the same', async () => {
  const p = { id: 'github a/b', kind: 'github', owner: 'a', repo: 'b', token: 'tok-1' }, hf = { id: 'hf', kind: 'huggingface', key: 'k', token: 't' }, link = 'https://x/#abc', list = Array.from({ length: 50 }, (_, i) => ({ id: `d${i}`, vk: 'v'.repeat(43), name: `D${i}`, data: { places: [p, hf], shares: i ? [] : [{ id: 's', link, key: link }] } })), o = await packDrives({ list });
  assert.equal(Object.keys(o.signIns).length, 2); const again = await packDrives({ list }, o.signIns); assert.deepEqual(again.signIns, o.signIns); assert.deepEqual((await unpackDrives(o)).list, list);
  const inside = words(await (await import('../src/squeeze.js')).inflate(unb64(o.drives))); assert.ok(!/tok-1/.test(inside)); assert.ok(!/"(token|secret|password|refresh|key)"/.test(inside)); assert.deepEqual(await packDrives({ list: [] }), { drives: undefined, signIns: undefined });
});

const ended = async (s, id) => { for (;;) { const w = (await s.call('work')).find((x) => x.id === id); if (!w || w.ended) return w; await new Promise((ok) => setTimeout(ok, 20)); } };
const until = async (f, ms = 8000) => { for (const t = Date.now(); ;) { const x = await f(); if (x) return x; if (Date.now() - t > ms) throw new Error('That never came.'); await new Promise((ok) => setTimeout(ok, 25)); } };
const gh = async () => { const g = await githubStandIn(); open.push(g); return { g, config: { github: { api: g.base, uploads: g.base, web: g.base, gap: 0 } } }; };
const assets = (r) => (r?.releases ?? []).flatMap((x) => x.assets.map((a) => a.name.replace('.bin', '')));

test('the person chooses: the repository of the other drives, or one of its own, and can change that later', async () => {
  const { g, config } = await gh(), s = await many(tmp('gh'), { config }); await s.call('create', local()); await s.call('place.github', { token: g.token }); await put(s, 'one.txt', 'first '.repeat(300)); await s.call('sync');
  const A = await s.call('drives.add', { name: 'Shares' }); assert.deepEqual(A.bad, []); await put(s, 'a.txt', 'shares '.repeat(300)); await s.call('sync'); assert.equal(g.s.repos.size, 1);
  const B = await s.call('drives.add', { name: 'Apart', use: 'own' }); assert.deepEqual(B.bad, []); await put(s, 'b.txt', 'apart '.repeat(300)); await s.call('sync'); assert.equal(g.s.repos.size, 2); const repo = [...g.s.repos.keys()][1]; assert.match(repo, /^material-storage-files-[a-z0-9]{3,6}$/); assert.ok(!/apart/i.test(repo));
  let l = await s.call('drives'); assert.deepEqual(l.map((d) => d.places.map((p) => p.shared)), [[true], [true], [false]]); assert.equal(assets(g.s.repos.get(repo)).length, 2); assert.ok(g.s.repos.get(repo).files.has('record.json'), 'the recovery key works at this place too');
  // The one that shares gets a repository of its own: everything arrives there, and its parts leave the shared one.
  const mine = assets(g.s.repos.get('material-storage-files')).filter((n) => hiddenNames(s.of(A.id).me.vk).read(n)); assert.equal(mine.length, 2); await s.call('drives.move', { id: A.id, own: true }); assert.equal(g.s.repos.size, 3); assert.ok(!assets(g.s.repos.get('material-storage-files')).some((n) => mine.includes(n))); assert.equal(assets(g.s.repos.get([...g.s.repos.keys()][2])).length, 2);
  // And back again.
  await s.call('drives.move', { id: B.id, own: false }); l = await s.call('drives'); assert.deepEqual(l[2].places.map((p) => [p.repo, p.shared]), [['material-storage-files', true]]); assert.equal(assets(g.s.repos.get(repo)).length, 0); await s.of(B.id).call('makeRoom'); assert.equal(words(await s.call('read', { in: B.id, id: s.of(B.id).vault.find('b.txt') })), 'apart '.repeat(300));
  for (const x of ['first', A.id, B.id]) assert.deepEqual(await s.of(x).vault.verify(), []);
});

test('the recovery key and any one place bring back every drive', async () => {
  const { g, config } = await gh(), s = await many(tmp('rec'), { config }), { sheet } = await s.call('create', local()); await s.call('place.github', { token: g.token }); await put(s, 'one.txt', 'first');
  await s.call('drives.add', { name: 'Shares' }); await put(s, 'a.txt', 'kept in A'); const B = await s.call('drives.add', { name: 'Apart', use: 'own' }); await put(s, 'b.txt', 'kept in B'); await s.call('sync', { all: true }); await s.call('sync', { in: B.id });
  const repo = [...g.s.repos.keys()][1]; for (const at of ['material-storage-files', repo]) {
    const t = await many(tmp('back'), { config }); await t.call('fromPlace', { place: { kind: 'github', token: g.token, repo: at }, email: 'new@b.co', sheet, password: PW }); const l = await t.call('drives'); assert.deepEqual(l.map((d) => d.name), ['', 'Shares', 'Apart']);
    for (const [n, text] of [[0, 'first'], [1, 'kept in A'], [2, 'kept in B']]) { await t.call('sync', { in: l[n].id }); const i = (await t.call('list', { in: l[n].id })).items[0]; assert.equal(words(await t.call('read', { in: l[n].id, id: i.id })), text); }
  }
});

test('removing a drive asks for its name, takes its parts everywhere and nothing else, and reaches other devices', async () => {
  const host = await createHost({ dir: tmp('host') }); open.push(host); const { port } = await host.listen(0, '127.0.0.1'), base = `http://127.0.0.1:${port}`, shop = tmp('place'), home = { kind: 'own', base };
  const a = await many(); await a.call('create', { email: 'a@b.co', password: PW, host: home }); await a.call('place.folder', { dir: shop }); await put(a, 'one.txt', 'first'); const A = (await a.call('drives.add', { name: 'Old things' })).id; await put(a, 'a.txt', 'old'); const B = (await a.call('drives.add', { name: 'Kept' })).id; await put(a, 'b.txt', 'kept'); await a.call('sync', { all: true });
  const b = await many(); await b.call('signIn', { email: 'a@b.co', password: PW, host: home }); assert.deepEqual((await b.call('drives')).map((d) => d.name), ['', 'Old things', 'Kept']); await b.call('drives.show', { id: A }); await b.call('sync'); assert.deepEqual(await names(b), ['a.txt']); assert.ok(files(join(b.dir, 'files', A)).length);
  const before = files(shop), mine = before.filter((f) => hiddenNames(a.of(A).me.vk).read(f.split(/[\\/]/).at(-1))); assert.ok(mine.length >= 2);
  await assert.rejects(a.call('drives.remove', { id: A, name: 'something' }), /not the name/); await assert.rejects(a.call('drives.remove', { id: 'first', name: '' }), /first drive/); const q = await a.call('drives.look', { id: A }); assert.deepEqual([q.files, q.only, q.places.length], [1, 0, 2]);
  const r = await a.call('drives.remove', { id: A, name: 'old things' }); assert.deepEqual([r.left, r.stuck], [[], []]); assert.deepEqual(files(shop), before.filter((f) => !mine.includes(f))); assert.equal(existsSync(join(a.dir, 'files', A)) && files(join(a.dir, 'files', A)).length > 0, false); assert.deepEqual((await a.call('drives')).map((d) => d.name), ['', 'Kept']);
  await b.call('sync', { in: 'first' }); await until(async () => (await b.call('drives')).length === 2 && !files(join(b.dir, 'files', A)).length); assert.equal((await b.call('state')).drive, b.me.vault); assert.deepEqual(await names(b), ['one.txt']);
  // Two devices add a drive at the same moment: both stay.
  await Promise.all([a.call('drives.add', { name: 'From a' }), b.call('drives.add', { name: 'From b' })]); await a.call('sync', { in: 'first' }); await b.call('sync', { in: 'first' }); await until(async () => (await a.call('drives')).length === 4 && (await b.call('drives')).length === 4);
  // Signing out takes the parts of every drive off this device.
  await b.call('signOut'); assert.deepEqual(files(join(b.dir, 'files')), []); assert.ok(!(await a.call('sync', { all: true })).errors.length); assert.equal(words(await a.call('read', { in: B, id: a.of(B).vault.find('b.txt') })), 'kept');
});

test('a drive that was set aside keeps everything and comes back', async () => {
  const shop = tmp('place'), s = await many(); await s.call('create', local()); const { id } = await s.call('drives.add', { name: 'Winter' }); await put(s, 'w.txt', 'snow'); await assert.rejects(s.call('drives.aside', { id }), /only on this device/); await s.call('place.folder', { dir: shop }); await s.call('drives.aside', { id });
  assert.equal(s.of(id), null); assert.equal((await s.call('state')).drive, s.me.vault); await assert.rejects(s.call('drives.show', { id }), /set aside/); await s.call('drives.aside', { id, on: false }); await s.call('drives.show', { id }); assert.deepEqual(await names(s), ['w.txt']);
});

test('going to another drive stops nothing, and an editor still saves into the drive its file is in', async () => {
  const s = await many(), src = tmp('src'), f = join(src, 'big.bin'); writeFileSync(f, Buffer.alloc(60 << 20, 7).map((_, i) => (i * 2654435761) >>> 11)); await s.call('create', local()); const A = (await s.call('drives.add', { name: 'A' })).id, doc = (await put(s, 'note.txt', 'v1')).id, it = await s.call('item', { id: doc });
  const w = await s.call('bring', { from: { paths: [f] } }); await s.call('drives.show', { id: 'first' }); assert.deepEqual(await names(s), []); const r = await s.call('write', { id: doc, base: it.version, name: 'note.txt', text: 'v2' }); assert.equal(r.id, doc); assert.equal(r.kept, false); assert.deepEqual(await names(s), []);
  const l = await s.call('work'); assert.equal(l.find((x) => x.id === w.work)?.drive, A); await s.call('work.pause', { id: w.work }); await s.call('work.resume', { id: w.work }); assert.equal((await ended(s, w.work)).state, 'done'); assert.deepEqual(await names(s, { in: A }), ['big.bin', 'note.txt']); assert.equal(words(await s.call('read', { id: doc })), 'v2');
  const B = (await s.call('drives.add', { name: 'B' })).id, c = await s.call('drives.send', { ids: [doc], from: A, to: B }); assert.equal((await ended(s, c.work)).state, 'done'); assert.deepEqual(await names(s, { in: B }), ['note.txt']);
});

test('a lock forgets the keys of every drive, and an unlock brings them back where they were', async () => {
  const s = await many(); await s.call('create', local()); const A = (await s.call('drives.add', { name: 'A' })).id; await put(s, 'a.txt', 'x'); const e = s.of(A); await s.call('lock'); assert.equal(e.me.vk, null); assert.equal(e.vault, null); await assert.rejects(s.call('list', { in: A }), /Sign in/); await assert.rejects(s.call('drives'), /Sign in/); assert.equal((await s.call('state')).drives, undefined);
  await s.call('unlock', { password: PW }); assert.equal((await s.call('state')).drive, A); assert.deepEqual(await names(s), ['a.txt']); await s.call('changePassword', { old: PW, password: 'another long one 77' }); await s.call('lock'); await s.call('unlock', { password: 'another long one 77' }); assert.deepEqual(await names(s), ['a.txt']);
});

test('drives with something unsent open again after a start, and no more stay open than there is room for', async () => {
  const shop = tmp('place'), s = await many(tmp('lru'), {}, { most: 2 }); await s.call('create', local()); const ids = []; for (const n of ['A', 'B', 'C', 'D']) { ids.push((await s.call('drives.add', { name: n })).id); await put(s, `${n}.txt`, n); }
  await s.call('drives.show', { id: 'first' }); await until(() => ids.filter((i) => s.of(i)).length <= 2); await s.call('place.folder', { dir: shop, in: ids[0] }); await s.close(); const t = await many(s.dir); assert.deepEqual((await t.call('drives')).map((d) => d.files), [0, 1, 1, 1, 1]); await until(async () => (await t.call('drives'))[1].waiting === 0); assert.ok(files(shop).length >= 2);
});

test('parts that no list names are kept, moved to another place first, and never held against anybody', async () => {
  const one = tmp('one'), two = tmp('two'), s = await many(); await s.call('create', local()); await s.call('place.folder', { dir: one }); await put(s, 'a.txt', 'mine'); await s.call('sync'); const n = `p${'q'.repeat(25)}a`; mkdirSync(join(one, n.slice(1, 3)), { recursive: true }); writeFileSync(join(one, n.slice(1, 3), n), 'locked with a key of its own'); await s.call('sync');
  const w = await ended(s, (await s.call('check')).work); assert.equal(w.state, 'done'); assert.deepEqual(s.events.filter(([x]) => x === 'checked').map(([, v]) => v.bad), [0]); const id = s.me.data.places[0].id; await assert.rejects(s.call('place.remove', { id, clear: true }), /Add another place/); await s.call('place.off', { id, off: false });
  await s.call('place.folder', { dir: two }); await s.call('sync'); await s.call('place.remove', { id, clear: true }); assert.equal(readFileSync(join(two, n.slice(1, 3), n), 'utf8'), 'locked with a key of its own'); assert.deepEqual(files(one).map((f) => f.split(/[\\/]/).at(-1)), [n]);
});

test('hundreds of drives fit in one record and stay quick to list, to add and to open', async () => {
  const shop = tmp('place'), s = await many(); await s.call('create', local()); await s.call('place.folder', { dir: shop }); const { config } = await gh(); void config;
  const p = (i) => ({ id: `github sam-the-person/material-storage-files-${i}`, kind: 'github', owner: 'sam-the-person', repo: `material-storage-files-${i}`, token: 'gho_0123456789abcdefghijklmnopqrstuvwxyzAB', added: 1798820000000 + i }), q = (i) => ({ id: `docker samtheperson/material-storage-files-${i}`, kind: 'dockerhub', user: 'samtheperson', repo: `material-storage-files-${i}`, token: 'dckr_pat_0123456789abcdefghijklmnop', added: 1798820000000 + i });
  const { newId, newVaultKey } = await import('../src/keys.js'), { b64, utf8 } = await import('../src/bytes.js'), make = (n, own) => Array.from({ length: n }, (_, i) => ({ id: newId(), vk: b64(newVaultKey()), at: 1798820000000 + i * 1000, name: `A drive for thing ${i}`, color: 'teal', icon: 'folder', data: { made: 1798820000000 + i, copies: 2, places: own ? [p(i), q(i)] : [p(0), q(0)] } }));
  const room = async (own) => { let n = 50; for (; ; n += 50) { const o = await packDrives({ list: make(n, own) }); if (Math.ceil(utf8(JSON.stringify(o)).length * 4 / 3) > 190_000) return n - 50; } }, fits = [await room(false), await room(true)]; console.log(`# fit in one record: ${fits[0]} that share, ${fits[1]} with repositories of their own`); assert.ok(fits[0] >= 500 && fits[1] >= 300, String(fits));
  const list = make(300).map((d) => ({ ...d, data: { ...d.data, places: [] } })); await s.of('first').inside.change(async (d) => ({ ...d, ...(await packDrives({ list })) })); await until(async () => (await s.call('drives')).length === 301);
  const time = async (f) => { const t = performance.now(); await f(); return Math.round(performance.now() - t); }, took = { list: await time(() => s.call('drives')), add: await time(() => s.call('drives.add', { name: 'One more' })), show: await time(() => s.call('drives.show', { id: list[200].id })), again: 0 }; await s.close(); let t; took.again = await time(async () => { t = await many(s.dir); }); console.log(`# 300 drives, in ms: ${JSON.stringify(took)}`);
  assert.equal((await t.call('drives')).length, 302); for (const [k, v] of Object.entries(took)) assert.ok(v < 1500, `${k} took ${v} ms`);
});

test('the private vault takes files from any drive, gives them back to any, and the old copy goes only when the new one is safe', async () => {
  const s = await many(), one = tmp('one'), two = tmp('two'); await s.call('create', local()); await s.call('place.folder', { dir: one }); await s.call('copies', { n: 1 });
  const { id } = await s.call('drives.add', { name: 'Photos', use: 'none' }); await s.call('place.folder', { dir: two, in: id }); await s.call('copies', { n: 1, in: id }); const { id: file } = await put(s, 'beach.txt', 'sand', { in: id }); await s.call('sync', { in: id });
  await s.call('nook.plan', { kind: 'pin', code: '739154' }).then(({ sheet }) => s.call('nook.make', { last: sheet.split(' ').at(-1) })); const inside = async () => (await s.call('list', { id: 'nook' })).items;
  assert.equal((await s.call('state')).nook.open, true); s.events.length = 0; await s.call('move', { ids: [file], parent: 'nook' });
  const until = async (f) => { for (let i = 0; i < 400; i++) { if (await f()) return; await new Promise((ok) => setTimeout(ok, 25)); } assert.fail(`never: ${f}`); };
  await until(async () => (await inside()).length === 1 && !(await names(s, { in: id })).length); const [x] = await inside(); assert.equal(x.name, 'beach.txt'); assert.ok(s.events.some(([n, v]) => n === 'files' && v.drive === id));
  // Its parts lie with the places of the account, and the other drive keeps nothing of the name.
  await s.call('sync', { in: id }); assert.ok(!s.of(id).vault.tree.all().some((k) => k.name === 'beach.txt')); assert.equal(words(await s.call('read', { id: x.id })), 'sand');
  await s.call('move', { ids: [x.id], parent: 'root', in: id }); await until(async () => !(await inside()).length && (await names(s, { in: id })).length === 1); assert.deepEqual(await names(s, { in: 'first' }), []);
  const [back] = (await s.call('list', { in: id })).items; assert.equal(words(await s.call('read', { id: back.id })), 'sand');
  // While it is closed nothing goes in, whichever drive is shown.
  await s.call('nook.shut'); await until(async () => !(await s.call('state')).nook.open); await assert.rejects(s.call('move', { ids: [back.id], parent: 'nook' }), /closed/);
});

test('no part of a drive goes to a place before the record there has its key, and the files do not count as copied until then', async () => {
  const s = await many(), disk = tmp('disk'), rec = join(disk, 'record.json'); const { sheet } = await s.call('create', local()); await s.call('place.folder', { dir: disk }); await put(s, 'one.txt', 'first'); await s.call('sync'); const old = readFileSync(rec, 'utf8');
  // From now on the record cannot be written there, and everything else can.
  rmSync(rec); mkdirSync(rec); const { id } = await s.call('drives.add', { name: 'Photos' }); await put(s, 'beach.txt', 'sand'); const before = files(disk).length; await s.call('sync'); await s.call('sync', { in: 'first' });
  let d = (await s.call('drives')).find((x) => x.id === id); assert.ok(d.waiting > 0); assert.ok((await s.call('state')).places[0].trouble); const names2 = hiddenNames(s.of(id).me.vk); assert.equal(files(disk).filter((f) => names2.read(f.split(/[\\/]/).at(-1))).length, 0); assert.ok(files(disk).length >= before);
  // The record of before the drive lies there again: it gets the new one first.
  rmSync(rec, { recursive: true }); writeFileSync(rec, old); await s.call('sync'); d = (await s.call('drives')).find((x) => x.id === id); assert.equal(d.waiting, 0); assert.ok(files(disk).some((f) => names2.read(f.split(/[\\/]/).at(-1)))); await s.close();
  // The only device is gone. The place and the recovery key bring the drive back.
  const b = await many(); await b.call('fromPlace', { place: { kind: 'folder', dir: disk }, sheet, email: 'a@b.co', password: PW, host: { kind: 'device' } }); await until(async () => (await b.call('drives')).some((x) => x.name === 'Photos')); await b.call('sync', { in: id }); assert.deepEqual(await names(b, { in: id }), ['beach.txt']);
  const [x] = (await b.call('list', { in: id })).items; assert.equal(words(await b.call('read', { id: x.id })), 'sand');
});

test('a closed drive\u2019s place gets the newest record, and a try that failed is made again', async () => {
  const s = await many(tmp('app'), {}, { most: 1, idle: 0 }), disk = tmp('disk'), rec = join(disk, 'record.json'); await s.call('create', local()); const { id } = await s.call('drives.add', { name: 'Away', use: 'none' }); await s.call('place.folder', { dir: disk, in: id }); await put(s, 'a.txt', 'a'); await s.call('sync'); await s.call('drives.show', { id: 'first' });
  await s.call('drives.add', { name: 'Later', use: 'none' }); await s.call('drives.add', { name: 'Latest', use: 'none' }); await until(async () => !s.of(id)); rmSync(rec); mkdirSync(rec); await s.copies(); rmSync(rec, { recursive: true }); await s.copies(); assert.equal(JSON.parse(readFileSync(rec, 'utf8')).rev, s.me.record.rev);
});

test('a device whose app is from before drives can be told apart, and stops being one when it is updated', async () => {
  const dir = tmp('app'), old = await single(dir); await old.call('create', local()); await until(async () => (await old.call('state')).devices.length === 1); assert.equal((await old.call('state')).devices[0].drives, undefined); await old.close();
  const s = await many(dir); await until(async () => (await s.call('state')).devices[0]?.drives === 1);
});

test('back on the screen every open drive goes on, not only the one that is shown', async () => {
  const s = await many(), disk = tmp('disk'); await s.call('create', local()); const { id } = await s.call('drives.add', { name: 'Photos', use: 'none' }); await s.call('place.folder', { dir: disk, in: id }); await s.call('sync', { in: id }); await s.call('drives.show', { id: 'first' });
  await put(s, 'a.txt', 'a', { in: id }); await s.call('wake'); await until(async () => (await s.call('drives')).find((d) => d.id === id).waiting === 0);
});
