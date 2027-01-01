// Plays the public storage places for the tests of FilesKit, with all the ways they misbehave.
//   node stand-in.mjs make <folder>    makes the large examples: locked objects, and plan.json that says what lies where
//   node stand-in.mjs serve [folder]   answers on two ports of this computer, and says which in its first line
import { createCipheriv, createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { served } from '../../../../core/test/reader-vectors.mjs';
import { b64, concat, nameOf } from '../../../../core/src/bytes.js';
import { keyOf, seal } from '../../../../core/src/object.js';
import { hash } from '../../../../core/src/sodium.js';
import { deflate } from '../../../../core/src/squeeze.js';

const [what, folder] = process.argv.slice(2), here = new URL('.', import.meta.url), MIB = 1 << 20;

if (what === 'make') {
  // 80 different pieces in five objects are enough for 300 MiB without a repetition. 4 GiB go through them many times.
  const cs = 4 * MIB - 16384, each = 16, objKey = new Uint8Array(32).fill(5), idKey = new Uint8Array(32).fill(6), objects = [], pool = [];
  const noise = (n, i) => new Uint8Array(createCipheriv('aes-128-ctr', Buffer.alloc(16, 7), Buffer.alloc(16, i)).update(Buffer.alloc(n)));
  // Every fourth piece gets smaller when it is compressed.
  const pieceOf = async (n, i) => { const plain = noise(n, i); if (i % 4 === 3) for (let k = 0; k < n; k += 2) plain[k] = 0; const body = i % 4 === 3 ? await deflate(plain) : plain; return { plain, body, id: b64(hash(16, idKey, plain)), z: i % 4 === 3 ? 1 : 0 }; };
  const keep = (pieces) => {
    const name = `p${nameOf(new Uint8Array(16).fill(objects.length + 1))}`, bytes = seal(objKey, name, concat(...pieces.map((p) => p.body))); let off = 0;
    for (const p of pieces) { p.row = { id: p.id, plain: p.plain.length, copies: [{ object: objects.length, off, len: p.body.length, z: p.z }] }; off += p.body.length; delete p.body; }
    writeFileSync(join(folder, name), bytes); objects.push({ name, key: b64(keyOf(objKey, name)), size: bytes.length });
  };
  for (let o = 0; o < 5; o++) { const l = []; for (let i = 0; i < each; i++) l.push(await pieceOf(cs, o * each + i)); keep(l); pool.push(...l); }
  const files = [];
  for (const [name, size] of [['small.bin', 1000], ['300 MiB.bin', 300 * MIB], ['4 GiB.bin', 4096 * MIB]]) {
    const whole = Math.floor(size / cs), rest = await pieceOf(size % cs, 200 + files.length), h = createHash('sha256'), chunks = []; keep([rest]);
    for (let i = 0; i < whole; i++) { const p = pool[i % pool.length]; h.update(p.plain); chunks.push(p.row); }
    h.update(rest.plain); chunks.push(rest.row); files.push({ name, size, sha256: h.digest('hex'), chunks });
  }
  writeFileSync(join(folder, 'plan.json'), JSON.stringify({ idKey: b64(idKey), objects, files })); console.log(`Made ${objects.length} objects and ${files.length} files.`);
} else if (what === 'serve') {
  const small = served(JSON.parse(readFileSync(new URL('../../../../core/test/reader-vectors.json', here), 'utf8'))), digests = new Map([...small].map(([n, b]) => [createHash('sha256').update(b).digest('hex'), n]));
  let seen = []; const times = new Map(), ports = [], PIECE = 3 * MIB;
  const sizeOf = (name) => small.get(name)?.length ?? (folder && /^p[a-z2-7]{26}$/.test(name) && existsSync(join(folder, name)) ? statSync(join(folder, name)).size : undefined);
  const send = (res, name, from, to) => { if (small.has(name)) res.end(small.get(name).subarray(from, to)); else createReadStream(join(folder, name), { start: from, end: to - 1, highWaterMark: 1 << 18 }).on('error', () => res.destroy()).pipe(res); };
  const say = (res, status, headers = {}, body = '') => { res.writeHead(status, headers); res.end(body); };
  /** One object, with a range or whole, and in the way that the address names. */
  function give(req, res, name, way) {
    const size = sizeOf(name); if (!size) return say(res, 404);
    const r = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? ''), from = r ? Number(r[1]) : 0, to = r ? Math.min(size, Number(r[2]) + 1) : size;
    if (!r || way === 'whole') { res.writeHead(200, { 'content-length': size }); return send(res, name, 0, size); }
    if (from >= size) return say(res, 416, { 'content-range': `bytes */${size}` });
    const range = (a, b, all = size) => ({ 'content-length': b - a, 'content-range': `bytes ${a}-${b - 1}/${all}`, 'accept-ranges': 'bytes' });
    if (way === 'short') { const end = to - Math.min(10, to - from - 1); res.writeHead(206, range(from, end)); return send(res, name, from, end); }
    if (way === 'elsewhere') { const a = from ? from - 1 : 1; res.writeHead(206, range(a, a + to - from)); return send(res, name, a, a + to - from); }
    if (way === 'unnamed') { res.writeHead(206, { 'content-length': to - from }); return send(res, name, from, to); }
    if (way === 'cut') { res.writeHead(206, range(from, to)); res.write(small.get(name).subarray(from, from + Math.ceil((to - from) / 2)), () => setTimeout(() => res.destroy(), 30)); return undefined; }
    if (way === 'slow') { res.writeHead(206, range(from, to)); let at = from; const t = setInterval(() => { if (at + 2000 >= to || res.destroyed) { clearInterval(t); return; } res.write(small.get(name).subarray(at, at + 1000)); at += 1000; }, 20); return undefined; }
    res.writeHead(206, range(from, to)); return send(res, name, from, to);
  }
  const answer = (req, res) => {
    const u = new URL(req.url, `http://${req.headers.host}`), [, way, ...rest] = u.pathname.split('/'), name = rest.at(-1), other = `http://localhost:${ports[1]}`;
    if (way === 'seen') return say(res, 200, { 'content-type': 'application/json' }, JSON.stringify(seen));
    if (way === 'forget') { seen = []; times.clear(); return say(res, 200); }
    seen.push({ host: req.headers.host, method: req.method, path: u.pathname, range: req.headers.range ?? '', authorization: req.headers.authorization ?? '', cookie: req.headers.cookie ?? '' });
    const nth = (times.get(u.pathname) ?? 0) + 1; times.set(u.pathname, nth);
    switch (way) {
      case 'none': return say(res, 404, {}, 'Nothing here.');
      case 'busy': return nth === 1 ? say(res, 429, { 'retry-after': '7' }) : give(req, res, name);
      case 'full': return say(res, 429, { 'retry-after': '3600' });
      case 'broken': return nth < 3 ? say(res, 503) : give(req, res, name);
      case 'cut-once': return give(req, res, name, nth === 1 ? 'cut' : 'ok');
      case 'sign-in': return say(res, 401, { 'www-authenticate': 'Basic realm="files"' });
      case 'away': return say(res, 302, { location: `${other}/ok/${name}`, 'set-cookie': 'who=me; Path=/' });
      case 'round': return say(res, 302, { location: u.pathname });
      // Docker Hub: a pass that anybody gets, and bytes that lie at another host.
      case 'v2': { const n = digests.get(name.replace('sha256:', '')); if (req.headers.authorization !== 'Bearer for-anybody') return say(res, 401, { 'www-authenticate': `Bearer realm="http://${req.headers.host}/pass",service="stand-in"` }); return n ? say(res, 307, { location: `${other}/ok/${n}` }) : say(res, 404); }
      case 'pass': return u.searchParams.get('scope') === 'repository:sam/files:pull' && u.searchParams.get('service') === 'stand-in' ? say(res, 200, {}, JSON.stringify({ token: 'for-anybody', expires_in: 300 })) : say(res, 400);
      // Radicle: whole pieces of 3 MiB, and no ranges.
      case 'raw': { const i = Number(name), n = rest.at(-2), size = sizeOf(n), part = process.env.PIECE ? Number(process.env.PIECE) : PIECE, a = i * part, b = Math.min(size ?? 0, a + part); if (!(a < b)) return say(res, 404); res.writeHead(200, { 'content-length': b - a }); return send(res, n, a, b); }
      default: return give(req, res, name, way);
    }
  };
  for (const _ of [1, 2]) { const s = createServer(answer); await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); ports.push(s.address().port); }
  // "localhost" may mean the newer kind of address.
  await new Promise((ok) => { createServer(answer).once('error', ok).listen(ports[1], '::1', ok); });
  console.log(JSON.stringify({ port: ports[0], other: ports[1] }));
  // It ends with the program that started it.
  process.stdin.on('end', () => process.exit()).resume();
} else { console.error('make <folder> or serve [folder]'); process.exit(2); }
