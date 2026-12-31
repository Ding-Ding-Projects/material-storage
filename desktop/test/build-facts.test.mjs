import test from 'node:test';
import assert from 'node:assert/strict';
import { candidates, picture, taken } from '../../scripts/build-facts.mjs';

const dish = (n, o = {}) => ({ id: `hk-dish-000${n}`, name: { en: `Dish ${n}`, zhHant: `菜${n}` }, image: { path: `images/a/hk-dish-000${n}-x.png` }, ...o });
test('a dish is used once, and both halves of one build take the same', () => {
  const list = [dish(2), dish(1), dish(3, { image: undefined }), dish(4)];
  const notes = (tag, n) => ({ tag_name: tag, body: `## App\n\n- **Code name:** [Dish ${n} · 菜${n}](https://x/y.png)\n- **Installer:** run it` });
  assert.deepEqual(candidates(list, new Set(), 1).map((d) => d.en), ['Dish 1', 'Dish 2', 'Dish 4']);
  const used = taken([notes('desktop-v0.1.1-1-abc', 1), notes('desktop-v0.1.2-2-abc', 2)], 2);
  assert.deepEqual([...used], ['Dish 1 · 菜1']);
  assert.equal(candidates(list, used, 2)[0].en, 'Dish 2');
  assert.equal(candidates(list, new Set(['Dish 1 · 菜1', 'Dish 2 · 菜2', 'Dish 4 · 菜4']), 9).length, 0);
});
test('only pictures of the catalogue count', () => {
  assert.match(picture('images/steamed/hk-dish-0996-a.png'), /part-002\/hk-dish-0996-a\.png$/);
  assert.equal(picture('../x.png'), '');
});
