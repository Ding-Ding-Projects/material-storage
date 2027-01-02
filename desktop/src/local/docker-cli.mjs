// Signing in at Docker Hub through Docker's own command line program, so nobody has to make a token by hand. The program
// shows its code only where there is a terminal, so it gets a console that nobody sees. It runs with a folder of its own:
// a sign-in the person already has in Docker is left alone, and the Docker engine is never asked for anything.
import { execFile, spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fetchProgram, findIn } from './published.mjs';

const WIN = process.platform === 'win32', WHO = 'Docker CLI', EXE = WIN ? 'docker.exe' : 'docker', VERSION = '29.10.2', FROM = 'https://download.docker.com/', SYS = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32'), HUB = 'https://index.docker.io/v1/';
// Docker publishes no sums beside these files, so they are written down here with the version.
const FILE = { win32: { x64: ['win/static/stable/x86_64/docker-29.10.2.zip', 54092216, '3438bfa948dbdc580c02d2f8679589a3ff18876192ee5ec999275b27a67b54bf'] }, linux: { x64: ['linux/static/stable/x86_64/docker-29.10.2.tgz', 78853339, '6813af07af22b513006ef8c5a06ce9de8e19342274fdd300999ebd11ef5501d9'] } }[process.platform]?.[WIN ? 'x64' : process.arch];
const own = (o = {}) => { const { DOCKER_AUTH_CONFIG: _, DOCKER_CONTEXT: __, DOCKER_TLS_VERIFY: ___, DOCKER_CERT_PATH: ____, ...env } = process.env; return { ...env, NO_COLOR: '1', BROWSER: 'true', ...o }; };
const plain = (s) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
const wrong = (said) => (/expired|timed? ?out/i.test(said) ? 'That code has run out. Start again for a new one.' : /denied|cancel/i.test(said) ? 'You said no at Docker, so nothing was connected.' : 'Docker’s program could not sign in. Check the connection and try again.');

export function createDockerCli({ root, fetcher = fetch, exe }) {
  const find = (r) => findIn(join(r, 'now'), EXE);
  /** One that is new enough to sign in with a page. Only its number is asked, and that wakes no engine. */
  const here = () => new Promise((ok) => execFile(EXE, ['--version'], { env: own(), timeout: 15_000, windowsHide: true }, (e, out) => ok(!e && Number(/version (\d+)\./.exec(out)?.[1]) >= 28)));
  async function program(tell, signal) {
    if (exe) return exe; const mine = await find(root); if (mine) return mine; if (await here()) return EXE;
    if (!FILE) throw new Error('Docker’s program is not made for this computer. Use a token instead.');
    tell({ step: 'fetch' }); const [path, size, sum] = FILE;
    await fetchProgram(root, [{ version: VERSION, name: path.split('/').at(-1), size, sum, url: FROM + path }], { who: WHO, licence: 'Apache-2.0', source: 'https://github.com/docker/cli', find, checkArgs: ['--version'], signal, tell: () => {},
      open: async (u) => { const r = await fetcher(u, { redirect: 'error', signal }).catch(() => null); if (!r?.ok) throw new Error('Docker’s program could not be fetched. Check the connection and try again.'); return r; } });
    return find(root);
  }
  /** Starts it with a console that is not on the screen. `end` stops it with everything it started. */
  function start(x, env) {
    if (WIN) { const p = spawn(join(SYS, 'cmd.exe'), ['/d', '/s', '/c', `""${x}" login <CON 2>&1"`], { env, windowsHide: true, windowsVerbatimArguments: true, stdio: ['ignore', 'pipe', 'ignore'] }); return { p, end: () => { execFile(join(SYS, 'taskkill.exe'), ['/pid', String(p.pid), '/t', '/f'], { windowsHide: true }, () => {}); } }; }
    const p = spawn('script', ['-qec', `'${x.replaceAll("'", "'\\''")}' login`, '/dev/null'], { env, detached: true, stdio: ['pipe', 'pipe', 'ignore'] }); return { p, end: () => { try { process.kill(-p.pid); } catch { p.kill(); } } };
  }
  return {
    /** Gives the name and the token that Docker made for this sign-in. `tell` hears the code and the page. */
    async sign({ signal, tell }) {
      const x = await program(tell, signal); signal.throwIfAborted(); const dir = await mkdtemp(join(tmpdir(), 'ms-docker-')), file = join(dir, 'config.json');
      try {
        // With something in it already, Docker keeps the sign-in in this file and not in the store of the computer.
        await writeFile(file, JSON.stringify({ auths: { 'none.invalid': { auth: 'eDp5' } } }), { mode: 0o600 });
        const { p, end } = start(x, own({ DOCKER_CONFIG: dir, DOCKER_HOST: 'tcp://127.0.0.1:1' })); let said = '', told = false, old = false;
        await new Promise((ok, no) => {
          p.stdout.on('data', (c) => {
            said = (said + c).slice(-8000); const s = plain(said), code = /\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/.exec(s)?.[1], page = /https:\/\/login\.docker\.com\/activate[^\s]*(?=\s)/.exec(s)?.[0];
            if (code && page && !told) { told = true; tell({ step: 'code', code, page }); } else if (!told && /falling back|username:/i.test(s)) { old = true; end(); }
          });
          signal.addEventListener('abort', end, { once: true }); p.on('error', () => no(new Error('Docker’s program does not start on this computer. Use a token instead.')));
          p.on('close', () => { signal.removeEventListener('abort', end); if (signal.aborted) no(signal.reason); else if (old) no(new Error('Docker’s page for signing in cannot be reached now. Try again later, or use a token.')); else ok(); });
        });
        const auth = JSON.parse(await readFile(file, 'utf8')).auths?.[HUB]?.auth; if (!auth) throw new Error(wrong(plain(said)));
        const both = Buffer.from(auth, 'base64').toString('utf8'), i = both.indexOf(':'); tell({ step: 'done' }); return { user: both.slice(0, i), token: both.slice(i + 1).replace(/\0+$/, '') };
      } finally { await rm(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 }).catch(() => {}); } // its own copy of the sign-in goes at once
    },
  };
}
