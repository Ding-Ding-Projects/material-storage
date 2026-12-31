import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createVpn, near, readVpnFile } from '../src/vpn.js';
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
test('hosts at home are known', () => { for (const u of ['http://192.168.1.5:8787/x', 'http://nas/x', 'http://localhost:1', 'http://box.local', 'http://[fd00::1]/', 'http://172.20.1.1']) assert.ok(near(u), u); for (const u of ['https://api.github.com/x', 'http://172.40.1.1', 'http://11.0.0.1', 'nonsense']) assert.ok(!near(u), u); });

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
  await v.fetch('http://192.168.1.2/api/v1/parts/x'); assert.equal(beside, 1); v.stop();
});
test('files are kept in the locked record and never shown again', async () => {
  let runs = []; const m = new Map(), platform = { kv: kv(), secret: { put: (x) => x, get: (x) => x }, parts: () => memoryPlace('here'), name: 'Test', wipe: async () => {}, can: {}, vpn: (f, t) => { runs.push(f); setTimeout(() => t({ state: 'connected', ip: '10.5.0.2' }), 1); return { close() { m.set('closed', (m.get('closed') ?? 0) + 1); }, fetch: async () => new Response('ok') }; } };
  const s = await createStorage(platform, { cost: { ops: 2, mem: 64 << 20 } }).catch((e) => { throw e; }), PW = 'made up, long enough 4';
  await s.call('create', { email: 'a@example.com', password: PW, host: { kind: 'device' } });
  const seen = await s.call('vpn.read', { files: [{ name: 'z.conf', text: WG }, { name: 'c.der', text: 'x' }] }); assert.deepEqual(seen.map((x) => x.ok), [true, false]); assert.ok(!JSON.stringify(seen).includes(KEY));
  await s.call('vpn.add', { files: [{ name: 'z.conf', text: WG, as: 'Zurich' }, { name: 't.ovpn', text: OVPN, user: 'someone', password: 'a-made-up-word' }] }); await tick(20);
  const st = await s.call('state'); assert.equal(st.vpn.list.length, 2); assert.equal(st.vpn.now.state, 'connected'); assert.equal(st.vpn.use, st.vpn.list[0].id); for (const x of [KEY, 'a-made-up-word', 'someone']) assert.ok(!JSON.stringify(st).includes(x)); assert.ok(!JSON.stringify(s.me.record).includes('a-made-up-word'));
  await s.call('vpn.use', { id: st.vpn.list[1].id }); await tick(20); assert.deepEqual([runs.at(-1).user, runs.at(-1).password], ['someone', 'a-made-up-word']); assert.equal((await s.call('vpn.try')).ok, true);
  await s.call('vpn.remove', { id: st.vpn.list[1].id }); assert.equal((await s.call('state')).vpn.now.state, 'off'); await s.call('lock'); await s.close();
});
