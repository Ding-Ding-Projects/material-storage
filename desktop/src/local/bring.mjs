// Everything this app works with is brought by the app itself: a program that is missing is fetched
// from its maker when it is first needed, checked against the sum its maker published, and kept in
// the app's own folder. That folder stands last on the path, so a copy the person has comes first.
import { execFile, spawn } from 'node:child_process';
import { createWriteStream, existsSync, readdirSync, statSync } from 'node:fs';
import { mkdir, rm, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { asked, fetchProgram, get } from './published.mjs';
import { powershell } from './powershell.mjs';
import { dataDir } from './where.mjs';

const windows = process.platform === 'win32', exe = (n, p) => (p === 'win32' ? `${n}.exe` : n);
/** Programs published on GitHub: which file is for which computer, and what it is called inside. */
export const PROGRAMS = {
  gh: { name: 'GitHub CLI', licence: 'MIT', repo: 'cli/cli', files: { 'win32-x64': /_windows_amd64\.zip$/, 'win32-arm64': /_windows_arm64\.zip$/, 'linux-x64': /_linux_amd64\.tar\.gz$/, 'linux-arm64': /_linux_arm64\.tar\.gz$/ }, args: ['--version'] },
  git: { name: 'Git', licence: 'GPL-2.0', repo: 'git-for-windows/git', files: { 'win32-x64': /^MinGit-[\d.]+-64-bit\.zip$/, 'win32-arm64': /^MinGit-[\d.]+-arm64\.zip$/ }, inside: () => 'git.exe', args: ['--version'] },
  ffmpeg: { name: 'FFmpeg', licence: 'GPL-3.0', repo: 'BtbN/FFmpeg-Builds', files: { 'win32-x64': /^ffmpeg-master-latest-win64-gpl\.zip$/, 'win32-arm64': /^ffmpeg-master-latest-winarm64-gpl\.zip$/, 'linux-x64': /^ffmpeg-master-latest-linux64-gpl\.tar\.xz$/, 'linux-arm64': /^ffmpeg-master-latest-linuxarm64-gpl\.tar\.xz$/ }, args: ['-version'] },
  // One version that was tried with this app, so nothing has to be asked first.
  rclone: { name: 'rclone', licence: 'MIT', repo: 'rclone/rclone', files: { 'linux-x64': /amd64/, 'linux-arm64': /arm64/ }, args: ['version'], pinned: { version: '1.76.1', 'linux-x64': ['rclone-v1.76.1-linux-amd64.zip', 31742532, '76e009a1d5d9325eeec3f9e0f6140c48f7b06a8cc66cec4d8ce8f1024ffa6c31'], 'linux-arm64': ['rclone-v1.76.1-linux-arm64.zip', 28776577, '3eef4b7ed3f71f9d8c37ab63939caafb35f61441819bb91c53b4ce5c1181c698'] } },
  '7zz': { name: '7-Zip', licence: 'LGPL-2.1', repo: 'ip7z/7zip', files: { 'linux-x64': /^7z\d+-linux-x64\.tar\.xz$/, 'linux-arm64': /^7z\d+-linux-arm64\.tar\.xz$/ }, args: ['i'] },
  codium: { name: 'VSCodium', licence: 'MIT', repo: 'VSCodium/vscodium', files: { 'win32-x64': /^VSCodium-win32-x64-[\d.]+\.zip$/, 'win32-arm64': /^VSCodium-win32-arm64-[\d.]+\.zip$/, 'linux-x64': /^VSCodium-linux-x64-[\d.]+\.tar\.gz$/, 'linux-arm64': /^VSCodium-linux-arm64-[\d.]+\.tar\.gz$/ }, inside: (p) => (p === 'win32' ? 'VSCodium.exe' : 'codium') },
};
const NODE = { name: 'Node.js', licence: 'MIT', base: 'https://nodejs.org/dist/', files: { 'win32-x64': 'win-x64.zip', 'win32-arm64': 'win-arm64.zip', 'linux-x64': 'linux-x64.tar.xz', 'linux-arm64': 'linux-arm64.tar.xz' } };
const DOCKER = { 'win32-x64': 'https://desktop.docker.com/win/main/amd64/Docker%20Desktop%20Installer.exe', 'win32-arm64': 'https://desktop.docker.com/win/main/arm64/Docker%20Desktop%20Installer.exe' };

/** Where a program is, looked for the way the system would, without starting anything. */
export function onPath(name, { env = process.env, platform = process.platform } = {}) {
  const ends = platform === 'win32' ? ['.exe', '.cmd', '.bat', '.com'] : [''], path = Object.entries(env).find(([k]) => k.toUpperCase() === 'PATH')?.[1] ?? '';
  for (const d of path.split(delimiter)) if (isAbsolute(d)) for (const e of ends) { const p = join(d, name + e); try { if (statSync(p).isFile()) return p; } catch { /* not here */ } }
  return undefined;
}
const seek = (dir, name, depth = 5) => { let l; try { l = readdirSync(dir, { withFileTypes: true }); } catch { return undefined; } if (l.some((e) => e.name === name && !e.isDirectory())) return join(dir, name); for (const e of l) if (e.isDirectory() && depth) { const p = seek(join(dir, e.name), name, depth - 1); if (p) return p; } return undefined; };

export function createBring({ root = () => join(dataDir(), 'programs'), fetcher = fetch, env = process.env, platform = process.platform, arch = process.arch, home = homedir(), ask = powershell, run = execFile, start = spawn, wait = (ms) => new Promise((r) => setTimeout(r, ms)), check = true } = {}) {
  const kind = `${platform}-${arch}`, going = new Map(), watchers = new Set(), notes = new Map();
  const change = () => { const l = [...notes].map(([id, n]) => ({ id, ...n })); for (const w of watchers) w(l); };
  const addPath = (dir) => { const k = Object.keys(env).find((x) => x.toUpperCase() === 'PATH') ?? 'PATH', l = (env[k] ?? '').split(delimiter); if (dir && !l.includes(dir)) env[k] = [...l.filter(Boolean), dir].join(delimiter); };
  const inside = (id) => (id === 'node' ? exe('node', platform) : PROGRAMS[id].inside?.(platform) ?? exe(id, platform));
  // Git for Windows keeps the one to call in cmd, beside others that need more around them.
  const mine = (id) => { const now = join(root(), id, 'now'); if (id === 'codium' && platform !== 'win32') { const p = join(now, 'bin', 'codium'); return existsSync(p) ? p : undefined; } if (id === 'git') { const p = join(now, 'cmd', 'git.exe'); return existsSync(p) ? p : undefined; } return seek(now, inside(id)); };
  /** What was fetched before is found again, also by the parts of the app that only know a name. */
  function ready() { for (const id of [...Object.keys(PROGRAMS), 'node']) { const p = mine(id); if (p) addPath(dirname(p)); } addPath(join(home, '.local', 'bin')); }

  async function fromGitHub(id, tell) {
    const p = PROGRAMS[id], re = p.files[kind]; if (!re) throw new Error(`${p.name} is not published for this computer in a form this app can fetch.`);
    const pin = p.pinned?.[kind], took = pin && { version: p.pinned.version, name: pin[0], size: pin[1], sum: pin[2], url: `https://github.com/${p.repo}/releases/download/v${p.pinned.version}/${pin[0]}` };
    const r = took ? null : await (await get(p.name, fetcher, `https://api.github.com/repos/${p.repo}/releases/latest`, AbortSignal.timeout(30_000))).json();
    return fetchProgram(join(root(), id), [took || asked(p.name, r, r.assets?.find((a) => re.test(a.name)))], { who: p.name, licence: p.licence, source: `https://github.com/${p.repo}`, fetcher, tell, platform, bare: p.bare ? inside(id) : undefined, find: async () => mine(id), checkArgs: check ? p.args : undefined });
  }
  const plain = async (who, url, hosts) => { let u = new URL(url); for (let i = 0; i < 6; i++) { if (u.protocol !== 'https:' || !hosts.test(u.hostname)) break; let r; try { r = await fetcher(u.href, { redirect: 'manual', headers: { 'user-agent': 'material-storage' } }); } catch { throw new Error(`The publisher of ${who} could not be reached. Check the connection and try again.`); } if (r.status >= 300 && r.status < 400) { u = new URL(r.headers.get('location'), u); continue; } if (!r.ok) throw new Error(`The publisher of ${who} answered ${r.status}.`); return r; } throw new Error(`The publisher of ${who} points somewhere else, so nothing was fetched.`); };
  async function fromNode(tell) {
    const end = NODE.files[kind]; if (!end) throw new Error('Node.js is not published for this computer in a form this app can fetch.');
    const hosts = /^nodejs\.org$/, v = (await (await plain(NODE.name, `${NODE.base}index.json`, hosts)).json()).find((x) => x.lts)?.version; if (!/^v\d+\.\d+\.\d+$/.test(v ?? '')) throw new Error('The list of Node.js versions could not be read.');
    const name = `node-${v}-${end}`, sums = await (await plain(NODE.name, `${NODE.base}${v}/SHASUMS256.txt`, hosts)).text(), sum = sums.split('\n').map((l) => l.trim().split(/\s+/)).find((l) => l[1] === name)?.[0];
    if (!/^[0-9a-f]{64}$/.test(sum ?? '')) throw new Error('The sum of that Node.js file could not be read.');
    const head = await plain(NODE.name, `${NODE.base}${v}/${name}`, hosts), size = Number(head.headers.get('content-length')); await head.body?.cancel?.(); if (!(size > 0)) throw new Error('The size of that Node.js file could not be read.');
    return fetchProgram(join(root(), 'node'), [{ version: v.slice(1), name, size, sum, url: `${NODE.base}${v}/${name}` }], { who: NODE.name, licence: NODE.licence, source: NODE.base, fetcher, tell, platform, open: (u) => plain(NODE.name, u, hosts), find: async () => mine('node'), checkArgs: check ? ['--version'] : undefined });
  }
  /** Claude Code comes with its maker's own installer, which puts it in the person's folder and keeps it new. */
  async function claude(tell) {
    tell({ step: 'Installing' });
    if (platform === 'win32') await ask('irm https://claude.ai/install.ps1 | iex', { timeout: 900_000 }).catch((e) => { throw new Error(`Claude Code could not be installed. ${e.message.split('\n')[0].slice(0, 300)}`); });
    else await new Promise((ok, no) => run('bash', ['-c', 'set -o pipefail; curl -fsSL https://claude.ai/install.sh | bash'], { timeout: 900_000 }, (e, _o, err) => (e ? no(new Error(`Claude Code could not be installed. ${String(err || e.message).trim().split('\n').pop().slice(0, 300)}`)) : ok())));
  }
  const engine = () => new Promise((ok) => run('docker', ['version', '--format', '{{.Server.Version}}'], { timeout: 20_000, windowsHide: true, env }, (e, out) => ok(e ? (e.code === 'ENOENT' ? 'missing' : 'stopped') : String(out).trim() ? 'running' : 'stopped')));
  const desktops = () => [join(env.LOCALAPPDATA ?? '', 'Programs', 'DockerDesktop'), join(env.ProgramFiles ?? 'C:\\Program Files', 'Docker', 'Docker')].map((d) => join(d, 'Docker Desktop.exe'));
  /** Docker Desktop is fetched, installed for this person alone, opened, and waited for. Its terms are the person's to accept in its own window. */
  async function docker(tell, limit = 20 * 60_000) {
    if (await engine() === 'running') return;
    if (platform !== 'win32') { if (await engine() === 'missing') throw new Error('Docker needs the password of this computer to be installed. Install Docker Engine from docs.docker.com, then try again.'); throw new Error('Docker is not running. Start it, then try again.'); }
    let program = desktops().find((p) => existsSync(p));
    if (!program) {
      const url = DOCKER[kind], file = join(root(), 'docker', 'setup.exe'); if (!url) throw new Error('Docker is not published for this computer.');
      try {
        await mkdir(dirname(file), { recursive: true }); const r = await plain('Docker', url, /(^|\.)docker\.com$/), total = Number(r.headers.get('content-length')) || 0; let done = 0;
        await pipeline(r.body, new Transform({ transform(c, _e, next) { done += c.length; tell({ step: 'Downloading', done, total }); next(null, c); } }), createWriteStream(file)); if (total && (await stat(file)).size !== total) throw new Error('The download ended early. Try again.');
        const s = await ask(`$s = Get-AuthenticodeSignature -LiteralPath '${file.replaceAll("'", "''")}'; "$($s.Status)|$($s.SignerCertificate.Subject)"`, { timeout: 300_000 }); if (!/^Valid\|.*O="?Docker/i.test(s)) throw new Error('The file is not signed by Docker, so it was not opened.');
        tell({ step: 'Installing', done: 0, total: 0 }); await new Promise((ok, no) => run(file, ['install', '--user', '--quiet'], { timeout: 30 * 60_000, windowsHide: true }, (e) => (e ? no(new Error(`Docker could not be installed (${e.code ?? e.message}).`)) : ok())));
      } finally { await rm(file, { force: true }).catch(() => {}); }
      program = desktops().find((p) => existsSync(p)); if (!program) throw new Error('Docker was installed but cannot be found.');
    }
    for (const d of [join(dirname(program), 'resources', 'bin')]) addPath(d);
    const p = start(program, [], { detached: true, stdio: 'ignore' }); await new Promise((ok, no) => { p.once('error', no); p.once('spawn', () => { p.unref?.(); ok(); }); });
    tell({ step: 'Waiting for Docker. Accept its terms in its own window if it asks.', done: 0, total: 0 });
    for (const end = Date.now() + limit; Date.now() < end;) { if (await engine() === 'running') return; await wait(3000); }
    throw new Error('Docker was opened but is not ready. Look at its own window, then try again.');
  }

  /** Makes sure a program is here, fetching it when it is not. Two that need the same one share the wait. */
  function need(id, tell = () => {}) {
    const name = id === 'docker' ? 'Docker' : id === 'claude' ? 'Claude Code' : id === 'node' ? NODE.name : PROGRAMS[id]?.name; if (!name) return Promise.reject(new Error('That program is not known here.'));
    const here = () => (id === 'docker' ? undefined : onPath(id, { env, platform }) ?? (id === 'claude' ? undefined : mine(id)));
    if (here()) return Promise.resolve(here());
    const tells = (going.get(id) ?? { tells: new Set() }).tells; tells.add(tell);
    if (!going.has(id)) {
      const say = (t) => { notes.set(id, { name, step: t.step, done: t.done ?? 0, total: t.total ?? 0 }); for (const f of tells) f(t); change(); };
      const work = (async () => {
        if (id === 'docker') { if (await engine() === 'running') return undefined; await docker(say); return undefined; }
        say({ step: 'Starting' }); if (id === 'node') await fromNode(say); else if (id === 'claude') await claude(say); else await fromGitHub(id, say);
        ready(); const p = here(); if (!p) throw new Error(`${name} was fetched but cannot be found.`); return p;
      })().finally(() => { going.delete(id); notes.delete(id); change(); });
      going.set(id, { work, tells });
    }
    return going.get(id).work;
  }
  return { need, ready, watch: (f) => { watchers.add(f); return () => watchers.delete(f); }, can: (id) => id === 'claude' || (id === 'docker' ? !!DOCKER[kind] : id === 'node' ? !!NODE.files[kind] : !!PROGRAMS[id]?.files[kind]), list: () => [...notes].map(([id, n]) => ({ id, ...n })) };
}
let one; export const bring = () => (one ??= createBring());
