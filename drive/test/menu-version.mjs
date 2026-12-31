// The menu for Windows 11 has a version of its own, and a newer one makes Windows ask an administrator again.
// So it is raised when the menu changed, and only then. After a change: raise version.txt and run this with "note".
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const at = (f) => new URL(`../app/${f}`, import.meta.url), h = createHash('sha256'); for (const f of ['menu.cpp', 'menu.def', 'menu/AppxManifest.xml', 'menu/none.cpp']) h.update(readFileSync(at(f), 'utf8').replaceAll('\r\n', '\n')); h.update(readFileSync(at('logo.png')));
const version = readFileSync(at('menu/version.txt'), 'utf8').trim(), now = h.digest('hex'), known = JSON.parse(readFileSync(at('menu/versions.json'), 'utf8'));
if (!/^\d+\.\d+\.\d+\.\d+$/.test(version)) throw new Error('A version of a package has four numbers.');
if (process.argv[2] === 'note') { if (known[version] && known[version] !== now) throw new Error(`Version ${version} was another menu. Raise version.txt first.`); known[version] = now; writeFileSync(at('menu/versions.json'), JSON.stringify(known, null, 1) + '\n'); }
if (known[version] !== now) { console.log(`FAILED The menu is not what version ${version} was. Raise drive/app/menu/version.txt, then: node drive/test/menu-version.mjs note`); process.exit(1); }
console.log(`menu: good, version ${version}`);
