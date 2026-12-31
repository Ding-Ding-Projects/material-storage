// Writes src/icons.js: only the icons and shapes the page uses, taken from design/icons.json.
import { readFileSync, writeFileSync } from 'node:fs';
const src = new URL('src/', import.meta.url), d = JSON.parse(readFileSync(new URL('../design/icons.json', import.meta.url), 'utf8'));
d.icons.phone ??= ['M280-40q-33 0-56.5-23.5T200-120v-720q0-33 23.5-56.5T280-920h400q33 0 56.5 23.5T760-840v720q0 33-23.5 56.5T680-40H280Zm0-120v40h400v-40H280Zm0-80h400v-480H280v480Zm0-560h400v-40H280v40Z'];
const read = (u) => { try { return readFileSync(u, 'utf8'); } catch { return ''; } };
const text = ['ui.js', 'page.mjs', 'strings.mjs', 'site.js', 'live.js', 'try.js', 'data.mjs', 'art.js', 'panels.js', 'meter.js', 'more-meter.js', 'looks.js', 'extra.js', 'guard.js', 'tabs.js'].map((f) => read(new URL(f, src))).join('\n') + read(new URL('boards.mjs', import.meta.url)) + read(new URL('guides.mjs', import.meta.url)) + read(new URL('guides/list.json', import.meta.url));
const used = Object.keys(d.icons).filter((k) => new RegExp(`['"]${k}['"]`).test(text));
const shapes = Object.fromEntries(['cookie', 'clover', 'sunny', 'flower', 'gem', 'puffy', 'circle', 'burst'].map((k) => [k, d.shapes[k].match(/-?\d+(?:\.\d+)?/g).map(Number)]));
for (const [k, v] of Object.entries(shapes)) if (v.length !== 240) throw new Error(`${k} has ${v.length / 2} points`);
writeFileSync(new URL('icons.js', src), `// Made by site/icons.mjs from design/icons.json. Material Symbols Rounded, Apache License 2.0.\nexport const ICONS = ${JSON.stringify(Object.fromEntries(used.map((k) => [k, [].concat(d.icons[k])[0]])))};\nexport const SHAPES = ${JSON.stringify(shapes)};\n`);
console.log(used.length + ' icons');
