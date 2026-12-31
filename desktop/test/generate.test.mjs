import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createManager } from '../src/local/minecraft/manager.mjs';
import { batches, design } from '../src/local/minecraft/generate.mjs';
import { rulesOf } from '../src/local/minecraft/facts.mjs';
import * as zip from '../src/local/minecraft/zip.mjs';

const noise = { sea_level: 63, default_block: { Name: 'minecraft:stone' }, default_fluid: { Name: 'minecraft:water', Properties: { level: '0' } }, aquifers_enabled: true, ore_veins_enabled: true, disable_mob_generation: false };
const type = { min_y: -64, height: 384, logical_height: 384, ambient_light: 0, natural: true, has_skylight: true };
const preset = (generator) => ({ dimensions: { 'minecraft:overworld': { type: 'minecraft:overworld', generator } } });
const FILES = {
  'version.json': { id: '1.21.4', pack_version: { data: 61 } },
  'data/minecraft/worldgen/world_preset/normal.json': preset({ type: 'minecraft:noise', settings: 'minecraft:overworld', biome_source: { type: 'minecraft:multi_noise', preset: 'minecraft:overworld' } }),
  'data/minecraft/worldgen/world_preset/flat.json': preset({ type: 'minecraft:flat', settings: { biome: 'minecraft:plains', layers: [] } }),
  'data/minecraft/worldgen/world_preset/single_biome_surface.json': preset({ type: 'minecraft:noise', settings: 'minecraft:overworld', biome_source: { type: 'minecraft:fixed', biome: 'minecraft:plains' } }),
  'data/minecraft/worldgen/flat_level_generator_preset/classic_flat.json': { display: 'minecraft:grass', settings: { biome: 'minecraft:plains', layers: [{ block: 'minecraft:stone', height: 1 }] } },
  'data/minecraft/worldgen/noise_settings/overworld.json': noise,
  'data/minecraft/dimension_type/overworld.json': type,
  'data/minecraft/worldgen/biome/plains.json': {}, 'data/minecraft/worldgen/biome/desert.json': {},
  'data/minecraft/worldgen/structure_set/villages.json': {},
};
// Real server files have parts such as aux.class, a name Windows cannot hold, so that one is only ever inside the ZIP.
async function jar() {
  const dir = await mkdtemp(join(tmpdir(), 'mc-jar-'));
  try {
    for (const [name, value] of Object.entries(FILES)) { const path = join(dir, 'in', name); await mkdir(join(path, '..'), { recursive: true }); await writeFile(path, JSON.stringify(value)); }
    const flat = join(dir, 'flat'); await mkdir(join(flat, 'META-INF', 'versions', '1.21.4'), { recursive: true });
    const { execFileSync } = await import('node:child_process');
    execFileSync('python3', ['-I', '-c', 'import sys,zipfile,os\nz=zipfile.ZipFile(sys.argv[2],"w",zipfile.ZIP_DEFLATED)\nfor d,_,f in os.walk(sys.argv[1]):\n  for n in f: p=os.path.join(d,n); z.write(p,os.path.relpath(p,sys.argv[1]).replace(os.sep,"/"))\nz.writestr("aux.class","{}")\nz.close()', join(dir, 'in'), join(flat, 'META-INF', 'versions', '1.21.4', 'server-1.21.4.jar')]);
    await zip.pack(flat, ['META-INF'], join(dir, 'outer.jar'));
    return await readFile(join(dir, 'outer.jar'));
  } finally { await rm(dir, { recursive: true, force: true }); }
}
const JAR = await jar();
const sha1 = (b) => createHash('sha1').update(b).digest('hex');
const version = Buffer.from(JSON.stringify({ javaVersion: { majorVersion: 21 }, downloads: { server: { url: 'https://piston-data.mojang.com/server.jar', sha1: sha1(JAR), size: JAR.length } } }));
const manifest = JSON.stringify({ versions: [{ id: '1.21.4', type: 'release', url: 'https://piston-meta.mojang.com/v.json', sha1: sha1(version) }] });
const fetcher = async (url) => new Response(url.endsWith('manifest_v2.json') ? manifest : url.endsWith('v.json') ? version : JAR);
const java = { command: process.execPath, prefix: [fileURLToPath(new URL('./fake-java.mjs', import.meta.url))] };
const until = async (fn) => { for (let i = 0; i < 600; i++) { const v = await fn(); if (v) return v; await new Promise((d) => setTimeout(d, 25)); } return assert.fail('timed out'); };

