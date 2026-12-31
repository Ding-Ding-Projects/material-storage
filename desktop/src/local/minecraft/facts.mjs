// What one Minecraft version can put in a new world, read from Mojang's own server file: its world
// types, biomes, structures, blocks and game rules. Nothing here is a list kept in this app.
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import * as zip from './zip.mjs';
import { refuse } from './say.mjs';

const DATA = 'data/minecraft/';
const short = (id) => String(id).replace(/^minecraft:/, '');
const KINDS = { 'brigadier:bool': 'boolean', 'brigadier:integer': 'number', 'minecraft:bool': 'boolean', 'minecraft:integer': 'number' };
/** The game rules in the command tree. Versions from 2026 describe a value as `argument`, older ones as `parser`, and list each rule once more with minecraft: in front. */
export function rulesOf(tree) {
  return Object.entries(tree).filter(([name]) => !(name.startsWith('minecraft:') && Object.hasOwn(tree, short(name)))).map(([name, node]) => {
    const value = Object.values(node.children ?? {}).find((c) => c.type === 'argument');
    const about = value?.argument ?? value?.properties ?? {};
    const type = KINDS[value?.parser ?? value?.argument?.type] ?? 'unknown';
    return { name, type, ...(type === 'unknown' ? { node } : {}), min: about.min, max: about.max };
  }).sort((a, b) => a.name.localeCompare(b.name));
}
const SHAPE = 3; // raised when what is kept changes

const kept = (all, folder) => all.filter((e) => e.name.startsWith(`${DATA}${folder}/`) && e.name.endsWith('.json'));
const id = (e, folder) => e.name.slice(DATA.length + folder.length + 1, -'.json'.length);

/** Mojang's data generator prints the blocks and commands. It starts no server and needs no licence answer. */
function reports(java, folder) {
  return new Promise((done, fail) => {
    execFile(java.command, [...java.prefix, '-DbundlerMainClass=net.minecraft.data.Main', '-jar', 'server.jar', '--reports', '--output', 'reports'],
      { cwd: folder, timeout: 10 * 60_000, maxBuffer: 64 * 1024 * 1024, windowsHide: true },
      (error, _out, err) => (error ? fail(new Error(String(err || error.message).trim().split('\n').slice(-3).join(' ').slice(0, 400))) : done()));
  });
}

/** `folder` holds server.jar of that version. The answer is kept beside it. */
export async function facts(folder, java) {
  const saved = join(folder, 'facts.json');
  try { const old = JSON.parse(await readFile(saved, 'utf8')); if (old.shape === SHAPE) return old; } catch { /* read it from the server file */ }
  const outer = join(folder, 'server.jar');
  if (!existsSync(outer)) refuse('Download the server file first.', '要下載咗伺服器檔先。');
  const inside = (await zip.entries(outer, undefined, true)).find((e) => /^META-INF\/versions\/[^/]+\/[^/]+\.jar$/.test(e.name));
  if (!inside) refuse('This version is too old for these choices: they begin with Minecraft 1.19.3. Its world generation number and type are under Settings.', '呢個版本太舊，冇得咁樣揀，要 Minecraft 1.19.3 或以上。生成碼同種類喺「設定」改。');
  const work = join(folder, 'reading');
  await rm(work, { recursive: true, force: true });
  await mkdir(work, { recursive: true });
  try {
    const jar = join(work, 'inside.jar');
    await zip.unpack(outer, [{ ...inside, name: 'inside.jar' }], work);
    const all = await zip.entries(jar, undefined, true);
    const json = async (e) => JSON.parse((await zip.read(jar, e)).toString('utf8'));
    const whole = async (folderName) => Object.fromEntries(await Promise.all(kept(all, folderName).map(async (e) => [id(e, folderName), await json(e)])));
    const names = (folderName) => kept(all, folderName).map((e) => id(e, folderName)).sort();
    const presets = await whole('worldgen/world_preset');
    if (!presets.normal?.dimensions) refuse('This version is too old for these choices: they begin with Minecraft 1.19.3. Its world generation number and type are under Settings.', '呢個版本太舊，冇得咁樣揀，要 Minecraft 1.19.3 或以上。生成碼同種類喺「設定」改。');
    const about = await json(all.find((e) => e.name === 'version.json') ?? refuse('The server file does not say which version it is.', '伺服器檔冇講自己係邊個版本。'));
    await reports(java, folder);
    const report = async (name) => JSON.parse(await readFile(join(folder, 'reports', 'reports', `${name}.json`), 'utf8'));
    const rules = rulesOf((await report('commands')).children?.gamerule?.children ?? {});
    const blocks = Object.keys((await report('registries'))['minecraft:block']?.entries ?? {}).map(short).sort();
    if (!rules.length || !blocks.length) refuse('The server file did not list its blocks and game rules.', '伺服器檔冇列出方塊同遊戲規則。');
    const out = {
      shape: SHAPE, version: about.id ?? about.name, pack: about.pack_version ?? null,
      presets, flats: await whole('worldgen/flat_level_generator_preset'), noise: await whole('worldgen/noise_settings'), dimensions: await whole('dimension_type'),
      biomes: names('worldgen/biome'), structures: names('worldgen/structure_set'), blocks, rules,
    };
    await writeFile(`${saved}.tmp`, JSON.stringify(out));
    await rename(`${saved}.tmp`, saved);
    return out;
  } finally {
    await rm(work, { recursive: true, force: true });
    for (const left of ['reports', 'logs']) await rm(join(folder, left), { recursive: true, force: true }).catch(() => {});
  }
}

/** The part the page shows: ids, and the starting values of what can be changed. */
export function shown(f) {
  const over = f.presets.normal.dimensions['minecraft:overworld'];
  const noise = f.noise[short(over.generator.settings)] ?? {};
  const type = f.dimensions[short(over.type)] ?? {};
  return {
    version: f.version, presets: Object.keys(f.presets), biomes: f.biomes, structures: f.structures, blocks: f.blocks, rules: f.rules,
    flats: Object.fromEntries(Object.entries(f.flats).map(([name, p]) => [name, p.settings])),
    noise: Object.fromEntries(NOISE.filter((k) => k in noise).map((k) => [k, typeof (noise[k]?.Name ?? noise[k]) === 'string' ? short(noise[k].Name ?? noise[k]) : noise[k]]).filter(([, v]) => typeof v !== 'object')),
    dimension: Object.fromEntries(Object.keys(DIMENSION).filter((k) => typeof type[k] === DIMENSION[k].type).map((k) => [k, type[k]])),
    limits: DIMENSION,
  };
}

export const NOISE = ['sea_level', 'default_block', 'default_fluid', 'aquifers_enabled', 'ore_veins_enabled', 'disable_mob_generation'];
const yes = { type: 'boolean' };
const number = (min, max, step = 1) => ({ type: 'number', min, max, step });
export const DIMENSION = {
  min_y: number(-2032, 2016, 16), height: number(16, 4064, 16), logical_height: number(0, 4064), ambient_light: number(0, 1, 0.05), coordinate_scale: number(0.00001, 30000000, 0),
  monster_spawn_block_light_limit: number(0, 15), has_skylight: yes, has_ceiling: yes, natural: yes, ultrawarm: yes, bed_works: yes, respawn_anchor_works: yes, piglin_safe: yes, has_raids: yes,
};
