// The drive and the other apps put small parts together on one storage, each in its own way, also at the same moment and with one
// of them away. Every file still opens afterwards, past the two weeks. ENGINE_TOOL and DRIVE_TEST name the built programs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { b64, memoryPlace, newVaultKey, openVault, ROOT, utf8, vaultKeys } from '../../../core/src/index.js';
import { newName, seal } from '../../../core/src/object.js';
import { deflate } from '../../../core/src/squeeze.js';
import { folderPlace } from '../../../core/src/places/folder.js';
import { quayPlace } from '../../../core/src/places/dockerhub.js';
import { nodePlatform } from '../../../core/src/platform/node.js';
import { createStorage } from '../../../core/src/storage.js';
import { registryStandIn } from '../../../core/test/registry-stand-in.mjs';
import { createHost } from '../../../host/src/server.js';
const DAY = 86_400_000, sha = (b) => createHash('sha256').update(b).digest('hex'), wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), who = { user: 'sam+storage', token: 'example', repo: 'bulk' };
const temp = (t) => { const d = mkdtempSync(join(tmpdir(), 'ms-')); t.after(() => rmSync(d, { recursive: true, force: true, maxRetries: 9, retryDelay: 200 })); return d; };
async function until(what, f, n = 300) { let e; for (let i = 0; i < n; i++) { try { if (await f()) return; } catch (x) { e = x; } await wait(100); } throw new Error(`never came: ${what} ${e?.message ?? ''}`); }
function program(t, path, env, answer) {
  const c = spawn(path, [], { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'inherit'] }), waiting = new Map(), line = []; let n = 0;
  createInterface({ input: c.stdout }).on('line', (l) => { let m; try { m = JSON.parse(l); } catch { return; } const q = m.n === undefined ? line.shift() : waiting.get(m.n); waiting.delete(m.n); if (m.error) q?.no(Object.assign(new Error(m.error), { code: m.code })); else q?.ok(m.ok); });
  t.after(async () => { if (c.exitCode === null && c.signalCode === null) { const end = new Promise((ok) => c.once('exit', ok)); c.kill(); await end; } });
  return (op, o = {}) => new Promise((ok, no) => { const q = { ok, no }; if (answer) { waiting.set(++n, q); c.stdin.write(`${JSON.stringify({ n, op, o })}\n`); } else { line.push(q); c.stdin.write(`${JSON.stringify({ op, ...o })}\n`); } });
}

/** One storage at a registry and in a folder, with many small parts, an app and a drive on it, and a clock for both. */
async function both(t, count = 12) {
  const dir = temp(t), vk = newVaultKey(), q = await registryStandIn(who), disk = join(dir, 'disk'); t.after(q.close); let ahead = 0; const now = () => Date.now() + ahead;
  const app = async (dev) => openVault({ vk, dev, local: memoryPlace(`here ${dev}`), places: [quayPlace({ registry: q.base, ...who, gap: 0 }), folderPlace(disk)], copies: 2, now });
  const drive = async (dev) => { const e = program(t, process.env.ENGINE_TOOL, {}); await e('open', { dev, dir: join(dir, dev), vk: b64(vk) }); await e('ahead', { ms: ahead }); await e('place', { kind: 'quay', base: q.base, ...who, copies: 2 }); await e('place', { kind: 'folder', dir: disk, copies: 2 }); return e; };
  const a = await app('app'), e = await drive('drive'), all = new Map();
  for (let i = 0; i < count; i++) { const b = randomBytes(40_000 + i); const f = await a.add(ROOT, `${i}.bin`, { size: b.length, read: async (x, y) => new Uint8Array(b.subarray(x, y)) }); all.set(f.id ?? f, sha(b)); await a.sync({ together: false }); }
  assert.deepEqual((await e('sync')).errors, []); const live = () => a.tree.packs().filter((n) => a.tree.idle(n) === undefined), tags = () => [...q.tags.keys()].filter((x) => /^p[a-z2-7]{26}\./.test(x)).length; assert.equal(live().length, count);
  /** A device that has nothing yet reads every file, once as the app and once as the drive. */
  const whole = async (when) => { const n = await app(`new ${when}`); assert.deepEqual((await n.sync()).errors, []); for (const [id, h] of all) assert.equal(sha(await n.read(id)), h, when); const d = await drive(`new-${when}`); const r = await d('sync'); assert.deepEqual(r.errors, []); assert.equal(r.holes, 0); for (const [id, h] of all) assert.equal((await d('read', { id })).hash, h, when); };
  const settle = async (v, c) => { for (let i = 0; i < 4; i++) { await v.sync(); await v.tidy(); assert.deepEqual((await c('sync')).errors, []); await c('tidy'); } };
  return { a, e, all, vk, disk: folderPlace(disk), live, tags, whole, settle, count, later: async (ms) => { ahead += ms; await e('ahead', { ms: ahead }); } };
}

test('both join the same parts at once, and one of the two is kept by both', async (t) => {
  const s = await both(t); const [x, y] = await Promise.all([s.a.join({ far: true }), s.e('combine')]); assert.equal(x.joined, s.count); assert.equal(y, s.count); await s.whole('joined');
  await s.a.sync(); await s.e('sync'); await s.a.sync(); await Promise.all([s.a.tidy(), s.e('tidy')]); await s.settle(s.a, s.e); assert.equal(s.live().length, 1); assert.equal(s.tags(), s.count + 2); await s.whole('marked');
  await s.later(15 * DAY); await Promise.all([s.a.sync(), s.e('sync')]); await Promise.all([s.a.tidy(), s.e('tidy')]); await s.settle(s.a, s.e); assert.equal(s.tags(), 1); await s.whole('two weeks later');
});