test('no batch is larger than the server takes, and together they are the area', () => {
  const all = batches({ x: -50, z: -50, width: 100, depth: 100 });
  assert.equal(all.length, 49);
  assert.ok(all.every((b) => b.width * b.depth <= 256));
  assert.equal(all.reduce((n, b) => n + b.width * b.depth, 0), 10_000);
});

for (const age of ['', ', as version 26 says it']) test(`a world is made from the choices, brought to a folder, a ZIP or the server, and can be stopped${age}`, async (t) => {
  if (age) { process.env.FAKE_JAVA_NEW = '1'; t.after(() => { delete process.env.FAKE_JAVA_NEW; }); }
  const dir = await mkdtemp(join(tmpdir(), 'mc-gen-'));
  process.env.FAKE_JAVA_HEARD = join(dir, 'heard.txt');
  const m = createManager({ dir: join(dir, 'servers'), fetcher, java, look: 10 });
  const ask = async (op, more = {}) => { const r = await m.action({ op, ...more }); return r.ok ? JSON.parse(r.output) : r; };
  try {
    const { id } = await ask('mc-create', { name: 'Garden', version: '1.21.4', kind: 'paper' });
    const c = await ask('mc-new-world-choices', { id });
    assert.deepEqual([c.presets.sort(), c.biomes, c.structures, c.blocks, c.rules.map((r) => r.type)], [['flat', 'normal', 'single_biome_surface'], ['desert', 'plains'], ['villages'], ['dirt', 'stone', 'water'], ['boolean', 'number']]);
    assert.equal(c.noise.default_block, 'stone');
    assert.ok(!('piglin_safe' in c.dimension), 'only what this version has is offered');
    const world = (more) => ({ name: 'New one', preset: 'normal', seed: 'hello', area: { x: -10, z: -10, width: 20, depth: 20 }, to: { kind: 'folder', folder: dir }, rules: { randomTickSpeed: 5, doDaylightCycle: false }, border: true, spawn: { x: 1, y: 70, z: 2 }, ...more });
    assert.match((await ask('mc-new-world', { id, world: world() })).error, /licence/);
    await ask('mc-accept', { id, accept: true });
    const finish = async (w) => { assert.equal(await ask('mc-new-world', { id, world: w }), true); return until(async () => { const v = await ask('mc-new-world-view', { id }); return v.state !== 'working' && v; }); };
    const made = await finish(world({ noise: { sea_level: 40, default_block: 'dirt' } }));
    assert.equal(made.error, undefined);
    assert.equal(made.done, 400);
    assert.ok(existsSync(join(dir, 'New one', 'level.dat')));
    const pack = JSON.parse(await readFile(join(dir, 'New one', 'datapacks', 'material-storage-world', 'data', 'materialstorage', 'worldgen', 'noise_settings', 'generated.json'), 'utf8'));
    assert.deepEqual([pack.sea_level, pack.default_block], [40, { Name: 'minecraft:dirt' }]);
    const heard = await readFile(process.env.FAKE_JAVA_HEARD, 'utf8');
    for (const line of ['gamerule randomTickSpeed 5', 'gamerule doDaylightCycle false', 'worldborder center 0 0', 'worldborder set 320', 'setworldspawn 1 70 2']) assert.ok(heard.includes(`${line}\n`), line);
    assert.match((await ask('mc-new-world', { id, world: world() })).error, /already there/, 'nothing is replaced');
    assert.equal((await finish(world({ name: 'Z', to: { kind: 'zip', folder: dir } }))).state, 'done');
    assert.ok((await zip.entries(join(dir, 'Z.zip'))).some((e) => e.name === 'Z/level.dat'));
    assert.equal((await finish(world({ name: 'here', to: { kind: 'server' } }))).state, 'done');
    assert.deepEqual((await ask('mc-worlds', { id })).map((w) => w.name), ['here']);
    await ask('mc-new-world', { id, world: world({ name: 'Never', area: { x: 0, z: 0, width: 900, depth: 900 } }) });
    await until(async () => (await ask('mc-new-world-view', { id })).done > 0);
    await ask('mc-new-world-stop', { id });
    await until(async () => (await ask('mc-new-world-view', { id })).state === 'stopped');
    assert.ok(!existsSync(join(dir, 'Never')));
    assert.ok(!existsSync(join(dir, 'servers', id, 'making')));
  } finally { delete process.env.FAKE_JAVA_HEARD; await m.shutdown(); await rm(dir, { recursive: true, force: true }); }
});

