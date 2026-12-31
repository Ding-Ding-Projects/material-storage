// Packs a folder into a VHDX, or makes installers of it, on a runner of GitHub instead of on this computer. The files are locked here with
// a password made for this job alone, travel in parts through a temporary public repository of the person, and
// come back locked with the same password. The repository is deleted at the end; only ones made here ever are.
import { createHmac, randomBytes } from 'node:crypto';
import { cp, link, mkdir, readFile, readdir, rename, rm, stat, statfs, unlink, writeFile, copyFile, constants } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { entries, unpack } from '../local/minecraft/zip.mjs';
import { inspect } from './disks.mjs';
import { checked } from './installer.mjs';
import { freeName, plan } from './pack.mjs';
import { problem } from './problem.mjs';
import { cut, PART_BYTES, rejoin, seal, sum, unseal } from './sealed.mjs';
import { writeZip } from './zip.mjs';

export const STEPS = ['lock', 'repository', 'upload', 'pack', 'fetch', 'open', 'place', 'clean'];
const MADE = /^work-[0-9a-f]{16}$/, SCOPES = ['repo', 'workflow', 'delete_repo'], GB = 1024 ** 3;
/** What a runner with Windows has. The room is what is left on its drive for work; the job measures it again. */
export const LIMITS = { room: 14 * GB, hours: 6, asset: 2 * GB };
export const WORKFLOW = `name: work
on: workflow_dispatch
permissions:
  contents: write
jobs:
  work:
    runs-on: windows-2022
    timeout-minutes: 350
    steps:
      - uses: actions/checkout@v4
      - run: node machines/runner-job.mjs
        env:
          PACK_PASSWORD: \${{ secrets.PACK_PASSWORD }}
          GH_TOKEN: \${{ github.token }}
`;
const here = dirname(fileURLToPath(import.meta.url));
/** The files the repository gets besides the locked parts. */
/** For installers it also gets the builder itself, the same one that runs here. */
const BUILDER = ['installer', 'installer-kinds', 'installer-msix', 'installer-sign', 'pack', 'disks', 'problem', 'run'];
export const program = async (installers = false) => [...(installers ? BUILDER.map((n) => [`machines/${n}.mjs`, join(here, `${n}.mjs`)]) : []), ['machines/zip.mjs', join(here, 'zip.mjs')], ['machines/sealed.mjs', join(here, 'sealed.mjs')], ['machines/runner-job.mjs', join(here, 'runner-job.mjs')], ['local/minecraft/zip.mjs', join(here, '..', 'local', 'minecraft', 'zip.mjs')], ['local/minecraft/say.mjs', join(here, '..', 'local', 'minecraft', 'say.mjs')]].reduce(async (all, [name, from]) => [...await all, { name, text: await readFile(from, 'utf8') }], Promise.resolve([]));

