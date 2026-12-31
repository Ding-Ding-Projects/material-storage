import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'mhf-sites-'));
process.env.MS_DATA = dir;
const { runSites } = await import('../src/local/sites.mjs');
const ask = async (op, more = {}) => { const r = await runSites({ op, ...(process.env.MS_TEST_DOCKER_HOST && { where: process.env.MS_TEST_DOCKER_HOST }), ...more }); if (!r.ok) throw new Error(r.error); return JSON.parse(r.output); };
const files = (name, more = {}) => ({ 'project.site.json': JSON.stringify({ v: 1, name }), 'site/index.html': `<h1>${name}</h1>`, ...more });
test.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

test('a site is saved, listed, read back and deleted, and a removed page goes with the next save', async () => {
  const { id } = await ask('site-new', { id: 'tea', files: files('Tea', { 'site/about/index.html': 'x' }) });
  assert.equal(id, 'tea');
  assert.equal((await ask('site-new', { id: 'tea', files: files('Tea') })).id, 'tea-2');
  await ask('site-save', { id, files: files('Tea shop') });
  assert.equal((await ask('site-read', { id })).name, 'Tea shop');
  assert.equal(existsSync(join(dir, 'sites', 'tea', 'site', 'about')), false);
  assert.deepEqual((await ask('site-list')).map((s) => s.id).sort(), ['tea', 'tea-2']);
  await ask('site-delete', { id: 'tea-2' });
  assert.equal((await ask('site-list')).length, 1);
});
test('names that leave the folder, touch its history or cannot exist on Windows are refused', async () => {
  for (const name of ['../x', 'site/../../x', '.git/config', 'site/con/index.html', 'a:b', 'site\\..\\..\\x']) await assert.rejects(ask('site-save', { id: 'tea', files: files('x', { [name]: 'x' }) }), /cannot be used/, name);
  for (const id of ['..', '../tea', 'con', '', 'Tea']) await assert.rejects(ask('site-read', { id }), /not here/);
});
test('another computer is given as name@address and nothing else', async () => {
  for (const where of ['-oProxyCommand=calc@x', 'pat', 'pat@', 'pat@a b', '@a', 'pat@a;b', 'pat@-a', 'ssh://pat@a']) await assert.rejects(ask('site-host-add', { where }), /name@address/, where);
});
test('versions are kept and an older one can be read', async () => {
  await ask('site-save', { id: 'tea', files: files('One') });
  await ask('site-version', { id: 'tea', note: 'The first' });
  assert.equal((await ask('site-version', { id: 'tea', note: 'Nothing new' })).made, false);
  await ask('site-save', { id: 'tea', files: files('Two') });
  await ask('site-version', { id: 'tea', note: 'The second' });
  const list = await ask('site-versions', { id: 'tea' });
  assert.deepEqual(list.map((v) => v.note), ['The second', 'The first']);
  assert.equal((await ask('site-version-read', { id: 'tea', hash: list[1].hash })).name, 'One');
  await assert.rejects(ask('site-version-read', { id: 'tea', hash: '--output=x' }), /not here/);
});
test('a site that would use the account is not started without one', async () => {
  await assert.rejects(ask('site-host', { id: 'tea', withToken: true }), /Connect a Hugging Face account/);
});

let linuxDocker = false;
try { linuxDocker = execFileSync('docker', ['info', '--format', '{{.OSType}}'], { timeout: 15_000, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() === 'linux'; } catch { /* no Docker here */ }
test('Docker runs a site, and one that does not answer never replaces it', { skip: !linuxDocker && 'Docker is not running here', timeout: 170_000 }, async () => {
  const id = `check-${Date.now().toString(36)}`;
  const server = (words) => `import { createServer } from 'node:http'; createServer((q, s) => s.end(q.url === '/healthz' ? 'ok' : ${JSON.stringify(words)})).listen(8080); process.on('SIGTERM', () => process.exit(0));`;
  const site = (words, body = server(words)) => files('Check', { 'server.mjs': body, Dockerfile: 'FROM node:22-alpine\nCOPY server.mjs /s.mjs\nUSER node\nCMD ["node","/s.mjs"]\n' });
  const end = async () => { for (;;) { const s = await ask('site-state', { id }); if (s.job?.done) return s; await new Promise((r) => setTimeout(r, 300)); } };
  const read = async (s) => (await fetch(`http://${s.here[0].url}/`)).text();
  await ask('site-new', { id, files: site('first') });
  try {
    await ask('site-host', { id });
    let s = await end();
    assert.equal(s.job.error, undefined);
    assert.equal(s.here.length, 1); assert.match(s.here[0].url, /^127\.0\.0\.1:/);
    assert.equal(await read(s), 'first');
    const { url } = s.here[0];
    await ask('site-save', { id, files: site('second') }); await ask('site-host', { id }); s = await end();
    assert.equal(s.here[0].url, url); assert.equal(await read(s), 'second');
    await ask('site-save', { id, files: site('', "throw new Error('broken on purpose')") }); await ask('site-host', { id }); s = await end();
    assert.match(s.job.error, /one before still runs/);
    assert.equal(s.here.length, 1); assert.equal(await read(s), 'second');
    // People of a site with closed pages: the password goes in through the pipe and not into the command.
    await assert.rejects(ask('site-people', { id }), /no closed pages yet/);
    const own = "let w = ''; for await (const c of process.stdin) w += c; const { appendFileSync, readFileSync } = await import('node:fs'); const [what, name] = process.argv.slice(2); if (what === 'list') console.log('[' + readFileSync('/data/p', 'utf8').slice(0, -1) + ']'); else appendFileSync('/data/p', JSON.stringify(what + ' ' + name + ' ' + w + ' ' + process.argv.length) + ',');";
    await ask('site-save', { id, files: files('Check', { 'server.mjs': server('third'), 'people.mjs': own, Dockerfile: 'FROM node:22-alpine\nWORKDIR /app\nCOPY server.mjs people.mjs ./\nRUN mkdir /data && chown node:node /data\nUSER node\nCMD ["node","server.mjs"]\n' }) }); await ask('site-host', { id }); s = await end(); assert.equal(s.job.error, undefined);
    await ask('site-people-add', { id, name: 'Mei Ling', word: 'har gow & $(x)' }); await ask('site-people-remove', { id, name: 'Mei Ling' });
    assert.deepEqual(await ask('site-people', { id }), ['add Mei Ling har gow & $(x) 4', 'remove Mei Ling  4']);
    await assert.rejects(ask('site-people-add', { id, name: '--x', word: 'long enough' }), /Give a name/);
  } finally { await ask('site-delete', { id }); try { execFileSync('docker', [...(process.env.MS_TEST_DOCKER_HOST ? ['-H', `ssh://${process.env.MS_TEST_DOCKER_HOST}`] : []), 'volume', 'rm', '-f', `mhf-site-${id}`]); } catch { /* only the test's own */ } }
  assert.equal((await ask('site-state', { id })).here.length, 0);
});
