// The graphics cards of this computer and how much memory each has. What cannot be read is left out,
// never guessed.
import { execFile } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';

const MIB = 1024 * 1024;
const ran = (file, args) => new Promise((ok) => execFile(file, args, { timeout: 8000, windowsHide: true, maxBuffer: MIB }, (e, out) => ok(e ? '' : String(out))));

/** One card on each line: its name, its memory in MiB, what is free of it, its driver and how new its kind is. */
export const readNvidia = (out) => out.split(/\r?\n/).map((l) => l.split(',').map((x) => x.trim())).filter((x) => x.length >= 4 && Number(x[1]) > 0).map(([name, all, free, driver, kind]) => ({ name, memory: Number(all) * MIB, free: Number(free) * MIB || undefined, driver, ...(Number(kind) ? { nvidia: Number(kind) } : {}) }));
/** What Windows wrote down for each card: name, bytes and driver, with | between them. */
export const readWindows = (out) => {
  const seen = new Set();
  return out.split(/\r?\n/).map((l) => l.trim().split('|')).filter((x) => x.length === 3 && Number(x[1]) >= 512 * MIB && !seen.has(x.join()) && seen.add(x.join())).map(([name, bytes, driver]) => ({ name, memory: Number(bytes), driver }));
};
const ASK = "Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' -ErrorAction SilentlyContinue | ForEach-Object { $m = $_.'HardwareInformation.qwMemorySize'; if ($m) { \"$($_.DriverDesc)|$([uint64]$m)|$($_.DriverVersion)\" } }";

export async function readCards({ platform = process.platform, arch = process.arch, run = ran, drm = '/sys/class/drm', total = os.totalmem() } = {}) {
  // A Mac's processor and graphics share one memory, of which about two thirds may go to graphics.
  if (platform === 'darwin') return arch === 'arm64' ? [{ name: 'Apple', memory: Math.floor(total * 2 / 3), shared: true }] : [];
  const smi = async (what) => readNvidia(await run('nvidia-smi', [`--query-gpu=name,memory.total,memory.free,driver_version${what}`, '--format=csv,noheader,nounits']));
  let nvidia = await smi(',compute_cap'); if (!nvidia.length) nvidia = await smi(''); // an old driver does not know the last question
  if (platform === 'win32') {
    const all = readWindows(await run(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', ASK]));
    return [...nvidia, ...all.filter((c) => !(nvidia.length && /nvidia/i.test(c.name)))];
  }
  const others = await Promise.all((await readdir(drm).catch(() => [])).filter((x) => /^card\d+$/.test(x)).map(async (x) => ({ name: 'AMD', memory: Number(await readFile(join(drm, x, 'device', 'mem_info_vram_total'), 'utf8').catch(() => 0)) })));
  return [...nvidia, ...others.filter((c) => c.memory >= 512 * MIB)];
}
let kept;
/** The same, asked at most every five minutes. */
export const cards = () => { if (!kept || Date.now() - kept.at > 300_000) kept = { at: Date.now(), list: readCards().catch(() => []) }; return kept.list; };
