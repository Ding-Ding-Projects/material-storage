// Opens a file in another program: a copy in a private folder, and every save of it becomes a new version.
// The copies are open files, so they go when the app closes or locks.
import { chmod, mkdir, open, rm, stat } from 'node:fs/promises';
import { watch } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileSource, safeName } from '@material-storage/core/node';

const PIECE = 4 << 20;
export function createOutside({ vault, changed, temp, open: show, calm = 900 }) {
  const out = new Map();
  async function save(o) {
    const s = await stat(o.path).catch(() => null), v = vault(o.id); if (!s || !v || (s.mtimeMs === o.mtime && s.size === o.size) || !v.item(o.id)) return;
    o.mtime = s.mtimeMs; o.size = s.size; const f = await fileSource(o.path, s.size); try { await v.write(o.id, f, { mtime: s.mtimeMs }); changed(o.id); } finally { await f.close?.(); }
  }
  return {
    async open(id) {
      const v = vault(id), it = v?.item(id); if (!it || it.kind !== 'file') throw new Error('That is not there any more.');
      let o = out.get(id); if (!o || o.version !== it.version) {
        const dir = join(temp, randomBytes(9).toString('hex')), path = join(dir, safeName(it.name)); await mkdir(dir, { recursive: true, mode: 0o700 }); await chmod(temp, 0o700).catch(() => {});
        const f = await open(path, 'wx', 0o600); try { for (let a = 0; a < it.size; a += PIECE) await f.writeFile(await v.read(id, a, Math.min(PIECE, it.size - a), it.version)); } finally { await f.close(); }
        const s = await stat(path); o?.watcher.close(); o = { id, path, version: it.version, mtime: s.mtimeMs, size: s.size, line: Promise.resolve() }; let t;
        // Programs save in several steps, so a moment of calm comes first.
        o.watcher = watch(dir, () => { clearTimeout(t); t = setTimeout(() => { o.line = o.line.then(() => save(o)).then(() => { o.version = vault(id)?.item(id)?.version ?? o.version; }).catch(() => {}); }, calm); }); out.set(id, o);
      }
      await show(o.path); return {};
    },
    async close() { for (const o of out.values()) { o.watcher.close(); await o.line; await save(o).catch(() => {}); } out.clear(); await rm(temp, { recursive: true, force: true }).catch(() => {}); },
  };
}
