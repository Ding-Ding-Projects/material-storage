import { expect, it } from 'vitest';
import { changes } from '../src/docs/compare';

it('aligns repeated paragraphs and counts only the changed text', () => {
  expect(changes(['a', 'b', 'a', 'z'], ['a', 'c', 'a', 'z'])).toEqual({
    added: 1, removed: 1, list: [{ added: false, line: 2, text: 'b' }, { added: true, line: 2, text: 'c' }],
  });
  expect(changes(['same'], ['same'])?.list).toEqual([]);
});
it('bounds the comparison and reports truncation without losing counts', () => {
  expect(changes(Array(2000).fill('a'), Array(2000).fill('b'))).toBeUndefined();
  const diff = changes([], Array(1001).fill('a'))!;
  expect(diff.added).toBe(1001);
  expect(diff.list).toHaveLength(100);
});
