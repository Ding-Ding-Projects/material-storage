// Signing in at GitHub through GitHub's own command line program. The app fetches it from GitHub's releases when it is not
// there, starts its sign-in, shows the code and waits for the yes. It runs with a folder of its own, so a sign-in the
// person already has in that program is left alone, and nothing asks for an administrator.
import { execFile, spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { asked, fetchProgram, findIn, get } from './published.mjs';

const WHO = 'GitHub CLI', LATEST = 'https://api.github.com/repos/cli/cli/releases/latest', EXE = process.platform === 'win32' ? 'gh.exe' : 'gh', DEVICE = 'https://github.com/login/device';
const FILE = { win32: { x64: 'windows_amd64.zip', arm64: 'windows_arm64.zip' }, linux: { x64: 'linux_amd64.tar.gz', arm64: 'linux_arm64.tar.gz' } }[process.platform]?.[process.arch];
const own = (o = {}) => { const { GH_TOKEN: _, GITHUB_TOKEN: __, GH_ENTERPRISE_TOKEN: ___, GITHUB_ENTERPRISE_TOKEN: ____, GH_HOST: _____, GH_DEBUG: ______, ...env } = process.env; return { ...env, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1', ...o }; };
const ask = (exe, args, env, ms = 20_000) => new Promise((ok, no) => execFile(exe, args, { env, timeout: ms, windowsHide: true }, (e, out, err) => (e ? no(Object.assign(new Error(String(err).trim().split('\n').at(-1) || e.message), { code: e.code })) : ok(out.trim()))));

export function createGithubCli({ root, fetcher = fetch, exe }) {
  const find = (r) => findIn(join(r, 'now'), EXE);
  async function program(tell, signal) {
    if (exe) return exe; const mine = await find(root); if (mine) return mine; if (await ask(EXE, ['--version'], own()).then(() => true, () => false)) return EXE;
    if (!FILE) throw new Error('GitHub’s program is not made for this computer. Use a token instead.'); tell({ step: 'fetch' });
    const r = await (await get(WHO, fetcher, LATEST, AbortSignal.any([AbortSignal.timeout(30_000), ...(signal ? [signal] : [])]))).json(), a = asked(WHO, r, r.assets?.find((x) => x.name.endsWith(FILE)));
    await fetchProgram(root, [a], { who: WHO, licence: 'MIT', source: 'https://github.com/cli/cli', find, checkArgs: ['--version'], fetcher, signal, tell: () => {} }); return find(root);
  }
  const loginOf = (x, env) => ask(x, ['api', 'user', '--jq', '.login'], env);
  return {
    /** A sign-in that the person has in that program already. Only its name is looked at here. */
    async here() { const x = exe ?? await find(root) ?? EXE, l = await ask(x, ['auth', 'status', '--active', '--hostname', 'github.com'], own()).catch(() => ''); return /account (\S+)/.exec(l)?.[1] ?? null; },
    async use() { const x = exe ?? await find(root) ?? EXE, env = own(), token = await ask(x, ['auth', 'token', '--hostname', 'github.com'], env).catch(() => { throw new Error('That sign-in is not there any more. Sign in with a code.'); }); return { token, login: await loginOf(x, env) }; },
    async sign({ signal, tell }) {
      const x = await program(tell, signal); signal.throwIfAborted(); const dir = await mkdtemp(join(tmpdir(), 'ms-gh-')), env = own({ GH_CONFIG_DIR: dir, GH_BROWSER: process.platform === 'win32' ? 'rem' : 'true', BROWSER: 'true' });
      try {
        await new Promise((ok, no) => {
          const p = spawn(x, ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web', '--skip-ssh-key', '--insecure-storage'], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); let said = '';
          const hear = (c) => { said = (said + c).slice(-8000); const m = /\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/.exec(said); if (m) tell({ step: 'code', code: m[1], page: DEVICE }); }, end = () => p.kill(); p.stdout.on('data', hear); p.stderr.on('data', hear); signal.addEventListener('abort', end, { once: true });
          p.on('error', no); p.on('close', (c) => { signal.removeEventListener('abort', end); if (signal.aborted) no(signal.reason); else if (c === 0) ok(); else no(new Error(/expired|timed? ?out/i.test(said) ? 'That code has run out. Start again for a new one.' : /denied/i.test(said) ? 'You said no at GitHub, so nothing was connected.' : 'GitHub’s program could not sign in. Check the connection and try again.')); });
        });
        tell({ step: 'done', code: undefined }); return { token: await ask(x, ['auth', 'token', '--hostname', 'github.com'], env), login: await loginOf(x, env) };
      } finally { await rm(dir, { recursive: true, force: true, maxRetries: 4 }).catch(() => {}); } // its own copy of the sign-in goes at once
    },
  };
}
