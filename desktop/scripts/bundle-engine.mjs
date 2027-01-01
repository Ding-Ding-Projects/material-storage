// Puts the helper process and all it is made of into one file, so the packaged app needs no node_modules folder.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { buildKeeper, buildLasting, buildPage, buildWatcher } from '../../share/build.mjs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const to = fileURLToPath(new URL('../app-engine/', import.meta.url)), here = createRequire(import.meta.url);
rmSync(to, { recursive: true, force: true }); mkdirSync(to, { recursive: true });
await build({
  entryPoints: [fileURLToPath(new URL('../src/engine.mjs', import.meta.url))], outfile: join(to, 'engine.mjs'), bundle: true, platform: 'node', format: 'esm', target: 'node22', legalComments: 'linked', logLevel: 'warning', external: ['electron'],
  banner: { js: "import { createRequire as __cr } from 'node:module'; import { fileURLToPath as __fu } from 'node:url'; import { dirname as __dn } from 'node:path'; const require = __cr(import.meta.url), __filename = __fu(import.meta.url), __dirname = __dn(__filename);" },
});
const seven = dirname(here.resolve('7z-wasm'));
copyFileSync(join(seven, '7zz.wasm'), join(to, '7zz.wasm')); copyFileSync(fileURLToPath(new URL('../../core/src/ssh/ssh.pack', import.meta.url)), join(to, 'ssh.pack')); copyFileSync(createRequire(new URL('../../core/package.json', import.meta.url)).resolve('@mtcute/wasm/mtcute-simd.wasm'), join(to, 'mtcute-simd.wasm'));
writeFileSync(join(to, 'share.html'), await buildPage()); writeFileSync(join(to, 'keeper.mjs'), await buildKeeper()); writeFileSync(join(to, 'watcher.mjs'), await buildWatcher()); writeFileSync(join(to, 'lasting.html'), await buildLasting());
console.log('The helper process is ready.');
