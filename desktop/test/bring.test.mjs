import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBring, onPath, PROGRAMS } from '../src/local/bring.mjs';

const sum = (b) => createHash('sha256').update(b).digest('hex'), unix = process.platform !== 'win32', skip = !unix && 'made of a shell script';
const pack = (dir, name) => { const d = mkdtempSync(join(tmpdir(), 'mhf-pack-')); mkdirSync(join(d, dir), { recursive: true }); writeFileSync(join(d, dir, name), '#!/bin/sh\necho 1\n'); chmodSync(join(d, dir, name), 0o755); execFileSync('tar', ['-czf', 'a.tgz', dir.split('/')[0]], { cwd: d }); return readFileSync(join(d, 'a.tgz')); };

test('a missing program is fetched once, checked, and found by its name afterwards', { skip }, async () => {
  const file = pack('gh_9_linux_amd64/bin', 'gh'), asked = [], root = mkdtempSync(join(tmpdir(), 'mhf-bring-')), env = { PATH: '/nowhere' }, seen = [];
  const fetcher = async (u) => { asked.push(u); return u.includes('api.github.com') ? Response.json({ tag_name: 'v9', assets: [{ name: 'gh_9_macOS_arm64.zip' }, { name: 'gh_9_linux_amd64.tar.gz', size: file.length, digest: `sha256:${sum(file)}`, browser_download_url: 'https://github.com/cli/cli/x.tar.gz' }] }) : new Response(file); };
  const b = createBring({ root: () => root, fetcher, env, platform: 'linux', arch: 'x64', home: '/home/nobody' }); b.watch((l) => seen.push(l.map((x) => x.step).join()));
  const [one, two] = await Promise.all([b.need('gh'), b.need('gh')]); assert.equal(one, two); assert.equal(onPath('gh', { env, platform: 'linux' }), one);
  assert.equal(asked.length, 2); assert.ok(seen.includes('Downloading')); assert.equal(seen.at(-1), ''); assert.ok(env.PATH.startsWith('/nowhere:'));
  // The next start of the app finds it without asking anyone.
  const later = { PATH: '/nowhere' }, c = createBring({ root: () => root, fetcher: async () => assert.fail('asked'), env: later, platform: 'linux', arch: 'x64', home: '/home/nobody' }); c.ready(); assert.equal(await c.need('gh'), one);
});
test('a file without the published sum is thrown away, and a copy of one\'s own comes first', { skip }, async () => {
  const file = pack('x', 'gh'), root = mkdtempSync(join(tmpdir(), 'mhf-bring-'));
  const b = createBring({ root: () => root, env: { PATH: '' }, platform: 'linux', arch: 'x64', home: '/n', fetcher: async (u) => (u.includes('api.github.com') ? Response.json({ tag_name: 'v1', assets: [{ name: 'gh_1.0.0_linux_amd64.tar.gz', size: file.length, digest: `sha256:${'0'.repeat(64)}`, browser_download_url: 'https://github.com/a/b' }] }) : new Response(file)) });
  await assert.rejects(b.need('gh'), /not the one that was published/); assert.ok(!existsSync(join(root, 'gh', 'now'))); assert.deepEqual(readdirSync(join(root, 'gh')), []);
  const own = mkdtempSync(join(tmpdir(), 'mhf-own-')); writeFileSync(join(own, 'gh'), ''); assert.equal(await createBring({ root: () => root, env: { PATH: own }, platform: 'linux', fetcher: async () => assert.fail('asked') }).need('gh'), join(own, 'gh'));
});
test('Node.js comes with the sum from its own list', { skip }, async () => {
  const file = pack('node-v24.1.0-linux-x64/bin', 'node'), name = 'node-v24.1.0-linux-x64.tar.xz', root = mkdtempSync(join(tmpdir(), 'mhf-bring-'));
  const fetcher = async (u) => (u.endsWith('index.json') ? Response.json([{ version: 'v25.0.0', lts: false }, { version: 'v24.1.0', lts: 'Krypton' }]) : u.endsWith('SHASUMS256.txt') ? new Response(`${'1'.repeat(64)}  other\n${sum(file)}  ${name}\n`) : new Response(file, { headers: { 'content-length': String(file.length) } }));
  assert.match(await createBring({ root: () => root, fetcher, env: { PATH: '' }, platform: 'linux', arch: 'x64', home: '/n' }).need('node'), /bin\/node$/);
});
test('Docker is installed for one person, opened, and waited for', async () => {
  const home = mkdtempSync(join(tmpdir(), 'mhf-docker-')), did = []; let up = false, signer = 'Valid|CN=Somebody';
  const env = { PATH: '', LOCALAPPDATA: home, ProgramFiles: join(home, 'none') }, at = join(home, 'Programs', 'DockerDesktop');
  const run = (file, args, _o, done) => { did.push([file.split(/[\\/]/).pop(), ...args].join(' ')); if (args[0] === 'install') { mkdirSync(at, { recursive: true }); writeFileSync(join(at, 'Docker Desktop.exe'), ''); return done(null); } return done(up ? null : Object.assign(new Error('no'), { code: 'ENOENT' }), up ? '29.0' : ''); };
  const b = createBring({ root: () => join(home, 'p'), env, platform: 'win32', arch: 'x64', run, ask: async () => signer, wait: async () => { up = true; }, start: (p) => { did.push(p.split(/[\\/]/).pop()); const e = new EventEmitter(); queueMicrotask(() => e.emit('spawn')); return e; }, fetcher: async () => new Response('abc', { headers: { 'content-length': '3' } }) });
  await assert.rejects(b.need('docker'), /not signed by Docker/); signer = 'Valid|CN=Docker Inc, O=Docker Inc, L=Palo Alto';
  await b.need('docker'); assert.ok(did.includes('setup.exe install --user --quiet') && did.includes('Docker Desktop.exe')); assert.ok(!did.join().includes('accept-license')); assert.match(env.PATH, /resources.bin$/); assert.ok(!existsSync(join(home, 'p', 'docker', 'setup.exe')));
});
test('every program is named for Windows', () => { for (const [id, p] of Object.entries(PROGRAMS)) if (!['7zz', 'rclone'].includes(id)) assert.ok(p.files['win32-x64'], id); });
