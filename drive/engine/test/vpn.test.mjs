// The drive through a VPN file: the C++ reader against the one of the other apps, and a whole drive whose storage
// place only exists behind a real WireGuard tunnel to a made-up server.
//   HOSTS: this computer knows printer.local as 203.0.113.7, an address of the outside, and shelf.local as 127.0.0.1.
//   ENGINE_TOOL, DRIVE_TEST: the built programs. VPN_PROGRAMS: a folder with material-storage-wireguard. VPN_SERVER: vpn/wireguard's own test program.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer as web } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { atHome, privateIp, readVpnFile } from '../../../core/src/vpn.js';
import { createHost } from '../../../host/src/server.js';
import { githubStandIn } from '../../../core/test/github-stand-in.mjs';
const temp = (t) => { const d = mkdtempSync(join(tmpdir(), 'ms-')); t.after(() => rmSync(d, { recursive: true, force: true, maxRetries: 9 })); return d; }, wait = (ms) => new Promise((r) => setTimeout(r, ms)), sha = (b) => createHash('sha256').update(b).digest('hex');
const until = async (what, f, s = 40) => { for (let i = 0; i < s * 20; i++) { const v = await f(); if (v) { console.log(`good: ${what}`); return v; } await wait(50); } throw new Error(`never came: ${what}`); };
/** Answers come back by their number, so one request may wait while others go on. */
function talk(t, program, env = {}) {
  const c = spawn(program, [], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, ...env } }), open = new Map(); let n = 0; createInterface({ input: c.stdout }).on('line', (l) => { let r; try { r = JSON.parse(l); } catch { console.log(l); return; } const w = open.get(r.n ?? [...open.keys()][0]); open.delete(r.n ?? [...open.keys()][0]); if ('ok' in r) w?.ok(r.ok); else w?.no(Object.assign(new Error(r.error), { code: r.code })); });
  c.on('exit', () => { for (const w of open.values()) w.no(new Error('The program stopped.')); }); t.after(() => c.kill()); const send = (o) => new Promise((ok, no) => { open.set(++n, { ok, no }); c.stdin.write(`${JSON.stringify({ n, ...o })}\n`); }); return { c, call: (op, o = {}) => send({ op, o }), flat: (op, o = {}) => send({ op, ...o }) };
}
/** The made-up server. What is asked for behind it goes to that port of this computer. */
async function tunnel(t, port, file) {
  const server = spawn(process.env.VPN_SERVER, ['-test.run', 'Serve', '-test.timeout', '0'], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, FORWARD: `127.0.0.1:${port}`, FILE: file } }); let said = ''; server.stdout.on('data', (d) => { said += d; }); t.after(() => { server.stdin.end(); server.kill(); }); await until('the made-up server', () => said.includes('ready'));
  return { steer: async (w) => { said = ''; server.stdin.write(`${w}\n`); await until(`the server hears ${w}`, () => said.includes(`did ${w}`)); } };
}
/** Whatever would go out beside the tunnel comes to this proxy, and is counted. */
async function trap(t) { let n = 0; const s = createServer((c) => { n++; c.destroy(); }); await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => s.close()); const at = `http://127.0.0.1:${s.address().port}`; return { count: () => n, env: { http_proxy: at, HTTP_PROXY: at, https_proxy: at, all_proxy: at } }; }
const KEY = randomBytes(32).toString('base64'), WG = `[Interface]\r\n# made up\r\nPrivateKey = ${KEY}\r\nAddress = 10.5.0.2/32\r\nDNS = 103.86.96.100, 103.86.99.100\r\n\r\n[Peer]\r\nPublicKey=${KEY}\r\nAllowedIPs = 0.0.0.0/0, ::/0\r\nEndpoint = 198.51.100.24:51820\r\nPersistentKeepalive = 25\r\n`;
const OVPN = `client\ndev tun\nproto udp\nremote 198.51.100.9 1194\nresolv-retry infinite\nremote-random\nnobind\nmssfix 1450\nping 15\nreneg-sec 0\ncomp-lzo no\nverify-x509-name CN=made-up.test\n\nremote-cert-tls server\n\nauth-user-pass\nverb 3\npull\ncipher AES-256-CBC\nauth SHA512\n<ca>\n-----BEGIN CERTIFICATE-----\nAAAA  \n-----END CERTIFICATE-----\n</ca>\nkey-direction 1\n<tls-auth>\n#\n# 2048 bit\n#\nabcd\n</tls-auth>\n`;

