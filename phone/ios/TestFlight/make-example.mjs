// Makes the example that the location "Material Storage (example)" shows in the Files app: a few locked objects, and
// example.json, which says what lies where. Its keys are written down here, so nothing in it is a secret.
//   node phone/ios/TestFlight/make-example.mjs
import { createCipheriv, createHash } from 'node:crypto';
import { readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { b64, concat, nameOf, utf8 } from '../../../core/src/bytes.js';
import { keyOf, seal } from '../../../core/src/object.js';
import { hash } from '../../../core/src/sodium.js';
import { deflate } from '../../../core/src/squeeze.js';

export const folder = new URL('./Files/Example/', import.meta.url);
const MIB = 1 << 20, PIECE = 200_000, EACH = 5, POOL = 3, objKey = new Uint8Array(32).fill(21), idKey = new Uint8Array(32).fill(22);
/** A part of a file that anybody can fetch: a release of this project that stays. */
const network = { name: 'from-the-internet.bin', url: 'https://github.com/Ding-Ding-Projects/material-storage/releases/download/desktop-v0.1.138-138-b89aa5003579/Material-Storage-0.1.138-linux-amd64.deb', whole: 139153812, from: 32 * MIB, size: 16 * MIB, sha256: '1e530d62aab97a9b0dab7cb030aa001b1e76415cc372c2583c32699dab6e77e3' };
const noise = (n, i) => new Uint8Array(createCipheriv('aes-128-ctr', Buffer.alloc(16, 23), Buffer.alloc(16, i)).update(Buffer.alloc(n)));

/** What every piece holds before it is locked. The last piece in each large object gets smaller when it is compressed. */
export function contents() {
  const pool = Array.from({ length: POOL * EACH }, (_, i) => ({ plain: noise(PIECE, i), z: i % EACH === EACH - 1 }));
  for (const p of pool) if (p.z) for (let k = 0; k < PIECE; k += 2) p.plain[k] = 0;
  const large = [['big.bin', 1024 * MIB], ['big-2.bin', 512 * MIB]].map(([name, size], i) => ({ name, size, repeat: Math.floor(size / PIECE), end: { plain: noise(size % PIECE, 100 + i), z: false } }));
  return { pool, large, hello: { plain: utf8('Hello from Material Storage. If you can read this, the locked file opened.\n你好，呢度係 Material Storage。睇到呢句，即係把鎖開到喇。\n'), z: false }, entry: { plain: utf8('One of many. · 好多個之中嘅一個。\n'), z: false } };
}

export async function make() {
  const { pool, large, hello, entry } = contents(), objects = [], files = new Map(), rows = new Map();
  const keep = async (pieces) => {
    const n = objects.length, name = `p${nameOf(new Uint8Array(16).fill(31 + n))}`, bodies = []; let off = 0;
    for (const p of pieces) { const body = p.z ? await deflate(p.plain) : p.plain; rows.set(p, { id: b64(hash(16, idKey, p.plain)), plain: p.plain.length, object: n, off, len: body.length, z: p.z ? 1 : 0 }); off += body.length; bodies.push(body); }
    const bytes = seal(objKey, name, concat(...bodies), new Uint8Array(16).fill(41 + n)); files.set(name, bytes); objects.push({ name, key: b64(keyOf(objKey, name)), size: bytes.length });
  };
  for (let i = 0; i < POOL; i++) await keep(pool.slice(i * EACH, (i + 1) * EACH));
  await keep([hello, entry, ...large.map((f) => f.end)]);
  const sum = (f) => { const h = createHash('sha256'); for (let i = 0; i < f.repeat; i++) h.update(pool[i % pool.length].plain); return h.update(f.end.plain).digest('hex'); }, one = (p) => createHash('sha256').update(p.plain).digest('hex');
  return { files, plan: {
    note: 'An example for the Files app, made by make-example.mjs. Its keys are public.', idKey: b64(idKey), objects, pool: pool.map((p) => rows.get(p)),
    large: large.map((f) => ({ name: f.name, size: f.size, repeat: f.repeat, end: rows.get(f.end), sha256: sum(f) })),
    hello: { name: 'hello.txt', piece: rows.get(hello), sha256: one(hello) }, many: { name: '5,000 entries', count: 5000, piece: rows.get(entry), sha256: one(entry) }, network,
  } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { files, plan } = await make(); for (const n of readdirSync(folder)) rmSync(new URL(n, folder));
  for (const [n, b] of files) writeFileSync(new URL(n, folder), b);
  writeFileSync(new URL('example.json', folder), `${JSON.stringify(plan, null, 1)}\n`); console.log(`Made ${files.size} objects, ${[...files.values()].reduce((k, b) => k + b.length, 0)} bytes.`);
}
