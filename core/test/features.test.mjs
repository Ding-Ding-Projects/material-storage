// The list of features may only claim what is there: each row that is done or partly done names a file and
// words in it, and the numbers above the table are the ones in the table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../../', import.meta.url), read = (f) => readFileSync(new URL(f, root), 'utf8');
test('every feature that is listed as built can be found in the code', () => {
  const text = read('docs/FEATURES.md'), proof = JSON.parse(read('docs/features-proof.json'));
  const rows = [...text.matchAll(/^\| (?!Feature|---)(.+?) \| (Done|Partly|Missing|Not needed here) \| ?(.*?) ?\|$/gm)].map((m) => ({ name: m[1], state: m[2], note: m[3] }));
  assert.equal(rows.length, 108); assert.equal(new Set(rows.map((r) => r.name)).size, 108);
  const count = (s) => rows.filter((r) => r.state === s).length;
  assert.ok(text.includes(`${count('Done')} done, ${count('Partly')} partly, ${count('Missing')} missing, ${count('Not needed here')} not needed here, of 108.`), 'the numbers above the table');
  for (const r of rows) {
    if (r.state === 'Missing' || r.state === 'Not needed here') { assert.ok(!proof[r.name] && r.note, `${r.name}: says why, and claims no code`); continue; }
    const [file, words] = [proof[r.name]?.slice(0, proof[r.name].indexOf('#')), proof[r.name]?.slice(proof[r.name].indexOf('#') + 1)];
    assert.ok(file && words && read(file).includes(words), `${r.name}: ${proof[r.name] ?? 'no place in the code'}`);
    if (r.state === 'Partly') assert.ok(r.note, `${r.name}: says what is left`);
  }
  assert.deepEqual(Object.keys(proof).filter((n) => !rows.some((r) => r.name === n)), []);
});
