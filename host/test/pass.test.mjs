// What the host hands on for the web version, and what it refuses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHost } from '../src/server.js';
import { allowed } from '../src/pass.js';
import { createAccount, ownHost } from '@material-storage/core/accounts/index';

test('only the two providers can be reached, and only over https', () => {
  for (const u of ['https://api.github.com/x', 'https://uploads.github.com/x', 'https://registry-1.docker.io/v2/', 'https://auth.docker.io/token', 'https://github.com/login/device/code', 'https://github.com/a/b/releases/download/t/f']) assert.ok(allowed(u), u);
  for (const u of ['http://api.github.com/x', 'https://api.github.com:8443/x', 'https://a@api.github.com/', 'https://api.github.com.evil.example/', 'https://github.com/a/b', 'https://127.0.0.1/', 'https://169.254.169.254/', 'file:///etc/passwd', 'https://objects.githubusercontent.com/x', 'nonsense']) assert.equal(allowed(u), null, u);
  assert.ok(allowed('https://objects.githubusercontent.com/x', { stores: true }));
});
test('it needs an account here, keeps the two passes apart, and follows a download without its pass', async (t) => {
  const seen = []; const far = async (u, o) => { seen.push([String(u), o.method, o.headers.authorization, o.headers.cookie, o.body ? Buffer.from(await new Response(o.body).arrayBuffer()).toString() : '']); return String(u).includes('api.github.com/asset') ? new Response(null, { status: 302, headers: { location: 'https://objects.githubusercontent.com/part?sig=1' } }) : String(u).includes('api.github.com/bad') ? new Response(null, { status: 302, headers: { location: 'http://10.0.0.1/' } }) : new Response('locked bytes', { status: String(u).includes('uploads') ? 201 : 200, headers: { 'x-ratelimit-remaining': '7', 'set-cookie': 'a=b' } }); };
  const host = await createHost({ dir: mkdtempSync(join(tmpdir(), 'ms-pass-')), far }); t.after(() => host.close()); const { port } = await host.listen(0, '127.0.0.1'), base = `http://127.0.0.1:${port}`;
  const go = (to, o = {}, mine) => fetch(`${base}/api/v1/pass?to=${encodeURIComponent(to)}`, { ...o, headers: { ...(mine ? { authorization: `Bearer ${mine}` } : {}), ...o.headers } });
  assert.equal((await go('https://api.github.com/user')).status, 401); assert.equal(seen.length, 0);
  const { session } = await createAccount(ownHost({ base }), { email: 'a@b.co', password: 'purple otters dance 41', cost: { ops: 2, mem: 64 << 20 } }), T = session.token;
  const r = await go('https://api.github.com/asset', { headers: { 'x-pass-authorization': 'Bearer gh', cookie: 'c=1' } }, T); assert.equal(await r.text(), 'locked bytes'); assert.equal(r.headers.get('x-ratelimit-remaining'), '7'); assert.equal(r.headers.get('set-cookie'), null);
  assert.deepEqual(seen, [['https://api.github.com/asset', 'GET', 'Bearer gh', undefined, ''], ['https://objects.githubusercontent.com/part?sig=1', 'GET', undefined, undefined, '']]);
  const up = await go('https://uploads.github.com/x', { method: 'POST', body: 'part', headers: { 'x-pass-authorization': 'Bearer gh' } }, T); assert.equal(up.status, 201); assert.equal(seen.at(-1)[4], 'part'); assert.ok(!JSON.stringify(seen).includes(T), 'the pass of this host never leaves it');
  assert.equal((await go('https://example.com/', {}, T)).status, 403); assert.equal((await go('https://api.github.com/bad', {}, T)).status, 502);
});