test('a VPN file is read as the other apps read it', { skip: !process.env.ENGINE_TOOL }, async (t) => {
  const { flat } = talk(t, process.env.ENGINE_TOOL), all = [['C:\\x\\Zurich_1.conf', WG], ['ca1.nordvpn.com.udp.ovpn', OVPN], ['a.b__c..d.OVPN', `\ufeff${OVPN}`], ['.conf', WG], ['Zürich – schnell.conf', WG.replaceAll('\r\n', '\r')],
    ['a.ovpn', `${OVPN}script-security 2\nup "/bin/sh x"\n--down y\nplugin z.so\nmanagement 127.0.0.1 7505\nlog /etc/x\nup z\nroute-up q\n<http-proxy-user-pass>\nx\n</http-proxy-user-pass>\nauth-user-pass /etc/passwd\n${'n'.repeat(60)} 1\n`], ['tcp.ovpn', OVPN.replace('proto udp', 'proto tcp-client').replace('9 1194', '9 443 tcp')], ['group.ovpn', OVPN.replace('remote 198.51.100.9 1194', '<connection>\nremote a.example 1 udp\n</connection>\n<connection>\nremote b.example 2 tcp\n</connection>\nport 7')], ['open.ovpn', `${OVPN}<connection>\n`],
    ['b.conf', WG.replace('[Peer]', 'PostUp = rm -rf /\r\npredown=x\r\nTable = off\r\nno sense at all\r\n[Peer]\r\nEndpoint2 = 1 ; x')], ['c.conf', `${WG}[Other]\nPrivateKey = x\n`], ['nordvpn.der', 'x'], ['x.mobileconfig', ''], ['files.zip', ''], ['x.txt', 'hello'], ['x.txt', 'developer\nclients'], ['x.txt', '  --client\n'], ['x.conf', WG.replace(KEY, 'short')], ['x.conf', WG.replace(/DNS.*\r\n/, '')], ['x.conf', WG.replace(/Address.*\r\n/, '')], ['x.conf', WG.replace(/Endpoint.*\r\n/, '')],
    ['x.ovpn', OVPN.replace('dev tun', 'dev tap')], ['x.ovpn', OVPN.replace(/<ca>[^]*<\/ca>/, 'ca ca.crt')], ['x.ovpn', OVPN.replace(/<ca>[^]*<\/ca>/, '')], ['x.ovpn', OVPN.replace('</ca>', '')], ['x.ovpn', OVPN.replace(/remote 1.*\n/, '')], ['x.conf', `${WG}[Peer]\n`], ['x.conf', 'a'.repeat(300_000)], ['x.conf', `${WG}\0`], ['x.conf', '']];
  for (const [name, text] of all) { const mine = await flat('vpnFile', { name, b64: Buffer.from(text).toString('base64url') }); assert.deepEqual(mine, JSON.parse(JSON.stringify(readVpnFile(name, Buffer.from(text)))), name); }
  assert.equal((await flat('vpnFile', { name: 'x.conf', b64: Buffer.from([0xff, 0xfe, 0x41]).toString('base64url') })).ok, false);
});

