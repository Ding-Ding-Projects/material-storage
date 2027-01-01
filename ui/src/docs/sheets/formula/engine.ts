// Recalculation. Each formula says which cells it reads; a change recalculates only the formulas
// that read it, directly or through others, in an order where every input is ready first. Formulas
// that lead back to themselves are found and named. A formula this engine cannot work out keeps the
// value the file had.
import { CellError, Sheet, Value, Workbook, MAX_COLS, MAX_ROWS, extent, keyOf, refName, rowOf, colOf, sameValue, sheetByName } from '../model';
import { Node, parse } from './parse';
import { quoteSheet, tokenize } from './tokens';
import { Area, Ctx, Matrix, Result, TooMuchWork, checkSize, compare, scalar, textCost, toNumber, toText } from './values';
import { Arg, FUNCTIONS } from './functions';
import './functions-more';

const VOLATILE = new Set(['NOW', 'TODAY', 'RAND', 'RANDBETWEEN', 'OFFSET', 'INDIRECT']);
const BLOCK = 256;
/** Cell reads allowed in one recalculation, and for making lists of dependencies. */
const WORK = 60_000_000;

interface Rect { sheet: number; r1: number; c1: number; r2: number; c2: number }
interface Formula {
  id: number;
  sheet: Sheet;
  key: number;
  /** Null when the formula cannot be worked out here. */
  tree: Node | null;
  reads: Rect[];
  volatile: boolean;
}
interface SheetIndex { cells: Map<number, Set<number>>; blocks: Map<number, Set<number>>; wide: Set<number> }

export const nodeId = (sheet: number, key: number) => sheet * 2 ** 35 + key;

export interface Report {
  /** Cells whose value changed. */
  changed: number;
  /** Formulas that refer back to themselves, as "Sheet1!A1". */
  circular: string[];
  /** Formulas left with their last value because they use something not supported here. */
  unsupported: string[];
  /** Formulas (see `nodeId`) whose shown value may be out of date: the ones above and what reads them. */
  stale: Set<number>;
  /** The work limit was reached and some formulas kept their old values. */
  gaveUp: boolean;
}

export class Engine {
  private formulas = new Map<number, Formula>();
  private index = new Map<number, SheetIndex>();
  private volatiles = new Set<number>();
  private parsed = new Map<string, Node | null>();
  private circles = new Set<number>();
  private extents = new Map<number, { r: number; c: number }>();
  private work = 0;
  now: () => Date = () => new Date();

  constructor(private wb: Workbook) {
    this.reset();
  }

  /** Reads the workbook's formulas again; needed after cells or sheets have moved. */
  reset() {
    this.formulas.clear();
    this.index.clear();
    this.volatiles.clear();
    this.circles.clear();
    for (const sheet of this.wb.sheets) for (const [key, cell] of sheet.cells) if (cell.f !== undefined) this.add(sheet, key);
  }

  private tree(formula: string): Node | null {
    let t = this.parsed.get(formula);
    if (t === undefined) {
      try { t = parse(formula); } catch { t = null; }
      if (this.parsed.size > 200_000) this.parsed.clear();
      this.parsed.set(formula, t);
    }
    return t;
  }

  private add(sheet: Sheet, key: number) {
    const id = nodeId(sheet.id, key);
    const cell = sheet.cells.get(key)!;
    const f: Formula = { id, sheet, key, tree: cell.fx ? null : this.tree(cell.f!), reads: [], volatile: false };
    if (f.tree && !this.collect(f.tree, sheet, f, 0)) f.tree = null;
    this.formulas.set(id, f);
    if (f.volatile) this.volatiles.add(id);
    for (const rect of f.reads) this.watch(rect, id, true);
  }

  private remove(id: number) {
    const f = this.formulas.get(id);
    if (!f) return;
    for (const rect of f.reads) this.watch(rect, id, false);
    this.formulas.delete(id);
    this.volatiles.delete(id);
    this.circles.delete(id);
  }

