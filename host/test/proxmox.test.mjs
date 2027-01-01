import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAccount, ownHost } from '@material-storage/core/accounts/index';
import { pinnedHost } from '@material-storage/core/platform/pinned-host';
import { proxmoxOps } from '@material-storage/core/proxmox/ops';
import { startStandIn } from '../../core/test/proxmox/stand-in.mjs';
import { createHost } from '../src/server.js';

const cost = { ops: 2, mem: 64 * 1024 * 1024 }, until = async (f) => { for (let i = 0; i < 200; i++) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 10)); } throw new Error('It never came.'); };
/** As much of a browser's way to send a file as is used here. */
class Sender { upload = {}; h = {}; open(m, u) { this.m = m; this.u = u; } setRequestHeader(k, v) { this.h[k] = v; } getResponseHeader(k) { return this.a.headers[k] ?? null; } abort() { this.r?.destroy(); this.onabort(); }
  async send(b) { const body = Buffer.from(await b.arrayBuffer()); this.r = request(this.u, { method: this.m, headers: { ...this.h, 'content-length': body.length } }, async (a) => { this.a = a; this.status = a.statusCode; const l = []; for await (const c of a) l.push(c); this.response = Buffer.concat(l); this.onload(); }); this.r.on('error', () => this.onerror?.()); this.upload.onprogress({ loaded: body.length }); this.r.end(body); } }
async function start(t) {
  const s = await startStandIn({ slow: 5 }), dir = mkdtempSync(join(tmpdir(), 'mshost-')), h = await createHost({ dir, open: true }), { port } = await h.listen(0, '127.0.0.1'), base = `http://127.0.0.1:${port}`;
  t.after(async () => { await h.close(); await s.close(); rmSync(dir, { recursive: true, force: true }); });
  const person = async (email) => { let data = {}; const news = [], a = await createAccount(ownHost({ base }), { email, password: 'three small boats at noon', cost }), p = proxmoxOps({ platform: { pinned: pinnedHost({ session: () => ({ base, token: a.session.token }), Request: Sender }) }, now: Date.now, need: () => ({ data }), change: async (f) => { data = f(data); }, emit: (_n, v) => news.push(v), vault: () => ({ item: () => ({ size: 6 }), async *stream() { yield new Uint8Array([1, 2, 3]); yield new Uint8Array([4, 5, 6]); } }) }); t.after(() => p.stop()); return { news, token: a.session.token, call: (op, x) => p.ops[`pve.${op}`](x ?? {}) }; };
  return { s, h, dir, base, person, address: `127.0.0.1:${s.port}`, async add(a) { const c = await a.call('look', { address: `127.0.0.1:${s.port}` }), to = { host: c.host, port: c.port, pin: c.pin }, { session } = await a.call('sign', { ...to, user: 'root@pam', password: 'correct horse' }); return (await a.call('add', { session, name: 'Home', rights: 'all' })).id; } };
}

test('only the owner says which servers this host reaches, and nobody reaches another one', async (t) => {
  const x = await start(t), sam = await x.person('sam@example.com'), kim = await x.person('kim@example.com');
  for (const p of [sam, kim]) await assert.rejects(p.call('look', { address: x.address }), { code: 'pve-blocked' });
  assert.equal((await kim.call('list')).way.owner, false); assert.equal((await kim.call('list')).way.allowed, undefined); await assert.rejects(kim.call('allow', { address: x.address })); await assert.rejects(kim.call('look', { address: x.address }), { code: 'pve-blocked' });
  await sam.call('allow', { address: x.address }); assert.deepEqual((await sam.call('list')).way, { owner: true, allowed: [x.address] }); assert.equal((await kim.call('look', { address: x.address })).name, 'pve1.example');
  await assert.rejects(kim.call('look', { address: '127.0.0.1:1' }), { code: 'pve-blocked' });
  const ask = (q, o = {}) => fetch(`${x.base}/api/v1/proxmox/${q}`, { headers: { authorization: `Bearer ${kim.token}` }, ...o }), at = `host=127.0.0.1&port=${x.s.port}`;
  for (const path of ['/etc/passwd', '/api2/json/../../etc', '/api2/json/nodes%0d%0aX: y z', 'http://other/']) assert.equal((await ask(`ask?${at}&path=${encodeURIComponent(path)}`)).status, 400, path);
  assert.equal((await fetch(`${x.base}/api/v1/proxmox/ask?${at}&path=/api2/json/version`)).status, 401); assert.equal(x.s.w.calls.length, 0);
});

