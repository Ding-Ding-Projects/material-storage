// The store of a phone, with a folder standing in for the native side.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { phoneStore } from '../src/platform/phone.js';
import { look } from '../src/platform/web.js';
import { createStorage } from '../src/storage.js';

function phone(root) {
  const at = (o) => { assert.match(o.dir, /^[a-z0-9]{1,40}$/); if (o.name !== undefined) assert.match(o.name, /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/); return join(root, o.dir, o.name ?? ''); }, p = { full: false };
  p.ask = async (op, o) => {
    const f = at(o);
    if (op === 'keep.write') { if (p.full) throw new Error('This device has no room left for the app.'); mkdirSync(join(root, o.dir), { recursive: true }); writeFileSync(f, o.bytes); return undefined; }
    if (op === 'keep.read') { try { const b = readFileSync(f).subarray(o.from ?? 0, o.to); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); } catch { return null; } }
    if (op === 'keep.list') { try { return readdirSync(f).map((n) => [n, statSync(join(f, n)).size]); } catch { return []; } }
    if (op === 'keep.drop') { rmSync(f, { recursive: true, force: true }); return undefined; }
    throw new Error(op);
  };
  return p;
}
test('a phone keeps the account and the files as files of the app, and finds them after a restart', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ms-phone-')), p = phone(root), secret = { put: async (t) => t, get: async (t) => t };
  const start = () => createStorage({ ...phoneStore(p.ask), secret, look, name: 'iPhone', kind: 'ios', config: {}, can: {} }, { cost: { ops: 2, mem: 64 << 20 } });
  const a = await start(); await a.call('create', { email: 'someone.with.a.name@example.org', password: 'purple otters dance 41', host: { kind: 'device' } });
  const big = Uint8Array.from({ length: 3_000_000 }, (_, i) => (i * 7) & 255), { id } = await a.call('write', { name: 'big.bin', bytes: big }); await a.close();
  assert.ok(!readdirSync(root, { recursive: true }).some((f) => /someone|big\.bin/.test(f)));
  const b = await start(); assert.equal((await b.call('state')).locked, false); assert.ok(Buffer.from(await b.call('read', { id })).equals(Buffer.from(big))); assert.deepEqual([...await b.call('read', { id, from: 1_500_000, length: 3 })], [...big.subarray(1_500_000, 1_500_003)]);
  p.full = true; await assert.rejects(b.call('write', { name: 'more', text: 'x' }), (e) => e.full === true); p.full = false;
  assert.equal(await phoneStore(p.ask).kv.get('nothing'), undefined); await b.close();
  const { kv } = phoneStore(p.ask); await kv.set('account a "quoted" one', { big: 'x'.repeat(9000) }); assert.deepEqual((await kv.keys('account ')).sort(), ['account a "quoted" one', 'account someone.with.a.name@example.org']); assert.ok((await kv.keys()).includes('me'));
});
