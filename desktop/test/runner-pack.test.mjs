import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cut, PART_BYTES, rejoin, seal, unseal } from '../src/machines/sealed.mjs';

const room = async (t) => { const d = await mkdtemp(join(tmpdir(), 'mr-seal-')); t.after(() => rm(d, { recursive: true, force: true })); return (n) => join(d, n); };
const word = 'a'.repeat(64);
test('a locked file opens again, whatever its size, and never says what it holds', async (t) => {
  const at = await room(t);
  for (const size of [0, 1, 1024 * 1024, 1024 * 1024 + 1, 3_500_000]) {
    const data = size > 100 ? Buffer.concat([Buffer.from('SECRET WORDS'), randomBytes(size - 12)]) : randomBytes(size); await writeFile(at(`p${size}`), data);
    await seal(at(`p${size}`), at(`s${size}`), word); const locked = await readFile(at(`s${size}`)); assert.ok(!locked.includes('SECRET WORDS')); assert.equal(locked.length, 24 + size + 16 * Math.max(1, Math.ceil(size / 1024 ** 2)));
    await unseal(at(`s${size}`), at(`u${size}`), word); assert.ok((await readFile(at(`u${size}`))).equals(data), String(size));
  }
  await assert.rejects(seal(at('p1'), at('x'), 'short'), /password/);
});
test('another password, a changed byte, a cut end and swapped pieces are all refused, and leave no file', async (t) => {
  const at = await room(t); await writeFile(at('p'), randomBytes(2_500_000)); await seal(at('p'), at('s'), word); const s = await readFile(at('s')), piece = 1024 * 1024 + 16;
  await assert.rejects(unseal(at('s'), at('u'), 'b'.repeat(64)), /sealed/);
  const flip = Buffer.from(s); flip[500_000] ^= 1; const swap = Buffer.concat([s.subarray(0, 24), s.subarray(24 + piece, 24 + 2 * piece), s.subarray(24, 24 + piece), s.subarray(24 + 2 * piece)]);
  for (const [n, b] of [['flip', flip], ['short', s.subarray(0, 24 + 2 * piece)], ['swap', swap], ['tail', Buffer.concat([s, Buffer.from('x')])], ['none', Buffer.from('MHFSEAL1')]]) { await writeFile(at(n), b); await assert.rejects(unseal(at(n), at('u'), word), /sealed/, n); assert.ok(!(await readdir(at('.'))).includes('u'), n); }
});
test('parts fit what GitHub takes, and only the right ones in the right order go together', async (t) => {
  assert.ok(PART_BYTES < 2 * 1024 ** 3);
  const at = await room(t), data = randomBytes(1_000_000); await writeFile(at('f'), data); await mkdir(at('parts'));
  const list = await cut(at('f'), at('parts'), { part: 300_000 }); assert.deepEqual(list.parts.map((p) => [p.name, p.size]), [['part-001', 300_000], ['part-002', 300_000], ['part-003', 300_000], ['part-004', 100_000]]);
  await rejoin(list, at('parts'), at('back')); assert.ok((await readFile(at('back'))).equals(data));
  const refused = (l) => assert.rejects(rejoin(l, at('parts'), at('no')), /parts/);
  await refused({ ...list, parts: list.parts.slice(1) }); await refused({ ...list, size: 5 }); await refused({ size: 1, parts: [{ name: '../f', size: 1, sum: '' }] }); await refused({});
  await copyFile(at('parts/part-001'), at('parts/part-002')); await refused(list); assert.ok(!(await readdir(at('.'))).includes('no'));
});

