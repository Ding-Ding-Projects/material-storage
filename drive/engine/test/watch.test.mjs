// What someone who watches the network gets to see. The drive runs in a network of its own (a Linux namespace), whose only
// cable is watched with tcpdump while files go up and come down. Every server at the other end is made up.
//   Needs root, iproute2 and tcpdump.   DRIVE_TEST, VPN_PROGRAMS, VPN_SERVER, CA: as for vpn.test.mjs.   REGISTRY_BIN: the program Docker Hub is made from.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createSocket } from 'node:dgram';
import { createServer } from 'node:http';
import { createServer as listen } from 'node:net';
import { join } from 'node:path';
import { githubStandIn } from '../../../core/test/github-stand-in.mjs';
import { createHost } from '../../../host/src/server.js';
import { talk, temp, tunnel, until, wait, sha } from './help.mjs';
import { authority, certificate, front } from './tls.mjs';
const OUT = '203.0.113.1', HOME = '192.168.77.1', NET = 'drive-home', skip = process.getuid?.() !== 0 || !process.env.DRIVE_TEST || !process.env.CA || !process.env.REGISTRY_BIN, ip = (...a) => execFileSync('ip', a, { stdio: 'pipe' });
const NAMES = { github: 'files.made-up.test', parts: 'parts.made-up.test', docker: 'registry.made-up.test', host: 'own.made-up.test', moved: 'moved.made-up.test' };