// Names that begin like a private address, or like the start of an IPv6 one. They are ordinary sites.
const NAMES = ['http://10.example.com/x', 'https://127.example.net', 'http://192.168.example.org', 'http://192.168.1.1.nip.example', 'http://169.254.example.com', 'http://172.16.example.com', 'http://fc.example.com', 'https://fdisk.example.com', 'https://feather.example.com', 'http://fe80.example.com', 'http://10.0.0.1@files.example.com/', 'http://files.example.com/10.0.0.1', 'http://10.0.0.1.example.com:8080', 'http://local.example.com', 'http://homelan.example'];
const HOME = ['http://10.0.0.1', 'http://127.0.0.1:1', 'http://192.168.1.5:8787/x', 'http://169.254.1.1/', 'http://172.16.0.1', 'http://172.31.255.255', 'http://[::1]/', 'http://[fd00::1]/', 'http://[fc12:3::4]', 'http://[fe80::1]/', 'http://[febf::1]/', 'http://[::ffff:192.168.1.1]/', 'http://[0:0:0:0:0:ffff:0a00:0001]/', 'http://0x7f.1/', 'http://2130706433/', 'http://0300.0250.1.1/', 'http://10.1/', 'http://192.168.257/', 'http://10.0.0.1./'];
const AWAY = ['https://api.github.com/x', 'http://172.15.0.1', 'http://172.32.0.1', 'http://11.0.0.1', 'http://192.169.1.1', 'http://100.64.0.1', 'http://0.0.0.0', 'http://8.8.8.8', 'http://[2001:db8::1]:80/', 'http://[fec0::1]/', 'http://[fe7f::1]/', 'http://[::ffff:8.8.8.8]/', 'http://[::a00:1]/', 'http://[64:ff9b::a00:1]/', 'http://0x08080808/', 'nonsense', ''];
test('only what really leads into the own network counts as home, as in the other apps', { skip: !process.env.ENGINE_TOOL }, async (t) => {
  const { flat } = talk(t, process.env.ENGINE_TOOL), names = { nas: ['192.168.1.9', 'fe80::1%eth0'], 'box.local': ['10.0.0.4'], 'files.home.arpa': ['fd00::4'], printer: ['203.0.113.7'], 'nas.local': ['203.0.113.7'], 'mixed.lan': ['192.168.1.9', '203.0.113.7'], 'empty.internal': [] };
  const look = async (n) => { if (!names[n]) throw new Error('ENOTFOUND'); return names[n]; }, there = async (url) => flat('atHome', { url, names });
  for (const url of [...NAMES, ...AWAY]) { const r = await there(url); assert.equal(r.home, false, url); assert.deepEqual(r.asked, [], `${url} was looked up beside the VPN`); assert.equal(await atHome(url, look), false, url); } for (const url of HOME) { const r = await there(url); assert.equal(r.home, true, url); assert.deepEqual(r.asked, []); }
  for (const [url, want] of [['http://nas/x', true], ['http://NAS./x', true], ['http://box.local', true], ['http://files.home.arpa/', true], ['http://printer/', false], ['http://nas.local:8787', false], ['http://mixed.lan', false], ['http://empty.internal', false], ['http://gone.local', true]]) { assert.equal((await there(url)).home, want, url); assert.equal(await atHome(url, look), want, url); }
  for (const address of ['10.0.0.1', 'fe80::1%eth0', '::ffff:10.0.0.1', '::1', 'FD00::1', '10.example.com', '10.0.0', '10.0.0.256', '010.0.0.1x', 'fd', 'fdisk', '', '::', '1::', '8.8.8.8']) assert.equal(await flat('privateIp', { address }), privateIp(address), address);
});
test('the way home connects to private addresses only, also after a redirect', { skip: !process.env.ENGINE_TOOL }, async (t) => {
  let lines = 0, to = ''; const s = web((q, r) => { if (q.url === '/away') { r.writeHead(302, { location: to }); return r.end(); } r.end('here'); }); s.on('connection', () => { lines++; }); await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); s.close(); }); const port = s.address().port, at = `http://127.0.0.1:${port}`, { flat } = talk(t, process.env.ENGINE_TOOL, { http_proxy: 'http://127.0.0.1:9', all_proxy: 'http://127.0.0.1:9', no_proxy: '127.0.0.1' }), home = (url) => flat('fetch', { url, home: true }), out = { code: 'outside' };
  assert.equal((await flat('fetch', { url: `${at}/x` })).text, 'here'); assert.equal(lines, 1); assert.equal((await home(`${at}/x`)).text, 'here'); assert.equal(lines, 2, 'a line that was opened before the rule is not used'); assert.equal((await home(`${at}/x`)).text, 'here'); assert.equal(lines, 2); assert.equal((await home(`http://localhost:${port}/x`)).text, 'here');
  const away = ['http://203.0.113.7/', 'http://[2001:db8::7]/', ...(process.env.HOSTS ? [`http://printer.local:${port}/`] : [])]; for (const u of away) await assert.rejects(home(u), out, u); for (to of away) await assert.rejects(home(`${at}/away`), out, `to ${to}`); if (process.env.HOSTS) assert.equal((await home(`http://shelf.local:${port}/x`)).text, 'here');
});

