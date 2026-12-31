// Every change to a virtual disk. A bigger, smaller, compacted or converted disk is a new file, so
// the original is left as it was. Only what goes on inside an attached disk asks for permission.
import { constants, copyFile, lstat, readdir, readFile, statfs, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { basename, dirname, extname, join } from 'node:path';
import { call } from './disk-api.mjs';
import { attached, elevatedPowershell, fullPath, inspect, newPath, quoted } from './disks.mjs';
import { problem } from './problem.mjs';

const MB = 1024 ** 2, GB = 1024 ** 3;
export const MAX_GB = { '.vhd': 2040, '.vhdx': 65536, '.vhds': 65536 };
const there = async (path) => !!(await lstat(path).catch((e) => { if (e.code === 'ENOENT') return null; throw e; }));
const clash = () => problem('A file with that name is already there.', '嗰度已經有個同名檔案。');

/** Makes `target`, which must not exist yet. A refusal or a failure removes only that new file. */
async function intoNewFile(target, make) {
  if (await there(target)) throw clash();
  try { await make(); return await inspect(target); } catch (e) { if (!/already there/.test(e.message)) await unlink(target).catch(() => {}); throw e; }
}
async function source(run, path, { child = false, lost = false } = {}) {
  const image = await inspect(path);
  if (!['VHD', 'VHDX', 'VHD Set'].includes(image.kind)) throw problem('Only a VHD, VHDX or VHD Set that reads properly can be changed.', '淨係讀得清嘅 VHD、VHDX 或者 VHD Set 先改得。');
  if (image.child && !child) throw problem('This disk builds on a parent disk. Make one whole disk of it first.', '呢個磁碟靠母碟，要先合成一個完整磁碟。');
  // A disk whose parent is gone cannot be attached, and Windows answers with an error instead of no.
  const on = await attached(run, path);
  if (on !== false && !(on === null && lost)) throw problem('Detach the disk first. Windows must say it is not attached.', '要先卸載個磁碟，Windows 要講明冇掛載。');
  return image;
}
const beside = (path, name, ext) => newPath(dirname(fullPath(path)), name, ext);
const whole = (gb, min, max) => { if (!Number.isFinite(gb) || gb < min || gb > max) throw problem(`Choose a size from ${min < 1 ? `${Math.round(min * 1024)} MB` : `${min} GB`} to ${max} GB.`, `容量要由 ${min < 1 ? `${Math.round(min * 1024)} MB` : `${min} GB`} 至 ${max} GB。`); return Math.round(gb * GB / MB) * MB; };
async function room(folder, bytes) {
  const free = await statfs(folder).then((s) => s.bavail * s.bsize, () => Infinity);
  if (bytes > free) throw problem(`That takes ${(bytes / GB).toFixed(1)} GB at once, and the drive has ${(free / GB).toFixed(1)} GB left.`, `即刻要 ${(bytes / GB).toFixed(1)} GB，個碟淨返 ${(free / GB).toFixed(1)} GB。`);
}
const pick = (v, list, usual) => (list.includes(v) ? v : usual);

/** A new, empty disk of any kind, or one that keeps only what differs from a parent. */
export async function make(run, { folder, name, kind = 'vhdx', gigabytes, fixed, parent, block, sector }) {
  const ext = `.${pick(kind, ['vhd', 'vhdx', 'vhds'], 'vhdx')}`, target = newPath(folder, name, ext);
  if (parent) {
    const p = await inspect(parent);
    if (`.${p.kind.toLowerCase()}` !== ext) throw problem('A disk and its parent must be of the same kind.', '磁碟同母碟要同一種。');
    return intoNewFile(target, () => call(run, 'Create', [target, 0, 0, 0, fullPath(parent), '', 0]));
  }
  const bytes = whole(gigabytes, 3 / 1024, MAX_GB[ext]);
  if (fixed) await room(folder, bytes);
  const blocks = ext === '.vhd' ? 0 : pick(Number(block), [1, 2, 4, 8, 16, 32, 64, 128, 256], 0) * MB, sectors = ext === '.vhd' ? 512 : pick(Number(sector), [512, 4096], 512);
  // A set needs its backing file made with it.
  return intoNewFile(target, () => call(run, 'Create', [target, bytes, blocks, sectors, '', '', (fixed ? 1 : 0) | (ext === '.vhds' ? 8 : 0)]));
}
export const createFixed = (run, folder, name, gigabytes) => make(run, { folder, name, kind: 'vhd', gigabytes, fixed: true });

/** A bigger or smaller copy. Smaller works for VHDX, and only down to where the last partition ends. */
export async function resize(run, path, name, gigabytes, smallest = false) {
  const image = await source(run, path), ext = extname(path).toLowerCase(), target = beside(path, name, ext);
  const bytes = smallest ? 0 : whole(gigabytes, 3 / 1024, MAX_GB[ext]);
  if ((smallest || bytes < image.size) && ext === '.vhd') throw problem('Windows makes only a VHDX smaller. Convert the disk first.', 'Windows 淨係識縮細 VHDX，要先轉格式。');
  if (!smallest && bytes === image.size) throw problem('That is the size it has now.', '而家已經係呢個容量。');
  return intoNewFile(target, async () => { await copyFile(path, target, constants.COPYFILE_EXCL); await call(run, 'Size', [target, bytes, smallest ? 2 : 0]); });
}

/** A copy in another format or type. From a disk with a parent it makes one whole disk. */
export async function convert(run, path, name, format, fixed, block) {
  const image = await source(run, path, { child: true });
  if (!['vhd', 'vhdx', 'vhds'].includes(format)) throw problem('Choose VHD, VHDX or VHD Set.', '揀 VHD、VHDX 或者 VHD Set。');
  if (format === 'vhd' && image.size > MAX_GB['.vhd'] * GB) throw problem('This disk is too big for a VHD.', '呢個磁碟大過 VHD 裝得落。');
  if (fixed) await room(dirname(path), image.size);
  const target = beside(path, name, `.${format}`);
  return intoNewFile(target, () => call(run, 'Create', [target, 0, format === 'vhd' ? 0 : pick(Number(block), [1, 2, 4, 8, 16, 32, 64, 128, 256], 0) * MB, 0, '', fullPath(path), (fixed ? 1 : 0) | (format === 'vhds' ? 8 : 0)]));
}

/** A copy with its unused room given back. */
export async function compact(run, path, name) {
  const image = await source(run, path);
  if (image.grows === false) throw problem('A fixed size disk has nothing to give back.', '固定大小嘅磁碟冇位可以還。');
  const target = beside(path, name, extname(path).toLowerCase());
  return intoNewFile(target, async () => { await copyFile(path, target, constants.COPYFILE_EXCL); await call(run, 'Compact', [target]); });
}

export const details = (run, path) => call(run, 'Info', [fullPath(path)], { timeoutMs: 60_000 });

/** The disk, the one it builds on, and so on to the first. */
export async function chain(run, path) {
  const out = []; let at = fullPath(path);
  for (let i = 0; at && i < 64; i++) {
    if (out.some((x) => x.path.toLowerCase() === at.toLowerCase())) break;
    const d = await details(run, at).catch((e) => ({ error: e.message, zh: e.zh }));
    out.push({ path: at, ...d }); at = d.type === 4 ? d.parent : undefined;
  }
  return out;
}
/** The other disks in the folder that build on the same parent. Writing into the parent breaks them. */
export async function siblings(run, path) {
  const me = await details(run, path); if (me.type !== 4) return [];
  const root = dirname(fullPath(path)), names = (await readdir(root)).filter((n) => /\.a?vhdx?$/i.test(n) && n.toLowerCase() !== basename(path).toLowerCase()).slice(0, 200), out = [];
  for (const n of names) {
    const p = join(root, n), i = await inspect(p).catch(() => undefined);
    if (i?.child && (await details(run, p).catch(() => ({}))).parent?.toLowerCase() === me.parent?.toLowerCase()) out.push(p);
  }
  return out;
}
/** Writes what the disk changed into its parent. The disk itself is spent afterwards and is removed. */
export async function merge(run, path) {
  await source(run, path, { child: true });
  const me = await details(run, path);
  if (me.type !== 4 || !me.parent) throw problem('This disk has no parent to write into.', '呢個磁碟冇母碟。');
  if (await attached(run, me.parent) !== false) throw problem('The parent is attached. Detach it first.', '母碟掛載緊，要先卸載。');
  await call(run, 'Merge', [fullPath(path)]);
  await unlink(path);
  return inspect(me.parent);
}
export async function setParent(run, path, parent) {
  await source(run, path, { child: true, lost: (await details(run, path)).whole === false });
  await call(run, 'Parent', [fullPath(path), fullPath(parent)]);
  const now = await details(run, path); if (!now.whole) throw problem('That is not the parent this disk was made from.', '呢個唔係佢本身嘅母碟。');
  return now;
}
export async function newId(run, path) { await source(run, path); await call(run, 'NewId', [fullPath(path)]); return details(run, path); }
export async function track(run, path, on) { await source(run, path, { child: true }); await call(run, 'Track', [fullPath(path), !!on]); return details(run, path); }

// Points of a disk set. Windows has no call that lists them, so the ones made here are written down beside it.
const list = async (path) => { try { const v = JSON.parse(await readFile(`${path}.points.json`, 'utf8')); return Array.isArray(v) ? v.filter((x) => /^[0-9a-f-]{36}$/.test(x?.id) && typeof x.name === 'string') : []; } catch { return []; } };
export const points = (path) => list(fullPath(path));
export async function point(run, path, what, { name, id }) {
  const image = await source(run, path); if (image.kind !== 'VHD Set') throw problem('Only a disk set keeps points.', '淨係磁碟 Set 先有還原點。');
  const all = await list(path);
  if (what === 'take') id = randomUUID(); else if (!all.some((x) => x.id === id)) throw problem('That point is not in the list.', '清單冇呢個還原點。');
  if (!['take', 'apply', 'delete'].includes(what)) throw problem('Unknown request.', '唔識呢個要求。');
  await call(run, 'Point', [fullPath(path), id, what]);
  const next = what === 'take' ? [...all, { id, name: String(name || 'Point').slice(0, 80), at: Date.now() }] : what === 'delete' ? all.filter((x) => x.id !== id) : all;
  await writeFile(`${path}.points.json`, JSON.stringify(next)); return next;
}

/**
 * Runs a script behind the permission prompt and brings back what it says. The answer comes through
 * a file that only an administrator can have written, in a folder everyone can read.
 */
async function asAdmin(run, body, env = process.env) {
  const file = join(env.ProgramData ?? 'C:\\ProgramData', `mhf-${randomUUID()}.json`);
  const inner = `$ErrorActionPreference='Stop'; $o=@{}; try { ${body}; $o.ok=$true } catch { $o.ok=$false; $o.error=$_.Exception.Message }; [IO.File]::WriteAllText(${quoted(file)}, ($o | ConvertTo-Json -Depth 4 -Compress))`;
  const r = await elevatedPowershell(run, inner, 60 * 60_000);
  const said = await readFile(file, 'utf8').then((t) => JSON.parse(t.replace(/^\uFEFF/, '')), () => undefined);
  // The person's own account may not remove it; a few bytes with no secret in them can stay then.
  await unlink(file).catch(() => {});
  if (!said) throw problem(r.ok ? 'Windows did not say how it went.' : 'Windows did not allow it. Nothing was changed.', r.ok ? 'Windows 冇講結果。' : 'Windows 唔批，冇改過任何嘢。');
  if (!said.ok) throw problem(said.error || 'Windows did not do it.', said.error || 'Windows 做唔成。');
  return said;
}
const mount = (path, more = '') => `$i=Get-DiskImage -ImagePath ${quoted(path)}; $was=$i.Attached; if(-not $was){Mount-DiskImage -ImagePath ${quoted(path)} ${more}|Out-Null}; $n=(Get-DiskImage -ImagePath ${quoted(path)}|Get-Disk).Number`;
const unmount = (path) => `if(-not $was){Dismount-DiskImage -ImagePath ${quoted(path)}|Out-Null}`;

export const SYSTEMS = { ntfs: 'NTFS', refs: 'ReFS', exfat: 'exFAT', fat32: 'FAT32', dev: 'ReFS' };
/** Gives an empty disk one partition over all its room, a file system and a letter. A disk with anything on it is refused. */
export async function prepare(run, { path, system = 'ntfs', label = '', letter = '', unit = 0, table = 'GPT', keep = true }) {
  const image = await inspect(path); if (!['VHD', 'VHDX', 'VHD Set'].includes(image.kind) || image.child) throw problem('Only a disk of its own can be prepared.', '淨係獨立嘅磁碟先準備得。');
  if (!Object.hasOwn(SYSTEMS, system)) throw problem('Choose a file system from the list.', '喺清單揀檔案系統。');
  if (system === 'dev' && image.size < 50 * GB) throw problem('A Dev Drive needs at least 50 GB.', 'Dev Drive 最少要 50 GB。');
  if (system === 'fat32' && image.size > 32 * GB) throw problem('Windows formats FAT32 only up to 32 GB.', 'Windows 淨係識整 32 GB 以內嘅 FAT32。');
  const x = /^[D-Z]$/i.test(letter) ? letter.toUpperCase() : '', name = String(label).replace(/[*?/\\|.,;:+=<>[\]"\x00-\x1f]/g, '').slice(0, system === 'fat32' || system === 'exfat' ? 11 : 32), units = pick(Number(unit), [4096, 8192, 16384, 32768, 65536], 0);
  return asAdmin(run, `${mount(path)}; try { if((Get-Disk -Number $n).PartitionStyle -ne 'RAW'){throw 'This disk has something on it already. Only an empty disk is prepared here.'}; Initialize-Disk -Number $n -PartitionStyle ${table === 'MBR' ? 'MBR' : 'GPT'}; $p=New-Partition -DiskNumber $n -UseMaximumSize ${x ? `-DriveLetter ${x}` : '-AssignDriveLetter'}; $v=$p|Format-Volume -FileSystem ${SYSTEMS[system]} -NewFileSystemLabel ${quoted(name)}${units ? ` -AllocationUnitSize ${units}` : ''}${system === 'dev' ? ' -DevDrive' : ''} -Confirm:$false; $o.letter=[string]$p.DriveLetter } catch { ${unmount(path)}; throw }${keep ? '' : `; Dismount-DiskImage -ImagePath ${quoted(path)}|Out-Null`}`);
}
/** Makes the last partition as large or as small as it can be, so the disk around it can follow. */
export async function fitLast(run, path, how) {
  await source(run, path);
  return asAdmin(run, `${mount(path, '-NoDriveLetter')}; try { $p=Get-Partition -DiskNumber $n|Where-Object Type -ne 'Reserved'|Sort-Object Offset|Select-Object -Last 1; if(-not $p){throw 'This disk has no partition.'}; $s=$p|Get-PartitionSupportedSize; $to=${how === 'grow' ? '$s.SizeMax' : '$s.SizeMin'}; if($to -ne $p.Size){$p|Resize-Partition -Size $to}; $o.size=[string]$to } finally { ${unmount(path)} }`);
}
/** The smallest copy: the last partition is made smaller in the copy, then the disk is cut there. */
export async function smallest(run, path, name) {
  await source(run, path); const target = beside(path, name, extname(path).toLowerCase());
  if (extname(path).toLowerCase() !== '.vhdx') throw problem('Windows makes only a VHDX smaller. Convert the disk first.', 'Windows 淨係識縮細 VHDX，要先轉格式。');
  return intoNewFile(target, async () => { await copyFile(path, target, constants.COPYFILE_EXCL); await fitLast(run, target, 'shrink'); await call(run, 'Size', [target, 0, 2]); });
}

const task = (path) => `Material Storage disk ${Buffer.from(fullPath(path).toLowerCase()).reduce((h, b) => ((h * 31 + b) >>> 0), 7).toString(16)}`;
/** Attached again each time this person signs in, by a task that Windows shows and can remove. */
export async function atSignIn(run, path, on) {
  const name = quoted(task(path));
  if (on === undefined) return { on: (await run('schtasks.exe', ['/query', '/tn', task(path)], { timeoutMs: 20_000 })).ok };
  const command = Buffer.from(`Mount-DiskImage -ImagePath ${quoted(fullPath(path))}`, 'utf16le').toString('base64');
  await asAdmin(run, on ? `$u=[Security.Principal.WindowsIdentity]::GetCurrent().Name; Register-ScheduledTask -TaskName ${name} -Force -Action (New-ScheduledTaskAction -Execute powershell.exe -Argument '-NoProfile -WindowStyle Hidden -EncodedCommand ${command}') -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $u) -Principal (New-ScheduledTaskPrincipal -UserId $u -LogonType Interactive -RunLevel Highest)|Out-Null` : `Unregister-ScheduledTask -TaskName ${name} -Confirm:$false`);
  return { on };
}