/** A made-up GitHub behind the made-up gh: repositories, releases and one runner that only repacks what it gets. */
function github(more = {}) {
  const repos = new Map(), said = [], files = new Map(); let runs = 0;
  const no = (error) => ({ ok: false, output: '', error }), yes = (output = '') => ({ ok: true, output: typeof output === 'string' ? output : JSON.stringify(output) });
  const gh = async (args, input) => {
    said.push([args.join(' '), input ?? '']); const a = args.join(' '), repo = args[args.indexOf('--repo') + 1] ?? '', r = repos.get(repo);
    if (args[0] === '--version') return yes('gh 2');
    if (a === 'api -i user') return yes('HTTP/2.0 200\nX-Oauth-Scopes: repo, workflow, delete_repo\n\n{"login":"ana"}');
    if (args[0] === 'repo' && args[1] === 'create') { repos.set(args[2], { secret: '', tags: {}, public: args.includes('--public') }); return yes(); }
    if (args[0] === 'repo' && args[1] === 'delete') { if (more.keeps) return no('HTTP 403: Must have admin rights'); repos.delete(args[2]); return yes(); }
    if (args[0] === 'secret') { r.secret = input; return yes(); }
    if (args[0] === 'release') {
      const { mkdir: md, copyFile: cp } = await import('node:fs/promises');
      if (args[1] === 'create') { r.tags[args[2]] = {}; return yes(); }
      if (args[1] === 'upload') { const f = args[3], n = f.split(/[\\/]/).at(-1); if (more.lose === n && !more.lost) { more.lost = true; return no('timeout'); } r.tags[args[2]][n] = await readFile(f); return yes(); }
      if (args[1] === 'download') { const to = args[args.indexOf('--dir') + 1]; await md(to, { recursive: true }); for (const [n, b] of Object.entries(r.tags[args[2]])) await writeFile(join(to, n), b); void cp; return yes(); }
    }
    if (args[0] === 'workflow') { runs++; if (more.breaks) { r.run = { id: runs, status: 'completed', conclusion: 'failure' }; return yes(); } r.tags.out = await more.runner(r.tags.in, r.secret); r.run = { id: runs, status: 'completed', conclusion: 'success' }; return yes(); }
    if (args[0] === 'run' && args[1] === 'view') return yes('work\tUNKNOWN STEP\tStopped at: Copy the files (program)');
    if (args[0] === 'run') return yes();
    if (args[0] === 'api') {
      const path = args.find((x) => x.startsWith('repos/')) ?? '', name = path.split('/').slice(1, 3).join('/').split('?')[0], one = repos.get(name); if (!one) return no('gh: Not Found (HTTP 404)');
      if (args.includes('PUT')) { files.set(path, JSON.parse(input)); return yes(); }
      if (path.includes('/contents/')) return no('Not Found (HTTP 404)');
      if (path.includes('/releases/tags/')) { const t = one.tags[path.split('/').at(-1)]; return t ? yes(Object.entries(t).map(([n, b]) => ({ name: n, size: b.length, state: 'uploaded' }))) : no('Not Found (HTTP 404)'); }
      if (path.includes('/jobs')) return yes('3'); if (path.includes('/runs')) return yes(one.run ?? ''); return yes('name');
    }
    return no(`unknown: ${a}`);
  };
  return { gh, repos, said, files, more };
}
const secretStore = () => { let s = null; return { get: async () => s, put: async (v) => { s = v; return true; } }; };
/** Opens what came, checks the files in it, and sends back a small real VHDX locked with the same password. */
const runner = (seen, disk) => async (tag, password) => {
  const d = await mkdtemp(join(tmpdir(), 'mr-run-')); try {
    await mkdir(join(d, 'in')); await mkdir(join(d, 'out')); for (const [n, b] of Object.entries(tag)) await writeFile(join(d, 'in', n), b);
    await rejoin(JSON.parse(tag['parts.json']), join(d, 'in'), join(d, 's')); await unseal(join(d, 's'), join(d, 'z.zip'), password);
    const { entries, read } = await import('../src/local/minecraft/zip.mjs'); for (const e of await entries(join(d, 'z.zip'))) seen.set(e.name, await read(join(d, 'z.zip'), e));
    await seal(disk, join(d, 'o'), password); const c = await cut(join(d, 'o'), join(d, 'out'), { part: 200_000 }); const out = { 'parts.json': Buffer.from(JSON.stringify(c)) }; for (const p of c.parts) out[p.name] = await readFile(join(d, 'out', p.name)); return out;
  } finally { await rm(d, { recursive: true, force: true }); }
};
async function scene(t, more = {}) {
  const at = await room(t), { createRunnerPack } = await import('../src/machines/runner-pack.mjs'), seen = new Map(); await mkdir(at('my photos/點心'), { recursive: true });
  await writeFile(at('my photos/a.txt'), 'hello'); await writeFile(at('my photos/點心/b.bin'), randomBytes(700_000)); await writeFile(at('my photos/.env'), 'KEY=1');
  const disk = Buffer.alloc(3 * 1024 ** 2); disk.write('vhdxfile'); await writeFile(at('disk'), disk);
  const g = github({ runner: runner(seen, at('disk')), ...more }), make = () => createRunnerPack({ gh: g.gh, spawnGh: () => { throw new Error('no'); }, dir: at('state'), secret, wait: async () => {}, part: 300_000 }), secret = secretStore();
  return { at, g, seen, make, disk, folder: at('my photos') };
}
test('a folder goes out locked, comes back as a disk, and nothing is left behind on either side', async (t) => {
  const s = await scene(t), p = s.make(), look = await p.look(s.folder); assert.equal(look.count, 2); assert.equal(look.leftCount, 1); assert.equal(look.why, undefined);
  await assert.rejects(p.start(s.folder), /Say yes/); await p.start(s.folder, true); await p.idle(); const [job] = await p.list();
  assert.equal(job.error, undefined); assert.equal(job.state, 'done'); assert.equal(job.target, `${s.folder}.vhdx`); assert.ok((await readFile(job.target)).equals(s.disk));
  assert.deepEqual([...s.seen.keys()].sort(), ['files/a.txt', 'files/點心/b.bin', 'sums.json']); assert.equal(s.seen.get('files/a.txt').toString(), 'hello');
  assert.equal(s.g.repos.size, 0); assert.deepEqual(await p.left(), []);
  // Neither a name nor the password is anywhere GitHub or a list of programs could show it.
  const words = s.g.said.filter(([a]) => a.startsWith('secret')).map(([, i]) => i)[0]; assert.match(words, /^[0-9a-f]{64}$/);
  for (const [args, input] of s.g.said) { assert.ok(!args.includes(words), args); if (!args.startsWith('secret')) assert.ok(!input.includes(words)); if (!args.startsWith('release')) assert.ok(!/photos|點心|a\.txt/.test(args + input), args); }
  for (const f of s.g.files.values()) assert.ok(!/photos/.test(Buffer.from(f.content, 'base64').toString()));
});
test('a part that did not go up is sent again from there, after the app was closed too', async (t) => {
  const s = await scene(t, { lose: 'part-002' }), p = s.make(); await p.start(s.folder, true); await p.idle(); let [job] = await p.list(); assert.equal(job.state, 'broken'); assert.equal(job.step, 'upload'); assert.match(job.error, /did not go up/);
  const again = s.make(); await again.resume(job.id); await again.idle(); [job] = await again.list(); assert.equal(job.state, 'done', job.error);
  assert.equal(s.g.said.filter(([a]) => a.includes('part-001')).length, 1, 'what was there already is not sent twice'); assert.equal(s.g.said.filter(([a]) => a.startsWith('repo create')).length, 1);
});
test('a runner that breaks, a changed part and a refused delete are told, and cancelling takes everything away', async (t) => {
  const s = await scene(t, { breaks: true }), p = s.make(), id = await p.start(s.folder, true); await p.idle(); assert.match((await p.list())[0].error, /stopped at “Copy the files” \(program\)/); await p.cancel(id); assert.equal(s.g.repos.size, 0); assert.deepEqual([await p.list(), await p.left()], [[], []]);
  const bad = await scene(t); const right = bad.g.more.runner; bad.g.more.runner = async (...a) => { const o = await right(...a); o['part-001'][99] ^= 1; return o; }; const q = bad.make(); await q.start(bad.folder, true); await q.idle(); assert.match((await q.list())[0].error, /not what the runner made/); assert.ok(!(await readdir(bad.at('.'))).includes('my photos.vhdx'));
  const kept = await scene(t, { keeps: true }), k = kept.make(); await k.start(kept.folder, true); await k.idle(); const [j] = await k.list(); assert.equal(j.step, 'clean'); assert.match(j.error, /could not be deleted. Your sign-in does not allow it/); assert.ok(j.target);
});

