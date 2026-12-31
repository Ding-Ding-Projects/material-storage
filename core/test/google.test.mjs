// Google sign-in, through the whole app, against stand-ins of Google, Drive and Firebase.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStorage } from '../src/storage.js';
import { nodePlatform } from '../src/platform/node.js';
import { loopback } from '../src/platform/loopback.js';
import { publicCopy } from '../src/record.js';
import { googleStandIn } from './google-stand-in.mjs';

const cost = { ops: 2, mem: 64 << 20 }, PW = 'purple otters dance 41', secret = { put: async (t) => Buffer.from(t).toString('base64'), get: async (t) => Buffer.from(t, 'base64').toString() };
const open = [], tmp = () => mkdtempSync(join(tmpdir(), 'ms-go-')); test.afterEach(async () => { for (const x of open.splice(0).reverse()) await x.close(); });
const world = async (o) => { const g = await googleStandIn(o); open.push(g); return g; };
async function app(g, dir = tmp()) {
  const news = [], waits = [], s = await createStorage(nodePlatform({ dir, secret, name: 'Test', config: g.config, loopback }), { cost, emit: (k, v) => { if (k === 'google') { const w = waits.shift(); if (w) w(v); else news.push(v); } } }); open.push(s);
  /** What a person does: the page opens in the browser, and Google sends it back to the app. */
  s.google = async (what, visit = fetch) => { const { page } = await s.call('google.go', { what }), r = await visit(page); s.page = await r.text(); return news.shift() ?? new Promise((ok) => waits.push(ok)); }; return s;
}
const read = async (s, name) => Buffer.from(await s.call('read', { id: s.vault.find(name) })).toString(), signedIn = async (s) => (await s.call('state')).signedIn;

