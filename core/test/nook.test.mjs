// The private vault: its lock, what shows while it is closed, and that moving in and out never loses a file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStorage } from '../src/storage.js';
import { nodePlatform } from '../src/platform/node.js';
import { codeTrouble, hiddenNames, NOOK, TRIES } from '../src/nook.js';
import { isName, open as openObject } from '../src/object.js';
import { openWithRecovery, readData } from '../src/record.js';
import { random } from '../src/sodium.js';
import { createHost } from '../../host/src/server.js';
import { registryStandIn } from './registry-stand-in.mjs';

const cost = { ops: 2, mem: 64 << 20 }, PW = 'purple otters dance 41', PIN = '482915', tmp = (n) => mkdtempSync(join(tmpdir(), `ms-${n}-`));
const secret = { put: async (t) => Buffer.from(t).toString('base64'), get: async (t) => Buffer.from(t, 'base64').toString() };
const open = []; test.afterEach(async () => { for (const x of open.splice(0)) await x.close?.(); });
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), until = async (f, what, ms = 15_000) => { for (const end = Date.now() + ms; ;) { const v = await f(); if (v) return v; if (Date.now() > end) assert.fail(`Never happened: ${what}`); await wait(20); } };
const clock = () => { let more = 0; return Object.assign(() => Date.now() + more, { add: (ms) => { more += ms; } }); };
async function app(dir = tmp('app'), more = {}, now) { const events = [], s = await createStorage({ ...nodePlatform({ dir, secret, name: 'Test', ...more }), ...(more.look ? { look: more.look } : {}) }, { cost, now, emit: (n, v) => events.push([n, v]) }); open.push(s); return Object.assign(s, { dir, events, ended: (id) => until(async () => { const w = (await s.call('work')).find((x) => x.id === id); return !w || w.ended ? w ?? {} : null; }, 'the work ends') }); }
const local = (o = {}) => ({ email: 'a@b.co', password: PW, host: { kind: 'device' }, ...o });
async function make(a, kind = 'pin', code = PIN) { const { sheet } = await a.call('nook.plan', { kind, code }); await a.call('nook.make', { last: sheet.slice(-4) }); return sheet; }
const door = async (a) => (await a.call('state')).nook, text = async (a, id) => Buffer.from(await a.call('read', { id })).toString();
const shut = async (a) => { await a.call('nook.shut'); await until(async () => !(await door(a)).busy && !(await door(a)).open, 'the door closes'); };
/** The parts in a folder that is a storage place, by name. */
const partsIn = (dir) => new Map(files(dir).map((f) => [f.split(/[\\/]/).at(-1), f]).filter(([n]) => isName(n)));
const files = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));
async function host() { const h = await createHost({ dir: tmp('host') }); open.push(h); const { port } = await h.listen(0, '127.0.0.1'); return { kind: 'own', base: `http://127.0.0.1:${port}` }; }

test('names of its parts look like all others, and only its key knows them', () => {
  const a = hiddenNames(random(32)), b = hiddenNames(random(32));
  for (const kind of ['p', 'l']) for (let i = 0; i < 200; i++) { const n = a.make(kind), out = a.out(n); assert.ok(isName(n) && isName(out)); assert.equal(out[0], 'p'); assert.equal(a.in(out), n); assert.equal(b.in(out), ''); }
  assert.equal(a.in('l'.padEnd(27, 'a')), ''); assert.equal(a.in('nothing'), '');
});

test('weak codes are refused, and the password of the account is not a second lock', async () => {
  for (const c of ['12345', '123456', '000000', '987654', '12a456', '1234567890123']) assert.ok(codeTrouble('pin', c), c); assert.equal(codeTrouble('pin', PIN), ''); assert.ok(codeTrouble('password', 'short')); assert.equal(codeTrouble('password', 'long enough'), '');
  const a = await app(); await a.call('create', local()); await assert.rejects(a.call('nook.plan', { kind: 'password', code: PW }), /password of your account/); await assert.rejects(a.call('nook.plan', { kind: 'face', code: 'x' }), /Choose a password or a PIN/);
  const { sheet } = await a.call('nook.plan', { kind: 'pin', code: PIN }); await assert.rejects(a.call('nook.make', { last: 'AAA1' }), /last group/); assert.equal((await door(a)).made, false); await a.call('nook.make', { last: sheet.slice(-4).toLowerCase() }); assert.equal((await door(a)).open, true);
  await assert.rejects(a.call('nook.plan', { kind: 'pin', code: PIN }), /already/);
});

