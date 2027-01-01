// What the app needs from a computer: a place for its own data, files coming in and files going out.
import { pinnedNode } from './pinned-node.js';
import { linesNode } from './lines-node.js';
import { createReadStream } from 'node:fs';
import { createRequire } from 'node:module';
import { lstat, mkdir, open, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { constants, createBrotliCompress, createZstdCompress } from 'node:zlib';
import { Readable } from 'node:stream';
import { folderPlace, replace, saveFile } from '../places/folder.js';
import { PlaceError } from '../places/memory.js';

/** The SSH part lies beside the code: in its own folder here, and next to the one file of the packaged app. */
const sshPack = async () => new Uint8Array(await readFile(new URL('./ssh.pack', import.meta.url)).catch(() => readFile(new URL('../ssh/ssh.pack', import.meta.url))));
/** A small notebook of the app itself, one file for each name. */
export function folderKv(dir) {
  const at = (k) => join(dir, `${encodeURIComponent(k).replace(/\*/g, '%2A')}.json`);
  return {
    async get(k) { try { return JSON.parse(await readFile(at(k), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return undefined; if (e instanceof SyntaxError) return undefined; throw e; } },
    set: (k, v) => saveFile(at(k), Buffer.from(JSON.stringify(v))),
    delete: (k) => rm(at(k), { force: true }),
    /** The names that begin with this. */
    async keys(start = '') { const l = await readdir(dir).catch((e) => { if (e.code === 'ENOENT') return []; throw e; }); return l.filter((n) => n.endsWith('.json')).map((n) => decodeURIComponent(n.slice(0, -5))).filter((k) => k.startsWith(start)); },
  };
}
export async function fileSource(path, size) { const f = await open(path, 'r'); return { size, async read(a, b) { const out = Buffer.allocUnsafe(b - a); let n = 0; while (n < out.length) { const { bytesRead } = await f.read(out, n, out.length - n, a + n); if (!bytesRead) break; n += bytesRead; } return new Uint8Array(out.buffer, out.byteOffset, n); }, close: () => f.close() }; }
const LEAVE = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini', '$RECYCLE.BIN', 'System Volume Information']);
/** Walks what a person picked. Links are left out, so nothing outside of it comes along. */
export async function look({ paths = [] }) {
  const found = [];
  const said = (e) => (e.code === 'ENOENT' ? 'It is not there any more.' : ['EACCES', 'EPERM', 'EBUSY'].includes(e.code) ? 'This computer does not let the app read it.' : e.message);
  const go = async (path, at) => { let s; try { s = await lstat(path); } catch (e) { found.push({ kind: 'file', path: [...at, basename(path)], size: 0, trouble: said(e) }); return; } if (s.isSymbolicLink() || LEAVE.has(basename(path))) return; const p = [...at, basename(path)]; if (s.isDirectory()) { found.push({ kind: 'folder', path: p, disk: path, mtime: s.mtimeMs }); let l; try { l = (await readdir(path)).sort(); } catch (e) { found.push({ kind: 'file', path: p, size: 0, trouble: said(e) }); return; } for (const n of l) await go(join(path, n), p); } else if (s.isFile()) found.push({ kind: 'file', path: p, disk: path, size: s.size, mtime: s.mtimeMs }); };
  for (const p of paths) await go(resolve(p), []);
  const files = found.filter((f) => f.kind === 'file');
  return { files: files.length, folders: found.length - files.length, bytes: files.reduce((n, f) => n + f.size, 0), title: paths.length === 1 ? basename(paths[0]) : `${files.length} files`, entries: (async function* () { for (const f of found) { if (f.kind === 'folder' || f.trouble) { yield f; continue; } let source; try { source = await fileSource(f.disk, (await stat(f.disk)).size); } catch (e) { yield { ...f, trouble: said(e) }; continue; } yield { ...f, source }; } })() };
}
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;
/** A name that Windows takes too. */
export const safeName = (n) => { let s = n.replace(/[<>:"|?*\\/\u0000-\u001f]/g, '_').replace(/[. ]+$/, '') || '_'; if (RESERVED.test(s)) s = `_${s}`; return s; };
/** Puts things into a folder and never writes over what is there. */
export async function folderTarget({ dir }, { name }) {
  await mkdir(dir, { recursive: true }); const root = resolve(dir), names = new Map(), made = []; let first;
  const there = (p) => lstat(p).then(() => true, () => false);
  async function free(p) { if (!(await there(p))) return p; const b = basename(p), dot = b.lastIndexOf('.'), a = dot > 0 ? b.slice(0, dot) : b, c = dot > 0 ? b.slice(dot) : ''; for (let i = 2; ; i++) { const q = join(dirname(p), `${a} (${i})${c}`); if (!(await there(q))) return q; } }
  /** Only the top name is made different; everything below follows it. */
  async function at(path) { const parts = path.map(safeName), top = parts[0]; if (!names.has(top)) { const p = await free(join(root, top)); names.set(top, basename(p)); made.push(p); first ??= p; } const p = join(root, names.get(top), ...parts.slice(1)); if (!p.startsWith(root + sep) && root !== sep) throw new Error('That name leads somewhere else.'); return p; }
  return {
    name,
    async folder(path) { await mkdir(await at(path), { recursive: true }); },
    async file(path, { mtime } = {}) {
      let p = await at(path); await mkdir(dirname(p), { recursive: true }); if (path.length > 1) p = await free(p); const t = `${p}.part`; let f;
      try { f = await open(t, 'w'); } catch (e) { throw e.code === 'ENOSPC' ? new Error('The disk is full.') : e; }
      return { async write(b) { try { await f.writeFile(b); } catch (e) { throw e.code === 'ENOSPC' ? new Error('The disk is full.') : e; } }, async close() { await f.close(); await replace(t, p); if (mtime) await utimes(p, new Date(), new Date(mtime)).catch(() => {}); }, async abort() { await f.close().catch(() => {}); await rm(t, { force: true }); } };
    },
    done: () => ({ path: first ?? root, dir: root }),
  };
}
const stream = (make) => (pieces, level) => { const z = make(level); Readable.from(pieces).on('error', (e) => z.destroy(e)).pipe(z); return z; };
export async function load(what) {
  if (what === '7z') { const { default: make } = await import('7z-wasm'); return make; }
  if (what === 'zstd') { if (!createZstdCompress) throw new Error('This version cannot make Zstandard files.'); return stream((l) => createZstdCompress({ params: { [constants.ZSTD_c_compressionLevel]: l ?? 6 } })); }
  if (what === 'brotli') return stream((l) => createBrotliCompress({ params: { [constants.BROTLI_PARAM_QUALITY]: Math.min(11, l ?? 6) } }));
  throw new Error('Unknown part.');
}
export async function tryFolder(dir) { const t = join(dir, `.try-${process.pid}`); try { await mkdir(dir, { recursive: true }); await writeFile(t, 'x'); await rm(t); } catch (e) { throw new PlaceError('That folder cannot be written to.', { cause: e }); } }

/** Everything for a computer, with its data in `dir`. */
/** The fast part of the Telegram library. In the packaged app it lies beside the program, otherwise in its own package. */
export async function telegramWasm() {
  const name = 'mtcute-simd.wasm', beside = new URL(`./${name}`, import.meta.url); let b; try { b = await readFile(beside); } catch { b = await readFile(createRequire(import.meta.url).resolve(`@mtcute/wasm/${name}`)); } return WebAssembly.compile(b);
}
export function nodePlatform({ dir, secret, name, kind = process.platform === 'win32' ? 'windows' : 'linux', config, ...more }) {
  const parts = (v) => join(dir, 'files', v);
  return {
    kv: folderKv(join(dir, 'app')), secret, name, kind, config, look, load, tryFolder, telegramWasm,
    parts: (v) => folderPlace(parts(v), 'here'), wipe: (v) => rm(parts(v), { recursive: true, force: true }), target: folderTarget,
    can: { folder: true, drive: !!more.drive, radicle: !!more.radicle && !more.radicle.lacks?.(), disk: true, web: true }, pinned: pinnedNode(), lines: linesNode(), ssh: async () => (await import('../ssh/engine.js')).sshEngine(sshPack), ...more,
    makePlace(p, o) { if (p.kind === 'folder') return p.device === o.device.id ? folderPlace(p.dir, p.id, { kept: true }) : null; return more.makePlace?.(p, o); },
  };
}
export { createReadStream };
