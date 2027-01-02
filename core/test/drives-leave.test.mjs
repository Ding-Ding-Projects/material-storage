// Several drives in one account meet the face and the question whether the app can go: the answer is about all of them, and
// what one account left here behind a face is never touched by another one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDrives } from '../src/drives.js';
import { isName } from '../src/object.js';
import { nodePlatform } from '../src/platform/node.js';
import { createHost } from '../../host/src/server.js';
import { githubStandIn } from './github-stand-in.mjs';

const PW = 'three small boats at noon', cost = { ops: 2, mem: 64 << 20 }, tmp = (n) => mkdtempSync(join(tmpdir(), `ms-dl-${n}-`)), words = (b) => Buffer.from(b).toString();
const secret = { put: async (t) => Buffer.from(t).toString('base64'), get: async (t) => Buffer.from(t, 'base64').toString() };
const open = []; test.afterEach(async () => { for (const x of open.splice(0).reverse()) await x.close?.(); });
/** A phone that ties a key to a yes, and always says yes. */
function guard() { let key = 0; return { on: async () => ({ yes: true, bound: true }), ask: async () => ({ yes: true }), seal: async ({ text, fresh }) => { if (fresh || !key) key++; return `${key}.${Buffer.from(text).toString('base64')}`; }, open: async ({ box }) => { const [k, t] = box.split('.'); return Number(k) === key ? { yes: true, text: Buffer.from(t, 'base64').toString() } : { yes: false, why: 'gone' }; }, drop: async () => { key = 0; } }; }
async function app(more = {}, dir = tmp('app')) { const news = [], s = await createDrives(nodePlatform({ dir, secret, name: 'Phone', ...more }), { cost, emit: (n, v) => news.push([n, v]) }); open.push(s); return Object.assign(s, { dir, news }); }
const put = (s, name, text, o = {}) => s.call('write', { name, text, ...o }), local = { email: 'a@b.co', password: PW, host: { kind: 'device' } };
const parts = (s, id) => { const d = join(s.dir, 'files', id); return existsSync(d) ? readdirSync(d, { recursive: true }).map(String).filter((f) => isName(f.split(/[\\/]/).at(-1))).length : 0; };
const codes = (r) => r.why.map((w) => [w.code, w.drive]), until = async (f) => { for (let i = 0; i < 100; i++) { if (await f()) return; await new Promise((ok) => setTimeout(ok, 50)); } assert.fail('it never came'); };
const gh = async () => { const g = await githubStandIn(); open.push(g); return { g, config: { github: { api: g.base, uploads: g.base, web: g.base, gap: 0 } } }; };

test('the app can go only when every drive says so, whichever is open', async () => {
  const { g, config } = await gh(), s = await app({ config }); await s.call('create', local); await s.call('place.github', { token: g.token }); await s.call('key.have', { yes: true }); await put(s, 'one.txt', 'first'); await s.call('sync');
  let r = await s.call('leave'); assert.deepEqual([r.yes, r.files, r.why], [true, 1, []]);
  // The second drive has no place, so its file is only here. The first one is open and has all it needs.
  const { id } = await s.call('drives.add', { name: 'Photos', use: 'none' }); r = await s.call('leave'); assert.deepEqual([r.yes, codes(r)], [true, []], 'an empty drive keeps nobody waiting');
  await put(s, 'two.txt', 'second'); await s.call('drives.show', { id: 'first' }); r = await s.call('leave'); assert.deepEqual([r.yes, codes(r)], [false, [['place', id]]]);
  await s.call('drives.use', { id, place: s.me.data.places[0].id }); await s.call('sync', { all: true }); r = await s.call('leave'); assert.deepEqual([r.yes, r.files, codes(r)], [true, 2, []]);
  assert.ok((await s.call('state')).standing.stamp <= r.stamp, 'a yes of now is not old'); for (const to of [id, 'first']) { await s.call('drives.show', { id: to }); assert.ok((await s.call('state')).standing.stamp <= r.stamp, 'looking at another drive changes nothing'); }
  await put(s, 'three.txt', 'later', { in: id }); assert.ok((await s.call('state')).standing.stamp > r.stamp, 'a new file in a drive that is not on the screen makes it old');
});

