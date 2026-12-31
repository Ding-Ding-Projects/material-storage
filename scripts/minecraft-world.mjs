// A real Minecraft world on a computer that is thrown away afterwards: made, started, saved, stopped and
// started again by the app's own code. Minecraft's licence is for a person to accept, so this only goes past it
// when the person who starts the check says so for this one run (MINECRAFT_LICENCE_ACCEPTED=yes). Without
// that it shows what the server says about the licence and ends there.
// Usage: node scripts/minecraft-world.mjs here|docker|far
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createManager } from '../desktop/src/local/minecraft/manager.mjs';
import { createJava } from '../desktop/src/local/minecraft/java.mjs';

if (!process.env.GITHUB_ACTIONS) { console.error('This only runs on a GitHub Actions computer.'); process.exit(1); }
const way = process.argv[2] ?? 'here', PORT = 25577, root = await mkdtemp(join(tmpdir(), 'mc-world-')), m = createManager({ dir: join(root, 'servers') });
const ask = async (op, more) => { const r = await m.action({ op, ...more }); if (!r.ok) throw new Error(`${op}: ${r.error}`); return JSON.parse(r.output || 'null'); };
const must = (ok, why) => { if (!ok) throw new Error(why); }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
async function step(name, fn) { const t = Date.now(); try { const more = await Promise.race([fn(), new Promise((_ok, no) => setTimeout(() => no(new Error('it took more than 15 minutes')), 900_000).unref())]); console.log(`ok   ${name}${more ? ` (${more})` : ''}, ${Math.round((Date.now() - t) / 1000)} s`); return true; } catch (e) { bad++; console.log(`FAIL ${name}: ${e.message}\n${await log().then((t) => t.split('\n').slice(-14).map((l) => `     ${l}`).join('\n'), () => '')}`); return false; } }
async function until(fn, seconds, why) { for (let i = 0; i < seconds * 2; i++) { const v = await fn(); if (v) return v; await wait(500); } throw new Error(typeof why === 'function' ? await why() : why); }

/** Asks the server the way the game's own list of servers does. */
const status = (port) => new Promise((ok, no) => {
  const num = (n) => { const b = []; do { let x = n & 127; n >>>= 7; if (n) x |= 128; b.push(x); } while (n); return Buffer.from(b); }, pack = (...p) => { const b = Buffer.concat(p); return Buffer.concat([num(b.length), b]); };
  const s = connect(port, '127.0.0.1', () => s.write(Buffer.concat([pack(num(0), num(767), num(9), Buffer.from('127.0.0.1'), Buffer.from([port >> 8, port & 255]), num(1)), pack(num(0))]))); let got = Buffer.alloc(0);
  s.setTimeout(8000, () => { s.destroy(); no(new Error('no answer')); }); s.on('error', no); s.on('close', () => no(new Error('it hung up')));
  s.on('data', (d) => { got = Buffer.concat([got, d]); const a = got.indexOf('{'); if (a < 0) return; try { const v = JSON.parse(got.subarray(a).toString('utf8')); s.destroy(); ok(v); } catch { /* the rest is on its way */ } });
});

const version = process.env.MINECRAFT_VERSION || (await ask('mc-versions')).find((v) => (v.type ?? 'release') === 'release').id;
const { id } = await ask('mc-create', { name: 'Tea garden', version, where: way === 'far' ? `far:${process.env.MS_TEST_DOCKER_HOST}` : way, port: PORT, memoryMb: 2048 }), files = join(root, 'servers', id, 'files');
const view = () => ask('mc-view', { id }), log = async () => (await view()).log.join('\n');
console.log(`Minecraft ${version}, ${way}`);
const got = await ask('mc-download', { id });
let why = ''; await ask('mc-start', { id }).catch((e) => { why = e.message; });
await step('the app does not start it before the licence is accepted', () => must(/licence/.test(why) && !existsSync(join(files, 'eula.txt')), why || 'it started'));
if (process.env.MINECRAFT_LICENCE_ACCEPTED !== 'yes') {
  const java = await createJava({ root: () => join(root, 'java'), fetcher: fetch }).need(got.java || 21);
  spawnSync(java.command, [...java.prefix, '-jar', join(files, 'server.jar'), 'nogui'], { cwd: root, timeout: 120_000 });
  console.log(`What the server itself says:\n${existsSync(join(root, 'eula.txt')) ? readFileSync(join(root, 'eula.txt'), 'utf8') : 'nothing'}`);
  console.log('Nobody accepted the licence for this run, so no world was started.'); await m.shutdown(); await rm(root, { recursive: true, force: true }).catch(() => {}); process.exit(bad ? 1 : 0);
}
await ask('mc-accept', { id, accept: true });
const begins = () => until(async () => { const v = await view(); if (v.state === 'stopped') throw new Error(`it ended: ${v.log.slice(-15).join(' / ')}`); return v.state === 'running'; }, 420, async () => `it did not become ready: ${(await log()).slice(-1500)}`);
const ends = () => until(async () => (await view()).state === 'stopped', 120, 'it did not stop');
const says = (re, seconds = 60) => until(async () => re.test(await log()), seconds, async () => `no line like ${re}: ${(await log()).slice(-800)}`);

