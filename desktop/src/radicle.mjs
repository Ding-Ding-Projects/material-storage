// The writing half of the Radicle place, for Linux: an identity and a node of this app alone, a repository
// with the locked parts, and the way to the public servers. The programs come with the app (radicle/).
// Every step in that network is kept for good, so all changes of one round go out as one.
import { execFile, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { saveFile } from '@material-storage/core/places/folder';
import { PlaceError } from '@material-storage/core/places/memory';
import { MOST, PIECE, isRid, pieces } from '@material-storage/core/places/radicle';

// The two public servers of the project, which this version of its node uses from the start as well.
export const NODES = ['z6MkrLMMsiPWUcNPHcRajuMi9mDfYckSoJyPwwnknocNYPm7@iris.radicle.network:8776', 'z6Mkmqogy2qEM2ummccUthFEaaHvyYmYBYh3dbe9W4ebScxo@rosa.radicle.network:8776'];
const TOOLS = ['rad', 'radicle-node', 'git-remote-rad'];

export function createRadicle({ dir, bin, platform = process.platform, nodes = NODES, network = 'main', most = MOST, start = spawn }) {
  const exists = (f) => (process.env.PATH ?? '').split(delimiter).some((d) => d && existsSync(join(d, f)));
  /** What is still missing for it to work here, in words. Empty when nothing is. */
  const lacks = () => (platform !== 'linux' ? 'Only the Linux app can send to Radicle.' : !TOOLS.every((t) => existsSync(join(bin, t))) ? 'This version of the app came without the Radicle programs.' : !exists('git') || !exists('ssh-keygen') ? 'Radicle needs git and OpenSSH. Install the packages git and openssh-client, then try again.' : '');
  const homes = new Map();

  function open(vault) {
    if (homes.has(vault)) return homes.get(vault);
    // The name of a socket may only have about a hundred letters, so it gets a short folder of its own.
    const at = join(dir, 'radicle', vault), home = join(at, 'home'), work = join(at, 'work'), book = join(at, 'state.json'), sock = join(mkdtempSync(join(tmpdir(), 'ms-rad-')), 's'); chmodSync(join(sock, '..'), 0o700);
    const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, RAD_HOME: home, RAD_SOCKET: sock, RAD_PASSPHRASE: '', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', GIT_AUTHOR_NAME: 'storage', GIT_AUTHOR_EMAIL: 'storage@localhost', GIT_COMMITTER_NAME: 'storage', GIT_COMMITTER_EMAIL: 'storage@localhost', NO_COLOR: '1' }; delete env.SSH_AUTH_SOCK;
    const run = (file, args, { ms = 60_000, signal } = {}) => new Promise((ok, no) => execFile(file, args, { cwd: existsSync(work) ? work : dir, env, timeout: ms, signal, maxBuffer: 1 << 24 }, (e, out, err) => { if (signal?.aborted) no(signal.reason); else if (e) no(Object.assign(new PlaceError('Radicle did not accept that.', { cause: e }), { said: `${err}\n${out}`.trim().slice(-600), ran: args[0] })); else ok(String(out)); }));
    const git = (...a) => run('git', a, { ms: 300_000 }), rad = (a, o) => run(join(bin, 'rad'), a, o);
    let child, line = Promise.resolve(), state;
    const inLine = (f) => { const r = line.then(f); line = r.catch(() => {}); return r; };
    const load = async () => (state ??= await readFile(book, 'utf8').then(JSON.parse).catch(() => ({ parts: {}, spent: 0, dirty: false }))), keep = () => saveFile(book, Buffer.from(JSON.stringify(state)));

    async function node() {
      if (child && child.exitCode === null && child.signalCode === null) return;
      await rm(sock, { force: true }); let said = '';
      const c = (child = start(join(bin, 'radicle-node'), ['--force'], { cwd: at, env, stdio: ['ignore', 'pipe', 'pipe'] })); for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { said = (said + d).slice(-2000); }); c.on('error', () => {});
      for (let i = 0; i < 100; i++) { if (c.exitCode !== null) break; if (existsSync(sock)) return; await new Promise((r) => setTimeout(r, 100)); }
      c.kill(); throw Object.assign(new PlaceError('The Radicle node did not start.', { again: true }), { said });
    }
    /** Makes an identity and a repository, once. */
    async function prepare() {
      if (state?.rid) return state.rid; await mkdir(home, { recursive: true, mode: 0o700 });
      if (!existsSync(join(home, 'keys', 'radicle'))) await rad(['auth', '--alias', 'storage']);
      const file = join(home, 'config.json'), c = JSON.parse(await readFile(file, 'utf8')); c.preferredSeeds = nodes; c.node.network = network; c.node.connect = nodes; c.node.listen = []; c.node.seedingPolicy = { default: 'block' }; await writeFile(file, JSON.stringify(c, null, 2));
      await node(); await rm(work, { recursive: true, force: true }); await mkdir(work, { recursive: true });
      await git('init', '-q', '-b', 'main'); await git('config', 'gc.auto', '0'); await writeFile(join(work, 'index.json'), '{"parts":{}}\n'); await git('add', '-A'); await git('commit', '-q', '-m', 'Start');
      await rad(['init', '--public', '--name', 'storage', '--description', 'Locked files', '--default-branch', 'main', '--no-confirm']); const rid = (await rad(['.'])).trim(); if (!isRid(rid)) throw new PlaceError('Radicle did not make a repository.');
      await load(); Object.assign(state, { rid, dirty: true }); await keep(); return rid;
    }
    const writer = {
      index: () => inLine(async () => ({ ...(await load()).parts })),
      read: async (name, i) => { try { return new Uint8Array(await readFile(join(work, 'parts', name, String(i)))); } catch (e) { if (e.code === 'ENOENT') throw new PlaceError('This part is not there.', { missing: true }); throw e; } },
      record: async () => { try { return await readFile(join(work, 'record.json')); } catch (e) { if (e.code === 'ENOENT') throw new PlaceError('Nothing there.', { missing: true }); throw e; } },
      put: (name, bytes) => inLine(async () => {
        await load(); if (state.spent + bytes.length > most) throw new PlaceError('Radicle has room for 400 MB from this app, and that is used up.', { full: true });
        const to = join(work, 'parts', name); await mkdir(to, { recursive: true }); for (let i = 0; i < pieces(bytes.length); i++) await saveFile(join(to, String(i)), bytes.subarray(i * PIECE, (i + 1) * PIECE));
        state.parts[name] = bytes.length; state.spent += bytes.length; state.dirty = true; await keep();
      }),
      remove: (name) => inLine(async () => { await load(); await rm(join(work, 'parts', name), { recursive: true, force: true }); delete state.parts[name]; state.dirty = true; await keep(); }),
      keepRecord: (b) => inLine(async () => { await load(); await saveFile(join(work, 'record.json'), b); state.dirty = true; await keep(); }),
      settle: ({ signal } = {}) => inLine(async () => {
        await load(); if (!state.dirty) return; await node();
        await writeFile(join(work, 'index.json'), `${JSON.stringify({ parts: state.parts })}\n`); await git('add', '-A');
        if ((await git('status', '--porcelain')).trim()) await git('commit', '-q', '-m', 'Update');
        await run('git', ['push', '-q', 'rad', 'main'], { ms: 300_000, signal });
        // One server that has it is enough: the servers pass it on to each other.
        try { await rad(['sync', '--announce', '--replicas', '1', '--timeout', '90s', state.rid], { ms: 120_000, signal }); } catch (e) { signal?.throwIfAborted(); throw Object.assign(new PlaceError('No Radicle server took the files yet. The app tries again.', { again: true }), { said: e.said }); }
        state.dirty = false; await keep();
      }),
    };
    const h = { prepare: () => inLine(async () => { await load(); return prepare(); }), writer, async stop() { const c = child; child = undefined; if (c && c.exitCode === null) { const over = new Promise((r) => c.once('exit', r)); c.kill(); await Promise.race([over, new Promise((r) => setTimeout(r, 3000))]); if (c.exitCode === null) c.kill('SIGKILL'); } await rm(join(sock, '..'), { recursive: true, force: true }); homes.delete(vault); }, at };
    homes.set(vault, h); return h;
  }
  return {
    lacks,
    async prepare({ vault }) { const why = lacks(); if (why) throw new PlaceError(why); return { kind: 'radicle', rid: await open(vault).prepare(), vault }; },
    writer: (p) => (lacks() ? undefined : open(p.vault).writer),
    wipe: async (vault) => { const h = open(vault); await h.stop(); await rm(h.at, { recursive: true, force: true }); },
    stop: async () => { for (const h of [...homes.values()]) await h.stop(); },
  };
}
