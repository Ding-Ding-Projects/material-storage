// Reads what several real Minecraft versions offer for a new world, from Mojang's own server files.
// No server is started, so no licence is accepted here.
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as catalogue from '../desktop/src/local/minecraft/catalogue.mjs';
import { facts, shown } from '../desktop/src/local/minecraft/facts.mjs';
import { createJava, fetchJava } from '../desktop/src/local/minecraft/java.mjs';
import { design } from '../desktop/src/local/minecraft/generate.mjs';

const newest = (await catalogue.versions()).find((v) => v.type === 'release').id;
const versions = process.argv.slice(2).length ? process.argv.slice(2) : [newest, '1.21.4', '1.20.1', '1.19.3'];
const root = await mkdtemp(join(tmpdir(), 'mc-check-'));
let bad = 0;
if (process.argv.includes('--java')) {
  // The Java the app fetches by itself, for real, on this kind of computer.
  for (const least of [8, 16, 21, 25]) {
    try { const j = await fetchJava(least, join(root, 'java')); console.log(`ok   asked for Java ${least}, got ${j.command.slice(root.length)}`); } catch (e) { bad++; console.log(`FAIL Java ${least}: ${e.message}`); }
  }
  await rm(root, { recursive: true, force: true });
  process.exit(bad ? 1 : 0);
}
const javas = createJava({ root: () => join(root, 'java'), fetcher: fetch });
await Promise.all(versions.map(async (version) => {
  try {
    const folder = join(root, version);
    await mkdir(folder);
    const { java } = await catalogue.download(version, join(folder, 'server.jar'));
    const f = await facts(folder, await javas.need(java));
    const c = shown(f);
    const area = { x: -50, z: -50, width: 100, depth: 100 };
    const noise = Object.fromEntries(Object.entries(c.noise).map(([k, v]) => [k, typeof v === 'number' ? v + 5 : v]));
    for (const preset of c.presets) {
      const flat = Object.values(c.flats)[0];
      design(f, { preset, area, noise, dimension: c.dimension, biome: 'desert', flat: { biome: flat.biome, layers: flat.layers, structures: c.structures.slice(0, 2) }, rules: Object.fromEntries(c.rules.filter((r) => r.type !== 'unknown').map((r) => [r.name, r.type === 'boolean' ? true : r.min ?? 1])) });
    }
    for (const [name, list] of Object.entries({ presets: c.presets, biomes: c.biomes, structures: c.structures, blocks: c.blocks, rules: c.rules, terrain: Object.keys(c.noise) })) if (!list.length) throw new Error(`no ${name}`);
    console.log(`ok   ${version} (Java ${java}): ${c.presets.length} world types, ${Object.keys(c.flats).length} flat ones, ${c.biomes.length} biomes, ${c.structures.length} structures, ${c.blocks.length} blocks, ${c.rules.length} rules such as ${c.rules.find((r) => r.type === 'number')?.name} from ${c.rules.find((r) => r.type === 'number')?.min} (${c.rules.filter((r) => r.type === 'unknown').length} of an unknown kind), terrain ${JSON.stringify(c.noise)}, world ${Object.keys(c.dimension).join(' ')}, pack ${JSON.stringify(f.pack)}`);
    const odd = f.rules.filter((r) => r.type === 'unknown');
    if (odd.length) { bad++; console.log(`FAIL ${version}: unknown rules, such as ${odd.slice(0, 4).map((r) => `${r.name} ${JSON.stringify(r.node).slice(0, 300)}`).join(' | ')}; fluid ${JSON.stringify(f.noise.overworld.default_fluid)}; terrain has ${Object.keys(f.noise.overworld).join(' ')}; world ${JSON.stringify(f.dimensions.overworld).slice(0, 1500)}`); }
  } catch (e) { bad++; console.log(`FAIL ${version}: ${e.message}`); }
}));
await rm(root, { recursive: true, force: true });
process.exit(bad ? 1 : 0);