const on = await step('a real world is made and the server is ready', async () => { await ask('mc-start', { id }); await begins(); return (await log()).match(/Done \([^)]*\)/)?.[0]; });
if (on) {
  await step('it answers like a server in the list of the game', async () => { const s = await until(() => status(PORT).catch(() => null), 30, 'it does not answer'); must(s.version?.name === version, JSON.stringify(s.version)); return `${s.version.name}, ${s.players.online} of ${s.players.max} players`; });
  await step('something is built in it and the world is saved', async () => { for (const c of ['forceload add 0 0', 'scoreboard objectives add kept dummy', 'scoreboard players set teapot kept 42']) await ask('mc-command', { id, command: c }); await wait(4000); await ask('mc-command', { id, command: 'setblock 0 150 0 minecraft:gold_block' }); await says(/Changed the block at 0, 150, 0/); await ask('mc-command', { id, command: 'save-all flush' }); await says(/Saved the game/); });
  await step('a backup is made while it runs', async () => { await ask('mc-backup', { id }); const b = await ask('mc-backups', { id }); must(b.length === 1, JSON.stringify(b)); return `${Math.round((b[0].size ?? 0) / 1e6)} MB`; });
  await step('it stops when asked, without a mistake', async () => { await ask('mc-stop', { id }); await ends(); const v = await view(); must(!v.crashed && !v.away, `crashed ${v.crashed}, away ${v.away}`); must(existsSync(join(files, 'world', 'level.dat')), 'the world is not here'); });
  await step('started again, what was built is still there', async () => { await ask('mc-start', { id }); await begins(); await ask('mc-command', { id, command: 'execute if block 0 150 0 minecraft:gold_block run say the gold is here' }); await says(/the gold is here/); await ask('mc-command', { id, command: 'scoreboard players get teapot kept' }); await says(/teapot has 42/); });
  await step('and it stops again', async () => { await ask('mc-stop', { id }); await ends(); must(!(await view()).crashed, 'it crashed'); });
  await step('the backup brings the same world back', async () => { const [b] = await ask('mc-backups', { id }); await writeFile(join(files, 'world', 'level.dat'), 'broken'); await ask('mc-restore', { id, backup: b.name }); must(readFileSync(join(files, 'world', 'level.dat')).length > 200, 'the world is still broken'); });
}
if (on && way === 'here') await step('the world generator makes one to order, and the server opens it', async () => {
  const c = await ask('mc-new-world-choices', { id });
  await ask('mc-new-world', { id, world: { name: 'Made to order', preset: 'normal', seed: 'har gow', area: { x: -8, z: -8, width: 16, depth: 16 }, to: { kind: 'server' }, noise: { sea_level: (c.noise.sea_level ?? 63) + 5 }, border: true, spawn: { x: 1, y: 120, z: 2 } } });
  const v = await until(async () => { const w = await ask('mc-new-world-view', { id }); return w.state !== 'working' && w; }, 600, 'it took too long'); must(v.state === 'done', v.error);
  await ask('mc-world-use', { id, name: 'Made to order' }); await ask('mc-start', { id }); await begins(); await ask('mc-command', { id, command: 'worldborder get' }); await says(/world border is currently 256/); await ask('mc-command', { id, command: 'seed' }); await says(/Seed: \[/); await ask('mc-stop', { id }); await ends(); return `${v.done} chunks`;
});
if (bad) console.log((await log()).slice(-4000));
await m.shutdown(); await rm(root, { recursive: true, force: true }).catch(() => {});
console.log(bad ? `${bad} things went wrong.` : 'Everything held.'); process.exit(bad ? 1 : 0);