/** One cable: the drive at .2, and everything else in the world at .1. */
function cable(t) {
  const away = () => { for (const a of [['link', 'del', 'watched'], ['netns', 'del', NET]]) try { ip(...a); } catch { /* not there */ } rmSync(`/etc/netns/${NET}`, { recursive: true, force: true }); }; away(); t.after(away);
  mkdirSync(`/etc/netns/${NET}`, { recursive: true }); writeFileSync(`/etc/netns/${NET}/resolv.conf`, `nameserver ${OUT}\noptions timeout:1 attempts:2\n`); writeFileSync(`/etc/netns/${NET}/hosts`, '127.0.0.1 localhost\n');
  ip('netns', 'add', NET); ip('link', 'add', 'watched', 'type', 'veth', 'peer', 'name', 'home0'); ip('link', 'set', 'home0', 'netns', NET); for (const a of [OUT, HOME]) ip('addr', 'add', `${a}/24`, 'dev', 'watched'); ip('link', 'set', 'watched', 'up');
  const inside = (...a) => ip('netns', 'exec', NET, 'ip', ...a); for (const a of ['203.0.113.2', '192.168.77.2']) inside('addr', 'add', `${a}/24`, 'dev', 'home0'); inside('link', 'set', 'lo', 'up'); inside('link', 'set', 'home0', 'up'); inside('route', 'add', 'default', 'via', OUT);
}
/** A name server that knows the made-up names, and remembers who was asked for. */
async function nameServer(t) {
  const asked = new Set(), s = createSocket('udp4'); asked.at = {}; s.on('message', (m, from) => {
    let i = 12; const l = []; while (m[i]) { l.push(m.toString('latin1', i + 1, i + 1 + m[i])); i += m[i] + 1; } const name = l.join('.').toLowerCase(), a = m.readUInt16BE(i + 1) === 1 && Object.values(NAMES).includes(name); asked.add(name);
    const r = Buffer.concat([m.subarray(0, i + 5), a ? Buffer.from([0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 1, 0, 4, ...(asked.at[name] ?? OUT).split('.').map(Number)]) : Buffer.alloc(0)]); r[2] = 0x81; r[3] = 0x80; r.writeUInt16BE(1, 4); r.writeUInt16BE(a ? 1 : 0, 6); r.writeUInt32BE(0, 8); s.send(r, from.port, from.address);
  }); await new Promise((ok) => s.bind(53, OUT, ok)); t.after(() => s.close()); return asked;
}
/** The registry program itself, with the pass office of Docker Hub in front of it. */
async function dockerStandIn(t, dir) {
  const port = 20000 + Math.floor(Math.random() * 20000); writeFileSync(join(dir, 'c.yml'), `version: 0.1\nstorage:\n  filesystem: { rootdirectory: ${dir}/registry }\n  delete: { enabled: true }\nhttp: { addr: 127.0.0.1:${port}, relativeurls: true }\n`); const c = spawn(process.env.REGISTRY_BIN, ['serve', join(dir, 'c.yml')], { stdio: 'ignore' }), s = { pulls: 0, token: 'dckr_pat_made-up-and-never-real' };
  const office = createServer(async (q, a) => {
    const u = new URL(q.url, 'http://x'), b = []; for await (const x of q) b.push(x); const json = (n, o, h = {}) => { a.writeHead(n, { 'content-type': 'application/json', ...h }); a.end(JSON.stringify(o)); }, who = Buffer.from((q.headers.authorization ?? '').slice(6), 'base64').toString();
    if (u.pathname === '/token') return q.headers.authorization && !(/^sam[a-z]+:/.test(who) && who.split(':')[1] === s.token) ? json(401, {}) : json(200, { token: who ? 'a-pass-to-write-and-read' : 'a-pass-to-read', expires_in: 300 }); if (u.pathname === '/v2/auth/token') return json(200, { access_token: 'site' });
    const pass = (q.headers.authorization ?? '').slice(7), write = !['GET', 'HEAD'].includes(q.method); if (!pass || (write && pass !== 'a-pass-to-write-and-read')) return json(401, {}, { 'www-authenticate': `Bearer realm="https://${q.headers.host}/token",service="registry"` }); if (q.method === 'GET' && u.pathname.includes('/blobs/')) s.pulls++;
    const { host, authorization, connection, ...headers } = q.headers, r = await fetch(`http://127.0.0.1:${port}${q.url}`, { method: q.method, headers, redirect: 'manual', ...(write && b.length ? { body: Buffer.concat(b) } : {}) }), h = Object.fromEntries(r.headers); delete h['transfer-encoding']; delete h['content-encoding']; a.writeHead(r.status, h); a.end(q.method === 'HEAD' ? undefined : Buffer.from(await r.arrayBuffer()));
  }); await new Promise((ok) => office.listen(0, '127.0.0.1', ok)); t.after(() => { c.kill(); office.closeAllConnections(); office.close(); }); await until('the registry', () => fetch(`http://127.0.0.1:${port}/v2/`).then((r) => r.ok, () => false)); return { ...s, s, port: office.address().port };
}
/** Listens at the cable while `f` runs, and gives what went by. */
async function watched(dir, f) {
  const file = join(dir, 'cable.pcap'), c = spawn('tcpdump', ['-i', 'watched', '-s', '0', '-U', '-B', '65536', '-w', file], { stdio: ['ignore', 'ignore', 'pipe'] }); let said = ''; c.stderr.on('data', (d) => { said += d; }); await until('someone watches the cable', () => said.includes('listening')); try { await f(); } finally { await wait(700); c.kill('SIGINT'); await new Promise((r) => c.on('exit', r)); }
  assert.match(said, /\b0 packets dropped by kernel/); return read(readFileSync(file));
}
/** Every packet of a tcpdump file, and the two sides of every TCP connection put together in order. */
function read(b) {
  assert.equal(b.readUInt32LE(0), 0xa1b2c3d4); assert.equal(b.readUInt32LE(20), 1); const udp = [], other = new Map(), flows = new Map(), to = new Map(); let n = 0;
  for (let i = 24, len; i + 16 <= b.length; i += 16 + len) {
    len = b.readUInt32LE(i + 8); const p = b.subarray(i + 16, i + 16 + len), kind = p.readUInt16BE(12); n++; if (kind !== 0x0800) { const k = kind === 0x0806 ? 'arp' : kind === 0x86dd && p[20] === 58 || (kind === 0x86dd && p[20] === 0) ? 'icmp6' : kind.toString(16); other.set(k, (other.get(k) ?? 0) + 1); continue; }
    const q = p.subarray(14, 14 + p.readUInt16BE(16)), x = q.subarray((q[0] & 15) * 4), ends = [q.subarray(12, 16).join('.'), q.subarray(16, 20).join('.')]; if (q[9] !== 6 && q[9] !== 17) { other.set(`ip ${q[9]}`, 1); continue; } const ports = [x.readUInt16BE(0), x.readUInt16BE(2)], key = `${ends[0]}:${ports[0]} > ${ends[1]}:${ports[1]}`; if (ends[1] !== '203.0.113.2' && ends[1] !== '192.168.77.2') to.set(`${q[9] === 6 ? 'tcp' : 'udp'} ${ends[1]}:${ports[1]}`, (to.get(`${q[9] === 6 ? 'tcp' : 'udp'} ${ends[1]}:${ports[1]}`) ?? 0) + q.length);
    if (q[9] === 17) { udp.push({ key, ends, ports, data: x.subarray(8) }); continue; } const data = x.subarray((x[12] >> 4) * 4), seq = x.readUInt32BE(4), f = flows.get(key) ?? { parts: [], start: null }; flows.set(key, f); if (x[13] & 2) f.start = seq + 1; if (data.length) f.parts.push([seq, data]);
  }
  const tcp = [...flows].map(([key, f]) => { const s = f.start ?? f.parts[0]?.[0] ?? 0, l = f.parts.map(([q, d]) => [(q - s) >>> 0, d]).sort((a, z) => a[0] - z[0]), o = []; let at = 0; for (const [q, d] of l) { if (q + d.length <= at) continue; assert.ok(q <= at, `a piece of ${key} was not caught`); o.push(d.subarray(at - q)); at = q + d.length; } return { key, data: Buffer.concat(o) }; }).filter((x) => x.data.length);
  return { n, udp, tcp, other, to, all: Buffer.concat([b, ...tcp.map((x) => x.data)]) };
}
/** A word the way it may be written on the way. */
function shapes(w) {
  const b = Buffer.isBuffer(w) ? w : Buffer.from(w), l = [b, Buffer.from(b.toString('hex')), Buffer.from(b.toString('hex').toUpperCase()), Buffer.from(encodeURIComponent(b.toString('latin1')))]; if (!Buffer.isBuffer(w)) l.push(Buffer.from(w, 'utf16le'), Buffer.from(w.toLowerCase()));
  for (const k of [0, 1, 2]) { const s = Buffer.concat([Buffer.alloc(k), b]).toString('base64').replace(/=+$/, ''), x = s.slice(k ? k + 1 : 0, s.length - ((b.length + k) % 3 ? 1 : 0)); l.push(Buffer.from(x), Buffer.from(x.replaceAll('+', '-').replaceAll('/', '_'))); } return l.filter((x) => x.length >= 6);
}
const found = (w, words) => Object.entries(words).filter(([, v]) => [v].flat().some((x) => shapes(x).some((y) => w.all.includes(y)))).map(([k]) => k);
/** From the first byte to the last, a side of a connection has to be TLS and nothing else. */
function onlyTls({ key, data }) { for (let i = 0; i < data.length;) { const [kind, major, minor] = data.subarray(i); assert.ok(kind >= 20 && kind <= 23 && major === 3 && minor <= 3, `${key} holds something that is not TLS, at ${i}: ${data.subarray(i, i + 60).toString('latin1')}`); if (i + 5 > data.length) break; i += 5 + data.readUInt16BE(i + 3); } }