test('while it is closed nothing anywhere tells a name, a number or a content', async () => {
  const a = await app(), disk = tmp('disk'), src = tmp('src'), NAME = 'Zanzibar passport', INSIDE = 'the quick content nobody may read', found = []; await a.call('create', local()); await a.call('place.folder', { dir: disk }); await a.call('write', { name: 'plain.txt', text: 'for everybody' }); await make(a);
  const dir = (await a.call('folder', { parent: NOOK, name: `${NAME} papers` })).id, { id } = await a.call('write', { parent: dir, name: `${NAME}.txt`, text: INSIDE }); await a.call('mark', { ids: [id], field: 'star', value: true }); await a.call('mark', { ids: [id], field: 'tags', value: [`${NAME} tag`] });
  writeFileSync(join(src, `${NAME} photo.jpg`), INSIDE); await a.ended((await a.call('bring', { parent: NOOK, from: { paths: [join(src, `${NAME} photo.jpg`)] } })).work); const gone = (await a.call('write', { parent: NOOK, name: `${NAME} old.txt`, text: 'x' })).id; await a.call('trash', { ids: [gone] });
  await a.call('draft.keep', { key: 'd1', id, name: `${NAME}.txt`, base: null, bytes: new TextEncoder().encode(INSIDE) }); await a.ended((await a.call('send', { ids: [id], to: { dir: tmp('out') } })).work);
  assert.equal((await a.call('list', { id: NOOK })).items.length, 2); assert.equal((await a.call('nook.bin')).length, 1); assert.equal((await a.call('draft.list')).length, 1); assert.equal((await door(a)).files, 2); await a.call('sync');
  // Every request that only looks, with nothing and with the ids of what is inside, first open and then closed.
  const looks = a.asks.filter((n) => /^(state|formats|list|item|recent|starred|bin|everything|folders|twins|clashes|read|work|shares|chats|chat\.open|draft\.(list|open)|web\.list|nook\.(everything|bin|knock)|vpn\.read|host\.look)$/.test(n)); assert.ok(looks.length > 18, looks.join());
  const ask = async () => { const out = []; for (const n of looks) for (const o of [{}, { id }, { id: dir }, { id: NOOK }, { parent: dir, names: [`${NAME}.txt`.toUpperCase()] }, { key: 'd1' }]) try { const v = await a.call(n, o); out.push([n, JSON.stringify(v, (k, x) => (x instanceof Uint8Array ? Buffer.from(x).toString() : x))]); } catch (e) { out.push([n, e.message]); } return out; };
  const tells = (s) => /zanzibar/i.test(s) || s?.includes(INSIDE);
  // Open: the ordinary lists still know nothing of it, and lists of work have no names.
  for (const [n, s] of await ask()) if (['recent', 'starred', 'bin', 'everything', 'folders', 'twins', 'work', 'state', 'shares', 'web.list', 'chats'].includes(n)) assert.ok(!tells(s), `${n} tells it while open`);
  await shut(a); for (const [n, s] of await ask()) if (tells(s)) found.push(n); assert.deepEqual(found, []);
  const d = await door(a); assert.equal(d.files, undefined); assert.equal(d.bytes, undefined);
  // What was told to the screens on the way, except where the finished file of a person's own download went.
  for (const [n, v] of a.events) if (n !== 'sent') assert.ok(!tells(JSON.stringify(v)), `the news "${n}" tells it`); assert.ok(a.events.filter(([n]) => n === 'sent').every(([, v]) => v.own));
  for (const f of [...files(a.dir), ...files(disk)]) { assert.ok(!/zanzibar/i.test(f), f); const b = readFileSync(f); assert.ok(!/zanzibar/i.test(b.toString('latin1')) && !b.includes(INSIDE), f); }
  await assert.rejects(a.call('write', { id, text: 'x' }), /not there/); await assert.rejects(a.call('nook.everything'), /closed/); await assert.rejects(a.call('nook.sheet', { old: PIN }), /closed/);
  await a.call('nook.open', { code: PIN }); assert.equal(await text(a, id), INSIDE); assert.equal((await a.call('item', { id })).in, NOOK); assert.deepEqual((await a.call('item', { id })).path.map((x) => x.name), [`${NAME} papers`, `${NAME}.txt`]);
});

