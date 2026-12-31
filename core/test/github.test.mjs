import test from 'node:test';
import assert from 'node:assert/strict';
import { bytesSource, memoryPlace, newVaultKey, openVault, ROOT } from '../src/index.js';
import { githubCode, githubPlace, githubRepo, prepareGithub, REPO } from '../src/places/github.js';
import { newName } from '../src/object.js';
import { random } from '../src/sodium.js';
import { githubStandIn } from './github-stand-in.mjs';

async function start(t, o = {}) { const g = await githubStandIn(); t.after(g.close); const c = await prepareGithub({ token: g.token, api: g.base }); return { g, c, place: (more = {}) => githubPlace({ ...c, api: g.base, uploads: g.base, gap: 0, ...o, ...more }) }; }

test('the repository is made once, public, and says what it is', async (t) => {
  const { g } = await start(t); assert.equal(g.s.repos.get(REPO).private, false); assert.match(g.s.repos.get(REPO).files.get('README.md').data.toString(), /cannot be opened without a key/);
  await prepareGithub({ token: g.token, api: g.base }); assert.equal(g.s.log.filter((l) => l === 'POST /user/repos').length, 1);
  g.s.repos.get(REPO).private = true; await assert.rejects(prepareGithub({ token: g.token, api: g.base }), /private/); await assert.rejects(prepareGithub({ token: 'old', api: g.base }), { signIn: true });
});
test('a whole vault at GitHub, read again by a device that is not signed in there', async (t) => {
  const { place } = await start(t), vk = newVaultKey(), a = await openVault({ vk, dev: 'a', local: memoryPlace(), places: [place()], copies: 1 }), data = random(2_500_000);
  await a.add(ROOT, 'x.bin', bytesSource(data)); assert.deepEqual((await a.sync()).errors, []);
  const b = await openVault({ vk, dev: 'b', local: memoryPlace(), places: [place({ token: undefined })], copies: 1 }); await b.sync(); const id = b.find('x.bin');
  assert.deepEqual(await b.read(id, 1_000_000, 100_000), data.slice(1_000_000, 1_100_000)); assert.deepEqual(await b.read(id), data);
});
test('a full release is followed by the next one', async (t) => {
  const { g, place } = await start(t), p = place({ perRelease: 2 }); for (let i = 0; i < 5; i++) await p.put(newName('p'), random(10));
  assert.deepEqual(g.s.repos.get(REPO).releases.map((r) => [r.tag_name, r.assets.length]).reverse(), [['parts-1', 2], ['parts-2', 2], ['parts-3', 1]]);
  const q = place({ perRelease: 2 }); assert.equal((await q.list()).size, 5); await q.remove([...(await q.list()).keys()][0]); await q.put(newName('p'), random(5)); assert.equal(g.s.repos.get(REPO).releases.length, 3);
});
test('more than a hundred parts are all found', async (t) => { const { place } = await start(t), p = place(); for (let i = 0; i < 130; i++) await p.put(newName('p'), random(3)); assert.equal((await place().list()).size, 130); });
test('a broken upload is cleared away and sent again', async (t) => {
  const { g, place } = await start(t), p = place(), n = newName('p'), data = random(500); g.s.breakUpload = 1; await assert.rejects(p.put(n, data), { again: true }); await p.put(n, data); assert.deepEqual(await place().get(n), data); assert.equal(g.s.repos.get(REPO).releases[0].assets.length, 1);
});
test('an upload that worked but whose answer was lost is not sent twice', async (t) => {
  const { g, place } = await start(t), p = place(), n = newName('p'), data = random(500); g.s.loseAnswer = true; await assert.rejects(p.put(n, data), { again: true }); await p.put(n, data); assert.equal(g.s.repos.get(REPO).releases[0].assets.length, 1); assert.deepEqual(await p.get(n, 10, 20), data.slice(10, 20));
});
test('a pause that GitHub asks for is kept', async (t) => {
  const { g, place } = await start(t); let now = 1e12; const p = place({ now: () => now }); await p.list(); g.s.limit = 1; await assert.rejects(p.list(), (e) => e.again && e.until === 1e12 + 30_000);
  const n = g.s.log.length; await assert.rejects(p.list(), { again: true }); assert.equal(g.s.log.length, n, 'nothing was asked'); now += 31_000; assert.equal((await p.list()).size, 0);
});
test('new things are made at a steady pace', async (t) => { const { place } = await start(t), waits = []; let now = 1e12; const p = place({ gap: 1000, now: () => now, wait: async (ms) => { waits.push(ms); now += ms; } }); await p.list(); for (let i = 0; i < 4; i++) await p.put(newName('p'), random(4)); assert.ok(waits.length >= 3 && waits.every((w) => w <= 1000)); });
test('the public record is kept and changed', async (t) => { const { place } = await start(t), p = place(); assert.equal(await p.readRecord(), null); for (const rev of [1, 2, 3]) await p.writeRecord({ v: 1, rev, x: 'é'.repeat(rev) }); assert.deepEqual(await place({ token: undefined }).readRecord(), { v: 1, rev: 3, x: 'ééé' }); });
test('sign-in with a code', async (t) => {
  const { g } = await start(t), waits = []; g.s.answers = [{ error: 'authorization_pending' }, { error: 'slow_down', interval: 10 }]; const o = { clientId: 'x', site: g.base, wait: async (ms) => { waits.push(ms); } };
  const c = await githubCode(o); assert.equal(c.code, 'WDJB-MJHT'); assert.equal(await c.done(), g.token); assert.deepEqual(waits, [5000, 5000, 10000]);
  g.s.answers = [{ error: 'access_denied' }]; await assert.rejects((await githubCode(o)).done(), { denied: true });
});
test('a repository of one\'s own choice: made when it is missing, used again, and never one with other work in it', async (t) => {
  const g = await githubStandIn(); t.after(g.close); const go = (typed) => prepareGithub({ token: g.token, api: g.base, ...githubRepo(typed) });
  const c = await go('my-box'); assert.deepEqual([c.owner, c.repo], ['sam', 'my-box']); assert.ok(g.s.repos.has('my-box')); await go('my-box'); assert.equal(g.s.log.filter((l) => l === 'POST /user/repos').length, 1, 'made once');
  g.s.repos.set('homework', { name: 'homework', private: false, files: new Map([['README.md', { sha: '1', data: Buffer.from('# Homework') }]]), releases: [] }); await assert.rejects(go('homework'), /holds something else/); assert.equal(g.s.repos.get('homework').files.size, 1);
  g.s.repos.set('empty', { name: 'empty', private: false, files: new Map(), releases: [] }); assert.equal((await go('empty')).repo, 'empty'); await assert.rejects(go('club/box'), /may not make a repository there/);
  assert.deepEqual(githubRepo(''), { owner: undefined, repo: REPO }); assert.deepEqual(githubRepo('https://github.com/Club/box.git'), { owner: 'Club', repo: 'box' }); for (const x of ['a b', '..', 'a/b/c', '../x', 'x?y']) assert.throws(() => githubRepo(x), /not the name of a repository/, x);
});
