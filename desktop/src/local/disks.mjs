// Whether a folder lies on a disk that reads slowly: one with turning plates, or one on a USB cable.
// Only Windows tells. What cannot be read is left out, never guessed.
import { execFile } from 'node:child_process';
import { join, resolve } from 'node:path';

const ran = (file, args) => new Promise((ok) => execFile(file, args, { timeout: 15_000, windowsHide: true }, (e, out) => ok(e ? '' : String(out))));
/** How it is connected and what kind it is, with | between them, as Windows writes them. */
export const readKind = (out) => { const [bus, kind] = out.trim().split('|'); return bus ? { bus, slow: kind === 'HDD' || (bus === 'USB' && kind !== 'SSD') } : undefined; };
const kept = new Map();
export async function diskOf(folder, { platform = process.platform, run = ran } = {}) {
  const letter = platform === 'win32' && /^([a-z]):/i.exec(run === ran ? resolve(folder) : folder)?.[1].toUpperCase();
  if (!letter) return undefined;
  if (run === ran && kept.has(letter)) return kept.get(letter);
  const asked = run(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command',
    `$p = Get-Partition -DriveLetter ${letter} -ErrorAction Stop; $d = Get-Disk -Number $p.DiskNumber; $m = Get-PhysicalDisk | Where-Object DeviceId -eq $p.DiskNumber | Select-Object -First 1; "$($d.BusType)|$($m.MediaType)"`]).then(readKind);
  if (run === ran) kept.set(letter, asked);
  return asked;
}