test('the key of the account opens none of it, and a place cannot tell its parts from the others', async () => {
  const a = await app(), disk = tmp('disk'), { sheet } = await a.call('create', local()); await a.call('place.folder', { dir: disk }); const own = await make(a); await a.call('write', { parent: NOOK, name: 'inside.txt', text: 'x'.repeat(200_000) }); await a.call('write', { name: 'outside.txt', text: 'y' }); await a.call('sync'); await a.call('sync');
  const at = partsIn(disk), names = [...at.keys()], known = new Set([...a.vault.tree.packs()]), strange = names.filter((n) => n[0] === 'p' && !known.has(n)); assert.ok(strange.length >= 2, 'its parts are there'); for (const n of names) assert.ok('pl'.includes(n[0]));
  for (const n of strange) assert.throws(() => openObject(a.vault.keys.obj, n, readFileSync(at.get(n))));
  // Every list of changes among them that has the letter of one belongs to the account itself.
  for (const n of names) if (n[0] === 'l') openObject(a.vault.keys.obj, n, readFileSync(at.get(n)));
  // The copy of the record at the place, opened with the recovery key of the account: there is no way in for a PIN, and the other one does not fit.
  const copy = JSON.parse(readFileSync(join(disk, 'record.json'), 'utf8')), { vk, data } = openWithRecovery(copy, sheet); assert.ok(data.nook); assert.deepEqual(Object.keys(data.nook.shut.slots), ['recovery']); assert.equal(data.nook.shut.kdf, undefined); assert.throws(() => readData(data.nook.shut, vk)); assert.throws(() => openWithRecovery(data.nook.shut, sheet)); assert.ok(openWithRecovery(data.nook.shut, own).vk);
  // A check of every part finds no fault in parts that it does not know.
  const w = await a.ended((await a.call('check')).work); assert.equal(w.state, 'done', w.error); assert.deepEqual(a.events.filter(([n]) => n === 'checked').at(-1)[1], { bad: 0, lost: 0, unread: 0 });
});

test('a PIN has ten tries on a device, with waits, and then only the recovery code opens it', async () => {
  const now = clock(), a = await app(undefined, {}, now); await a.call('create', local()); const sheet = await make(a), { id } = await a.call('write', { parent: NOOK, name: 'a.txt', text: 'still here' }); await shut(a);
  const wrong = () => a.call('nook.open', { code: '555444' }); for (let i = 1; i <= 4; i++) await assert.rejects(wrong(), (e) => e.code === 'wrong' && e.left === TRIES - i);
  await a.call('nook.open', { code: PIN }); await shut(a); assert.equal((await door(a)).left, undefined); // the right one starts the count again
  for (let i = 1; i <= TRIES; i++) { await assert.rejects(wrong(), (e) => e.code === (i === TRIES ? 'over' : 'wrong'), `try ${i}`); if (i >= 5 && i < TRIES) { await assert.rejects(a.call('nook.open', { code: PIN }), (e) => e.code === 'wait', `wait after ${i}`); now.add(16 * 60_000); } }
  await assert.rejects(a.call('nook.open', { code: PIN }), (e) => e.code === 'code'); assert.equal((await door(a)).here, false); await assert.rejects(a.call('nook.recover', { sheet: `${sheet.slice(0, -4)}AAAA`, code: '739105' }), /not the recovery code/);
  await a.call('nook.recover', { sheet, code: '739105' }); assert.equal(await text(a, id), 'still here'); await shut(a); await a.call('nook.open', { code: '739105' }); assert.equal(await text(a, id), 'still here');
});

test('the count goes down before a try, so ending the app in the middle wins nothing', async () => {
  const dir = tmp('app'); let slow = null; const a = await app(dir, { secret: { ...secret, get: async (t) => { if (slow) await slow; return secret.get(t); } } }); await a.call('create', local()); await make(a); await shut(a);
  let go; slow = new Promise((ok) => { go = ok; }); const t = a.call('nook.open', { code: '555444' }).catch(() => {}); await until(() => files(dir).some((f) => { /* the next one is being written beside it */ if (!/nook/.test(f)) return false; try { return JSON.parse(readFileSync(f, 'utf8')).left === TRIES - 1; } catch { return false; } }), 'the count is written'); go(); await t;
});

