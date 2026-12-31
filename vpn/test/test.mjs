// The program against the made-up server of server.mjs, as an ordinary user. Usage: node test.mjs <program> <folder> [address of the server]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';

const [program, dir, at = '127.0.0.1'] = process.argv.slice(2), USER = 'made-up-user-8f21', PASSWORD = 'Made up, "quoted" & pass\\word 47!', big = Number(process.env.BIG_MB ?? 256);
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), file = (n) => readFileSync(join(dir, n), 'utf8'), steer = (w) => fetch(`http://${at}:18081/${w}`).then(async (r) => { const t = await r.text(); if (!r.ok) throw new Error(t); return JSON.parse(t); });
const everything = [], wrong = [];
function open(profile, more = {}) {
  const token = randomBytes(24).toString('hex'), p = spawn(program, process.env.TALK ? ['--log'] : [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }), said = []; let rest = '';
  const me = { p, token, said, get last() { return said.filter((x) => x.state).at(-1); }, stop: () => p.stdin.write('{"op":"stop"}\n'), ended: new Promise((r) => p.on('exit', (c) => r(c))),
    until: async (state, seconds = 40) => { for (let i = 0; i < seconds * 20; i++) { if (me.last?.state === state) return me.last; if (p.exitCode !== null && i > 5) break; await wait(50); } throw new Error(`waited for ${state}, last: ${JSON.stringify(me.last)}`); } };
  p.stdout.on('data', (d) => { everything.push(String(d)); rest += d; const l = rest.split('\n'); rest = l.pop(); for (const x of l) { said.push(JSON.parse(x)); if (process.env.TALK) console.log(x); } }); p.stderr.on('data', (d) => { everything.push(String(d)); if (!process.env.TALK) wrong.push(String(d)); if (process.env.TALK) process.stderr.write(d); });
  p.stdin.on('error', () => {}); p.stdin.write(`${JSON.stringify({ profile, username: USER, password: PASSWORD, token, ...more })}\n`); return me;
}
/** Through the proxy, the way the app does it. */
const tunnel = (v, to, { token = v.token, auth = true } = {}) => new Promise((done, no) => {
  const r = request({ host: '127.0.0.1', port: v.last.proxy, method: 'CONNECT', path: to, agent: false, headers: auth ? { 'proxy-authorization': `Basic ${Buffer.from(`storage:${token}`).toString('base64')}` } : {} });
  r.on('connect', (res, socket) => (res.statusCode === 200 ? done(socket) : (socket.destroy(), no(Object.assign(new Error(`proxy says ${res.statusCode}`), { status: res.statusCode }))))); r.on('response', (res) => { res.resume(); no(Object.assign(new Error(`proxy says ${res.statusCode}`), { status: res.statusCode })); }); r.on('error', no); r.end();
});
const ask = async (v, path, { method = 'GET', body, host = 'files.made-up.test:18080', onData } = {}) => {
  const socket = await tunnel(v, host);
  return new Promise((done, no) => { const r = request({ createConnection: () => socket, method, path, headers: { host, connection: 'close', ...(body ? { 'content-length': body.n } : {}) } }, (res) => { const h = createHash('sha256'); let n = 0, text = ''; res.on('data', (d) => { h.update(d); n += d.length; if (n < 5000) text += d; onData?.(n); }); res.on('end', () => (res.complete ? done({ n, text, sum: h.digest('hex'), headers: res.headers }) : no(new Error('cut short')))); res.on('error', no); }); r.on('error', no); if (body) void body.send(r); else r.end(); });
};
const status = (p) => p.then(() => 200, (e) => e.status ?? e.message);
const upload = (mb) => { const piece = randomBytes(1 << 20), h = createHash('sha256'); for (let i = 0; i < mb; i++) h.update(piece); return { n: mb << 20, sum: h.digest('hex'), send: async (r) => { for (let i = 0; i < mb; i++) if (!r.destroyed && !r.write(piece)) await new Promise((k) => { const end = () => { r.off('drain', end); r.off('close', end); k(); }; r.on('drain', end); r.on('close', end); }); r.end(); } }; };
const rate = (mb, ms) => `${Math.round((mb * 8 * 1.048576) / (ms / 1000))} Mbit/s`;

