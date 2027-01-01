// What the tests of the whole engine share: a drive to talk with, a made-up VPN server, and a trap for whatever goes out beside it.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
export const temp = (t) => { const d = mkdtempSync(join(tmpdir(), 'ms-')); t.after(() => rmSync(d, { recursive: true, force: true, maxRetries: 9 })); return d; }, wait = (ms) => new Promise((r) => setTimeout(r, ms)), sha = (b) => createHash('sha256').update(b).digest('hex');
export const until = async (what, f, s = 40) => { for (let i = 0; i < s * 20; i++) { const v = await f(); if (v) { console.log(`good: ${what}`); return v; } await wait(50); } throw new Error(`never came: ${what}`); };
/** Answers come back by their number, so one request may wait while others go on. */
export function talk(t, program, env = {}) {
  const c = spawn(program, [], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, ...env } }), open = new Map(); let n = 0; createInterface({ input: c.stdout }).on('line', (l) => { let r; try { r = JSON.parse(l); } catch { console.log(l); return; } const w = open.get(r.n ?? [...open.keys()][0]); open.delete(r.n ?? [...open.keys()][0]); if ('ok' in r) w?.ok(r.ok); else w?.no(Object.assign(new Error(r.error), { code: r.code })); });
  c.on('exit', () => { for (const w of open.values()) w.no(new Error('The program stopped.')); }); t.after(() => c.kill()); const send = (o) => new Promise((ok, no) => { open.set(++n, { ok, no }); c.stdin.write(`${JSON.stringify({ n, ...o })}\n`); }); return { c, call: (op, o = {}) => send({ op, o }), flat: (op, o = {}) => send({ op, ...o }) };
}
/** The made-up server. What is asked for behind it goes to that port of this computer. */
export async function tunnel(t, port, file, address = '127.0.0.1') {
  const server = spawn(process.env.VPN_SERVER, ['-test.run', 'Serve', '-test.timeout', '0'], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, FORWARD: `${address}:${port}`, FILE: file } }); let said = ''; server.stdout.on('data', (d) => { said += d; }); t.after(() => { server.stdin.end(); server.kill(); }); await until('the made-up server', () => said.includes('ready'));
  return { steer: async (w) => { said = ''; server.stdin.write(`${w}\n`); await until(`the server hears ${w}`, () => said.includes(`did ${w}`)); } };
}
/** Whatever would go out beside the tunnel comes to this proxy, and is counted. */
export async function trap(t) { let n = 0; const s = createServer((c) => { n++; c.destroy(); }); await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => s.close()); const at = `http://127.0.0.1:${s.address().port}`; return { count: () => n, env: { http_proxy: at, HTTP_PROXY: at, https_proxy: at, all_proxy: at } }; }