test('a password opens it on a second device, a PIN needs the recovery code there once', async () => {
  const at = await host(), a = await app(), b = await app(); await a.call('create', local({ host: at })); const sheet = await make(a), { id } = await a.call('write', { parent: NOOK, name: 'a.txt', text: 'on both' }); await a.call('sync');
  await b.call('signIn', local({ host: at })); await b.call('sync'); let d = await door(b); assert.deepEqual([d.made, d.open, d.here, d.kind], [true, false, false, 'pin']); await assert.rejects(b.call('nook.open', { code: PIN }), (e) => e.code === 'code');
  await b.call('nook.recover', { sheet, code: '739105' }); await b.call('sync'); assert.equal(await text(b, id), 'on both'); await a.call('nook.open', { code: PIN }); await shut(a); await assert.rejects(a.call('nook.open', { code: '739105' }), /not the PIN/);
  // From a PIN to a password: it holds everywhere, and the PINs of the other devices end.
  await b.call('nook.code', { old: '739105', kind: 'password', code: 'green kites at noon' }); await a.call('sync'); d = await door(a); assert.deepEqual([d.kind, d.here], ['password', true]); await a.call('nook.open', { code: 'green kites at noon' }); assert.equal(await text(a, id), 'on both');
  // A new recovery code ends the old one.
  const { sheet: next } = await a.call('nook.sheet', { old: 'green kites at noon' }); await a.call('nook.sheetKept', { last: next.slice(-4) }); await b.call('sync'); await shut(b); await assert.rejects(b.call('nook.recover', { sheet, code: 'another one here' }), /not the recovery code/); await b.call('nook.recover', { sheet: next, code: 'another one here' }); assert.equal(await text(b, id), 'on both');
});

test('moving in: the file stays until the new copy is safe, then it is gone with its versions, its links and its name', async () => {
  const a = await app(), disk = tmp('disk'); await a.call('create', local()); await a.call('place.folder', { dir: disk }); const { id } = await a.call('write', { name: 'Lease.txt', text: 'first' }), other = (await a.call('write', { name: 'Shopping.txt', text: 'eggs' })).id; await a.call('write', { id, text: 'second' }); await a.call('mark', { ids: [id], field: 'star', value: true }); await a.call('sync');
  const box = (await a.call('folder', { name: 'Box' })).id, deep = (await a.call('write', { parent: box, name: 'deep.txt', text: 'deep' })).id, old = (await a.call('write', { parent: box, name: 'binned.txt', text: 'binned' })).id; await a.call('trash', { ids: [old] }); await make(a);
  // The place refuses for now: nothing may go.
  const place = a.vault.places[0], put = place.put; place.put = async () => { throw new Error('No connection.'); }; const r = await a.call('move', { ids: [id, box], parent: NOOK }); assert.equal(r.count, 2); assert.equal((await a.ended(r.work)).state, 'done'); await a.call('sync'); assert.ok(a.vault.item(id) && a.vault.item(deep), 'still in the normal files'); assert.equal((await door(a)).moving.length, 2);
  place.put = put; await until(async () => { await a.call('sync'); return !a.vault.item(id) && !a.vault.item(box); }, 'the old copies leave'); assert.equal((await door(a)).moving.length, 0);
  const l = (await a.call('list', { id: NOOK })).items, x = l.find((y) => y.name === 'Lease.txt'), y = l.find((z) => z.name === 'Box'); assert.equal(x.star, true); assert.equal(x.versions, 2); assert.equal(await text(a, x.id), 'second'); const h = (await a.call('item', { id: x.id })).history; assert.equal(Buffer.from(await a.call('read', { id: x.id, version: h[1].id })).toString(), 'first');
  assert.deepEqual((await a.call('list', { id: y.id })).items.map((z) => z.name), ['deep.txt']); assert.deepEqual((await a.call('nook.bin')).map((z) => z.name), ['binned.txt']); assert.equal(await text(a, other), 'eggs');
  // Its name is in no list of the account any more, at the place and here, and a new device sees none of it.
  await a.call('sync'); const { text: say } = await import('../src/bytes.js'), { inflate } = await import('../src/squeeze.js'); const lists = [...partsIn(disk)].filter(([q]) => q[0] === 'l'); assert.ok(lists.length); for (const [n, f] of lists) assert.ok(!/Lease|deep\.txt/.test(say(await inflate(openObject(a.vault.keys.obj, n, readFileSync(f))))), n);
});

test('a file that changed while it moved in stays, and both are kept', async () => {
  const a = await app(), disk = tmp('disk'); await a.call('create', local()); await a.call('place.folder', { dir: disk }); const { id } = await a.call('write', { name: 'a.txt', text: 'one' }); await make(a); const place = a.vault.places[0], put = place.put; place.put = async () => { throw new Error('No connection.'); };
  await a.ended((await a.call('move', { ids: [id], parent: NOOK })).work); await a.call('write', { id, text: 'two' }); place.put = put; await until(async () => { await a.call('sync'); return !(await door(a)).moving.length; }, 'the move is settled'); assert.equal(await text(a, id), 'two'); assert.equal(await text(a, (await a.call('list', { id: NOOK })).items[0].id), 'one'); assert.ok(a.events.some(([n, v]) => n === 'nook' && v.changed));
});

