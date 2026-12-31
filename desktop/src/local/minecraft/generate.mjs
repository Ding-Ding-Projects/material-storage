// Makes a new world with every choice the version offers: a small data pack describes it, Mojang's
// server makes it in a folder of its own, and the finished world is copied out and checked.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { isAbsolute, join } from 'node:path';
import * as zip from './zip.mjs';
import { fingerprint } from './backup.mjs';
import { change } from './settings.mjs';
import { checkName } from './worlds.mjs';
import { DIMENSION } from './facts.mjs';
import { refuse } from './say.mjs';

const SPACE = 'materialstorage';
const PACK = 'material-storage-world';
const SIDE = 16; // forceload takes 256 chunks at most
export const MOST = 1000; // chunks along one side
const short = (id) => String(id).replace(/^minecraft:/, '');
const full = (id) => (String(id).includes(':') ? id : `minecraft:${id}`);
const OWN = String.raw`^\[[^\]]*\] \[[^\]]*\]:? ?(?:\[[^\]]*\])?:? ?(?:System chat: )?`;
const READY = new RegExp(`${OWN}Done \\(`), SAVED = new RegExp(`${OWN}Saved the game$`);
const MISSING = new RegExp(`${OWN}That position is not loaded`);
const THERE = new RegExp(`${OWN}(?:The target block is not a block entity|That position is out of this world|-?\\d+, -?\\d+, -?\\d+ has the following block data)`);

const wrong = (what, zh) => refuse(`${what} is not something this version has.`, `呢個版本冇${zh}。`);
const whole = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

/** The rectangles of at most 16 by 16 chunks that cover the area. */
export function batches({ x, z, width, depth }) {
  const out = [];
  for (let dz = 0; dz < depth; dz += SIDE) for (let dx = 0; dx < width; dx += SIDE) out.push({ x: x + dx, z: z + dz, width: Math.min(SIDE, width - dx), depth: Math.min(SIDE, depth - dz) });
  return out;
}

