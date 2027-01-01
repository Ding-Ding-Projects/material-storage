// A disk that was written without attaching one. Windows itself opens it here where it can, and elsewhere the checking
// program for exFAT does.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { planDisk } from '../src/vhdx.js';

const MB = 1 << 20, body = (n, k) => { const b = new Uint8Array(n); for (let i = 0; i < n; i++) b[i] = (i * 31 + k * 7 + (i >> 8)) & 255; return b; };
const LIST = [{ kind: 'folder', path: ['Empty folder'] }, { kind: 'file', path: ['a.txt'], size: 5, mtime: 1.75e12 }, { kind: 'file', path: ['Folder', '早晨 Ünïcode.txt'], size: 70_000, mtime: 1.7e12 }, { kind: 'file', path: ['folder', 'zero.bin'], size: 0 }, { kind: 'file', path: ['Folder', 'deep', `${'x'.repeat(300)}.jpg`], size: 12_345 }, { kind: 'file', path: ['big.bin'], size: 5_000_001 }, { kind: 'file', path: ['A.TXT'], size: 9 }, { kind: 'file', path: ['hurt.bin'], size: 9000 }, ...Array.from({ length: 300 }, (_, i) => ({ kind: 'file', path: ['Many', `File number ${i}.dat`], size: i * 13 }))];
const open = async function* (e, k) { const b = body(e.size, k); for (let i = 0; i < b.length; i += 65_537) yield b.subarray(i, i + 65_537); };
async function write(file, plan, from = open) { const f = openSync(file, 'w'); let n = 0; for await (const b of plan.pieces(from)) n += writeSync(f, b); return { f, n }; }
const windows = process.platform === 'win32', fsck = !windows && spawnSync('fsck.exfat', ['-V']).status !== null, ps = (s) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference='Stop'; ${s}`]).toString().trim();
/** The partition alone, as its blocks say where it lies. */
function volume(file) { const b = readFileSync(file), at = 3 * MB, v = new DataView(b.buffer, b.byteOffset), bat = v.getUint32(192 * 1024 + 40, true), out = []; for (let i = 1; i * 8 < bat; i++) { const x = v.getBigUint64(at + i * 8, true); if ((x & 7n) !== 6n) break; const s = Number(x >> 20n) * MB; out.push(b.subarray(s, s + MB)); } return Buffer.concat(out); }
test('a disk with names, folders and sizes of every kind, the same each time', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'vhdx-')); t.after(() => rmSync(dir, { recursive: true, force: true })); const file = join(dir, 'a.vhdx'), plan = () => planDisk(LIST, { title: 'The family shop', seed: 'made up', mtime: 1.79e12 }), p = plan();
  const { f, n } = await write(file, p); closeSync(f); assert.equal(n, p.size); const again = join(dir, 'b.vhdx'); closeSync((await write(again, plan())).f); assert.ok(readFileSync(file).equals(readFileSync(again))); const b = readFileSync(file);
  for (const [k, e] of LIST.entries()) if (e.size) assert.ok(b.subarray(p.places.get(k), p.places.get(k) + e.size).equals(body(e.size, k)), e.path.join('/')); assert.equal(p.name(6), 'A (2).TXT'); assert.equal(p.name(4).length, 255);
  await assert.rejects((async () => { for await (const _ of p.pieces(async function* () { yield new Uint8Array(3); })); })(), /not as large/);
  // One that could not be read is taken out again, with its room.
  const x = openSync(file, 'r+'); for (const [at, bytes] of p.without([7])) writeSync(x, bytes, 0, bytes.length, at); closeSync(x);
  if (fsck) { const fs = join(dir, 'volume'); const { writeFileSync } = await import('node:fs'); const v = volume(file), size = Number(v.readBigUInt64LE(72)) * 512; writeFileSync(fs, v); execFileSync('truncate', ['-s', String(size), fs]); const r = spawnSync('fsck.exfat', ['-n', fs]); assert.equal(r.status, 0, `${r.stdout}${r.stderr}`); assert.match(String(r.stdout), /clean.*files 306/); }
  if (windows) {
    const letter = ps(`(Mount-DiskImage -ImagePath '${file}' -PassThru | Get-Disk | Get-Partition | Get-Volume).DriveLetter`).slice(-1); try {
      const at = (...q) => join(`${letter}:\\`, ...q); assert.deepEqual(readdirSync(`${letter}:\\`).filter((q) => q !== 'System Volume Information').sort(), ['A (2).TXT', 'Empty folder', 'Folder', 'Many', 'a.txt', 'big.bin'].sort()); assert.equal(readdirSync(at('Many')).length, 300); assert.ok(!existsSync(at('hurt.bin')));
      for (const [k, e] of LIST.entries()) if (e.kind === 'file' && k !== 7) { const dirName = e.path.slice(0, -1).map((q) => (q === 'folder' ? 'Folder' : q)); assert.ok(readFileSync(at(...dirName, p.name(k))).equals(Buffer.from(body(e.size, k))), e.path.join('/')); }
      assert.equal(ps(`(Get-Volume -DriveLetter ${letter}).FileSystem`), 'exFAT'); const c = spawnSync('chkdsk', [`${letter}:`]); assert.equal(c.status, 0, String(c.stdout)); console.log(String(c.stdout).split(/\r?\n/).filter(Boolean).slice(0, 6).join('\n'));
    } finally { ps(`Dismount-DiskImage -ImagePath '${file}' | Out-Null`); }
  }
});
test('large ones and odd ones have a plan too', () => {
  const p = planDisk([{ kind: 'file', path: ['a'], size: 40 * 2 ** 30 }, { kind: 'file', path: ['b'], size: 1 }], {}); assert.ok(p.size > 40 * 2 ** 30 && p.size < 40 * 2 ** 30 + 20 * MB); assert.equal(planDisk([], {}).size % MB, 0); assert.ok(planDisk([{ kind: 'file', path: ['a'], size: 6 * 2 ** 40 }], {}).size > 6 * 2 ** 40);
});
