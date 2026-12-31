import assert from 'node:assert/strict';
import { test } from 'node:test';
import { atHome, createVpn, near, privateIp, readVpnFile } from '../src/vpn.js';
import { memoryPlace } from '../src/places/memory.js';
import { createStorage } from '../src/storage.js';

const KEY = `${'A'.repeat(43)}=`, WG = `[Interface]\r\nPrivateKey = ${KEY}\r\nAddress = 10.5.0.2/16\r\nDNS = 103.86.96.100\r\n\r\n[Peer]\r\nPublicKey = ${KEY}\r\nAllowedIPs = 0.0.0.0/0, ::/0\r\nEndpoint = 198.51.100.24:51820\r\n`;
// Written like a large VPN service writes them, with made-up keys.
const OVPN = `client\ndev tun\nproto udp\nremote 198.51.100.9 1194\nresolv-retry infinite\nremote-random\nnobind\ntun-mtu 1500\ntun-mtu-extra 32\nmssfix 1450\npersist-key\npersist-tun\nping 15\nping-restart 0\nping-timer-rem\nreneg-sec 0\ncomp-lzo no\nverify-x509-name CN=made-up.test\n\nremote-cert-tls server\n\nauth-user-pass\nverb 3\npull\nfast-io\ncipher AES-256-CBC\nauth SHA512\n<ca>\n-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n</ca>\nkey-direction 1\n<tls-auth>\n#\n# 2048 bit OpenVPN static key\n#\n-----BEGIN OpenVPN Static key V1-----\nabcd\n-----END OpenVPN Static key V1-----\n</tls-auth>\n`;

