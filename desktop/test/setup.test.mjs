import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { takeFirstValues } from '../src/first-values.mjs';

test('the answers of the setup are used once and checked', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'ms-first-')), 'first-values.json');
  await writeFile(file, '\uFEFF{"look":"plain","language":"xx","other":1}'); assert.deepEqual(await takeFirstValues(file), { look: 'plain' }); assert.equal(existsSync(file), false); assert.deepEqual(await takeFirstValues(file), {});
  await writeFile(file, 'not json'); assert.deepEqual(await takeFirstValues(file), {}); assert.equal(existsSync(file), false);
});
test('the setup for Linux refuses values that cannot work', { skip: process.platform !== 'linux' }, () => {
  const run = (...a) => spawnSync('bash', [new URL('../../setup.sh', import.meta.url).pathname, ...a], { encoding: 'utf8', input: '' });
  for (const [a, why] of [[['--look', 'nice'], /Choose one of/], [['--token', 'x'], /not an option/], [['--language'], /needs a value/]]) { const r = run(...a); assert.equal(r.status, 1); assert.match(r.stderr, why); }
  assert.equal(run('--help').status, 0);
});
