// What is asked for while the drive is busy with a storage place is done right after, and never forgotten.
//   DRIVE_TEST: the built program. The storage place is a made-up GitHub whose answers can be held back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { githubStandIn } from '../../../core/test/github-stand-in.mjs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, f, s = 30) => { for (let i = 0; i < s * 20; i++) { const v = await f(); if (v) { console.log(`good: ${what}`); return v; } await wait(50); } throw new Error(`never came: ${what}`); };
/** The made-up GitHub behind a door. While the door is shut, questions are taken and not answered. */
async function slowly(hub) {
  const d = { shut: false, waiting: [] }, to = new URL(hub.base), server = createServer((q, a) => {
    const pass = () => { const r = request({ host: to.hostname, port: to.port, path: q.url, method: q.method, headers: q.headers }, (x) => { a.writeHead(x.statusCode, x.headers); x.pipe(a); }); r.on('error', () => a.destroy()); q.pipe(r); };
    if (d.shut) d.waiting.push(pass); else pass();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); d.base = `http://127.0.0.1:${server.address().port}`;
  d.open = () => { d.shut = false; for (const f of d.waiting.splice(0)) f(); }; d.close = () => { server.closeAllConnections(); server.close(); }; return d;
}
test('"Go on", pressed while the drive waits for an answer, is not forgotten', { skip: !process.env.DRIVE_TEST, timeout: 120_000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ms-')), hub = await githubStandIn(), door = await slowly(hub);
  const c = spawn(process.env.DRIVE_TEST, [], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, TALK: join(dir, 'home'), DRIVE_FAST: '1', CONFIG: JSON.stringify({ github: { api: door.base, uploads: door.base, gap: 0 } }) } }), open = new Map(); let n = 0;
  t.after(async () => { c.kill(); door.close(); await hub.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 9 }); });
  createInterface({ input: c.stdout }).on('line', (l) => { let r; try { r = JSON.parse(l); } catch { console.log(l); return; } const w = open.get(r.n); open.delete(r.n); if ('ok' in r) w?.ok(r.ok); else w?.no(new Error(r.error)); });
  const call = (op, o = {}) => new Promise((ok, no) => { open.set(++n, { ok, no }); c.stdin.write(`${JSON.stringify({ n, op, o })}\n`); }), now = () => call('drive.now');
  await call('create', { email: 'sam@example.com', password: 'purple otters dance 41', host: { kind: 'device' }, invite: '' }); await call('place.github', { token: hub.token });
  let calm = 0; await until('it is at rest', async () => { const v = await now(); calm = v.sync.state === 'idle' && v.sync.at > 0 && !v.uploads.length ? calm + 1 : 0; return calm > 60; }, 60);
  door.shut = true; await call('drive.resume'); await until('it waits for an answer', () => door.waiting.length > 0);
  await call('drive.hold', { hours: 1 }); assert.equal((await now()).paused?.why, 'you'); await call('drive.resume'); await wait(500); door.open();
  await until('it goes on by itself', async () => (await now()).paused === null, 15);
});
