// A stand-in for Ollama: making a model, handing over a file, how the server is started, its
// library page and the coding agents. The real program is tried in GitHub Actions.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readCards } from '../src/local/graphics.mjs';
import { createOllama } from '../src/local/ollama.mjs';
import { cleanProgram, cleanSettings, createCoders, readLibrary, readTags, serverEnv } from '../src/local/ollama-more.mjs';

const dir = mkdtempSync(join(tmpdir(), 'mhf-make-')), file = join(dir, 'mine.gguf'), data = Buffer.concat([Buffer.from('GGUF'), Buffer.alloc(3_000_000, 7)]);
writeFileSync(file, data); writeFileSync(join(dir, 'not.gguf'), 'hello');
const digest = `sha256:${createHash('sha256').update(data).digest('hex')}`;
const answer = (r) => { assert.ok(r.ok, r.error); return JSON.parse(r.output); };

test('a model of your own is made from one here or from a file, which is handed over once', async (t) => {
  const made = [], blobs = new Map();
  const s = createServer((q, r) => { const parts = []; q.on('data', (d) => parts.push(d)); q.on('end', () => {
    const body = Buffer.concat(parts), at = /^\/api\/blobs\/(.+)$/.exec(q.url)?.[1];
    if (at) { if (q.method === 'POST') blobs.set(at, body); r.statusCode = q.method === 'POST' ? 201 : blobs.has(at) ? 200 : 404; return r.end(); }
    if (q.url === '/api/create') { made.push(JSON.parse(body)); return r.end('{"status":"writing manifest"}\n{"status":"success"}\n'); }
    if (q.url === '/api/show') return r.end('{"modelfile":"FROM demo","capabilities":["completion"]}');
    r.statusCode = 404; r.end('{}');
  }); });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); t.after(() => s.close());
  const o = createOllama({ url: `http://127.0.0.1:${s.address().port}`, root: () => join(dir, 'data') });
  const finish = async () => { for (let i = 0; i < 200; i++) { const m = answer(await o.run({ op: 'ollama-making' })); if (m.state !== 'running') return m; await new Promise((ok) => setTimeout(ok, 15)); } };
  answer(await o.run({ op: 'ollama-make', name: 'dimsum', from: 'demo:1b', system: ' You know every dish. ', settings: { temperature: 0.6, context: 16384, repeat: 1.1, stop: ['<|im_end|>', ''] } }));
  assert.equal((await finish()).state, 'done');
  assert.deepEqual(made[0], { model: 'dimsum', stream: true, from: 'demo:1b', system: 'You know every dish.', parameters: { temperature: 0.6, num_ctx: 16384, repeat_penalty: 1.1, stop: ['<|im_end|>'] } });
  for (let i = 0; i < 2; i++) { answer(await o.run({ op: 'ollama-make', name: 'mine', file })); assert.equal((await finish()).state, 'done'); }
  assert.deepEqual(made[2], { model: 'mine', stream: true, files: { 'mine.gguf': digest } });
  assert.deepEqual([...blobs.keys()], [digest]); assert.equal(blobs.get(digest).length, data.length);
  answer(await o.run({ op: 'ollama-make', name: 'mine', file: join(dir, 'not.gguf') })); assert.match((await finish()).error, /not a GGUF/);
  assert.match((await o.run({ op: 'ollama-make', name: 'bad name', from: 'demo' })).error, /not a model name/);
  assert.equal(answer(await o.run({ op: 'ollama-show', name: 'mine' })).modelfile, 'FROM demo');
  assert.match((await o.run({ op: 'ollama-restart' })).error, /not started here/);
});

test('the server gets the settings a person made, and odd ones are put right', async () => {
  assert.deepEqual(serverEnv(cleanSettings({})), { OLLAMA_HOST: '127.0.0.1:11434', OLLAMA_KEEP_ALIVE: '5m' });
  assert.deepEqual(serverEnv(cleanSettings({ network: true, awake: -1, loaded: 2, together: 4, context: 8192, cache: 'q8_0', models: dir })), { OLLAMA_HOST: '0.0.0.0:11434', OLLAMA_KEEP_ALIVE: '-1', OLLAMA_MAX_LOADED_MODELS: '2', OLLAMA_NUM_PARALLEL: '4', OLLAMA_CONTEXT_LENGTH: '8192', OLLAMA_FLASH_ATTENTION: '1', OLLAMA_KV_CACHE_TYPE: 'q8_0', OLLAMA_MODELS: dir });
  assert.deepEqual(cleanSettings({ network: 'yes', awake: 'x', loaded: 99, cache: 'rm', models: 'here' }), { network: false, awake: 5, loaded: 16, together: 0, context: 0, flash: false, cache: 'f16', models: '' });
  const o = createOllama({ url: 'http://127.0.0.1:1', root: () => join(dir, 'kept') });
  answer(await o.run({ op: 'ollama-settings-save', settings: { together: 3 } })); assert.equal(answer(await o.run({ op: 'ollama-settings' })).together, 3);
  answer(await o.run({ op: 'ollama-settings-save', settings: { together: 4 } })); answer(await o.run({ op: 'ollama-settings-save', settings: { together: 4 } }));
  assert.deepEqual(answer(await o.run({ op: 'ollama-settings-was' })).map((x) => x.settings.together), [3, 0]);
});

