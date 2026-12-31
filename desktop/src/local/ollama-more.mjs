// What Ollama can do beyond downloading and chatting: making a model of your own, how its server
// runs, the names in its library, and starting a coding agent that answers with one of its models.
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { delimiter, extname, isAbsolute, join } from 'node:path';
import { Readable } from 'node:stream';

const num = (v, min, max, usual) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Math.min(max, Math.max(min, Number(v))) : usual);
export const USUAL = { network: false, awake: 5, loaded: 0, together: 0, context: 0, flash: false, cache: 'f16', models: '' };

export function cleanSettings(s = {}) {
  const models = typeof s.models === 'string' && isAbsolute(s.models) && s.models.length < 400 && !/[\0\r\n]/.test(s.models) ? s.models : '';
  return { network: s.network === true, awake: Math.round(num(s.awake, -1, 1440, USUAL.awake)), loaded: Math.round(num(s.loaded, 0, 16, 0)), together: Math.round(num(s.together, 0, 16, 0)), context: Math.round(num(s.context, 0, 1_048_576, 0)), flash: s.flash === true, cache: ['f16', 'q8_0', 'q4_0'].includes(s.cache) ? s.cache : 'f16', models };
}
/** The settings as the names Ollama reads. What is left at its usual value is left to Ollama. */
export function serverEnv(s) {
  const e = { OLLAMA_HOST: s.network ? '0.0.0.0:11434' : '127.0.0.1:11434', OLLAMA_KEEP_ALIVE: s.awake < 0 ? '-1' : `${s.awake}m` };
  if (s.loaded) e.OLLAMA_MAX_LOADED_MODELS = String(s.loaded);
  if (s.together) e.OLLAMA_NUM_PARALLEL = String(s.together);
  if (s.context) e.OLLAMA_CONTEXT_LENGTH = String(s.context);
  if (s.flash || s.cache !== 'f16') e.OLLAMA_FLASH_ATTENTION = '1';
  if (s.cache !== 'f16') e.OLLAMA_KV_CACHE_TYPE = s.cache;
  if (s.models) e.OLLAMA_MODELS = s.models;
  return e;
}
export const readSettings = async (root) => cleanSettings(await readFile(join(root, 'server.json'), 'utf8').then(JSON.parse, () => ({})));
const wasFile = (root) => join(root, 'server-was.json');
/** The settings of before, newest first, each with the time it was replaced. */
export const pastSettings = async (root) => { const l = await readFile(wasFile(root), 'utf8').then(JSON.parse, () => []); return (Array.isArray(l) ? l : []).filter((x) => x?.at > 0).map((x) => ({ at: x.at, settings: cleanSettings(x.settings) })); };
export async function saveSettings(root, s) {
  const c = cleanSettings(s), now = await readSettings(root); await mkdir(root, { recursive: true });
  if (JSON.stringify(now) !== JSON.stringify(c)) await writeFile(wasFile(root), JSON.stringify([{ at: Date.now(), settings: now }, ...await pastSettings(root)].slice(0, 10)));
  await writeFile(join(root, 'server.json'), JSON.stringify(c)); return c;
}

/** What is asked of Ollama for a model of your own, from what a person filled in. */
export function recipe(o, needModel) {
  const p = o.settings ?? {}, parameters = {};
  if (p.temperature !== undefined) parameters.temperature = num(p.temperature, 0, 2, 0.8);
  if (p.context) parameters.num_ctx = Math.round(num(p.context, 256, 1_048_576, 4096));
  if (p.repeat !== undefined) parameters.repeat_penalty = num(p.repeat, 0.5, 2, 1.1);
  const stop = (Array.isArray(p.stop) ? p.stop : []).filter((x) => typeof x === 'string' && x).map((x) => x.slice(0, 200)).slice(0, 12);
  if (stop.length) parameters.stop = stop;
  const body = { model: needModel(o.name), stream: true };
  if (!o.file) body.from = needModel(o.from);
  if (typeof o.system === 'string' && o.system.trim()) body.system = o.system.trim().slice(0, 50_000);
  if (Object.keys(parameters).length) body.parameters = parameters;
  return body;
}

