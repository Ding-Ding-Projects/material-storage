// A folder on a disk: the parts kept on this computer, and what a host keeps for each person.
import { mkdir, open, readFile, readdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { isName } from '../object.js';
import { PlaceError } from './memory.js';

/** Windows refuses to replace a file while a virus scanner or another reader still has it open, so that is tried again. */
export async function replace(from, to) { for (let i = 0; ; i++) try { return await rename(from, to); } catch (e) { if (i >= 9 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e; await new Promise((r) => setTimeout(r, 15 * 2 ** Math.min(i, 5))); } }
/** Written beside it first, so a power cut never leaves half a file under a real name. */
export async function saveFile(path, bytes) {
  await mkdir(dirname(path), { recursive: true });
  const t = `${path}.${Math.random().toString(36).slice(2)}.part`;
  try {
    const f = await open(t, 'wx', 0o600);
    try { await f.writeFile(bytes); await f.sync(); } finally { await f.close(); }
    await replace(t, path);
  } catch (e) { await rm(t, { force: true }); throw e.code === 'ENOSPC' ? new PlaceError('The disk is full.', { full: true }) : e; }
}

/** `kept`: the folder was there when it was connected. When it is not there now, its disk is out, and that is said instead of calling it empty. */
export function folderPlace(dir, id = 'folder', { kept = false } = {}) {
  const at = (n) => { if (!isName(n)) throw new PlaceError('That is not a name of ours.'); return join(dir, n.slice(1, 3), n); };
  const away = (e) => (e.code === 'ENOENT' ? new PlaceError('That folder is not there right now. Plug in its disk, or connect the folder again.', { again: true, code: 'unplugged', cause: e }) : new PlaceError('That folder cannot be read right now.', { again: true, cause: e }));
  return {
    id, kind: 'folder', dir,
    async list() {
      const out = new Map();
      for (const d of await readdir(dir, { withFileTypes: true }).catch((e) => { if (kept) throw away(e); return []; })) if (d.isDirectory() && d.name.length === 2) for (const n of await readdir(join(dir, d.name))) if (isName(n)) out.set(n, (await stat(join(dir, d.name, n))).size);
      return out;
    },
    put: (name, bytes) => saveFile(at(name), bytes),
    async get(name, from = 0, to = Infinity) {
      let f;
      try { f = await open(at(name), 'r'); } catch (e) { if (e.code !== 'ENOENT') throw e; if (kept) await stat(dir).catch((x) => { throw away(x); }); throw new PlaceError('This part is not there.', { missing: true }); }
      try {
        const end = Math.min(to, (await f.stat()).size), b = new Uint8Array(Math.max(0, end - from)); let n = 0;
        while (n < b.length) { const { bytesRead } = await f.read(b, n, b.length - n, from + n); if (!bytesRead) break; n += bytesRead; }
        return b.subarray(0, n);
      } finally { await f.close(); }
    },
    async remove(name) { await rm(at(name), { force: true }); return true; },
    async readRecord() { try { return JSON.parse(await readFile(join(dir, 'record.json'), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } },
    writeRecord: (r) => saveFile(join(dir, 'record.json'), Buffer.from(JSON.stringify(r))),
  };
}
