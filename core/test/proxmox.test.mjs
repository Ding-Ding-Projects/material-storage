import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pinnedNode } from '../src/platform/pinned-node.js';
import { addressOf, form, proxmoxOps, RIGHTS } from '../src/proxmox/ops.js';
import { frame, reader } from '../src/proxmox/frames.js';
import { cutSchema, flatten } from '../src/proxmox/schema.js';
import { startStandIn } from './proxmox/stand-in.mjs';

async function start(t, o = {}) {
  const s = await startStandIn({ slow: 5, ...o.stand }); t.after(() => s.close()); let data = {}, clock = Date.now(); const news = [];
  const p = proxmoxOps({ platform: { pinned: pinnedNode(), ...o.platform }, now: () => clock, need: () => ({ data }), change: async (f) => { data = f(data); }, emit: (_n, v) => news.push(v), vault: () => o.vault }); t.after(() => p.stop());
  const call = (op, x) => p.ops[`pve.${op}`](x ?? {}), look = () => call('look', { address: `127.0.0.1:${s.port}` });
  return { s, call, look, news, stop: p.stop, get data() { return data; }, later(ms) { clock += ms; }, async add(rights = 'machines', user = 'root@pam', password = 'correct horse') { const c = await look(), to = { host: c.host, port: c.port, pin: c.pin }, { session } = await call('sign', { ...to, user, password }); return { to, id: (await call('add', { session, name: 'Home', rights })).id }; } };
}
const until = async (f) => { for (let i = 0; i < 200; i++) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 10)); } throw new Error('It never came.'); };

test('a certificate nobody vouches for is shown first, and nothing is sent to another one', async (t) => {
  const a = await start(t), c = await a.look(); assert.equal(c.trusted, false); assert.match(c.pin, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/); assert.equal(c.name, 'pve1.example'); assert.deepEqual(c.names, ['pve1.example', '127.0.0.1']); assert.ok(c.to > Date.now());
  const to = { host: c.host, port: c.port }; await assert.rejects(a.call('sign', { ...to, user: 'root@pam', password: 'correct horse' }), { code: 'pve-cert' });
  await assert.rejects(a.call('sign', { ...to, pin: c.pin.replace(/^../, c.pin.startsWith('00') ? '11' : '00'), user: 'root@pam', password: 'correct horse' }), (e) => e.code === 'pve-cert' && e.seen.pin === c.pin); assert.equal(a.s.w.calls.length, 0);
  await assert.rejects(a.call('look', { address: '127.0.0.1:1' }), { code: 'pve-away' });
});

test('signing in once leaves a key with only the picked rights, and no password anywhere', async (t) => {
  const a = await start(t), { id } = await a.add(), kept = JSON.stringify(a.data); assert.ok(!kept.includes('correct horse') && !kept.includes('PVE:'));
  assert.deepEqual(a.s.w.acl.filter((x) => x.ugid === 'root@pam!material-storage').map((x) => x.roleid).sort(), [...RIGHTS.machines].sort()); assert.equal(a.s.w.tokens['root@pam'][0].privsep, 1);
  const { servers } = await a.call('list'); assert.equal(servers[0].name, 'Home'); assert.ok(!JSON.stringify(servers).includes(a.s.w.tokens['root@pam'][0].secret));
  const r = await a.call('ask', { id, path: '/cluster/resources', params: { type: 'vm' } }); assert.equal(r.status, 200); assert.equal(r.data.length, 6); assert.equal(a.s.w.calls.at(-1).by, 'key');
  const second = await a.add(); assert.deepEqual(a.s.w.tokens['root@pam'].map((x) => x.tokenid), ['material-storage', 'material-storage-2']); await a.call('remove', { id: second.id, key: true }); assert.equal(a.s.w.tokens['root@pam'].length, 1); assert.equal((await a.call('list')).servers.length, 1);
});

test('a second step is asked for, and a wrong word is said plainly', async (t) => {
  const a = await start(t), c = await a.look(), to = { host: c.host, port: c.port, pin: c.pin }; await assert.rejects(a.call('sign', { ...to, user: 'sam@pve', password: 'no' }), /not right/);
  const half = await a.call('sign', { ...to, user: 'sam@pve', password: 'sam sam sam' }); assert.deepEqual(half.ways, ['totp', 'recovery']); assert.equal(half.session, undefined);
  await assert.rejects(a.call('sign', { ...to, user: 'sam@pve', challenge: half.challenge, code: '000000' })); const done = await a.call('sign', { ...to, user: 'sam@pve', challenge: half.challenge, code: '123456' }); assert.ok(done.session); assert.deepEqual((await a.call('realms', to)).map((r) => r.realm), ['pam', 'pve']);
});

test('without a key the password is asked for again after the app was closed, and a long stay is renewed', async (t) => {
  const a = await start(t), { id } = await a.add('ask'); assert.equal((await a.call('ask', { id, path: '/nodes' })).status, 200); assert.equal(a.s.w.calls.at(-1).by, 'ticket'); assert.equal((await a.call('ask', { id, method: 'POST', path: '/nodes/pve1/qemu/101/status/start' })).status, 200);
  a.later(61 * 60_000); assert.equal((await a.call('ask', { id, path: '/nodes' })).status, 200); assert.equal(a.s.w.calls.filter((c) => c.path === '/access/ticket').length, 2);
  a.stop(); await assert.rejects(a.call('ask', { id, path: '/nodes' }), { code: 'pve-password' }); await a.call('sign', { id, user: 'root@pam', password: 'correct horse' }); assert.equal((await a.call('ask', { id, path: '/nodes' })).status, 200);
});

