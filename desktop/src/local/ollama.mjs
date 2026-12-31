// Talks to the Ollama on this computer, and only ever at the address in OLLAMA_URL (this computer
// unless the owner set another). When there is none, a person can have one fetched and started.
import os from 'node:os';
import { execFile } from 'node:child_process';
import { mkdir, readFile, rename, statfs, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { dataDir } from './where.mjs';
import { cards } from './graphics.mjs';
import { bring } from './bring.mjs';
import { createOwn, findTheirs } from './ollama-get.mjs';
import { createCoders, handOver, pastSettings, readLibrary, readSettings, readTags, recipe, saveSettings, serverEnv } from './ollama-more.mjs';

const MODEL = /^[a-z0-9][a-z0-9._-]*(\/[a-z0-9][a-z0-9._-]*){0,3}(:[a-z0-9._-]+)?$/i;
const TEXT_LIMIT = 200_000, AT_ONCE = 3;

/** Where a model's list of parts is: Ollama's own library, or Hugging Face, which speaks the same way. */
export function manifestOf(name) {
  const at = name.lastIndexOf(':'), cut = at > name.lastIndexOf('/') ? at : -1;
  const tag = cut < 0 ? 'latest' : name.slice(cut + 1), path = (cut < 0 ? name : name.slice(0, cut)).split('/');
  const hub = /^(hf\.co|huggingface\.co)$/i.test(path[0]);
  if (hub) path.shift(); else if (path.length > 2) { if (path[0] !== 'registry.ollama.ai') return undefined; path.shift(); }
  if (hub ? path.length !== 2 : path.length > 2) return undefined;
  return `https://${hub ? 'huggingface.co' : 'registry.ollama.ai'}/v2/${path.length === 1 ? `library/${path[0]}` : path.join('/')}/manifests/${tag}`;
}

export function createOllama({ url = process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434', fetcher = fetch, root = () => join(dataDir(), 'ollama') } = {}) {
  const here = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\]):11434\/?$/.test(url);
  const answering = () => fetcher(`${url}/api/version`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);
  const own = createOwn({ root, fetcher, answers: answering });
  const downloads = new Map();
  // The list outlives the app: what was still coming goes on, and what a person paused stays there to be gone on with.
  const listFile = () => join(root(), 'downloads.json'); let writing = Promise.resolve(), listed;
  const keep = () => (writing = writing.catch(() => {}).then(async () => { await mkdir(root(), { recursive: true }); await writeFile(`${listFile()}.new`, JSON.stringify([...downloads.values()].map(({ stop, parts, ...d }) => d))); await rename(`${listFile()}.new`, listFile()); }).catch(() => {}));
  const readList = () => (listed ??= readFile(listFile(), 'utf8').then(JSON.parse).then((l) => { for (const d of Array.isArray(l) ? l : []) if (MODEL.test(d?.name ?? '') && !downloads.has(d.name)) downloads.set(d.name, { ...d, state: ['running', 'waiting'].includes(d.state) ? 'waiting' : d.state, stop: new AbortController() }); }, () => {}).then(async () => { if ([...downloads.values()].some((d) => d.state === 'waiting') && await answering()) nextPull(); }));
  const chats = new Map();
  let nextChat = 0, making;
  const coders = createCoders({ url: url.replace(/\/$/, ''), root, get: (id) => bring().need(id) });
  const begun = async () => own.start(undefined, serverEnv(await readSettings(root())));

  /** Starts with the settings as they are. When Ollama cannot live with them, those of before come back. */
  async function begunOrBack() {
    try { await begun(); } catch (e) {
      const [was] = await pastSettings(root()); if (!was) throw e;
      await saveSettings(root(), was.settings); await begun();
      throw new Error(`Ollama did not start with those settings, so the ones before are back. ${e.message}`);
    }
  }

  /** Makes a model of your own, from one that is here or from a GGUF file. */
  function make(o) {
    if (making?.state === 'running') throw new Error('A model is already being made. Wait for it, or stop it.');
    const body = recipe(o, needModel), j = (making = { name: body.model, state: 'running', step: 'Starting', done: 0, total: 0, error: '', stop: new AbortController() });
    const tell = (x) => Object.assign(j, x), give = async (path) => ({ [path.split(/[\\/]/).pop()]: await handOver({ url, path, fetcher, signal: j.stop.signal, tell }) });
    (async () => {
      if (o.file) body.files = await give(o.file);
      if (o.adapter) body.adapters = await give(o.adapter);
      j.done = j.total = 0;
      await lines(await call('/api/create', body, 'POST', j.stop.signal), (l) => { if (l.error) throw new Error(l.error); tell({ step: String(l.status ?? j.step), done: l.completed ?? 0, total: l.total ?? 0 }); });
      if (j.step !== 'success') throw new Error('Ollama ended before the model was made.');
      j.state = 'done';
    })().catch((e) => { j.state = j.stop.signal.aborted ? 'stopped' : 'failed'; j.error = j.state === 'failed' ? e.message : ''; });
  }
  // What was read last is kept, so that the list still opens without a connection, with its date on it.
  const kept = new Map();
  async function published(key, at, read, again) {
    const file = join(root(), 'library', `${key}.json`), was = kept.get(key) ?? await readFile(file, 'utf8').then(JSON.parse).then((x) => (Array.isArray(x?.list) && x.at > 0 ? x : undefined), () => undefined);
    if (was && !again && Date.now() - was.at < 3_600_000) { kept.set(key, was); return was; }
    try {
      let r; try { r = await fetcher(at, { signal: AbortSignal.timeout(30_000), headers: { accept: 'text/html' } }); } catch { throw new Error('The Ollama library could not be reached. Check the connection.'); }
      if (!r.ok) throw new Error(`The Ollama library answered ${r.status}.`);
      const list = read(await r.text());
      if (!list.length) throw new Error('The Ollama library page could not be read. Write the name instead.');
      const now = { at: Date.now(), list }; kept.set(key, now);
      await mkdir(join(root(), 'library'), { recursive: true }).then(() => writeFile(`${file}.new`, JSON.stringify(now))).then(() => rename(`${file}.new`, file)).catch(() => {});
      return now;
    } catch (e) { if (!was) throw e; return { ...was, old: e.message }; }
  }
  const names = (again) => published('names', 'https://ollama.com/library', readLibrary, again);
  const tagsOf = (name, again) => { if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,79}$/.test(name)) throw new Error('That is not a model name.'); return published(`tags-${name}`, `https://ollama.com/library/${name}/tags`, (p) => readTags(p, name), again); };

  async function call(path, body, method = body ? 'POST' : 'GET', signal = AbortSignal.timeout(10_000)) {
    let res;
    try { res = await fetcher(`${url}${path}`, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, signal }); }
    catch (e) { throw new Error(e.name === 'AbortError' ? 'Stopped.' : `Ollama did not answer at ${url}.`); }
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Ollama answered ${res.status}.`);
    return res;
  }

  /** Reads one JSON object per line. */
  async function lines(res, each) {
    let rest = '';
    const decoder = new TextDecoder();
    for await (const chunk of res.body) {
      rest += decoder.decode(chunk, { stream: true });
      const parts = rest.split('\n');
      rest = parts.pop();
      for (const p of parts) if (p.trim()) each(JSON.parse(p));
    }
    if (rest.trim()) each(JSON.parse(rest));
  }

  const installed = async () => !!(await findTheirs()) || new Promise((ok) => execFile('ollama', ['--version'], { timeout: 5000, windowsHide: true }, (e) => ok(!e)));
  const computer = async () => ({ memory: os.totalmem(), free: os.freemem(), cards: await cards(), threads: os.cpus().length, disk: await statfs(process.env.OLLAMA_MODELS || os.homedir()).then((d) => d.bavail * d.bsize, () => undefined) });
  /** What would be downloaded, added up from the published list of parts. */
  async function sizeOf(name) {
    const url = manifestOf(name);
    if (!url) throw new Error('The size of that one is not published.');
    let res; try { res = await fetcher(url, { headers: { accept: 'application/vnd.docker.distribution.manifest.v2+json' }, signal: AbortSignal.timeout(20_000) }); } catch { throw new Error('The size could not be asked. Check the connection.'); }
    if (res.status === 404 || res.status === 401 || res.status === 400) throw new Error('There is no model with that name and tag.');
    if (!res.ok) throw new Error(`The library answered ${res.status}.`);
    const m = await res.json(), size = [m.config, ...(m.layers ?? [])].reduce((n, l) => n + (Number(l?.size) || 0), 0);
    if (!size) throw new Error('The size of that one is not published.');
    return size;
  }
  const needModel = (name) => { if (typeof name !== 'string' || name.length > 120 || !MODEL.test(name)) throw new Error('That is not a model name.'); return name; };

  async function status() {
    try {
      const [version, tags, ps] = await Promise.all(['/api/version', '/api/tags', '/api/ps'].map(async (p) => (await call(p)).json()));
      return {
        running: true, installed: true, here, ...(await own.state()), url, version: String(version.version ?? ''), computer: await computer(),
        models: (tags.models ?? []).map((m) => ({ name: m.name, size: m.size, modified: m.modified_at, params: m.details?.parameter_size ?? '' })),
        loaded: (ps.models ?? []).map((m) => ({ name: m.name, size: m.size, graphics: m.size_vram ?? 0, until: m.expires_at, context: m.context_length })),
      };
    } catch (e) {
      const mine = await own.state();
      return { running: false, installed: mine.own || await installed(), here, ...mine, url, error: e.message, computer: await computer(), models: [], loaded: [] };
    }
  }

  function pull(name) {
    needModel(name);
    if (['running', 'waiting'].includes(downloads.get(name)?.state)) return;
    if (downloads.size >= 200) throw new Error('Two hundred downloads are listed. Clear some first.');
    const was = downloads.get(name);
    // Ollama goes on where it stopped, so the figures stay as they were until it says more.
    downloads.set(name, { name, state: 'waiting', step: 'Waiting', done: was?.state === 'stopped' ? was.done : 0, total: was?.state === 'stopped' ? was.total : 0, error: '', added: was?.added ?? Date.now(), stop: new AbortController() });
    nextPull(); void keep();
  }
  /** Starts the next ones in line, so that a long list is worked through by itself. */
  function nextPull() {
    const all = [...downloads.values()], room = AT_ONCE - all.filter((d) => d.state === 'running').length;
    for (const d of all.filter((x) => x.state === 'waiting').slice(0, Math.max(0, room))) begin(d);
  }
  function begin(d) {
    const { name } = d; d.state = 'running'; d.step = 'Starting'; const parts = new Map(); let told = 0;
    call('/api/pull', { model: name, stream: true }, 'POST', d.stop.signal)
      .then((res) => lines(res, (l) => {
        if (l.error) throw new Error(l.error);
        d.step = String(l.status ?? d.step);
        // A model comes in parts, and each line tells of one, so they are added up.
        if (l.total) { parts.set(l.digest ?? 'all', [l.completed ?? 0, l.total]); d.total = 0; d.done = 0; for (const [got, all] of parts.values()) { d.done += got; d.total += all; } if (Date.now() - told > 5000) { told = Date.now(); void keep(); } }
      }))
      .then(() => { if (d.step !== 'success') throw new Error('The download ended early.'); d.state = 'done'; })
      .catch((e) => { d.state = d.stop.signal.aborted ? 'stopped' : 'failed'; d.error = d.state === 'failed' ? e.message : ''; })
      .finally(() => { nextPull(); void keep(); });
  }

  function chat(model, messages, done) {
    needModel(model);
    const clean = (Array.isArray(messages) ? messages : []).slice(-60).filter((m) => ['user', 'assistant', 'system'].includes(m?.role) && typeof m.content === 'string').map((m) => ({ role: m.role, content: m.content, ...(Array.isArray(m.images) ? { images: m.images.filter((x) => typeof x === 'string' && x.length < 14_000_000).slice(0, 8) } : {}) }));
    if (!clean.length) throw new Error('Write a message first.');
    for (const [id, c] of chats) if (c.done) chats.delete(id);
    if (chats.size >= 4) throw new Error('Four answers are already being written.');
    const id = ++nextChat;
    const c = { text: '', done: false, error: '', tokens: 0, ms: 0, stop: new AbortController() };
    chats.set(id, c);
    call('/api/chat', { model, messages: clean, stream: true }, 'POST', c.stop.signal)
      .then((res) => lines(res, (l) => {
        if (l.error) throw new Error(l.error);
        c.text += l.message?.content ?? '';
        if (l.done) { c.read = l.prompt_eval_count ?? 0; c.tokens = l.eval_count ?? 0; c.ms = Math.round((l.eval_duration ?? 0) / 1e6); }
        if (c.text.length > TEXT_LIMIT) c.stop.abort();
      }))
      .catch((e) => { if (!c.stop.signal.aborted) c.error = e.message; })
      .finally(() => { c.done = true; if (typeof done === 'function') done({ in: c.read, out: c.tokens }); });
    return { id };
  }

  async function run(op) {
    const ok = (value = {}) => ({ ok: true, output: JSON.stringify(value) });
    try {
      if (/^ollama-(downloads|pull|cancel|clear)$/.test(op.op)) await readList();
      switch (op.op) {
        case 'ollama-status': return ok(await status());
        case 'ollama-get-plan': return ok(await own.plan());
        case 'ollama-get': if (!here) throw new Error('OLLAMA_URL names another place, so there is nothing to fetch for this computer.'); own.get(begun); return ok();
        case 'ollama-get-stop': own.cancel(); return ok();
        case 'ollama-start': if (!here) throw new Error('OLLAMA_URL names another place, so it cannot be started from here.'); await begun(); return ok();
        case 'ollama-stop': own.stop(); return ok();
        case 'ollama-log': return ok(own.log());
        case 'ollama-settings': return ok(await readSettings(root()));
        case 'ollama-settings-save': return ok(await saveSettings(root(), op.settings));
        case 'ollama-settings-was': return ok(await pastSettings(root()));
        case 'ollama-restart': if (!(await own.state()).mine) throw new Error('This Ollama was not started here, so it cannot be restarted from here.'); own.stop(); for (let i = 0; i < 50 && await answering(); i++) await new Promise((r) => setTimeout(r, 100)); await begunOrBack(); return ok();
        case 'ollama-make': make(op); return ok();
        case 'ollama-making': { if (!making) return ok(null); const { stop, ...rest } = making; return ok(rest); }
        case 'ollama-make-stop': making?.stop.abort(); return ok();
        case 'ollama-show': { const r = await (await call('/api/show', { model: needModel(op.name) })).json(); return ok({ modelfile: String(r.modelfile ?? '').slice(0, 100_000), system: r.system, parameters: r.parameters, license: String(r.license ?? '').slice(0, 20_000), details: r.details, can: r.capabilities }); }
        case 'ollama-library': return ok(await names(op.again === true));
        case 'ollama-tags': return ok(await tagsOf(op.name, op.again === true));
        case 'ollama-coders': return ok(await coders.list());
        case 'ollama-program-save': return ok(await coders.save(op.program));
        case 'ollama-program-remove': await coders.remove(op.id); return ok();
        case 'ollama-code-look': return ok(await coders.look({ id: op.id, model: needModel(op.model) }));
        case 'ollama-code': await coders.open({ id: op.id, model: needModel(op.model), folder: op.folder }); return ok();
        case 'ollama-remove': await own.remove(); return ok();
        case 'ollama-downloads': return ok([...downloads.values()].map(({ stop, ...d }) => d));
        case 'ollama-pull': pull(op.name); return ok();
        case 'ollama-cancel': { const d = downloads.get(op.name); if (d?.state === 'waiting') { d.state = 'stopped'; void keep(); } else d?.stop.abort(); return ok(); }
        case 'ollama-size': return ok({ size: await sizeOf(needModel(op.name)) });
        case 'ollama-clear': if (!['running', 'waiting'].includes(downloads.get(op.name)?.state)) { downloads.delete(op.name); void keep(); } return ok();
        case 'ollama-delete': await call('/api/delete', { model: needModel(op.name) }, 'DELETE'); return ok();
        case 'ollama-unload': await call('/api/generate', { model: needModel(op.name), keep_alive: 0 }); return ok();
        case 'ollama-chat': return ok(chat(op.model, op.messages, op.done));
        case 'ollama-chat-poll': {
          const c = chats.get(op.id);
          if (!c) return { ok: false, output: '', error: 'That answer is no longer kept.' };
          const { stop, ...rest } = c;
          return ok(rest);
        }
        case 'ollama-chat-stop': chats.get(op.id)?.stop.abort(); return ok();
        default: return { ok: false, output: '', error: 'That action is not allowed.' };
      }
    } catch (e) {
      return { ok: false, output: '', error: e.message };
    }
  }

  return { run };
}

let shared;
export const runOllama = (op) => (shared ??= createOllama()).run(op);
