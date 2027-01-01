// The whole app through a VPN file. The first test plays the small program; the second uses the real one for
// WireGuard with a made-up server (needs Go, so it runs where vpn/wireguard was built).
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createStorage } from '@material-storage/core/storage';
import { nodePlatform } from '@material-storage/core/node';
import { createVpnRunner } from '../src/vpn.mjs';
import { githubStandIn } from '../../core/test/github-stand-in.mjs';

const tmp = (n) => mkdtempSync(join(tmpdir(), `ms-${n}-`)), wait = (ms) => new Promise((r) => setTimeout(r, ms)), until = async (f, s = 60) => { for (let i = 0; i < s * 20; i++) { const v = await f(); if (v) return v; await wait(50); } throw new Error('waited too long'); };
const ends = []; after(async () => { for (const e of ends.reverse()) await e(); });

test('the runner gives the file by the first line, uses the proxy with its word, and ends the program', async () => {
  const dir = tmp('vpn'), log = join(dir, 'log.txt'), fake = join(dir, 'fake.mjs');
  writeFileSync(fake, `import { createServer } from 'node:http'; import { connect } from 'node:net'; import { appendFileSync } from 'node:fs'; import { createInterface } from 'node:readline';
let first; const say = (o) => console.log(JSON.stringify(o)), s = createServer(); s.on('connect', (q, c) => { appendFileSync(${JSON.stringify(log)}, q.headers['proxy-authorization'] === 'Basic ' + Buffer.from('storage:' + first.token).toString('base64') ? 'yes ' + q.url + '\\n' : 'no\\n'); const [h, p] = q.url.split(':'), d = connect(p, '127.0.0.1', () => { c.write('HTTP/1.1 200 OK\\r\\n\\r\\n'); d.pipe(c); c.pipe(d); }); d.on('error', () => c.destroy()); c.on('error', () => d.destroy()); });
createInterface({ input: process.stdin }).on('line', (l) => { const o = JSON.parse(l); if (!first) { first = o; s.listen(0, '127.0.0.1', () => { say({ state: 'connecting', proxy: s.address().port }); say({ state: 'connected', proxy: s.address().port, ip: '10.0.0.2' }); say({ up: 5, down: 6 }); }); } else if (o.op === 'stop') { say({ state: 'stopped' }); process.exit(0); } }).on('close', () => process.exit(0));`);
  const web = createServer((q, r) => { let n = 0; q.on('data', (d) => { n += d.length; }).on('end', () => r.end(`${q.method} ${n}`)); }); await new Promise((r) => web.listen(0, '127.0.0.1', r)); ends.push(() => web.close());
  let args; const said = [], run = createVpnRunner({ dirs: [dir], exists: () => true, start: (p, a, o) => { args = [p, ...a]; return spawn(process.execPath, [fake], o); } }), v = run({ kind: 'openvpn', text: 'made up', user: 'me', password: 'a-made-up-word' }, (s) => said.push(s));
  await until(() => said.some((s) => s.state === 'connected')); assert.ok(!args.join(' ').includes('a-made-up-word')); assert.equal(args.length, 1);
  assert.equal(await (await v.fetch(`http://files.made-up.test:${web.address().port}/x`, { method: 'POST', body: new Uint8Array(70_000) })).text(), 'POST 70000'); assert.match(readFileSync(log, 'utf8'), /^yes files\.made-up\.test/);
  // A connection that stays open takes the same way, and never one beside it.
  web.on('upgrade', (r, c) => { const k = createHash('sha1').update(`${r.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64'); c.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${k}\r\nSec-WebSocket-Protocol: binary\r\n\r\n`); c.write(Buffer.from([0x82, 2, 104, 105])); c.on('error', () => {}); });
  const w = new v.socket(`ws://stay.made-up.test:${web.address().port}/`, 'binary'); w.binaryType = 'arraybuffer'; assert.equal(Buffer.from(await new Promise((ok, no) => { w.onmessage = (e) => ok(e.data); w.onerror = () => no(new Error('no connection')); })).toString(), 'hi'); assert.match(readFileSync(log, 'utf8'), /yes stay\.made-up\.test/); w.close();
  await until(() => said.some((s) => s.down === 6)); v.close(); assert.throws(() => new v.socket('ws://stay.made-up.test/')); await wait(200); await assert.rejects(v.fetch('http://files.made-up.test/x')); assert.ok(!said.some((s) => s.state === 'failed'));
  const none = createVpnRunner({ dirs: [dir], exists: () => false }); assert.throws(() => none({ kind: 'openvpn' }, () => {}), /without the program/);
});