export function createRunnerPack({ need = async () => {}, gh, spawnGh, dir, secret, wait = (ms) => new Promise((r) => setTimeout(r, ms)), part = PART_BYTES }) {
  const file = join(dir, 'jobs.json'); let jobs, signing, going;
  const load = async () => { if (!jobs) { try { jobs = JSON.parse(await readFile(file, 'utf8')); } catch { jobs = []; } } return jobs; };
  const save = async () => { await mkdir(dir, { recursive: true }); await writeFile(`${file}.new`, JSON.stringify(jobs)); await rename(`${file}.new`, file); };
  const must = (r, en, zh) => { if (!r.ok) throw problem(`${en} ${String(r.error ?? '').split('\n')[0].slice(0, 200)}`.trim(), `${zh} ${String(r.error ?? '').split('\n')[0].slice(0, 200)}`.trim()); return r.output; };
  const LONG = 3 * 3600_000;

  async function status() {
    const v = await gh(['--version']); if (!v.ok) return { installed: false, signedIn: false };
    const r = await gh(['api', '-i', 'user']); if (!r.ok) return { installed: true, signedIn: false, code: signing?.code };
    signing = undefined;
    const have = /^x-oauth-scopes:(.*)$/im.exec(r.output)?.[1].split(',').map((s) => s.trim()), login = /"login"\s*:\s*"([^"]+)"/.exec(r.output)?.[1];
    // A token that is not from this sign-in names no scopes; then the first refusal says what is missing.
    return { installed: true, signedIn: true, login, missing: have?.some(Boolean) ? SCOPES.filter((s) => !have.includes(s)) : [] };
  }
  async function signIn(more) {
    if (signing) return { code: signing.code };
    await need();
    return new Promise((ok, no) => {
      const child = spawnGh([...(more ? ['auth', 'refresh'] : ['auth', 'login', '--web', '--git-protocol', 'https']), '--hostname', 'github.com', '--scopes', SCOPES.join(',')]); let said = '';
      const hear = (d) => { said += d; const code = /code:?\s*([A-Z0-9]{4}-[A-Z0-9]{4})/i.exec(said)?.[1]; if (code && !signing) { signing = { code, child }; ok({ code }); } };
      child.stdout?.on('data', hear); child.stderr?.on('data', hear); child.stdin?.write('\n');
      child.on('error', () => no(problem('The GitHub command line tool (gh) is not installed.', '未裝 GitHub 命令列工具（gh）。')));
      child.on('close', (c) => { if (signing?.child === child) signing = undefined; if (c === 0) ok({}); else no(problem('The sign-in did not finish.', '登入未完成。')); });
    });
  }
  const cancelSignIn = () => { signing?.child.kill(); signing = undefined; };

  async function look(folder) {
    const p = await plan(folder), need = p.bytes * 4 + GB, here = await statfs(dirname(p.root)).then((s) => s.bavail * s.bsize, () => Infinity), mine = p.bytes * 3 + 256 * 1024 ** 2;
    const why = !p.files.length ? ['There is no file to pack.', '冇檔案可以打包。'] : need > LIMITS.room ? [`The runner would need about ${Math.ceil(need / GB)} GB, and has about ${LIMITS.room / GB} GB.`, `Runner 大約要 ${Math.ceil(need / GB)} GB，但佢得 ${LIMITS.room / GB} GB 左右。`] : mine > here ? [`This drive needs ${(mine / GB).toFixed(1)} GB free for the locked parts and the new disk.`, `呢個碟要有 ${(mine / GB).toFixed(1)} GB 空位，放鎖咗嘅部分同新磁碟。`] : undefined;
    return { folder: p.root, target: await freeName(p.root, '.vhdx'), count: p.files.length, bytes: p.bytes, left: p.left.slice(0, 200), leftCount: p.left.length, need, room: LIMITS.room, mine, parts: Math.ceil((p.bytes * 1.001 + 4096) / part), hours: LIMITS.hours, why: why?.[0], whyZh: why?.[1] };
  }
  const password = async (job) => { let seed = await secret.get(); if (!seed) { seed = randomBytes(32).toString('hex'); if (!(await secret.put(seed))) throw problem('This computer has no safe place for the password, so nothing was sent.', '呢部電腦冇安全地方放密碼，所以乜都冇寄出。'); } return createHmac('sha256', Buffer.from(seed, 'hex')).update(job.id).digest('hex'); };
  const own = (job) => { const [, name] = String(job.repo).split('/'); if (!MADE.test(name ?? '') || !job.made) throw problem('That repository was not made here, so it is left alone.', '嗰個 repository 唔係喺度整嘅，所以唔會掂佢。'); return job.repo; };
  async function gone(job) {
    if (!job.made) return;
    const repo = own(job), r = await gh(['repo', 'delete', repo, '--yes']), there = await gh(['api', `repos/${repo}`, '--jq', '.name']);
    if (there.ok || !/404|not found/i.test(there.error ?? '')) throw problem(`The temporary repository ${repo} could not be deleted. ${/delete_repo|admin rights|403/i.test(r.error ?? '') ? 'Your sign-in does not allow it.' : ''} Delete it on GitHub, under Settings of that repository.`, `臨時 repository ${repo} 刪除唔到。${/delete_repo|admin rights|403/i.test(r.error ?? '') ? '你嘅登入唔准。' : ''}請去 GitHub，喺嗰個 repository 嘅 Settings 刪除。`);
    job.made = false;
  }

  /** For installers: what is asked for and the licence to show, both locked along with the files. */
  async function extra(job, at) {
    if (!job.setup) return [];
    const { licence, ...request } = job.setup.request; await writeFile(join(at, 'job.json'), JSON.stringify({ request, kinds: job.setup.kinds }));
    return [{ from: join(at, 'job.json'), name: 'job.json', modified: new Date() }, ...(licence ? [{ from: licence, name: 'licence.txt', modified: new Date() }] : [])];
  }
  const does = {
    async lock(job, o) {
      const p = await plan(job.folder), at = join(dir, job.id), list = []; await rm(at, { recursive: true, force: true }); await mkdir(join(at, 'in'), { recursive: true });
      for (const f of p.files) { o.stop(); list.push({ name: f.name, size: f.size, sum: await sum(f.from) }); }
      await writeFile(join(at, 'sums.json'), JSON.stringify(list));
      await writeZip(join(at, 'in.zip'), [{ from: join(at, 'sums.json'), name: 'sums.json', modified: new Date() }, ...await extra(job, at), ...p.files.map((f) => ({ ...f, name: `files/${f.name}` }))]); o.stop();
      await seal(join(at, 'in.zip'), join(at, 'in.sealed'), await password(job), { tell: (x) => o.tell(x * 0.7), signal: o.signal }); await rm(join(at, 'in.zip')); for (const n of ['sums.json', 'job.json']) await rm(join(at, n), { force: true });
      const c = await cut(join(at, 'in.sealed'), join(at, 'in'), { part, signal: o.signal }); await rm(join(at, 'in.sealed')); await writeFile(join(at, 'in', 'parts.json'), JSON.stringify({ ...c, unpacked: p.bytes }));
    },
    async repository(job, o) {
      const s = await status(); if (!s.signedIn) throw problem('Sign in to GitHub first.', '登入 GitHub 先。');
      if (!job.made) { job.repo = `${s.login}/work-${randomBytes(8).toString('hex')}`; must(await gh(['repo', 'create', job.repo, '--public', '--description', 'Temporary']), 'GitHub did not make the repository.', 'GitHub 整唔到 repository。'); job.made = true; await save(); }
      const repo = own(job), files = [...await program(!!job.setup), { name: '.github/workflows/work.yml', text: WORKFLOW }]; let n = 0;
      for (const f of files) {
        o.stop(); const path = `repos/${repo}/contents/${f.name}`, sha = await gh(['api', path, '--jq', '.sha']);
        must(await gh(['api', '--method', 'PUT', path, '--input', '-'], JSON.stringify({ message: 'work', content: Buffer.from(f.text).toString('base64'), ...(sha.ok && /^[0-9a-f]{40}\s*$/.test(sha.output) ? { sha: sha.output.trim() } : {}) })), 'GitHub did not take a file.', 'GitHub 唔收個檔案。'); o.tell(++n / (files.length + 1));
      }
      must(await gh(['secret', 'set', 'PACK_PASSWORD', '--repo', repo], await password(job)), 'GitHub did not take the password as a secret.', 'GitHub 唔收個密碼。');
    },
    async upload(job, o) {
      const repo = own(job), from = join(dir, job.id, 'in'), list = JSON.parse(await readFile(join(from, 'parts.json'), 'utf8'));
      const there = async () => { const r = await gh(['api', `repos/${repo}/releases/tags/in`, '--jq', '[.assets[]|{name,size,state}]']); return r.ok ? JSON.parse(r.output || '[]') : undefined; };
      if (!(await there())) must(await gh(['release', 'create', 'in', '--repo', repo, '--title', 'in', '--notes', '']), 'GitHub did not make the release.', 'GitHub 整唔到 release。');
      const all = [...list.parts, { name: 'parts.json', size: (await stat(join(from, 'parts.json'))).size }];
      for (const [i, p] of all.entries()) { o.stop(); const now = (await there())?.find((a) => a.name === p.name); if (now?.size !== p.size || now.state === 'starter') must(await gh(['release', 'upload', 'in', join(from, p.name), '--repo', repo, '--clobber'], undefined, LONG), 'A part did not go up.', '有一部分上唔到。'); o.tell((i + 1) / all.length); }
      const now = await there(); if (!all.every((p) => now?.find((a) => a.name === p.name)?.size === p.size)) throw problem('GitHub holds a part in another size than it was sent.', 'GitHub 收到嘅大細唔同。');
    },
    async pack(job, o) {
      const repo = own(job), latest = async () => { const r = await gh(['api', `repos/${repo}/actions/runs?per_page=1`, '--jq', '.workflow_runs[0]|{id,status,conclusion}']); return r.ok && r.output.trim() ? JSON.parse(r.output) : {}; };
      let run = await latest();
      if (!run.id || (run.status === 'completed' && run.conclusion !== 'success')) {
        const old = run.id; let r; for (let i = 0; i < 12; i++) { o.stop(); r = await gh(['workflow', 'run', 'work.yml', '--repo', repo]); if (r.ok) break; await wait(5000); } must(r, 'The runner was not started.', 'Runner 開唔到。');
        for (let i = 0; i < 60 && (!run.id || run.id === old); i++) { o.stop(); await wait(3000); run = await latest(); }
        if (!run.id || run.id === old) throw problem('GitHub took the job but did not start it.', 'GitHub 收咗但係冇開始。');
      }
      job.run = run.id; await save();
      for (;;) {
        o.stop(); run = await latest(); const s = await gh(['api', `repos/${repo}/actions/runs/${job.run}/jobs`, '--jq', '.jobs[0].steps|map(select(.status=="completed"))|length']); o.tell(run.status === 'queued' ? 0.02 : run.status === 'completed' ? 1 : Math.min(0.9, 0.1 + (Number(s.output) || 0) * 0.15));
        if (run.status === 'completed') break; await wait(8000);
      }
      if (run.conclusion !== 'success') { const l = await gh(['run', 'view', String(job.run), '--repo', repo, '--log'], undefined, 120_000), at = /Stopped at: ([\w ]+) \((\w+)\)/.exec(l.output)?.slice(1) ?? []; throw problem(`The runner stopped${at[0] ? ` at “${at[0]}” (${at[1]})` : ''}.`, `Runner 停咗${at[0] ? `喺「${at[0]}」（${at[1]}）` : ''}。`); }
    },
    async fetch(job) { const to = join(dir, job.id, 'out'); await rm(to, { recursive: true, force: true }); await mkdir(to, { recursive: true }); must(await gh(['release', 'download', 'out', '--repo', own(job), '--dir', to], undefined, LONG), 'The disk could not be fetched.', '攞唔到個磁碟。'); },
    async open(job, o) {
      const at = join(dir, job.id), list = JSON.parse(await readFile(join(at, 'out', 'parts.json'), 'utf8')); for (const f of ['out.sealed', 'out.vhdx']) await rm(join(at, f), { force: true });
      try { await rejoin(list, join(at, 'out'), join(at, 'out.sealed'), { signal: o.signal }); await unseal(join(at, 'out.sealed'), join(at, job.setup ? 'out.zip' : 'out.vhdx'), await password(job), { tell: o.tell, signal: o.signal }); } catch (e) { if (o.signal.aborted) throw e; throw problem('What came back is not what the runner made, so it was not used.', '攞返嚟嘅嘢唔係 runner 整嗰份，所以冇用。'); }
      await rm(join(at, 'out.sealed'));
      if (job.setup) {
        const all = await entries(join(at, 'out.zip')), made = join(at, 'made'); await rm(made, { recursive: true, force: true }); await mkdir(made);
        if (!all.length || !all.every((e) => e.name.startsWith('files-'))) throw problem('What came back is not what was asked for.', '攞返嚟嘅唔係要嗰啲。');
        await unpack(join(at, 'out.zip'), all, made); await rm(join(at, 'out.zip')); return;
      }
      if ((await inspect(join(at, 'out.vhdx'))).kind !== 'VHDX') throw problem('What came back is not a disk.', '攞返嚟嗰份唔係磁碟。');
    },
    async place(job) {
      if (job.setup) {
        const made = join(dir, job.id, 'made'); job.targets ??= [];
        for (const n of (await readdir(made)).sort()) {
          const ext = (await stat(join(made, n))).isDirectory() ? '' : extname(n), target = await freeName(`${job.folder}${n.slice('files'.length, n.length - ext.length)}`, ext);
          await cp(join(made, n), target, { recursive: true, errorOnExist: true, force: false }); await rm(join(made, n), { recursive: true, force: true }); job.targets.push(target); job.target = job.targets.join(', '); await save();
        }
        return;
      }
      const from = join(dir, job.id, 'out.vhdx');
      for (;;) { const target = await freeName(job.folder, '.vhdx'); try { await link(from, target); } catch (e) { if (e.code === 'EEXIST') continue; if (!['EXDEV', 'EPERM', 'ENOTSUP', 'EISDIR', 'ENOSYS', 'UNKNOWN'].includes(e.code)) throw e; await copyFile(from, target, constants.COPYFILE_EXCL); } job.target = target; break; }
      await unlink(from);
    },
    async clean(job) { await gone(job); await rm(join(dir, job.id), { recursive: true, force: true }); },
  };
  async function go(job) {
    if (going) throw problem('One is under way already. Let it finish first.', '有一個做緊，等佢完先。');
    const c = new AbortController(), o = { signal: c.signal, stop: () => { if (c.signal.aborted) throw new Error('stopped'); }, tell: (x) => { job.share = x; } }; going = { job, c };
    Object.assign(job, { error: undefined, errorZh: undefined, state: 'running' });
    going.end = (async () => {
      try { for (const s of STEPS.slice(STEPS.indexOf(job.step))) { Object.assign(job, { step: s, share: 0 }); await save(); o.stop(); await does[s](job, o); } Object.assign(job, { state: 'done', share: 1 }); }
      catch (e) { if (!c.signal.aborted) Object.assign(job, { state: 'broken', error: e.message, errorZh: e.zh ?? e.message }); }
      going = undefined; await save();
    })();
  }
  const find = async (id) => (await load()).find((j) => j.id === id) ?? (() => { throw problem('That job is not here any more.', '嗰件工唔喺度喇。'); })();
  return {
    status, signIn, cancelSignIn, look, signOut: async () => { must(await gh(['auth', 'logout', '--hostname', 'github.com']), 'The sign-out did not work.', '登出唔到。'); },
    async start(folder, agreed, setup) {
      let wanted;
      if (setup) {
        const { folder: _f, kind: _k, sign: _s, ...request } = setup.request ?? {}, kinds = [...new Set(Array.isArray(setup.kinds) ? setup.kinds : [])];
        if (!kinds.length) throw problem('Choose a kind.', '揀一種。');
        // Said here and now, not after an upload.
        for (const kind of kinds) await checked({ ...request, folder, kind }); wanted = { request, kinds };
      }
      if (agreed !== true) throw problem('Say yes to the public repository first.', '要先同意用公開 repository。');
      const p = await look(folder); if (p.why) throw problem(p.why, p.whyZh);
      const job = { id: randomBytes(12).toString('hex'), folder: p.folder, count: p.count, bytes: p.bytes, at: new Date().toISOString(), step: 'lock', state: 'running', ...(wanted ? { setup: wanted } : {}) }; await load(); if (going) throw problem('One is under way already. Let it finish first.', '有一個做緊，等佢完先。'); jobs.unshift(job); await go(job); return job.id;
    },
    async list() { await load(); for (const j of jobs) if (j.state === 'running' && going?.job !== j) Object.assign(j, { state: 'broken', error: 'The app was closed while this ran. Go on from where it was.', errorZh: '做緊嗰陣個程式閂咗。可以由嗰度繼續。' }); return jobs.map(({ id, folder, count, bytes, at, step, share, state, error, errorZh, target, repo, made, run, setup }) => ({ kinds: setup?.kinds, id, folder, count, bytes, at, step, share, state, error, errorZh, target, repo, made, run })); },
    async resume(id) { const j = await find(id); if (j.state === 'broken') await go(j); },
    /** Stops it wherever it is, deletes the repository and what was written here. The folder stays as it was. */
    async cancel(id) {
      const j = await find(id); if (going?.job === j) { going.c.abort(); await Promise.race([going.end, wait(20_000)]); }
      if (j.made && j.run) await gh(['run', 'cancel', String(j.run), '--repo', own(j)]);
      try { await does.clean(j); } catch (e) { Object.assign(j, { state: 'broken', step: 'clean', error: e.message, errorZh: e.zh ?? e.message }); await save(); throw e; }
      jobs.splice(jobs.indexOf(j), 1); await save();
    },
    async forget(id) { const j = await find(id); if (j.state === 'done') { jobs.splice(jobs.indexOf(j), 1); await save(); } },
    idle: async () => { await going?.end; }, left: async () => (await readdir(dir).catch(() => [])).filter((n) => !n.startsWith('jobs.json')),
  };
}
