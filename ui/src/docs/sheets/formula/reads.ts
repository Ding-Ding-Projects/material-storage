// Which formulas read which cells. A range is held once, however many formulas read it, and the
// ranges over a column are searched through a tree of their first and last rows, so finding those
// that hold a cell does not walk the others.
import { MAX_COLS, colOf, keyOf, rowOf } from '../model';

export interface Rect { sheet: number; r1: number; c1: number; r2: number; c2: number }
/** One range or cell, and the formulas that read it. */
export interface Reading<T = unknown> { rect: Rect; readers: Set<T> }

/** A range over more columns than this is searched with the other wide ones, not under each column. */
const WIDE = 64;
/** Ranges looked at in one sweep before it gives up: far more than any real sheet asks for. */
const SWEEP = 5_000_000;

export const firstNotBelow = (list: ArrayLike<number>, value: number) => {
  let low = 0, high = list.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (list[mid] < value) low = mid + 1; else high = mid;
  }
  return low;
};

interface Tree<T = unknown> { list: Reading<T>[]; first: number[]; /** The greatest last row under each node. */ last: Int32Array; size: number }

class Lane<T> {
  private items = new Set<Reading<T>>();
  private tree: Tree<T> | null = null;
  add(x: Reading<T>) { this.items.add(x); this.tree = null; }
  delete(x: Reading<T>) { if (this.items.delete(x)) this.tree = null; }
  built(): Tree<T> {
    if (this.tree) return this.tree;
    const list = [...this.items].sort((a, b) => a.rect.r1 - b.rect.r1);
    let size = 1;
    while (size < list.length) size *= 2;
    const last = new Int32Array(size * 2).fill(-1);
    list.forEach((x, i) => { last[size + i] = x.rect.r2; });
    for (let i = size - 1; i > 0; i--) last[i] = Math.max(last[2 * i], last[2 * i + 1]);
    return (this.tree = { list, first: list.map((x) => x.rect.r1), last, size });
  }
}

/** Calls `visit` for each range of the tree holding row `r`; `take` leaves out later those it says yes to. */
function search<T>(t: Tree<T>, last: Int32Array, r: number, visit: (x: Reading<T>) => boolean) {
  const to = firstNotBelow(t.first, r + 1);
  const walk = (node: number, from: number, width: number) => {
    if (from >= to || last[node] < r) return;
    if (width === 1) {
      if (visit(t.list[from])) last[node] = -1;
      return;
    }
    walk(2 * node, from, width / 2);
    walk(2 * node + 1, from + width / 2, width / 2);
    last[node] = Math.max(last[2 * node], last[2 * node + 1]);
  };
  if (t.list.length) walk(1, 0, t.size);
}

interface SheetReads<T> { all: Map<string, Reading<T>>; cells: Map<number, Reading<T>>; columns: Map<number, Lane<T>>; wide: Lane<T> }

export class Reads<T> {
  private sheets = new Map<number, SheetReads<T>>();

  clear() { this.sheets.clear(); }

  add(rect: Rect, reader: T) {
    let s = this.sheets.get(rect.sheet);
    if (!s) this.sheets.set(rect.sheet, (s = { all: new Map(), cells: new Map(), columns: new Map(), wide: new Lane<T>() }));
    const name = `${rect.r1},${rect.c1},${rect.r2},${rect.c2}`;
    let x = s.all.get(name);
    if (!x) {
      s.all.set(name, (x = { rect, readers: new Set() }));
      if (rect.r1 === rect.r2 && rect.c1 === rect.c2) s.cells.set(keyOf(rect.r1, rect.c1), x);
      else if (rect.c2 - rect.c1 >= WIDE) s.wide.add(x);
      else for (let c = rect.c1; c <= rect.c2 && c < MAX_COLS; c++) {
        let lane = s.columns.get(c);
        if (!lane) s.columns.set(c, (lane = new Lane<T>()));
        lane.add(x);
      }
    }
    x.readers.add(reader);
  }

  remove(rect: Rect, reader: T) {
    const s = this.sheets.get(rect.sheet);
    const name = `${rect.r1},${rect.c1},${rect.r2},${rect.c2}`;
    const x = s?.all.get(name);
    if (!s || !x) return;
    x.readers.delete(reader);
    if (x.readers.size) return;
    s.all.delete(name);
    if (rect.r1 === rect.r2 && rect.c1 === rect.c2) s.cells.delete(keyOf(rect.r1, rect.c1));
    else if (rect.c2 - rect.c1 >= WIDE) s.wide.delete(x);
    else for (let c = rect.c1; c <= rect.c2; c++) s.columns.get(c)?.delete(x);
  }

  /**
   * A walk over the ranges that hold the cells given to it, one after the other: every range is
   * reported once, for the first of them it holds. False once it has looked at too much.
   */
  sweep(found: (x: Reading<T>) => void): (sheet: number, key: number) => boolean {
    const seen = new Set<Reading<T>>(), lasts = new Map<Tree<T>, Int32Array>();
    let looked = 0;
    const report = (x: Reading<T>) => { if (!seen.has(x)) { seen.add(x); found(x); } };
    return (sheet, key) => {
      const s = this.sheets.get(sheet);
      if (!s) return true;
      const r = rowOf(key), c = colOf(key);
      const one = s.cells.get(key);
      if (one) report(one);
      for (const lane of [s.columns.get(c), s.wide]) {
        if (!lane) continue;
        const tree = lane.built();
        let last = lasts.get(tree);
        if (!last) lasts.set(tree, (last = tree.last.slice()));
        search(tree, last, r, (x) => {
          looked++;
          if (c < x.rect.c1 || c > x.rect.c2) return false;
          report(x);
          return true;
        });
      }
      return looked <= SWEEP;
    };
  }
}
