// Files read with programs of this computer. On Windows its own tar and picture reader do the work for real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runConvert } from '../src/local/convert.mjs';
import * as zip from '../src/local/minecraft/zip.mjs';

test('only the listed conversions are done, and only what is here is offered', async () => {
  const s = JSON.parse((await runConvert({ op: 'conv-status' })).output);
  if (process.platform === 'win32') assert.deepEqual([s['7z'].to, s.tiff.to], [['zip'], ['png', 'jpeg']]);
  for (const op of [{ from: 'exe', to: 'zip' }, { from: '7z', to: '../x' }, { from: '7z', to: 'zip', data: 'text' }]) assert.equal((await runConvert({ op: 'conv-file', data: new Uint8Array([1]), ...op })).ok, false);
});

test('Windows turns a 7z into a ZIP and a TIFF into a PNG', { skip: process.platform !== 'win32' && 'uses what Windows brings' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'conv-'));
  try {
    await mkdir(join(dir, 'in', 'sub'), { recursive: true });
    await writeFile(join(dir, 'in', 'a.txt'), 'hello'); await writeFile(join(dir, 'in', 'sub', 'b é.txt'), 'there');
    const tar = join(process.env.SystemRoot, 'System32', 'tar.exe');
    execFileSync(tar, ['-cf', join(dir, 'x.7z'), '--format=7zip', '-C', join(dir, 'in'), '.']);
    const r = await runConvert({ op: 'conv-file', from: '7z', to: 'zip', data: new Uint8Array(await readFile(join(dir, 'x.7z'))) });
    assert.equal(r.error, undefined);
    await writeFile(join(dir, 'y.zip'), r.data);
    assert.deepEqual((await zip.entries(join(dir, 'y.zip'))).map((e) => e.name).sort(), ['a.txt', 'sub/b é.txt']);
    execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Drawing; (New-Object Drawing.Bitmap 8,6).Save('${join(dir, 't.tif')}', [Drawing.Imaging.ImageFormat]::Tiff)`]);
    const p = await runConvert({ op: 'conv-file', from: 'tiff', to: 'png', data: new Uint8Array(await readFile(join(dir, 't.tif'))) });
    assert.equal(p.error, undefined);
    assert.deepEqual([...p.data.subarray(0, 4), p.data[19], p.data[23]], [0x89, 0x50, 0x4e, 0x47, 8, 6]);
    assert.match((await runConvert({ op: 'conv-file', from: '7z', to: 'zip', data: new Uint8Array(600) })).error, /could not be read/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
