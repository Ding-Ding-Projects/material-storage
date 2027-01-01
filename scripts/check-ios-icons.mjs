// The iPhone app carries only the symbols that the app names. This says which of them are missing from its font, so that no
// line of a menu is left without its sign. phone/ios/Look/fonts.py makes the font again.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)), have = JSON.parse(readFileSync(join(root, 'phone/ios/Look/Sources/Look/Resources/symbols.json'), 'utf8'));
const files = (dir, end) => readdirSync(join(root, dir), { recursive: true }).filter((f) => f.endsWith(end)).map((f) => join(root, dir, f)), missing = new Map();
const look = (f, re) => { for (const m of readFileSync(f, 'utf8').matchAll(re)) if (m[1] !== "sourcecode" && !have[m[1]] && !missing.has(m[1])) missing.set(m[1], f.slice(root.length)); };
for (const f of files('ui/src', '.ts')) look(f, /\b(?:groupIcon|icon)(?:: |\()'([a-z][a-z0-9_]+)'/g);
for (const f of files('phone/ios/Look/Sources', '.swift')) { look(f, /Symbol\("([a-z][a-z0-9_]+)"/g); look(f, /(?:round|square)\("([a-z][a-z0-9_]+)"/g); }
if (missing.size) { for (const [i, f] of missing) console.error(`${i} is not in the font of the iPhone app (${f}).`); process.exit(1); }
console.log(`Every symbol is there, ${Object.keys(have).length} in all.`);