  /** Notes what a tree reads. False when it uses a function or name that is not known. */
  private collect(n: Node, here: Sheet, f: Formula, depth: number): boolean {
    switch (n.k) {
      case 'ref': {
        const sheet = n.ref.sheet === undefined ? here : sheetByName(this.wb, n.ref.sheet);
        if (!sheet) return true;
        const a = n.ref.a, b = n.ref.b ?? a;
        const [r1, r2] = a.r === undefined ? [0, MAX_ROWS - 1] : [Math.min(a.r, b.r!), Math.max(a.r, b.r!)];
        const [c1, c2] = a.c === undefined ? [0, MAX_COLS - 1] : [Math.min(a.c, b.c!), Math.max(a.c, b.c!)];
        f.reads.push({ sheet: sheet.id, r1, c1, r2, c2 });
        return true;
      }
      case 'name': {
        const d = this.defined(n.name, here);
        if (!d) return false;
        const t = this.tree(d.formula);
        return !!t && depth < 8 && this.collect(t, here, f, depth + 1);
      }
      case 'call':
        if (!FUNCTIONS[n.name]) return false;
        if (VOLATILE.has(n.name)) f.volatile = true;
        return n.args.every((a) => this.collect(a, here, f, depth));
      case 'bin': return this.collect(n.a, here, f, depth) && this.collect(n.b, here, f, depth);
      case 'un': return this.collect(n.a, here, f, depth);
      default: return true;
    }
  }

  private defined(name: string, here: Sheet) {
    const low = name.toLowerCase(), at = this.wb.sheets.indexOf(here);
    const all = this.wb.names.filter((d) => d.name.toLowerCase() === low);
    return all.find((d) => d.sheet === at) ?? all.find((d) => d.sheet === undefined);
  }

  private watch(rect: Rect, id: number, on: boolean) {
    let s = this.index.get(rect.sheet);
    if (!s) this.index.set(rect.sheet, (s = { cells: new Map(), blocks: new Map(), wide: new Set() }));
    const put = (map: Map<number, Set<number>>, key: number) => {
      let set = map.get(key);
      if (on) { if (!set) map.set(key, (set = new Set())); set.add(id); }
      else set?.delete(id);
    };
    const first = Math.floor(rect.r1 / BLOCK), last = Math.floor(rect.r2 / BLOCK);
    if (rect.r1 === rect.r2 && rect.c1 === rect.c2) put(s.cells, keyOf(rect.r1, rect.c1));
    else if ((rect.c2 - rect.c1 + 1) * (last - first + 1) <= 256) {
      for (let c = rect.c1; c <= rect.c2; c++) for (let b = first; b <= last; b++) put(s.blocks, b * MAX_COLS + c);
    } else if (on) s.wide.add(id);
    else s.wide.delete(id);
  }

  /** The formulas that read one cell. */
  private readers(sheet: number, key: number, visit: (id: number) => void) {
    const s = this.index.get(sheet);
    if (!s) return;
    const r = rowOf(key), c = colOf(key);
    s.cells.get(key)?.forEach(visit);
    const check = (id: number) => {
      if (this.formulas.get(id)!.reads.some((g) => g.sheet === sheet && r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2)) visit(id);
    };
    s.blocks.get(Math.floor(r / BLOCK) * MAX_COLS + c)?.forEach(check);
    s.wide.forEach(check);
  }

  /** Works out every formula that has no value yet, without marking anything as changed by the user. */
  fill(): Report {
    const empty: [Sheet, number][] = [];
    for (const f of this.formulas.values()) if (f.sheet.cells.get(f.key)!.v === null) empty.push([f.sheet, f.key]);
    return this.recalc(empty, false);
  }