/** The servers behind the cable, and how a drive is started at the other end of it. */
async function world(t) {
  const dir = temp(t); cable(t); const asked = await nameServer(t), hub = await githubStandIn({ token: 'gho_MadeUpForThisTest0123456789' }), docker = await dockerStandIn(t, dir), host = await createHost({ dir: join(dir, 'host'), open: true }), { port } = await host.listen(0, '127.0.0.1'); t.after(() => Promise.all([hub.close(), host.close()]));
  const where = { [NAMES.github]: Number(new URL(hub.base).port), [NAMES.parts]: Number(new URL(hub.base).port), [NAMES.docker]: docker.port, [NAMES.host]: port, [NAMES.moved]: port }, pair = certificate(process.env.CA, Object.values(NAMES));
  const inHome = join(dir, 'drive.sh'); writeFileSync(inHome, `#!/bin/sh\nexec env ${['http', 'https', 'all', 'no', 'HTTP', 'HTTPS', 'ALL', 'NO'].map((x) => `-u ${x}_${/^[A-Z]/.test(x) ? 'PROXY' : 'proxy'}`).join(' ')} ip netns exec ${NET} "${process.env.DRIVE_TEST}"\n`); chmodSync(inHome, 0o755); const at = (n) => `https://${NAMES[n]}:8080`;
  const who = { email: 'sam.watched@example.com', password: 'purple otters dance 41' }, line = randomBytes(24).toString('hex'), words = { 'the password': who.password, 'the address of the account': ['watched@example.com'], 'the name of a file': [], 'what is in a file': line, 'a sign-in': [hub.token, docker.token], 'a key': [] };
  const start = (name) => talk(t, inHome, { TALK: join(dir, name), DRIVE_FAST: '1', VPN_PROGRAMS: process.env.VPN_PROGRAMS, CONFIG: JSON.stringify({ github: { api: at('github'), uploads: at('github'), gap: 0 }, docker: { registry: at('docker'), hub: at('docker'), gap: 0 } }) });
  const PLACES = { github: ['place.github', { token: hub.token }], docker: ['place.docker', { token: docker.token }], host: ['place.host', { ...who, base: at('host') }] }, joined = (x) => ({ ...who, email: `${x}.watched@example.com` });
  const text = (n) => Buffer.from(Array.from({ length: Math.ceil((n << 20) / 110) }, () => `${line} in the clear ${randomBytes(23).toString('hex')}\n`).join(''));
  const leave = async (d) => { d.c.stdin.end(); await new Promise((r) => d.c.on('exit', r)); };
  const plain = createServer((q, a) => host.server.emit('request', q, a)); await new Promise((r) => plain.listen(8787, HOME, r)); t.after(() => { plain.closeAllConnections(); plain.close(); });
  return { dir, asked, hub, docker, host, port, where, pair, who, line, words, start, PLACES, joined, text, leave, at };
}

