// Writes vectors.json: a small vault with fixed keys, for other programs that want to read the format.
// Names and salts in it are new each time. `node core/test/make-vectors.mjs reader` writes only reader-vectors.json.
import { writeFileSync } from 'node:fs';
import { readerVectors } from './reader-vectors.mjs';
if (process.argv[2] === 'reader') { writeFileSync(new URL('./reader-vectors.json', import.meta.url), JSON.stringify(await readerVectors(), null, 1) + '\n'); process.exit(); }
import { b64, makeRecord, newKdf, passwordKeys, recoveryKeys, memoryPlace, openVault, bytesSource, saltFor, newRecovery, publicCopy, ROOT, utf8 } from '../src/index.js';
const fixed = (n, from) => Uint8Array.from({ length: n }, (_, i) => (from + i * 7) & 255);
const vk = fixed(32, 1), email = 'Sam@Example.com', password = 'three small boats at noon', sheet = newRecovery(fixed(20, 9)), kdf = newKdf(saltFor(email), { ops: 2, mem: 64 * 1024 * 1024 });
const pk = passwordKeys(password, kdf), rk = recoveryKeys(sheet), vault = 'abcdefghijklmnopqrstuvwxyz';
const record = makeRecord({ vault, vk, kdf, passwordKey: pk.key, recoveryKey: rk.key, data: { places: [{ kind: 'github', user: 'sam', token: 'example' }], settings: { theme: 'dark' } } });
const p = memoryPlace('p'), v = await openVault({ vk, dev: 'vector', local: memoryPlace(), places: [p], copies: 1, now: () => 1798672000000 });
const dir = await v.folder(ROOT, 'Trips'), long = 'A line that repeats. '.repeat(200);
await v.add(dir, 'note.txt', bytesSource(utf8(long)), { mtime: 1798600000000 });
const id = await v.add(ROOT, 'numbers.bin', bytesSource(fixed(5000, 3)), { mtime: 1798600000000 });
await v.rename(id, 'numbers 2.bin'); await v.sync();
writeFileSync(new URL('./vectors.json', import.meta.url), JSON.stringify({
  note: 'An example vault with fixed keys. See docs/VAULT-FORMAT.md. Nothing here protects anything.',
  vk: b64(vk), email, password, recovery: sheet, proof: pk.proof, recoveryProof: rk.proof, record, publicRecord: publicCopy(record, vk),
  objects: Object.fromEntries([...p.m].map(([n, b]) => [n, Buffer.from(b).toString('base64')])),
  files: { 'Trips/note.txt': { text: long }, 'numbers 2.bin': { b64: b64(fixed(5000, 3)) } },
}, null, 1) + '\n');
