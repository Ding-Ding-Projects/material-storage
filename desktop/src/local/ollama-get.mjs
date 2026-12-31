// Ollama without an installer: the published archive goes into the app's own folder after its sum
// is checked, and the app starts it. Nothing on the system changes, and removing it removes a folder.
import { spawn } from 'node:child_process';
import { readdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { asked, fetchProgram, get } from './published.mjs';

const WHO = 'Ollama', LATEST = 'https://api.github.com/repos/ollama/ollama/releases/latest';
const NAMES = {
  win32: { x64: ['ollama-windows-amd64.zip'], arm64: ['ollama-windows-arm64.zip'] },
  linux: { x64: ['ollama-linux-amd64.tar.zst', 'ollama-linux-amd64.tgz'], arm64: ['ollama-linux-arm64.tar.zst', 'ollama-linux-arm64.tgz'] },
};

export async function findOwn(root, platform = process.platform) {
  const name = platform === 'win32' ? 'ollama.exe' : 'ollama';
  for (const p of [join(root, 'now', name), join(root, 'now', 'bin', name)]) if (await stat(p).then((s) => s.isFile(), () => false)) return p;
  return undefined;
}

/** Where Ollama's own installer puts it. A program that was open before does not find it by its name alone. */
export async function findTheirs({ platform = process.platform, env = process.env } = {}) {
  const p = platform === 'win32' ? env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs', 'Ollama', 'ollama.exe') : platform === 'darwin' ? '/Applications/Ollama.app/Contents/Resources/ollama' : '/usr/local/bin/ollama';
  return p && (await stat(p).then((s) => s.isFile(), () => false)) ? p : undefined;
}

/** What would be fetched: the version, the size and the published sum. */
export async function plan({ fetcher = fetch, platform = process.platform, arch = process.arch } = {}) {
  const names = NAMES[platform]?.[arch];
  if (!names) throw new Error('There is no Ollama to fetch for this computer. Get it from ollama.com.');
  const r = await (await get(WHO, fetcher, LATEST, AbortSignal.timeout(30_000))).json();
  return asked(WHO, r, names.map((n) => r.assets?.find((x) => x.name === n)).find(Boolean));
}

export async function fetchOllama(root, { fetcher = fetch, tell, signal, platform = process.platform, arch = process.arch, check = true } = {}) {
  const p = await plan({ fetcher, platform, arch });
  return fetchProgram(root, [p], { who: WHO, licence: 'MIT', source: 'https://github.com/ollama/ollama', find: findOwn, checkArgs: check ? ['--version'] : undefined, fetcher, tell, signal, platform });
}

/** The copy this app fetched, and the process it runs while the app is open. */
export function createOwn({ root, fetcher, answers }) {
  let child, job, log = [], rest = '';
  const hear = (d) => { const l = (rest + d).split('\n'); rest = l.pop(); log = [...log, ...l.map((x) => x.trimEnd().slice(0, 1000)).filter(Boolean)].slice(-600); };
  const stop = () => { const c = child; child = undefined; c?.kill(); };
  process.once('exit', stop);
  return {
    async state() { const own = await findOwn(root()); return { own: !!own, ownVersion: own ? /^Ollama (\S+)/.exec(await readFile(join(root(), 'now', 'about.txt'), 'utf8').catch(() => ''))?.[1] : undefined, mine: !!child, job: job ? { step: job.step, done: job.done, total: job.total, error: job.error, state: job.state } : undefined }; },
    plan: () => plan({ fetcher }),
    get(then) {
      if (job?.state === 'running') return;
      const j = (job = { state: 'running', step: 'Starting', done: 0, total: 0, stop: new AbortController() });
      stop();
      fetchOllama(root(), { fetcher, signal: j.stop.signal, tell: (t) => Object.assign(j, t) }).then(async () => { j.step = 'Starting it'; await then?.(); j.state = 'done'; }).catch((e) => { j.state = j.stop.signal.aborted ? 'stopped' : 'failed'; j.error = j.state === 'failed' ? e.message : ''; });
    },
    cancel() { job?.stop?.abort(); },
    async start(command, env = {}) {
      if (child || await answers()) return;
      const c = (child = spawn(command ?? (await findOwn(root())) ?? (await findTheirs()) ?? 'ollama', ['serve'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, ...env } }));
      let said = '', failed;
      c.stderr.on('data', (d) => { said = (said + d).slice(-2000); hear(String(d)); });
      c.once('error', (e) => { failed = e; }); c.once('exit', () => { failed ??= new Error('ended'); if (child === c) child = undefined; });
      for (let i = 0; i < 100; i++) { if (failed) throw new Error(`Ollama did not start. ${said.trim().split('\n').at(-1)?.slice(0, 300) ?? ''}`.trim()); if (await answers()) return; await new Promise((r) => setTimeout(r, 200)); }
      stop(); throw new Error('Ollama was started but does not answer.');
    },
    stop,
    log: () => [...log, ...(rest ? [rest] : [])],
    async remove() { stop(); await new Promise((r) => setTimeout(r, 500)); await rm(join(root(), 'now'), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); job = undefined; },
    async partial() { for (const n of await readdir(root()).catch(() => [])) if (n.startsWith('.new-')) await rm(join(root(), n), { recursive: true, force: true }); },
  };
}