async function gguf(path) {
  if (typeof path !== 'string' || !isAbsolute(path) || extname(path).toLowerCase() !== '.gguf') throw new Error('Choose a file that ends in .gguf.');
  const s = await stat(path).catch(() => undefined);
  if (!s?.isFile()) throw new Error('That file is not there.');
  const h = await new Promise((ok, no) => { const r = createReadStream(path, { start: 0, end: 3 }); let b = Buffer.alloc(0); r.on('data', (d) => { b = Buffer.concat([b, d]); }); r.on('end', () => ok(b)); r.on('error', no); });
  if (h.toString('latin1') !== 'GGUF') throw new Error('That is not a GGUF file.');
  return s.size;
}
/** Hands a file to Ollama under its sum, and says how far it is. */
export async function handOver({ url, path, fetcher = fetch, signal, tell = () => {} }) {
  const total = await gguf(path), sum = createHash('sha256'); let done = 0;
  for await (const d of createReadStream(path, { signal, highWaterMark: 1 << 20 })) { sum.update(d); done += d.length; tell({ step: 'Reading the file', done, total }); }
  const digest = `sha256:${sum.digest('hex')}`, at = `${url}/api/blobs/${digest}`;
  if ((await fetcher(at, { method: 'HEAD', signal })).ok) return digest;
  done = 0;
  const count = async function* () { for await (const d of createReadStream(path, { highWaterMark: 1 << 20 })) { done += d.length; tell({ step: 'Copying the file', done, total }); yield d; } };
  const r = await fetcher(at, { method: 'POST', body: Readable.toWeb(Readable.from(count())), duplex: 'half', signal });
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `Ollama answered ${r.status}.`);
  return digest;
}

const text = (s) => s.replace(/<[^>]*>/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const USES = ['tools', 'vision', 'thinking', 'embedding', 'audio', 'cloud', 'image', 'code', 'insert'];
/** Reads the names, sizes and uses from the page Ollama publishes its library on. */
export function readLibrary(page) {
  const out = new Map();
  for (const part of String(page).split(/(?=<a\b[^>]*href="\/library\/)/i).slice(1)) {
    const name = /^<a\b[^>]*href="\/library\/([a-z0-9][a-z0-9._-]*)"/i.exec(part)?.[1];
    if (!name || out.has(name)) continue;
    // What stands between two names, piece by piece: how the page is built changes more often than its words.
    const bits = part.slice(0, 12_000).replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, ' ').split(/<[^>]+>/).map(text).filter(Boolean), all = bits.join(' ');
    out.set(name, {
      name, about: (bits.find((x) => x.length > 24 && /\s\S+\s/.test(x)) ?? '').slice(0, 400),
      sizes: [...new Set(bits.filter((x) => /^(e?\d+(\.\d+)?x?)*\d+(\.\d+)?[bm]$|^e\d+b$/.test(x)))], can: [...new Set(bits.map((x) => x.toLowerCase()).filter((x) => USES.includes(x)))],
      pulls: /([\d.,]+\s?[KMB]?)\s+(?:Pulls|Downloads)\b/i.exec(all)?.[1] ?? '', updated: /Updated\s+(.{1,30}?\bago|yesterday|today)/i.exec(all)?.[1] ?? '',
    });
  }
  return [...out.values()];
}

const UNIT = { KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12 };
/** Reads every tag of one model from the page that lists them. A tag may stand there twice, for small and wide screens. */
export function readTags(page, model) {
  const out = new Map();
  for (const part of String(page).split(/(?=<a\b[^>]*href="\/library\/[^":]+:)/i).slice(1)) {
    const [, name, tag] = /^<a\b[^>]*href="\/library\/([a-z0-9._-]+):([a-z0-9._-]+)"/i.exec(part) ?? [];
    if (name !== model) continue;
    const bits = part.slice(0, 8000).replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, ' ').split(/<[^>]+>/).map(text).filter(Boolean), all = bits.join(' '), was = out.get(tag) ?? {};
    const size = /(?:^|\s)(\d+(?:\.\d+)?)\s?([KMGT]B)\b/.exec(all), input = bits.map((x) => x.replace(/\s*input$/i, '')).find((x) => /^(text|image|audio|video)(,\s*(text|image|audio|video))*$/i.test(x));
    out.set(tag, {
      tag, size: was.size || (size ? Math.round(Number(size[1]) * UNIT[size[2]]) : 0), context: was.context || (/(\d+(?:\.\d+)?[KM]?)\s+context/i.exec(all)?.[1] ?? bits.find((x) => /^\d+(\.\d+)?[KM]$/.test(x)) ?? ''),
      input: was.input || (input ?? ''), id: was.id || (/\b[0-9a-f]{12}\b/.exec(all)?.[0] ?? ''), updated: was.updated || (/\b(\d+ \w+ ago|yesterday|today)\b/i.exec(all)?.[1] ?? ''),
    });
  }
  return [...out.values()];
}

