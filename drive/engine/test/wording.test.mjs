// Someone's own words outside the pages: the engine has to change a text exactly as the pages do (ui/src/vocab.ts).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
const kept = new Map(); globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) }; globalThis.window = new EventTarget();
const { applyVocabulary, saveVocabulary } = await import('../../../ui/src/vocab.ts');
const inEngine = (entries, texts) => JSON.parse(execFileSync(process.env.ENGINE_TOOL, { input: `${JSON.stringify({ op: 'wording', entries, texts })}\n` })).ok;
// All made up.
const OWN = { kettle: 'Blue Pot', kettles: 'Blue Pots', lamp: 'glow', box: '📦', fix: 'mend', 'Cargo Dock': 'Harbour', cargo: 'freight' };
const SAID = ['The kettle is on.', 'Kettles and a LAMP', 'lamps, Lamps, clamp, lamp_2, lamp-shade', 'box boxes Box', 'Cargo Dock could not be reached. Check the cargo.', 'fixes fixed fix', 'Nothing of it', '', ' lamp ', '燈 lamp 燈', "the lamp's box"];
test('the icon and the messages of Windows say what the pages say', () => { assert.ok(saveVocabulary(JSON.stringify({ entries: OWN })).ok); assert.deepEqual(inEngine(OWN, SAID), SAID.map((t) => applyVocabulary(t))); });
test('whole sentences, other signs and a capital of their own', () => assert.deepEqual(inEngine({ 'The boat sank.': 'Oh no!!', 'soup…': 'broth…', 'tin kettle': 'small pot', 'Tin Kettle': 'Small Pot!', kettle: 'pot' }, ['The boat sank. It did.', 'Warm soup… now', 'a tin kettle, a Tin Kettle, a kettle']), ['Oh no!! It did.', 'Warm broth… now', 'a small pot, a Small Pot!, a pot']));
test('a name behind a colon stays, and so does everything without a file', () => {
  assert.deepEqual(inEngine(OWN, ['The lamp is open in another kettle: lamp kettle.txt']), ['The glow is open in another Blue Pot: lamp kettle.txt']);
  for (const none of [null, {}, [], 'x', { a: 1, b: '' }]) assert.deepEqual(inEngine(none, ['a b lamp']), ['a b lamp']);
});
