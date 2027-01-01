// Runs a share in a small container of its own, on this computer's Docker or on another one that SSH reaches. Only locked
// parts go in: never the key, never a sign-in. Each share has its own container, so stopping one leaves the others.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { sshEnv, sshWhy, thereArgs } from '../desktop/src/local/far.mjs';

const LABEL = 'material-storage.share', CLOUDFLARED = 'cloudflare/cloudflared:2026.10.4', MB = 1 << 20, LEAST = 144 * MB; // measured with 300 visitors, a script and a flood at once: share/test/load.mjs with "box"
const FILE = `FROM ${CLOUDFLARED} AS tunnel\nFROM node:22-alpine\nCOPY --from=tunnel /usr/local/bin/cloudflared /usr/local/bin/cloudflared\nCOPY keeper.mjs share.html /app/\nCOPY --chown=node:node data/ /data/\nENV NODE_ENV=production NODE_OPTIONS=--max-old-space-size=48\nWORKDIR /app\nUSER node\nVOLUME /data\nCMD ["node", "keeper.mjs"]\n`;
// The watcher has an image of its own. What it may know comes later, into memory: nothing of it is ever part of an image.
const WATCHER = 'FROM node:22-alpine\nRUN apk add --no-cache git openssh-client-default\nCOPY watcher.mjs /app/\nENV NODE_ENV=production NODE_OPTIONS=--max-old-space-size=32\nWORKDIR /app\nUSER node\nCMD ["node", "watcher.mjs"]\n';
/** One file for tar, or a folder when there are no bytes. */
export function tarOf(files) {
  const l = []; for (const [name, bytes] of files) { const h = Buffer.alloc(512), n = bytes?.length ?? 0; h.write(name, 0); h.write(bytes ? '0000644\0' : '0000755\0', 100); h.write('0001750\0', 108); h.write('0001750\0', 116); h.write(`${n.toString(8).padStart(11, '0')}\0`, 124); h.write('00000000000\0', 136); h.fill(32, 148, 156); h.write(bytes ? '0' : '5', 156); h.write('ustar\x0000', 257); let s = 0; for (const x of h) s += x; h.write(`${s.toString(8).padStart(6, '0')}\0 `, 148); l.push(h); if (n) l.push(bytes, Buffer.alloc((512 - (n % 512)) % 512)); } l.push(Buffer.alloc(1024)); return l;
}
export function boxes({ where = '', docker = 'docker', keeper, page, watcher, network, env = {}, share = 0.25 } = {}) {
  const image = `material-storage-share:${createHash('sha256').update(FILE).update(keeper).update(page).digest('hex').slice(0, 16)}`;
  const run = (args, { input, ms = 90_000, loud } = {}) => new Promise((ok, no) => {
    const p = spawn(docker, [...thereArgs(where), ...args], { windowsHide: true, env: { ...process.env, ...sshEnv(where) } }); let out = '', err = ''; const t = setTimeout(() => { p.kill(); }, ms);
    p.stdout.on('data', (c) => { out += c; }); p.stderr.on('data', (c) => { err = (err + c).slice(-8000); loud?.(String(c)); }); p.on('error', (e) => { clearTimeout(t); no(e.code === 'ENOENT' ? new Error('Docker is not installed on this computer.') : e); });
    p.on('close', (code) => { clearTimeout(t); if (code === 0) ok(out.trim()); else no(new Error((where && sshWhy(where, err)) || (/cannot connect to the docker daemon|error during connect|docker_engine/i.test(err) ? 'Docker is installed but is not running.' : err.trim().split('\n').at(-1)) || 'Docker did not answer.')); });
    p.stdin.on('error', () => {}); if (input) void (async () => { for (const b of input) if (!p.stdin.write(b)) await new Promise((r) => { p.stdin.once('drain', r); p.once('close', r); }); p.stdin.end(); })(); else p.stdin.end();
  });
  const again = async (f, turns = 4) => { for (let i = 0; ; i++) try { return await f(); } catch (e) { if (i >= turns || /not installed|did not let|does not know/.test(e.message)) throw e; await new Promise((ok) => setTimeout(ok, 1000 * 2 ** i)); } };
  const tell = async (name, what, o, ms) => { const r = JSON.parse(await run(['exec', name, 'wget', '-qO-', '-T', '20', ...(o ? ['--post-data', JSON.stringify(o)] : []), `http://127.0.0.1:${env.SHARE_BACK ?? 8090}/${what}`], { ms })); if (r.error) throw new Error(r.error); return r; };
  /** The shares that run there, also those of an app that was closed in between. */
  const list = async () => (await run(['ps', '--filter', `label=${LABEL}`, '--format', '{{.Names}}\t{{.Label "' + LABEL + '"}}'])).split('\n').filter(Boolean).map((l) => { const [name, id] = l.split('\t'); return { name, id }; });
  /** All shares together get a part of the machine, a quarter when nothing else is said, and divide it. */
  async function divide(extra = 0, max = share) { const [cores, memory] = (await run(['info', '--format', '{{.NCPU}} {{.MemTotal}}'])).split(' ').map(Number), l = await list(), n = l.length + extra, all = memory * max;
    // On a small computer that part may be too little to run in. Then each share gets the least it needs, up to half of the memory, and the processor stays capped as asked.
    if (Math.max(all, memory / 2) / n < LEAST) throw new Error(`That computer has room for ${Math.floor(Math.max(all, memory / 2) / LEAST)} shares at once. Stop one first, or let shares use more of it.`); const each = { cpus: Math.max(0.05, (cores * max) / n).toFixed(2), memory: String(Math.floor(Math.min(512 * MB, Math.max(LEAST, all / n)))) }; for (const b of l) await run(['update', '--cpus', each.cpus, '--memory', each.memory, '--memory-swap', each.memory, b.name]).catch(() => {}); return each; }
  return {
    image, list, tell, divide, status: (name) => tell(name, 'status'), async look(ms) { return run(['version', '--format', '{{.Server.Version}}'], { ms }); },
    async build(loud) { if (await run(['image', 'inspect', '-f', 'ok', image]).catch(() => '') === 'ok') return; await run(['build', '--label', LABEL + '.image=1', '-t', image, '-'], { input: tarOf([['Dockerfile', Buffer.from(FILE)], ['keeper.mjs', Buffer.from(keeper)], ['share.html', Buffer.from(page)], ['data/', null], ['data/parts/', null]]), ms: 900_000, loud }); },
    /** `parts`: an iterable of [name, bytes], `size` of them all. Gives { name, url } once the page can be reached there. */
    async start({ id, seconds, list: first, parts, size = 0, far, speed, cooks, most, ahead = true, stopped = () => {}, step = () => {}, onName = () => {} }) {
      const name = `material-storage-share-${id.slice(0, 14)}`; onName(name); step('build'); await this.build(); const each = await divide(1); step('start');
      await run(['run', '-d', '--rm', '--name', name, '--label', `${LABEL}=${id}`, '--read-only', '--tmpfs', '/tmp:size=16m', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--pids-limit', '80', '--memory', each.memory, '--memory-swap', each.memory, '--cpus', each.cpus, '--log-opt', 'max-size=1m', ...(network ? ['--network', network] : []), '-e', `SHARE_SECONDS=${Math.ceil(seconds)}`, ...Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]), image]);
      try {
        const s = await again(() => this.status(name)); if (s.room < size * 1.02 + 50 * MB) throw new Error(`There is not enough room there: ${Math.ceil(size / 1e6)} MB are needed, ${Math.floor(s.room / 1e6)} MB are free.`);
        let batch = [], held = 0, sent = 0; const flush = async () => { if (!batch.length) return; const b = batch; batch = []; held = 0; await again(() => run(['exec', '-i', name, 'tar', 'x', '-o', '-C', '/data'], { input: tarOf(b), ms: 1_800_000 })); sent += b.reduce((n, [, x]) => n + x.length, 0); step('send', sent, size); };
        if (far) batch.push(['far.json', Buffer.from(JSON.stringify(far))]); for await (const [n, b] of parts) { batch.push([`parts/${n}.bin`, b]); held += b.length; if (held >= 64 * MB) await flush(); } await flush(); stopped();
        let v = await tell(name, 'begin', { list: typeof first === 'function' ? first() : first, speed, cooks, most, ahead }); const packing = () => v.ahead?.on && v.ahead.fits && v.ahead.done < v.ahead.total, begun = Date.now();
        // The link comes when everything is packed there. The hours count from then on.
        while (!v.url && packing()) { step('pack', v.ahead.done, v.ahead.total, v.ahead.waits); await new Promise((ok) => setTimeout(ok, 1000)); stopped(); v = await again(() => this.status(name)); } if (Date.now() - begun > 2000) v = await tell(name, 'extend', { seconds }); step('tunnel'); for (let i = 0; i < 60 && !v.url; i++) { await new Promise((ok) => setTimeout(ok, 1000)); stopped(); v = await again(() => this.status(name)); } if (!v.url) throw new Error(v.trouble || 'The tunnel gave no address.'); return { name, url: v.url, until: v.until };
      } catch (e) { await this.stop(name).catch(() => {}); throw e; }
    },
    /** Shares the network of its container, so it reaches the door that only that container has, and nobody reaches it. */
    async watch(name, { ssh, hosts, ...o }) {
      const img = `material-storage-watch:${createHash('sha256').update(WATCHER).update(watcher).digest('hex').slice(0, 16)}`, w = `${name}-watch`; if (await run(['image', 'inspect', '-f', 'ok', img]).catch(() => '') !== 'ok') await run(['build', '--label', `${LABEL}.image=1`, '-t', img, '-'], { input: tarOf([['Dockerfile', Buffer.from(WATCHER)], ['watcher.mjs', Buffer.from(watcher)]]), ms: 900_000 });
      await run(['run', '-d', '--rm', '--name', w, '--label', `${LABEL}.watch=${name}`, '--network', `container:${name}`, '--read-only', '--tmpfs', '/tmp:size=16m', '--tmpfs', '/keys:size=1m,mode=0700,uid=1000,gid=1000', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--pids-limit', '40', '--memory', '128m', '--memory-swap', '128m', '--cpus', '0.1', '--log-opt', 'max-size=200k', ...Object.entries(env).filter(([k]) => k.startsWith('WATCH_')).flatMap(([k, v]) => ['-e', `${k}=${v}`]), img]);
      const known = hosts.flatMap((h) => (/^(ssh|ecdsa)-/.test(h) ? [`github.com ${h}`, `[ssh.github.com]:443 ${h}`] : [h])).join('\n'), put = (f, text) => again(() => run(['exec', '-i', w, 'sh', '-c', `umask 077; cat > /keys/${f}.new && mv /keys/${f}.new /keys/${f}`], { input: [Buffer.from(text)] }));
      try { await put('id', ssh); await put('hosts', `${known}\n`); await put('go.json', JSON.stringify(o)); } catch (e) { await run(['rm', '-f', w]).catch(() => {}); throw e; } return w;
    },
    extend: (name, seconds) => tell(name, 'extend', { seconds }), answer: (name, number, seconds) => tell(name, 'answer', { number, seconds }), allow: (name, mark) => tell(name, 'allow', { mark }), limit: (name, o) => tell(name, 'limit', o),
    /** Ends it and looks that it is gone: the container, its room, and the tunnel inside it. */
    async stop(name) { await run(['rm', '-f', `${name}-watch`]).catch(() => {}); await again(() => run(['rm', '-f', '-v', name])).catch((e) => { if (!/no such container/i.test(e.message)) throw e; }); if ((await again(list)).some((b) => b.name === name)) throw new Error('It is still running there.'); await divide().catch(() => {}); },
    logs: (name) => run(['logs', '--tail', '40', name]),
  };
}