for (const away of ['app', 'drive']) test(`the ${away} is away from the joining until after the two weeks`, async (t) => {
  const s = await both(t); await s.a.join({ far: true }); await s.e('combine'); // the one that is away has not said so to anyone yet
  const here = away === 'drive' ? [() => s.a.sync(), () => s.a.tidy()] : [() => s.e('sync'), () => s.e('tidy')]; for (let i = 0; i < 2; i++) for (const f of here) await f(); await s.later(15 * DAY); for (let i = 0; i < 2; i++) for (const f of here) await f(); await s.whole('the other one went on alone');
  await s.settle(s.a, s.e); await s.whole('back again'); await s.later(15 * DAY); await s.settle(s.a, s.e); await s.whole('two weeks after that'); assert.equal(s.live().length, 1); assert.equal(s.tags(), 1);
});

test('a mark of an older day does not end the two weeks of a newer one, in whatever order they come', async (t) => {
  const s = await both(t, 8), [m, n] = s.live(), day = Date.now(), { obj } = vaultKeys(s.vk); let k = 1;
  for (const [dev, x, y] of [['x', day, day - 30 * DAY], ['y', day - 30 * DAY, day]]) { const name = newName('l'); await s.disk.put(name, seal(obj, name, await deflate(utf8(JSON.stringify({ v: 1, dev, seq: 1, ops: [{ o: 'idle', p: m, t: [x, k++, dev] }, { o: 'idle', p: n, t: [y, k++, dev] }] }))))); }
  await s.e('sync'); await s.a.sync(); const c = await s.e('packs'); for (const x of [m, n]) { assert.equal(c[x], day); assert.equal(s.a.tree.idle(x), day); }
});

test('one device of the account has its turn, and the others wait for it', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ms-')), host = await createHost({ dir: join(dir, 'host'), open: true }), { port } = await host.listen(0, '127.0.0.1'), q = await registryStandIn(who); t.after(q.close); const base = `http://127.0.0.1:${port}`, home = join(dir, 'desk'), disk = join(dir, 'disk'); mkdirSync(home); mkdirSync(disk);
  const account = { email: 'sam@example.com', password: 'three small boats at noon', host: { kind: 'own', base } }, secret = { put: async (x) => x, get: async (x) => x }, quay = { registry: q.base, gap: 0 };
  const e = program(t, process.env.DRIVE_TEST, { TALK: home, CONFIG: JSON.stringify({ quay, joinAfter: 300 }) }, true); t.after(() => host.close()); await e('create', { ...account, invite: '' }); await e('place.quay', who); await e('place.folder', { dir: disk }); const own = (await e('state')).places.find((p) => p.kind === 'host').id; await e('place.off', { id: own });
  const app = await createStorage(nodePlatform({ dir: join(dir, 'app'), secret, name: 'Other', config: { quay, joinPace: 0 } }), { cost: { ops: 2, mem: 64 << 20 }, emit: () => {} }); t.after(() => app.close());
  // The native drive must release its open database before the folder goes away.
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 9, retryDelay: 200 }));
  await app.call('signIn', account);
  const say = (joining) => app.inside.change((d) => ({ ...d, joining })), turn = async () => { await app.call('sync'); return app.me.data.joining; }; await say({ dev: 'somebody else', until: Date.now() + 600_000 });
  const made = new Map(); for (let i = 0; i < 10; i++) { const b = randomBytes(30_000 + i); writeFileSync(join(home, 'Material Storage', `${i}.bin`), b); made.set(`${i}.bin`, sha(b)); await e('drive.look'); await until('it is up', async () => { const l = await e('@look', { path: `${i}.bin` }); return l?.inSync; }); }
  await app.call('sync'); const live = () => app.vault.tree.packs().filter((n) => app.vault.tree.idle(n) === undefined).length, before = live(); assert.ok(before >= 8, String(before));
  for (let i = 0; i < 6; i++) { await e('sync'); await wait(250); } await app.call('sync'); assert.equal(live(), before, 'somebody else has the turn'); assert.equal((await turn()).dev, 'somebody else');
  await say({ dev: 'somebody else', until: Date.now() - 1 }); const desk = app.me.data.devices.find((x) => x.name !== 'Other').id; 
  await until('the drive says that it is its turn', async () => { await e('sync'); await app.inside.fresh(); return app.me.data.joining.dev === desk; }); const { until: end } = app.me.data.joining; assert.ok(end > Date.now() + 15 * 60_000 && end <= Date.now() + 20 * 60_000);
  for (let i = 0; i < 3; i++) await app.call('sync'); assert.equal((await turn()).dev, desk, 'the app waits for its own turn'); await until('few are left', async () => { await e('sync'); await app.vault.sync(); return live() <= 2; });
  assert.ok((await app.call('state')).sync.errors.length === 0); const items = (await app.call('list')).items; assert.equal(items.length, made.size); for (const x of items) assert.equal(sha(await app.call('read', { id: x.id })), made.get(x.name)); assert.deepEqual((await e('drive.now')).sync.errors, []);
});