  /** Brings formulas up to date after the given cells were set, cleared or given a new formula. */
  recalc(cells: [Sheet, number][], edited = true): Report {
    const report: Report = { changed: 0, circular: [], unsupported: [], stale: new Set(), gaveUp: false };
    this.work = WORK;
    this.extents.clear();
    const start = new Set<number>();
    for (const [sheet, key] of cells) {
      const id = nodeId(sheet.id, key);
      this.remove(id);
      if (sheet.cells.get(key)?.f !== undefined) { this.add(sheet, key); start.add(id); }
      this.readers(sheet.id, key, (r) => start.add(r));
    }
    if (edited) this.volatiles.forEach((id) => start.add(id));
    const late = this.run(start, report);
    // What OFFSET and INDIRECT read is only known while they run, so whatever depends on a
    // changing one is worked out once more.
    if (late.length) {
      const again = new Set<number>();
      for (const id of late) { const f = this.formulas.get(id)!; this.readers(f.sheet.id, f.key, (r) => again.add(r)); }
      this.run(again, report);
    }
    for (const id of this.circles) report.circular.push(this.label(this.formulas.get(id)!));
    for (const f of this.formulas.values()) {
      if (!f.tree) report.unsupported.push(this.label(f));
      if (!f.tree || report.gaveUp) report.stale.add(f.id);
    }
    // A set that grows while it is walked visits what was added too.
    for (const id of report.stale) {
      const f = this.formulas.get(id)!;
      this.readers(f.sheet.id, f.key, (r) => report.stale.add(r));
    }
    return report;
  }

  private label(f: Formula) {
    return `${quoteSheet(f.sheet.name)}!${refName(rowOf(f.key), colOf(f.key))}`;
  }

  /** Evaluates `start` and everything downstream in dependency order. Returns changed volatile cells. */
  private run(start: Set<number>, report: Report): number[] {
    // Tarjan's strongly connected parts, without recursion: parts come out readers first.
    const next = new Map<number, number[]>();
    const order = new Map<number, number>(), low = new Map<number, number>();
    const stack: number[] = [], on = new Set<number>(), parts: number[][] = [];
    let edges = 0;
    const edgesOf = (id: number) => {
      const f = this.formulas.get(id)!;
      const out: number[] = [];
      this.readers(f.sheet.id, f.key, (r) => out.push(r));
      edges += out.length;
      if (edges > WORK / 8) report.gaveUp = true;
      next.set(id, out);
    };
    const open = (id: number, walk: [number, number][]) => {
      order.set(id, order.size); low.set(id, order.size - 1);
      stack.push(id); on.add(id); edgesOf(id);
      walk.push([id, 0]);
    };
    for (const first of start) {
      if (report.gaveUp) return [];
      // A formula noted as a reader may have been cleared by the same change.
      if (order.has(first) || !this.formulas.has(first)) continue;
      const walk: [number, number][] = [];
      open(first, walk);
      while (walk.length && !report.gaveUp) {
        const top = walk[walk.length - 1];
        const [id] = top;
        const out = next.get(id)!;
        if (top[1] < out.length) {
          const to = out[top[1]++];
          if (!order.has(to)) open(to, walk);
          else if (on.has(to)) low.set(id, Math.min(low.get(id)!, order.get(to)!));
          continue;
        }
        walk.pop();
        const parent = walk[walk.length - 1]?.[0];
        if (parent !== undefined) low.set(parent, Math.min(low.get(parent)!, low.get(id)!));
        if (low.get(id) === order.get(id)) {
          const part: number[] = [];
          let n: number;
          do { n = stack.pop()!; on.delete(n); part.push(n); } while (n !== id);
          parts.push(part);
        }
      }
    }
    const late: number[] = [];
    for (let i = parts.length - 1; i >= 0 && !report.gaveUp; i--) {
      const part = parts[i];
      const circular = part.length > 1 || next.get(part[0])!.includes(part[0]);
      for (const id of part) {
        const f = this.formulas.get(id)!;
        if (circular) this.circles.add(id); else this.circles.delete(id);
        if (!f.tree) continue;
        let value: Value;
        try {
          value = circular ? new CellError('#CIRC!') : this.evaluate(f);
        } catch (e) {
          if (e instanceof CellError) value = e;
          else if (e instanceof TooMuchWork || e instanceof RangeError) { report.gaveUp = true; break; }
          else throw e;
        }
        const cell = f.sheet.cells.get(f.key)!;
        if (sameValue(cell.v, value)) continue;
        f.sheet.cells.set(f.key, { ...cell, v: value, raw: undefined, ss: undefined });
        f.sheet.dirty = true;
        report.changed++;
        if (f.volatile) late.push(id);
      }
    }
    return late;
  }

