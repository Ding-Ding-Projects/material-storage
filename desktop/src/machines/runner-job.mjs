// What runs on the GitHub runner: opens the parts, puts the files on a new virtual disk and checks each one, or
// makes installers of them, and locks the result up again. Anyone can read its log, so it prints steps, counts and sizes, and never a name.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { entries, unpack } from '../local/minecraft/zip.mjs';
import { writeZip } from './zip.mjs';
import { cut, PART_BYTES, rejoin, seal, sum, unseal } from './sealed.mjs';

const MB = 1024 ** 2, run = (file, args) => new Promise((ok, no) => execFile(file, args, { windowsHide: true, maxBuffer: 1 << 26 }, (e, out) => (e && !(file === 'robocopy' && e.code < 8) ? no(new Error('program')) : ok(String(out)))));
/** The size of a disk that holds this much, with room for its own tables. */
export const diskMb = (bytes, count) => Math.ceil((bytes * 1.04 + count * 5000) / MB) + 96;

export async function work({ from, to, room, password, say = console.log, part = PART_BYTES }) {
  let step = 'start';
  const now = async (name, f) => { step = name; const at = Date.now(), r = await f(); say(`${name}: done in ${((Date.now() - at) / 1000).toFixed(1)} s`); return r; };
  const at = (n) => join(room, n), quiet = (f) => rm(f, { force: true, recursive: true });
  const diskpart = async (lines) => { await writeFile(at('disk.txt'), `${lines.join('\r\n')}\r\n`); await run('diskpart', ['/s', at('disk.txt')]); };
  let attached = false;
  try {
    const list = JSON.parse(await readFile(join(from, 'parts.json'), 'utf8')), free = await statfs(room).then((s) => s.bavail * s.bsize), need = list.size + list.unpacked * 3 + 1024 * MB;
    say(`Room: ${Math.round(free / MB)} MB free, ${Math.round(need / MB)} MB needed`); if (free < need) throw new Error('room');
    await now('Put the parts together', () => rejoin(list, from, at('in.sealed'))); await now('Unlock', () => unseal(at('in.sealed'), at('in.zip'), password)); await quiet(at('in.sealed'));
    const sums = await now('Unpack', async () => { const all = await entries(at('in.zip')); await mkdir(at('in')); await unpack(at('in.zip'), all, at('in')); await quiet(at('in.zip')); return JSON.parse(await readFile(join(at('in'), 'sums.json'), 'utf8')); });
    const bytes = sums.reduce((n, f) => n + f.size, 0); say(`${sums.length} files, ${Math.round(bytes / MB)} MB`);
    if (existsSync(join(at('in'), 'job.json'))) {
      const { build } = await import('./installer.mjs'), { run: start } = await import('./run.mjs'), { request, kinds } = JSON.parse(await readFile(join(at('in'), 'job.json'), 'utf8')), licence = join(at('in'), 'licence.txt');
      if (await statfs(room).then((s) => s.bavail * s.bsize) < bytes * (kinds.length * 2 + 2) + 512 * MB) throw new Error('room');
      for (const f of sums) if (await sum(join(at('in'), 'files', ...f.name.split('/'))) !== f.sum) throw new Error('file');
      for (const kind of kinds) await now(`Make the installer (${kind})`, () => build(start, process.env, { ...request, kind, folder: join(at('in'), 'files'), ...(existsSync(licence) ? { licence } : {}) }, { dir: at('tools'), fetch }).catch(() => { throw new Error('program'); }));
      // What was made stands beside the folder, and its name begins with the name of the folder.
      const made = [], walk = async (dir, name) => { for (const e of await readdir(dir, { withFileTypes: true })) if (e.isDirectory()) await walk(join(dir, e.name), `${name}${e.name}/`); else made.push({ from: join(dir, e.name), name: `${name}${e.name}`, modified: new Date() }); };
      for (const e of await readdir(at('in'), { withFileTypes: true })) if (e.name.startsWith('files-')) { if (e.isDirectory()) await walk(join(at('in'), e.name), `${e.name}/`); else made.push({ from: join(at('in'), e.name), name: e.name, modified: new Date() }); }
      await now('Put them together', () => writeZip(at('out.zip'), made)); await quiet(at('in'));
      await now('Lock', () => seal(at('out.zip'), at('out.sealed'), password)); const size = (await stat(at('out.zip'))).size; await quiet(at('out.zip'));
      const back = await now('Cut into parts', () => cut(at('out.sealed'), to, { part })); await writeFile(join(to, 'parts.json'), JSON.stringify({ ...back, unpacked: size }));
      say(`${back.parts.length} parts, ${Math.round(back.size / MB)} MB`); return true;
    }
    const disk = at('out.vhdx'), mount = at('disk'); await mkdir(mount);
    await now('Make the disk', async () => { await diskpart([`create vdisk file="${disk}" maximum=${diskMb(bytes, sums.length)} type=expandable`, `select vdisk file="${disk}"`, 'attach vdisk', 'convert gpt', 'create partition primary', 'format fs=ntfs label="Pack" quick', `assign mount="${mount}"`]); attached = true; });
    await now('Copy the files', () => run('robocopy', [join(at('in'), 'files'), mount, '/E', '/COPY:DAT', '/DCOPY:DAT', '/R:1', '/W:1', '/NFL', '/NDL', '/NJH', '/NJS', '/NP']));
    await now('Check every file', async () => { for (const f of sums) { const p = join(mount, ...f.name.split('/')); if ((await stat(p)).size !== f.size || await sum(p) !== f.sum) throw new Error('file'); } });
    await now('Detach the disk', async () => { await diskpart([`select vdisk file="${disk}"`, 'detach vdisk']); attached = false; }); await quiet(at('in'));
    await now('Lock', () => seal(disk, at('out.sealed'), password)); const vhdx = (await stat(disk)).size; await quiet(disk);
    const back = await now('Cut into parts', () => cut(at('out.sealed'), to, { part })); await writeFile(join(to, 'parts.json'), JSON.stringify({ ...back, unpacked: vhdx }));
    say(`${back.parts.length} parts, ${Math.round(back.size / MB)} MB`); return true;
  } catch (e) {
    // Only the step and a word of our own: what a program said could hold a name.
    say(`Stopped at: ${step} (${/^(password|sealed|parts|room|file|program|stopped)$/.test(e.message) ? e.message : 'other'})`); return false;
  } finally { if (attached) await diskpart([`select vdisk file="${at('out.vhdx')}"`, 'detach vdisk']).catch(() => {}); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const room = join(process.env.RUNNER_TEMP, 'pack'), from = join(room, 'from'), to = join(room, 'to'), repo = process.env.GITHUB_REPOSITORY;
  await mkdir(from, { recursive: true }); await mkdir(to); let good = false;
  try {
    await run('gh', ['release', 'download', 'in', '--repo', repo, '--dir', from]); console.log('Fetched the parts');
    good = await work({ from, to, room, password: process.env.PACK_PASSWORD });
    if (good) { const { parts } = JSON.parse(await readFile(join(to, 'parts.json'), 'utf8')); await run('gh', ['release', 'create', 'out', '--repo', repo, '--title', 'out', '--notes', '', ...[...parts.map((p) => p.name), 'parts.json'].map((n) => join(to, n))]); console.log('Sent the parts back'); }
  } catch { good = false; console.log('GitHub did not take or give a file'); }
  process.exit(good ? 0 : 1);
}
