// The sign-in of Docker's own program connects Docker Hub, and what it gives never reaches a screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStorage } from '../src/storage.js';
import { nodePlatform } from '../src/platform/node.js';
import { registryStandIn } from './registry-stand-in.mjs';

const until = async (f) => { for (let i = 0; i < 400; i++) { const r = await f(); if (r) return r; await new Promise((ok) => setTimeout(ok, 10)); } throw new Error('It did not happen.'); };
async function desk(t, sign) {
  const d = await registryStandIn({ user: 'sam', token: 'dckr_pat_made' }), dir = mkdtempSync(join(tmpdir(), 'ms-ds-')), news = [], p = nodePlatform({ dir, name: 'PC', config: { docker: { registry: d.base, hub: d.base, gap: 0 } }, secret: { put: async (x) => x, get: async (x) => x } });
  if (sign) p.dockerCli = { sign }; const s = await createStorage(p, { cost: { ops: 2, mem: 64 << 20 }, emit: (n, v) => news.push([n, v]) }); t.after(async () => { await s.close(); await d.close?.(); rmSync(dir, { recursive: true, force: true }); });
  await s.call('create', { email: 'a@b.co', password: 'seven grey whales', host: { kind: 'device' } }); return { s, news, heard: () => news.filter(([n]) => n === 'place').map(([, v]) => v) };
}
const PAGE = { step: 'code', code: 'WDJB-MJHT', page: 'https://login.docker.com/activate?user_code=WDJB-MJHT' };

test('the code shows, and after the yes Docker Hub holds the files', async (t) => {
  let yes; const { s, heard } = await desk(t, ({ tell }) => { tell({ step: 'fetch' }); return new Promise((ok) => { setTimeout(() => tell(PAGE), 30); yes = () => ok({ user: 'sam', token: 'dckr_pat_made' }); }); });
  await s.call('place.dockerCode', {}); assert.deepEqual((await s.call('state')).code, { code: '', page: '', minutes: 15, at: 'dockerhub', step: 'fetch' });
  await until(async () => (await s.call('state')).code.code === 'WDJB-MJHT'); yes(); await until(() => heard().length); assert.equal(heard()[0].ok, true);
  const now = await s.call('state'); assert.equal(now.code, null); assert.equal(now.places[0].kind, 'dockerhub'); assert.equal(now.places[0].user, 'sam'); assert.ok(!JSON.stringify(now).includes('dckr_pat')); await s.call('write', { name: 'x.txt', text: 'hello' }); assert.deepEqual((await s.call('sync')).errors, []);
});
test('a no is said once and leaves nothing, a wrong name is said before Docker is asked', async (t) => {
  let asked = 0; const { s, heard } = await desk(t, async ({ tell }) => { asked++; tell(PAGE); throw new Error('You said no at Docker, so nothing was connected.'); });
  await assert.rejects(s.call('place.dockerCode', { repo: 'NOT A NAME!' })); assert.equal(asked, 0);
  await s.call('place.dockerCode', {}); await until(() => heard().length); assert.equal(heard()[0].ok, false); assert.match(heard()[0].error.message, /said no at Docker/); assert.equal((await s.call('state')).code, null); assert.deepEqual((await s.call('state')).places, []);
});
test('closing the window stops it without a word, and a device without the program says what to do', async (t) => {
  let stopped = false; const a = await desk(t, ({ tell, signal }) => { tell(PAGE); return new Promise((_, no) => signal.addEventListener('abort', () => { stopped = true; no(signal.reason); })); });
  await a.s.call('place.dockerCode', {}); await a.s.call('place.stop'); await new Promise((ok) => setTimeout(ok, 50)); assert.equal(stopped, true); assert.deepEqual(a.heard(), []); assert.equal((await a.s.call('state')).code, null);
  const b = await desk(t); await assert.rejects(b.s.call('place.dockerCode', {}), { code: 'setup' });
});
