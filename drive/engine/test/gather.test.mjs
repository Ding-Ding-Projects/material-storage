// Files that are saved one after the other go out as a few full parts with one list, each place has a line of its own, and
// wherever it breaks off, every file still opens. ENGINE_TOOL names the built program.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { b64, memoryPlace, newVaultKey, openVault, vaultKeys } from '../../../core/src/index.js';
import { open } from '../../../core/src/object.js';
import { inflate } from '../../../core/src/squeeze.js';
import { folderPlace } from '../../../core/src/places/folder.js';
import { registryStandIn } from '../../../core/test/registry-stand-in.mjs';
const sha = (b) => createHash('sha256').update(b).digest('hex'), who = { user: 'sam+storage', token: 'example', repo: 'bulk' };
const temp = (t) => { const d = mkdtempSync(join(tmpdir(), 'ms-')); t.after(() => rmSync(d, { recursive: true, force: true, maxRetries: 9, retryDelay: 200 })); return d; };
function tool(t) {
  const c = spawn(process.env.ENGINE_TOOL, [], { stdio: ['pipe', 'pipe', 'inherit'] }), line = []; createInterface({ input: c.stdout }).on('line', (l) => { const m = JSON.parse(l), q = line.shift(); if (m.error) q?.no(new Error(m.error)); else q?.ok(m.ok); });
  const end = async () => { if (c.exitCode === null && c.signalCode === null) { const over = new Promise((ok) => c.once('exit', ok)); c.kill(); await over; } }; t.after(end);
  return Object.assign((op, o = {}) => new Promise((ok, no) => { line.push({ ok, no }); c.stdin.write(`${JSON.stringify({ op, ...o })}\n`); }), { end });
}
const files = (d) => { try { return readdirSync(d, { recursive: true }).map(String).filter((x) => /[\\/][pl][a-z2-7]{26}$/.test(x)); } catch { return []; } }, bare = (x) => x.split(/[\\/]/).at(-1), parts = (d) => files(d).filter((x) => bare(x)[0] === 'p'), lists = (d) => files(d).filter((x) => bare(x)[0] === 'l');
const vk = newVaultKey();
async function start(t, dir, dev = 'desk') { const e = tool(t); await e('open', { dev, dir, vk: b64(vk) }); return e; }
async function fill(t, e, dir, n, from = 0, size = 50_000) { const all = new Map(); for (let i = from; i < from + n; i++) { const b = randomBytes(size + i), f = join(dir, `f${i}`); writeFileSync(f, b); all.set(await e('add', { parent: 'root', name: `${i}.bin`, file: f }), sha(b)); } return all; }
/** A device that has nothing yet, once as the other apps are and once as the drive. */
async function whole(t, dir, disk, all, what) {
  const a = await openVault({ vk, dev: 'new', local: memoryPlace('new'), places: [folderPlace(disk)], copies: 1 }); const r = await a.sync(); assert.deepEqual([r.errors, r.holes ?? []], [[], []], what); for (const [id, h] of all) assert.equal(sha(await a.read(id)), h, what);
  const e = await start(t, mkdtempSync(join(dir, 'new-')), 'other'); await e('place', { kind: 'folder', dir: disk }); const s = await e('sync'); assert.deepEqual([s.errors, s.holes], [[], 0], what); for (const [id, h] of all) assert.equal((await e('read', { id })).hash, h, what); await e.end();
}

test('files that were saved one by one go out as a few full parts and one list', async (t) => {
  const dir = temp(t), here = join(dir, 'here'), disk = join(dir, 'disk'); mkdirSync(disk); const e = await start(t, here), all = await fill(t, e, dir, 60); assert.equal(parts(here).length, 60);
  await e('place', { kind: 'folder', dir: disk }); const r = await e('sync'); assert.deepEqual([r.errors, r.holes, r.safe], [[], 0, true]); assert.ok(parts(disk).length <= 3, `${parts(disk).length} parts`); assert.equal(lists(disk).length, 1);
  assert.deepEqual(files(here).map(bare).sort(), files(disk).map(bare).sort(), 'nothing is kept twice on this computer'); for (const [id, h] of all) assert.equal((await e('read', { id })).hash, h); await whole(t, dir, disk, all, 'the first time');
  // What went out stays as it is, and the numbers go on without a hole.
  const was = files(disk); for (const [k, v] of await fill(t, e, dir, 9, 100)) all.set(k, v); await e('sync'); for (const x of was) assert.ok(files(disk).includes(x)); assert.equal(lists(disk).length, 2); await whole(t, dir, disk, all, 'and then some more');
  await e.end(); const again = await start(t, here); await again('place', { kind: 'folder', dir: disk }); for (const [k, v] of await fill(t, again, dir, 2, 200)) all.set(k, v); assert.deepEqual((await again('sync')).errors, []); await whole(t, dir, disk, all, 'after a restart');
});

