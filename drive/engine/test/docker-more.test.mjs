// More than one repository at Docker Hub, with the C++ engine and the core of the other apps on one storage.
// ENGINE_TOOL names the built engine-tool. The registry is a stand-in on this computer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { b64, bytesSource, memoryPlace, newVaultKey, openVault, ROOT } from '../../../core/src/index.js';
import { dockerPlace } from '../../../core/src/places/dockerhub.js';
import { registryStandIn } from '../../../core/test/registry-stand-in.mjs';

const TOOL = process.env.ENGINE_TOOL; if (!TOOL) throw new Error('ENGINE_TOOL is not set');
const sha = (b) => createHash('sha256').update(b).digest('hex'), ONE = 'sam/material-storage-files', TWO = `${ONE}_more-2`, THREE = `${ONE}_more-3`, LIMIT = 10;
function tool(t) {
  const c = spawn(TOOL, [], { stdio: ['pipe', 'pipe', 'inherit'] }), waiting = []; createInterface({ input: c.stdout }).on('line', (l) => waiting.shift()?.ok(JSON.parse(l))); c.on('exit', () => { for (const w of waiting) w.no(new Error('The engine stopped.')); }); t.after(() => c.kill());
  return (op, o = {}) => new Promise((ok, no) => { waiting.push({ ok, no }); c.stdin.write(`${JSON.stringify({ op, ...o })}\n`); }).then((a) => { if ('ok' in a) return a.ok; throw Object.assign(new Error(a.error), { code: a.code }); });
}
async function world(t, o) {
  const r = await registryStandIn(o), dir = mkdtempSync(join(tmpdir(), 'ms-')), vk = newVaultKey(); let k = 0; t.after(() => { r.close(); rmSync(dir, { recursive: true, force: true }); });
  const place = (x = {}) => dockerPlace({ user: 'sam', token: 'a token', registry: r.base, hub: r.base, gap: 0, limit: LIMIT, table: async () => ({ images: [], about: { short: 'short', full: 'full' } }), ...x });
  const cpp = async (x = {}) => { const e = tool(t), dev = `cpp${++k}`; await e('open', { vk: b64(vk), dev, dir: join(dir, dev) }); await e('place', { kind: 'docker', base: r.base, user: 'sam', token: 'a token', limit: LIMIT, ...x }); return e; };
  const js = (x) => openVault({ vk, dev: `js${++k}`, local: memoryPlace(), places: [place(x)], copies: 1 });
  const add = (e, name, b) => { const f = join(dir, 'x'); writeFileSync(f, b); return e('add', { parent: ROOT, name, file: f }); };
  return { r, dir, vk, place, cpp, js, add, count: (n) => (r.repos.has(n) ? r.real(r.repos.get(n)).length : 0), most: () => Math.max(0, ...Object.entries(r.most).filter(([n]) => n !== ONE).map(([, n]) => n)) };
}
const good = async (e) => assert.deepEqual((await e('sync')).errors, []);

