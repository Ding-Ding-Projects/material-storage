// Sharing straight from a computer: from the app itself, from this computer's Docker, or from Docker on another
// computer that SSH reaches. A free Cloudflare tunnel gives the page its address. It only starts when the person asks
// for it, and it leads to the locked parts of that share and to nothing else on the computer.
import { spawn } from 'node:child_process';
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { boxes } from '../../share/box.mjs';
import { createShareServer } from '../../share/server.mjs';
import { HOST, nameOf } from './local/far.mjs';

// The tunnel program, from Cloudflare's own releases, each with the checksum it must have.
const VERSION = '2026.10.4', PROGRAMS = {
  'linux-x64': ['cloudflared-linux-amd64', 'ae5e8add7884b0531d66bbca4570d1de491ff6da51e4ebe7eb160cdf241d9e42'],
  'linux-arm64': ['cloudflared-linux-arm64', '2b7203b4fb0ba28a0c1e12f8855ce2c25f76d266a8d5edafac5540b6812acff6'],
  'win32-x64': ['cloudflared-windows-amd64.exe', '411b16d40c8d872243efeb52c550053d00af0a8a97fbb32e730fb8aba429eaa8'],
};
const PROGRAM = PROGRAMS[`${process.platform}-${process.arch}`] ?? (process.platform === 'win32' ? PROGRAMS['win32-x64'] : null);