test('signing in, asking, ordering and sending a file work through the host, and it keeps nothing of them', async (t) => {
  const x = await start(t), a = await x.person('sam@example.com'); await a.call('allow', { address: x.address }); const id = await x.add(a);
  const r = await a.call('ask', { id, path: '/cluster/resources', params: { type: 'vm' } }); assert.equal(r.data.length, 6); assert.equal(x.s.w.calls.at(-1).by, 'key');
  assert.equal((await a.call('ask', { id, method: 'POST', path: '/nodes/pve1/qemu/101/status/start' })).status, 200); const no = await a.call('ask', { id, path: '/nothing/here' }); assert.ok(no.status >= 400 && no.message);
  for (const o of [{ blob: new Blob(['hello']) }, { item: 'x' }]) { const u = await a.call('upload', { id, job: 'j', node: 'pve1', storage: 'local', content: 'iso', name: 'small.iso', ...o }); assert.equal(u.status, 200, u.message); assert.match(u.data, /^UPID:/); }
  const kept = readdirSync(x.dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => readFileSync(join(f.parentPath, f.name), 'latin1')).join('\n'), { secret } = x.s.w.tokens['root@pam'][0]; for (const w of ['correct horse', secret, 'PVEAuthCookie']) assert.ok(!kept.includes(w), w);
});

test('another certificate is refused before anything is sent', async (t) => {
  const x = await start(t), a = await x.person('sam@example.com'); await a.call('allow', { address: x.address }); const c = await a.call('look', { address: x.address }), n = x.s.w.calls.length;
  await assert.rejects(a.call('sign', { host: c.host, port: c.port, pin: c.pin.replace(/^../, c.pin.startsWith('00') ? '11' : '00'), user: 'root@pam', password: 'correct horse' }), (e) => e.code === 'pve-cert' && e.seen.pin === c.pin); assert.equal(x.s.w.calls.length, n);
});

test('a console goes through with a ticket that works once', async (t) => {
  const x = await start(t), a = await x.person('sam@example.com'); await a.call('allow', { address: x.address }); const id = await x.add(a);
  const { data: d } = await a.call('ask', { id, method: 'POST', path: '/nodes/pve1/lxc/102/termproxy' }), { line } = await a.call('open', { id, path: '/nodes/pve1/lxc/102', port: d.port, ticket: d.ticket }), heard = () => a.news.filter((n) => n.line === line && n.data).map((n) => new TextDecoder().decode(n.data)).join('');
  await a.call('send', { line, data: new TextEncoder().encode(`${d.user}:${d.ticket}\n`) }); await until(() => heard().includes('login')); await a.call('close', { line });
  const head = { authorization: `Bearer ${a.token}`, 'content-type': 'application/json' }, path = `/api2/json/nodes/pve1/lxc/102/vncwebsocket?port=1&vncticket=x`, { ticket } = await (await fetch(`${x.base}/api/v1/proxmox/screen`, { method: 'POST', headers: head, body: JSON.stringify({ host: '127.0.0.1', port: x.s.port, path }) })).json();
  const open = (k) => new Promise((ok) => { const s = new WebSocket(`${x.base.replace('http', 'ws')}/api/v1/proxmox/screen?ticket=${k}`, 'binary'); s.onopen = () => { s.close(); ok(true); }; s.onerror = () => ok(false); });
  await open(ticket); assert.equal(await open(ticket), false); assert.equal(await open('nothing'), false);
});