test('the drive makes the next repositories, and every reader of both engines finds them', async (t) => {
  const { r, place, cpp, js, add, most } = await world(t), e = await cpp(), files = new Map(); for (let i = 0; i < 22; i++) { const b = randomBytes(70_000 + i); files.set(await add(e, `f${i}`, b), b); await good(e); }
  assert.ok(r.repos.has(THREE)); assert.ok(most() <= LIMIT, `${most()} tags`); const s = await e('repos'), q = place(); await q.list(); const o = q.repos(); assert.deepEqual(s.list.map((x) => [x.name, x.web, x.tags, x.parts, x.settings]), o.list.map((x) => [x.name, x.web, x.tags, x.parts, x.settings])); assert.equal(s.next, o.next); assert.equal(s.from, o.from); assert.equal(s.limit, LIMIT); assert.equal(s.list[1].open, true);
  const c = await cpp({ token: '' }), v = await js({ token: undefined }); await good(c); assert.deepEqual((await v.sync()).errors, []); for (const [id, b] of files) { assert.equal((await c('read', { id })).hash, sha(b)); assert.equal(sha(await v.read(id)), sha(b)); }
});
test('the drive goes on where the other apps stopped, and the other way', async (t) => {
  const { r, cpp, js, add, most } = await world(t), e = await cpp(), v = await js(), files = new Map(); for (let i = 0; i < 24; i++) { const b = randomBytes(70_000 + i); if (i % 2) { files.set(await add(e, `f${i}`, b), b); await good(e); } else { files.set(await v.add(ROOT, `f${i}`, bytesSource(b)), b); assert.deepEqual((await v.sync()).errors, []); } }
  await good(e); await v.sync(); assert.ok(r.repos.size > 2); assert.ok(most() <= LIMIT); for (const [id, b] of files) { assert.equal((await e('read', { id })).hash, sha(b)); assert.equal(sha(await v.read(id)), sha(b)); } for (const n of r.repos.keys()) if (n !== ONE) assert.equal(r.real(r.repos.get(n)).filter((x) => x.startsWith('follows.')).length, 1);
});
test('a list that is not whole is an error for the drive too', async (t) => {
  const { r, cpp, add } = await world(t), e = await cpp(), ids = []; for (let i = 0; i < 20; i++) { ids.push(await add(e, `f${i}`, randomBytes(70_000 + i))); await good(e); }
  for (const name of [ONE, TWO, THREE]) for (const code of [401, 403, 500, 'cut']) { r.fail = (m, path) => path === `/v2/${name}/tags/list` && code; const x = await (await cpp({ token: '' }).catch(() => null))?.('sync'); assert.equal(x?.errors.length, 1, `${name} ${code}`); r.fail = null; }
  const two = r.repos.get(TWO); r.repos.delete(TWO); let s = await (await cpp({ token: '' }))('sync'); assert.match(s.errors[0], /private/); const f = await cpp(); s = await f('sync'); assert.match(s.errors[0], /_more-2 is missing at Docker Hub/); assert.equal((await e('sync')).errors.length, 1); r.repos.set(TWO, two); await assert.rejects(f('without', { n: 2 }), /there again/); await good(f);
  r.repos.delete(TWO); await f('without', { n: 2 }); s = await f('sync'); assert.ok(s.errors.length && s.errors.every((x) => /No storage place has this part/.test(x)), 'what lay only there is said to be missing'); await good(e); await good(f); // the computer that has it sends it again
  for (const id of ids) assert.ok((await f('read', { id })).size); const one = r.repos.get(ONE); r.repos.delete(ONE); r.repos.set(TWO, two); s = await (await cpp())('sync'); assert.match(s.errors[0], /material-storage-files is missing at Docker Hub/); assert.equal((await (await cpp({ token: '' }))('sync')).errors.length, 1); r.repos.set(ONE, one);
});
test("the drive never touches somebody's own images, and says what to do when it may not make a repository", async (t) => {
  const a = await world(t), own = a.r.make(TWO, true); own.tags.set('latest', { type: 'x', body: Buffer.from('mine') }); const e = await a.cpp(); for (let i = 0; i < 14; i++) { await a.add(e, `f${i}`, randomBytes(70_000 + i)); await good(e); } assert.deepEqual([...own.tags.keys()], ['latest']); assert.ok(a.count(THREE) > 1); assert.ok(!a.r.got.some((x) => /^(PUT|POST|DELETE|PATCH)/.test(x.line) && /_more-2\//.test(x.line)));
  const b = await world(t, { may: 'write', fresh: 'private' }); b.r.make(ONE, true); const f = await b.cpp(); let last; for (let i = 0; i < 24; i++) { await b.add(f, `f${i}`, randomBytes(70_000 + i)); last = await f('sync'); } assert.match(last.errors[0], /one private repository only/); assert.equal((await f('repos')).list[1].open, false);
});
test('while an older app is in the account the drive keeps to the first repository', async (t) => {
  const { r, cpp, add } = await world(t), e = await cpp({ older: ['Old phone'] }); for (let i = 0; i < 14; i++) { await add(e, `f${i}`, randomBytes(70_000 + i)); await good(e); } assert.deepEqual([...r.repos.keys()], [ONE]); assert.deepEqual((await e('repos')).waits, ['Old phone']);
  // One that comes later: what it cannot see is copied to where it looks, and nothing is given up before.
  const w = await world(t), f = await w.cpp(), ids = []; for (let i = 0; i < 12; i++) { ids.push(await w.add(f, `f${i}`, randomBytes(70_000 + i))); await good(f); } assert.ok(w.count(TWO) > 1); const g = await w.cpp({ older: ['Old phone'] }); await good(g); await g('home'); const first = new Set(w.r.real(w.r.repos.get(ONE)).filter((x) => x[0] === 'p')); assert.ok(w.r.real(w.r.repos.get(TWO)).filter((x) => x[0] === 'p').every((x) => first.has(x)));
});
test('removing the place empties every repository and takes the marks away', async (t) => {
  const { r, cpp, add, count } = await world(t), e = await cpp(); for (let i = 0; i < 20; i++) { await add(e, `f${i}`, randomBytes(70_000 + i)); await good(e); } assert.ok(r.repos.size > 2); await e('finish'); for (const n of r.repos.keys()) assert.equal(count(n), 0, n);
});
test('both engines send, remove and tidy in random order, and nothing that somebody needs is ever lost', async (t) => {
  for (let seed = 1; seed <= 6; seed++) {
    let x = seed * 7919; const dice = (n) => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor((x / 2147483648) * n); }, { r, cpp, js, add, most, place } = await world(t, { may: seed % 2 ? 'manage' : 'delete' }), e = await cpp(), v = await js(), files = new Map(); let n = 0;
    for (let i = 0; i < 45; i++) {
      const drive = dice(2); switch (dice(7)) {
        case 0: case 1: case 2: { const b = randomBytes(70_000 + dice(9000)); files.set(drive ? await add(e, `f${++n}`, b) : await v.add(ROOT, `f${++n}`, bytesSource(b)), b); break; }
        case 3: { const id = [...files.keys()][dice(files.size)]; if (!id) break; if (drive) { if (!(await e('tree')).some((y) => y.id === id)) break; await e('forget', { id }); } else { if (!v.item(id)) break; await v.forget([id]); } files.delete(id); break; }
        case 4: if (drive) await e('tidy', { grace: 0 }); else await v.tidy({ grace: 0 }); break;
        case 5: await Promise.all([e('sync'), v.sync()]); break;
        default: if (drive) { const s = await e('sync'); assert.deepEqual(s.errors.filter((y) => !/No storage place has this part/.test(y)), []); } else assert.deepEqual((await v.sync()).errors.filter((y) => !y.error.only), []);
      }
    }
    for (let i = 0; i < 3; i++) { const s = await e('sync'), w = await v.sync(); if (i === 2) { assert.deepEqual(s.errors, [], `seed ${seed}`); assert.deepEqual(w.errors, [], `seed ${seed}`); } }
    const c = await cpp({ token: '' }), w = await js({ token: undefined }); await good(c); assert.deepEqual((await w.sync()).errors, []); for (const [id, b] of files) { assert.equal((await c('read', { id })).hash, sha(b), `seed ${seed}`); assert.equal(sha(await w.read(id)), sha(b), `seed ${seed}`); } assert.equal((await c('tree')).length, files.size); assert.ok(most() <= LIMIT, `${most()} tags`); void place; void r;
  }
});
test('what it costs the drive to list ten repositories', async (t) => {
  const { r, place, cpp } = await world(t), p = place(); for (let i = 0; i < 70; i++) await p.put(`p${[...randomBytes(26)].map((b) => 'abcdefghijklmnopqrstuvwxyz234567'[b & 31]).join('')}`, randomBytes(50)); assert.equal(r.repos.size, 10); const e = await cpp({ token: '' }); r.slow = 60; r.got.length = 0; let a = performance.now(); await e('sync'); const first = [r.got.length, Math.round(performance.now() - a)]; r.got.length = 0; a = performance.now(); await e('sync'); t.diagnostic(`ten repositories, every answer 60 ms late: ${first[0]} requests and ${first[1]} ms the first time, ${r.got.length} requests and ${Math.round(performance.now() - a)} ms after that`);
});
const drop = (r, name) => r.repos.delete(name), deleted = /was deleted at Docker Hub and made again|is missing at Docker Hub/;
test('a repository that follows, deleted and made again: the drive does not take it for the one that was there', async (t) => {
  for (const inside of [[], ['latest']]) {
    const { r, cpp, add, count } = await world(t), e = await cpp(); for (let i = 0; i < 22; i++) { await add(e, `f${i}`, randomBytes(70_000 + i)); await good(e); } assert.ok(r.repos.has(THREE)); drop(r, TWO); const two = r.make(TWO, true); for (const x of inside) two.tags.set(x, { type: 'x', body: Buffer.from(x) });
    await add(e, 'more', randomBytes(70_000)); for (const c of [e, await cpp(), await cpp({ token: '' })]) assert.match((await c('sync')).errors.join(' '), new RegExp(`${TWO} was deleted at Docker Hub and made again`)); assert.equal(count(TWO), inside.length, 'nothing was sent there');
    await e('without', { n: 2 }); for (let i = 0; i < 3; i++) await e('sync'); assert.deepEqual(r.real(two).filter((x) => inside.includes(x)), inside); await good(await cpp());
  }
});
test('the first repository deleted while the drive sends: it says so, and so does every reader', async (t) => {
  const { r, cpp, js, add, count } = await world(t), e = await cpp(), files = new Map(); for (let i = 0; i < 20; i++) { const b = randomBytes(70_000 + i); files.set(await add(e, `f${i}`, b), b); await good(e); } assert.ok(r.repos.has(TWO));
  await add(e, 'more', randomBytes(70_000)); let parts = 0; r.fail = (m, p) => { if (m === 'PUT' && p.includes(`${ONE}/manifests/`) && !parts++) drop(r, ONE); }; const s = await e('sync'); r.fail = null; assert.match(s.errors.join(' '), deleted); assert.equal(count(ONE), 0, 'what made it again was taken back');
  for (const c of [e, await cpp(), await cpp({ token: '' })]) assert.match((await c('sync')).errors.join(' '), deleted); await assert.rejects((await cpp())('readRecord'), deleted); assert.equal((await (await js()).sync()).errors[0]?.error.code, 'repo-missing');
  await e('without', { n: 1 }); for (let i = 0; i < 3; i++) await e('sync'); await good(e); const v = await js({ token: undefined }); assert.deepEqual((await v.sync()).errors, []); for (const [id, b] of files) assert.equal(sha(await v.read(id)), sha(b));
});
test('a gap in the numbers does not hide the ones behind it from the drive', async (t) => {
  const { r, cpp, add } = await world(t); r.make(TWO, true).tags.set('latest', { type: 'x', body: Buffer.from('mine') }); const e = await cpp(); for (let i = 0; i < 16; i++) { await add(e, `f${i}`, randomBytes(70_000 + i)); await good(e); } assert.ok(r.repos.has(THREE)); drop(r, ONE); for (const c of [e, await cpp()]) assert.match((await c('sync')).errors.join(' '), deleted); await assert.rejects((await cpp())('readRecord'), deleted);
});
test('where the next repository cannot be made, the drive uses those that are there as far as they go', async (t) => {
  const { r, cpp, add, count } = await world(t, { may: 'write', fresh: 'private' }); r.make(ONE, true); r.make('sam/other', false); const e = await cpp(); let s; for (let i = 0; i < 12 && !s?.errors.length; i++) { await add(e, `f${i}`, randomBytes(70_000 + i)); s = await e('sync'); }
  assert.match(s.errors.join(' '), /is nearly full, and Docker Hub did not let this app make/); assert.ok(count(ONE) >= 9, `${count(ONE)} tags`); assert.deepEqual((await e('repos')).blocked, { name: TWO, web: 'https://hub.docker.com/repositories/sam', to: 9 });
});
