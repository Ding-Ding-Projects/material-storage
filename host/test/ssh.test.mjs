import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer, connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAccount, ownHost } from '@material-storage/core/accounts/index';
import { linesHost } from '@material-storage/core/platform/pinned-host';
import { sshEngine } from '@material-storage/core/ssh/engine';
import { sshOps } from '@material-storage/core/ssh/ops';
import { hasServer, startServer } from '../../core/test/ssh/server.mjs';
import { createHost } from '../src/server.js';

const real = { skip: !hasServer && 'There is no OpenSSH server here.' }, wake = () => sshEngine(async () => new Uint8Array(readFileSync(new URL('../../core/src/ssh/ssh.pack', import.meta.url)))), until = async (f) => { for (let i = 0; i < 400; i++) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 10)); } throw new Error('It never came.'); };
async function start(t) {
  const dir = mkdtempSync(join(tmpdir(), 'mshost-')), h = await createHost({ dir, open: true }), { port } = await h.listen(0, '127.0.0.1'), base = `http://127.0.0.1:${port}`; t.after(async () => { await h.close(); rmSync(dir, { recursive: true, force: true }); });
  return { dir, base, async person(email) { let data = {}; const news = [], a = await createAccount(ownHost({ base }), { email, password: 'three small boats at noon', cost: { ops: 2, mem: 64 * 1024 * 1024 } }), lines = linesHost({ session: () => ({ base, token: a.session.token }) }), p = sshOps({ platform: { lines, ssh: wake }, now: Date.now, need: () => ({ data }), change: async (f) => { data = f(data); }, vault: () => undefined, emit: (_n, v) => { news.push(v); if (v.ask) void p.ops['ssh.answer']({ ask: v.ask, value: 'yes' }); } }); t.after(() => p.stop()); return { lines, news, token: a.session.token, call: (op, o) => p.ops[`ssh.${op}`](o ?? {}), run: p.run }; } };
}
const echo = async (t, on) => { const s = createServer({ allowHalfOpen: true }, on).listen(0, '127.0.0.1'); t.after(() => s.close()); await new Promise((r) => s.once('listening', r)); return { host: '127.0.0.1', port: s.address().port }; };
const all = async (l) => { const p = []; for (let b; (b = await l.read()); ) p.push(b); return Buffer.concat(p); };

test('a line goes only to what the owner of the host allowed, with a ticket that works once', async (t) => {
  const x = await start(t), sam = await x.person('sam@example.com'), kim = await x.person('kim@example.com'), to = await echo(t, (c) => { c.on('error', () => {}); c.pipe(c); });
  for (const p of [sam, kim]) await assert.rejects(p.lines.dial(to), { code: 'ssh-blocked' }); assert.deepEqual(await sam.call('blocked'), { ...to, owner: true }); assert.equal((await kim.call('blocked')).owner, false);
  await assert.rejects(kim.call('allow', to)); await assert.rejects(kim.lines.dial(to), { code: 'ssh-blocked' }); await sam.call('allow', to); const l = await kim.lines.dial(to); await l.write(new Uint8Array([1, 2])); assert.deepEqual([...await l.read()], [1, 2]); l.close();
  const ask = (token) => fetch(`${x.base}/api/v1/proxmox/line`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(to) }); assert.equal((await ask()).status, 401); const { ticket } = await (await ask(kim.token)).json();
  const open = (k, at = 'line') => new Promise((ok) => { const s = new WebSocket(`${x.base.replace('http', 'ws')}/api/v1/proxmox/${at}?ticket=${k}`, 'binary'); s.onopen = () => { s.close(); ok(true); }; s.onerror = () => ok(false); });
  assert.equal(await open(ticket, 'screen'), false); assert.equal(await open(ticket), true); assert.equal(await open(ticket), false); assert.equal(await open('nothing'), false);
  const shut = createServer().listen(0, '127.0.0.1'); await new Promise((r) => shut.once('listening', r)); const gone = { host: '127.0.0.1', port: shut.address().port }; await new Promise((r) => shut.close(r)); await sam.call('allow', gone); await assert.rejects(sam.lines.dial(gone), { code: 'ssh-away', message: 'Nothing answers at that address and port.' });
});
test('much goes both ways whole, and one side may end first', async (t) => {
  const x = await start(t), sam = await x.person('sam@example.com'), big = Buffer.alloc(9 << 20, 'a line of text. '), to = await echo(t, (c) => { c.on('error', () => {}); const got = []; c.on('data', (b) => got.push(b)); c.on('end', () => c.end(Buffer.concat(got))); }); await sam.call('allow', to);
  const l = await sam.lines.dial(to); for (let i = 0; i < big.length; i += 100_000) await l.write(new Uint8Array(big.subarray(i, i + 100_000))); l.finish(); assert.ok((await all(l)).equals(big)); l.close();
});
test('SSH works through the host, which keeps and sees nothing of it', real, async (t) => {
  const x = await start(t), s = await startServer(); t.after(() => s.close()); const a = await x.person('sam@example.com'), k = await a.call('key.make', { name: 'mine' }); s.allow(k.public); await a.call('allow', { host: '127.0.0.1', port: s.port });
  const { id } = await a.call('save', { host: { name: 'Box', host: '127.0.0.1', port: s.port, user: s.user, keys: [k.id] } }), r = await a.call('run', { host: id, command: 'echo hi; exit 3' }); assert.deepEqual([r.code, r.out], [3, 'hi\n']); assert.equal((await a.call('list')).doorsHere, false);
  const { line } = await a.call('shell', { host: id, cols: 80, rows: 24 }); await a.call('type', { line, data: 'echo $((40+2))x\n' }); await until(() => a.news.filter((v) => v.line === line && v.data).map((v) => Buffer.from(v.data).toString()).join('').includes('42x'));
  const kept = readdirSync(x.dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => readFileSync(join(f.parentPath, f.name), 'latin1')).join('\n'); assert.ok(!kept.includes('PRIVATE KEY') && !kept.includes(k.print));
});