/** Checks every choice against what the version really has, and gives the files of the pack with the server settings and commands. */
export function design(f, w) {
  const preset = f.presets[w.preset] ? structuredClone(f.presets[w.preset]) : wrong('That world type', '呢種世界');
  const over = preset.dimensions['minecraft:overworld'] ?? wrong('That world type', '呢種世界');
  const files = {};
  const block = (b) => (f.blocks.includes(short(b)) ? full(b) : wrong(`The block ${b}`, `方塊 ${b}`));
  const biome = (b) => (f.biomes.includes(short(b)) ? full(b) : wrong(`The biome ${b}`, `生態域 ${b}`));
  const g = over.generator;
  if (g.type === 'minecraft:flat' && w.flat) {
    const layers = w.flat.layers ?? [];
    if (!layers.length || layers.some((l) => !whole(l.height, 1, 4064))) refuse('Every layer is at least one block thick, and there is at least one.', '最少要有一層，每層最少一格厚。');
    g.settings = { biome: biome(w.flat.biome), features: w.flat.features === true, lakes: w.flat.lakes === true, layers: layers.map((l) => ({ block: block(l.block), height: l.height })),
      structure_overrides: (w.flat.structures ?? []).map((s) => (f.structures.includes(s) ? full(s) : wrong(`The structure ${s}`, `建築 ${s}`))) };
  }
  if (g.biome_source?.type === 'minecraft:fixed' && w.biome) g.biome_source.biome = biome(w.biome);
  if (g.type === 'minecraft:noise' && w.noise && Object.keys(w.noise).length) {
    const base = typeof g.settings === 'string' ? f.noise[short(g.settings)] : g.settings;
    const next = structuredClone(base ?? wrong('That terrain', '呢種地形'));
    for (const [k, v] of Object.entries(w.noise)) {
      if (!(k in next)) wrong(`The terrain setting ${k}`, `地形設定 ${k}`);
      if (k === 'sea_level') { if (!whole(v, -2032, 4064)) refuse('The sea level is a whole number of blocks.', '海平面要係整數。'); next[k] = v; }
      else if (k === 'default_block' || k === 'default_fluid') { if (typeof next[k] === 'string') next[k] = block(v); else if (short(next[k].Name) !== short(v)) next[k] = { Name: block(v) }; }
      else if (['aquifers_enabled', 'ore_veins_enabled', 'disable_mob_generation'].includes(k)) next[k] = v === true;
      else wrong(`The terrain setting ${k}`, `地形設定 ${k}`);
    }
    if (['minecraft:water', 'minecraft:lava'].includes(next.default_fluid?.Name)) next.default_fluid.Properties ??= { level: '0' };
    files[`data/${SPACE}/worldgen/noise_settings/generated.json`] = next;
    g.settings = `${SPACE}:generated`;
  }
  if (w.dimension && Object.keys(w.dimension).length) {
    const next = structuredClone(typeof over.type === 'string' ? f.dimensions[short(over.type)] : over.type);
    for (const [k, v] of Object.entries(w.dimension)) {
      const rule = Object.hasOwn(DIMENSION, k) ? DIMENSION[k] : undefined;
      if (!rule || typeof next?.[k] !== rule.type) wrong(`The world rule ${k}`, `世界規則 ${k}`);
      if (typeof v !== rule.type || (rule.type === 'number' && !(v >= rule.min && v <= rule.max && (!rule.step || rule.step < 1 || v % rule.step === 0)))) refuse(`${k} is ${rule.min} to ${rule.max}${rule.step > 1 ? `, in steps of ${rule.step}` : ''}.`, `${k} 要喺 ${rule.min} 至 ${rule.max} 之間${rule.step > 1 ? `，每級 ${rule.step}` : ''}。`);
      next[k] = v;
    }
    if (next.logical_height > next.height) refuse('The height players can reach by portal cannot be more than the height of the world.', '傳送門去到嘅高度唔可以高過世界高度。');
    if (next.min_y + next.height > 2032) refuse('The world would end above 2032, which is the highest there is.', '世界頂唔可以高過 2032。');
    files[`data/${SPACE}/dimension_type/generated.json`] = next;
    over.type = `${SPACE}:generated`;
  }
  files[`data/${SPACE}/worldgen/world_preset/generated.json`] = preset;
  const p = f.pack;
  const format = typeof p === 'number' ? { pack_format: p } : typeof p?.data === 'number' ? { pack_format: p.data }
    : Number.isInteger(p?.data_major) ? { min_format: [p.data_major, p.data_minor ?? 0], max_format: [p.data_major, p.data_minor ?? 0] } : refuse('This version does not say how its data packs are numbered.', '呢個版本冇講資料包用咩編號。');
  files['pack.mcmeta'] = { pack: { ...format, description: 'How this world was made' } };

  const a = w.area ?? {};
  if (!whole(a.width, 1, MOST) || !whole(a.depth, 1, MOST) || !whole(a.x, -1_800_000, 1_800_000) || !whole(a.z, -1_800_000, 1_800_000)) refuse(`The area is 1 to ${MOST} chunks along each side.`, `範圍每邊 1 至 ${MOST} 個區塊。`);
  const commands = [];
  for (const [name, value] of Object.entries(w.rules ?? {})) {
    const rule = f.rules.find((r) => r.name === name);
    if (!rule || !/^[A-Za-z0-9_:.-]+$/.test(name)) wrong(`The game rule ${name}`, `遊戲規則 ${name}`);
    if (rule.type === 'boolean' ? typeof value !== 'boolean' : !(rule.type === 'number' && whole(value, rule.min ?? -2147483648, rule.max ?? 2147483647))) refuse(`That value does not suit ${name}.`, `${name} 唔收呢個值。`);
    commands.push(`gamerule ${name} ${value}`);
  }
  if (w.border) commands.push(`worldborder center ${(a.x + a.width / 2) * 16} ${(a.z + a.depth / 2) * 16}`, `worldborder set ${Math.max(a.width, a.depth) * 16}`);
  if (w.spawn) {
    if (![w.spawn.x, w.spawn.z].every((v) => whole(v, -29_999_984, 29_999_984)) || !whole(w.spawn.y, -2032, 2031)) refuse('The starting place is three whole numbers.', '出生點要三個整數。');
    commands.push(`setworldspawn ${w.spawn.x} ${w.spawn.y} ${w.spawn.z}`);
  }
  const properties = {
    'level-name': 'world', 'level-seed': String(w.seed ?? ''), 'level-type': `${SPACE}:generated`, 'generate-structures': String(w.structures !== false),
    difficulty: w.difficulty ?? 'normal', gamemode: w.gamemode ?? 'survival', hardcore: String(w.hardcore === true), 'spawn-protection': '0', 'server-ip': '127.0.0.1',
    // Nobody plays here: a slow batch is not a hang, and an empty server must not pause.
    'max-tick-time': '-1', 'pause-when-empty-seconds': '0', 'view-distance': '3', 'simulation-distance': '3', 'max-players': '1', 'enable-status': 'false',
  };
  const dimension = files[`data/${SPACE}/dimension_type/generated.json`] ?? (typeof over.type === 'string' ? f.dimensions[short(over.type)] : over.type);
  return { files, commands, properties: change('', properties), floor: dimension?.min_y ?? 0, area: { x: a.x, z: a.z, width: a.width, depth: a.depth } };
}

