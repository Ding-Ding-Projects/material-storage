// PATH is only ever changed in a scratch place of the registry here, never the real one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addCommand, changePath, COMMAND, launcher, removeCommand } from '../src/on-path.mjs';

const windows = process.platform === 'win32';
test('the command starts the version that is installed, beside it', () => {
  assert.equal(launcher('/x/app-1.2.3/The App.exe').split('\r\n')[2], '"%~dp0..\\app-1.2.3\\The App.exe" %*');
});

test('PATH keeps everything else, on Windows', { skip: !windows && 'only on Windows' }, async (t) => {
  const key = `Software\\MaterialStorageTest${process.pid}`, reg = (...a) => execFileSync('reg', a, { encoding: 'utf8' });
  // reg prints in the old code page of the computer, which has no letters such as é everywhere. This way none is lost.
  const look = `$k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('${key}'); if (@($k.GetValueNames()) -contains 'Path') { [string]$k.GetValueKind('Path') + ' ' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string]$k.GetValue('Path', '', 'DoNotExpandEnvironmentNames'))) }`;
  const read = () => { const [kind, v] = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', look], { encoding: 'utf8' }).trim().split(' '); return kind ? [{ ExpandString: 'REG_EXPAND_SZ', String: 'REG_SZ', MultiString: 'REG_MULTI_SZ' }[kind], Buffer.from(v ?? '', 'base64').toString('utf8')] : undefined; };
  t.after(() => reg('delete', `HKCU\\${key}`, '/f'));
  const base = mkdtempSync(join(tmpdir(), 'mhf path é ')), exe = join(base, 'app-1.0.0', 'The App.exe'), dir = join(base, 'bin');
  mkdirSync(join(base, 'app-1.0.0'));
  const old = `%JAVA_HOME%\\bin;C:\\A b;;${Array.from({ length: 60 }, (_x, i) => `C:\\a long folder name number ${i}`).join(';')};`;
  reg('add', `HKCU\\${key}`, '/v', 'Path', '/t', 'REG_EXPAND_SZ', '/d', old, '/f');
  assert.deepEqual(await addCommand(exe, { key }), { ok: true });
  assert.deepEqual(read(), ['REG_EXPAND_SZ', `${old};${dir}`]);
  assert.deepEqual(await addCommand(exe.replace('1.0.0', '1.0.1'), { key }), { ok: true });
  assert.deepEqual(read(), ['REG_EXPAND_SZ', `${old};${dir}`], 'an update adds no second one');
  assert.match(readFileSync(join(dir, COMMAND), 'utf8'), /app-1\.0\.1/);
  assert.deepEqual(await removeCommand(exe, { key }), { ok: true });
  assert.deepEqual(read(), ['REG_EXPAND_SZ', old]);
  assert.equal(existsSync(join(dir, COMMAND)), false);
  // No PATH at all: made, then gone again. Another kind of value: left alone.
  reg('delete', `HKCU\\${key}`, '/v', 'Path', '/f');
  assert.deepEqual(await changePath('add', dir, { key }), { ok: true });
  assert.equal(read()[1], dir);
  assert.deepEqual(await changePath('remove', dir, { key }), { ok: true });
  assert.equal(read(), undefined);
  reg('add', `HKCU\\${key}`, '/v', 'Path', '/t', 'REG_MULTI_SZ', '/d', 'C:\\x', '/f');
  assert.equal((await addCommand(exe, { key })).ok, false);
  assert.match(readFileSync(join(dir, 'not-on-path.txt'), 'utf8'), /not on PATH yet/);
  assert.equal(read()[0], 'REG_MULTI_SZ');
  // What was typed and the exit code go through.
  copyFileSync(process.execPath, exe);
  writeFileSync(join(dir, COMMAND), launcher(exe));
  const r = spawnSync('cmd.exe', ['/d', '/s', '/c', `""${join(dir, COMMAND)}" -e "console.log(process.argv[1]);process.exit(7)" "a b""`], { encoding: 'utf8', windowsVerbatimArguments: true });
  assert.equal(r.stdout.trim(), 'a b');
  assert.equal(r.status, 7);
  // A file of somebody else with the same name stays.
  writeFileSync(join(dir, COMMAND), '@echo mine');
  assert.equal((await addCommand(exe, { key })).ok, false);
  await removeCommand(exe, { key });
  assert.equal(readFileSync(join(dir, COMMAND), 'utf8'), '@echo mine');
});
