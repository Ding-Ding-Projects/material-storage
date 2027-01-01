// Puts the little restaurant into an image: node share/restaurant/build.mjs. It needs clang and lld. What comes out is kept in
// core/src/places/restaurant-image.js, so the apps need neither: two web servers of 3 KB, and the page that both share.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { ABOUT, html, NAME, SAYS } from './page.mjs';
const sha = (b) => `sha256:${createHash('sha256').update(b).digest('hex')}`, dir = mkdtempSync(join(tmpdir(), 'ms-table-')), source = new URL('./serve.c', import.meta.url).pathname, out = new URL('../../core/src/places/restaurant-image.js', import.meta.url);
function tar(name, body, mode) { const b = Buffer.alloc(512 + Math.ceil(body.length / 512) * 512 + 1024), oct = (n, l) => n.toString(8).padStart(l - 1, '0') + '\0'; b.write(name, 0); b.write(oct(mode, 8), 100); b.write(oct(0, 8), 108); b.write(oct(0, 8), 116); b.write(oct(body.length, 12), 124); b.write(oct(0, 12), 136); b.write('        ', 148); b.write('0', 156); b.write('ustar\x0000', 257); b.write(`${b.subarray(0, 512).reduce((a, x) => a + x, 0).toString(8).padStart(6, '0')}\0 `, 148); body.copy(b, 512); return b; }
const layer = (name, body, mode) => { const t = tar(name, body, mode), z = gzipSync(t, { level: 9 }); z[9] = 255; return { z, diff: sha(t), digest: sha(z) }; }, page = layer('index.html', Buffer.from(html()), 0o444), images = [];
for (const [architecture, a] of [['amd64', 'x86_64'], ['arm64', 'aarch64']]) {
  const exe = join(dir, a); execFileSync('clang', [`--target=${a}-linux-gnu`, '-Os', '-nostdlib', '-static', '-ffreestanding', '-fno-stack-protector', '-fno-builtin', '-fno-asynchronous-unwind-tables', '-fuse-ld=lld', '-Wl,--build-id=none', '-Wl,-z,noexecstack', '-Wl,-s', '-Wall', '-Werror', '-o', exe, source]);
  const serve = layer('serve', readFileSync(exe), 0o555), created = '2027-01-01T00:00:00Z', config = JSON.stringify({ created, architecture, os: 'linux', config: { User: '65534:65534', ExposedPorts: { '8080/tcp': {} }, Entrypoint: ['/serve'], WorkingDir: '/', StopSignal: 'SIGKILL', Labels: { 'org.opencontainers.image.title': NAME[0], 'org.opencontainers.image.description': `A made-up dim sum restaurant. Locked files are stored with this image. ${SAYS[0]}`, 'org.opencontainers.image.source': 'https://github.com/Ding-Ding-Projects/material-storage' } }, rootfs: { type: 'layers', diff_ids: [serve.diff, page.diff] }, history: [{ created, created_by: 'serve' }, { created, created_by: 'index.html' }] });
  const L = 'application/vnd.oci.image.layer.v1.tar+gzip', manifest = JSON.stringify({ schemaVersion: 2, mediaType: 'application/vnd.oci.image.manifest.v1+json', config: { mediaType: 'application/vnd.oci.image.config.v1+json', digest: sha(config), size: Buffer.byteLength(config) }, layers: [serve, page].map((x) => ({ mediaType: L, digest: x.digest, size: x.z.length })) });
  images.push({ architecture, serve: serve.z.toString('base64'), config, manifest });
}
writeFileSync(out, `// Made by share/restaurant/build.mjs from the page and the small web server beside it. Do not edit.\nconst un = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0)), page = un('${page.z.toString('base64')}');\nexport default {\n  about: ${JSON.stringify(ABOUT)},\n  images: [\n${images.map((x) => `    { architecture: '${x.architecture}', manifest: ${JSON.stringify(x.manifest)}, blobs: [un('${x.serve}'), page, ${JSON.stringify(x.config)}] },`).join('\n')}\n  ],\n};\n`);
console.log(`The restaurant: ${images.map((x) => `${x.architecture} ${Math.round(Buffer.from(x.serve, 'base64').length / 102.4) / 10} KB`).join(', ')}, the page ${Math.round(page.z.length / 1024)} KB`);
