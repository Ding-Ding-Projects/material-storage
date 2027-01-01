// The extra copy at Telegram, against a small stand-in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStorage } from '../src/storage.js';
import { nodePlatform } from '../src/platform/node.js';
import { registryStandIn } from './registry-stand-in.mjs';
import { telegramStandIn } from './telegram-stand-in.mjs';

const until = async (f) => { for (let i = 0; i < 400; i++) { const r = await f(); if (r) return r; await new Promise((ok) => setTimeout(ok, 10)); } throw new Error('It took too long.'); };
async function world(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ms-tg-')), docker = await registryStandIn(), tg = telegramStandIn(), all = []; t.after(async () => { for (const s of all) await s.close(); docker.close(); rmSync(dir, { recursive: true, force: true }); });
  const make = async (name, more = {}) => { const p = nodePlatform({ dir: join(dir, name), name, config: { telegram: tg.app, docker: { registry: docker.base, hub: docker.base, gap: 0 } }, secret: { put: async (x) => x, get: async (x) => x } }); Object.assign(p, more, { telegram: tg.open }); const s = await createStorage(p, { cost: { ops: 2, mem: 64 << 20 } }); all.push(s); return Object.assign(s, { kv: p.kv, flow: async () => (await s.call('telegram')).flow, step: (n) => until(async () => { const f = (await s.call('telegram')).flow; return f?.step === n && f; }), done: () => until(async () => !(await s.call('telegram')).flow && (await s.call('state')).places.some((p2) => p2.kind === 'telegram')) }); };
  return { dir, docker, tg, make };
}
test('signing in by scanning', async (t) => {
  const { tg, make, dir } = await world(t), a = await make('a'); await a.call('create', { email: 'a@b.co', password: 'seven grey whales', host: { kind: 'device' } }); await assert.rejects(a.call('telegram.scan'), { code: 'extra' }); await a.call('place.docker', { user: 'sam', token: 'a token' });
  await a.call('telegram.scan'); const f = await a.step('scan'); assert.match(f.url, /^tg:\/\/login\?token=/); tg.s.scanned(); await a.step('password'); await a.call('telegram.password', { password: 'nope' }); assert.match((await until(async () => { const x = await a.flow(); return x?.step === 'password' && x.wrong && x; })).wrong, /not the password/); await a.call('telegram.password', { password: tg.password }); await a.done();
  const g = [...tg.s.groups.values()][0]; assert.equal(tg.s.groups.size, 1); assert.equal(g.kind.megagroup, true); assert.ok(!g.kind.broadcast); assert.equal(g.asks, true, 'nobody gets in with the invitation alone'); const body = Buffer.alloc(2_500_000, 'not for anyone '), { id } = await a.call('write', { name: 'x.txt', bytes: body }); assert.deepEqual((await a.call('sync')).errors, []); const w = (await a.call('item', { id })).where, p = (await a.call('state')).places.find((x) => x.kind === 'telegram'); assert.equal(w.places[p.id], w.packs); assert.ok(g.list.some((m) => m.media.document.attributes[0].fileName.startsWith('record-')));
  const q = a.vault.places.find((x) => x.kind === 'telegram'), n = [...(await q.list()).keys()].find((k) => k[0] === 'p'), whole = await q.get(n), here = await a.vault.places[0].get(n); assert.deepEqual(whole, here); assert.deepEqual(await q.get(n, 1_048_570, 1_048_590), here.slice(1_048_570, 1_048_590));
  // What the app asked for: nothing but its own group, and never the list of chats.
  assert.deepEqual([...new Set(tg.s.names)].sort(), ['channels.createChannel', 'channels.getMessages', 'messages.checkChatInvite', 'messages.exportChatInvite', 'messages.getHistory', 'messages.sendMedia'].sort());
  // The sign-in lies on this device alone, and locked.
  const files = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : [readFileSync(join(d, e.name))])); const s = [...tg.s.sessions][0]; for (const b of files(join(dir, 'a'))) assert.ok(!b.includes(s) && !b.includes(Buffer.from(s).toString('base64').slice(0, -2))); assert.ok(!JSON.stringify(a.me.data).includes(s));
  tg.s.wait = 30; await assert.rejects(q.list(), { again: true }); tg.s.wait = 0; await a.call('place.remove', { id: p.id, now: true }); assert.equal(tg.s.sessions.size, 0, 'this device left the account'); assert.equal(tg.s.groups.size, 1, 'the files stay until the person deletes them');
});
test('by phone number, and a second device finds the same group with a sign-in of its own', async (t) => {
  const { tg, make } = await world(t), a = await make('a'), { sheet } = await a.call('create', { email: 'a@b.co', password: 'seven grey whales', host: { kind: 'device' } }); await a.call('place.docker', { user: 'sam', token: 'a token' });
  const phone = async (s) => { await s.call('telegram.phone', { number: '+1 (555) 0100' }); await s.step('code'); await s.call('telegram.code', { code: '11111' }); await until(async () => (await s.flow())?.wrong); await s.call('telegram.code', { code: '246-80' }); await s.step('password'); await s.call('telegram.password', { password: tg.password }); };
  await assert.rejects(a.call('telegram.phone', { number: '555' })); await a.call('telegram.phone', { number: '+15559999' }); assert.match((await a.step('failed')).wrong, /does not know that number/); await phone(a); await a.done(); const { id } = await a.call('write', { name: 'x.txt', text: 'hello' }); await a.call('sync');
  const b = await make('b'); await b.call('fromPlace', { place: { kind: 'dockerhub', user: 'sam', token: 'a token' }, email: 'a@b.co', sheet, password: 'another word of mine' }); const r = await b.call('sync'); assert.ok((await b.call('state')).places.find((p) => p.kind === 'telegram').trouble?.signIn, 'this device has no sign-in yet'); assert.ok(r); await phone(b); await until(async () => !(await b.flow())); assert.equal(tg.s.sessions.size, 2); await b.call('sync');
  const stop = await make('c'); await stop.call('create', { email: 'c@b.co', password: 'seven grey whales', host: { kind: 'device' } }); await stop.call('place.docker', { user: 'sam', token: 'a token', repo: 'other' }); await stop.call('telegram.scan'); await stop.step('scan'); await stop.call('telegram.stop'); assert.equal(await stop.flow(), null); assert.equal(id.length > 3, true);
});
test('signing out behind a face keeps the sign-in at Telegram, locked, and forgetting ends it', async (t) => {
  const { tg, make } = await world(t), guard = { on: async () => ({ yes: true, bound: true }), ask: async () => ({ yes: true }), seal: async ({ text }) => text, open: async ({ box }) => ({ yes: true, text: box }), drop: async () => {} }, a = await make('a', { guard });
  await a.call('create', { email: 'a@b.co', password: 'seven grey whales', host: { kind: 'device' } }); await a.call('place.docker', { user: 'sam', token: 'a token' }); await a.call('telegram.scan'); await a.step('scan'); tg.s.scanned(); await a.step('password'); await a.call('telegram.password', { password: tg.password }); await a.done();
  await a.call('face.on'); await a.call('signOut'); assert.equal(tg.s.sessions.size, 1); assert.deepEqual(await a.call('kept.open'), { yes: true }); await a.call('write', { name: 'x.txt', text: 'hello' }); assert.deepEqual((await a.call('sync')).errors, []);
  const at = `telegram ${a.me.vault} session`; assert.ok(await a.kv.get(at)); await a.call('signOut'); await a.call('kept.forget'); assert.equal(await a.kv.get(at), undefined);
  await a.call('signIn', { email: 'a@b.co', password: 'seven grey whales', host: { kind: 'device' } }); await a.call('telegram.scan'); await a.step('scan'); tg.s.scanned(); await a.step('password'); await a.call('telegram.password', { password: tg.password }); await until(async () => !(await a.flow())); await a.call('face.on'); const n = tg.s.sessions.size; await a.call('signOut', { forget: true }); assert.equal(tg.s.sessions.size, n - 1); assert.equal(await a.kv.get(at), undefined);
});