test('whoever watches the network cannot read files, names, sign-ins or keys', { skip, timeout: 280_000 }, async (t) => {
  const { dir, asked, hub, docker, host, where, pair, who, words, start, PLACES, joined, text, leave, at } = await world(t); let f = await front((n) => where[n], pair, { address: OUT, port: 8080 }); t.after(() => f.close()); const doors = [f];
  /** A file goes up to each storage place, leaves the disk, and comes down again. Each place gets a drive of its own, so it surely is the one. */
  const errand = async (way, vpn) => {
    for (const [place, [op, o]] of Object.entries({ ...PLACES, docker: [PLACES.docker[0], { ...PLACES.docker[1], user: vpn ? 'samhidden' : 'samopen' }], host: [PLACES.host[0], { ...PLACES.host[1], ...joined(vpn ? 'hidden' : 'open') }] })) {
      const d = start(`${way}-${place}`), { call } = d, now = () => call('drive.now'), name = `Letter to grandma ${randomBytes(9).toString('hex')}.txt`, data = text(3); words['the name of a file'].push(name); writeFileSync(join(dir, 'x'), data); const { sheet } = await call('create', { ...who, host: { kind: 'device' }, invite: '' }); words['a key'].push(sheet, sheet.replace(/[^A-Za-z0-9]/g, ''));
      if (vpn) { await call('vpn.add', { files: [{ name: 'made-up.conf', b64: vpn.toString('base64url') }] }); await until('the VPN is connected', async () => (await now()).vpn.now.state === 'connected'); }
      await call(op, o); await call('@write', { path: name, file: join(dir, 'x') }); await until(`${way}: a file is at ${place}`, async () => { const n = await now(), e = await call('@look', { path: name }); return !n.uploads.length && e?.inSync && n.sync.state === 'idle' && n.safety.onlyHere === 0; }, 60);
      await call('drive.free', { paths: [name] }); await until('and only there', async () => (await call('@look', { path: name })).online); await call('makeRoom').catch(() => {}); assert.equal(await call('@read', { path: name }), sha(data)); console.log(`good: ${way}: it came down from ${place} again`); await leave(d);
    }
  };
  // The search itself: what a host at home gets over http is readable, and is found. Even there a file is locked before it leaves.
  for (const x of ['open', 'hidden', 'between']) { const d = start(`join-${x}`); await d.call('create', { ...joined(x), host: { kind: 'own', base: `http://${HOME}:8787` }, invite: '' }); await leave(d); }
  const control = await watched(dir, async () => { const d = start('control'), name = `Letter to grandma ${randomBytes(9).toString('hex')}.txt`; words['the name of a file'].push(name); writeFileSync(join(dir, 'x'), text(1)); await d.call('create', { ...who, host: { kind: 'own', base: `http://${HOME}:8787` }, invite: '' }); await d.call('place.host', { ...who, base: `http://${HOME}:8787` }); await d.call('@write', { path: name, file: join(dir, 'x') }); await until('a file is at the host at home', async () => { const n = await d.call('drive.now'), e = await d.call('@look', { path: name }); return !n.uploads.length && e?.inSync && n.sync.state === 'idle'; }, 60); await leave(d); });
  assert.deepEqual(found(control, words), ['the address of the account']); assert.ok(control.all.includes('authorization: Bearer ') || control.all.includes('Authorization: Bearer ') || /authorization: bearer /i.test(control.all.toString('latin1'))); console.log('good: over http at home the search finds the sign-in, and even there no name and no content of a file');

  const open = await watched(dir, () => errand('without a VPN')); for (const d of doors) words['a sign-in'].push(...d.words); assert.ok(words['a sign-in'].length > 4); assert.ok(docker.s.pulls > 0);
  for (const x of open.tcp) onlyTls(x); assert.ok(open.udp.every((x) => x.ports.includes(53)), 'only the name server is asked beside TLS'); assert.deepEqual(found(open, words), []); for (const n of ['github', 'docker', 'host']) assert.ok(open.all.includes(NAMES[n]), 'the name of the place can be seen without a VPN, so the search would find it below'); assert.deepEqual([...open.to.keys()].sort(), [`tcp ${OUT}:8080`, `udp ${OUT}:53`]);
  console.log(`good: without a VPN nothing of it can be read. A watcher still sees which sites are asked (${[...asked].join(', ')}), when, and how much: ${[...open.to].map(([k, v]) => `${k} ${(v / 1e6).toFixed(1)} MB`).join(', ')}`);

  // The same through the made-up VPN. Its server is at the other end of the cable too.
  const file = join(dir, 'made-up.conf'); await tunnel(t, 8080, file, OUT); const conf = Buffer.from(readFileSync(file, 'utf8').replace('127.0.0.1:', `${OUT}:`)), wg = Number(/Endpoint = .*:(\d+)/.exec(conf.toString())[1]), key = /PrivateKey = (\S+)/.exec(conf.toString())[1], shared = /PresharedKey = (\S+)/.exec(conf.toString())[1]; words['a key'].push(key, shared, Buffer.from(key, 'base64'), Buffer.from(shared, 'base64')); asked.clear();
  const other = await githubStandIn({ token: hub.token }); t.after(() => other.close()); where[NAMES.github] = where[NAMES.parts] = Number(new URL(other.base).port);
  const hidden = await watched(dir, () => errand('with a VPN', conf)); for (const d of doors) words['a sign-in'].push(...d.words);
  assert.deepEqual([...hidden.to.keys()], [`udp ${OUT}:${wg}`], 'something went out beside the VPN'); assert.equal(hidden.tcp.length, 0); assert.ok(hidden.udp.every(({ data }) => data[0] >= 1 && data[0] <= 4 && data[1] + data[2] + data[3] === 0), 'every message is one of WireGuard'); assert.deepEqual(found(hidden, { ...words, 'the name of a place': Object.values(NAMES) }), []); assert.equal(asked.size, 0, 'a name was looked up beside the VPN');
  console.log(`good: with a VPN not even the names of the places can be seen. A watcher still sees the VPN server, when, and how much: ${(hidden.to.get(`udp ${OUT}:${wg}`) / 1e6).toFixed(1)} MB up`);

  // Someone gets in between, with a certificate that is false. Nothing of the drive is said to them, and it goes on with the real one.
  const d = start('between'), now = () => d.call('drive.now'); await d.call('create', { ...who, host: { kind: 'device' }, invite: '' }); await d.call('place.host', { ...joined('between'), base: at('host') }); await until('it is at rest', async () => (await now()).sync.state === 'idle'); f.close(); const real = f; f = await front((n) => where[n], certificate(authority(join(dir, 'false')), Object.values(NAMES)), { address: OUT, port: 8080 });
  const between = await watched(dir, async () => { writeFileSync(join(dir, 'x'), text(1)); await d.call('@write', { path: 'Letter to a stranger.txt', file: join(dir, 'x') }); await until('the false one is tried', () => f.lines > 0); await assert.rejects(d.call('place.host', { ...joined('between'), base: at('host') })); await wait(2000); }); assert.equal(f.asked, 0); assert.deepEqual(found(between, { ...words, 'the name of a file': 'Letter to a stranger.txt' }), []); assert.ok((await now()).safety.onlyHere > 0);
  f.close(); f = await front((n) => where[n], pair, { address: OUT, port: 8080 }); await d.call('sync').catch(() => {}); await until('with the real certificate it goes on', async () => { const n = await now(); return n.safety.onlyHere === 0 && !n.uploads.length; }, 90); assert.ok(f.asked > 0 && real.asked > 0); await leave(d); console.log('good: a false certificate gets nothing');
});

