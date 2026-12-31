// Puts the command "material-storage" on the person's own PATH on Windows when the app is
// installed, and takes only that away when it is removed. Every other part of PATH stays as it is.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

export const COMMAND = 'material-storage.cmd';
const MARK = 'rem Made by the setup of Material Storage';
const PROBLEM = 'not-on-path.txt';

/** The small file that starts the installed version, hands on what was typed and gives back its exit code. */
export const launcher = (exe) => `@echo off\r\n${MARK}\r\n"%~dp0..\\${basename(dirname(exe))}\\${basename(exe)}" %*\r\nexit /b %errorlevel%\r\n`;

// PATH is read and written as it is stored, so names like %JAVA_HOME% stay and its kind is kept.
const SCRIPT = `
$ErrorActionPreference = 'Stop'
$key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($env:MS_KEY)
$dir = $env:MS_DIR
$had = @($key.GetValueNames()) -contains 'Path'
$kind = [Microsoft.Win32.RegistryValueKind]::ExpandString
$old = ''
if ($had) {
  $kind = $key.GetValueKind('Path')
  if ($kind -ne 'String' -and $kind -ne 'ExpandString') { throw "PATH is stored as $kind." }
  $old = [string]$key.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
}
$ours = { param($p) [Environment]::ExpandEnvironmentVariables($p).Trim().Trim('"').TrimEnd('\\') -ieq $dir.TrimEnd('\\') }
$parts = @($old -split ';')
$mine = @($parts | Where-Object { & $ours $_ })
if ($env:MS_DO -eq 'add') {
  if ($mine.Count) { exit 0 }
  $new = if ($old) { "$old;$dir" } else { $dir }
} else {
  if (-not $mine.Count) { exit 0 }
  $new = @($parts | Where-Object { -not (& $ours $_) }) -join ';'
}
if ($new) { $key.SetValue('Path', $new, $kind) } else { $key.DeleteValue('Path') }
$key.Close()
# Clearing a name that does not exist changes nothing, and tells running programs that names changed.
if ($env:MS_KEY -eq 'Environment') { [Environment]::SetEnvironmentVariable('MS_NOT_USED', $null, 'User') }
`;

/** Changes PATH in the registry. key is another place only in tests. */
export function changePath(what, dir, { key = 'Environment', run = spawn } = {}) {
  return new Promise((done) => {
    let said = '';
    const child = run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')], { windowsHide: true, env: { ...process.env, MS_KEY: key, MS_DIR: dir, MS_DO: what } });
    child.stderr?.on('data', (d) => { said += d; });
    child.on('error', (e) => done({ ok: false, error: e.message }));
    child.on('close', (code) => done(code === 0 ? { ok: true } : { ok: false, error: said.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500) || `It ended with ${code}.` }));
  });
}
const isOurs = (file) => { try { return readFileSync(file, 'utf8').includes(MARK); } catch { return false; } };

export async function addCommand(exe, o = {}) {
  const dir = join(dirname(exe), '..', 'bin'), file = join(dir, COMMAND);
  let r;
  try {
    mkdirSync(dir, { recursive: true });
    if (existsSync(file) && !isOurs(file)) throw new Error(`${file} belongs to another program.`);
    writeFileSync(file, launcher(exe));
    // Written first: Setup ends this step after a while on a slow computer, and then the next start must know to go on.
    writeFileSync(join(dir, PROBLEM), 'The command is not on PATH yet: it was not finished.\r\n');
    r = await changePath('add', dir, o);
  } catch (e) { r = { ok: false, error: e.message }; }
  // Setup goes on either way. The reason stays beside the command, and the next start tries again.
  try { if (r.ok) rmSync(join(dir, PROBLEM), { force: true }); else writeFileSync(join(dir, PROBLEM), `The command is not on PATH yet: ${r.error}\r\n`); } catch { /* the folder cannot be written */ }
  return r;
}
export async function removeCommand(exe, o = {}) {
  const dir = join(dirname(exe), '..', 'bin'), file = join(dir, COMMAND);
  if (isOurs(file)) rmSync(file, { force: true });
  rmSync(join(dir, PROBLEM), { force: true });
  return changePath('remove', dir, o);
}
/** At a normal start: tries again when setup could not do it. */
export const retryCommand = (exe, o) => (process.platform === 'win32' && existsSync(join(dirname(exe), '..', 'bin', PROBLEM)) ? addCommand(exe, o) : undefined);
