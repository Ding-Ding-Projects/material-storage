// The files as a drive letter on Windows, or as a folder on Linux. Windows uses its own WebDAV client,
// so nothing is installed. Linux uses rclone, which this app fetches from its maker, over FUSE.
import { execFile, spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdir, rm, rmdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { powershell } from '../local/powershell.mjs';
import { createDav } from './webdav.mjs';

const LETTERS = 'DEFGHIJKLMNOPQRSTUVWXYZ'.split(''), KEY = 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\WebClient\\Parameters';
const say = (m) => { throw new Error(m); };
const sh = (file, args, ms = 60_000) => new Promise((done) => execFile(file, args, { windowsHide: true, timeout: ms }, (e, out, err) => done({ ok: !e, out: String(out), error: e ? String(err || out || e.message).trim() : '' })));
// Windows keeps its client asleep until something asks for it. Any signed-in person may send the start signal.
const WAKE = `$s = Get-Service WebClient -ErrorAction SilentlyContinue
if (-not $s) { 'missing'; exit }
if ($s.StartType -eq 'Disabled') { 'disabled'; exit }
if ($s.Status -ne 'Running') {
  $p = New-Object System.Diagnostics.Eventing.EventProvider ([guid]'22b6d684-fa63-4578-87c9-effcbe6643c7')
  $d = New-Object System.Diagnostics.Eventing.EventDescriptor 1,0,0,4,0,0,0
  [void]$p.WriteEvent([ref]$d, [guid]::Empty, 0, [IntPtr]::Zero); $p.Dispose()
  try { $s.WaitForStatus('Running', [TimeSpan]::FromSeconds(20)) } catch {}; $s.Refresh()
}
if ($s.Status -eq 'Running') { 'running' } else { 'asleep' }`;
const WHY = { missing: 'This Windows has no WebDAV client. On Windows Server it is a feature to add first.', disabled: 'The WebClient service of Windows is switched off. Open Services, set WebClient to Manual, then try again.' };

/** `id` and `label` tell a further drive from the first one, which has neither. `taken` gives every letter of this app. */
export function createDrive({ vault, changed, kv, need, dir, id = '', label = () => '', taken = () => new Set(), platform = process.platform, home = homedir(), run = sh, ps = powershell, start = spawn, exists = existsSync, tell = () => {} }) {
  const dav = createDav({ vault, changed }), windows = platform === 'win32'; let at = '', letter = '', child;
  const saved = async () => (await kv.get('drive')) ?? {}, keep = async (o) => kv.set('drive', { ...(await saved()), ...o });
  // Never look at our own letter: Windows would ask this very process for the answer while it waits here, and both would stand still.
  const free = () => LETTERS.filter((l) => l !== letter && !taken().has(l) && !exists(`${l}:\\`)), title = () => label() || 'Material Storage', folder = () => (label() ? `Material Storage - ${label().replace(/[<>:"|?*\\/\u0000-\u001f]/g, '_').trim()}` : 'Material Storage'), open = id ? `drive-open-${id}` : 'drive-open';
  const fuse = () => (process.env.PATH ?? '').split(':').some((d) => d && (exists(join(d, 'fusermount3')) || exists(join(d, 'fusermount'))));
  const mounted = (p) => { try { return readFileSync('/proc/self/mounts', 'utf8').split('\n').some((l) => l.split(' ')[1]?.replace(/\\040/g, ' ') === p); } catch { return false; } };
  const limit = async () => { const r = await ps(`(Get-ItemProperty '${KEY}').FileSizeLimitInBytes`, { timeout: 15_000 }).catch(() => ''); return Number(r) ? Number(r) >>> 0 : 50_000_000; };
  const unmountLinux = async (p) => { for (const f of ['fusermount3', 'fusermount']) if ((await run(f, ['-uz', p], 10_000)).ok) return; };

  async function onWindows(want) {
    const was = (await saved()).letter, l = LETTERS.includes(want?.[0]) ? want[0] : was && !taken().has(was) ? was : free().includes('S') ? 'S' : free().at(-1); if (!l) say('Every drive letter is in use.');
    if (taken().has(l) || exists(`${l}:\\`)) say(`${l}: is already in use. Choose another letter.`);
    const s = await ps(WAKE, { timeout: 45_000 }).catch(() => 'asleep'); if (WHY[s]) say(WHY[s]);
    const r = await run('net', ['use', `${l}:`, dav.unc(), '/persistent:no']);
    if (!r.ok) say(/\b(67|53|1060)\b/.test(r.error) ? 'Windows did not start its WebDAV client. Wait a moment and try again.' : r.error);
    // Explorer would show the long address of the server. This gives the drive its own name.
    void ps(`$k = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\MountPoints2\\${dav.unc().replaceAll('\\', '#')}'; New-Item $k -Force | Out-Null; Set-ItemProperty $k _LabelFromReg '${title().replaceAll("'", "''")}'`, { timeout: 15_000 }).catch(() => {});
    letter = l; at = `${l}:`;
  }
  async function onLinux() {
    if (!fuse()) say('This needs FUSE, a part of Linux that most systems have. Install the package fuse3 with your software centre, then try again.');
    const p = join(home, folder()), cache = join(dir, open); if (mounted(p)) await unmountLinux(p);
    await mkdir(p, { recursive: true }); if (readdirSync(p).length) say(`The folder ${p} already holds something. Move that away first.`);
    const rclone = await need('rclone'); await rm(cache, { recursive: true, force: true }); await mkdir(cache, { recursive: true, mode: 0o700 });
    let last = ''; child = start(rclone, ['mount', ':webdav:', p, '--webdav-url', dav.address(), '--webdav-vendor', 'other', '--config', '/dev/null', '--vfs-cache-mode', 'writes', '--vfs-write-back', '1s', '--vfs-cache-max-age', '1m', '--dir-cache-time', '3s', '--cache-dir', cache, '--volname', title(), '--devname', 'material-storage', '--ask-password=false'], { stdio: ['ignore', 'ignore', 'pipe'] });
    const mine = child; mine.stderr.on('data', (d) => { last = String(d).trim() || last; }); let gone = false; mine.once('error', (e) => { gone = true; last = e.message; }); mine.once('exit', () => { gone = true; if (child === mine) { child = undefined; at = ''; void dav.stop(); tell(); } });
    for (let i = 0; i < 100 && !gone && !mounted(p); i++) await new Promise((r) => { setTimeout(r, 100); });
    if (!mounted(p)) { mine.kill(); child = undefined; say(`The folder could not be made. ${last.split('\n').at(-1).slice(0, 300)}`); }
    at = p;
  }
  async function unmount() {
    if (!at) { await dav.stop(); return; }
    if (windows) await run('net', ['use', `${letter}:`, '/delete', '/y']);
    else { const c = child; child = undefined; const over = c && new Promise((r) => { c.once('exit', r); setTimeout(r, 8000); }); c?.kill('SIGTERM'); await over; if (mounted(at)) await unmountLinux(at); await rmdir(at).catch(() => {}); await rm(join(dir, open), { recursive: true, force: true }); }
    at = ''; letter = ''; await dav.stop();
  }
  const on = async (o = {}) => { if (at) return { at }; await dav.start(); try { await (windows ? onWindows(o.letter) : onLinux()); } catch (e) { await dav.stop(); throw e; } await keep({ last: true, ...(windows ? { letter } : {}) }); tell(); return { at }; };
  return {
    unmount, get at() { return at; }, dav,
    /** Put back after a start, when the person wants it to be there. */
    async again() { if ((await saved()).auto && !at) await on().catch(() => {}); },
    ops: {
      'drive.state': async () => { const s = await saved(); return { on: !!at, at: at || undefined, auto: !!s.auto, kind: windows ? 'windows' : 'linux', can: windows || fuse(), why: windows || fuse() ? undefined : 'This needs FUSE, a part of Linux that most systems have. Install the package fuse3 with your software centre, then try again.', ...(windows ? { letter: `${s.letter ?? (free().includes('S') ? 'S' : free().at(-1))}:`, letters: free().map((l) => `${l}:`), limit: await limit() } : {}) }; },
      'drive.on': on, 'drive.off': async () => { await unmount(); await keep({ last: false }); tell(); return {}; }, 'drive.auto': async ({ on: v }) => { await keep({ auto: v === true }); return {}; },
      /** Windows asks the person itself before this runs. */
      'drive.raise': async () => { if (!windows) return {}; await ps(`Start-Process powershell.exe -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-Command',"Set-ItemProperty '${KEY}' FileSizeLimitInBytes -Type DWord -Value ([uint32]::MaxValue)"`, { timeout: 120_000 }).catch(() => say('Windows did not change the setting. It needs the yes of an administrator.')); if (await limit() < 4e9) say('Windows did not change the setting. It needs the yes of an administrator.'); return { again: true }; },
    },
  };
}
