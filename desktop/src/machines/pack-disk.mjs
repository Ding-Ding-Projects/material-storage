// Quick pack into a virtual disk on this computer: a new growing VHDX beside the folder, with every file copied in and
// checked. Windows asks for permission once. Only making the disk ready and letting go of it runs with more rights; the
// files are copied and read back as the person who is signed in.
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readFile, rm, stat, statfs, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { make } from './disk-change.mjs';
import { attached, elevatedPowershell, quoted } from './disks.mjs';
import { problem } from './problem.mjs';
import { sum } from './sealed.mjs';

const GB = 1024 ** 3, MOST_FILES_COST = 5000;
/** Twice what is needed: the disk only takes the room that is used, so this costs nothing and is never short. */
export const diskGb = (bytes, count) => Math.max(1, Math.ceil(((bytes * 1.04 + count * MOST_FILES_COST) * 2) / GB));

/** What runs behind the permission prompt: ready the disk, say its letter, wait for the copying to end, let go of it. */
export function script({ target, label, answer, over, pid }) {
  const path = quoted(target);
  return `$ErrorActionPreference='Stop'; $o=@{}; try { Mount-DiskImage -ImagePath ${path}|Out-Null; $n=(Get-DiskImage -ImagePath ${path}|Get-Disk).Number; if((Get-Disk -Number $n).PartitionStyle -ne 'RAW'){throw 'This disk is not empty.'}; Initialize-Disk -Number $n -PartitionStyle GPT; $p=New-Partition -DiskNumber $n -UseMaximumSize -AssignDriveLetter; $p|Format-Volume -FileSystem NTFS -NewFileSystemLabel ${quoted(label)} -Confirm:$false|Out-Null; $o.letter=[string]$p.DriveLetter; $o.ok=$true } catch { $o.ok=$false; $o.error=$_.Exception.Message }; [IO.File]::WriteAllText(${quoted(`${answer}.new`)}, ($o|ConvertTo-Json -Compress)); [IO.File]::Move(${quoted(`${answer}.new`)}, ${quoted(answer)}); if($o.ok){ while(-not (Test-Path -LiteralPath ${quoted(over)}) -and (Get-Process -Id ${Number(pid)} -ErrorAction SilentlyContinue)){ Start-Sleep -Milliseconds 300 } }; Dismount-DiskImage -ImagePath ${path} -ErrorAction SilentlyContinue|Out-Null`;
}

export async function packDisk(run, plan, target, env = process.env) {
  const free = await statfs(dirname(target)).then((s) => s.bavail * s.bsize, () => Infinity), need = plan.bytes * 1.05 + plan.files.length * MOST_FILES_COST + 64 * 1024 ** 2;
  if (need > free) throw problem(`That takes about ${(need / GB).toFixed(1)} GB, and the drive has ${(free / GB).toFixed(1)} GB left.`, `大約要 ${(need / GB).toFixed(1)} GB，個碟淨返 ${(free / GB).toFixed(1)} GB。`);
  const name = basename(target).replace(/\.vhdx$/i, ''); await make(run, { folder: dirname(target), name, kind: 'vhdx', gigabytes: diskGb(plan.bytes, plan.files.length) });
  const answer = join(env.ProgramData ?? 'C:\\ProgramData', `mhf-${randomUUID()}.json`), over = join(tmpdir(), `pack-${randomUUID()}`), label = name.replace(/[*?/\\|.,;:+=<>[\]"\x00-\x1f]/g, ' ').trim().slice(0, 32) || 'Pack';
  let ended, result; const held = elevatedPowershell(run, script({ target, label, answer, over, pid: process.pid }), 12 * 60 * 60_000).then((r) => { ended = r; });
  try {
    let said; for (;;) { said = await readFile(answer, 'utf8').then((t) => JSON.parse(t.replace(/^\uFEFF/, '')), () => undefined); if (said || ended) break; await new Promise((r) => setTimeout(r, 200)); }
    if (!said) throw problem('Windows did not allow it. Nothing was kept.', 'Windows 唔批，乜都冇留低。');
    if (!said.ok) throw problem(said.error || 'Windows could not ready the disk.', said.error || 'Windows 準備唔到個磁碟。');
    if (!/^[A-Z]$/.test(said.letter)) throw problem('Windows gave the disk no letter.', 'Windows 冇俾字母個磁碟。');
    for (const f of plan.files) {
      const to = join(`${said.letter}:\\`, ...f.name.split('/'));
      // Windows refuses to be asked for the top of a drive as a folder, even when it is there.
      if (f.name.includes('/')) await mkdir(dirname(to), { recursive: true });
      const before = await sum(f.from); await copyFile(f.from, to);
      if ((await stat(to)).size !== f.size || await sum(to) !== before) throw problem(`${f.name} is not the same on the disk.`, `${f.name} 喺磁碟度唔同咗。`);
    }
    result = { checked: plan.files.length };
  } finally {
    await writeFile(over, ''); await held; await unlink(answer).catch(() => {}); await rm(over, { force: true });
    // Only the disk made by this call is removed, and only when it was not finished.
    if (!result) await unlink(target).catch(() => {});
  }
  if (await attached(run, target) !== false) throw problem(`The disk is ready, but Windows still holds it. Detach ${target}.`, `個磁碟整好，但係 Windows 仲攞住，請卸載 ${target}。`);
  return result;
}