// An account that was made at home over http, and then its name leads outside.
test('an address without https outside the own network gets nothing, and the account goes on over https by itself', { skip, timeout: 150_000 }, async (t) => {
  const { dir, asked, port, pair, start, joined, text, leave } = await world(t);
  asked.at[NAMES.moved] = HOME; const m = start('moved'), is = () => m.call('state'), calm = (p) => async () => { const n = await m.call('drive.now'), e = await m.call('@look', { path: p }); return !n.uploads.length && e?.inSync && n.sync.state === 'idle'; }; await m.call('create', { ...joined('moved'), host: { kind: 'own', base: `http://${NAMES.moved}:8787` }, invite: '' }); writeFileSync(join(dir, 'x'), text(1)); await m.call('@write', { path: 'first.txt', file: join(dir, 'x') }); await until('a file is at the host', calm('first.txt'));
  let heard = 0; const ear = listen((c) => { c.once('data', (d) => { if (d[0] !== 22) heard++; c.destroy(); }); c.on('error', () => {}); }); await new Promise((ok) => ear.listen(8787, OUT, ok)); t.after(() => ear.close()); asked.at[NAMES.moved] = OUT; await m.call('@again'); await m.call('@write', { path: 'second.txt', file: join(dir, 'x') });
  await until('it says that the address has no https', async () => (await is()).places.some((p) => p.trouble?.code === 'open')); assert.equal((await is()).signedIn, true); await assert.rejects(m.call('host.address', { base: `http://${NAMES.moved}:8787` }), { code: 'open' }); assert.equal(heard, 0, 'something was said without https');
  const safe = await front(port, pair, { address: OUT, port: 443 }); t.after(() => safe.close()); await m.call('@again'); await until('it goes on over https by itself', async () => (await is()).host.base === `https://${NAMES.moved}`, 60); await until('and the second file is there too', calm('second.txt'), 60); assert.equal(heard, 0); assert.equal((await is()).places.length, 1); await leave(m);
});
