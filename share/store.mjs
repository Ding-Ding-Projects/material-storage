// Where parts of orders lie for a while, in a folder of their own, with a limit.
import { createReadStream, createWriteStream, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
export function folderStore(dir, most) {
  mkdirSync(dir, { recursive: true }); const at = (n) => join(dir, `${n}.bin`), all = new Map(), coming = new Map();
  for (const f of readdirSync(dir)) if (/^[sp][a-z2-7]{26}\.bin$/.test(f)) all.set(f.slice(0, -4), statSync(join(dir, f)).size); else rmSync(join(dir, f), { force: true, recursive: true });
  const used = () => [...all.values()].reduce((a, b) => a + b, 0) + [...coming.values()].reduce((a, c) => a + c.size, 0);
  return {
    most, used, has: (n) => all.has(n), names: () => [...all.keys()], partly: (n) => coming.get(n)?.got ?? 0, comes: (n) => coming.has(n), room: () => Math.max(0, most - used()),
    async put(n, stream, size) {
      const c = { size, got: 0 }, part = `${at(n)}.part`; coming.set(n, c);
      try {
        await pipeline(Readable.fromWeb ? (stream.getReader ? Readable.fromWeb(stream) : stream) : stream, new Transform({ transform(b, _e, ok) { c.got += b.length; ok(c.got > size ? new Error('That part is larger than it says.') : null, b); } }), createWriteStream(part));
        if (c.got !== size) throw new Error('Only a piece of that part came.'); renameSync(part, at(n)); all.set(n, size);
      } catch (e) { rmSync(part, { force: true }); throw e; } finally { coming.delete(n); }
    },
    read: (n, a, b) => createReadStream(at(n), { start: a, end: b - 1 }), drop: (n) => { all.delete(n); rmSync(at(n), { force: true }); }, clear: () => rmSync(dir, { recursive: true, force: true }),
  };
}
