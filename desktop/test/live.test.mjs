// Sharing straight from the app: with this computer's own address in place of a tunnel, and with Docker where TRY_BOX says so.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStorage } from '@material-storage/core/storage';
import { nodePlatform } from '@material-storage/core/node';
import { openBundle } from '../../core/src/share.js';
import { buildKeeper, buildPage } from '../../share/build.mjs';
import { createLive } from '../src/live.mjs';

const dirs = [], tmp = () => { const d = mkdtempSync(join(tmpdir(), 'live-')); dirs.push(d); return d; }, all = async (it) => { const l = []; for await (const c of it) l.push(c); return Buffer.concat(l); }; test.after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });
const plain = { put: async (t) => t, get: async (t) => t }, assets = async () => ({ page: await buildPage(), keeper: await buildKeeper() });
async function app(more = {}) { const dir = tmp(), p = nodePlatform({ dir, name: 'Desk', secret: plain }), news = []; p.live = createLive({ dir, kv: p.kv, assets, tunnel: 'none', ...more }); const s = await createStorage(p, { emit: (n) => news.push(n) }); await s.call('create', { email: 'a@b.co', password: 'a long enough one 12', host: { kind: 'device' } }); return { call: s.call, get vault() { return s.vault; }, live: p.live, news, close: async () => { await p.live.close(); await s.close(); } }; }

test('several files and a folder go straight from the app, and stopping ends it', async () => {
  const a = await app(), big = randomBytes(9_000_000); await a.call('write', { name: 'one.txt', text: 'first' }); await a.call('folder', { name: 'Trip' }); const trip = a.vault.find('Trip'); await a.call('write', { name: 'map.txt', text: 'here', parent: trip }); await a.call('write', { name: 'film.bin', bytes: big, parent: trip });
  await assert.rejects(a.call('shareLive', { ids: [trip], run: 'app' }), /terms/i); await a.call('liveHost', { agree: true });
  const s = await a.call('shareLive', { ids: [a.vault.find('one.txt'), trip], run: 'app' }); assert.match(s.link, /^http:\/\/127\.0\.0\.1:\d+\/#2\./); assert.ok(Math.abs(s.live.until - Date.now() - 6 * 3_600_000) < 60_000, 'six hours when nothing is said');
  const b = await openBundle(s.link); assert.deepEqual(b.files.map((f) => f.path.join('/')).sort(), ['Trip/film.bin', 'Trip/map.txt', 'one.txt']); assert.deepEqual(await all(b.files.find((f) => f.name === 'film.bin').stream()), big);
  const at = s.link.split('#')[0], post = (p, o) => fetch(at + p, { method: 'POST', body: JSON.stringify(o) }).then((r) => r.json()), o = await post('api/orders', { parts: b.files[0].parts() }); await post(`api/orders/${o.id}/time`, { hours: 1 });
  let l = await a.call('shareLook', { id: s.id }); assert.equal(l.on, true); assert.deepEqual(l.asks.map((x) => x.number), [o.number]); assert.equal(l.orders.length, 1); const more = await a.call('shareMore', { id: s.id, hours: 6, ask: o.number }); assert.ok(more.until > s.live.until + 5 * 3_600_000); assert.equal((await (await fetch(`${at}api/orders/${o.id}`)).json()).ask.said, 'yes'); assert.equal((await a.call('shares'))[0].state, 'on');
  const two = await a.call('shareLive', { ids: [a.vault.find('one.txt')], run: 'app', hours: 1 }); await a.call('unshare', { id: s.id }); await assert.rejects(fetch(at)); assert.ok((await fetch(two.link.split('#')[0])).ok, 'the other one goes on'); await a.call('lock'); await assert.rejects(fetch(two.link.split('#')[0]), 'a locked app gives nothing away'); await a.close();
});
test('a Docker that never answers does not hold up the ways to share', async () => {
  // Any program that takes the words and then stays silent will do.
  const dir = tmp(), slow = join(dir, process.platform === 'win32' ? 'slow.exe' : 'slow'); if (process.platform === 'win32') copyFileSync(process.execPath, slow); else writeFileSync(slow, '#!/bin/sh\nexec sleep 30\n', { mode: 0o755 });
  const hang = join(dir, 'hang.cjs'); writeFileSync(hang, 'setInterval(() => {}, 1000);'); const was = process.env.NODE_OPTIONS; if (process.platform === 'win32') process.env.NODE_OPTIONS = `--require "${hang.replaceAll('\\', '/')}"`;
  try { const a = await app({ wait: 700, boxEnv: { docker: slow } }), t = performance.now(), w = (await a.call('shareWays')).live; assert.ok(performance.now() - t < 6000); assert.equal(w.docker.version, undefined); assert.ok(w.docker.trouble); assert.equal(w.app, true); await a.close(); } finally { if (was === undefined) delete process.env.NODE_OPTIONS; else process.env.NODE_OPTIONS = was; }
});
test('in a container of its own', { skip: !process.env.TRY_BOX && 'only where Docker is' }, async () => {
  const env = { SHARE_TUNNEL: 'none', SHARE_DOOR: '8301', SHARE_BACK: '8302' }, a = await app({ boxEnv: { network: 'host', env } }); await a.call('write', { name: 'film.bin', bytes: randomBytes(20_000_000) }); await a.call('liveHost', { agree: true }); const where = process.env.TRY_BOX === 'here' ? undefined : process.env.TRY_BOX, id = a.vault.find('film.bin'); if (where) await a.call('liveHost', { add: where });
  const s = await a.call('shareLive', { ids: [id], run: where ? 'ssh' : 'docker', where, hours: 1 }), b = await openBundle(s.link); assert.equal((await all(b.files[0].stream())).length, 20_000_000); await a.live.close(); assert.equal((await a.call('shareLook', { id: s.id })).on, true, 'it goes on without the app'); assert.ok((await a.call('shareMore', { id: s.id, hours: 2 })).until > s.live.until + 7_000_000); await a.call('unshare', { id: s.id }); assert.equal((await a.call('shareLook', { id: s.id })).on, undefined); await assert.rejects(fetch(s.link.split('#')[0])); await a.close();
});