test('the library page is read into names, sizes and uses', async () => {
  const page = `<ul><li x-test-model><a href="/library/qwen3" class="group"><h2><span x-test-search-response-title>qwen3</span></h2><p class="max-w-lg">Qwen3 is the newest &amp; largest family of models.</p><span x-test-capability class="a">tools</span><span x-test-capability>thinking</span><span x-test-size class="b">0.6b</span><span x-test-size>8b</span><p><span>12M</span><span>&nbsp;Pulls</span></p>Updated <span x-test-updated>2 months ago</span></a></li><li><a href="/library/all-minilm"><p>Embedding models on very large sentence sets.</p></a></li></ul><a href="/library/qwen3">again</a>`;
  assert.deepEqual(readLibrary(page), [{ name: 'qwen3', about: 'Qwen3 is the newest & largest family of models.', sizes: ['0.6b', '8b'], can: ['tools', 'thinking'], pulls: '12M', updated: '2 months ago' }, { name: 'all-minilm', about: 'Embedding models on very large sentence sets.', sizes: [], can: [], pulls: '', updated: '' }]);
  let asked = 0; const o = createOllama({ url: 'http://127.0.0.1:1', root: () => dir, fetcher: async () => { asked++; return new Response(page); } });
  assert.equal(answer(await o.run({ op: 'ollama-library' })).list.length, 2); await o.run({ op: 'ollama-library' }); assert.equal(asked, 1);
});

test('a coding agent opens in its own window, told to use the model here', async () => {
  const began = [], start = (c, a, o) => { began.push([c, a, o]); const e = new EventEmitter(); e.unref = () => {}; setImmediate(() => e.emit('spawn')); return e; };
  const c = createCoders({ url: 'http://127.0.0.1:11434', platform: 'win32', find: async (n) => (n === 'claude' ? 'C:\\a&b\\claude.cmd' : undefined), start });
  assert.deepEqual((await c.list()).map((x) => [x.id, x.here]), [['claude', true], ['codex', false], ['opencode', false]]);
  await c.open({ id: 'claude', model: 'qwen3:8b', folder: dir });
  assert.equal(began[0][1].at(-1), '^"^"C:\\a^&b\\claude.cmd^" --model qwen3:8b^"'); assert.equal(began[0][2].cwd, dir); assert.equal(began[0][2].env.ANTHROPIC_BASE_URL, 'http://127.0.0.1:11434');
  await assert.rejects(c.open({ id: 'codex', model: 'a', folder: dir }), /not on this computer/);
  await assert.rejects(c.open({ id: 'claude', model: 'a', folder: 'x' }), /Choose the folder/);
});

test('every tag of a model is read once, with its size, and the last list opens without a connection', async () => {
  const row = (tag, size, ctx) => `<a href="/library/qwen3:${tag}" class="md:hidden"><span>qwen3:${tag}</span><span class="font-mono">500a1f067a9f</span> • ${size ? `${size} • ` : ''}${ctx} context window • Text input • 6 months ago</a><div><a href="/library/qwen3:${tag}">qwen3:${tag}</a><p>${size || '-'}</p><p>${ctx}</p><p>Text</p></div>`;
  const page = `<nav><a href="/library/qwen3">qwen3</a></nav>${row('8b-q4_K_M', '5.2GB', '40K')}${row('0.6b', '523MB', '40K')}${row('480b-cloud', '', '256K')}<a href="/library/other:1b">other:1b 1.0GB</a>`;
  const want = [{ tag: '8b-q4_K_M', size: 5.2e9, context: '40K', input: 'Text', id: '500a1f067a9f', updated: '6 months ago' }, { tag: '0.6b', size: 5.23e8, context: '40K', input: 'Text', id: '500a1f067a9f', updated: '6 months ago' }, { tag: '480b-cloud', size: 0, context: '256K', input: 'Text', id: '500a1f067a9f', updated: '6 months ago' }];
  assert.deepEqual(readTags(page, 'qwen3'), want);
  const box = await mkdtemp(join(tmpdir(), 'tags-')); let up = true, at;
  const make = () => createOllama({ url: 'http://127.0.0.1:1', root: () => box, fetcher: async (u) => { at = u; if (!up) throw new Error('no'); return new Response(page); } });
  const first = answer(await make().run({ op: 'ollama-tags', name: 'qwen3' })); assert.deepEqual(first.list, want); assert.equal(first.old, undefined); assert.equal(at, 'https://ollama.com/library/qwen3/tags');
  up = false; const later = answer(await make().run({ op: 'ollama-tags', name: 'qwen3', again: true })); assert.deepEqual(later.list, want); assert.match(later.old, /could not be reached/);
  assert.equal((await make().run({ op: 'ollama-tags', name: 'gemma3' })).ok, false); assert.equal((await make().run({ op: 'ollama-tags', name: '../x' })).ok, false);
});