/** A new SSH key: `open` for GitHub, `shut` for the one container that uses it. Written the way OpenSSH keeps them. */
export function sshKey() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519'), pub = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url'), seed = Buffer.from(privateKey.export({ format: 'jwk' }).d, 'base64url');
  const s = (b) => { const x = Buffer.from(b), n = Buffer.alloc(4); n.writeUInt32BE(x.length); return Buffer.concat([n, x]); }, one = Buffer.from([0, 0, 0, 1]), line = Buffer.concat([s('ssh-ed25519'), s(pub)]), check = randomBytes(4); let inner = Buffer.concat([check, check, line, s(Buffer.concat([seed, pub])), s('watcher')]); for (let i = 1; inner.length % 8; i++) inner = Buffer.concat([inner, Buffer.from([i])]);
  const all = Buffer.concat([Buffer.from('openssh-key-v1\0'), s('none'), s('none'), s(''), one, s(line), s(inner)]).toString('base64'); return { open: `ssh-ed25519 ${line.toString('base64')}`, shut: `-----BEGIN OPENSSH PRIVATE KEY-----\n${all.match(/.{1,70}/g).join('\n')}\n-----END OPENSSH PRIVATE KEY-----\n` };
}
/** `part` is a share of the whole computer. One part is locked by one core, and that core is never kept busy more than three quarters of the time. */
export const ofOneCore = (part, cores = availableParallelism()) => Math.min(0.75, part * cores);
export function createLive({ dir, kv, assets, tell = () => {}, fetch = globalThis.fetch, tunnel = process.env.MS_TUNNEL, boxEnv = process.env.MS_BOX ? JSON.parse(process.env.MS_BOX) : {}, now = Date.now, wait = 4000 }) {
  const running = new Map(), tool = join(dir, 'tools', `cloudflared-${VERSION}${process.platform === 'win32' ? '.exe' : ''}`); let kept, files;
  const mine = async () => (kept ??= { last: { run: 'app' }, hosts: [], agreed: false, part: 0.25, speed: 0, ahead: true, ...(await kv.get('live')) }), save = async () => { await kv.set('live', kept); };
  const stuff = async () => (files ??= await assets()), boxAt = async (where) => { const k = await mine(); return boxes({ where, ...(await stuff()), share: k.part, ...boxEnv }); };
  const sum = async () => { try { return createHash('sha256').update(await readFile(tool)).digest('hex'); } catch { return ''; } };

  async function program(step) {
    if (tunnel) return tunnel; if (!PROGRAM) throw new Error('The free tunnel is not made for this computer.'); if (await sum() === PROGRAM[1]) return tool;
    step('Fetching the tunnel from Cloudflare'); const r = await fetch(`https://github.com/cloudflare/cloudflared/releases/download/${VERSION}/${PROGRAM[0]}`, { redirect: 'follow' }); if (!r.ok) throw new Error('The tunnel could not be fetched. Check the connection.');
    const b = Buffer.from(await r.arrayBuffer()); if (createHash('sha256').update(b).digest('hex') !== PROGRAM[1]) throw new Error('What came is not the tunnel Cloudflare published, so it was thrown away.');
    await mkdir(join(dir, 'tools'), { recursive: true }); await writeFile(`${tool}.new`, b); await chmod(`${tool}.new`, 0o755); await rm(tool, { force: true }); await rename(`${tool}.new`, tool); return tool;
  }
  /** Starts the tunnel to one door and waits for its address. */
  async function lead(port, step, signal, onClose) {
    if (tunnel === 'none') return { url: `http://127.0.0.1:${port}`, stop: () => {} }; const p = await program(step); step('Asking for an address'); await mkdir(join(dir, 'tools', 'home'), { recursive: true });
    const home = join(dir, 'tools', 'home'), child = spawn(p, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, HOME: home, USERPROFILE: home } }); let said = '', over = false;
    const url = await new Promise((ok, no) => {
      const t = setTimeout(() => { child.kill(); no(new Error('The tunnel gave no address. Try again in a while.')); }, 60_000), hear = (c) => { said = (said + c).slice(-20_000); const m = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/.exec(said); if (m) { clearTimeout(t); ok(m[0]); } };
      child.stdout.on('data', hear); child.stderr.on('data', hear); child.on('error', (e) => { clearTimeout(t); no(new Error(`The tunnel could not start: ${e.message}`)); }); child.on('close', () => { clearTimeout(t); no(new Error(`The tunnel closed. ${said.split('\n').filter((l) => /ERR/.test(l)).at(-1)?.slice(0, 200) ?? ''}`)); if (!over) onClose(); }); signal?.addEventListener('abort', () => { child.kill(); no(signal.reason); }, { once: true });
    }); return { url, stop: () => { over = true; child.kill(); } };
  }
  /** A new address takes a moment until it is known everywhere. */
  async function reach(url, step, signal) { step('Waiting until the address answers'); for (let i = 0; i < 30; i++) { signal?.throwIfAborted(); if (await fetch(`${url}/api/share`, { signal: AbortSignal.timeout(8000) }).then((r) => r.ok, () => false)) return true; await new Promise((ok) => setTimeout(ok, 2000)); } return false; }
  const need = async (run, where) => { const k = await mine(); if (!k.agreed) throw Object.assign(new Error('Cloudflare\'s terms apply to the free tunnel. Say yes to them first.'), { code: 'terms' }); k.last = { run, ...(where ? { where } : {}) }; if (where && !k.hosts.includes(where)) k.hosts.push(where); await save(); return k; };
  const dress = (s) => ({ on: true, until: s.until + (now() - s.now), url: s.url, trouble: s.trouble, orders: s.orders ?? [], asks: s.asks ?? [], saving: s.saving ?? 0, used: s.used ?? 0, most: s.most ?? 0, lies: s.lies ?? 0, ahead: s.ahead, hot: s.grandma?.hot, held: s.grandma?.held ?? [], log: s.grandma?.log ?? [], visitors: s.grandma?.visitors ?? 0, memory: s.memory });
  const at = (s) => boxAt(s.live.run === 'ssh' ? s.live.where : ''), missing = (e) => /no such container|is not running/i.test(e.message);
  const seconds = (t) => Math.max(1, (t - now()) / 1000);

  return {
    async ways() { const k = await mine(); let docker = null; try { docker = { version: await (await boxAt('')).look(wait) }; } catch (e) { docker = { trouble: e.message }; } return { app: !!(tunnel || PROGRAM), docker, hosts: k.hosts, last: k.last, agreed: k.agreed, part: k.part, speed: k.speed, ahead: k.ahead, cores: availableParallelism() }; },
    async host({ add, remove, agree, part, speed }) {
      const k = await mine(); if (add !== undefined) { if (!HOST.test(add)) throw new Error('Write it as user@computer.'); const v = await (await boxAt(add)).look(); if (!k.hosts.includes(add)) k.hosts.push(add); k.last = { run: 'ssh', where: add }; await save(); return { version: v, name: nameOf(add) }; }
      if (remove) { k.hosts = k.hosts.filter((h) => h !== remove); if (k.last.where === remove) k.last = { run: 'app' }; } if (agree !== undefined) k.agreed = !!agree; if (part) k.part = Math.min(0.9, Math.max(0.05, part)); if (speed !== undefined) k.speed = Math.max(0, speed); for (const r of running.values()) r.server.limit({ speed: k.speed, cores: ofOneCore(k.part) }); await save(); return {};
    },
    /** From the app itself. Each part is locked at the moment someone asks for it. */
    async start({ id, part, size, until, signal, step }) {
      const k = await need('app'), { page } = await stuff(), r = { url: undefined }; r.server = createShareServer({ page, list: id, until, whole: true, have: size, read: async (n, a, b) => (await part(n)).subarray(a, b), cores: ofOneCore(k.part), speed: k.speed, onEnd: () => { r.line?.stop(); running.delete(id); tell(); } });
      const port = await r.server.listen(), begin = async (say = step, stop = signal) => { r.line = await lead(port, say, stop, () => { r.url = undefined; r.trouble = 'The tunnel closed. A new address is being asked for.'; tell(); void again(); }); r.url = r.line.url; r.trouble = undefined; };
      // A tunnel that broke gets a new one, and with it a new address. A lasting link follows by itself.
      const again = async () => { for (let i = 0; running.get(id) === r; i++) { await new Promise((ok) => setTimeout(ok, Math.min(60_000, 2000 * 2 ** i))); if (running.get(id) !== r) return; try { await begin(() => {}, undefined); await reach(r.url, () => {}); tell(); return; } catch { /* again in a while */ } } };
      try { await begin(); r.answers = await reach(r.url, step, signal); running.set(id, r); tell(); return { url: r.url, name: '', stop: () => r.server.stop() }; } catch (e) { r.line?.stop(); await r.server.stop(); throw e; }
    },
    /** A container of its own. It gets the locked parts as they are made; the key stays here. */
    async open({ run, where = '', until, size, far, ahead, signal, step, onPack = () => {} }) {
      if (run === 'ssh' && !HOST.test(where)) throw new Error('Write it as user@computer.'); const k = await need(run, run === 'ssh' ? where : undefined); if (ahead !== undefined && ahead !== k.ahead) { k.ahead = !!ahead; await save(); } const box = await boxAt(run === 'ssh' ? where : ''), line = []; let wake = () => {}, list, over = false, failed, name;
      const parts = (async function* () { for (;;) { if (failed) throw failed; while (line.length) { const x = line.shift(); x.go(); yield x.part; } if (over) return; await new Promise((ok) => { wake = ok; }); } })(), words = { build: 'Preparing the container', start: 'Starting the container', tunnel: 'Asking for an address' };
      const whole = box.start({ id: `${Math.random().toString(36).slice(2)}${now().toString(36)}`, list: () => list, seconds: seconds(until), size, parts, far, ahead: k.ahead, speed: k.speed, stopped: () => { if (failed) throw failed; signal?.throwIfAborted(); }, step: (w, done, all, waits) => { if (w === 'pack') onPack(done, all, waits); else if (words[w]) step(words[w]); }, onName: (n) => { name = n; } }); whole.catch((e) => { failed = e; for (const x of line) x.no(e); }); signal?.addEventListener('abort', () => { failed = signal.reason; wake(); }, { once: true });
      return { put: (n, b) => (failed ? Promise.reject(failed) : new Promise((go, no) => { line.push({ part: [n, b], go, no }); wake(); })), async start(id) { list = id; over = true; wake(); const r = await whole; await reach(r.url, step, signal); return { url: r.url, name: r.name, until: r.until }; }, async stop() { failed ??= new Error('Stopped.'); wake(); await whole.catch(() => {}); if (name) await box.stop(name); } };
    },
    runs: (id) => running.has(id),
    /** The page for a person's lasting links. */
    page: async () => (await stuff()).lasting,
    sshKey: () => sshKey(), watch: async (s, o) => (await at(s)).watch(s.live.name, o),
    async look(s) {
      if (s.live.run === 'app') { const r = running.get(s.id); return r ? dress({ ...r.server.status(), url: r.url, trouble: r.trouble }) : { on: false }; }
      try { return dress(await (await at(s)).status(s.live.name)); } catch (e) { return missing(e) ? { on: false } : { on: null, trouble: e.message }; }
    },
    /** A new end. When the computer it runs on cannot be reached this fails, so nobody is shown a time that is not true. */
    async extend(s, until) { if (s.live.run === 'app') { const r = running.get(s.id); if (!r?.server.extend(until)) throw new Error('That share is over.'); } else await (await at(s)).extend(s.live.name, seconds(until)); return until; },
    async answer(s, number, until) { if (s.live.run === 'app') { if (!running.get(s.id)?.server.answer(number, until)) throw new Error('That question is not here any more.'); } else await (await at(s)).answer(s.live.name, number, until ? seconds(until) : null); },
    /** Whether everything is collected there before anyone orders. */
    async ahead(s, on) { if (s.live.run !== 'app') await (await at(s)).limit(s.live.name, { ahead: !!on }); },
    async allow(s, mark) { if (s.live.run === 'app') running.get(s.id)?.server.allow(mark); else await (await at(s)).allow(s.live.name, mark); },
    async stop(s) { if (s.live.run === 'app') await running.get(s.id)?.server.stop(); else await (await at(s)).stop(s.live.name); },
    async close() { for (const r of [...running.values()]) await r.server.stop(); },
  };
}