  private context(sheet: Sheet, r: number, c: number): Ctx {
    const d = this.now();
    const local = d.getTime() - d.getTimezoneOffset() * 60_000;
    const spend = (n: number) => { if ((this.work -= n) < 0) throw new TooMuchWork('This workbook asks for too much calculation.'); };
    // Long text is counted each time a formula takes it up, not only the cell it sits in.
    const value = (s: Sheet, row: number, col: number): Value => {
      const v = s.cells.get(keyOf(row, col))?.v ?? null;
      if (typeof v === 'string' && v.length > 64) spend(textCost(v));
      return v;
    };
    return {
      sheet, r, c,
      date1904: this.wb.date1904,
      now: local / 86_400_000 + (this.wb.date1904 ? 24107 : 25569),
      spend,
      value,
      sheetByName: (name) => sheetByName(this.wb, name),
      read: (area, whole) => {
        let used = this.extents.get(area.sheet.id);
        if (!used) this.extents.set(area.sheet.id, (used = extent(area.sheet)));
        const r2 = whole ? area.r2 : Math.min(area.r2, used.r), c2 = whole ? area.c2 : Math.min(area.c2, used.c);
        const h = Math.max(0, r2 - area.r1 + 1), w = Math.max(0, c2 - area.c1 + 1);
        checkSize(h, w);
        spend(h * w + 1);
        const out: Matrix = [];
        for (let i = 0; i < h && w > 0; i++) {
          const row: Value[] = new Array(w);
          for (let j = 0; j < w; j++) row[j] = value(area.sheet, area.r1 + i, area.c1 + j);
          out.push(row);
        }
        return out;
      },
    };
  }

  private evaluate(f: Formula): Value {
    const x = this.context(f.sheet, rowOf(f.key), colOf(f.key));
    x.spend(8);
    const out = this.eval(f.tree!, x, 0);
    const v = scalar(out, x);
    // A formula that lands on an empty cell shows 0.
    return v === null ? 0 : typeof v === 'string' && v.length > 32_767 ? new CellError('#VALUE!') : v;
  }