test('installers asked for come back beside the folder under its name, made by the program that is sent along', async (t) => {
  const s = await scene(t); await writeFile(join(s.folder, 'tea.exe'), 'MZ'); await writeFile(s.at('words.txt'), 'be kind');
  // The runner is played by what it really gets: the files of the program, written to an empty folder and started from there.
  let sent, log = [];
  s.g.more.runner = async (tag, password) => {
    const { program } = await import('../src/machines/runner-pack.mjs'), { mkdir: md } = await import('node:fs/promises'), { dirname } = await import('node:path'), { pathToFileURL } = await import('node:url');
    for (const d of ['p', 'in', 'out', 'room']) await md(s.at(d)); for (const f of await program(true)) { await md(dirname(s.at(`p/${f.name}`)), { recursive: true }); await writeFile(s.at(`p/${f.name}`), f.text); }
    for (const [n, b] of Object.entries(tag)) await writeFile(s.at(`in/${n}`), b);
    const { work } = await import(pathToFileURL(s.at('p/machines/runner-job.mjs')).href); assert.ok(await work({ from: s.at('in'), to: s.at('out'), room: s.at('room'), password, part: 200_000, say: (l) => log.push(l) }), log.join(' / '));
    sent = tag; const out = {}; for (const n of await readdir(s.at('out'))) out[n] = await readFile(s.at(`out/${n}`)); return out;
  };
  const p = s.make(), request = { name: 'Tea Timer', version: '1.2.0', main: 'tea.exe', licence: s.at('words.txt'), sign: 'AA' };
  await assert.rejects(p.start(s.folder, true, { kinds: ['zip'], request: { ...request, version: 'x' } })); await assert.rejects(p.start(s.folder, true, { kinds: [], request }), /Choose a kind/); assert.equal(s.g.said.filter(([a]) => a.startsWith('repo create')).length, 0, 'a mistake is said before anything goes out');
  await p.start(s.folder, true, { kinds: ['zip'], request }); await p.idle(); const [job] = await p.list();
  assert.equal(job.error, undefined); assert.equal(job.state, 'done'); assert.deepEqual(job.kinds, ['zip']); assert.equal(job.target, `${s.folder}-portable-1.2.0.zip`); assert.ok(sent);
  const { entries, read } = await import('../src/local/minecraft/zip.mjs'), inside = await entries(job.target); assert.deepEqual(inside.map((e) => e.name).filter((n) => !n.endsWith('/')).sort(), ['a.txt', 'tea.exe', '點心/b.bin']); assert.equal((await read(job.target, inside.find((e) => e.name === 'tea.exe'))).toString(), 'MZ');
  assert.ok(!/Tea|tea|photos|點/.test(log.join())); assert.equal(s.g.repos.size, 0); for (const [args, input] of s.g.said) if (!args.startsWith('release')) assert.ok(!/Tea Timer|tea\.exe/.test(args + input), args);
});