test('a move that was cut off goes on after a restart, also while the vault is closed', async () => {
  const a = await app(), disk = tmp('disk'); await a.call('create', local()); await a.call('place.folder', { dir: disk }); const body = randomBytes(3 << 20), src = tmp('src'); writeFileSync(join(src, 'big.bin'), body); await a.ended((await a.call('bring', { from: { paths: [join(src, 'big.bin')] } })).work); await a.call('sync'); const id = a.vault.find('big.bin'); await make(a);
  const place = a.vault.places[0]; place.put = async () => { throw new Error('No connection.'); }; await a.ended((await a.call('move', { ids: [id], parent: NOOK })).work); await shut(a); await a.close();
  const b = await app(a.dir); assert.equal((await door(b)).open, false); assert.ok(b.vault.item(id)); assert.ok((await door(b)).sending > 0); await until(async () => { await b.call('sync'); return !b.vault.item(id); }, 'it ends without the key'); assert.equal((await door(b)).open, false); assert.equal((await door(b)).sending, 0);
  await b.call('nook.open', { code: PIN }); assert.ok(Buffer.from(await b.call('read', { id: (await b.call('list', { id: NOOK })).items[0].id })).equals(body));
  // Another device gets it from the place alone.
  const { rmSync } = await import('node:fs'); await b.close(); for (const d of readdirSync(join(a.dir, 'files'))) rmSync(join(a.dir, 'files', d), { recursive: true }); const c = await app(a.dir); await c.call('sync'); await c.call('nook.open', { code: PIN }); await c.call('sync'); assert.ok(Buffer.from(await c.call('read', { id: (await c.call('list', { id: NOOK })).items[0].id })).equals(body));
});

test('moving out, taking everything out, and copies in both directions', async () => {
  const a = await app(), disk = tmp('disk'); await a.call('create', local()); await a.call('place.folder', { dir: disk }); await make(a); const { id } = await a.call('write', { parent: NOOK, name: 'a.txt', text: 'mine' }), dir = (await a.call('folder', { parent: NOOK, name: 'D' })).id; await a.call('write', { parent: dir, name: 'b.txt', text: 'bb' }); await a.call('sync');
  await assert.rejects(a.call('share', { id }), /private vault/); await assert.rejects(a.call('move', { ids: [dir], parent: dir }), /into itself/); await a.call('move', { ids: [id], parent: dir }); assert.equal((await a.call('item', { id })).path[0].name, 'D');
  await a.ended((await a.call('copy', { ids: [id], parent: 'root' })).work); assert.ok(a.vault.find('a.txt')); assert.equal(await text(a, id), 'mine'); await a.call('forget', { ids: [a.vault.find('a.txt')] });
  await a.ended((await a.call('nook.takeAllOut')).work); await until(async () => { await a.call('sync'); return !(await a.call('list', { id: NOOK })).items.length; }, 'the vault is empty'); assert.equal(await text(a, a.vault.find('D/b.txt')), 'bb'); assert.equal(await text(a, a.vault.find('D/a.txt')), 'mine');
});

test('a shared link to a file is named first and stopped with a yes, and unsaved changes hold the move', async () => {
  const at = await host(), a = await app(); await a.call('create', local({ host: at })); const { id } = await a.call('write', { name: 'a.txt', text: 'mine' }); await a.call('sync'); await make(a); await a.call('share', { id }); await assert.rejects(a.call('move', { ids: [id], parent: NOOK }), (e) => e.code === 'shared' && e.left === 1); assert.ok(a.vault.item(id));
  await a.call('draft.keep', { key: 'k', id, name: 'a.txt', base: null, bytes: new Uint8Array(3) }); await assert.rejects(a.call('move', { ids: [id], parent: NOOK, stop: true }), (e) => e.code === 'unsaved'); assert.equal((await a.call('shares')).length, 1); await a.call('draft.drop', { key: 'k' });
  await a.ended((await a.call('move', { ids: [id], parent: NOOK, stop: true })).work); assert.equal((await a.call('shares')).length, 0);
});

