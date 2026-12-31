// Sticks the screens, the menu and what this copy is to the end of the program.
//   node pack.mjs in.exe out.exe setup|portable version files-folder=prefix ...
import { appendFileSync, copyFileSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
const [exe, out, kind, version, ...from] = process.argv.slice(2), files = {}; copyFileSync(exe, out); let at = statSync(out).size;
const list = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? list(join(d, e.name)).map((x) => `${e.name}/${x}`) : [e.name]));
const put = (name, body) => { const z = deflateSync(body, { level: 9 }), b = z.length < body.length ? z : body; files[name] = [at, b.length, body.length]; appendFileSync(out, b); at += b.length; };
for (const x of from) { const [dir, prefix] = x.split('='); for (const f of list(dir).sort()) put(prefix + f, readFileSync(join(dir, f))); }
const env = (n) => (process.env[n] ?? '').trim(), config = env('FIREBASE_PROJECT_ID') && env('FIREBASE_API_KEY') ? { firebase: { projectId: env('FIREBASE_PROJECT_ID'), apiKey: env('FIREBASE_API_KEY') } } : {};
const index = Buffer.from(JSON.stringify({ about: { kind, version, config }, files })), tail = Buffer.alloc(24); tail.writeBigUInt64LE(BigInt(at)); tail.writeBigUInt64LE(BigInt(index.length), 8); tail.write('MSDRIVE1', 16, 'latin1'); appendFileSync(out, Buffer.concat([index, tail])); console.log(`${out}: ${Object.keys(files).length} files, ${(statSync(out).size / 1e6).toFixed(1)} MB`);