const wg = fileURLToPath(new URL('../../vpn/wireguard/', import.meta.url)), go = spawnSync('go', ['version']).status === 0;
test('files go up and come back through a real WireGuard tunnel, and wait while it is away', { skip: !go || process.env.NO_TUNNEL ? 'needs Go' : false, timeout: 400_000 }, async () => {
  const dir = tmp('tunnel'), ending = process.platform === 'win32' ? '.exe' : '', bin = join(dir, 'bin'); mkdirSync(bin);
  const built = process.env.WIREGUARD || join(bin, `material-storage-wireguard${ending}`); if (!process.env.WIREGUARD) assert.equal(spawnSync('go', ['build', '-o', built, '.'], { cwd: wg, env: { ...process.env, CGO_ENABLED: '0' }, stdio: 'inherit' }).status, 0);
  const tests = join(bin, `server${ending}`); assert.equal(spawnSync('go', ['test', '-c', '-o', tests, '.'], { cwd: wg, stdio: 'inherit' }).status, 0); if (!ending) chmodSync(built, 0o755);
  const hub = await githubStandIn(); ends.push(() => hub.close()); const file = join(dir, 'made-up.conf'), port = new URL(hub.base).port, assets = () => [...hub.s.repos.values()].flatMap((r) => r.releases).flatMap((r) => r.assets).length;
  const server = spawn(tests, ['-test.run', 'Serve', '-test.timeout', '0'], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, FORWARD: `127.0.0.1:${port}`, FILE: file } }); let said = ''; server.stdout.on('data', (d) => { said += d; }); ends.push(() => { server.stdin.end(); server.kill(); }); await until(() => said.includes('ready'));
  const steer = async (w) => { said = ''; server.stdin.write(`${w}\n`); await until(() => said.includes(`did ${w}`)); };
  // The storage place has an address that only exists behind the tunnel. Anything beside it would not be found, and is counted.
  let beside = []; const base = 'http://files.made-up.test:8080', make = async (n) => { const s = await createStorage(nodePlatform({ dir: tmp(n), secret: { put: (x) => x, get: (x) => x }, name: n, config: { github: { api: base, uploads: base, gap: 0 } }, fetch: async (u) => { beside.push(String(u)); throw new Error('beside'); }, vpn: createVpnRunner({ dirs: [process.env.WIREGUARD ? join(process.env.WIREGUARD, '..') : bin], exists: (p) => existsSync(p) || !!process.env.WIREGUARD, start: (_p, a, o) => spawn(built, a, o) }) }), { cost: { ops: 2, mem: 64 << 20 } }); ends.push(() => s.close()); return s; };
  const s = await make('one'), sheet = (await s.call('create', { email: 'sam@example.com', password: 'purple otters dance 41', host: { kind: 'device' } })).sheet;
  await s.call('vpn.add', { files: [{ name: 'made-up.conf', bytes: readFileSync(file) }] }); await until(async () => (await s.call('state')).vpn.now.state === 'connected', 30);
  await s.call('place.github', { token: hub.token }); const text = randomBytes(6 << 20), id = (await s.call('write', { name: 'a.bin', bytes: text })).id; await s.call('sync'); assert.ok(assets() > 0, 'nothing arrived'); assert.deepEqual((await s.call('state')).sync.errors, []);
  // The server goes away. What is saved now waits, and goes up by itself afterwards.
  await steer('stop'); await until(async () => (await s.call('state')).vpn.now.state !== 'connected', 40); const had = assets(); await s.call('write', { name: 'b.bin', bytes: randomBytes(3 << 20) }); const going = s.call('sync'); await wait(1500); assert.equal(assets(), had);
  await steer('start'); await going; await until(async () => (await s.call('state')).vpn.now.state === 'connected', 60); await until(() => assets() > had, 60);
  await s.call('makeRoom'); assert.deepEqual(Buffer.from(await s.call('read', { id })), text);
  assert.deepEqual(beside, []); assert.ok(sheet);
});