test('a pasted key is tried before it is kept', async (t) => {
  const a = await start(t), { to } = await a.add(), k = a.s.w.tokens['root@pam'][0]; await assert.rejects(a.call('add', { ...to, key: 'nonsense' }), /looks like/); await assert.rejects(a.call('add', { ...to, key: 'root@pam!material-storage=12345678-1234-1234-1234-123456789abc' }), /token/);
  await a.call('add', { ...to, key: `PVEAPIToken=root@pam!material-storage=${k.secret}` }); assert.equal((await a.call('list')).servers.length, 2);
});

test('what the server refuses comes back field by field', async (t) => {
  const a = await start(t), { id } = await a.add(), r = await a.call('ask', { id, method: 'POST', path: '/nodes/pve1/qemu', params: { vmid: 100 } }); assert.equal(r.status, 500); assert.match(r.message, /already exists/); await assert.rejects(a.call('ask', { id, path: '/../etc/passwd' })); await assert.rejects(a.call('ask', { id, path: '/nodes?x=1' }));
  assert.equal(form({ a: true, b: false, c: ['x', 'y'], d: undefined, e: 'ü &' }), 'a=1&b=0&c=x&c=y&e=%C3%BC+%26');
});

test('a file goes there in pieces, from the disk and out of the locked files', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pve-')); t.after(() => rmSync(dir, { recursive: true, force: true })); const f = join(dir, 'x.iso'), big = Buffer.alloc(3_000_000, 'abc'); writeFileSync(f, big); const a = await start(t, { vault: { item: () => ({ size: 6 }), stream: async function* () { yield new Uint8Array([1, 2, 3]); yield new Uint8Array([4, 5, 6]); } } }), { id } = await a.add();
  const r = await a.call('upload', { id, job: 'j', node: 'pve1', storage: 'local', content: 'iso', name: 'x "1".iso', path: f }); assert.equal(r.status, 200); assert.ok(a.s.w.files[0].data.equals(big)); assert.equal(a.s.w.files[0].name, 'x _1_.iso'); assert.equal(a.news.at(-1).done, a.news.at(-1).total);
  await a.call('upload', { id, job: 'k', node: 'pve1', storage: 'local', content: 'iso', name: 'y.iso', item: 'i' }); assert.deepEqual([...a.s.w.files[1].data], [1, 2, 3, 4, 5, 6]);
});

test('a text console opens over the checked connection and both sides hear each other', async (t) => {
  const a = await start(t), { id } = await a.add(), p = (await a.call('ask', { id, method: 'POST', path: '/nodes/pve1/lxc/102/termproxy' })).data, { line } = await a.call('open', { id, path: '/nodes/pve1/lxc/102', port: p.port, ticket: p.ticket }), said = () => a.news.filter((n) => n.data).map((n) => Buffer.from(n.data).toString()).join('');
  await a.call('send', { line, data: new TextEncoder().encode(`${p.user}:${p.ticket}\n`) }); await until(() => said().includes('login:')); await a.call('send', { line, data: '0:4:root' }); await until(() => a.s.w.typed === 'root'); await a.call('close', { line });
  await assert.rejects(a.call('open', { id, path: '/nodes/pve1/lxc/102', port: 1, ticket: 'wrong' }), { code: 'pve-socket' });
});

test('messages of every size survive being cut anywhere', () => {
  for (const n of [0, 5, 125, 126, 65535, 65536, 200_000]) { const d = new Uint8Array(n).map((_, i) => i * 7), sent = frame(d), a = 2 + (n > 65535 ? 8 : n > 125 ? 2 : 0), bare = new Uint8Array(sent.length - 4); bare.set(sent.subarray(0, a)); bare[1] &= 127; bare.set(d, a); const got = [], take = reader({ message: (b) => got.push(b) }); for (let i = 0; i < bare.length; i += 7001) take(bare.subarray(i, i + 7001)); assert.deepEqual(got, [d]); }
});

test('the list of commands is cut out of the page around it, old and new', () => {
  for (const w of ['const apiSchema = ', 'var pveapi = ']) { const l = flatten(cutSchema(`${w}[{"path":"/a","info":{"GET":{"name":"x","description":"say \\"];\\" ok","allowtoken":1,"parameters":{"properties":{"n[n]":{"type":"string","optional":1,"format":{"a":{"type":"integer"}}}}}}},"children":[{"path":"/a/{b}","info":{"DELETE":{"name":"y"}}}]}];\nlet z = [];`)); assert.deepEqual(l.map((e) => `${e.method} ${e.path} ${e.token}`), ['GET /a true', 'DELETE /a/{b} false']); assert.equal(l[0].fields[0].format[0].n, 'a'); }
  assert.deepEqual(addressOf('https://pve.example.com:8006/#v1:0'), { host: 'pve.example.com', port: 8006 }); assert.deepEqual(addressOf('192.168.1.10'), { host: '192.168.1.10', port: 8006 }); assert.deepEqual(addressOf('fe80::1'), { host: 'fe80::1', port: 8006 }); assert.deepEqual(addressOf('pve.example.com:443'), { host: 'pve.example.com', port: 443 });
});
