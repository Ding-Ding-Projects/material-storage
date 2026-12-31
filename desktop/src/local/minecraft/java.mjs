// The Java a server needs. One that is on this computer is used when it is new enough. Otherwise
// Eclipse Temurin is fetched into the app's own folder and checked; nothing on the system changes.
import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import * as zip from './zip.mjs';
import { refuse } from './say.mjs';

const API = 'https://api.adoptium.net/v3/';
const HOSTS = /^(api\.adoptium\.net|github\.com|[a-z0-9-]+\.githubusercontent\.com)$/;
const LIMIT = 400 * 1024 * 1024;
const OS = { win32: 'windows', linux: 'linux', darwin: 'mac' };
const ARCH = { x64: 'x64', arm64: 'aarch64' };

export function versionOf(java) {
  return new Promise((done) => execFile(java.command, [...java.prefix, '-version'], { timeout: 15_000, windowsHide: true }, (error, out, err) => {
    const m = /version "(\d+)(?:\.(\d+))?/.exec(`${err}\n${out}`);
    done(error || !m ? null : Number(m[1] === '1' ? m[2] : m[1]));
  }));
}

/** Follows a redirect only to the publisher's own places. The sum says the rest. */
async function get(fetcher, address) {
  let url = new URL(address);
  for (let i = 0; i < 6; i++) {
    if (url.protocol !== 'https:' || !HOSTS.test(url.hostname)) refuse('The Java publisher points somewhere else, so nothing was fetched.', 'Java 發行商指去第二度，所以冇下載。');
    let res;
    try { res = await fetcher(url.href, { redirect: 'manual', headers: { 'user-agent': 'material-storage' }, signal: AbortSignal.timeout(20 * 60_000) }); }
    catch { refuse('The Java publisher could not be reached. Check the connection and try again.', '聯絡唔到 Java 發行商，睇下網絡再試。'); }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { url = new URL(res.headers.get('location'), url); continue; }
    if (!res.ok) refuse(`The Java publisher answered ${res.status}.`, `Java 發行商回咗 ${res.status}。`);
    return res;
  }
  return refuse('The Java publisher keeps sending us on.', 'Java 發行商不停轉走。');
}

async function runtime(folder) {
  const name = process.platform === 'win32' ? 'java.exe' : 'java';
  for (const e of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
    if (!e.isDirectory()) continue;
    for (const inner of [['bin'], ['Contents', 'Home', 'bin']]) {
      const path = join(folder, e.name, ...inner, name);
      if (await versionOf({ command: path, prefix: [] })) return { command: path, prefix: [] };
    }
  }
  return undefined;
}

/** Fetches the smallest long-supported Java that is at least `least` into `root`/<number>. */
export async function fetchJava(least, root, { fetcher = fetch, tell = () => {}, platform = process.platform, arch = process.arch } = {}) {
  if (!OS[platform] || !ARCH[arch]) refuse(`There is no Java to fetch for this computer. Install Java ${least} yourself.`, `冇啱呢部電腦嘅 Java 可以下載，請自己裝 Java ${least}。`);
  const known = await (await get(fetcher, `${API}info/available_releases`)).json();
  const major = [...known.available_lts_releases, known.most_recent_feature_release].filter((n) => n >= least).sort((a, b) => a - b)[0];
  if (!major) refuse(`The Java publisher has no Java ${least} yet.`, `Java 發行商未有 Java ${least}。`);
  const list = await (await get(fetcher, `${API}assets/latest/${major}/hotspot?architecture=${ARCH[arch]}&image_type=jre&os=${OS[platform]}&vendor=eclipse`)).json();
  const file = list[0]?.binary?.package;
  if (!file?.link || !/^[0-9a-f]{64}$/i.test(file.checksum ?? '') || !(file.size > 0 && file.size <= LIMIT)) refuse('The Java publisher described the file in a way this app will not take.', 'Java 發行商講個檔嘅方式，程式唔收。');
  const work = join(root, `.new-${randomBytes(5).toString('hex')}`);
  await mkdir(work, { recursive: true });
  try {
    const packed = join(work, platform === 'win32' ? 'java.zip' : 'java.tar.gz');
    const hash = createHash('sha256');
    let got = 0;
    await pipeline((await get(fetcher, file.link)).body, new Transform({ transform(chunk, _e, done) { got += chunk.length; hash.update(chunk); tell({ done: got, total: file.size, major }); done(got > file.size ? new Error('too long') : null, chunk); } }), createWriteStream(packed));
    if (got !== file.size || hash.digest('hex') !== file.checksum.toLowerCase()) refuse('The Java file is not the one that was published, so it was thrown away.', '個 Java 檔唔係發行商嗰個，所以掉咗。');
    const out = join(work, 'out');
    await mkdir(out);
    if (platform === 'win32') await zip.unpack(packed, await zip.entries(packed), out);
    else await new Promise((done, fail) => execFile('tar', ['-xzf', packed, '-C', out], (e) => (e ? fail(e) : done())));
    if (!(await runtime(out))) refuse('The fetched Java does not start on this computer.', '下載返嚟嘅 Java 喺呢部電腦開唔到。');
    const target = join(root, String(major));
    await rm(target, { recursive: true, force: true });
    await rename(out, target);
    await writeFile(join(target, 'about.txt'), `Eclipse Temurin ${file.name}\r\nFrom https://adoptium.net, sha256 ${file.checksum}\r\nLicence: GPL version 2 with the Classpath Exception\r\n`);
    return await runtime(target);
  } finally { await rm(work, { recursive: true, force: true }); }
}

/** Gives a Java of at least `least`: the computer's own, one fetched before, or a new one. */
export function createJava({ root, fixed, fetcher, tell } = {}) {
  let fetching;
  const own = async (least) => {
    for (const n of (await readdir(root()).catch(() => [])).filter((x) => /^\d+$/.test(x)).map(Number).sort((a, b) => a - b)) {
      if (n >= least) { const j = await runtime(join(root(), String(n))); if (j) return { ...j, version: n }; }
    }
    return undefined;
  };
  const system = { command: 'java', prefix: [] };
  return {
    /** What would be used now, without fetching anything. */
    async have(least = 0) {
      if (fixed) return { ...fixed, version: await versionOf(fixed) };
      const version = await versionOf(system);
      return version && version >= least ? { ...system, version } : (await own(least)) ?? { ...system, version };
    },
    async need(least = 21) {
      const now = await this.have(least);
      if (now.version && now.version >= least) return now;
      if (fixed) return refuse(`This version needs Java ${least}, and the chosen one is ${now.version ? `Java ${now.version}` : 'not Java'}.`, `呢個版本要 Java ${least}，而揀咗嗰個${now.version ? `係 Java ${now.version}` : '唔係 Java'}。`);
      // One download at a time. Whoever waited looks again, because the one before may have been another version.
      do {
        while (fetching) await fetching.catch(() => {});
        const waited = await own(least);
        if (waited) return waited;
      } while (fetching);
      fetching = fetchJava(least, root(), { fetcher, tell }).finally(() => { fetching = undefined; tell?.(null); });
      await fetching;
      return (await own(least)) ?? refuse(`Java ${least} could not be made ready.`, `準備唔到 Java ${least}。`);
    },
  };
}
