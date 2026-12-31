// Bytes made on the page land in the folder for saved files, under a safe name, over nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { cleanName, saveMade } from '../src/save-made.mjs';

const folder = (t) => { const d = mkdtempSync(join(tmpdir(), 'ms-made-')); t.after(() => rmSync(d, { recursive: true, force: true })); return d; };
const one = new Uint8Array([1, 2, 3]);

test('writes the bytes and gives back the full path', async (t) => {
  const dir = folder(t), path = await saveMade(dir, 'note.txt', one);
  assert.equal(path, join(dir, 'note.txt')); assert.deepEqual([...readFileSync(path)], [1, 2, 3]);
});
test('a folder that is not there yet is made', async (t) => {
  const dir = join(folder(t), 'new'); assert.equal(await saveMade(dir, 'a.txt', one), join(dir, 'a.txt'));
});
test('a taken name gets a number and nothing is written over', async (t) => {
  const dir = folder(t); writeFileSync(join(dir, 'a.tar.gz'), 'mine'); writeFileSync(join(dir, 'plain'), 'mine');
  assert.equal(basename(await saveMade(dir, 'a.tar.gz', one)), 'a (2).tar.gz');
  assert.equal(basename(await saveMade(dir, 'a.tar.gz', one)), 'a (3).tar.gz');
  assert.equal(basename(await saveMade(dir, 'plain', one)), 'plain (2)');
  assert.equal(readFileSync(join(dir, 'a.tar.gz'), 'utf8'), 'mine');
});
test('the name never leaves the folder', async (t) => {
  const dir = folder(t);
  for (const name of ['../up.txt', '..\\up.txt', 'C:\\x\\y.txt', '/etc/x', '..', '.', '']) assert.equal(dirname(await saveMade(dir, name, one)), dir, name);
  assert.equal(readdirSync(dir).length, 7);
});
test('reserved names, trailing dots and odd characters are cleaned', () => {
  for (const [from, to] of [['CON', '_CON'], ['nul.txt', '_nul.txt'], ['com1.tar.gz', '_com1.tar.gz'], ['lpt¹', '_lpt¹'], ['Aux .txt', '_Aux .txt'], ['a.txt. . ', 'a.txt'], ['a:b*c?.txt', 'a_b_c_.txt'], ['a\nb', 'a_b'], ['...', 'File'], ['', 'File'], ['console.txt', 'console.txt'], ['.env', '.env']]) assert.equal(cleanName(from), to, JSON.stringify(from));
  const long = cleanName(`${'é'.repeat(300)}.json`); assert.ok(Buffer.byteLength(long) <= 200 && long.endsWith('.json'));
});
test('only bytes are written', async (t) => {
  const dir = folder(t);
  for (const bad of ['text', [1], null, undefined, { length: 1 }]) await assert.rejects(saveMade(dir, 'a', bad), /could not be saved/);
  assert.deepEqual(readdirSync(dir), []);
});
test('the page reaches it under the name it uses', () => {
  const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  assert.match(src('ipc.mjs'), /handle\('storage:save-made', .*saveMade\(saves\(\), name, bytes\)/);
  assert.match(src('preload.cjs'), /saveMade: invoke\('storage:save-made'\)/);
});