test('the kind of file is told by itself, and nothing that runs a program goes on', () => {
  const w = readVpnFile('C:\\x\\Zurich_1.conf', WG); assert.deepEqual([w.ok, w.kind, w.server, w.name, w.user], [true, 'wireguard', '198.51.100.24:51820', 'Zurich 1', false]);
  const o = readVpnFile('ca1.nordvpn.com.udp.ovpn', new TextEncoder().encode(OVPN)); assert.deepEqual([o.ok, o.kind, o.proto, o.server, o.user, o.left], [true, 'openvpn', 'UDP', '198.51.100.9:1194', true, []]); assert.match(o.text, /<tls-auth>[^]*abcd[^]*<\/tls-auth>/);
  const bad = readVpnFile('a.ovpn', `${OVPN}script-security 2\nup "/bin/sh x"\n--down y\nplugin z.so\nmanagement 127.0.0.1 7505\nlog /etc/x\nroute-up q\n<http-proxy-user-pass>\nx\n</http-proxy-user-pass>\nauth-user-pass /etc/passwd\n`);
  assert.deepEqual(bad.left, ['script-security', 'up', 'down', 'plugin', 'management', 'log', 'route-up', 'http-proxy-user-pass']); for (const n of ['script', '/bin/sh', 'plugin', 'management', 'passwd', 'route-up']) assert.ok(!bad.text.includes(n), n);
  const hooks = readVpnFile('b.conf', WG.replace('[Peer]', 'PostUp = rm -rf /\r\npredown=x\r\nTable = off\r\n[Peer]')); assert.deepEqual(hooks.left, ['PostUp', 'predown']); assert.ok(!/rm|down/i.test(hooks.text));
});
test('a file that cannot be used says why', () => {
  for (const [n, t, why] of [['nordvpn.der', 'x', /IKEv2/], ['x.mobileconfig', '', /IKEv2/], ['files.zip', '', /zip/], ['x.txt', 'hello', /not a connection file/], ['x.conf', WG.replace(KEY, 'short'), /not whole/], ['x.conf', WG.replace(/DNS.*\r\n/, ''), /DNS/], ['x.ovpn', OVPN.replace('dev tun', 'dev tap'), /dev tun/], ['x.ovpn', OVPN.replace(/<ca>[^]*<\/ca>/, 'ca ca.crt'), /another file/], ['x.ovpn', OVPN.replace(/<ca>[^]*<\/ca>/, ''), /certificate/], ['x.ovpn', OVPN.replace('</ca>', ''), /never ends/], ['x.conf', `${WG}[Peer]\n`, /more than one/], ['x.conf', 'a'.repeat(300_000), /too large/]]) { const r = readVpnFile(n, t); assert.equal(r.ok, false, n); assert.match(r.why, why); assert.ok(!r.why.includes(KEY)); }
});
// Names that begin like a private address, or like the start of an IPv6 one, once went out beside the VPN.
const NAMES = ['http://10.example.com/x', 'https://127.example.net', 'http://192.168.example.org', 'http://192.168.1.1.nip.example', 'http://169.254.example.com', 'http://172.16.example.com', 'http://fc.example.com', 'https://fdisk.example.com', 'https://fcbank.example', 'https://feather.example.com', 'https://february.example.com', 'http://fe80.example.com', 'http://10.0.0.1@files.example.com/', 'http://files.example.com/10.0.0.1', 'http://10.0.0.1.example.com:8080', 'http://local.example.com', 'http://homelan.example'];
const HOME = ['http://10.0.0.1', 'http://127.0.0.1:1', 'http://192.168.1.5:8787/x', 'http://169.254.1.1/', 'http://172.16.0.1', 'http://172.20.1.1', 'http://172.31.255.255', 'http://[::1]/', 'http://[fd00::1]/', 'http://[fc12:3::4]', 'http://[fe80::1]/', 'http://[febf::1]/', 'http://[::ffff:192.168.1.1]/', 'http://[0:0:0:0:0:ffff:0a00:0001]/', 'http://0x7f.1/', 'http://2130706433/', 'http://0300.0250.1.1/', 'http://10.1/', 'http://192.168.257/', 'http://10.0.0.1./'];
const AWAY = ['https://api.github.com/x', 'http://172.15.0.1', 'http://172.32.0.1', 'http://172.40.1.1', 'http://11.0.0.1', 'http://192.169.1.1', 'http://100.64.0.1', 'http://0.0.0.0', 'http://8.8.8.8', 'http://[2001:db8::1]:80/', 'http://[fec0::1]/', 'http://[fe7f::1]/', 'http://[::ffff:8.8.8.8]/', 'http://[::a00:1]/', 'http://[64:ff9b::a00:1]/', 'http://0x08080808/', 'nonsense', ''];
test('only a real private address counts as the own network', async () => {
  let asked = []; const none = async (n) => { asked.push(n); return ['192.168.1.9']; };
  for (const u of [...NAMES, ...AWAY]) { assert.equal(near(u), false, u); assert.equal(await atHome(u, none), false, u); } assert.deepEqual(asked, [], 'a name of the outside was looked up beside the VPN');
  for (const u of HOME) { assert.equal(near(u), true, u); assert.equal(await atHome(u, none), true, u); } assert.deepEqual(asked, []);
  for (const a of ['10.0.0.1', 'fe80::1%eth0', '::ffff:10.0.0.1', '::1', 'FD00::1']) assert.ok(privateIp(a), a); for (const a of ['10.example.com', '10.0.0', '10.0.0.256', '010.0.0.1x', 'fd', 'fdisk', '', '::', '1::']) assert.ok(!privateIp(a), a);
});
test('a home name counts only when every address behind it is private', async () => {
  const names = { nas: ['192.168.1.9', 'fe80::1%eth0'], 'box.local': ['10.0.0.4'], 'files.home.arpa': ['fd00::4'], printer: ['203.0.113.7'], 'mixed.lan': ['192.168.1.9', '203.0.113.7'], 'empty.internal': [] }, look = async (n) => { if (!names[n]) throw new Error('ENOTFOUND'); return names[n]; };
  for (const [u, want] of [['http://nas/x', true], ['http://NAS./x', true], ['http://box.local', true], ['http://files.home.arpa/', true], ['http://printer/', false], ['http://mixed.lan', false], ['http://empty.internal', false], ['http://gone.local', true]]) assert.equal(await atHome(u, look), want, u);
  assert.equal(await atHome('http://nas/', undefined), false, 'nothing can look it up, so it is not taken for home');
});
test('nothing that only looks like home goes out beside the VPN, whatever asks for it', async () => {
  const beside = [], through = [], inside = []; let tell; const v = createVpn({ kv: kv(), list: () => [{ id: 'a', name: 'A', kind: 'wireguard', text: WG }], direct: async (u, o) => { beside.push([u, o?.redirect]); return new Response('direct'); }, home: { lookup: async (n) => (n === 'nas' ? ['192.168.1.9'] : ['203.0.113.7']), fetch: async (u) => { inside.push(u); return new Response('home'); } }, run: (_f, t) => { tell = t; return { close() {}, fetch: async (u) => { through.push(u); return new Response('ok'); } }; } });
  await v.load(); await v.change({ use: 'a' }); await tick();
  for (const u of [...NAMES, 'http://printer/x']) await assert.rejects(v.fetch(u), { code: 'vpn' }, u);
  // A host of one's own with such a name waits like every other place.
  let sent = false; const host = v.guard({ id: 'host https://fdisk.example.com', kind: 'host', base: 'https://fdisk.example.com', put: async () => { await v.fetch('https://fdisk.example.com/api/v1/parts/x', { method: 'PUT' }); sent = true; } }), p = host.put('n', new Uint8Array(1), {}); await tick(20); assert.equal(sent, false);
  const nas = v.guard({ id: 'host http://nas', kind: 'host', base: 'http://nas', get: async () => (await v.fetch('http://nas/api/v1/parts/x')).text() }); assert.equal(await nas.get('n'), 'home', 'a host at home does not wait');
  tell({ state: 'connected' }); await p; assert.equal(sent, true); for (const u of [...NAMES, 'http://printer/x']) await v.fetch(u); assert.equal(through.length, NAMES.length + 2); assert.deepEqual(beside, []); assert.deepEqual(inside, ['http://nas/api/v1/parts/x']); v.stop();
});