  private eval(n: Node, x: Ctx, depth: number): Result {
    switch (n.k) {
      case 'lit': return n.v;
      case 'none': return null;
      case 'err': throw new CellError(n.code);
      case 'ref': {
        const sheet = n.ref.sheet === undefined ? x.sheet : x.sheetByName(n.ref.sheet);
        if (!sheet) throw new CellError('#REF!');
        const a = n.ref.a, b = n.ref.b ?? a;
        const [r1, r2] = a.r === undefined ? [0, MAX_ROWS - 1] : [Math.min(a.r, b.r!), Math.max(a.r, b.r!)];
        const [c1, c2] = a.c === undefined ? [0, MAX_COLS - 1] : [Math.min(a.c, b.c!), Math.max(a.c, b.c!)];
        return new Area(sheet, r1, c1, r2, c2);
      }
      case 'name': {
        const d = this.defined(n.name, x.sheet);
        const t = d && depth < 8 ? this.tree(d.formula) : null;
        if (!t) throw new CellError('#NAME?');
        return this.eval(t, x, depth + 1);
      }
      case 'arr': return n.rows.map((row) => row.map((c) => scalar(this.eval(c, x, depth), x)));
      case 'call': {
        const fn = FUNCTIONS[n.name];
        if (!fn) throw new CellError('#NAME?');
        const arrays = n.name === 'SUMPRODUCT';
        const args = n.args.map((a) => {
          const arg: Arg = () => {
            if (arrays) this.inArray++;
            try { return this.eval(a, x, depth); } finally { if (arrays) this.inArray--; }
          };
          if (a.k === 'none') arg.empty = true;
          return arg;
        });
        x.spend(1);
        return fn(args, x);
      }
      case 'un': return this.each1(this.eval(n.a, x, depth), x, (v) => (n.op === '%' ? toNumber(v) / 100 : n.op === '-' ? -toNumber(v) : v));
      case 'bin': {
        const a = this.eval(n.a, x, depth), b = this.eval(n.b, x, depth);
        const op = (p: Value, q: Value): Value => {
          if (p instanceof CellError) throw p;
          if (q instanceof CellError) throw q;
          const cost = textCost(p) + textCost(q);
          if (cost) x.spend(cost);
          switch (n.op) {
            case '&': { const s = toText(p) + toText(q); if (s.length > 32_767) throw new CellError('#VALUE!'); return s; }
            case '=': return compare(p, q) === 0;
            case '<>': return compare(p, q) !== 0;
            case '<': return compare(p, q) < 0;
            case '>': return compare(p, q) > 0;
            case '<=': return compare(p, q) <= 0;
            case '>=': return compare(p, q) >= 0;
          }
          const s = toNumber(p), t = toNumber(q);
          if (n.op === '/' && !t) throw new CellError('#DIV/0!');
          const out = n.op === '+' ? s + t : n.op === '-' ? s - t : n.op === '*' ? s * t : n.op === '/' ? s / t : s ** t;
          if (!Number.isFinite(out)) throw new CellError('#NUM!');
          // 0.1+0.2-0.3 leaves only what the binary fractions missed by, which is nothing.
          return (n.op === '+' || n.op === '-') && Math.abs(out) <= Math.max(Math.abs(s), Math.abs(t)) * 2 ** -50 ? 0 : out;
        };
        // In a plain formula a range stands for the cell beside it; arrays work item by item.
        const many = (v: Result): v is Matrix | Area => Array.isArray(v) || (v instanceof Area && this.inArray > 0);
        if (!many(a) && !many(b)) return op(scalar(a, x), scalar(b, x));
        const p = many(a) ? (a instanceof Area ? x.read(a, true) : a) : [[scalar(a, x)]];
        const q = many(b) ? (b instanceof Area ? x.read(b, true) : b) : [[scalar(b, x)]];
        const h = Math.max(p.length, q.length), w = Math.max(p[0]?.length ?? 0, q[0]?.length ?? 0);
        checkSize(h, w);
        x.spend(h * w);
        const pick = (m: Matrix, i: number, j: number) => m[m.length === 1 ? 0 : i]?.[m[0].length === 1 ? 0 : j];
        return Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => {
          const s = pick(p, i, j), t = pick(q, i, j);
          if (s === undefined || t === undefined) return new CellError('#N/A');
          try { return op(s, t); } catch (e) { if (e instanceof CellError) return e; throw e; }
        }));
      }
    }
  }

  /** Above 0 while the arguments of SUMPRODUCT are worked out, where ranges are arrays. */
  private inArray = 0;

  private each1(r: Result, x: Ctx, f: (v: Value) => Value): Result {
    if (Array.isArray(r) || (r instanceof Area && this.inArray > 0)) {
      const m = Array.isArray(r) ? r : x.read(r, true);
      return m.map((row) => row.map(f));
    }
    const v = scalar(r, x);
    if (v instanceof CellError) throw v;
    return f(v);
  }
}
