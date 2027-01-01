// The sign-in of GitHub's own program also connects GitHub as a storage place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStorage } from '../src/storage.js';
import { nodePlatform } from '../src/platform/node.js';
import { githubStandIn } from './github-stand-in.mjs';
test('one sign-in with a code, and GitHub is a storage place', async (t) => {
  const gh = await githubStandIn({ token: 'gho_cli' }), dir = mkdtempSync(join(tmpdir(), 'ms-gs-')), p = nodePlatform({ dir, name: 'PC', config: { github: { api: gh.base, uploads: gh.base, gap: 0 } }, secret: { put: async (x) => x, get: async (x) => x } });
  p.githubCli = { here: async () => null, sign: async ({ tell }) => { tell({ code: '9F3A-71CD', page: 'https://github.com/login/device' }); return { token: 'gho_cli', login: 'sam' }; } }; const s = await createStorage(p, { cost: { ops: 2, mem: 64 << 20 } }); t.after(async () => { await s.close(); await gh.close?.(); rmSync(dir, { recursive: true, force: true }); });
  await s.call('create', { email: 'a@b.co', password: 'seven grey whales', host: { kind: 'device' } }); await assert.rejects(s.call('place.github', { signed: true }), { code: 'sign' }); await s.call('github.sign'); for (let i = 0; i < 200 && !(await s.call('lasting')).signed?.full; i++) await new Promise((ok) => setTimeout(ok, 10));
  await s.call('place.github', { signed: true }); const place = (await s.call('state')).places[0]; assert.equal(place.kind, 'github'); assert.ok(!JSON.stringify(await s.call('state')).includes('gho_cli')); await s.call('write', { name: 'x.txt', text: 'hello' }); assert.deepEqual((await s.call('sync')).errors, []);
});
