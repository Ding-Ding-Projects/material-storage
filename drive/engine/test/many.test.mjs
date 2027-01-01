// Several drives in one account with real folders, on two computers, once with an account that lives on a device and once
// with one at an own host. DRIVE_TEST names the built drive-test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHost } from '../../../host/src/server.js';
const run = (env) => new Promise((ok) => { const c = spawn(process.env.DRIVE_TEST, [], { env: { ...process.env, MANY: '1', ...env } }); let s = ''; for (const o of [c.stdout, c.stderr]) o.on('data', (d) => { s += d; }); const t = setTimeout(() => c.kill(), 100_000); c.on('exit', (code) => { clearTimeout(t); ok([code, s]); }); });
const good = ([code, s]) => assert.equal(code, 0, s.split('\n').filter((l) => !l.startsWith('{')).slice(-6).join('\n').slice(0, 3000));
test('on a device', async () => good(await run({})));
test('at an own host, which tells the other computer', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ms-')), host = await createHost({ dir, open: true }), { port } = await host.listen(0, '127.0.0.1'); t.after(async () => { await host.close(); rmSync(dir, { recursive: true, force: true }); });
  good(await run({ HOST: `http://127.0.0.1:${port}` }));
});
