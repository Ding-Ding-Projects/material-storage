import { describe, expect, it } from 'vitest';
import { createWorkbook, Editor, keyOf, open, save } from '../src/docs/sheets';
import { splitFields } from '../src/docs/sheets/cleanup';
import { matchingNumbers, sorting } from '../src/docs/sheets/screen/panels';
import { desk } from './docs-sheets-desk';

const range = { r1: 0, r2: 3, c1: 0, c2: 0 };
describe('sheet data tools', () => {
  it('removes duplicates in the selection only, preserving data types, undo and redo', () => {
    const wb = createWorkbook(), e = new Editor(wb), s = wb.sheets[0];
    e.setCells(s, [1, '1', 1, 2].map((value, r) => ({ r, c: 0, value })));
    e.setInput(s, 2, 1, 'outside');
    expect(e.removeDuplicates(s, range)).toBe(1);
    expect(s.cells.get(keyOf(2, 0))?.v).toBe(2);
    expect(s.cells.get(keyOf(2, 1))?.v).toBe('outside');
    e.undo();
    expect(s.cells.get(keyOf(3, 0))?.v).toBe(2);
    e.redo();
    expect(s.cells.has(keyOf(3, 0))).toBe(false);
  });
  it('splits quoted fields without executing text and never overwrites a neighbour', () => {
    const wb = createWorkbook(), e = new Editor(wb), s = wb.sheets[0];
    e.setInput(s, 0, 0, '"a,b",=1+2,003');
    e.setInput(s, 0, 2, 'keep');
    expect(() => splitFields(s, range, ',')).toThrow();
    e.setInput(s, 0, 2, '');
    e.setCells(s, splitFields(s, range, ','));
    expect([0, 1, 2].map(c => s.cells.get(c)?.v)).toEqual(['a,b', '=1+2', '003']);
    expect(s.cells.get(1)?.f).toBeUndefined();
    for (const format of ['xlsx', 'ods'] as const) {
      const saved = open(save(wb, format), 'book.' + format).sheets[0];
      expect(saved.cells.get(1)?.v).toBe('=1+2');
      expect(saved.cells.get(1)?.f).toBeUndefined();
      expect(saved.cells.get(2)?.v).toBe('003');
    }
    e.undo();
    expect(s.cells.get(0)?.v).toBe('"a,b",=1+2,003');
  });
  it('protects hidden rows and formulas from compaction', () => {
    const wb = createWorkbook(), e = new Editor(wb), s = wb.sheets[0];
    s.rows.set(1, { hidden: true });
    expect(() => e.removeDuplicates(s, range)).toThrow();
    s.rows.clear(); e.setInput(s, 1, 0, '=1+1');
    expect(() => e.removeDuplicates(s, range)).toThrow();
  });
  it('selects numeric values inclusively and rejects ambiguous rounded values', () => {
    const wb = createWorkbook(), e = new Editor(wb), s = wb.sheets[0];
    e.setCells(s, ['Price', 1.2, 1.3, 2].map((value, r) => ({ r, c: 0, value })));
    const view = desk(document.body.appendChild(document.createElement('div')), e);
    try {
      const options = { ...sorting(view.grid), range, threshold: '1.3', col: 0 };
      expect(matchingNumbers(view.grid, options)).toEqual(['1.3', '2']);
      expect(matchingNumbers(view.grid, { ...options, comparison: 'below' })).toEqual(['1.2']);
      e.setStyle(s, range, { numFmt: '0' });
      expect(() => matchingNumbers(view.grid, options)).toThrow();
    } finally { view.destroy(); }
  });
});
