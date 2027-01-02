import test from 'node:test';
import assert from 'node:assert/strict';
import { dockerHub, HUB } from './places.mjs';
import { dockerPlace } from '../../core/src/places/dockerhub.js';

test('the privacy fixture terminates discovery after three missing repositories', async t => {
  const server = dockerHub();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const base = 'http://127.0.0.1:' + server.address().port, siblings = new Set();
  const local = async (url, options) => {
    const u = new URL(url);
    assert.ok([base, 'https://auth.docker.io'].includes(u.origin));
    if (u.pathname.includes('_more-')) siblings.add(u.pathname);
    if (siblings.size > 3) throw new Error('Unexpected additional repository');
    return fetch(base + u.pathname + u.search, options);
  };
  const store = dockerPlace({ ...HUB, registry: base, hub: base, fetch: local, gap: 0 });
  assert.equal((await store.list({ signal: AbortSignal.timeout(5000) })).size, 0);
  assert.equal(siblings.size, 3);
});