test('closing waits for running work behind the closed door, and time, leaving and the lock of the app close it', async () => {
  const now = clock(); let go, more = new Promise((ok) => { go = ok; }); const a = await app(undefined, { look: async () => ({ files: 1, folders: 0, bytes: 4, title: 'x', entries: (async function* () { yield { kind: 'file', path: ['slow.txt'], mtime: 1, source: { size: 4, read: async () => { await more; return new Uint8Array([1, 2, 3, 4]); } } }; })() }) }, now);
  await a.call('create', local()); await make(a); const r = await a.call('bring', { parent: NOOK, from: { paths: ['x'] } }); await until(async () => (await a.call('work')).some((w) => w.id === r.work && w.state === 'running'), 'it runs'); await a.call('nook.shut'); assert.deepEqual([(await door(a)).open, (await door(a)).busy], [false, true]); await assert.rejects(a.call('list', { id: NOOK }), /closed/); go(); assert.equal((await a.ended(r.work)).state, 'done'); await until(async () => !(await door(a)).busy, 'the key goes');
  await a.call('nook.open', { code: PIN }); assert.deepEqual((await a.call('list', { id: NOOK })).items.map((x) => x.name), ['slow.txt']); await a.call('nook.set', { minutes: 3 }); now.add(2 * 60_000); await a.call('nook.touch'); now.add(2 * 60_000); await wait(2300); assert.equal((await door(a)).open, true); now.add(2 * 60_000); await until(async () => !(await door(a)).open, 'it closes by itself');
  await a.call('nook.open', { code: PIN }); await a.call('nook.set', { leave: false }); await a.call('nook.left'); assert.equal((await door(a)).open, true, 'not when the person wants it open'); await a.call('nook.set', { leave: true }); await a.call('nook.left', { busy: true }); assert.equal((await door(a)).open, true); await a.call('nook.left'); await until(async () => !(await door(a)).open, 'leaving closes it');
  await a.call('nook.open', { code: PIN }); await a.call('lock'); assert.equal((await a.call('state')).nook, undefined); await a.call('unlock', { password: PW }); assert.equal((await door(a)).open, false); await assert.rejects(a.call('list', { id: NOOK }), /closed/);
});

test('hidden: the state says nothing, a word or holding the name opens the door, and wrong words say the same as no vault', async () => {
  const a = await app(); await a.call('create', local()); assert.deepEqual(await a.call('nook.knock', { word: 'grandmother' }), { yes: false }); assert.deepEqual(await a.call('nook.knock', { held: true }), { yes: false }); await make(a); await assert.rejects(a.call('nook.hide', { on: true, word: 'abc' }), /4 letters/); await a.call('nook.hide', { on: true, word: 'Grandmother ' }); await shut(a);
  const d = await door(a); assert.deepEqual([d.made, d.hidden, d.kind], [false, true, undefined]); assert.deepEqual(await a.call('nook.knock', { word: 'grandmothe' }), { yes: false }); assert.deepEqual(await a.call('nook.knock', { word: 'grandMOTHER' }), { yes: true }); assert.equal((await door(a)).made, true); await a.call('nook.open', { code: PIN }); const { id } = await a.call('write', { name: 'moves.txt', text: 'x' }); await a.ended((await a.call('move', { ids: [id], parent: NOOK })).work); await shut(a); assert.equal((await door(a)).made, false, 'hidden again after closing'); assert.ok(!/vault|nook/i.test(JSON.stringify(await a.call('work')).replace(/"nook":\{"made":false.*?\}/g, '')), 'work does not name it'); assert.deepEqual(await a.call('nook.knock', { held: true }), { yes: true });
});

test('a face is an extra way in, made by the device, and never the only one', async () => {
  const kept = new Map(); let answer = { yes: true }; const face = { keep: async ({ id, text: t }) => (answer.yes ? (kept.set(id, t), { yes: true, box: 'kept there' }) : answer), open: async ({ id, box }) => { assert.equal(box, 'kept there'); return answer.yes ? { yes: true, text: kept.get(id) } : answer; }, drop: async ({ id }) => { kept.delete(id); } };
  const a = await app(undefined, { face }); await a.call('create', local()); const sheet = await make(a), { id } = await a.call('write', { parent: NOOK, name: 'a.txt', text: 'x' }); assert.deepEqual(await a.call('nook.faceOn'), { yes: true }); await shut(a); answer = { yes: false, why: 'cancel' }; assert.equal((await a.call('nook.face')).yes, false); assert.equal((await door(a)).open, false); answer = { yes: true }; assert.equal((await a.call('nook.face')).yes, true); assert.equal(await text(a, id), 'x');
  await shut(a); answer = { yes: false, why: 'new' }; assert.deepEqual(await a.call('nook.face'), { yes: false, why: 'new' }); assert.equal((await door(a)).faceOn, false); await a.call('nook.open', { code: PIN }); await a.call('nook.faceOn'); await shut(a); await a.call('nook.recover', { sheet, code: '739105' }); assert.equal((await door(a)).faceOn, false, 'the way back in ends a face too'); assert.equal(kept.size, 0);
  answer = { yes: false, why: 'cancel' }; assert.deepEqual(await a.call('nook.faceOn'), { yes: false, why: 'cancel' }); assert.equal((await door(a)).faceOn, false); answer = { yes: true }; await a.call('nook.faceOn'); assert.equal(kept.size, 1); await a.call('nook.end', { old: '739105' }); assert.equal(kept.size, 0, 'erasing it ends its face');
  const b = await app(); await b.call('create', local()); await make(b); assert.equal((await b.call('nook.faceOn')).yes, false);
});