let bad = 0; const only = process.env.ONLY;
const test = async (name, run) => { if (only && !name.includes(only)) return; const t = performance.now(); try { const say = await run(); console.log(`ok      ${name} (${((performance.now() - t) / 1000).toFixed(1)} s)${say ? `: ${say}` : ''}`); } catch (e) { bad++; console.log(`NOT OK  ${name}: ${e.stack}`); } };
const using = async (profile, run, more) => { const v = open(profile, more); try { await v.until('connected'); return await run(v); } finally { v.stop(); await Promise.race([v.ended, wait(5000).then(() => v.p.kill('SIGKILL'))]); } };

const nobody = only ? undefined : open(file('udp.ovpn').replace(/remote .*/, `remote ${at} 11949`));
await test('connects, and tells who, where and how much', () => using(file('udp.ovpn'), async (v) => {
  assert.equal(v.said[0].state, 'connecting'); assert.ok(v.said[0].proxy > 1023); assert.match(v.last.ip, /^198\.51\.100\./); assert.equal(v.last.server, `${at}:11940`);
  assert.equal((await ask(v, '/')).text, 'hello'); await wait(1500); const n = v.said.filter((x) => 'up' in x).at(-1); assert.ok(n.up > 100 && n.down > 100); v.stop(); assert.equal(await v.ended, 0); assert.equal(v.last.state, 'stopped');
}));
await test('a file from Windows works too', () => using(`\uFEFF${file('udp.ovpn').replace(/\r?\n/g, '\r\n')}`, async (v) => assert.equal((await ask(v, '/')).text, 'hello')));
await test('names are only looked up behind the VPN, and visitors come from there', () => using(file('udp.ovpn'), async (v) => { await steer('clear'); await ask(v, '/'); const c = await steer('counts'); assert.deepEqual(c.names, ['files.made-up.test']); assert.match(c.opened[0], /198\.51\.100\.(?!1$)\d+$/); assert.equal(await status(tunnel(v, 'nowhere.made-up.test:80')), 502); }));
for (const kind of ['udp', 'tcp', 'old', 'far']) await test(`large files both ways, whole (${kind})`, () => using(file(`${kind}.ovpn`), async (v) => {
  const mb = kind === 'old' ? 32 : kind === 'far' ? 64 : big; let t = performance.now(); const d = await ask(v, `/down?mb=${mb}`), down = performance.now() - t; assert.equal(d.n, mb << 20); assert.equal(d.sum, d.headers['x-sum']);
  const u = upload(mb); t = performance.now(); const r = JSON.parse((await ask(v, '/up', { method: 'POST', body: u })).text), up = performance.now() - t; assert.deepEqual(r, { n: u.n, sum: u.sum }); return `down ${rate(mb, down)}, up ${rate(mb, up)}`;
}));
await test('twenty at once', () => using(file('udp.ovpn'), async (v) => { const l = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? ask(v, '/down?mb=4').then((d) => d.sum === d.headers['x-sum']) : (() => { const u = upload(4); return ask(v, '/up', { method: 'POST', body: u }).then((r) => JSON.parse(r.text).sum === u.sum); })()))); assert.ok(l.every(Boolean)); }));
await test('a wrong password is told, and it ends', async () => { const v = open(file('udp.ovpn'), { password: 'wrong' }); const l = await v.until('failed'); assert.equal(l.code, 'auth'); assert.equal(await v.ended, 1); return l.why; });
await test('a false server gets no password', async () => { const v = open(file('false.ovpn')); const l = await v.until('failed'); assert.equal(l.code, 'tls'); assert.equal(await v.ended, 1); return l.why; });
await test('the proxy is for the app alone', () => using(file('udp.ovpn'), async (v) => { assert.equal(await status(tunnel(v, 'files.made-up.test:18080', { auth: false })), 407); assert.equal(await status(tunnel(v, 'files.made-up.test:18080', { token: `${v.token.slice(0, -1)}x` })), 407); const plain = (headers) => new Promise((k, no) => { const r = request({ host: '127.0.0.1', port: v.last.proxy, path: 'http://files.made-up.test:18080/', agent: false, headers }, (x) => { x.resume(); k(x.statusCode); }); r.on('error', no); r.end(); }); assert.equal(await plain({}), 407); assert.equal(await plain({ 'proxy-authorization': `Basic ${Buffer.from(`storage:${v.token}`).toString('base64')}` }), 405); }));
await test('nothing of the own network is reached', () => using(file('udp.ovpn'), async (v) => { for (const to of ['127.0.0.1:18081', 'localhost:18081', '10.0.0.1:80', '192.168.1.1:80', '172.16.0.1:80', '169.254.169.254:80', '0.0.0.0:80', '2130706433:80', '0x7f.1:80', 'home.made-up.test:80', 'self.made-up.test:18081', '[::1]:80']) assert.ok([403, 502].includes(await status(tunnel(v, to))), to); }));
await test('the server dies in the middle: cut, closed, and back again', () => using(file('udp.ovpn'), async (v) => {
  let cut; const run = ask(v, '/down?mb=4000', { onData: (n) => { if (n > 5e6 && !cut) cut = steer('stop/udp'); } }).then(() => 'whole', (e) => e.message); for (let i = 0; !cut && i < 1000; i++) await wait(20); assert.ok(cut, 'the download never got going'); await cut; const t = performance.now(); await v.until('reconnecting', 60); const noticed = performance.now() - t;
  assert.notEqual(await run, 'whole'); assert.equal(await status(tunnel(v, 'files.made-up.test:18080')), 503); await steer('start/udp'); await v.until('connected', 60); assert.equal((await ask(v, '/')).text, 'hello'); return `noticed after ${(noticed / 1000).toFixed(1)} s`;
}));
await test('the server over TCP dies: noticed at once, and back again', () => using(file('tcp.ovpn'), async (v) => { await steer('stop/tcp'); await v.until('reconnecting', 10); assert.equal(await status(tunnel(v, 'files.made-up.test:18080')), 503); await steer('start/tcp'); await v.until('connected', 60); assert.equal((await ask(v, '/')).text, 'hello'); }));
await test('it ends by itself when the app is gone', async () => { const v = open(file('udp.ovpn')); await v.until('connected'); v.p.stdin.end(); assert.equal(await Promise.race([v.ended, wait(5000)]), 0); });
await test('files that want more than a connection are refused', async () => {
  const good = file('udp.ovpn'), say = [];
  for (const [line, word] of [['up /bin/sh', 'run'], ['script-security 2', 'run'], ['--down cmd', 'run'], ['route-up "x"', 'run'], ['plugin x.so', 'run'], ['tls-verify x', 'run'], ['ipchange x', 'run'], ['setenv opt up x', 'run'], ['management 127.0.0.1 7505', 'steered'], ['log /tmp/x', 'write'], ['auth-user-pass /etc/passwd', 'file'], ['ca /etc/passwd', 'file'], ['config other', 'read'], ['http-proxy a 80', 'steered'], ['<up>\nx\n</up>', 'allowed'], ['something-new 1', 'known'], ['cipher BF-CBC', 'weak'], ['auth none', 'weak'], ['dev tap', 'network'], ['comp-lzo yes', 'compression'], ['remote a;b 1', 'server'], ['remote a 99999', 'number'], ['verb "3', 'quote']]) {
    const v = open(`${good}\n${line}\n`), l = await v.until('failed', 5); assert.equal(l.code, 'profile', line); assert.match(l.why, new RegExp(word), line); assert.equal(await v.ended, 1); say.push(line);
  }
  for (const [text, word] of [['', 'server'], ['hello there', 'known'], [good.replace(/<ca>[^]*<\/ca>/, ''), 'certificate'], [good.replace('</ca>', ''), 'damaged|ends'], ['x'.repeat(300000), 'large']]) { const v = open(text), l = await v.until('failed', 5); assert.equal(l.code, 'profile'); assert.match(l.why, new RegExp(word)); }
  return `${say.length} kinds`;
});
if (nobody) await test('a server that never answers is told after a minute', async () => { const l = await nobody.until('failed', 65); assert.equal(l.code, 'network'); assert.equal(await nobody.ended, 1); assert.ok(!nobody.said.some((x) => x.state === 'connected')); return l.why; });
await test('no secret in anything it says', () => { assert.equal(wrong.join(''), ''); const all = everything.join(''); for (const s of [USER, PASSWORD, JSON.stringify(PASSWORD).slice(1, -1), 'BEGIN']) assert.ok(!all.includes(s)); return `${all.length} characters looked through`; });
if (process.env.END) await steer('end').catch(() => {});
console.log(bad ? `${bad} NOT OK` : 'all ok'); process.exit(bad ? 1 : 0);