test('wherever it breaks off, every file is still there and no number is skipped', async (t) => {
  const dir = temp(t), here = join(dir, 'here'), disk = join(dir, 'disk'); mkdirSync(disk); const e = await start(t, here), all = await fill(t, e, dir, 12), before = join(dir, 'before'); cpSync(here, before, { recursive: true }); await e('place', { kind: 'folder', dir: disk }); await e('sync'); await e.end();
  const { obj } = vaultKeys(vk), seq = async (f) => JSON.parse(Buffer.from(await inflate(open(obj, bare(f), new Uint8Array(readFileSync(join(before, f))))))).seq; const old = []; for (const f of lists(before)) old.push([await seq(f), f]); old.sort((a, b) => b[0] - a[0]); const packs = parts(before);
  // The order in which things are written and taken away: the new parts, the new list, then the old lists from the newest on, then the old parts.
  for (const [what, l, p, n] of [['only new parts', 0, 0, 1], ['the new list too', 0, 0, 2], ['one old list went', 1, 0, 2], ['half of them went', 6, 0, 2], ['all lists went', 12, 0, 2], ['and some parts', 12, 5, 2]]) {
    const at = join(dir, what), cloud = join(dir, `${what} disk`); mkdirSync(cloud); cpSync(before, at, { recursive: true }); for (const f of files(here)) if (n === 2 || bare(f)[0] === 'p') cpSync(join(here, f), join(at, f), { recursive: true }); for (const [, f] of old.slice(0, l)) rmSync(join(at, f)); for (const f of packs.slice(0, p)) rmSync(join(at, f));
    const s = await start(t, at); await s('place', { kind: 'folder', dir: cloud }); const r = await s('sync'); assert.deepEqual([r.errors, r.holes, r.safe], [[], 0, true], what); const more = await fill(t, s, dir, 3, 300); await s('sync'); await s('tidy'); await s.end(); await whole(t, dir, cloud, new Map([...all, ...more]), what);
  }
});

test('a slow place does not hold up the other one', async (t) => {
  const dir = temp(t), q = await registryStandIn({ ...who, slow: 120 }), disk = join(dir, 'disk'); t.after(q.close); mkdirSync(disk); const e = await start(t, join(dir, 'here')), all = new Map(); for (let i = 0; i < 4; i++) for (const [k, v] of await fill(t, e, dir, 1, i, 9_000_000)) all.set(k, v);
  await e('place', { kind: 'quay', base: q.base, ...who, copies: 2 }); await e('place', { kind: 'folder', dir: disk, copies: 2 }); const r = await e('sync'); assert.deepEqual([r.errors, r.safe], [[], true]);
  const tags = [...q.tags.keys()].filter((x) => /^p[a-z2-7]{26}\./.test(x)); assert.ok(tags.length >= 4); assert.equal(parts(disk).length, tags.length); const when = parts(disk).map((f) => statSync(join(disk, f)).mtimeMs), list = Math.min(...lists(disk).map((f) => statSync(join(disk, f)).mtimeMs)); assert.ok(list - Math.max(...when) > Math.max(...when) - Math.min(...when), 'the folder waited for the other place'); await whole(t, dir, disk, all, 'both');
});

test('a place that fails stops its own line only, and the rest goes the next time', async (t) => {
  const dir = temp(t), q = await registryStandIn(who), disk = join(dir, 'disk'); t.after(q.close); mkdirSync(disk); const e = await start(t, join(dir, 'here')), all = await fill(t, e, dir, 5, 0, 9_000_000); await e('place', { kind: 'quay', base: q.base, ...who, copies: 2 }); await e('place', { kind: 'folder', dir: disk, copies: 2 });
  q.fail = (m) => (m === 'PUT' ? 500 : 0); const r = await e('sync'); assert.equal(r.errors.length, 1); assert.equal(r.safe, true); const n = parts(disk).length; assert.ok(n >= 5); await whole(t, dir, disk, all, 'the good one has it all'); q.fail = null; assert.deepEqual((await e('sync')).errors, []); assert.equal([...q.tags.keys()].filter((x) => /^p[a-z2-7]{26}\./.test(x)).length, n);
});
