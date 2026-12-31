// Programs taken from their publisher's own releases on GitHub: only from GitHub's addresses, only
// when the file has a published sum, and only into the app's own folder.
import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { chmod, mkdir, readdir, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import * as zlib from 'node:zlib';

const HOSTS = /^(api\.github\.com|github\.com|[a-z0-9-]+\.githubusercontent\.com)$/;
const LIMIT = 6 * 1024 ** 3;

export async function get(who, fetcher, address, signal) {
  let url = new URL(address);
  for (let i = 0; i < 6; i++) {
    if (url.protocol !== 'https:' || !HOSTS.test(url.hostname)) throw new Error(`The publisher of ${who} points somewhere else, so nothing was fetched.`);
    let res;
    try { res = await fetcher(url.href, { redirect: 'manual', headers: { 'user-agent': 'material-storage' }, signal }); } catch (e) { if (signal?.aborted) throw e; throw new Error(`The publisher of ${who} could not be reached. Check the connection and try again.`); }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { url = new URL(res.headers.get('location'), url); continue; }
    if ((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0') {
      const at = Number(res.headers.get('x-ratelimit-reset')) * 1000, mins = Math.max(1, Math.ceil((at - Date.now()) / 60_000));
      throw new Error(`GitHub answers only so many questions an hour from one address, and yours is used up. Try again ${at > 0 ? `in ${mins} minute${mins === 1 ? '' : 's'}` : 'later'}.`);
    }
    if (!res.ok) throw new Error(`The publisher of ${who} answered ${res.status}.`);
    return res;
  }
  throw new Error(`The publisher of ${who} keeps sending us on.`);
}
const tar = (args) => new Promise((ok, no) => execFile(process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar', args, { windowsHide: true, maxBuffer: 1 << 24 }, (e, _o, err) => (e ? no(new Error(`The archive could not be unpacked. ${String(err).slice(0, 200)}`.trim())) : ok())));
const unzip = (from, to) => (process.platform === 'win32' ? tar(['-xf', from, '-C', to]) : new Promise((ok, no) => execFile('unzip', ['-q', from, '-d', to], (e, _o, err) => (e ? no(new Error(`The archive could not be unpacked. ${String(err).slice(0, 200)}`.trim())) : ok()))));

/** One file of a release with its published sum, or a refusal. */
export function asked(who, release, a) {
  const sum = /^sha256:([0-9a-f]{64})$/.exec(a?.digest ?? '')?.[1];
  if (!a || !sum || !(a.size > 0 && a.size < LIMIT)) throw new Error(`The publisher of ${who} described the file in a way this app does not take.`);
  return { version: String(release.tag_name).replace(/^v/, ''), name: a.name, size: a.size, url: a.browser_download_url, sum };
}
/** Finds a file by its name anywhere under a folder. */
export async function findIn(folder, name, depth = 4) {
  for (const e of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
    const p = join(folder, e.name);
    if (e.name === name && !e.isDirectory() && (await stat(p).catch(() => undefined))?.isFile()) return p;
    if (e.isDirectory() && depth > 0) { const f = await findIn(p, name, depth - 1); if (f) return f; }
  }
  return undefined;
}
/** Fetches files, checks each sum, unpacks them into one folder and puts it in place of the old one. */
export async function fetchProgram(root, files, { who, licence, source, find, checkArgs, fetcher = fetch, tell = () => {}, signal, platform = process.platform, bare, open = (u) => get(who, fetcher, u, signal) }) {
  const total = files.reduce((n, p) => n + p.size, 0), version = files[0].version;
  await mkdir(root, { recursive: true });
  const disk = await statfs(root).catch(() => undefined);
  if (disk && disk.bavail * disk.bsize < total * 3) throw new Error(`${who} needs about ${Math.ceil((total * 3) / 1024 ** 3)} GB free on this disk while it is unpacked.`);
  const work = join(root, `.new-${randomBytes(5).toString('hex')}`), out = join(work, 'out');
  await mkdir(out, { recursive: true });
  try {
    let before = 0;
    for (const p of files) {
      const packed = join(work, p.name), hash = createHash('sha256'); let got = 0;
      await pipeline((await open(p.url)).body, new Transform({ transform(c, _e, done) { got += c.length; hash.update(c); tell({ step: 'Downloading', done: before + got, total, version }); done(got > p.size ? new Error('The file is longer than published.') : null, c); } }), createWriteStream(packed), { signal });
      if (got !== p.size || hash.digest('hex') !== p.sum) throw new Error('The file is not the one that was published, so it was thrown away.');
      before += got; tell({ step: 'Unpacking', done: 0, total: 0, version });
      if (bare) { await rename(packed, join(out, bare)); continue; } // the file is the program itself
      if (p.name.endsWith('.zst')) {
        if (!zlib.createZstdDecompress) throw new Error('This version of the app cannot unpack the archive.');
        const plain = join(work, 'program.tar');
        await pipeline(createReadStream(packed), zlib.createZstdDecompress(), createWriteStream(plain), { signal });
        await tar(['-xf', plain, '-C', out]);
      } else if (p.name.endsWith('.zip')) await unzip(packed, out); else await tar(['-xf', packed, '-C', out]);
      await rm(packed, { force: true });
    }
    signal?.throwIfAborted();
    const next = join(root, 'now');
    await writeFile(join(out, 'about.txt'), `${who} ${version}\nFrom ${source}, sha256 ${files.map((p) => p.sum).join(' ')}\nLicence: ${licence}\n`);
    await rm(next, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    await rename(out, next);
    const own = await find(root, platform);
    if (!own) throw new Error(`The archive holds no ${who} for this computer.`);
    if (platform !== 'win32') await chmod(own, 0o755);
    if (checkArgs) await new Promise((ok, no) => execFile(own, checkArgs, { timeout: 30_000, windowsHide: true }, (e) => (e ? no(new Error(`The fetched ${who} does not start on this computer.`)) : ok())));
    return { command: own, version };
  } finally { await rm(work, { recursive: true, force: true }); }
}
