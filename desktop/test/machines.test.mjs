// The machine tools: real files in a temporary folder, and a stand-in for every outside program,
// so no machine is started, nothing is attached and no permission prompt appears.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMachines } from '../src/machines/index.mjs';
import { attachCommand } from '../src/machines/disks.mjs';

async function folder(t) {
  const dir = await mkdtemp(join(tmpdir(), 'mr-machines-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
const decode = (args) => Buffer.from(args.at(-1), 'base64').toString('utf16le');

test('a new VHD is written with valid checksums and reads back', async (t) => {
  const dir = await folder(t);
  const machines = createMachines({ platform: 'win32', appData: dir, documents: dir });
  const path = join(dir, 'demo.vhd');
  const made = await machines({ op: 'disk-create', folder: dir, name: 'demo', gigabytes: 4 });
  assert.equal(made.ok, true, made.error);
  assert.deepEqual([made.value.kind, made.value.size, made.value.grows], ['VHD', 4 * 1024 ** 3, true]);
  const bytes = await readFile(path);
  for (const [start, length, at] of [[0, 512, 64], [512, 1024, 36], [bytes.length - 512, 512, 64]]) {
    const part = Buffer.from(bytes.subarray(start, start + length));
    const stated = part.readUInt32BE(at);
    part.writeUInt32BE(0, at);
    assert.equal(~part.reduce((n, x) => n + x, 0) >>> 0, stated);
  }
  assert.equal((await machines({ op: 'disk-create', folder: dir, name: 'demo.vhd', gigabytes: 4 })).error, 'A file with that name is already there.');
  assert.equal((await machines({ op: 'disk-create', folder: dir, name: 'big', gigabytes: 3000 })).ok, false);
  assert.equal((await machines({ op: 'disk-list', folder: dir })).value.length, 1);
});

test('files that only look like images are called unknown', async (t) => {
  const dir = await folder(t);
  await writeFile(join(dir, 'a.iso'), 'not an image');
  await writeFile(join(dir, 'b.vhdx'), 'not an image');
  await writeFile(join(dir, 'c.txt'), 'x');
  const machines = createMachines({ platform: 'win32', appData: dir, documents: dir });
  assert.deepEqual((await machines({ op: 'disk-list', folder: dir })).value.map((d) => d.kind), ['unknown', 'unknown']);
});

test('attaching a VHD goes through the Windows prompt and a refusal is not success', async (t) => {
  const dir = await folder(t);
  const calls = [];
  const run = async (file, args) => {
    calls.push(decode(args));
    return calls.at(-1).includes('Get-DiskImage') ? { ok: true, output: 'False\r\n' } : { ok: false, output: '', error: 'canceled' };
  };
  const machines = createMachines({ run, platform: 'win32', appData: dir, documents: dir });
  const path = join(dir, "it's here.vhd");
  await machines({ op: 'disk-create', folder: dir, name: "it's here", gigabytes: 1 });
  const r = await machines({ op: 'disk-attach', path });
  assert.equal(r.value.ok, false);
  assert.equal(r.value.attached, false);
  assert.match(calls[0], /-Verb RunAs/);
  assert.match(attachCommand(path, true).shown, /it''s here\.vhd'/);
  assert.equal(attachCommand('D:\\x.iso', true).elevated, false);
});

test('a new disk stays in its folder, and nothing but an ordinary full path is touched', async (t) => {
  const dir = await folder(t);
  const calls = [];
  const machines = createMachines({ run: async (...a) => { calls.push(a); return { ok: true, output: '' }; }, platform: 'win32', appData: dir, documents: dir });
  for (const name of ['..\\up', '../up', 'a:stream', 'NUL', 'com1.x', 'end.', '', 'a|b']) {
    const r = await machines({ op: 'disk-create', folder: dir, name, gigabytes: 1 });
    assert.equal(r.ok, false, name);
    assert.ok(r.errorZh, name);
  }
  for (const bad of ['demo', '\\\\.\\PhysicalDrive0', '\\\\?\\C:\\x']) {
    assert.equal((await machines({ op: 'disk-create', folder: bad, name: 'd', gigabytes: 1 })).ok, false, bad);
  }
  for (const path of ['relative.vhd', '\\\\.\\x.vhd']) {
    assert.equal((await machines({ op: 'disk-attach', path })).ok, false, path);
    assert.equal((await machines({ op: 'disk-detach', path })).ok, false, path);
  }
  assert.equal(calls.length, 0);
  assert.equal((await machines({ op: 'disk-list', folder: dir })).value.length, 0);
});

test('a damaged header is unknown, not a crash', async (t) => {
  const dir = await folder(t);
  const bytes = Buffer.alloc(0x30000 + 12);
  bytes.write('vhdxfile');
  bytes.write('regi', 0x30000);
  bytes.writeUInt32LE(50, 0x30008);
  await writeFile(join(dir, 'cut.vhdx'), bytes);
  const machines = createMachines({ platform: 'win32', appData: dir, documents: dir });
  assert.equal((await machines({ op: 'disk-inspect', path: join(dir, 'cut.vhdx') })).value.kind, 'unknown');
});

test('only machines found on this computer are driven, with argument lists', async (t) => {
  const dir = await folder(t);
  await mkdir(join(dir, 'Virtual Machines', 'demo'), { recursive: true });
  const vmx = join(dir, 'Virtual Machines', 'demo', 'demo.vmx');
  await writeFile(vmx, 'displayName = "demo-one"\r\nmemsize = "4096"\r\nnumvcpus = "2"\r\n');
  const calls = [];
  const run = async (file, args) => { calls.push(args); return { ok: true, output: args[2] === 'list' ? `Total running VMs: 1\r\n${vmx}\r\n` : '' }; };
  const machines = createMachines({ run, platform: 'win32', appData: dir, documents: dir, vmrun: () => 'vmrun.exe' });
  const list = (await machines({ op: 'vm-list' })).value;
  assert.deepEqual(list.map((m) => [m.name, m.running, m.cores, m.memoryMb]), [['demo-one', true, 2, 4096]]);
  await machines({ op: 'vm-stop', path: vmx });
  assert.deepEqual(calls.at(-1), ['-T', 'ws', 'stop', vmx, 'soft']);
  const before = calls.length;
  assert.equal((await machines({ op: 'vm-start', path: join(dir, 'other.vmx') })).ok, false);
  assert.equal((await machines({ op: 'vm-snapshot', path: vmx, name: '-bad"' })).ok, false);
  assert.equal(calls.length, before);
});

test('away from Windows, or without VMware, it says what is missing', async (t) => {
  const dir = await folder(t);
  assert.deepEqual((await createMachines({ platform: 'linux' })({ op: 'check' })).value, { supported: false });
  assert.match((await createMachines({ platform: 'linux' })({ op: 'vm-list' })).error, /Windows only/);
  const none = createMachines({ platform: 'win32', appData: dir, documents: dir, vmrun: () => null });
  assert.match((await none({ op: 'vm-list' })).error, /not installed/);
  assert.equal((await none({ op: '__proto__' })).ok, false);
});

test('a snapshot is restored or deleted only when VMware lists exactly that name', async (t) => {
  const dir = await folder(t);
  await mkdir(join(dir, 'Virtual Machines', 'demo'), { recursive: true });
  const vmx = join(dir, 'Virtual Machines', 'demo', 'demo.vmx');
  await writeFile(vmx, 'displayName = "demo"\n');
  let names = ['Clean install', 'twin', 'twin'];
  const calls = [];
  const run = async (file, args) => {
    calls.push(args);
    if (args[2] === 'deleteSnapshot') names = names.filter((n) => n !== args[4]);
    return { ok: true, output: args[2] === 'listSnapshots' ? `Total snapshots: ${names.length}\n${names.join('\n')}\n` : '' };
  };
  const machines = createMachines({ run, platform: 'win32', appData: dir, documents: dir, vmrun: () => 'vmrun.exe' });
  const changes = () => calls.filter((c) => c[2] !== 'listSnapshots');
  for (const op of ['vm-restore', 'vm-delete-snapshot']) {
    for (const name of ['missing', 'twin', undefined]) assert.equal((await machines({ op, path: vmx, name })).ok, false, `${op} ${name}`);
    assert.equal((await machines({ op, path: join(dir, 'other.vmx'), name: 'Clean install' })).ok, false, op);
  }
  assert.equal(changes().length, 0);
  assert.equal((await machines({ op: 'vm-restore', path: vmx, name: 'Clean install' })).ok, true);
  assert.deepEqual(calls.at(-1), ['-T', 'ws', 'revertToSnapshot', vmx, 'Clean install']);
  assert.equal((await machines({ op: 'vm-delete-snapshot', path: vmx, name: 'Clean install' })).ok, true);
  assert.deepEqual(changes().at(-1), ['-T', 'ws', 'deleteSnapshot', vmx, 'Clean install']);
});

// Stands in for Windows: it reads which call of the disk library was asked for, with its values, and
// answers from a list. The real calls run on Windows in GitHub Actions.
function windows(answers = {}) {
  const calls = [], admin = [];
  const run = async (file, args) => {
    if (file === 'schtasks.exe') return { ok: false, output: '' };
    const outer = decode(args), inner = /'-EncodedCommand','([^']+)'/.exec(outer)?.[1];
    if (inner) {
      const script = Buffer.from(inner, 'base64').toString('utf16le'); admin.push(script);
      if (answers.admin === undefined) return { ok: false, output: '', error: 'canceled' };
      await writeFile(/WriteAllText\('([^']+)'/.exec(script)[1], JSON.stringify(answers.admin)); return { ok: true, output: '' };
    }
    const m = /\[Vd\]::(\w+)\((.*?)\); if \(\$null/s.exec(outer);
    if (!m) return { ok: true, output: outer.includes(').Attached') ? 'False\r\n' : '{"attached":false}' };
    const values = m[2].split(', ').map((x) => (/^\(\[long\]/.test(x) ? Number(x.slice(7, -1)) : x.replace(/^'|'$/g, ''))); calls.push([m[1], ...values]);
    const a = answers[m[1]], r = typeof a === 'function' ? await a(...values) : a;
    return r instanceof Error ? { ok: false, output: '', error: `said:${r.message}` } : { ok: true, output: JSON.stringify(r ?? {}) };
  };
  return { run, calls, admin };
}
const desk = (w, dir) => createMachines({ run: w.run, platform: 'win32', appData: dir, documents: dir });
const GB = 1024 ** 3;
const grown = async (path, size) => { const b = await readFile(path); b.writeBigUInt64BE(BigInt(size), b.length - 512 + 48); await writeFile(path, b); };

test('a change is made on a new file, and a refusal leaves only the original', async (t) => {
  const dir = await folder(t), no = new Error('0x00000005 Access is denied');
  await desk(windows(), dir)({ op: 'disk-create', folder: dir, name: 'a', gigabytes: 1 });
  const path = join(dir, 'a.vhd'), before = await readFile(path), w = windows({ Size: no, Create: no, Compact: no }), refused = desk(w, dir);
  for (const request of [{ op: 'disk-resize', path, name: 'b', gigabytes: 2 }, { op: 'disk-convert', path, name: 'b', format: 'vhdx' }, { op: 'disk-compact', path, name: 'b' }, { op: 'disk-create', folder: dir, name: 'b', gigabytes: 0.01, fixed: true }]) {
    const r = await refused(request);
    assert.equal(r.ok, false, request.op); assert.match(r.error, /does not let this account write there. \(0x00000005\)/, request.op); assert.ok(r.errorZh);
  }
  assert.deepEqual(await readdir(dir), ['a.vhd']); assert.deepEqual(await readFile(path), before);
  assert.deepEqual(w.calls.map((c) => c[0]), ['Size', 'Create', 'Compact', 'Create']);
  assert.deepEqual(w.calls[0], ['Size', join(dir, 'b.vhd'), 2 * GB, 0]);
  assert.deepEqual(w.calls[1], ['Create', join(dir, 'b.vhdx'), 0, 0, 0, '', path, 0]);
  assert.deepEqual(w.calls[3], ['Create', join(dir, 'b.vhd'), 10 * 1024 ** 2, 0, 512, '', '', 1]);
});

test('a change that worked shows the new file; a name in use and a wrong size are never tried', async (t) => {
  const dir = await folder(t), w = windows({ Size: (p, n) => grown(p, n) }), machines = desk(w, dir);
  await machines({ op: 'disk-create', folder: dir, name: 'a', gigabytes: 1 });
  await writeFile(join(dir, 'mine.vhd'), 'keep me');
  const path = join(dir, 'a.vhd');
  assert.equal((await machines({ op: 'disk-compact', path, name: 'mine' })).ok, false);
  assert.match((await machines({ op: 'disk-resize', path, name: 'b', gigabytes: 1 })).error, /size it has now/);
  assert.match((await machines({ op: 'disk-resize', path, name: 'b', gigabytes: 0.5 })).error, /only a VHDX smaller/);
  assert.match((await machines({ op: 'disk-resize', path, name: 'b', gigabytes: 3000 })).error, /to 2040 GB/);
  assert.equal((await machines({ op: 'disk-compact', path, name: '..\\up' })).ok, false);
  assert.equal(w.calls.length, 0); assert.equal(await readFile(join(dir, 'mine.vhd'), 'utf8'), 'keep me');
  const r = await machines({ op: 'disk-resize', path, name: 'b', gigabytes: 2 });
  assert.equal(r.ok, true, r.error); assert.equal(r.value.size, 2 * GB);
});

test('a chain is followed to its first disk, and merging removes only the spent child', async (t) => {
  const dir = await folder(t), base = join(dir, 'base.vhd'), child = join(dir, 'child.vhd'), other = join(dir, 'other.vhd');
  const w = windows({ Info: (p) => (p === base ? { type: 3, size: GB, whole: true } : { type: 4, size: GB, parent: base, whole: true }) }), machines = desk(w, dir);
  for (const n of ['base', 'child', 'other']) await machines({ op: 'disk-create', folder: dir, name: n, gigabytes: 1 });
  for (const p of [child, other]) { const b = await readFile(p); b.writeUInt32BE(4, b.length - 512 + 60); await writeFile(p, b); }
  assert.deepEqual((await machines({ op: 'disk-chain', path: child })).value.map((x) => x.path), [child, base]);
  assert.deepEqual((await machines({ op: 'disk-siblings', path: child })).value, [other]);
  assert.match((await machines({ op: 'disk-compact', path: child, name: 'x' })).error, /one whole disk/);
  assert.match((await machines({ op: 'disk-merge', path: base })).error, /no parent/);
  assert.equal((await machines({ op: 'disk-merge', path: child })).ok, true);
  assert.deepEqual((await readdir(dir)).sort(), ['base.vhd', 'other.vhd']);
});

test('a disk whose parent moved is pointed at it again, though Windows cannot say whether it is attached', async (t) => {
  const dir = await folder(t), child = join(dir, 'child.vhd'); let parent = '';
  const w = windows({ Info: () => ({ type: 4, size: GB, parent, whole: !!parent }), Parent: (_p, to) => { parent = to; return {}; } });
  const run = async (f, a, o) => (decode(a).includes('.Attached') ? { ok: false, output: '' } : w.run(f, a, o)), machines = createMachines({ run, platform: 'win32', appData: dir, documents: dir });
  await machines({ op: 'disk-create', folder: dir, name: 'child', gigabytes: 1 });
  const b = await readFile(child); b.writeUInt32BE(4, b.length - 512 + 60); await writeFile(child, b);
  const r = await machines({ op: 'disk-parent', path: child, parent: join(dir, 'moved.vhd') });
  assert.equal(r.ok, true, r.error); assert.equal(r.value.whole, true);
  assert.match((await machines({ op: 'disk-parent', path: child, parent: join(dir, 'moved.vhd') })).error, /Detach the disk first/);
});

test('preparing asks for permission once, refuses odd words, and says what the administrator side said', async (t) => {
  const dir = await folder(t), env = process.env.ProgramData; process.env.ProgramData = dir; t.after(() => { if (env === undefined) delete process.env.ProgramData; else process.env.ProgramData = env; });
  const w = windows({ admin: { ok: true, letter: 'S' } }), machines = desk(w, dir), path = join(dir, 'a.vhd');
  await machines({ op: 'disk-create', folder: dir, name: 'a', gigabytes: 1 });
  assert.equal((await machines({ op: 'disk-prepare', path, system: 'ntfs', label: "my 'disk'; rm", letter: 's' })).value.letter, 'S');
  assert.match(w.admin[0], /PartitionStyle -ne 'RAW'/); assert.match(w.admin[0], /-DriveLetter S;/); assert.match(w.admin[0], /-NewFileSystemLabel 'my ''disk'' rm'/);
  assert.match((await machines({ op: 'disk-prepare', path, system: 'dev' })).error, /at least 50 GB/);
  assert.match((await machines({ op: 'disk-prepare', path, system: 'ext4' })).error, /from the list/);
  const no = windows({ admin: { ok: false, error: 'This disk has something on it already.' } }); assert.match((await desk(no, dir)({ op: 'disk-prepare', path })).error, /something on it already/);
  assert.match((await desk(windows(), dir)({ op: 'disk-prepare', path })).error, /did not allow it/);
  assert.deepEqual(await readdir(dir), ['a.vhd']);
});