const freePort = () => new Promise((done, fail) => { const s = createServer(); s.once('error', fail); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });

/** Where the finished world goes, refused before any work when something is already there. */
export async function destination(to, name) {
  checkName(name);
  if (to?.kind === 'server') return { kind: 'server' };
  if ((to?.kind !== 'folder' && to?.kind !== 'zip') || typeof to.folder !== 'string' || !isAbsolute(to.folder)) refuse('Choose where the world goes.', '揀個世界放去邊。');
  if (!(await stat(to.folder).catch(() => null))?.isDirectory()) refuse('That folder is not there.', '搵唔到嗰個資料夾。');
  const path = join(to.folder, to.kind === 'zip' ? `${name}.zip` : name);
  if (existsSync(path)) refuse(`${path} is already there. Nothing is replaced: give the world another name.`, `${path} 已經有咗。唔會取代任何嘢，幫個世界改過個名啦。`);
  return { kind: to.kind, path };
}

/** Writes the world to its place and reads it back before saying it is there. */
export async function deliver(stage, name, to) {
  const world = join(stage, 'world');
  const part = `${to.path}.part`;
  await rm(part, { recursive: true, force: true });
  try {
    if (to.kind === 'zip') {
      const holder = join(stage, 'out');
      await mkdir(holder, { recursive: true });
      await rename(world, join(holder, name));
      const count = await zip.pack(holder, [name], part, (n) => n === 'session.lock');
      if ((await zip.check(part)) !== count) refuse('The ZIP did not read back the way it was written, so it was thrown away.', '讀返個 ZIP 出嚟對唔上，所以掉咗。');
    } else {
      await cp(world, part, { recursive: true, filter: (p) => !p.endsWith('session.lock') });
      if (JSON.stringify(await fingerprint(world)) !== JSON.stringify(await fingerprint(part))) refuse('The copy did not match the world, so it was thrown away.', '副本同個世界對唔上，所以掉咗。');
    }
    if (existsSync(to.path)) refuse(`${to.path} is already there now. Nothing was replaced.`, `${to.path} 而家已經有嘢，冇取代到。`);
    await rename(part, to.path);
  } catch (e) { await rm(part, { recursive: true, force: true }); throw e; }
}

/**
 * Runs the server in `stage` (which holds server.jar) until the whole area exists. `tell` hears how
 * far it is, and `signal` stops it: the server is asked to stop, and ended only if it does not.
 */
