// A file locked with a password, and cut into parts that can travel. Used on this computer and, as the very
// same file, on the runner. AES-256-GCM in pieces of 1 MiB: every piece is tied to its place and the last one
// to being the last, so a part that is changed, missing, doubled or in another order never opens.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

const MAGIC = Buffer.from('MHFSEAL1'), PIECE = 1024 * 1024, TAG = 16;
export const PART_BYTES = 1.5 * 1024 ** 3;
const keyFor = (password, salt) => { if (String(password).length < 32) throw new Error('password'); return Buffer.from(hkdfSync('sha256', String(password), salt, MAGIC, 32)); };
const nonce = (n, last) => { const b = Buffer.alloc(12); b.writeUInt32BE(Math.floor(n / 2 ** 32), 3); b.writeUInt32BE(n >>> 0, 7); b[11] = last ? 1 : 0; return b; };
const stopped = (signal) => { if (signal?.aborted) throw new Error('stopped'); };
/** Reads exactly `length` bytes, or fewer at the end. */
async function take(fh, at, length) { const b = Buffer.alloc(length); let got = 0; while (got < length) { const { bytesRead } = await fh.read(b, got, length - got, at + got); if (!bytesRead) break; got += bytesRead; } return b.subarray(0, got); }

export async function seal(from, to, password, { tell = () => {}, signal } = {}) {
  const src = await open(from, 'r'), out = await open(to, 'wx');
  try {
    const { size } = await src.stat(), salt = randomBytes(16), key = keyFor(password, salt), pieces = Math.max(1, Math.ceil(size / PIECE));
    await out.write(Buffer.concat([MAGIC, salt]));
    for (let n = 0; n < pieces; n++) {
      stopped(signal);
      const c = createCipheriv('aes-256-gcm', key, nonce(n, n === pieces - 1)), body = c.update(await take(src, n * PIECE, PIECE)); c.final();
      await out.write(Buffer.concat([body, c.getAuthTag()])); tell((n + 1) / pieces);
    }
  } catch (e) { await out.close().catch(() => {}); await rm(to, { force: true }); throw e; } finally { await src.close(); await out.close().catch(() => {}); }
}
export async function unseal(from, to, password, { tell = () => {}, signal } = {}) {
  const src = await open(from, 'r'), out = await open(to, 'wx');
  try {
    const { size } = await src.stat(), head = await take(src, 0, 24);
    if (head.length < 24 || !head.subarray(0, 8).equals(MAGIC) || size < 24 + TAG) throw new Error('sealed');
    const key = keyFor(password, head.subarray(8)), body = size - 24, pieces = Math.ceil(body / (PIECE + TAG));
    for (let n = 0; n < pieces; n++) {
      stopped(signal);
      const b = await take(src, 24 + n * (PIECE + TAG), PIECE + TAG), d = createDecipheriv('aes-256-gcm', key, nonce(n, n === pieces - 1)); if (b.length < TAG) throw new Error('sealed');
      d.setAuthTag(b.subarray(b.length - TAG)); let plain;
      try { plain = Buffer.concat([d.update(b.subarray(0, b.length - TAG)), d.final()]); } catch { throw new Error('sealed'); }
      await out.write(plain); tell((n + 1) / pieces);
    }
  } catch (e) { await out.close().catch(() => {}); await rm(to, { force: true }); throw e; } finally { await src.close(); await out.close().catch(() => {}); }
}
export async function sum(file, start, end) { const h = createHash('sha256'); for await (const c of createReadStream(file, { start, end })) h.update(c); return h.digest('hex'); }

const partName = (n) => `part-${String(n + 1).padStart(3, '0')}`;
/** Cuts a file into parts and says how large each is and what its sum is. */
export async function cut(file, folder, { part = PART_BYTES, signal } = {}) {
  const { size } = await stat(file), src = await open(file, 'r'), parts = [];
  try {
    for (let n = 0, at = 0; at < size; n++) {
      const name = partName(n), end = Math.min(size, at + part), out = await open(join(folder, name), 'wx'), h = createHash('sha256');
      try { for (let p = at; p < end; p += 8 * PIECE) { stopped(signal); const b = await take(src, p, Math.min(8 * PIECE, end - p)); h.update(b); await out.write(b); } } finally { await out.close(); }
      parts.push({ name, size: end - at, sum: h.digest('hex') }); at = end;
    }
  } finally { await src.close(); }
  return { size, parts };
}
/** Puts the parts together again, each only when it is the one the list names. */
export async function rejoin(list, folder, to, { signal } = {}) {
  if (!Array.isArray(list?.parts) || !list.parts.length || list.parts.length > 999 || list.parts.some((p, n) => p.name !== partName(n)) || list.parts.reduce((n, p) => n + p.size, 0) !== list.size) throw new Error('parts');
  const out = await open(to, 'wx');
  try {
    for (const p of list.parts) {
      const at = join(folder, p.name), info = await stat(at).catch(() => undefined); if (info?.size !== p.size || await sum(at) !== p.sum) throw new Error('parts');
      for await (const c of createReadStream(at, { highWaterMark: 8 * PIECE })) { stopped(signal); await out.write(c); }
    }
  } catch (e) { await out.close(); await rm(to, { force: true }); throw e; }
  await out.close();
}