test('what the version does not have, or would stop the server, is refused', async () => {
  const f = { pack: { data_major: 88, data_minor: 1 }, presets: { normal: FILES['data/minecraft/worldgen/world_preset/normal.json'], flat: FILES['data/minecraft/worldgen/world_preset/flat.json'] }, noise: { overworld: noise }, dimensions: { overworld: type }, biomes: ['plains'], structures: ['villages'], blocks: ['stone'], rules: [{ name: 'randomTickSpeed', type: 'number', min: 0 }] };
  const area = { x: 0, z: 0, width: 1, depth: 1 };
  const flat = { layers: [{ block: 'stone', height: 2 }], biome: 'plains', features: true, structures: ['villages'] };
  const good = design(f, { preset: 'flat', flat, area });
  assert.deepEqual(good.files['pack.mcmeta'].pack.min_format, [88, 1]);
  assert.deepEqual(good.files['data/materialstorage/worldgen/world_preset/generated.json'].dimensions['minecraft:overworld'].generator.settings.structure_overrides, ['minecraft:villages']);
  // Versions from 2026 write a fluid as its name alone.
  const plain = design({ ...f, blocks: ['stone', 'lava'], noise: { overworld: { ...noise, default_fluid: 'minecraft:water' } } }, { preset: 'normal', area, noise: { default_fluid: 'lava' } });
  assert.equal(plain.files['data/materialstorage/worldgen/noise_settings/generated.json'].default_fluid, 'minecraft:lava');
  for (const w of [{ preset: 'amplified' }, { preset: 'flat', flat: { ...flat, layers: [] } }, { preset: 'flat', flat: { ...flat, layers: [{ block: 'cheese', height: 1 }] } }, { dimension: { height: 100 } }, { dimension: { logical_height: 400 } }, { dimension: { piglin_safe: true } }, { rules: { randomTickSpeed: -1 } }, { rules: { nothing: true } }, { area: { ...area, width: 5000 } }, { noise: { sea_level: 1.5 } }]) {
    assert.throws(() => design(f, { preset: 'normal', area, ...w }), (e) => Boolean(e.zh), JSON.stringify(w));
  }
});

test('game rules are read from the command tree of old and new versions', () => {
  const argument = (type, more) => ({ type: 'literal', children: { value: { type: 'argument', argument: { type, ...more }, executable: true } } });
  assert.deepEqual(rulesOf({ advance_time: argument('minecraft:bool'), 'minecraft:advance_time': argument('minecraft:bool'), speed: argument('minecraft:integer', { min: 0 }), odd: argument('minecraft:colour') }).map((r) => [r.name, r.type, r.min]),
    [['advance_time', 'boolean', undefined], ['odd', 'unknown', undefined], ['speed', 'number', 0]]);
});