export async function make({ stage, plan, java, memoryMb, tell, signal, patience = 15 * 60_000, look = 400 }) {
  await rm(join(stage, 'world'), { recursive: true, force: true });
  for (const [name, value] of Object.entries(plan.files)) {
    const path = join(stage, 'world', 'datapacks', PACK, ...name.split('/'));
    await mkdir(join(path, '..'), { recursive: true });
    await writeFile(path, JSON.stringify(value, null, 1));
  }
  await writeFile(join(stage, 'server.properties'), change(plan.properties, { 'server-port': String(Math.max(1024, await freePort())) }));
  await writeFile(join(stage, 'eula.txt'), 'eula=true\n');
  if (signal.aborted) throw signal.reason;
  const child = spawn(java.command, [...java.prefix, `-Xmx${memoryMb}M`, '-jar', 'server.jar', 'nogui'], { cwd: stage, stdio: 'pipe', windowsHide: true });
  const lines = [];
  const waiting = [];
  let gone = false;
  const hear = () => { let rest = ''; return (chunk) => {
    const all = (rest + chunk).split(/\r?\n/);
    rest = all.pop().slice(-4000);
    for (const line of all) { lines.push(line.slice(0, 1000)); if (lines.length > 200) lines.shift(); for (const w of [...waiting]) w.hear(line); }
  }; };
  child.stdout.setEncoding('utf8').on('data', hear());
  child.stderr.setEncoding('utf8').on('data', hear());
  child.stdin.on('error', () => {});
  const ended = new Promise((done) => { child.once('error', (e) => { lines.push(e.message); done(-1); }); child.once('close', done); }).then((code) => { gone = true; for (const w of waiting.splice(0)) w.end(); return code; });
  const last = () => lines.filter((l) => /ERROR|FATAL|Exception|WARN/.test(l)).slice(0, 2).concat(lines.slice(-2)).join(' ').slice(0, 600);
  /** Hears lines until `done(line)` says so. */
  const until = (done, ms = patience) => new Promise((ok, fail) => {
    const off = () => { clearTimeout(timer); signal.removeEventListener('abort', stop); const i = waiting.indexOf(w); if (i >= 0) waiting.splice(i, 1); };
    const died = () => { off(); try { refuse(`The server ended before the world was ready. ${last()}`, `世界未整好伺服器就停咗。${last()}`); } catch (e) { fail(e); } };
    const w = { hear: (line) => { if (done(line)) { off(); ok(); } }, end: died };
    const timer = setTimeout(() => { off(); try { refuse('The server gave no answer for a long time, so it was stopped.', '伺服器好耐冇反應，所以停咗佢。'); } catch (e) { fail(e); } }, ms);
    const stop = () => { off(); fail(signal.reason); };
    if (gone) return died();
    if (signal.aborted) return stop();
    signal.addEventListener('abort', stop, { once: true });
    waiting.push(w);
  });
  const send = (command) => child.stdin.write(`${command}\n`);
  const total = plan.area.width * plan.area.depth;
  try {
    tell({ step: 'start', done: 0, total });
    await until((l) => READY.test(l));
    for (const c of plan.commands) send(c);
    let done = 0;
    for (const b of batches(plan.area)) {
      if (signal.aborted) throw signal.reason;
      send(`forceload add ${b.x * 16} ${b.z * 16} ${(b.x + b.width - 1) * 16} ${(b.z + b.depth - 1) * 16}`);
      let missing = [];
      for (let dz = 0; dz < b.depth; dz++) for (let dx = 0; dx < b.width; dx++) missing.push([b.x + dx, b.z + dz]);
      const size = missing.length;
      let moved = Date.now();
      while (missing.length) {
        await new Promise((d) => setTimeout(d, look));
        // The answers come back in the order the questions were asked.
        const answers = [];
        const heard = until((l) => { if (MISSING.test(l)) answers.push(false); else if (THERE.test(l)) answers.push(true); return answers.length === missing.length; });
        for (const [x, z] of missing) send(`data get block ${x * 16} ${plan.floor} ${z * 16}`);
        await heard;
        const next = missing.filter((_c, i) => !answers[i]);
        if (next.length < missing.length) moved = Date.now();
        else if (Date.now() - moved > patience) refuse('The world stopped growing, so it was stopped.', '個世界冇再生成落去，所以停咗。');
        missing = next;
        tell({ step: 'area', done: done + size - missing.length, total });
      }
      done += size;
      send('forceload remove all');
    }
    tell({ step: 'save', done: total, total });
    const saved = until((l) => SAVED.test(l));
    send('save-all flush');
    await saved;
  } finally {
    if (!gone) {
      send('stop');
      const timer = setTimeout(() => child.kill('SIGKILL'), 60_000);
      await ended;
      clearTimeout(timer);
    }
  }
  if (!existsSync(join(stage, 'world', 'level.dat'))) refuse('The server made no world.', '伺服器冇整到世界。');
}