test('the recovery key is asked of the account, and is the same whichever drive is open', async () => {
  const { g, config } = await gh(), s = await app({ config }), { sheet } = await s.call('create', local); await s.call('place.github', { token: g.token }); await s.call('drives.add', { name: 'Photos' }); await put(s, 'a.txt', 'x'); await s.call('sync', { all: true });
  let r = await s.call('leave'); assert.deepEqual(codes(r), [['key', s.me.vault]]); await s.call('key.check', { sheet }); assert.equal((await s.call('state')).key.how, 'typed'); r = await s.call('leave'); assert.equal(r.yes, true, JSON.stringify(r.why));
});

test('an account behind a face keeps every drive, also what was not sent, and another account that signs out does not touch them', async () => {
  const home = async () => { const h = await createHost({ dir: tmp('host') }); open.push(h); const { port } = await h.listen(0, '127.0.0.1'); return { kind: 'own', base: `http://127.0.0.1:${port}` }; }, host = await home(), s = await app({ guard: guard() });
  await s.call('create', { email: 'a@b.co', password: PW, host }); const { id } = await s.call('drives.add', { name: 'Photos', use: 'none' }), file = await put(s, 'only.txt', 'only here'), vault = s.me.vault; assert.equal((await s.call('face.on')).yes, true);
  await s.call('signOut'); assert.equal((await s.call('state')).signedIn, false); assert.ok(parts(s, id) > 0, 'kept behind the face');
  await s.call('create', { email: 'c@d.co', password: PW, host: await home() }); const other = (await s.call('drives.add', { name: 'Theirs', use: 'none' })).id; await put(s, 'theirs.txt', 'x'); assert.ok(parts(s, other) > 0);
  await s.call('signOut', { forget: true }); assert.equal(parts(s, other), 0, 'its own drive goes'); assert.ok(parts(s, id) > 0, 'the drive of the account behind the face stays');
  assert.equal((await s.call('kept.open', { vault })).yes, true); assert.deepEqual((await s.call('drives')).map((d) => d.name), ['', 'Photos']); assert.equal(words(await s.call('read', { in: id, id: file.id })), 'only here');
  // Forgetting it takes every drive.
  await s.call('signOut'); await s.call('kept.forget', { vault }); assert.equal(parts(s, id), 0);
});

test('a list of drives that an older version kept for all accounts is taken over without losing one', async () => {
  const s = await app(); await s.call('create', local); const { id } = await s.call('drives.add', { name: 'Photos', use: 'none' }); await put(s, 'a.txt', 'x'); const { kv } = nodePlatform({ dir: s.dir, secret }), at = `drives here ${s.me.vault}`; await s.close();
  await kv.delete(at); await kv.set('drives here', [id, 'of another account']); const t = await app({}, s.dir); assert.deepEqual(await kv.get(at), [id]); assert.deepEqual(await kv.get('drives here'), ['of another account']); assert.equal((await t.call('drives')).length, 2);
});

test('only the dots of the open drive are told', async () => {
  const { g, config } = await gh(), s = await app({ config }); await s.call('create', local); await s.call('place.github', { token: g.token }); const one = (await put(s, 'one.txt', 'first')).id, { id } = await s.call('drives.add', { name: 'Photos' }), two = (await put(s, 'two.txt', 'second')).id, told = () => s.news.filter(([n]) => n === 'dots').flatMap(([, v]) => (v.items ?? []).map(([x]) => x));
  await s.call('sync', { all: true }); await new Promise((ok) => setTimeout(ok, 300)); s.news.length = 0; await s.call('list'); await put(s, 'two.txt', 'again', { id: two }); await put(s, 'one.txt', 'again', { id: one, in: 'first' }); await until(() => told().includes(two) || s.news.some(([n, v]) => n === 'dots' && v.all)); await s.call('sync', { all: true }); await new Promise((ok) => setTimeout(ok, 300)); assert.ok(!told().includes(one));
});
