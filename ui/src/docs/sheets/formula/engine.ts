// Recalculation. Each formula says which cells it reads; a change recalculates only the formulas
// that read it, directly or through others, in an order where every input is ready first. Formulas
// that lead back to themselves are found and named. A formula this engine cannot work out keeps the
// value the file had.
import { CellError, DefinedName, LIMITS, Sheet, Value, Workbook, MAX_COLS, MAX_ROWS, extent, keyOf, refName, rowOf, colOf, sameValue } from '../model';
import { Node, parse } from './parse';
import { quoteSheet, tokenize } from './tokens';
import { Area, Ctx, Matrix, Result, TooMuchWork, checkSize, compare, scalar, textCost, toNumber, toText } from './values';
import { Arg, FUNCTIONS } from './functions';
import { Reading, Reads, Rect, firstNotBelow } from './reads';
import './functions-more';
import { STALE, nodeId } from './stale';

const VOLATILE = new Set(['NOW', 'TODAY', 'RAND', 'RANDBETWEEN', 'OFFSET', 'INDIRECT']);
/**
 * The steps allowed for opening a workbook, and for one change. A step is a cell read, a part of a
 * formula read or worked out, a link followed or 64 characters of text handled. What is not reached keeps its saved
 * value and is marked.
 */
const OPENING = 20_000_000;
const CHANGE = 3_000_000;
/**
 * The parts of one formula that reading it, and working it out, take for nothing: what is charged
 * for a formula as a whole already covers them. Only what goes past this, as a very long formula or
 * names that stand for each other do, is counted part by part.
 */
const FREE = 32;

interface Formula {
  id: number;
  sheet: Sheet;
  key: number;
  /** Null when the formula cannot be worked out here. */
  tree: Node | null;
  reads: Rect[];
  volatile: boolean;
  /** The last pass that took this formula up, and its place in that pass. */
  pass: number;
  at: number;
}

