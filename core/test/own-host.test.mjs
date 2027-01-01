// A host of one's own gets a sign-in over https, or inside the own network, and nowhere else.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { safely } from '../src/accounts/safely.js';
import { ownHost } from '../src/accounts/index.js';
import { hostPlace } from '../src/places/host.js';
import { memoryPlace } from '../src/places/memory.js';
import { createStorage } from '../src/storage.js';

const OPEN = ['http://files.example.com', 'http://10.example.com:8787', 'http://203.0.113.7', 'http://[2001:db8::7]:8787', 'http://printer:8787'], HOME = ['http://192.168.1.5:8787', 'http://localhost:8787', 'http://nas:8787', 'http://[fd00::4]:8787'];
const names = { nas: ['192.168.1.9'], localhost: ['127.0.0.1'], printer: ['203.0.113.7'] };
const json = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
test('outside the own network nothing is sent without https', async () => {
  const sent = [], inside = [], out = async (u, o) => { sent.push([u, o.redirect]); return json({ id: 'h', parts: {} }); }, home = { lookup: async (n) => names[n] ?? [], fetch: async (u, o) => { inside.push([u, o.redirect]); return json({ id: 'h', parts: {} }); } };
  for (const b of OPEN) {
    await assert.rejects(ownHost({ base: b, fetch: safely(out, home) }).signIn({ email: 'a@example.com', proof: 'p' }), (e) => e.code === 'open' && /no https/.test(e.message), b);
    await assert.rejects(hostPlace({ base: b, token: 't', fetch: safely(out, home) }).put('x', new Uint8Array(1)), (e) => e.code === 'open' && !e.again, b);
  }
  assert.deepEqual([sent, inside], [[], []]);
  for (const b of HOME) await ownHost({ base: b, fetch: safely(out, home) }).about(); assert.equal(inside.length, 4); assert.deepEqual(sent, [], 'it goes by the way that connects to private addresses only');
  await ownHost({ base: 'https://files.example.com', fetch: safely(out, home) }).about(); assert.equal(sent.length, 1); assert.ok([...sent, ...inside].every((x) => x[1] === 'error'), 'an answer may not lead it out of https');
});
test('where no name can be looked up, only what reads like home is asked', async () => {
  const sent = [], f = safely(async (u) => { sent.push(u); return json({}); }); for (const b of HOME) await f(`${b}/x`); assert.equal(sent.length, 4); for (const b of OPEN.slice(0, 4)) await assert.rejects(f(`${b}/x`), { code: 'open' }); assert.equal(sent.length, 4);
});
/** A made-up host that keeps one account and its parts in memory. */
function madeUp(id) {
  const s = { account: null, parts: new Map(), asked: [] };
  s.answer = async (url, o = {}) => {
    const u = new URL(url), p = u.pathname.replace('/api/v1/', ''), body = typeof o.body === 'string' ? JSON.parse(o.body) : o.body; s.asked.push(`${u.origin} ${o.method} ${p}`);
    if (p === 'about') return json({ id }); if (p === 'accounts') { s.account = body.record; return json({ token: 't', email: body.email, user: 'u' }); }
    if (p === 'account') { if (o.method === 'PUT') s.account = body.record; return json({ record: s.account }); }
    if (p === 'parts') return json({ parts: Object.fromEntries([...s.parts].map(([n, b]) => [n, b.length])) });
    const n = p.slice(6); if (o.method === 'PUT') { s.parts.set(n, new Uint8Array(body)); return json({}); } const b = s.parts.get(n); return b ? new Response(b) : new Response(null, { status: 404 });
  };
  return s;
}
test('an account that was made without https stops sending, keeps everything, and goes on at the https address', async () => {
  const m = new Map(), kv = { get: async (k) => structuredClone(m.get(k)), set: async (k, v) => { m.set(k, structuredClone(v)); }, delete: async (k) => { m.delete(k); } }, here = memoryPlace('here'), host = madeUp('mine'), other = madeUp('another'); let secure = false, old = true; const open = [];
  const at = (u, o) => { const { origin } = new URL(u); if (origin.startsWith('http:')) open.push(u); if (origin === 'https://another.example.com') return other.answer(u, o); if (origin.startsWith('https:') && !(secure && origin === 'https://files.example.com')) throw new TypeError('no answer'); return host.answer(u, o); };
  // The version before this one sent there, which is stood for by a look-up that calls the address one of the own network.
  const platform = { kv, secret: { put: (x) => x, get: (x) => x }, parts: () => here, wipe: async () => {}, can: {}, fetch: async (u, o) => at(u, o), home: { lookup: async () => ['192.168.1.9'], fetch: async (u, o) => at(u, o) } }, start = () => createStorage(platform, { cost: { ops: 2, mem: 64 << 20 } });
  let s = await start(); await s.call('create', { email: 'a@example.com', password: 'made up, long enough 4', host: { kind: 'own', base: 'http://files.home:8080' } }); const { id } = await s.call('write', { name: 'a.txt', bytes: new TextEncoder().encode('kept') }); await s.call('sync'); assert.ok(host.parts.size); await s.close();
  // From here on the same host is known by a name of the outside.
  const mine = m.get('me'); mine.host.base = 'http://files.example.com:8080'; mine.secret = mine.secret.replaceAll('http://files.home:8080', 'http://files.example.com:8080'); open.length = 0;
  s = await start(); await s.call('write', { name: 'b.txt', bytes: new TextEncoder().encode('waits') }); await s.call('sync').catch(() => {}); let st = await s.call('state'); assert.deepEqual(open, [], 'something went out without https'); assert.equal(st.signedIn, true); assert.match(st.places[0].trouble.message, /no https/); assert.equal(st.places[0].trouble.code, 'open');
  assert.equal(new TextDecoder().decode(await s.call('read', { id })), 'kept');
  await assert.rejects(s.call('host.address', { base: 'https://another.example.com' }), /another host/); assert.ok(other.asked.every((x) => x.endsWith('about')), 'another host was told something'); await assert.rejects(s.call('host.address', { base: 'http://files.example.com' }), { code: 'open' });
  secure = true; await s.call('host.address', { base: 'files.example.com' }); await s.call('sync'); st = await s.call('state'); assert.deepEqual(st.sync.errors, []); assert.equal(st.host.base, 'https://files.example.com'); assert.equal(st.places.length, 1); assert.equal(st.places[0].base, 'https://files.example.com'); await s.close();
  // And by itself, when the host has https at the same name.
  const again = m.get('me'); again.host.base = 'http://files.example.com'; again.secret = again.secret.replaceAll('https://files.example.com', 'http://files.example.com'); open.length = 0;
  s = await start(); await s.call('sync'); await s.call('sync'); st = await s.call('state'); assert.equal(st.host.base, 'https://files.example.com'); assert.deepEqual(st.sync.errors, []); assert.deepEqual(open, []); await s.close();
});