test('a new account with Google: nothing is made before the yes, and a second device needs only Google', async () => {
  const g = await world(), a = await app(g), r = await a.google(); assert.deepEqual(r, { ok: true, next: 'new', email: g.email }); assert.match(a.page, /Go back to Material Storage/);
  assert.equal(g.files.size, 0); assert.equal(g.docs.size, 0); assert.equal(await signedIn(a), false);
  const made = await a.call('google.make'); assert.match(made.sheet, /^(\w{4} ){7}\w{4}$/); assert.match(made.folder, /drive\.example/); assert.deepEqual([...g.files.values()].map((f) => f.name), ['Material Storage', 'Read me: what this is', 'Material Storage key (keep this)']);
  assert.deepEqual(Object.keys(g.record().slots).sort(), ['drive', 'recovery']); const w = (await a.call('state')).ways; assert.equal(w.google, true); assert.equal(w.password, false);
  await a.call('settings', { theme: 'dark' }); const b = await app(g); assert.equal((await b.google()).next, 'in'); assert.deepEqual(b.me.vk, a.me.vk); assert.equal((await b.call('state')).settings.theme, 'dark');
});
test('neither Firebase nor the Drive opens anything alone, and a public copy never says where the key is', async () => {
  const g = await world(), a = await app(g); await a.google(); await a.call('google.make'); const vk = Buffer.from(a.me.vk).toString('base64'), key = JSON.parse(g.keyFiles()[0].content).key;
  assert.ok(!JSON.stringify([...g.docs.values()]).includes(key)); assert.ok(!JSON.stringify([...g.docs.values()]).includes(vk)); assert.ok(![...g.files.values()].some((f) => f.content?.includes(vk)));
  assert.deepEqual(Object.keys(publicCopy(a.me.record, a.me.vk).slots), ['recovery']); assert.ok(!JSON.stringify(await a.call('state')).includes('g-refresh'), 'the page never gets the pass');
});
test('saying no, and turning back, leave nothing behind', async () => {
  const g = await world(), a = await app(g); g.deny = true; let r = await a.google(); assert.equal(r.ok, false); assert.equal(r.error.code, 'google-no'); assert.match(a.page, /Nothing was changed/); assert.equal(g.users.size, 0);
  g.deny = false; g.box = false; r = await a.google(); assert.equal(r.error.code, 'google-drive'); assert.equal(g.users.size, 0);
  g.box = true; assert.equal((await a.google()).next, 'new'); assert.equal(g.users.size, 1); await a.call('google.stop'); assert.equal(g.users.size, 0); await assert.rejects(a.call('google.make'), { code: 'google-again' });
});
test('an account with a password is joined, never replaced, and its password still works', async () => {
  const g = await world(), a = await app(g); await a.call('create', { email: g.email, password: PW, host: { kind: 'firebase' } }); await a.call('write', { name: 'note.txt', text: 'mine' }); const vk = a.me.vk, before = JSON.stringify(g.record());
  const b = await app(g); assert.equal((await b.google()).next, 'password'); assert.equal(JSON.stringify(g.record()), before, 'untouched so far'); await assert.rejects(b.call('google.join', { password: 'something else 99' }), { code: 'wrong' }); assert.equal(JSON.stringify(g.record()), before);
  await b.call('google.join', { password: PW }); assert.deepEqual(b.me.vk, vk); assert.deepEqual(Object.keys(g.record().slots).sort(), ['drive', 'password', 'recovery']);
  const c = await app(g); await c.call('signIn', { email: g.email, password: PW, host: { kind: 'firebase' } }); assert.deepEqual(c.me.vk, vk); const d = await app(g); assert.equal((await d.google()).next, 'in'); assert.deepEqual(d.me.vk, vk);
});
test('Google is added to an open account and taken off again', async () => {
  const g = await world({ email: 'other@example.com' }), a = await app(g); await a.call('create', { email: 'kim@example.com', password: PW, host: { kind: 'firebase' } }); assert.equal((await a.google('connect')).next, 'connected'); assert.equal((await a.call('state')).ways.google, true); assert.equal((await a.call('state')).email, 'kim@example.com');
  const b = await app(g); assert.equal((await b.google()).next, 'in'); assert.deepEqual(b.me.vk, a.me.vk);
  await a.call('google.off'); assert.equal(g.keyFiles().length, 0); assert.ok(!g.record('kim@example.com').slots.drive); assert.equal((await a.call('state')).ways.google, false); await a.call('settings', { theme: 'dark' });
});
test('a password as well, and Google cannot go while it is the only way in', async () => {
  const g = await world(), a = await app(g); await a.google(); await a.call('google.make'); await assert.rejects(a.call('google.off'), /password first/); await assert.rejects(a.call('google.password', { password: 'short' }), { code: 'weak' });
  await a.call('google.password', { password: PW }); const b = await app(g); await b.call('signIn', { email: g.email, password: PW, host: { kind: 'firebase' } }); assert.deepEqual(b.me.vk, a.me.vk); await a.call('google.off');
});
test('a key file that was deleted is made again by a device that is open; elsewhere it says so', async () => {
  const g = await world(), a = await app(g); await a.google(); await a.call('google.make'); assert.deepEqual((await a.call('google.check')).there, true); g.files.delete(g.keyFiles()[0].id);
  const b = await app(g), r = await b.google(); assert.equal(r.error.code, 'google-gone'); assert.equal(await signedIn(b), false);
  assert.equal((await a.call('google.check')).made, true); assert.equal(g.keyFiles().length, 1); assert.equal((await b.google()).next, 'in'); assert.deepEqual(b.me.vk, a.me.vk);
});
test('a full Drive or a host that fails leaves the old way in and no stray key', async () => {
  const g = await world(), a = await app(g); await a.google(); g.full = true; await assert.rejects(a.call('google.make'), { code: 'google-full' }); g.full = false; g.failSave = 1; await assert.rejects(a.call('google.make')); assert.equal(g.keyFiles().length, 0); await a.call('google.make');
  const old = g.keyFiles()[0].id; await a.call('settings', { theme: 'dark' }); await new Promise((ok) => setTimeout(ok, 100)); g.failSave = 1; assert.equal((await a.google('connect')).ok, false); assert.deepEqual(g.keyFiles().map((f) => f.id), [old]); assert.equal((await (await app(g)).google()).next, 'in');
});
test('the lock opens with Google, also after a restart', async () => {
  const g = await world(), dir = tmp(), a = await app(g, dir); await a.google(); await a.call('google.make'); await a.call('write', { name: 'note.txt', text: 'mine' }); await a.call('lock'); await a.close();
  const b = await app(g, dir), s = await b.call('state'); assert.equal(s.locked, true); assert.deepEqual([s.ways.google, s.ways.password, s.ready.google], [true, false, true]); assert.equal((await b.google('unlock')).next, 'in'); assert.equal(await read(b, 'note.txt'), 'mine');
});
test('the door on this computer takes only the right answer', async () => {
  const d = await loopback(), got = d.answer('right'), ask = (q) => fetch(`${d.address}/${q}`).then((r) => r.status); assert.equal(await ask('?state=wrong&code=x'), 404); assert.equal(await ask('?code=x'), 404); assert.equal(await ask('other?state=right&code=x'), 404);
  assert.equal(await ask('?state=right&code=yes'), 200); assert.deepEqual(await got, { code: 'yes', error: null }); assert.equal(await ask('?state=right&code=again'), 404, 'once only'); d.close(); assert.match(d.address, /^http:\/\/127\.0\.0\.1:\d+$/);
});
