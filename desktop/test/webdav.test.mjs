// The drive's server against a real vault, asked the way Windows and Linux ask it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStorage } from '@material-storage/core/storage';
import { nodePlatform } from '@material-storage/core/node';
import { createDav } from '../src/drive/webdav.mjs';

let s, dav, locked = false, base; const secret = { put: async (t) => t, get: async (t) => t };
test.before(async () => {
  s = await createStorage(nodePlatform({ dir: mkdtempSync(join(tmpdir(), 'ms-dav-')), secret, name: 'T' }), { cost: { ops: 2, mem: 64 << 20 } });
  await s.call('create', { email: 'a@b.co', password: 'purple otters dance 41', host: { kind: 'device' } });
  dav = createDav({ vault: () => (locked ? null : s.vault) }); await dav.start(); base = dav.address();
});
test.after(async () => { await dav.stop(); await s.close(); });
const ask = (method, path, { body, ...headers } = {}) => fetch(`${base}${path}`, { method, headers, body, ...(body && typeof body !== 'string' && !(body instanceof Uint8Array) ? { duplex: 'half' } : {}) });
const names = async (path) => [...(await (await ask('PROPFIND', path, { depth: '1' })).text()).matchAll(/<D:displayname>([^<]*)</g)].map((m) => m[1]);

test('only the right address opens it', async () => {
  assert.equal((await fetch(new URL('/', base))).status, 404); assert.equal((await fetch(`${base.slice(0, -1)}x/`)).status, 404); assert.equal((await ask('OPTIONS', '/')).headers.get('dav'), '1, 2');
});
test('folders, files, parts of files and names of any kind', async () => {
  assert.equal((await ask('MKCOL', '/Work')).status, 201); assert.equal((await ask('MKCOL', '/No/Such')).status, 409);
  const big = new Uint8Array(3_000_000).map((_, i) => i * 7); const name = encodeURIComponent('100% & 早晨 #1.bin');
  assert.equal((await ask('PUT', `/Work/${name}`, { body: big })).status, 201);
  assert.deepEqual(await names('/Work'), ['Work', '100% &#38; 早晨 #1.bin']);
  const all = new Uint8Array(await (await ask('GET', `/Work/${name}`)).arrayBuffer()); assert.deepEqual(all, big);
  const r = await ask('GET', `/Work/${name}`, { range: 'bytes=1044470-1044499' }); assert.equal(r.status, 206); assert.equal(r.headers.get('content-range'), 'bytes 1044470-1044499/3000000'); assert.deepEqual(new Uint8Array(await r.arrayBuffer()), big.slice(1044470, 1044500));
  assert.equal((await ask('GET', `/Work/${name}`, { range: 'bytes=9000000-' })).status, 416);
  assert.equal((await ask('GET', `/work/${name}`)).status, 200, 'Windows does not mind capital letters');
});
test('a program that saves beside the document gives it a new version', async () => {
  await ask('PUT', '/a.docx', { body: 'one' }); await ask('PUT', '/~WRD0001.tmp', { body: 'two' });
  assert.equal((await ask('MOVE', '/~WRD0001.tmp', { destination: `${base}/a.docx`, overwrite: 'T' })).status, 204);
  const id = s.vault.find('a.docx'); assert.equal(await (await ask('GET', '/a.docx')).text(), 'two'); assert.equal(s.vault.versions(id).length, 2); assert.equal(s.vault.find('~WRD0001.tmp') ?? null, null);
});
test('Windows locks before it writes, and another program has to wait', async () => {
  const l = await ask('LOCK', '/new.txt', { body: '<x/>' }); assert.equal(l.status, 201); const token = l.headers.get('lock-token'); assert.equal((await ask('PUT', '/new.txt', { body: 'x' })).status, 423);
  assert.equal((await ask('PUT', '/new.txt', { body: 'mine', if: `(${token})` })).status, 204); assert.equal((await ask('UNLOCK', '/new.txt', { 'lock-token': token })).status, 204); assert.equal((await ask('PUT', '/new.txt', { body: 'yours' })).status, 204);
  const p = await ask('PROPPATCH', '/new.txt', { body: '<D:propertyupdate xmlns:D="DAV:" xmlns:Z="urn:schemas-microsoft-com:"><D:set><D:prop><Z:Win32FileAttributes>00000020</Z:Win32FileAttributes></D:prop></D:set></D:propertyupdate>' }); assert.equal(p.status, 207); assert.match(await p.text(), /Win32FileAttributes/);
});
test('what is deleted waits in the bin, crumbs do not', async () => {
  await ask('PUT', '/old.txt', { body: 'old' }); await ask('PUT', '/~$old.txt', { body: 'lock' }); assert.equal((await ask('DELETE', '/old.txt')).status, 204); await ask('DELETE', '/~$old.txt');
  const bin = (await s.call('bin')).map((x) => x.name); assert.ok(bin.includes('old.txt')); assert.ok(!bin.includes('~$old.txt'));
});
test('copy, move and rename', async () => {
  await ask('MKCOL', '/A'); await ask('PUT', '/A/x.txt', { body: 'x' }); assert.equal((await ask('COPY', '/A', { destination: `${base}/B` })).status, 201); assert.equal((await ask('MOVE', '/A/x.txt', { destination: `${base}/B/y.txt` })).status, 201);
  assert.deepEqual((await names('/B')).sort(), ['B', 'x.txt', 'y.txt']); assert.deepEqual(await names('/A'), ['A']); assert.equal((await ask('MOVE', '/B/y.txt', { destination: `${base}/B/x.txt`, overwrite: 'F' })).status, 412);
});
test('a file with no length is taken too, and a locked app gives nothing', async () => {
  const body = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('flow')); c.close(); } }); assert.equal((await ask('PUT', '/flow.txt', { body })).status, 201); assert.equal(await (await ask('GET', '/flow.txt')).text(), 'flow');
  locked = true; assert.equal((await ask('GET', '/flow.txt')).status, 503); locked = false;
});
