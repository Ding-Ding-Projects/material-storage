// The sign-in through Docker's program, with a stand-in that behaves as the real one does: it refuses without a terminal,
// says its code on the error output and keeps the sign-in in the folder it was given.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDockerCli } from '../src/local/docker-cli.mjs';

const WIN = process.platform === 'win32', dir = mkdtempSync(join(tmpdir(), 'ms dk try ')), left = () => readdirSync(tmpdir()).filter((n) => n.startsWith('ms-docker-'));
test.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
function standIn(name, after) {
  writeFileSync(join(dir, `${name}.mjs`), `import{readFileSync,writeFileSync}from'node:fs';import{join}from'node:path';
if(process.argv[2]!=='login')process.exit(3);if(!process.stdin.isTTY){console.error('error: cannot perform an interactive login from a non-TTY device');process.exit(1)}
const f=join(process.env.DOCKER_CONFIG,'config.json'),c=JSON.parse(readFileSync(f,'utf8'));if(!Object.keys(c.auths).length)process.exit(4);
const say=()=>process.stderr.write('\\nYour one-time device confirmation code is: \\x1b[1mWDJB-MJHT\\x1b[0m\\nOpen this URL to authenticate: \\x1b[4mhttps://login.docker.com/activate?user_code=WDJB-MJHT\\x1b[0m\\n\\n\\x1b[1mPress ENTER\\x1b[0m to open\\n');
${after}`);
  const run = join(dir, WIN ? `${name}.cmd` : name); writeFileSync(run, WIN ? `@"${process.execPath}" "%~dp0${name}.mjs" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${join(dir, name)}.mjs" "$@"\n`); if (!WIN) chmodSync(run, 0o755); return run;
}
const sign = (exe, signal = AbortSignal.timeout(20_000)) => { const heard = []; return { heard, done: createDockerCli({ root: dir, exe }).sign({ signal, tell: (o) => heard.push(o) }) }; };

test('the code and the page are heard, the sign-in comes back, and nothing of it stays', async () => {
  const s = sign(standIn('yes', `say();setTimeout(()=>{c.auths['https://index.docker.io/v1/']={auth:Buffer.from('sam:dckr_pat_a:b').toString('base64')};writeFileSync(f,JSON.stringify(c))},300)`)), r = await s.done;
  assert.deepEqual(r, { user: 'sam', token: 'dckr_pat_a:b' }); assert.deepEqual(s.heard[0], { step: 'code', code: 'WDJB-MJHT', page: 'https://login.docker.com/activate?user_code=WDJB-MJHT' }); assert.equal(s.heard.filter((x) => x.code).length, 1); assert.deepEqual(left(), []);
});
test('a code that ran out, and a page that cannot be reached, are said in plain words', async () => {
  await assert.rejects(sign(standIn('late', `say();console.error('failed waiting for authentication: device code has expired');process.exitCode=1`)).done, /run out/);
  await assert.rejects(sign(standIn('none', `process.stderr.write('Failed to start web-based login - falling back to command line login...\\n\\nUsername: ');setInterval(()=>{},1000)`)).done, /cannot be reached now/);
});
test('stopping ends the program and everything it started', async () => {
  const stop = new AbortController(), s = sign(standIn('wait', 'say();setInterval(()=>{},1000)'), stop.signal), no = assert.rejects(s.done, /enough/); for (let i = 0; i < 100 && !s.heard.length; i++) await new Promise((ok) => setTimeout(ok, 100)); assert.equal(s.heard.length, 1); stop.abort(new Error('enough')); await no; assert.deepEqual(left(), []);
});
