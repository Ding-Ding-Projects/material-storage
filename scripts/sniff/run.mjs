// What can somebody read who listens on the network? The app runs in a network of its own that has one line to made-up
// places, and everything on that line is recorded. Nothing real is asked and nobody else's traffic is seen.
//   sudo node scripts/sniff/run.mjs            needs Linux, root, tcpdump, openssl and Go
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { find, names, readLine } from './watch.mjs';
import { GITHUB, HUB, places } from './places.mjs';

const here = fileURLToPath(new URL('.', import.meta.url)), wg = join(here, '../../vpn/wireguard'), dir = mkdtempSync(join(tmpdir(), 'sniff-')), net = `ms-sniff-${process.pid}`, HOME = '10.77.0.1', FAR = '10.77.0.9', sh = (c, ...a) => execFileSync(c, a, { stdio: ['ignore', 'pipe', 'inherit'] }).toString();
const ends = [], only = process.argv[2]; let bad = 0; const check = (ok, words) => { if (!ok) bad = 1; console.log(`  ${ok ? 'ok    ' : 'NOT OK'} ${words}`); };
function certificate(name) { const at = (x) => join(dir, `${name}-${x}`), host = ['github.com', 'api.github.com', 'uploads.github.com', 'release-assets.githubusercontent.com', 'registry-1.docker.io', 'auth.docker.io', 'hub.docker.com', 'files.example.com'];
  sh('openssl', 'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-days', '2', '-subj', `/CN=made up ${name}`, '-keyout', at('ca.key'), '-out', at('ca.pem')); sh('openssl', 'req', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-subj', '/CN=made up', '-keyout', at('key'), '-out', at('csr'));
  writeFileSync(at('ext'), `subjectAltName=${host.map((h) => `DNS:${h}`).join(',')}\n`); sh('openssl', 'x509', '-req', '-days', '2', '-in', at('csr'), '-CA', at('ca.pem'), '-CAkey', at('ca.key'), '-CAcreateserial', '-extfile', at('ext'), '-out', at('pem')); return { key: readFileSync(at('key')), cert: readFileSync(at('pem')), ca: at('ca.pem') }; }
try {
  const good = certificate('good'), wrong = certificate('wrong');
  const program = join(dir, 'material-storage-wireguard'), tests = join(dir, 'server'); execFileSync('go', ['build', '-o', program, '.'], { cwd: wg, env: { ...process.env, CGO_ENABLED: '0' }, stdio: 'inherit' }); execFileSync('go', ['test', '-c', '-o', tests, '.'], { cwd: wg, stdio: 'inherit' });
  sh('ip', 'netns', 'add', net); ends.push(() => sh('ip', 'netns', 'del', net)); sh('ip', 'link', 'add', 'ms-sniff', 'type', 'veth', 'peer', 'name', 'ms-app', 'netns', net); ends.push(() => { try { sh('ip', 'link', 'del', 'ms-sniff'); } catch {} });
  for (const a of [`${HOME}/24`, `${FAR}/24`]) sh('ip', 'addr', 'add', a, 'dev', 'ms-sniff'); sh('ip', 'link', 'set', 'ms-sniff', 'up'); for (const a of [['addr', 'add', '10.77.0.2/24', 'dev', 'ms-app'], ['link', 'set', 'ms-app', 'up'], ['link', 'set', 'lo', 'up']]) sh('ip', '-n', net, ...a);
  // Large packets are cut before the line and not after it, so the recording shows what really goes over.
  const conf = `/etc/netns/${net}`; mkdirSync(conf, { recursive: true }); ends.push(() => rmSync(conf, { recursive: true })); writeFileSync(join(conf, 'resolv.conf'), `nameserver ${HOME}\noptions timeout:1 attempts:1\n`);
  const far = await places({ dir: join(dir, 'host'), good, bad: wrong, at: FAR, names: HOME, home: HOME }); ends.push(() => far.close());
  const profile = join(dir, 'made-up.conf'), vpn = spawn(tests, ['-test.run', 'Serve', '-test.timeout', '0'], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, FORWARD: `${FAR}:443`, FORWARD_PORT: '443', FILE: profile, ENDPOINT: HOME } }); let said = ''; vpn.stdout.on('data', (d) => { said += d; }); ends.push(() => vpn.kill()); while (!said.includes('ready')) await wait(50);
  const steer = async (w) => { said = ''; vpn.stdin.write(`${w}\n`); while (!said.includes(`did ${w}`)) await wait(50); };
  async function errand(name, more = []) {
    const pcap = join(dir, `${name}.pcap`), dump = spawn('tcpdump', ['-i', 'ms-sniff', '-n', '-s', '0', '--immediate-mode', '-B', '65536', '-U', '-w', pcap, '-Z', 'root'], { stdio: ['ignore', 'ignore', 'pipe'] }); let note = ''; dump.stderr.on('data', (d) => { note += d; }); while (!/listening/.test(note)) await wait(50); far.seen.length = 0; far.empty();
    const p = spawn('ip', ['netns', 'exec', net, process.execPath, join(here, 'app.mjs'), name, dir, ...more], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, NODE_EXTRA_CA_CERTS: good.ca, PROFILE: profile, KEYS: JSON.stringify({ github: GITHUB, docker: HUB, home: HOME }), HTTPS_PROXY: '', HTTP_PROXY: '', https_proxy: '', http_proxy: '' } });
    createInterface({ input: p.stdout }).on('line', async (l) => { if (l === 'stop' || l === 'start') { await steer(l); p.stdin.write('\n'); } else console.log(l); });
    const code = await new Promise((ok) => p.on('exit', ok)); await wait(1500); dump.kill('SIGINT'); await new Promise((ok) => dump.on('exit', ok)); check(code === 0, 'the app did its errand'); if (!/\b0 packets dropped by kernel/.test(note)) check(false, 'some packets were missed');
    const line = readLine(pcap), file = join(dir, `${name}.json`), secrets = existsSync(file) ? JSON.parse(readFileSync(file)).map(([n, v]) => [n, typeof v === 'string' ? v : Buffer.from(v.b, 'base64')]) : []; return { line, secrets, seen: [...far.seen], read: find(line, secrets) };
  }
  const nothing = (r) => check(!r.read.length, r.read.length ? `readable on the line: ${r.read.map((x) => x.join(', ')).join('; ')}` : `none of ${r.secrets.length} secrets is readable: ${r.secrets.map((x) => x[0]).join(', ')}`), ALL = {
    async control() { console.log('\nThe watcher can find things: everything sent in the open on purpose'); const r = await errand('control'); check(r.read.length === r.secrets.length && r.read.length > 5, `found ${r.read.length} of ${r.secrets.length}`); },
    async straight() { console.log('\nAn upload and a download over https, without a VPN: an own host, GitHub and Docker Hub'); const r = await errand('straight'); nothing(r); check(new Set(r.seen.map((x) => x.split(' ')[0])).size >= 5, `${r.seen.length} requests at ${new Set(r.seen.map((x) => x.split(' ')[0])).size} names`); check(r.line.flows.filter((f) => f.kind === 'tcp').every((f) => f.port === 443 || f.sport === 443), 'every connection is https'); console.log(`  A watcher still sees these names, when, and how much:\n    ${names(r.line).join('\n    ')}`); },
    async vpn() {
      console.log('\nThe same through a VPN, which is taken away in the middle'); const r = await errand('vpn', [program]), port = Number(/Endpoint = .*:(\d+)/.exec(readFileSync(profile, 'utf8'))[1]), beside = r.line.flows.filter((f) => !(f.kind === 'udp' && (f.port === port || f.sport === port))), words = [...new Set(r.seen.map((x) => x.split(' ')[0]))]; nothing(r);
      check(r.seen.length > 10, `${r.seen.length} requests arrived, all from inside the VPN`); check(!beside.length, beside.length ? `beside the VPN: ${beside.map((f) => `${f.kind} ${f.from} > ${f.to}:${f.port}`).join('; ')}` : 'nothing at all goes out beside it, also not while it is away'); check(!r.line.flows.some((f) => f.to === FAR || f.from === FAR), 'no address of a storage place is seen'); const told = find(r.line, [...words, 'github', 'docker'].map((w) => [w, w])); check(!told.length && !names(r.line).length, told.length ? `names seen: ${told.map((x) => x[0]).join(', ')}` : 'no name of a storage place is seen');
      console.log(`  A watcher still sees: the address of the VPN server, when, and ${Math.round(r.line.flows.reduce((n, f) => n + f.bytes, 0) / 1e6)} MB going over`);
    },
    async false() { console.log('\nSomebody in the middle with a false certificate'); far.trust(false); const r = await errand('false'); far.trust(true); nothing(r); check(!r.seen.length, r.seen.length ? `they got ${r.seen.join(', ')}` : 'they got no request at all'); check(r.line.flows.some((f) => f.to === FAR && f.port === 443), 'the connection was tried and given up'); },
    async open() { console.log('\nAn own host outside the home network without https'); const r = await errand('open'); nothing(r); check(!r.line.flows.some((f) => f.to === FAR), 'nothing is sent there'); },
    async home() { console.log('\nAn own host in the home network without https, which is allowed'); const r = await errand('home'), may = ['the email', 'the sign-in at the own host'], less = r.read.filter((x) => !may.includes(x[0])); check(!less.length, less.length ? `readable: ${less.map((x) => x.join(', ')).join('; ')}` : 'files, names, the password and the keys are not readable'); console.log(`  Somebody in the same home network can read: ${r.read.map((x) => x[0]).join(', ') || 'nothing'}`); },
  };
  for (const [n, f] of Object.entries(ALL)) if (!only || only === n) await f();
} finally { for (const f of ends.reverse()) try { f(); } catch (e) { console.error(e.message); } if (process.env.KEEP) console.log(dir); else rmSync(dir, { recursive: true, force: true }); }
console.log(bad ? '\nSomething could be read.' : '\nDone.'); process.exit(bad);