export { nodeId };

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
  private reads = new Reads<Formula>();
  private pass = 0;
  private volatiles = new Set<number>();
  /** Formulas that cannot be worked out here. */
  private unread = new Set<Formula>();
  private parsed = new Map<string, Node | null>();
  private circles = new Set<number>();
  /** Formulas the work ran out before: their values are the old ones until they are worked out. */
  private behind = new Set<number>();
  private extents = new Map<number, { r: number; c: number }>();
  /** Sums and counts worked out once for all the formulas of one pass that ask for them. */
  private memo = new Map<string, unknown>();
  private work = 0;
  private opening = false;
  /** Parts still free in the formula being read or worked out. */
  private free = 0;
  private time = 0;
  /** Sheets, their places and the defined names by name in small letters, so none is searched for. */
  private sheets = new Map<string, Sheet>();
  private places = new Map<Sheet, number>();
  private named = new Map<string, Map<number | undefined, DefinedName>>();
  now: () => Date = () => new Date();

  constructor(private wb: Workbook) {
    this.reset();
  }

  /** Reads the workbook's formulas again; needed after cells or sheets have moved. */
  reset() {
    this.formulas.clear();
    this.reads.clear();
    this.volatiles.clear();
    this.unread.clear();
    this.circles.clear();
    this.behind.clear();
    this.work = OPENING;
    this.opening = true;
    this.sheets.clear();
    this.places.clear();
    this.named.clear();
    this.wb.sheets.forEach((sheet, i) => {
      this.places.set(sheet, i);
      const low = sheet.name.toLowerCase();
      if (!this.sheets.has(low)) this.sheets.set(low, sheet);
    });
    for (const d of this.wb.names) {
      const low = d.name.toLowerCase();
      let list = this.named.get(low);
      if (!list) this.named.set(low, (list = new Map()));
      if (!list.has(d.sheet)) list.set(d.sheet, d);
    }
    for (const sheet of this.wb.sheets) for (const [key, cell] of sheet.cells) if (cell.f !== undefined) this.add(sheet, key);
  }

  private tree(formula: string): Node | null {
    let t = this.parsed.get(formula);
    if (t === undefined) {
      // Reading a formula is work too; one too long to type, or past the allowance, is not read.
      if (formula.length > LIMITS.formula || (this.work -= formula.length >> 2) < 0) return null;
      try { t = parse(formula); } catch { t = null; }
      if (this.parsed.size > 200_000) this.parsed.clear();
      this.parsed.set(formula, t);
    }
    return t;
  }

  private add(sheet: Sheet, key: number) {
    const id = nodeId(sheet.id, key);
    const cell = sheet.cells.get(key)!;
    const f: Formula = { id, sheet, key, tree: cell.fx ? null : this.tree(cell.f!), reads: [], volatile: false, pass: 0, at: 0 };
    this.free = FREE;
    if (f.tree && !this.collect(f.tree, sheet, f, 0)) f.tree = null;
    this.formulas.set(id, f);
    if (!f.tree) this.unread.add(f);
    if (f.volatile) this.volatiles.add(id);
    for (const rect of f.reads) this.reads.add(rect, f);
  }

  private remove(id: number) {
    const f = this.formulas.get(id);
    if (!f) return;
    for (const rect of f.reads) this.reads.remove(rect, f);
    this.formulas.delete(id);
    this.unread.delete(f);
    this.volatiles.delete(id);
    this.circles.delete(id);
    this.behind.delete(id);
  }

  /** Notes what a tree reads. False when it uses a function or name that is not known. */
  private collect(n: Node, here: Sheet, f: Formula, depth: number): boolean {
    // Names that stand for each other grow without end, so the parts looked at are counted.
    if (--this.free < 0 && --this.work < 0) return false;
    switch (n.k) {
      case 'ref': {
        const sheet = n.ref.sheet === undefined ? here : this.sheet(n.ref.sheet);
        if (!sheet) return true;
        const a = n.ref.a, b = n.ref.b ?? a;
        const [r1, r2] = a.r === undefined ? [0, MAX_ROWS - 1] : [Math.min(a.r, b.r!), Math.max(a.r, b.r!)];
        const [c1, c2] = a.c === undefined ? [0, MAX_COLS - 1] : [Math.min(a.c, b.c!), Math.max(a.c, b.c!)];
        // A range is noted under each of its columns, up to the widest held that way.
        const columns = Math.min(64, c2 - c1 + 1);
        this.work -= Math.max(0, columns - Math.max(0, this.free));
        this.free -= columns;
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
    const list = this.named.get(name.toLowerCase());
    return list && (list.get(this.places.get(here)) ?? list.get(undefined));
  }

  private sheet(name: string) {
    return this.sheets.get(name.toLowerCase());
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
    // Opening, and reading everything again after a move, is allowed more than one change.
    if (!this.opening) this.work = CHANGE;
    this.opening = false;
    this.extents.clear();
    const d = this.now();
    this.time = d.getTime() - d.getTimezoneOffset() * 60_000;
    const start = new Set<Formula>(), touched: [number, number][] = [];
    // A change may touch one cell many times, as when cells are moved onto themselves. It is read once, as it is now:
    // reading it again would leave the formula read before among those to work out.
    const once = new Map(cells.map((cell): [number, [Sheet, number]] => [nodeId(cell[0].id, cell[1]), cell]));
    for (const [id, [sheet, key]] of once) {
      // Filling in values leaves the formulas as they were read.
      if (edited || !this.formulas.has(id)) {
        this.remove(id);
        if (sheet.cells.get(key)?.f !== undefined) this.add(sheet, key);
      }
      const f = this.formulas.get(id);
      if (f) start.add(f);
      touched.push([sheet.id, key]);
    }
    const sweep = this.reads.sweep((x) => { for (const f of x.readers) start.add(f); });
    for (const [sheet, key] of touched) if (!sweep(sheet, key)) { report.gaveUp = true; break; }
    if (edited) this.volatiles.forEach((id) => start.add(this.formulas.get(id)!));
    const late = this.run(start, report);
    // What OFFSET and INDIRECT read is only known while they run, so whatever depends on a
    // changing one is worked out once more.
    if (late.length) {
      const again = new Set<Formula>();
      const after = this.reads.sweep((x) => { for (const f of x.readers) again.add(f); });
      for (const f of late) after(f.sheet.id, f.key);
      this.run(again, report);
    }
    for (const id of this.circles) report.circular.push(this.label(this.formulas.get(id)!));
    this.mark(report);
    return report;
  }

  /** Marks what may be out of date: what was not worked out, and everything that reads it. */
  private mark(report: Report) {
    for (const f of this.unread) { report.unsupported.push(this.label(f)); report.stale.add(f.id); }
    for (const id of this.behind) report.stale.add(id);
    const sweep = this.reads.sweep((x) => { for (const f of x.readers) report.stale.add(f.id); });
    // A set that grows while it is walked visits what was added too, and each only once.
    for (const id of report.stale) {
      const f = this.formulas.get(id)!;
      if (!sweep(f.sheet.id, f.key)) {
        for (const all of this.formulas.keys()) report.stale.add(all);
        break;
      }
    }
    STALE.set(this.wb, report.stale);
  }

  private label(f: Formula) {
    return `${quoteSheet(f.sheet.name)}!${refName(rowOf(f.key), colOf(f.key))}`;
  }

  private spend = (n: number) => { if ((this.work -= n) < 0) throw new TooMuchWork('This workbook asks for too much calculation.'); };

  /** Evaluates `start` and everything downstream in dependency order. Returns changed volatile cells. */
  private run(start: Set<Formula>, report: Report): Formula[] {
    this.memo.clear();
    // The formulas to work out, and the ranges that hold them.
    const todo: Formula[] = [], hits: Reading<Formula>[] = [], pass = ++this.pass;
    const take = (f: Formula) => { if (f.pass !== pass) { f.pass = pass; f.at = todo.length; todo.push(f); } };
    start.forEach(take);
    const sweep = this.reads.sweep((x) => { hits.push(x); x.readers.forEach(take); });
    let parts: number[][];
    try {
      for (let i = 0; i < todo.length; i++) {
        this.spend(4);
        if (!sweep(todo[i].sheet.id, todo[i].key)) throw new TooMuchWork('Too many links.');
      }
      // Most sheets read only upwards and leftwards, and then row by row is already in order.
      parts = this.inRows(todo, hits) ?? this.order(todo, hits);
    } catch (e) {
      if (!(e instanceof TooMuchWork)) throw e;
      report.gaveUp = true;
      for (const f of todo) this.behind.add(f.id);
      return [];
    }
    const late: Formula[] = [], x = this.context();
    // Parts come out readers first. A part of more than one is a circle.
    for (let i = parts.length - 1; i >= 0; i--) {
      const part = parts[i], circular = part.length > 1;
      for (const node of part) {
        if (node >= todo.length) continue;
        const f = todo[node];
        if (circular) this.circles.add(f.id); else this.circles.delete(f.id);
        if (!f.tree) continue;
        if (report.gaveUp) { this.behind.add(f.id); continue; }
        let value: Value;
        try {
          value = circular ? new CellError('#CIRC!') : this.evaluate(f, x);
        } catch (e) {
          if (e instanceof CellError) value = e;
          else if (e instanceof TooMuchWork || e instanceof RangeError) { report.gaveUp = true; this.behind.add(f.id); continue; }
          else throw e;
        }
        this.behind.delete(f.id);
        const cell = f.sheet.cells.get(f.key)!;
        if (sameValue(cell.v, value)) continue;
        f.sheet.cells.set(f.key, { v: value, f: cell.f, s: cell.s, fx: cell.fx, note: cell.note, orig: cell.orig });
        f.sheet.dirty = true;
        report.changed++;
        if (f.volatile) late.push(f);
      }
    }
    return late;
  }

  /**
   * The parts, readers first, when taking the formulas row by row already has every one after all
   * it reads; null when it does not, as when there is a circle.
   */
  private inRows(todo: Formula[], hits: Reading<Formula>[]): number[][] | null {
    const sorted = [...todo].sort((a, b) => a.id - b.id);
    // By sheet and column: the rows taken and where each stands in the sorted list.
    const sheets = new Map<number, Map<number, { rows: number[]; places: number[] }>>();
    for (let i = 0; i < sorted.length; i++) {
      const f = sorted[i];
      f.at = i;
      let s = sheets.get(f.sheet.id);
      if (!s) sheets.set(f.sheet.id, (s = new Map()));
      let column = s.get(colOf(f.key));
      if (!column) s.set(colOf(f.key), (column = { rows: [], places: [] }));
      column.rows.push(rowOf(f.key));
      column.places.push(i);
    }
    let fine = true;
    for (const x of hits) {
      const s = sheets.get(x.rect.sheet);
      if (!s) continue;
      let first = Infinity;
      for (const f of x.readers) if (f.pass === this.pass && f.at < first) first = f.at;
      const look = (c: number) => {
        this.spend(1);
        const column = s.get(c);
        if (!column) return;
        const end = firstNotBelow(column.rows, x.rect.r2 + 1);
        if (end && column.rows[end - 1] >= x.rect.r1 && column.places[end - 1] >= first) fine = false;
      };
      if (x.rect.c2 - x.rect.c1 < s.size) for (let c = x.rect.c1; c <= x.rect.c2; c++) look(c);
      else for (const c of s.keys()) if (c >= x.rect.c1 && c <= x.rect.c2) look(c);
      if (!fine) break;
    }
    if (!fine) { todo.forEach((f, i) => { f.at = i; }); return null; }
    for (let i = 0; i < sorted.length; i++) todo[i] = sorted[i];
    return sorted.map((_, i) => [sorted.length - 1 - i]);
  }

  /**
   * The formulas in strongly connected parts, readers first. A formula does not point at each of its
   * readers: the formula cells of a column are the leaves of a tree, a range points from the few
   * nodes that cover its rows, and so running totals cost their length and not its square.
   */
  private order(todo: Formula[], hits: Reading<Formula>[]): number[][] {
    const out: number[][] = todo.map(() => []);
    const link = (from: number, to: number) => { this.spend(1); out[from].push(to); };
    interface Column { rows: number[]; leaves: number[]; size: number; nodes: Map<number, number> }
    const sheets = new Map<number, { columns: number[]; byColumn: Map<number, Column> }>();
    todo.forEach((f) => {
      let s = sheets.get(f.sheet.id);
      if (!s) sheets.set(f.sheet.id, (s = { columns: [], byColumn: new Map() }));
      const c = colOf(f.key);
      let column = s.byColumn.get(c);
      if (!column) { s.byColumn.set(c, (column = { rows: [], leaves: [], size: 1, nodes: new Map() })); s.columns.push(c); }
      column.rows.push(rowOf(f.key));
    });
    for (const s of sheets.values()) {
      s.columns.sort((a, b) => a - b);
      for (const column of s.byColumn.values()) {
        column.rows.sort((a, b) => a - b);
        while (column.size < column.rows.length) column.size *= 2;
        column.leaves = new Array<number>(column.rows.length);
      }
    }
    for (let i = 0; i < todo.length; i++) {
      const f = todo[i], column = sheets.get(f.sheet.id)!.byColumn.get(colOf(f.key))!;
      column.leaves[firstNotBelow(column.rows, rowOf(f.key))] = i;
    }
    /** The node of a column's tree: a leaf is its formula, a branch is made when first used. */
    const node = (column: Column, at: number): number => {
      if (at >= column.size) return column.leaves[at - column.size];
      let n = column.nodes.get(at);
      if (n === undefined) {
        column.nodes.set(at, (n = out.push([]) - 1));
        // Every formula below a node leads to it, once, however many ranges use it.
        const parts = [at * 2, at * 2 + 1];
        for (const child of parts) {
          let low = child;
          while (low < column.size) low *= 2;
          if (low - column.size < column.leaves.length) link(node(column, child), n);
        }
      }
      return n;
    };
    for (const x of hits) {
      const s = sheets.get(x.rect.sheet);
      if (!s) continue;
      const range = out.push([]) - 1;
      for (const f of x.readers) if (f.pass === this.pass) link(range, f.at);
      for (let i = firstNotBelow(s.columns, x.rect.c1); i < s.columns.length && s.columns[i] <= x.rect.c2; i++) {
        this.spend(1);
        const column = s.byColumn.get(s.columns[i])!;
        let low = firstNotBelow(column.rows, x.rect.r1) + column.size, high = firstNotBelow(column.rows, x.rect.r2 + 1) + column.size;
        for (; low < high; low >>= 1, high >>= 1) {
          if (low & 1) link(node(column, low++), range);
          if (high & 1) link(node(column, --high), range);
        }
      }
    }
    return strong(out, this.spend);
  }

  /** What every formula of a pass works with; only where it sits differs. */
  private context(): Ctx {
    const spend = this.spend;
    // Long text is counted each time a formula takes it up, not only the cell it sits in.
    const value = (s: Sheet, row: number, col: number): Value => {
      const v = s.cells.get(keyOf(row, col))?.v ?? null;
      if (typeof v === 'string' && v.length > 64) spend(textCost(v));
      return v;
    };
    return {
      sheet: this.wb.sheets[0], r: 0, c: 0,
      date1904: this.wb.date1904,
      now: this.time / 86_400_000 + (this.wb.date1904 ? 24107 : 25569),
      spend,
      value,
      sheetByName: (name) => this.sheet(name),
      rows: (s) => this.used(s).r + 1,
      read: (area, whole) => {
        const used = this.used(area.sheet);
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

  private used(sheet: Sheet) {
    let used = this.extents.get(sheet.id);
    if (!used) this.extents.set(sheet.id, (used = extent(sheet)));
    return used;
  }

  private evaluate(f: Formula, x: Ctx): Value {
    x.sheet = f.sheet;
    x.r = rowOf(f.key);
    x.c = colOf(f.key);
    // What OFFSET and INDIRECT read may not be ready yet, so nothing of theirs is kept.
    x.memo = f.volatile ? undefined : this.memo;
    x.spend(8);
    this.free = FREE;
    const out = this.eval(f.tree!, x, 0);
    const v = scalar(out, x);
    // A formula that lands on an empty cell shows 0.
    return v === null ? 0 : typeof v === 'string' && v.length > 32_767 ? new CellError('#VALUE!') : v;
  }

  private eval(n: Node, x: Ctx, depth: number): Result {
    if (--this.free < 0) x.spend(1);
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
        const out = fn(args, x);
        // Text a function makes is counted, however little it was made from.
        if (typeof out === 'string') x.spend(textCost(out));
        return out;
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

/** Tarjan's strongly connected parts of a graph given as lists, without recursion. */
function strong(next: number[][], spend: (n: number) => void): number[][] {
  const order = new Int32Array(next.length).fill(-1), low = new Int32Array(next.length);
  const on = new Uint8Array(next.length), stack: number[] = [], parts: number[][] = [];
  let seen = 0;
  const walk: number[] = [], at: number[] = [];
  const open = (n: number) => {
    spend(1);
    order[n] = low[n] = seen++;
    stack.push(n); on[n] = 1;
    walk.push(n); at.push(0);
  };
  for (let first = 0; first < next.length; first++) {
    if (order[first] >= 0) continue;
    open(first);
    while (walk.length) {
      const id = walk[walk.length - 1], i = at[at.length - 1]++;
      if (i < next[id].length) {
        const to = next[id][i];
        if (order[to] < 0) open(to);
        else if (on[to]) low[id] = Math.min(low[id], order[to]);
        continue;
      }
      walk.pop(); at.pop();
      const parent = walk[walk.length - 1];
      if (parent !== undefined) low[parent] = Math.min(low[parent], low[id]);
      if (low[id] === order[id]) {
        const part: number[] = [];
        let n: number;
        do { n = stack.pop()!; on[n] = 0; part.push(n); } while (n !== id);
        parts.push(part);
      }
    }
  }
  return parts;
}