/** The coding agents that can answer with a model on this computer, and how each is told to. */
export const CODERS = [
  { id: 'claude', name: 'Claude Code', program: 'claude', args: (m) => ['--model', m], env: (url) => ({ ANTHROPIC_BASE_URL: url, ANTHROPIC_AUTH_TOKEN: 'ollama', ANTHROPIC_API_KEY: '' }), site: 'https://docs.ollama.com/integrations/claude-code' },
  { id: 'codex', name: 'Codex', program: 'codex', args: (m) => ['--oss', '-m', m], env: (url) => ({ CODEX_OSS_BASE_URL: `${url}/v1` }), site: 'https://docs.ollama.com/integrations/codex' },
  { id: 'opencode', name: 'OpenCode', program: 'opencode', args: (m) => ['-m', `ollama/${m}`], env: (url, m) => ({ OPENCODE_CONFIG_CONTENT: JSON.stringify({ provider: { ollama: { npm: '@ai-sdk/openai-compatible', name: 'Ollama', options: { baseURL: `${url}/v1` }, models: { [m]: { name: m } } } } }) }), site: 'https://docs.ollama.com/integrations/opencode' },
];
export async function findProgram(name, { path = process.env.PATH ?? '', platform = process.platform } = {}) {
  const ends = platform === 'win32' ? ['.exe', '.cmd', '.bat'] : [''];
  for (const d of path.split(delimiter).filter(isAbsolute)) for (const e of ends) { const p = join(d, name + e); if (await access(p).then(() => true, () => false)) return p; }
  return undefined;
}
const marked = (s) => s.replace(/[()\][%!^"`<>&|;,*?]/g, '^$&');
const TERMINALS = [['x-terminal-emulator', ['-e']], ['gnome-terminal', ['--']], ['konsole', ['-e']], ['xterm', ['-e']]];
const ARG = /^[A-Za-z0-9._\-/:=@+,\\~]+$/, putIn = (s, url, model) => s.replaceAll('{model}', model).replaceAll('{address}', url);
/** A program of a person's own, put right or refused. Its arguments hold no sign a terminal reads as something else. */
export function cleanProgram(o, platform = process.platform) {
  const name = String(o?.name ?? '').trim().slice(0, 60), program = String(o?.program ?? '').trim();
  if (!name) throw new Error('Give the program a name.');
  if (!isAbsolute(program) || (platform === 'win32' && (!/\.(exe|cmd|bat)$/i.test(program) || /["%]/.test(program)))) throw new Error('Choose the program itself, by its full path.');
  const args = (Array.isArray(o.args) ? o.args : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 40), bad = args.find((x) => !ARG.test(putIn(x, 'http://a', 'a')) || x.length > 300);
  if (bad) throw new Error(`The argument ${bad} holds a sign that cannot be passed on.`);
  const env = {};
  for (const [k, v] of Object.entries(o.env ?? {}).slice(0, 40)) { if (!/^[A-Za-z_][A-Za-z0-9_]{0,80}$/.test(k) || /^(path|pathext|comspec|systemroot|ld_.*|dyld_.*|node_options)$/i.test(k)) throw new Error(`"${k}" is not a name for a variable.`); env[k] = String(v).replace(/[\0\r\n]/g, '').slice(0, 2000); }
  return { id: /^own-[a-z0-9]{8}$/.test(o.id) ? o.id : `own-${randomBytes(4).toString('hex')}`, name, program, args, env };
}
export function createCoders({ url, find = findProgram, start = spawn, platform = process.platform, root, get } = {}) {
  const file = () => join(root(), 'programs.json'), mine = async () => (root ? await readFile(file(), 'utf8').then(JSON.parse).then((l) => (Array.isArray(l) ? l : []), () => []) : []);
  const keep = async (l) => { await mkdir(root(), { recursive: true }); await writeFile(`${file()}.new`, JSON.stringify(l)); await rename(`${file()}.new`, file()); };
  const known = async (id) => { const own = (await mine()).find((x) => x.id === id); return own ? { ...own, own: true, args: (m) => own.args.map((a) => putIn(a, url, m)), env: (u, m) => Object.fromEntries(Object.entries(own.env).map(([k, v]) => [k, putIn(v, u, m)])) } : CODERS.find((x) => x.id === id); };
  const where = (c) => (c.own ? stat(c.program).then((s) => (s.isFile() ? c.program : undefined), () => undefined) : find(c.program));
  return {
    async list() { return Promise.all([...CODERS, ...(await mine()).map((x) => ({ ...x, own: true }))].map(async (c) => ({ id: c.id, name: c.name, site: c.site, ...(c.own ? { own: true, program: c.program, args: c.args, env: c.env } : {}), here: !!(await where(c)) }))); },
    async save(o) { const c = cleanProgram(o, platform), l = await mine(), i = l.findIndex((x) => x.id === c.id); if (i < 0 && l.length >= 50) throw new Error('Fifty programs are listed. Remove one first.'); if (i < 0) l.push(c); else l[i] = c; await keep(l); return c; },
    async remove(id) { await keep((await mine()).filter((x) => x.id !== id)); },
    /** What a start would run, word for word, before it does. */
    async look({ id, model }) { const c = await known(id); if (!c) throw new Error('That agent is not known here.'); return { program: await where(c) ?? c.program, args: c.args(model), env: c.env(url, model) }; },
    /** Opens a terminal window in the folder with the agent in it. The window is the person's own. */
    async open({ id, model, folder }) {
      const c = await known(id); if (!c) throw new Error('That agent is not known here.');
      if (typeof folder !== 'string' || !isAbsolute(folder) || !(await stat(folder).then((s) => s.isDirectory(), () => false))) throw new Error('Choose the folder it works in.');
      let program = await where(c); if (!program && !c.own && get) { await get(c.id); program = await where(c); } if (!program) throw new Error(`${c.name} is not on this computer.`);
      const env = { ...process.env, ...c.env(url, model) }; let command, args;
      // The model's name was checked before: letters, digits and . _ - / : only, so it needs no quotes.
      if (platform === 'win32') { // Whole paths, so that nothing lying in the chosen folder is run in place of the agent.
        const cmd = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe'); env.NoDefaultCurrentDirectoryInExePath = '1';
        command = cmd; // The first cmd must see the second one's words as plain text, so each sign it knows is marked.
        args = ['/d', '/c', 'start', '""', `"${cmd}"`, '/d', '/k', marked(`""${program}" ${c.args(model).join(' ')}"`)]; } else {
        for (const [t, a] of TERMINALS) if (!command && await find(t)) { command = t; args = [...a, program, ...c.args(model)]; }
        if (!command) throw new Error('No terminal program was found on this computer.');
      }
      await new Promise((ok, no) => { const p = start(command, args, { cwd: folder, env, detached: true, stdio: 'ignore', ...(platform === 'win32' ? { windowsVerbatimArguments: true, windowsHide: true } : {}) }); p.once('error', no); p.once('spawn', () => { p.unref(); ok(); }); });
    },
  };
}
