// What keeps a document from being lost: a save that never overwrites a change made elsewhere, and a locked copy of
// what is not saved yet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStorage } from '../src/storage.js';
import { nodePlatform } from '../src/platform/node.js';
import './locks.mjs';

const cost = { ops: 2, mem: 64 << 20 }, PW = 'purple otters dance 41';
const secret = { put: async (t) => Buffer.from(t).toString('base64'), get: async (t) => Buffer.from(t, 'base64').toString() };
const open = []; test.afterEach(async () => { for (const x of open.splice(0)) await x.close(); });
const app = async (dir = mkdtempSync(join(tmpdir(), 'ms-drafts-'))) => { const s = await createStorage(nodePlatform({ dir, secret, name: 'Test' }), { cost, emit: () => {} }); open.push(s); return Object.assign(s, { dir }); };
const bytes = (t) => new TextEncoder().encode(t), text = async (a, id, version) => Buffer.from(await a.call('read', { id, version })).toString();
const fresh = async () => { const a = await app(); await a.call('create', { email: 'a@b.co', password: PW, host: { kind: 'device' } }); return a; };

test('a save on the version that was opened makes the next version of the same file', async () => {
  const a = await fresh(), { id } = await a.call('write', { name: 'n.docx', bytes: bytes('one') });
  const was = (await a.call('item', { id })).version;
  const r = await a.call('write', { id, base: was, name: 'n.docx', bytes: bytes('two') });
  assert.deepEqual([r.id, r.kept], [id, false]); assert.equal(r.version, (await a.call('item', { id })).version);
  assert.equal(await text(a, id), 'two'); assert.equal(await text(a, id, was), 'one');
});

test('a file changed, binned or removed elsewhere is left alone and both are kept', async () => {
  const a = await fresh(), { id } = await a.call('write', { name: 'n.docx', bytes: bytes('one') });
  const was = (await a.call('item', { id })).version;
  await a.call('write', { id, text: 'theirs' });
  const r = await a.call('write', { id, base: was, name: 'n.docx', bytes: bytes('mine') });
  assert.equal(r.kept, true); assert.notEqual(r.id, id);
  assert.equal(await text(a, id), 'theirs'); assert.equal(await text(a, r.id), 'mine');
  assert.equal((await a.call('item', { id: r.id })).name, 'n (2).docx');

  await a.call('trash', { ids: [id] });
  const binned = await a.call('write', { id, base: (await a.call('item', { id })).version, name: 'n.docx', bytes: bytes('more') });
  assert.equal(binned.kept, true); assert.equal(await text(a, binned.id), 'more'); assert.equal(await text(a, id), 'theirs');

  await a.call('forget', { ids: [id] });
  const gone = await a.call('write', { id, base: was, name: 'n.docx', bytes: bytes('last') });
  assert.equal(await text(a, gone.id), 'last');
});

test('a safe copy is locked, outlives a restart and a lock, and goes when dropped', async () => {
  const a = await fresh(), secretWords = 'zanzibar pelican notebook';
  await a.call('draft.keep', { key: 'k1', id: 'f1', parent: 'root', name: 'n.docx', base: 'v1', bytes: bytes(secretWords) });
  for (const f of readdirSync(a.dir, { recursive: true, withFileTypes: true })) if (f.isFile()) {
    const on = readFileSync(join(f.parentPath, f.name)).toString('latin1');
    assert.ok(!on.includes(secretWords) && !on.includes(Buffer.from(secretWords).toString('base64').slice(0, 24)) && !on.includes('n.docx'), f.name);
  }
  await a.call('lock');
  for (const op of ['draft.list', 'draft.open', 'draft.drop']) await assert.rejects(a.call(op, { key: 'k1' }), /Sign in/);
  await assert.rejects(a.call('draft.keep', { key: 'k2', id: 'f1', name: 'n', bytes: bytes('x') }), /Sign in/);
  await a.close(); open.splice(open.indexOf(a), 1);

  const b = await app(a.dir); if ((await b.call('state')).locked) await b.call('unlock', { password: PW });
  assert.deepEqual((await b.call('draft.list')).map((x) => [x.key, x.id, x.name, x.base]), [['k1', 'f1', 'n.docx', 'v1']]);
  assert.equal(Buffer.from((await b.call('draft.open', { key: 'k1' })).bytes).toString(), secretWords);
  await b.call('draft.drop', { key: 'k1' });
  assert.deepEqual(await b.call('draft.list'), []); assert.equal(await b.call('draft.open', { key: 'k1' }), null);
});