test('files go up and come down through a real tunnel, and wait while it is away', { skip: !process.env.VPN_SERVER, timeout: 300_000 }, async (t) => {
  const dir = temp(t), hub = await githubStandIn(), file = join(dir, 'made-up.conf'), assets = () => [...hub.s.repos.values()].flatMap((r) => r.releases).flatMap((r) => r.assets).length; t.after(() => hub.close());
  const { steer } = await tunnel(t, new URL(hub.base).port, file);
  const side = await trap(t), base = 'http://files.made-up.test:8080';
  const home = join(dir, 'home'), d = talk(t, process.env.DRIVE_TEST, { TALK: home, VPN_PROGRAMS: process.env.VPN_PROGRAMS, ...side.env, DRIVE_FAST: '1', CONFIG: JSON.stringify({ github: { api: base, uploads: base, gap: 0 } }) }), { call } = d, now = () => call('drive.now'), vpn = async () => (await now()).vpn;
  await call('create', { email: 'sam@example.com', password: 'purple otters dance 41', host: { kind: 'device' }, invite: '' });
  const b64 = readFileSync(file).toString('base64url'), seen = await call('vpn.read', { files: [{ name: 'made-up.conf', b64 }, { name: 'c.der', b64: '' }] }); assert.deepEqual(seen.map((x) => x.ok), [true, false]); assert.ok(!JSON.stringify(seen).includes('PrivateKey'));
  await call('vpn.add', { files: [{ name: 'made-up.conf', b64, as: 'Zurich' }] }); await until('it is connected', async () => (await vpn()).now.state === 'connected'); const st = JSON.stringify([await call('state'), await now()]); assert.ok(!st.includes('PrivateKey')); assert.match(st, /"name":"Zurich"/);
  await call('place.github', { token: hub.token }); const one = randomBytes(6 << 20), two = randomBytes(3 << 20); writeFileSync(join(dir, 'one'), one); writeFileSync(join(dir, 'two'), two); await call('@write', { path: 'one.bin', file: join(dir, 'one') });
  const inSync = (p) => async () => { const n = await now(), e = await call('@look', { path: p }); return !n.uploads.length && e?.inSync && n.sync.state === 'idle'; }; await until('the first file went up through it', inSync('one.bin')); assert.ok(assets() > 0);

  // The server goes away. What is saved now waits, says why, and nothing of it goes out beside the tunnel.
  await steer('stop'); await until('it says that the VPN is away', async () => (await vpn()).now.state !== 'connected'); await until('transfers wait, and it says why', async () => (await now()).paused?.why === 'vpn'); const had = assets(); await call('@write', { path: 'two.bin', file: join(dir, 'two') });
  await until('the new file waits', async () => (await now()).uploads.some((u) => u.path === 'two.bin' && u.state === 'waiting') || (await now()).safety.onlyHere > 0); await wait(2500); assert.equal(assets(), had);
  // A file that has to come down waits a while for the way, and then says so instead of going around it.
  await call('drive.free', { paths: ['one.bin'] }); await until('the first is online only', async () => (await call('@look', { path: 'one.bin' })).online); await call('makeRoom').catch(() => {}); const from = Date.now(); let why; await call('@read', { path: 'one.bin' }).catch((e) => { why = e; }); assert.ok(why, 'it was read without the way'); assert.ok(Date.now() - from < 23_000); console.log(`good: opening it says so after ${Math.round((Date.now() - from) / 1000)} seconds: ${why.message}`);
  await steer('start');
  await until('the second went up by itself', inSync('two.bin'), 60); assert.ok(assets() > had); assert.equal((await now()).paused, null);

  // It drops for a moment only: a file that is being opened just takes a little longer.
  await call('drive.free', { paths: ['one.bin'] }).catch(() => {}); await call('makeRoom').catch(() => {}); await steer('stop'); await until('it is away again', async () => (await vpn()).now.state !== 'connected'); const waits = call('@read', { path: 'one.bin' }); await wait(500); await steer('start'); assert.equal(await waits, sha(one)); console.log('good: one that is waited for opens once the VPN is back');

  // Starting again keeps the choice. With both switches off everything goes the usual way, which here is the trap.
  assert.equal(side.count(), 0); await call('@again'); await until('it connects by itself after a restart', async () => (await vpn()).now.state === 'connected'); assert.equal(side.count(), 0); assert.ok((await call('vpn.try')).ms >= 0);
  await call('vpn.ways', { up: false }); await call('@write', { path: 'three.bin', file: join(dir, 'two') }); await until('without the switch for uploads they take the usual way', () => side.count() > 0); const n = side.count(); assert.equal((await vpn()).now.state, 'connected'); await call('drive.free', { paths: ['two.bin'] }); await call('makeRoom').catch(() => {}); assert.equal(await call('@read', { path: 'two.bin' }), sha(two)); console.log(`good: downloads still go through it (${side.count() - n} tries beside it, from the upload)`);
  await call('vpn.remove', { id: (await vpn()).use }); const v = await vpn(); assert.deepEqual([v.use, v.now.state, v.list.length], [null, 'off', 0]); d.c.stdin.end(); await new Promise((r) => d.c.on('exit', r));
});

