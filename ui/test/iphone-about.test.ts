import { expect, test } from 'vitest';
import { keeps } from '../src/ios/about';

const on = [{ id: 'a' }, { id: 'b' }];
test('a file is only called safe when a place that works has all of it', () => {
  expect(keeps(undefined, on)).toEqual({ safe: false, n: 0 });
  expect(keeps({ packs: 4, places: {} }, on).safe).toBe(false);
  expect(keeps({ packs: 4, places: { a: 3 } }, on).safe).toBe(false);
  expect(keeps({ packs: 4, places: { a: 4, b: 3 } }, on)).toEqual({ safe: true, n: 1 });
  expect(keeps({ packs: 4, places: { a: 4 } }, [{ id: 'a', trouble: 'full' }]).safe).toBe(false);
  expect(keeps({ packs: 4, places: { gone: 4 } }, on).safe).toBe(false);
  expect(keeps({ packs: 0, places: {} }, on).safe).toBe(false);
});
