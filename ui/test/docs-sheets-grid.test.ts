import { describe, it, expect } from 'vitest';
import { createWorkbook, keyOf, mount } from '../src/docs/sheets';

function setup(rows = 100_000, readOnly = false) {
  const wb = createWorkbook();
  const sheet = wb.sheets[0];
  for (let r = 0; r < rows; r++) sheet.cells.set(keyOf(r, 0), { v: r + 1, s: 0 });
  sheet.cells.set(keyOf(0, 1), { v: '<img src=x onerror=alert(1)>', s: 0 });
  const host = document.body.appendChild(document.createElement('div'));
  let changes = 0;
  const grid = mount(host, wb, { onChange: () => changes++, readOnly });
  const scroller = host.querySelector<HTMLElement>('.sheet-grid')!;
  const cell = (ref: string) => host.querySelector<HTMLElement>(`[data-cell="${ref}"]`);
  const key = (k: string, more: KeyboardEventInit = {}, target: Element = scroller) => target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...more }));
  return { wb, sheet, host, grid, scroller, cell, key, changes: () => changes };
}

describe('the grid', () => {
  it('draws only what is in view of 100,000 rows, and scrolls to the end of them', () => {
    const { host, scroller, cell, grid } = setup();
    expect(host.querySelectorAll('.sheet-cell').length).toBeLessThan(400);
    expect(cell('A1')!.textContent).toBe('1');
    expect(cell('A100000')).toBeNull();
    scroller.scrollTop = 22 * 99_990;
    scroller.dispatchEvent(new Event('scroll'));
    expect(cell('A100000')!.textContent).toBe('100000');
    expect(cell('A1')).toBeNull();
    expect(host.querySelectorAll('.sheet-cell').length).toBeLessThan(400);
    grid.destroy();
  });

  it('shows file text as text', () => {
    const { host, cell, grid } = setup(5);
    expect(cell('B1')!.textContent).toBe('<img src=x onerror=alert(1)>');
    expect(host.querySelector('img')).toBeNull();
    grid.destroy();
  });

  it('keeps frozen rows in view', () => {
    const { grid, scroller, cell, sheet } = setup(1000);
    grid.editor.freeze(sheet, 1, 0);
    scroller.scrollTop = 22 * 500;
    scroller.dispatchEvent(new Event('scroll'));
    expect(cell('A1')!.style.top).toBe(`${22 + 22 * 500}px`);
    expect(cell('A502')).not.toBeNull();
    grid.destroy();
  });

  it('edits with the keyboard, undoes, and reports each change', () => {
    const { host, grid, sheet, cell, key, changes } = setup(5);
    key('F2');
    const field = () => host.querySelector('input')!;
    expect(field().value).toBe('1');
    field().value = '=1+41';
    key('Enter', {}, field());
    expect([cell('A1')!.textContent, grid.selection.r1, changes()]).toEqual(['42', 1, 1]);
    key('z', { ctrlKey: true });
    expect(cell('A1')!.textContent).toBe('1');
    key('y', { ctrlKey: true });
    key('ArrowDown');
    key('ArrowDown', { shiftKey: true });
    expect(grid.selection).toEqual({ r1: 2, c1: 0, r2: 3, c2: 0 });
    key('Delete');
    expect(sheet.cells.has(keyOf(2, 0))).toBe(false);
    key('7');
    field().value = '007';
    key('Escape', {}, field());
    expect(sheet.cells.has(keyOf(3, 0))).toBe(false);
    grid.destroy();
    expect(host.children.length).toBe(0);
  });

  it('copies and pastes plain text', () => {
    const { grid, scroller, sheet } = setup(5);
    let copied = '';
    const clip = (type: string, data: { getData: () => string; setData: (k: string, v: string) => void }) => {
      const e = new Event(type, { cancelable: true, bubbles: true });
      Object.defineProperty(e, 'clipboardData', { value: data });
      scroller.dispatchEvent(e);
    };
    grid.select({ r1: 0, c1: 0, r2: 1, c2: 0 });
    clip('copy', { getData: () => '', setData: (_, v) => { copied = v; } });
    expect(copied).toBe('1\n2');
    grid.select({ r1: 0, c1: 2, r2: 0, c2: 2 });
    clip('paste', { getData: () => 'x\t007\r\n3\t=C2*2\r\n', setData: () => {} });
    expect([sheet.cells.get(keyOf(0, 3))!.v, sheet.cells.get(keyOf(1, 3))!.v]).toEqual(['007', 6]);
    grid.destroy();
  });

  it('changes nothing when read only', () => {
    const { host, grid, key, cell, changes } = setup(5, true);
    key('Delete');
    key('F2');
    key('9');
    cell('A1')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect([host.querySelector('input'), cell('A1')!.textContent, changes()]).toEqual([null, '1', 0]);
    grid.destroy();
  });
});

describe('the grid as a real browser drives it', () => {
  it('opens a cell on a double press, though the first press drew the cells again', () => {
    const { host, grid, cell } = setup(5);
    const press = (detail: number) => cell('A2')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, detail }));
    press(1);
    press(2);
    expect(host.querySelector('input')?.value).toBe('2');
    grid.destroy();
  });

  it('keeps drawing while a cell is being edited, and keeps the edit', () => {
    const { host, grid, scroller, cell, key, sheet } = setup(1000);
    key('F2');
    const field = host.querySelector('input')!;
    field.value = 'typed';
    scroller.scrollTop = 22 * 500;
    scroller.dispatchEvent(new Event('scroll'));
    expect(cell('A501')).not.toBeNull();
    expect(host.querySelector('input')).toBe(field);
    expect(document.activeElement).toBe(field);
    key('Enter', {}, field);
    expect(sheet.cells.get(0)!.v).toBe('typed');
    grid.destroy();
  });
});