test('a storage place that is let go hands its parts on, and erasing the vault leaves none', async () => {
  const a = await app(), one = tmp('one'), two = tmp('two'); await a.call('create', local()); await a.call('copies', { n: 1 }); await a.call('place.folder', { dir: one }); await make(a); const { id } = await a.call('write', { parent: NOOK, name: 'a.txt', text: 'carried' }); await a.call('sync'); await a.call('sync'); await shut(a); await a.call('place.folder', { dir: two }); await a.call('sync');
  await a.call('place.remove', { id: a.vault.places.find((p) => p.id.endsWith(one)).id, clear: true }); assert.equal(partsIn(one).size, 0); await a.close();
  const b = await app(a.dir); await b.call('nook.open', { code: PIN }); assert.equal(await text(b, id), 'carried'); const before = partsIn(two).size; await assert.rejects(b.call('nook.end', { old: '555444' }), /not the PIN/); await b.call('nook.end', { old: PIN }); assert.equal((await door(b)).made, false); assert.ok(partsIn(two).size < before); assert.deepEqual(await b.vault.strangers(b.vault.places[0]), []); await make(b); assert.equal((await b.call('list', { id: NOOK })).items.length, 0);
});

test('signing out leaves nothing of it on the device', async () => {
  const at = await host(), a = await app(); await a.call('create', local({ host: at })); await make(a); await a.call('write', { parent: NOOK, name: 'a.txt', text: 'x' }); await a.call('sync'); await a.call('signOut'); assert.deepEqual(files(a.dir).filter((f) => /nook|[\\/]files[\\/]/.test(f)), []); mkdirSync(a.dir, { recursive: true });
});

test('files going in are never written down by name outside of it, and a cut is told once it is open again', async () => {
  const gate = new Promise(() => {}), look = () => ({ files: 5, folders: 0, bytes: 5, title: 'Zanzibar trip', entries: (async function* () { for (let i = 0; i < 5; i++) { if (i === 1) { yield { kind: 'file', path: ['Zanzibar bad.jpg'], size: 1, trouble: 'The photo is not on this phone.' }; continue; } if (i === 3) await gate; yield { kind: 'file', path: [`Zanzibar ${i}.jpg`], mtime: 1, source: { size: 1, read: async () => new Uint8Array([i]) } }; } })() });
  const a = await app(undefined, { look }); await a.call('create', local()); await make(a); await a.call('bring', { parent: NOOK, from: { paths: ['/Zanzibar trip'] } }); await until(async () => (await a.call('list', { id: NOOK })).items.length === 2, 'two are in'); await wait(80);
  const seen = async (x) => JSON.stringify([await x.call('work'), await x.call('state'), x.events.filter(([n]) => n !== 'log')]); assert.ok(!(await seen(a)).includes('Zanzibar')); for (const f of files(a.dir)) assert.ok(!readFileSync(f).includes('Zanzibar') && !readFileSync(f).includes(Buffer.from('Zanzibar').toString('base64').slice(0, 10)), f);
  const b = await app(a.dir, { look }); assert.equal((await door(b)).cut, undefined); assert.equal((await b.call('state')).cut, undefined); await b.call('nook.open', { code: PIN }); assert.equal((await door(b)).cut, 5); await b.call('nook.set', { seen: true }); assert.equal((await door(b)).cut, undefined);
  const c = await app(undefined, { look }); await c.call('create', local()); await make(c); await c.call('bring', { parent: NOOK, from: { paths: ['x'] } }); await until(async () => (await c.call('list', { id: NOOK })).items.length === 2, 'two are in');
  await c.call('lock'); assert.equal((await c.call('state')).locked, true); await c.call('unlock', { password: PW }); await c.call('nook.open', { code: PIN }); assert.equal((await door(c)).cut, 5); // a photo that never loads does not hold the lock open
});