test('graphics cards are read from what the computer says, and not guessed', async () => {
  const GB = 1024 ** 3;
  assert.deepEqual(await readCards({ platform: 'win32', run: async (f) => (/nvidia/.test(f) ? 'NVIDIA GeForce RTX 4070, 12282, 11000, 566.36\r\n' : `NVIDIA GeForce RTX 4070|${12 * GB}|32.0\r\nIntel(R) Arc(TM) A380|${6 * GB}|31.0\r\nIntel(R) UHD|${128 * 1024 ** 2}|31.0\r\n`) }), [{ name: 'NVIDIA GeForce RTX 4070', memory: 12282 * 1024 ** 2, free: 11000 * 1024 ** 2, driver: '566.36' }, { name: 'Intel(R) Arc(TM) A380', memory: 6 * GB, driver: '31.0' }]);
  const drm = await mkdtemp(join(tmpdir(), 'drm-')); await mkdir(join(drm, 'card1', 'device'), { recursive: true }); await writeFile(join(drm, 'card1', 'device', 'mem_info_vram_total'), `${16 * GB}\n`); await mkdir(join(drm, 'card1-DP-1'));
  assert.deepEqual(await readCards({ platform: 'linux', run: async () => '', drm }), [{ name: 'AMD', memory: 16 * GB }]);
  assert.deepEqual(await readCards({ platform: 'linux', run: async () => '', drm: join(drm, 'none') }), []);
  assert.equal((await readCards({ platform: 'darwin', arch: 'arm64', total: 24 * GB }))[0].memory, 16 * GB);
});

test('a program of your own is kept, shown before it runs, and started with the model filled in', async () => {
  const box = await mkdtemp(join(tmpdir(), 'own-')), program = join(box, 'my agent'); await writeFile(program, 'x'); const began = [];
  const make = () => createCoders({ url: 'http://127.0.0.1:11434', platform: 'linux', root: () => box, find: async (n) => (n === 'xterm' ? '/usr/bin/xterm' : undefined), start: (c, a, o) => { began.push([c, a, o]); const e = new EventEmitter(); e.unref = () => {}; setImmediate(() => e.emit('spawn')); return e; } });
  const kept = await make().save({ name: 'Mine', program, args: ['--model={model}', '', '--url', '{address}/v1'], env: { MY_MODEL: 'ollama/{model}' } });
  const c = make(); assert.deepEqual((await c.list()).at(-1), { id: kept.id, name: 'Mine', site: undefined, own: true, program, args: ['--model={model}', '--url', '{address}/v1'], env: { MY_MODEL: 'ollama/{model}' }, here: true });
  assert.deepEqual(await c.look({ id: kept.id, model: 'qwen3:8b' }), { program, args: ['--model=qwen3:8b', '--url', 'http://127.0.0.1:11434/v1'], env: { MY_MODEL: 'ollama/qwen3:8b' } });
  await c.open({ id: kept.id, model: 'qwen3:8b', folder: box }); assert.deepEqual(began[0][1], ['-e', program, '--model=qwen3:8b', '--url', 'http://127.0.0.1:11434/v1']); assert.equal(began[0][2].env.MY_MODEL, 'ollama/qwen3:8b');
  await c.save({ ...kept, name: 'Other' }); assert.equal((await c.list()).at(-1).name, 'Other'); await c.remove(kept.id); assert.equal((await c.list()).length, 3);
  for (const [bad, why] of [[{ args: ['a&b'] }, /cannot be passed on/], [{ args: ['a"b'] }, /cannot be passed on/], [{ args: ['a b'] }, /cannot be passed on/], [{ program: 'claude' }, /full path/], [{ env: { PATH: 'x' } }, /not a name/], [{ env: { LD_PRELOAD: 'x' } }, /not a name/], [{ name: ' ' }, /a name/]]) await assert.rejects(c.save({ name: 'A', program, ...bad }), why);
  assert.throws(() => cleanProgram({ name: 'A', program: '/a/b.ps1' }, 'win32'), /full path/);
});