const kv = () => { const m = new Map(); return { get: async (k) => structuredClone(m.get(k)), set: async (k, v) => { m.set(k, structuredClone(v)); }, delete: async (k) => { m.delete(k); } }; };
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
test('transfers wait while it is away, never go beside it, and go on by themselves', async () => {
  let tell, beside = 0, through = 0, cut = false; const files = [{ id: 'a', name: 'A', kind: 'wireguard', text: WG }];
  const v = createVpn({ kv: kv(), list: () => files, later: (f) => setTimeout(f, 5), direct: async () => { beside++; return new Response('direct'); }, run: (_f, t) => { tell = t; return { close() {}, fetch: async () => { if (cut) throw new Error('cut'); through++; return new Response('ok'); } }; } });
  await v.load(); assert.equal(await (await v.fetch('https://api.github.com/x')).text(), 'direct'); beside = 0; // nothing chosen yet
  await v.change({ use: 'a' }); await tick();
  const place = v.guard({ id: 'p', kind: 'github', put: async () => { await v.fetch('https://uploads.github.com/x', { method: 'POST' }); }, get: async () => (await v.fetch('https://api.github.com/repos/a/b/releases/assets/1')).text() });
  let sent = false; const p = place.put('n', new Uint8Array(1), {}).then(() => { sent = true; }); await tick(30); assert.equal(sent, false); assert.equal(beside, 0);
  tell({ state: 'connected' }); await p; assert.equal(through, 1);
  // It drops in the middle: the part is asked for again when the way is open.
  cut = true; let got; const g = place.get('n').then((t) => { got = t; }); setTimeout(() => tell({ state: 'reconnecting' }), 2); await tick(40); assert.equal(got, undefined); cut = false; tell({ state: 'connected' }); await g; assert.equal(got, 'ok'); assert.equal(beside, 0);
  // Only downloads through it: what goes up takes the usual way, and what looks around does not.
  await v.change({ up: false }); await v.fetch('https://uploads.github.com/x', { method: 'POST' }); assert.equal(beside, 0);
  // Stopped by the person while it waits.
  tell({ state: 'reconnecting' }); const c = new AbortController(), w = place.get('n', 0, 1, { signal: c.signal }); c.abort(new Error('stop')); await assert.rejects(w, /stop/);
  // A wrong password is final, and it says so.
  tell({ state: 'failed', code: 'auth', why: 'The user name or the password is wrong.' }); await assert.rejects(place.get('n'), /password is wrong/); assert.equal(beside, 0); assert.equal(v.now.state, 'failed');
  // A home host is left alone.
  await v.fetch('http://192.168.1.2/api/v1/parts/x'); assert.equal(beside, 1); await v.fetch('http://nas/x').then(() => assert.fail('a name went out'), (e) => assert.equal(e.code, 'vpn')); assert.equal(beside, 1); v.stop();
});
test('files are kept in the locked record and never shown again', async () => {
  let runs = []; const m = new Map(), platform = { kv: kv(), secret: { put: (x) => x, get: (x) => x }, parts: () => memoryPlace('here'), name: 'Test', wipe: async () => {}, can: {}, vpn: (f, t) => { runs.push(f); setTimeout(() => t({ state: 'connected', ip: '10.5.0.2' }), 1); return { close() { m.set('closed', (m.get('closed') ?? 0) + 1); }, fetch: async () => new Response('ok') }; } };
  const s = await createStorage(platform, { cost: { ops: 2, mem: 64 << 20 } }).catch((e) => { throw e; }), PW = 'made up, long enough 4';
  await s.call('create', { email: 'a@example.com', password: PW, host: { kind: 'device' } });
  const seen = await s.call('vpn.read', { files: [{ name: 'z.conf', text: WG }, { name: 'c.der', text: 'x' }] }); assert.deepEqual(seen.map((x) => x.ok), [true, false]); assert.ok(!JSON.stringify(seen).includes(KEY));
  await s.call('vpn.add', { files: [{ name: 'z.conf', text: WG, as: 'Zurich' }, { name: 't.ovpn', text: OVPN, user: 'someone', password: 'a-made-up-word' }] }); await tick(20);
  const st = await s.call('state'); assert.equal(st.vpn.list.length, 2); assert.equal(st.vpn.now.state, 'connected'); assert.equal(st.vpn.use, st.vpn.list[0].id); for (const x of [KEY, 'a-made-up-word', 'someone']) assert.ok(!JSON.stringify(st).includes(x)); assert.ok(!JSON.stringify(s.me.record).includes('a-made-up-word'));
  await s.call('vpn.use', { id: st.vpn.list[1].id }); await tick(20); assert.deepEqual([runs.at(-1).user, runs.at(-1).password], ['someone', 'a-made-up-word']); assert.equal((await s.call('vpn.try')).ok, true);
  // Connecting a host of one's own as a storage place goes through it too, from the first request on.
  const plain = globalThis.fetch; let beside = 0; globalThis.fetch = async () => { beside++; throw new TypeError('no way'); }; await s.call('place.host', { base: 'https://fdisk.example.com', email: 'a@example.com', password: PW }).catch(() => {}); globalThis.fetch = plain; assert.equal(beside, 0);
  await s.call('vpn.remove', { id: st.vpn.list[1].id }); assert.equal((await s.call('state')).vpn.now.state, 'off'); await s.call('lock'); await s.close();
});