test('can the app go? What of it is only here counts, also while it is closed, and a hidden one is not named', async () => {
  const d = await registryStandIn(); open.push(d); const a = await app(tmp('app'), { config: { docker: { registry: d.base, hub: d.base, gap: 0 } } }); await a.call('create', local()); await a.call('key.have', { yes: true }); await a.call('place.docker', { user: 'sam', token: 'a token' }); await a.call('write', { name: 'plain.txt', text: 'x' });
  await make(a); await a.call('nook.hide', { on: true, word: 'open sesame' }); await a.call('sync'); const first = await a.call('leave'); assert.deepEqual([first.yes, first.gone.pin], [true, true], JSON.stringify(first.why));
  const place = a.vault.places[0], put = place.put; let go; const held = new Promise((ok) => { go = ok; }); place.put = async (...x) => { await held; return put.apply(place, x); };
  const { id } = await a.call('write', { parent: NOOK, name: 'Zanzibar.txt', text: 'only here so far' }); assert.ok((await a.call('state')).standing.stamp > first.stamp, 'an open answer knows that it is from before');
  await shut(a); await a.call('nook.knock', { away: true }); const no = await a.call('leave', { fresh: false }); assert.deepEqual(no.why.map((w) => w.code), ['own']); assert.ok(!/zanzibar|nook|vault|"pin"/i.test(JSON.stringify(no)), JSON.stringify(no)); go(); place.put = put; assert.equal((await a.call('leave')).yes, true);
  // The place loses all of it. This device has it and sends it again, without the key.
  const mine = await a.vault.strangers(place); assert.ok(mine.length > 1); for (const n of mine) await place.remove(n); assert.equal((await a.call('leave')).yes, true); const there = new Map(await place.list()); for (const n of mine) assert.ok(there.has(n), n);
  // Words that are not saved count as well, and have no name while it is closed.
  await a.call('nook.open', { code: PIN }); await a.call('draft.keep', { key: 'd1', id, name: 'Zanzibar.txt', base: null, bytes: new Uint8Array([1]) }); assert.deepEqual((await a.call('leave')).why, [{ code: 'draft', n: 1, drafts: [{ id, name: 'Zanzibar.txt' }] }]);
  await shut(a); const closed = await a.call('leave'); assert.deepEqual([closed.why.map((w) => [w.code, w.n]), /zanzibar/i.test(JSON.stringify(closed))], [[['draft', 1]], false]);
});

test('files in it have the same dots, and folders and many picked ones count them', async () => {
  const a = await app(); await a.call('create', local()); await make(a); const dir = (await a.call('folder', { parent: NOOK, name: 'Trip' })).id, { id } = await a.call('write', { parent: dir, name: 'a.txt', text: 'abc' });
  assert.equal((await a.call('item', { id })).stand.dot, 'not'); await a.call('place.folder', { dir: tmp('disk') }); await until(async () => (await a.call('item', { id })).stand.dot === 'up', 'its dot is green'); const all = await a.call('about', { ids: [dir] }), at = Object.values((await a.call('item', { id })).where.each);
  assert.deepEqual([all.files, all.folders, all.size, all.stand.dot, all.in], [1, 1, 3, 'up', [{ id: NOOK, name: '' }]]); assert.deepEqual([at.length, at[0].safe], [1, true]); assert.equal((await a.call('list', { id: NOOK })).items[0].stand.dot, 'up'); assert.equal((await a.call('state')).standing.files, 0, 'the numbers of the account do not tell of it');
  await until(() => a.events.some(([n, v]) => n === 'dots' && v.items?.some(([x, s]) => x === id && s.dot === 'up')), 'the screens hear of its dot');
});

test('signed out behind a face it stays as it is, and goes when that account is taken off this device', async () => {
  const guard = { on: async () => ({ yes: true, bound: false }), ask: async () => ({ yes: true }), drop: async () => {} }, a = await app(tmp('app'), { guard }); await a.call('create', local({ host: await host() })); await make(a); const { id } = await a.call('write', { parent: NOOK, name: 'a.txt', text: 'still here' }); await a.call('face.on'); const before = files(a.dir).filter((f) => isName(f.split(/[\\/]/).at(-1))).length; assert.ok(before > 1);
  await a.call('signOut'); const [{ vault }] = (await a.call('state')).kept; assert.equal((await a.call('kept.open', { vault })).yes, true); await a.call('nook.open', { code: PIN }); assert.equal(await text(a, id), 'still here');
  await a.call('signOut'); await a.call('kept.forget', { vault }); assert.deepEqual(files(a.dir).filter((f) => isName(f.split(/[\\/]/).at(-1)) || /nook/.test(f)), []);
});
