// While a VPN is in use, a host in the own network is reached directly. This way out must lead nowhere else.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createHome } from '../src/home.mjs';

test('it connects to private addresses only, also after a redirect and when a name changes its mind', async (t) => {
  let hits = 0, to = ''; const s = createServer((q, r) => { hits++; if (q.url === '/away') { r.writeHead(302, { location: to }); return r.end(); } r.end(`${q.method} ${q.headers.host}`); }); await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); s.close(); }); const port = s.address().port;
  let turn = 0; const names = { nas: () => ['127.0.0.1'], printer: () => ['203.0.113.7'], 'mixed.lan': () => ['127.0.0.1', '203.0.113.7'], 'turns.local': () => (turn++ ? ['203.0.113.7'] : ['127.0.0.1']) }, home = createHome({ lookup: async (n) => names[n]().map((address) => ({ address, family: 4 })) }); t.after(() => home.close());
  assert.equal(await (await home.fetch(`http://nas:${port}/x`)).text(), `GET nas:${port}`); assert.equal(await (await home.fetch(`http://127.0.0.1:${port}/x`, { method: 'PUT', body: new Uint8Array(3) })).text(), `PUT 127.0.0.1:${port}`); const outside = { code: 'outside' };
  for (const u of ['http://203.0.113.7/', 'http://[2001:db8::7]/', `http://printer:${port}/`, `http://mixed.lan:${port}/`]) await assert.rejects(home.fetch(u, { signal: AbortSignal.timeout(3000) }), outside, u);
  for (to of ['http://203.0.113.7/', `http://printer:${port}/`]) await assert.rejects(home.fetch(`http://127.0.0.1:${port}/away`, { signal: AbortSignal.timeout(3000) }), outside, to);
  assert.deepEqual(await home.lookup('turns.local'), ['127.0.0.1']); await assert.rejects(home.fetch(`http://turns.local:${port}/`, { signal: AbortSignal.timeout(3000) }), outside); assert.equal(hits, 4);
});
test('the computer itself finds its own name', async (t) => { const h = createHome(); t.after(() => h.close()); assert.ok((await h.lookup('localhost')).every((a) => a === '127.0.0.1' || a === '::1')); });
