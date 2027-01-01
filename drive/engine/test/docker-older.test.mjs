// The drive of an older release, which knows only the first repository at Docker Hub, beside the drive of today.
// ENGINE_TOOL and OLD_ENGINE_TOOL name the two built programs. The registry is a stand-in on this computer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { b64, newVaultKey, ROOT } from '../../../core/src/index.js';
import { registryStandIn } from '../../../core/test/registry-stand-in.mjs';

const { ENGINE_TOOL: NEW, OLD_ENGINE_TOOL: OLD } = process.env, sha = (b) => createHash('sha256').update(b).digest('hex'), ONE = 'sam/material-storage-files';
function tool(t, program) {
  const c = spawn(program, [], { stdio: ['pipe', 'pipe', 'inherit'] }), waiting = []; createInterface({ input: c.stdout }).on('line', (l) => waiting.shift()?.ok(JSON.parse(l))); c.on('exit', () => { for (const w of waiting) w.no(new Error('The engine stopped.')); }); t.after(() => c.kill());
  return (op, o = {}) => new Promise((ok, no) => { waiting.push({ ok, no }); c.stdin.write(`${JSON.stringify({ op, ...o })}\n`); }).then((a) => { if ('ok' in a) return a.ok; throw new Error(a.error); });
}
/** `how`: "told" has the older drive in the account from the beginning, "late" adds it on the way, "untold" is what would happen without the rule. */
async function run(t, seed, how, sum) {
  let x = seed * 7919; const dice = (n) => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor((x / 2147483648) * n); };
  const r = await registryStandIn(), dir = mkdtempSync(join(tmpdir(), 'ms-')), vk = newVaultKey(), base = { kind: 'docker', base: r.base, user: 'sam', token: 'a token' }, files = new Map(); let k = 0; t.after(() => { r.close(); rmSync(dir, { recursive: true, force: true }); });
  const open = async (program, more) => { const e = tool(t, program), dev = `d${++k}`; await e('open', { vk: b64(vk), dev, dir: join(dir, dev) }); await e('place', { ...base, ...more }); return e; };
  let now = how === 'told' ? ['Old drive'] : [], d = await open(NEW, { limit: 10, older: now }), o = how === 'late' ? null : await open(OLD), n = 0;
  const sync = async (e) => { const s = await e('sync'); for (const m of s.errors) sum.said.set(m.replace(/^.*?: /, e === o ? 'older: ' : 'new: '), (sum.said.get(m.replace(/^.*?: /, e === o ? 'older: ' : 'new: ')) ?? 0) + 1); if (e === d && how === 'late' && o) await d('home'); return s; };
  for (let i = 0; i < 45; i++) {
    if (how === 'late' && i === 20) { await sync(d); d = await open(NEW, { limit: 10, older: ['Old drive'] }); await sync(d); o = await open(OLD); }
    const e = o && dice(2) ? o : d; switch (dice(7)) {
      case 0: case 1: case 2: { const b = randomBytes(70_000 + dice(9000)), f = join(dir, 'x'); writeFileSync(f, b); files.set(await e('add', { parent: ROOT, name: `f${++n}`, file: f }), b); break; }
      case 3: { const id = [...files.keys()][dice(files.size)]; if (id && (await d('tree')).some((y) => y.id === id)) { await d('forget', { id }); // the older test program cannot forget; what it does after that is its own tidying
        files.delete(id); } break; }
      case 4: if (!(await sync(e)).errors.length) await e('tidy', { grace: 0 }); break;
      default: await sync(e);
    }
  }
  for (let i = 0; i < 4; i++) { await sync(d); await sync(o); }
  const c = await open(NEW, { token: '', limit: 10 }); await c('sync'); sum.files += files.size; for (const [id, b] of files) { const can = async (e) => { try { return (await e('read', { id })).hash === sha(b); } catch { return false; } }; if (await can(c)) continue; if (await can(d) || await can(o)) sum.waits++; else sum.lost++; }
  for (const [name, y] of r.repos) if (name !== ONE) sum.beside += r.real(y).filter((z) => z[0] === 'p').length;
}
for (const how of ['untold', 'told', 'late']) test(`an older drive, ${how}`, { skip: !OLD && 'OLD_ENGINE_TOOL is not set' }, async (t) => {
  const sum = { files: 0, lost: 0, waits: 0, beside: 0, said: new Map() }; for (let s = 1; s <= 12; s++) await run(t, s, how, sum); t.diagnostic(`${how}: 12 runs, ${sum.files} files, ${sum.lost} lost, ${sum.waits} only on the computer that made them, ${sum.beside} parts in following repositories; said ${JSON.stringify([...sum.said])}`);
  if (how !== 'untold') assert.deepEqual([sum.lost, sum.waits], [0, 0]); if (how === 'told') assert.equal(sum.beside, 0);
});
