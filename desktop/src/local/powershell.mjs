// Runs one PowerShell script and gives what it says.
import { execFile } from 'node:child_process';
import { join } from 'node:path';

const HEAD = "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; ";
const shell = () => join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
/** One question to Windows. PSModulePath is left out so that Windows' own modules are the ones used. */
export const powershell = (script, { timeout = 60_000, signal } = {}) => new Promise((ok, no) => {
  const env = { ...process.env }; for (const k of Object.keys(env)) if (/^psmodulepath$/i.test(k)) delete env[k];
  execFile(shell(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', HEAD + script], { windowsHide: true, timeout, signal, env, maxBuffer: 1 << 24 }, (e, out, err) => (e ? no(Object.assign(new Error(String(err || out || e.message).trim().slice(0, 1500)), { code: e.code, name: e.name })) : ok(String(out).trim())));
});
