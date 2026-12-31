// A made-up VPN server for the tests, with made-up keys, set up the way large VPN services do it. Needs an administrator,
// because OpenVPN's own server uses a network device. Usage: node server.mjs <folder> [address the app reaches it at]
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createSocket } from 'node:dgram';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const dir = resolve(process.argv[2]), at = process.argv[3] ?? '127.0.0.1', win = process.platform === 'win32';
const OPENVPN = process.env.OPENVPN ?? 'openvpn', OPENSSL = process.env.OPENSSL ?? 'openssl', wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(dir, { recursive: true }); const f = (n) => join(dir, n), text = (n) => readFileSync(f(n), 'utf8').trim();
export const USER = 'made-up-user-8f21', PASSWORD = 'Made up, "quoted" & pass\\word 47!';

const ssl = (...a) => execFileSync(OPENSSL, a, { stdio: ['ignore', 'ignore', 'pipe'] });
for (const ca of ['ca', 'other']) ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha512', '-days', '30', '-subj', `/CN=Made up ${ca}`, '-keyout', f(`${ca}.key`), '-out', f(`${ca}.crt`));
writeFileSync(f('ext'), 'basicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n');
ssl('req', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=ca1234.made-up.example', '-keyout', f('server.key'), '-out', f('server.csr'));
ssl('x509', '-req', '-in', f('server.csr'), '-CA', f('ca.crt'), '-CAkey', f('ca.key'), '-CAcreateserial', '-days', '30', '-sha512', '-extfile', f('ext'), '-out', f('server.crt'));
const hex = randomBytes(256).toString('hex').match(/.{32}/g).join('\n'); writeFileSync(f('static.key'), `-----BEGIN OpenVPN Static key V1-----\n${hex}\n-----END OpenVPN Static key V1-----\n`);
writeFileSync(f('check.mjs'), `import { readFileSync } from 'node:fs'; const [u, p] = readFileSync(process.argv[2], 'utf8').split(/\\r?\\n/); process.exit(u === ${JSON.stringify(USER)} && p === ${JSON.stringify(PASSWORD)} ? 0 : 1);`);

const q = (p) => `"${p.replaceAll('\\', '\\\\')}"`;
export const KINDS = {
  udp: { port: 11940, net: '198.51.100', proto: 'udp', lock: [`tls-auth ${q(f('static.key'))} 0`], ciphers: 'AES-256-GCM' },
  tcp: { port: 11941, net: '203.0.113', proto: 'tcp', lock: [`tls-crypt ${q(f('static.key'))}`], ciphers: 'AES-256-GCM' },
  old: { port: 11942, net: '192.0.0', proto: 'udp', lock: [`tls-auth ${q(f('static.key'))} 0`], ciphers: 'AES-256-CBC' },
};
for (const [k, s] of Object.entries(KINDS)) {
  writeFileSync(f(`${k}.conf`), ['mode server', 'tls-server', `proto ${s.proto === 'tcp' ? 'tcp-server' : 'udp'}`, `port ${s.port}`, 'dev tun', ...(win ? [`dev-node "ms-${k}"`, `windows-driver ${process.env.DRIVER ?? 'tap-windows6'}`] : []), 'topology subnet', `server ${s.net}.0 255.255.255.0`, `ca ${q(f('ca.crt'))}`, `cert ${q(f('server.crt'))}`, `key ${q(f('server.key'))}`, 'dh none', ...s.lock,
    'verify-client-cert none', 'username-as-common-name', 'script-security 2', `auth-user-pass-verify ${JSON.stringify(`${q(process.execPath)} ${q(f('check.mjs'))}`)} via-file`, 'duplicate-cn', 'auth SHA512', `data-ciphers ${s.ciphers}`, `cipher ${s.ciphers}`, 'push "redirect-gateway def1"', `push "dhcp-option DNS ${s.net}.1"`, 'push "sndbuf 524288"', 'push "comp-lzo no"', 'comp-lzo no', 'allow-compression no', 'push "ping 60"', 'push "ping-restart 180"', 'sndbuf 1048576', 'rcvbuf 1048576', 'tun-mtu 1500', 'mssfix 1450', 'disable-dco', 'verb 3'].join('\n') + '\n');
  // The file the app gets, option for option as the best known VPN service writes its manual ones.
  writeFileSync(f(`${k}.ovpn`), `client\ndev tun\nproto ${s.proto}\nremote ${at} ${s.port}\nresolv-retry infinite\nremote-random\nnobind\ntun-mtu 1500\ntun-mtu-extra 32\nmssfix 1450\npersist-key\npersist-tun\nping 15\nping-restart 0\nping-timer-rem\nreneg-sec 0\ncomp-lzo no\nverify-x509-name CN=ca1234.made-up.example\n\nremote-cert-tls server\n\nauth-user-pass\nverb 3\npull\nfast-io\ncipher AES-256-CBC\nauth SHA512\n<ca>\n${text('ca.crt')}\n</ca>\n${k === 'tcp' ? `<tls-crypt>\n${text('static.key')}\n</tls-crypt>` : `key-direction 1\n<tls-auth>\n#\n# 2048 bit OpenVPN static key\n#\n${text('static.key')}\n</tls-auth>`}\n`);
}
writeFileSync(f('false.ovpn'), text('udp.ovpn').replace(text('ca.crt'), text('other.crt')));

const running = {};
const start = (k) => new Promise((done, no) => {
  const p = running[k] = spawn(OPENVPN, ['--config', f(`${k}.conf`)], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); let log = '';
  const hear = (d) => { log += d; writeFileSync(f(`${k}.log`), log); if (log.includes('Initialization Sequence Completed')) done(); }; p.stdout.on('data', hear); p.stderr.on('data', hear);
  p.on('exit', (c) => { running[k] = undefined; no(new Error(`the made-up server ${k} ended with ${c}\n${log.slice(-3000)}`)); }); p.on('error', no);
});
const stop = (k) => new Promise((r) => { const p = running[k]; if (!p) return r(); p.removeAllListeners('exit'); p.on('exit', () => { running[k] = undefined; r(); }); p.kill('SIGKILL'); });
for (const k of Object.keys(KINDS)) await start(k);

// The same server seen from far away: 20 ms each way, and one packet in 10000 is lost.
const far = createSocket({ type: 'udp4', recvBufferSize: 4 << 20, sendBufferSize: 4 << 20 }), seen = new Map(), late = [], LOST = Number(process.env.LOST ?? 0.0001), MS = Number(process.env.FAR_MS ?? 20);
const FAST = Number(process.env.FAR_MBIT ?? 0) * 125, ROOM = Number(process.env.FAR_ROOM ?? 500) * 1024, free = [0, 0]; // bytes in a millisecond, bytes that may wait
const later = (way, n, go) => { const now = performance.now(); if (Math.random() < LOST) return; if (FAST) { free[way] = Math.max(free[way], now); if ((free[way] - now) * FAST > ROOM) return; free[way] += n / FAST; } late.push([Math.max(now, FAST ? free[way] : 0) + MS, go]); };
far.on('message', (m, from) => { const k = `${from.address} ${from.port}`; let s = seen.get(k); if (!s) { s = createSocket({ type: 'udp4', recvBufferSize: 4 << 20 }); s.on('message', (b) => later(0, b.length, () => far.send(b, from.port, from.address))); s.on('error', () => {}); seen.set(k, s); } later(1, m.length, () => s.send(m, KINDS.udp.port, '127.0.0.1')); });
setInterval(() => { const now = performance.now(); if (FAST) late.sort((a, b) => a[0] - b[0]); let n = 0; while (n < late.length && late[n][0] <= now) late[n++][1](); late.splice(0, n); }, 1);
await new Promise((r) => far.bind(11950, r)); writeFileSync(f('far.ovpn'), text('udp.ovpn').replace(` ${KINDS.udp.port}`, ' 11950'));

const counts = { names: [], opened: [] };
/** Names that only exist behind the VPN. */
const answer = (names) => (m, from) => {
  let i = 12; const parts = []; while (m[i]) { parts.push(m.subarray(i + 1, i + 1 + m[i]).toString()); i += m[i] + 1; } const name = parts.join('.').toLowerCase(), end = i + 5, here = Object.values(KINDS).find((s) => from.address.startsWith(`${s.net}.`)); counts.names.push(name);
  const ip = name === 'files.made-up.test' ? `${here?.net ?? '198.51.100'}.1` : name === 'home.made-up.test' ? '192.168.1.1' : name === 'self.made-up.test' ? '127.0.0.1' : undefined;
  const h = Buffer.from(m.subarray(0, end)); h.writeUInt16BE(ip ? 0x8180 : 0x8183, 2); h.writeUInt16BE(ip ? 1 : 0, 6); h.writeUInt16BE(0, 8); h.writeUInt16BE(0, 10);
  names.send(ip ? Buffer.concat([h, Buffer.from([0xC0, 12, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, ...ip.split('.').map(Number)])]) : h, from.port, from.address);
};
const NAMES_AT = Object.values(KINDS).map((s) => `${s.net}.1`);
for (const ip of NAMES_AT) for (let i = 0; ; i++) { try { await new Promise((r, no) => { const s = createSocket('udp4'); s.on('message', answer(s)); s.on('error', no); s.bind(53, ip, r); }); break; } catch (e) { if (i > 30) throw e; await wait(500); } }

const chunk = randomBytes(1 << 20);
const files = createServer(async (req, res) => {
  counts.opened.push(req.socket.remoteAddress); const u = new URL(req.url, 'http://x');
  if (u.pathname === '/down') { const n = Number(u.searchParams.get('mb')), h = createHash('sha256'); for (let i = 0; i < n && n < 2000; i++) h.update(chunk); res.writeHead(200, { 'content-length': n * 2 ** 20, 'x-sum': h.digest('hex') }); for (let i = 0; i < n && !res.destroyed; i++) if (!res.write(chunk)) await new Promise((r) => { const end = () => { res.off('drain', end); res.off('close', end); r(); }; res.on('drain', end); res.on('close', end); }); return res.end(); }
  if (u.pathname === '/up') { const h = createHash('sha256'); let n = 0; for await (const c of req) { h.update(c); n += c.length; } return res.end(JSON.stringify({ n, sum: h.digest('hex') })); }
  res.end('hello');
}); files.on('clientError', () => {}); await new Promise((r) => files.listen(18080, '0.0.0.0', r));

const steer = createServer(async (req, res) => {
  const [, what, k] = req.url.split('/'); try { if (what === 'stop') await stop(k); else if (what === 'start') await start(k); else if (what === 'clear') { counts.names = []; counts.opened = []; } else if (what === 'end') { for (const x of Object.keys(running)) await stop(x); res.end('{}'); await wait(100); process.exit(0); } res.end(JSON.stringify(counts)); } catch (e) { res.statusCode = 500; res.end(String(e.message)); }
}); await new Promise((r) => steer.listen(18081, '0.0.0.0', r));
console.log('ready', NAMES_AT.join(' '));
for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(s, () => { for (const p of Object.values(running)) p?.kill('SIGKILL'); process.exit(0); });
