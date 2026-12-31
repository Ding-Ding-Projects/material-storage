// A server in a Docker container, of this computer or of another one that SSH reaches. On another computer its
// files travel there before it starts and back when it has stopped. In between that computer has the newest ones.
//
// On this computer: The folder of the server is lent to the container, and
// Docker's own program stands where Java would, so the console, stopping and backups work the same way.
import { execFile, spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { nameOf, sshEnv, sshWhy, thereArgs } from '../far.mjs';
import { refuse } from './say.mjs';

/** The Java images that are published; a server gets the lowest one that is new enough. */
const JAVAS = [8, 11, 17, 21, 25];
export const image = (java) => `eclipse-temurin:${JAVAS.find((v) => v >= java) ?? java}-jre`;
export const boxName = (id) => `material-minecraft-${id}`;
const NODE = 'node:24-alpine';

export function createBoxes({ docker = { command: 'docker', prefix: [] }, tell = () => {}, far, need: get } = {}) {
  docker = { ...docker, prefix: [...docker.prefix, ...thereArgs(far)] };
  const env = () => ({ ...process.env, ...sshEnv(far) }), WAIT = far ? 60_000 : 30_000;
  const ask = (args, timeout = WAIT) => new Promise((done) => execFile(docker.command, [...docker.prefix, ...args], { timeout, env: env(), windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (e, out, err) => done({ ok: !e, out: String(out).trim(), err: e ? String(err || e.message).trim() : '', missing: e?.code === 'ENOENT' })));
  /** The same for another computer, where what went wrong is mostly between the two. */
  const must = async (args, timeout) => { const r = await ask(args, timeout); if (!r.ok) { const why = (far && sshWhy(far, r.err)) || r.err.slice(-400); refuse(why, why); } return r.out; };
  const volume = (id) => boxName(id), mover = (id) => `${boxName(id)}-files`;
  /** A container that never runs, only there so that Docker can copy into and out of the volume. */
  async function withFiles(id, fn) { await ask(['rm', '-f', mover(id)]); await must(['create', '--name', mover(id), '--label', 'material-storage.minecraft', '-v', `${volume(id)}:/server`, NODE, 'true']); try { return await fn(`${mover(id)}:/server/`); } finally { await ask(['rm', '-f', mover(id)]); } }
  const state = async () => { const r = await ask(['version', '--format', '{{.Server.Version}}'], 15_000); return r.ok && r.out ? 'running' : r.missing ? 'missing' : 'stopped'; };
  const runs = async (id) => { const r = await ask(['ps', '-q', '--filter', `name=^/?${boxName(id)}$`]); return r.ok && !!r.out; };
  let fetching;
  async function need(name) {
    if ((await ask(['image', 'inspect', '--format', '{{.Id}}', name])).ok) return;
    fetching ??= (async () => { tell({ name }); try { const r = await ask(['pull', '--quiet', name], 20 * 60_000); if (!r.ok) refuse(`Docker could not fetch ${name}: ${r.err.slice(-300)}`, `Docker 攞唔到 ${name}：${r.err.slice(-300)}`); } finally { fetching = undefined; tell(null); } })();
    await fetching;
  }
  return {
    state, runs,
    /** Puts the files of a server there, in place of what was there of it before. */
    async send(id, files) { await must(['version', '--format', '{{.Server.Version}}']); await need(NODE); await ask(['rm', '-f', mover(id)]); await ask(['volume', 'rm', '-f', volume(id)]); await must(['volume', 'create', '--label', 'material-storage.minecraft', volume(id)]); await withFiles(id, (to) => must(['cp', '-q', `${files}/.`, to], 6 * 3600_000));
      // The files come with the number of whoever sent them. There they belong to the one the server runs as.
      await must(['run', '--rm', '--label', 'material-storage.minecraft', '--network', 'none', '--cap-drop', 'ALL', '--cap-add', 'CHOWN', '--cap-add', 'DAC_READ_SEARCH', '-v', `${volume(id)}:/server`, NODE, 'chown', '-R', '1000:1000', '/server'], 30 * 60_000); },
    /** Copies them into a new folder here. Also while the server runs there. */
    async fetch(id, into) { await need(NODE); await withFiles(id, (from) => must(['cp', '-q', `${from}.`, into], 6 * 3600_000)); },
    /** One small file of a server that runs, or undefined. */
    async read(id, file) { const r = await ask(['exec', boxName(id), 'cat', `/server/${file}`]); return r.ok ? r.out : undefined; },
    /** Asks a server nobody is connected to any more to save and stop. */
    async end(id) { if (!(await must(['ps', '-q', '--filter', `name=^/?${boxName(id)}$`]))) return; await must(['stop', '-t', '120', boxName(id)], 150_000); },
    async forget(id) { await ask(['volume', 'rm', '-f', volume(id)]); },
    async start({ id, files, java, memoryMb, port, args }) {
      if (far) await must(['version', '--format', '{{.Server.Version}}']);
      if (get && !far && await state() !== 'running') await get();
      const now = await state();
      if (now !== 'running') refuse(now === 'missing' ? 'Docker is not installed. Install Docker, or run this server without it.' : 'Docker is not running. Start it, then start the server.', now === 'missing' ? '未裝 Docker。裝咗先，或者唔用 Docker 行呢個伺服器。' : 'Docker 未開。開咗先再開伺服器。');
      if (await runs(id)) refuse(far ? `This server still runs on ${nameOf(far)}. Bring its files back first, which stops it.` : `A container of this server still runs. Stop it first with: docker stop ${boxName(id)}`, far ? `呢個伺服器仲喺 ${nameOf(far)} 行緊。先攞返啲檔案，咁會停埋佢。` : `呢個伺服器嘅容器仲行緊。先停咗佢：docker stop ${boxName(id)}`);
      const name = image(java); await need(name);
      await ask(['rm', '-f', boxName(id)]);
      const who = far ? ['--user', '1000:1000'] : process.getuid ? ['--user', `${process.getuid()}:${process.getgid()}`] : [];
      // Java takes more than its heap, so the container gets a quarter more and some room for threads.
      return spawn(docker.command, [...docker.prefix, 'run', '--rm', '-i', '--name', boxName(id), '--label', 'material-storage.minecraft', '--memory', `${Math.ceil(memoryMb * 1.25) + 512}m`, '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--stop-timeout', '60', ...who, '-p', `${port}:${port}`, '-v', `${far ? volume(id) : files}:/server`, '-w', '/server', '-e', 'HOME=/server', name, 'java', `-Xmx${memoryMb}M`, ...args, 'nogui'], { stdio: 'pipe', windowsHide: true, env: env() });
    },
    kill: (id) => ask(['kill', boxName(id)]),
    /** The approval door in a container of its own. It has the same shape as the door that runs in the app. */
    door({ id, folder, port, name, lists, approve, note }) {
      const box = `${boxName(id)}-door`;
      let child, codes = 0, closed = Promise.resolve();
      const tellIt = (o) => { if (child?.stdin.writable) child.stdin.write(`${JSON.stringify(o)}\n`); };
      const hear = async (m) => {
        if (m.note) note(m.note);
        else if (typeof m.codes === 'number') codes = m.codes;
        else if (m.ask) { try { tellIt({ id: m.id, value: m.ask === 'lists' ? await lists() : m.ask === 'approve' ? await approve(m.who) : null }); } catch (e) { tellIt({ id: m.id, error: e.message }); } }
      };
      return {
        codes: { count: () => codes, forget: () => { codes = 0; tellIt({ forget: true }); } },
        async start(gamePort, pagePort) {
          const now = await state();
          if (now !== 'running') refuse('Docker is not running. Start it, then open the door.', 'Docker 未開。開咗先再開門。');
          await need(NODE); await ask(['rm', '-f', box]);
          await mkdir(folder, { recursive: true });
          for (const f of ['door.mjs', 'door-run.mjs']) await writeFile(join(folder, f), await readFile(new URL(f, import.meta.url)));
          child = spawn(docker.command, [...docker.prefix, 'run', '--rm', '-i', '--name', box, '--label', 'material-storage.minecraft', '--memory', '128m', '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--user', '1000:1000', '--add-host', 'host.docker.internal:host-gateway', '-p', `${gamePort}:${gamePort}`, '-p', `${pagePort}:${pagePort}`, '-e', `MC_PORT=${port}`, '-e', `DOOR_PORT=${gamePort}`, '-e', `PAGE_PORT=${pagePort}`, '-e', 'SERVER_NAME', '-v', `${folder}:/door:ro`, NODE, 'node', '/door/door-run.mjs'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, SERVER_NAME: name } });
          closed = new Promise((d) => { child.on('close', d); child.on('error', d); });
          let wrong = ''; child.stderr.setEncoding('utf8').on('data', (d) => { wrong = (wrong + d).slice(-2000); }); child.stdin.on('error', () => {});
          return new Promise((ok, no) => {
            const late = setTimeout(() => { child.kill(); no(new Error('The container of the door did not start in time.')); }, 60_000);
            let rest = '';
            child.stdout.setEncoding('utf8').on('data', (d) => {
              const lines = (rest + d).split('\n'); rest = lines.pop().slice(-100_000);
              for (const l of lines) { let m; try { m = JSON.parse(l); } catch { continue; } if (m.at) { clearTimeout(late); ok(m.at); } else void hear(m); }
            });
            void closed.then(() => { clearTimeout(late); codes = 0; const used = /port is already allocated|address already in use/.test(wrong); no(Object.assign(new Error(used ? `Port ${gamePort} or ${pagePort} is used by something else.` : `The container of the door ended. ${wrong.trim().split('\n').slice(-2).join(' ').slice(0, 300)}`))); });
          });
        },
        onEnd: (fn) => void closed.then(fn),
        async stop() { child?.stdin.end(); await Promise.race([closed, new Promise((d) => setTimeout(d, 5000).unref())]); await ask(['rm', '-f', box]); },
      };
    },
  };
}