test('a host whose name only reads like home goes through the tunnel, and a real one at home does not wait', { skip: !process.env.VPN_SERVER || !process.env.HOSTS, timeout: 200_000 }, async (t) => {
  const dir = temp(t), data = join(dir, 'host'), host = await createHost({ dir: data, open: true }), who = { email: 'sam@example.com', password: 'purple otters dance 41' }, { port } = await host.listen(0, '127.0.0.1'); t.after(() => host.close()); const file = join(dir, 'made-up.conf'), arrived = () => readdirSync(data, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).reduce((n, e) => n + statSync(join(e.parentPath ?? e.path, e.name)).size, 0);
  const first = talk(t, process.env.DRIVE_TEST, { TALK: join(dir, 'first'), DRIVE_FAST: '1' }); await first.call('create', { ...who, host: { kind: 'own', base: `http://127.0.0.1:${port}` }, invite: '' }); first.c.stdin.end(); await new Promise((r) => first.c.on('exit', r));
  const { steer } = await tunnel(t, port, file), side = await trap(t), d = talk(t, process.env.DRIVE_TEST, { TALK: join(dir, 'home'), VPN_PROGRAMS: process.env.VPN_PROGRAMS, DRIVE_FAST: '1', ...side.env }), { call } = d, now = () => call('drive.now');
  await call('create', { ...who, host: { kind: 'device' }, invite: '' }); await call('vpn.add', { files: [{ name: 'made-up.conf', b64: readFileSync(file).toString('base64url') }] }); await until('it is connected', async () => (await now()).vpn.now.state === 'connected');
  await call('place.host', { ...who, base: 'http://printer.local:8080' }); console.log('good: the sign-in at printer.local went through the tunnel'); const one = randomBytes(5 << 20); writeFileSync(join(dir, 'one'), one); await call('@write', { path: 'one.bin', file: join(dir, 'one') }); const up = (path) => async () => { const n = await now(), f = await call('drive.id', { path }); return !!f?.id && !n.uploads.length && n.sync.state === 'idle' && n.safety.onlyHere === 0; }; await until('and so did a file', up('one.bin'), 60); assert.ok(arrived() > one.length); assert.equal(side.count(), 0);
  // The tunnel is away. The host that only reads like home waits. One that is at home goes on.
  await steer('stop'); await until('it waits', async () => (await now()).paused?.why === 'vpn', 80); await call('place.host', { ...who, base: `http://shelf.local:${port}` }); const had = arrived(); await call('@write', { path: 'two.bin', file: join(dir, 'one') }); await until('a real host at home takes files meanwhile', async () => arrived() > had, 60); const n = await now(); assert.equal(n.paused, null); assert.equal(n.vpn.now.state === 'connected', false); assert.equal(side.count(), 0); await steer('start'); await until('both are there again', up('two.bin'), 60); assert.equal(side.count(), 0);
});
