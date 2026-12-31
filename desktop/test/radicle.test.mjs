// With real Radicle programs (RADICLE_BIN), on this computer alone: the app's own node sends to a second node
// that stands in for a public server, and another device reads from there over http.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStorage } from '@material-storage/core/storage';
import { nodePlatform } from '@material-storage/core/node';
import { createRadicle } from '../src/radicle.mjs';

const bin = process.env.RADICLE_BIN, tmp = (n) => mkdtempSync(join(tmpdir(), `ms-${n}-`)), cost = { ops: 2, mem: 64 << 20 };
const secret = { put: async (t) => Buffer.from(t).toString('base64'), get: async (t) => Buffer.from(t, 'base64').toString() };

test('says what is missing instead of failing later', () => {
  assert.match(createRadicle({ dir: tmp('r'), bin: '/nowhere', platform: 'win32' }).lacks(), /Linux/); assert.match(createRadicle({ dir: tmp('r'), bin: '/nowhere', platform: 'linux' }).lacks(), /without the Radicle programs/);
});

test('starred files reach a second node and open on another device', { skip: !bin && 'RADICLE_BIN is not set', timeout: 100_000 }, async () => {
  const home = tmp('seed'), port = 28000 + (process.pid % 2000), env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, RAD_HOME: home, RAD_SOCKET: join(home, 's'), RAD_PASSPHRASE: '' }; let web, seed, rad, a, b;
  try {
    execFileSync(join(bin, 'rad'), ['auth', '--alias', 'seed'], { env }); const c = JSON.parse(readFileSync(join(home, 'config.json'), 'utf8')); c.node.network = 'test'; c.node.seedingPolicy = { default: 'allow', scope: 'all' }; c.preferredSeeds = []; c.node.connect = []; writeFileSync(join(home, 'config.json'), JSON.stringify(c));
    const nid = execFileSync(join(bin, 'rad'), ['self', '--nid'], { env }).toString().trim(); seed = spawn(join(bin, 'radicle-node'), ['--listen', `127.0.0.1:${port}`], { env, stdio: 'ignore' }); for (let i = 0; i < 100 && !existsSync(join(home, 's')); i++) await new Promise((r) => setTimeout(r, 100));
    // The public servers hand out the files of the main branch in the same way.
    web = createServer((q, s) => { const m = /^\/raw\/rad:(z\w+)\/head\/([\w./-]+)$/.exec(decodeURIComponent(q.url)); try { s.end(execFileSync('git', ['-C', join(home, 'storage', m[1]), 'show', `refs/heads/main:${m[2]}`], { maxBuffer: 1 << 24, stdio: ['ignore', 'pipe', 'ignore'] })); } catch { s.statusCode = 404; s.end(); } }); await new Promise((r) => web.listen(0, '127.0.0.1', r));
    const config = { radicle: { seeds: [`http://127.0.0.1:${web.address().port}`] } }, dir = tmp('a'), src = tmp('src'), both = tmp('host'), big = randomBytes(5_000_000); writeFileSync(join(src, 'star.bin'), big); writeFileSync(join(src, 'plain.bin'), randomBytes(200_000));
    rad = createRadicle({ dir, bin, nodes: [`${nid}@127.0.0.1:${port}`], network: 'test' }); assert.equal(rad.lacks(), '');
    a = await createStorage(nodePlatform({ dir, secret, name: 'A', config, radicle: rad }), { cost }); await a.call('create', { email: 'a@b.co', password: 'purple otters dance 41', host: { kind: 'device' } }); assert.equal((await a.call('state')).can.radicle, true);
    const done = async (id) => { for (;;) { const w = (await a.call('work')).find((x) => x.id === id); if (!w || w.ended) return assert.equal(w?.error, undefined); await new Promise((r) => setTimeout(r, 30)); } };
    for (const f of ['plain.bin', 'star.bin']) { await done((await a.call('bring', { from: { paths: [join(src, f)] } })).work); await a.call('sync'); }
    await a.call('place.radicle'); const star = (await a.call('list')).items.find((x) => x.name === 'star.bin'); await a.call('mark', { ids: [star.id], field: 'star', value: true });
    const r = await a.call('sync'); assert.deepEqual(r.errors, []); const p = (await a.call('state')).places.find((x) => x.kind === 'radicle'); assert.ok(p.bytes > 5_000_000); assert.equal(p.trouble, undefined); await assert.rejects(a.call('place.radicle'), /already/);
    // Another device, with nothing but the keys and the public servers.
    mkdirSync(both, { recursive: true }); const { openVault } = await import('@material-storage/core'), { memoryPlace } = await import('@material-storage/core/places/memory'), { radiclePlace } = await import('@material-storage/core/places/radicle');
    const far = radiclePlace({ rid: a.me.data.places.find((x) => x.kind === 'radicle').rid, ...config.radicle }); b = await openVault({ vk: a.me.vk, dev: 'bbb', local: memoryPlace('l'), places: [far] }); assert.deepEqual((await b.sync()).errors, []);
    assert.ok(Buffer.from(await b.read(b.find('star.bin'))).equals(big), 'the file came back the same'); await assert.rejects(b.read(b.find('plain.bin'))); assert.ok(await far.readRecord());
  } finally { await a?.close(); await rad?.stop(); seed?.kill(); web?.close(); }
});