test('two windows that keep copies at the same moment lose neither from the list', async () => {
  const a = await fresh(), b = await app(a.dir); if ((await b.call('state')).locked) await b.call('unlock', { password: PW });
  const keys = [];
  for (let i = 0; i < 10; i++) {
    keys.push(`a${i}`, `b${i}`);
    await Promise.all([a, b].map((s, n) => s.call('draft.keep', { key: `${'ab'[n]}${i}`, id: 'f', name: 'n.docx', bytes: bytes('x') })));
  }
  assert.deepEqual((await a.call('draft.list')).map((x) => x.key).sort(), keys.sort());
  await Promise.all([a.call('draft.drop', { key: 'a0' }), b.call('draft.drop', { key: 'b0' })]);
  assert.equal((await b.call('draft.list')).length, 18);
});

// A device that has no room left for a moment: `full(true)` makes every write of a part fail.
const crowded = async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ms-drafts-')), p = nodePlatform({ dir, secret, name: 'Test' }), parts = p.parts.bind(p);
  let no = false;
  p.parts = async (...a) => { const l = await parts(...a), put = l.put.bind(l); l.put = async (n, b) => { if (no) throw new Error('This device has no room left for the app.'); return put(n, b); }; return l; };
  const s = await createStorage(p, { cost, emit: () => {} }); open.push(s);
  await s.call('create', { email: 'a@b.co', password: PW, host: { kind: 'device' } });
  return Object.assign(s, { full: (x) => { no = x; } });
};

test('a save that cannot be written down leaves the file as it was, and the next try goes into the same file', async () => {
  const a = await crowded(), { id } = await a.call('write', { name: 'n.docx', bytes: bytes('old words') });
  const was = (await a.call('item', { id })).version;
  a.full(true);
  await assert.rejects(a.call('write', { id, base: was, name: 'n (mine).docx', bytes: bytes('old words and new') }), /no room left/);
  assert.equal((await a.call('item', { id })).version, was); assert.equal(await text(a, id), 'old words');
  assert.equal((await a.call('item', { id })).history.length, 1);
  a.full(false);
  const r = await a.call('write', { id, base: was, name: 'n (mine).docx', bytes: bytes('old words and new and more') });
  assert.deepEqual([r.id, r.kept], [id, false]); assert.equal(await text(a, id), 'old words and new and more');
  assert.deepEqual((await a.call('list', { id: 'root' })).items.map((x) => x.name), ['n.docx']);
});

test('a second file, a plain save or a new file that cannot be written down is not left half there', async () => {
  const a = await crowded(), { id } = await a.call('write', { name: 'n.docx', bytes: bytes('one') });
  const was = (await a.call('item', { id })).version;
  await a.call('write', { id, text: 'theirs' });
  const now = (await a.call('item', { id })).version, names = async () => (await a.call('list', { id: 'root' })).items.map((x) => x.name);
  a.full(true);
  await assert.rejects(a.call('write', { id, base: was, name: 'n (mine).docx', bytes: bytes('mine') }), /no room left/);
  await assert.rejects(a.call('write', { id, text: 'edited' }), /no room left/);
  await assert.rejects(a.call('write', { name: 'new.txt', text: 'fresh' }), /no room left/);
  assert.deepEqual(await names(), ['n.docx']); assert.equal((await a.call('item', { id })).version, now); assert.equal(await text(a, id), 'theirs');
  a.full(false);
  await a.call('write', { name: 'other.txt', text: 'after' });
  assert.deepEqual((await names()).sort(), ['n.docx', 'other.txt']); assert.equal(await text(a, id), 'theirs');
});
