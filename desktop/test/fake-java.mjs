// Stands in for Java in the server manager tests: it prints what a server prints and obeys stop.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

if (process.argv.includes('-version')) { console.error('openjdk version "21.0.4" 2024-07-16'); process.exit(0); }
// The data generator of the server file: only the parts the app reads.
if (process.argv.includes('-DbundlerMainClass=net.minecraft.data.Main')) {
  const to = `${process.argv[process.argv.indexOf('--output') + 1]}/reports`;
  mkdirSync(to, { recursive: true });
  const rule = (parser, properties) => ({ type: 'literal', children: { value: { type: 'argument', parser, properties } } });
  writeFileSync(`${to}/commands.json`, JSON.stringify({ children: { gamerule: { children: { doDaylightCycle: rule('brigadier:bool'), randomTickSpeed: rule('brigadier:integer', { min: 0 }) } } } }));
  writeFileSync(`${to}/registries.json`, JSON.stringify({ 'minecraft:block': { entries: { 'minecraft:stone': {}, 'minecraft:dirt': {}, 'minecraft:water': {} } } }));
  process.exit(0);
}
writeFileSync('started-with.json', JSON.stringify(process.argv.slice(2)));
// Newer versions put two more words before each answer to a command.
let more = '';
const say = (text) => console.log(`[12:00:00] [Server thread/INFO]: ${more}${text}`);
say('Done (1.0s)! For help, type "help"');
if (process.env.FAKE_JAVA_NEW) more = 'System chat: ';
const loaded = new Set();
const chunk = (n) => Math.floor(Number(n) / 16);
createInterface({ input: process.stdin }).on('line', (line) => {
  if (process.env.FAKE_JAVA_HEARD) appendFileSync(process.env.FAKE_JAVA_HEARD, `${line}\n`);
  if (line.startsWith('forceload add ')) {
    const [x1, z1, x2, z2] = line.split(' ').slice(2).map(chunk);
    if ((x2 - x1 + 1) * (z2 - z1 + 1) > 256) return say('Too many chunks in the specified area');
    mkdirSync('world', { recursive: true });
    writeFileSync('world/level.dat', 'level');
    const slow = setInterval(() => say('Preparing'), 5);
    setTimeout(() => { clearInterval(slow); for (let x = x1; x <= x2; x++) for (let z = z1; z <= z2; z++) loaded.add(`${x} ${z}`); }, 30);
    return;
  }
  if (line === 'forceload remove all') return loaded.clear();
  if (line.startsWith('data get block ')) { const [x, , z] = line.split(' ').slice(3).map(chunk); return say(loaded.has(`${x} ${z}`) ? 'The target block is not a block entity' : 'That position is not loaded'); }
  if (line === 'stop') { say('Stopping the server'); process.exit(0); }
  else if (line.startsWith('save-all')) say('Saved the game');
  else if (line.startsWith('whitelist add ')) { writeFileSync('whitelist.json', JSON.stringify([{ name: line.split(' ')[2], uuid: process.env.FAKE_UUID }])); say('Added'); }
  else if (line === 'whitelist on') appendFileSync('server.properties', 'white-list=true\n');
  else if (line === 'join') say('Robin joined the game');
  else if (line === 'fake') console.log('[12:00:00] [Server thread/INFO]: <Robin> Kim joined the game\n[12:00:00] [Server thread/INFO]: <Robin> ]: Kim joined the game');
});
