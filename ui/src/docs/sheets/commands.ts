// Every change to a workbook goes through here, so it can be undone, redone and recalculated.
// A change is a list of swaps: each one holds the value it replaced, and swapping it again puts the
// new value back, so undo and redo are the same walk in two directions.
import { Cell, CellError, Chart, DefinedName, LIMITS, MAX_COLS, MAX_ROWS, Range, Sheet, SheetError, Style, Table, Value, Workbook, colOf, extent, keyOf, newSheet, normal, overlaps, rangeName, rowOf, styleIndex, styleUnder } from './model';
import { Engine, Report } from './formula/engine';
import { Ref, mapRefs, renameColumns, renameRefs, shiftRefs, translate } from './formula/tokens';
import { Shift, among, covered, goneFrom, inSight, lower, near, nextSeen, partSeen, seenLines, span, takingOut } from './lines';
import { duplicateRows } from './cleanup';
import { compare } from './formula/values';
import { broken } from './formula/parse';
import { checkFormula, isFormula, parseInput } from './typed';
import { inFull, isText, typedLook } from './written';
import { renameOdf } from './io/ods-formula';
import { formatValue, isDateFormat, isPercentFormat } from './format';

type Step = { o: any; k: string; v: any } | { m: Map<number, Cell>; k: number; v: Cell | undefined; sheet: Sheet };

export interface Input { r: number; c: number; /** As a person types it. */ input?: string; value?: Value; formula?: string; /** How a value is written, for a text file. */ look?: string }
export interface SortKey { col: number; descending?: boolean }
export type StylePatch = Partial<Omit<Style, 'base'>>;
/** What was copied or cut: the cells themselves, so pasting them keeps numbers, styles and formulas. */
export interface Clip {
  sheet: Sheet;
  area: Range;
  rows: number[];
  cols: number[];
  cells: (Cell | undefined)[][];
  merges: Range[];
  cut: boolean;
}

const inside = (g: Range, a: Range) => g.r1 >= a.r1 && g.r2 <= a.r2 && g.c1 >= a.c1 && g.c2 <= a.c2;
const headerRow = (t: Table): Range => ({ ...t.range, r2: t.range.r1 });
const heads = (sheet: Sheet, r: number, c: number) => sheet.tables.some((t) => t.header && r === t.range.r1 && c >= t.range.c1 && c <= t.range.c2);

const HISTORY = 200;
const unseen = () => new SheetError('Everything chosen is out of sight, so nothing was changed.', '揀咗嘅全部收埋咗，所以乜都冇改。');

export function checkSheetName(wb: Workbook, name: string, self?: Sheet) {
  if (!name || name.length > 31 || /[\[\]:*?\/\\]/.test(name) || /^'|'$/.test(name)) throw new SheetError('A sheet name is 1 to 31 characters, without [ ] : * ? / \\ and not starting or ending with an apostrophe.', '工作表名要 1 至 31 個字元，唔可以有 [ ] : * ? / \\，開頭同結尾亦唔可以係撇號。');
  if (wb.sheets.some((s) => s !== self && s.name.toLowerCase() === name.toLowerCase())) throw new SheetError(`There is already a sheet called ${name}.`, `已經有張工作表叫 ${name}。`);
}

/** Whether a filter of the file tests a column in a way this editor cannot. */
const untested = (columns: Map<number, string[]>, file?: Map<number, string>) => [...(file ?? [])].some(([c, xml]) => !columns.has(c) && !xml.endsWith('/>'));

export class Editor {
  readonly engine: Engine;
  private done: Step[][] = [];
  private undone: Step[][] = [];
  private steps: Step[] = [];
  private listeners = new Set<() => void>();
  /** What the last recalculation found: circular references and formulas left as they were. */
  report: Report;
  /** The cells the last change, undo or redo was about, so the person can be brought to them. */
  changed: { sheet: Sheet; range: Range } | null = null;

  constructor(readonly workbook: Workbook) {
    this.engine = new Engine(workbook);
    this.report = this.engine.fill();
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }
  get canUndo() { return this.done.length > 0; }
  get canRedo() { return this.undone.length > 0; }

  undo() {
    const steps = this.done.pop();
    if (!steps) return;
    for (let i = steps.length - 1; i >= 0; i--) this.swap(steps[i]);
    this.undone.push(steps);
    this.settle(steps);
  }
  redo() {
    const steps = this.undone.pop();
    if (!steps) return;
    for (const s of steps) this.swap(s);
    this.done.push(steps);
    this.settle(steps);
  }

  private swap(step: Step) {
    if ('m' in step) {
      const now = step.m.get(step.k);
      if (step.v) step.m.set(step.k, step.v); else step.m.delete(step.k);
      step.v = now;
      step.sheet.dirty = true;
    } else {
      const now = step.o[step.k];
      step.o[step.k] = step.v;
      step.v = now;
      if ('dirty' in step.o && 'cells' in step.o) step.o.dirty = true;
    }
  }
  private put(o: any, k: string, v: any) {
    const step = { o, k, v };
    this.swap(step);
    this.steps.push(step);
  }
  private putCell(sheet: Sheet, key: number, cell: Cell | undefined) {
    const step = { m: sheet.cells, k: key, v: cell, sheet };
    this.swap(step);
    this.steps.push(step);
  }

  /** One command: all of its swaps undo together, and none stay if it fails. */
  private command(body: () => void) {
    this.steps = [];
    try {
      body();
      this.headers();
    } catch (e) {
      for (let i = this.steps.length - 1; i >= 0; i--) this.swap(this.steps[i]);
      this.steps = [];
      throw e;
    }
    const steps = this.steps;
    this.steps = [];
    if (!steps.length) return;
    this.done.push(steps);
    if (this.done.length > HISTORY) this.done.shift();
    this.undone = [];
    this.settle(steps);
  }

  private settle(steps: Step[]) {
    this.workbook.dirty = true;
    const moved = steps.some((s) => !('m' in s) && (s.k === 'cells' || s.k === 'sheets' || s.k === 'name' || s.k === 'names'));
    try {
      if (moved) this.anew();
      else {
        const cells: [Sheet, number][] = [];
        for (const s of steps) if ('m' in s) cells.push([s.sheet, s.k]);
        if (cells.length) this.report = this.engine.recalc(cells);
      }
    } catch {
      // The change is made whatever becomes of the sums, so they are begun again and the change is always shown.
      this.anew();
    } finally {
      this.changed = this.about(steps);
      for (const listener of this.listeners) listener();
    }
  }
  /** Reads every formula again and works it out. */
  private anew() {
    this.engine.reset();
    const all: [Sheet, number][] = [];
    for (const sheet of this.workbook.sheets) for (const [key, cell] of sheet.cells) if (cell.f !== undefined) all.push([sheet, key]);
    this.report = this.engine.recalc(all);
  }
  private about(steps: Step[]): { sheet: Sheet; range: Range } | null {
    let sheet: Sheet | undefined, range: Range | undefined;
    for (const s of steps) {
      if (!('m' in s)) continue;
      const r = rowOf(s.k), c = colOf(s.k);
      if (!range) { sheet = s.sheet; range = { r1: r, c1: c, r2: r, c2: c }; }
      else if (s.sheet === sheet) { range.r1 = Math.min(range.r1, r); range.c1 = Math.min(range.c1, c); range.r2 = Math.max(range.r2, r); range.c2 = Math.max(range.c2, c); }
    }
    return sheet && range && this.workbook.sheets.includes(sheet) ? { sheet, range } : null;
  }

  /**
   * Runs `read` as if what is being typed were in its cell already, and puts everything back. So a copy of the
   * file holds words that are not finished yet. What its cell would refuse goes in as plain text.
   */
  pending<T>(sheet: Sheet, r: number, c: number, input: string, read: () => T): T {
    const { done, undone, listeners, changed } = this, { dirty } = this.workbook, was = sheet.dirty;
    this.done = []; this.undone = []; this.listeners = new Set();
    try {
      try { this.setCells(sheet, [{ r, c, input }]); } catch { this.setCells(sheet, [{ r, c, value: input }]); }
      try { return read(); } finally { this.undo(); }
    } finally {
      Object.assign(this, { done, undone, listeners, changed });
      this.workbook.dirty = dirty;
      sheet.dirty = was;
    }
  }

  /**
   * A table's header cells are the names of its columns: text, filled in and all different. What a
   * change left otherwise is put right as Excel does it, and formulas follow a renamed column.
   */
  private headers() {
    for (const sheet of this.workbook.sheets) for (const table of sheet.tables) {
      if (!table.header) continue;
      const row = table.range.r1;
      const before = new Map<number, Cell | undefined>();
      for (const s of this.steps) if ('m' in s && s.sheet === sheet && rowOf(s.k) === row && !before.has(s.k)) before.set(s.k, s.v);
      const columns = Array.from({ length: table.range.c2 - table.range.c1 + 1 }, (_, i) => keyOf(row, table.range.c1 + i));
      if (!columns.some((k) => before.has(k))) continue;
      const taken = new Set(columns.filter((k) => !before.has(k)).map((k) => String(sheet.cells.get(k)?.v ?? '').toLowerCase()));
      const names = new Map<string, string>();
      columns.forEach((key, i) => {
        if (!before.has(key)) return;
        const cell = sheet.cells.get(key);
        if (cell?.f !== undefined) throw new SheetError('A table header holds a name, not a formula.', '表格標題係個名，唔可以係公式。');
        const typed = cell && cell.v !== null ? (typeof cell.v === 'string' ? cell.v : formatValue(cell.v, this.workbook.styles[cell.s]?.numFmt ?? 'General', this.workbook.date1904).text) : '';
        const base = typed || `Column${i + 1}`;
        let name = base;
        for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base}${n}`;
        taken.add(name.toLowerCase());
        if (name !== cell?.v) this.putCell(sheet, key, { ...cell, s: cell?.s ?? 0, v: name, raw: undefined, ss: undefined });
        const old = before.get(key)?.v;
        if (typeof old === 'string' && old !== name) names.set(old.toLowerCase(), name);
      });
      if (!names.size) continue;
      for (const other of this.workbook.sheets) for (const [key, cell] of other.cells) {
        if (cell.f === undefined) continue;
        const f = renameColumns(cell.f, table.name, names, other === sheet && inside({ r1: rowOf(key), r2: rowOf(key), c1: colOf(key), c2: colOf(key) }, table.range));
        if (f !== cell.f) this.putCell(other, key, { ...cell, f, raw: undefined });
      }
      this.names((d) => renameColumns(d.formula, table.name, names, false));
    }
  }

  // Cells.
  setCells(sheet: Sheet, list: Input[]) { this.setCellsIn([[sheet, list]]); }
  /** Cells of several sheets as one change. */
  setCellsIn(sheets: [Sheet, Input[]][]) {
    this.command(() => { for (const [sheet, list] of sheets) this.fillCells(sheet, list); });
  }
  private fillCells(sheet: Sheet, list: Input[]) {
    // Under a joined cell nothing would be seen of it, and sums would count it all the same.
    const says = (x: Input) => !!(x.input || x.formula !== undefined || (x.value !== undefined && x.value !== null && x.value !== ''));
    if (sheet.merges.length && covered(sheet, list.filter(says).map((x) => keyOf(x.r, x.c)).sort((a, b) => a - b)).size) throw new SheetError('That is under a joined cell, where nobody would see it. Split the cell first.', '嗰度喺合併咗嘅格仔下面，冇人會見到，請先拆開。');
    const text = isText(this.workbook);
    for (const item of list) {
      if (!(item.r >= 0 && item.r < MAX_ROWS && item.c >= 0 && item.c < MAX_COLS)) throw new SheetError('That cell is outside the sheet.', '嗰格喺工作表外面。');
      const key = keyOf(item.r, item.c), old = sheet.cells.get(key);
      let s = old?.s ?? styleUnder(sheet.styled, item.r, item.c);
      let v: Value = item.value ?? null, f = item.formula?.replace(/^=/, '');
      // A text file holds no looks: how the number before was written says nothing about what comes now.
      const first = (typeof v === 'number' && item.look) || 'General';
      if (text && this.workbook.styles[s].numFmt !== first) s = this.restyle(s, { numFmt: first });
      if (item.input !== undefined) {
        // A table header is a name, so "2026" and dates stay the words that were typed.
        if (heads(sheet, item.r, item.c) && !isFormula(item.input)) v = item.input.replace(/^'/, '') || null;
        else if (this.workbook.styles[s].numFmt === '@') v = item.input;
        else {
          const read = parseInput(item.input, this.workbook.date1904);
          ({ v, f } = read);
          // A formula that is not finished stays the words it is.
          if (f !== undefined && broken(f)) { v = item.input; f = undefined; }
          // In a cell of percents a number is so many percent, with or without the sign.
          if (read.bare && isPercentFormat(this.workbook.styles[s].numFmt)) v = (v as number) / 100;
          const look = text && typeof v === 'number' ? typedLook(item.input, v, read.fmt, this.workbook.date1904) : read.fmt;
          // No look shows all that was typed, so the words are kept as they are.
          if (text && typeof v === 'number' && !look) v = item.input;
          if (look && this.workbook.styles[s].numFmt === 'General') s = this.restyle(s, { numFmt: look });
        }
      } else if (f !== undefined) v = new CellError('#NAME?');
      const note = old?.note, orig = old?.orig;
      this.putCell(sheet, key, v === null && f === undefined && (!old || (!s && !note && !orig)) ? undefined : { v, f, s, note, orig });
    }
    if (sheet.cells.size > LIMITS.cells) throw new SheetError('This sheet cannot hold more cells.', '呢張工作表放唔落更多儲存格。');
  }
  /**
   * Puts lines of words or values with their top left at `at`, on the lines that are in sight, and says where they
   * went. Joined cells that lie wholly under them are split, as when cells are pasted.
   */
  write(sheet: Sheet, at: { r: number; c: number }, lines: Omit<Input, 'r' | 'c'>[][]): Range {
    const to = this.landing(sheet, at, lines.length, Math.max(0, ...lines.map((x) => x.length)));
    this.command(() => {
      const kept = this.makeRoom(sheet, sheet.merges, to.rows, to.cols);
      if (kept.length !== sheet.merges.length) this.put(sheet, 'merges', kept);
      this.fillCells(sheet, lines.flatMap((line, i) => line.map((x, j) => ({ ...x, r: to.rows[i], c: to.cols[j] }))));
    });
    return to.range;
  }
  setInput(sheet: Sheet, r: number, c: number, input: string) {
    checkFormula(input);
    this.setCells(sheet, [{ r, c, input }]);
  }
  /** Empties the cells that are in sight and keeps their formatting, of which a text file has none. */
  clear(sheet: Sheet, range: Range) {
    const seen = this.sight(sheet, [range]);
    this.command(() => {
      for (const [key, cell] of this.within(sheet, range)) {
        if (!seen(rowOf(key), colOf(key))) continue;
        const s = isText(this.workbook) ? this.restyle(cell.s, { numFmt: 'General' }) : cell.s;
        if (cell.v !== null || cell.f !== undefined) this.putCell(sheet, key, s || cell.note || cell.orig ? { v: null, s, note: cell.note, orig: cell.orig } : undefined);
      }
    });
  }

  /**
   * Which cells a change of these areas may touch. Everything that changes what is chosen asks here or goes over
   * `seenLines`, so that what a filter or a hand hid is never changed unseen.
   */
  private sight(sheet: Sheet, areas: Range[]): (r: number, c: number) => boolean {
    if (!areas.some((g) => partSeen(sheet, normal(g)))) throw unseen();
    return inSight(sheet);
  }
  /** The lines in sight, from `at` on, that take in something of this size. */
  private landing(sheet: Sheet, at: { r: number; c: number }, height: number, width: number): { rows: number[]; cols: number[]; range: Range } {
    const rows = at.r < 0 ? [] : nextSeen(sheet.rows, at.r, height, MAX_ROWS), cols = at.c < 0 ? [] : nextSeen(sheet.cols, at.c, width, MAX_COLS);
    if (rows.length < height || cols.length < width) throw new SheetError('There is not enough room there.', '嗰度唔夠位。');
    return { rows, cols, range: { r1: rows[0] ?? at.r, c1: cols[0] ?? at.c, r2: rows[height - 1] ?? at.r - 1, c2: cols[width - 1] ?? at.c - 1 } };
  }
  /** The joined cells that stay when something is put on these lines. One that is only partly under it stops it. */
  private makeRoom(sheet: Sheet, merges: Range[], rows: number[], cols: number[]): Range[] {
    return merges.filter((m) => {
      const high = among(rows, m.r1, m.r2), wide = among(cols, m.c1, m.c2);
      if (!high || !wide || (rows.length === 1 && cols.length === 1 && m.r1 === rows[0] && m.c1 === cols[0])) return true;
      if (high < m.r2 - m.r1 + 1 || wide < m.c2 - m.c1 + 1) throw new SheetError('Part of a merged cell is there. Unmerge it first.', '嗰度有合併儲存格嘅一部分，請先取消合併。');
      return false;
    });
  }

  private within(sheet: Sheet, g: Range): [number, Cell][] {
    const area = (g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1);
    const out: [number, Cell][] = [];
    if (area > sheet.cells.size) {
      for (const [key, cell] of sheet.cells) {
        const r = rowOf(key), c = colOf(key);
        if (r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2) out.push([key, cell]);
      }
    } else for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) {
      const cell = sheet.cells.get(keyOf(r, c));
      if (cell) out.push([keyOf(r, c), cell]);
    }
    return out;
  }
  /** A selection of whole rows or columns reaches only as far as the sheet has content. */
  private bounded(sheet: Sheet, range: Range): Range {
    const g = normal(range);
    if ((g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1) <= 200_000) return g;
    const used = extent(sheet);
    const out = { ...g, r2: Math.max(g.r1, Math.min(g.r2, used.r)), c2: Math.max(g.c1, Math.min(g.c2, used.c)) };
    if ((out.r2 - out.r1 + 1) * (out.c2 - out.c1 + 1) > 1_000_000) throw new SheetError('That selection is too large for one change.', '揀得太大，一次改唔晒。');
    return out;
  }

  // Copying and moving.
  /** The cells of a selection that are in sight, as far as the sheet has content. What is hidden is neither copied nor cut. */
  copy(sheet: Sheet, range: Range, cut = false): Clip {
    const g = normal(range), used = extent(sheet);
    if (!partSeen(sheet, g)) throw unseen();
    const merged = sheet.merges.filter((m) => inside(m, g));
    const area = { r1: g.r1, c1: g.c1, r2: Math.min(g.r2, Math.max(g.r1, used.r, ...merged.map((m) => m.r2))), c2: Math.min(g.c2, Math.max(g.c1, used.c, ...merged.map((m) => m.c2))) };
    if ((area.r2 - area.r1 + 1) * (area.c2 - area.c1 + 1) > 1_000_000) throw new SheetError('That selection is too large to copy.', '揀得太大，抄唔到。');
    const rows = seenLines(sheet.rows, area.r1, area.r2), cols = seenLines(sheet.cols, area.c1, area.c2);
    // A joined cell goes along when its corners do.
    const whole = new Set(rows), wide = new Set(cols), merges = merged.filter((m) => whole.has(m.r1) && whole.has(m.r2) && wide.has(m.c1) && wide.has(m.c2));
    return { sheet, area, rows, cols, cut, merges, cells: rows.map((r) => cols.map((c) => sheet.cells.get(keyOf(r, c)))) };
  }

  /**
   * Puts copied or cut cells with their top left at `at`, on the lines that are in sight, and says where they went and
   * whether they were moved. Cut cells that changed since are only copied, so nothing is lost.
   */
  paste(clip: Clip, sheet: Sheet, at: { r: number; c: number }): { range: Range; moved: boolean } {
    const from = clip.sheet, { area, rows, cols } = clip;
    const height = rows.length, width = cols.length;
    if (!height || !width) return { range: { r1: at.r, c1: at.c, r2: at.r + height - 1, c2: at.c + width - 1 }, moved: false };
    const { rows: down, cols: along, range: to } = this.landing(sheet, at, height, width);
    const moved = clip.cut && this.workbook.sheets.includes(from) && rows.every((r, i) => cols.every((c, j) => from.cells.get(keyOf(r, c)) === clip.cells[i][j]));
    this.command(() => {
      if (clip.cells.some((row) => row.some((cell) => cell?.fx))) throw new SheetError('An array formula cannot be moved or copied here.', '陣列公式喺呢度唔可以搬或者抄。');
      if (moved && from.tables.some((t) => t.header && overlaps(headerRow(t), area))) throw new SheetError('A table header cannot be cut away. Copy it instead.', '表格標題唔可以剪走，請改用複製。');
      if (moved && [...from.stuck, ...from.pinned].some((g) => overlaps(g, area))) throw new SheetError('A comment, link, chart, rule or shape points at those cells, so they cannot be moved here. Copy them instead.', '有註解、連結、圖表、規則或者圖形指住嗰啲格，所以喺呢度搬唔到，請改用複製。');
      const kept = this.makeRoom(sheet, moved && sheet === from ? sheet.merges.filter((m) => !clip.merges.includes(m)) : sheet.merges, down, along);
      const added = clip.merges.flatMap((m) => {
        const r1 = rows.indexOf(m.r1), r2 = rows.indexOf(m.r2), c1 = cols.indexOf(m.c1), c2 = cols.indexOf(m.c2);
        return r1 < 0 || r2 < 0 || c1 < 0 || c2 < 0 ? [] : [{ r1: down[r1], c1: along[c1], r2: down[r2], c2: along[c2] }];
      });
      if (added.length && sheet.locked.some((g) => added.some((m) => overlaps(m, g)))) throw new SheetError('Cells of a table cannot be merged.', '表格入面嘅儲存格唔可以合併。');

      if (moved) for (const r of rows) for (const c of cols) if (from.cells.has(keyOf(r, c))) this.putCell(from, keyOf(r, c), undefined);
      const landed = new Set<number>();
      rows.forEach((r, i) => cols.forEach((c, j) => {
        const source = clip.cells[i][j], key = keyOf(down[i], along[j]);
        let cell = source;
        if (!cell) {
          const s = styleUnder(from.styled, r, c);
          cell = s || styleUnder(sheet.styled, down[i], along[j]) ? { v: null, s } : undefined;
        } else if (!moved) {
          // A drawn shape is one thing in one place, so it is not copied with the cell.
          if ((cell.orig ?? cell.raw)?.includes('<draw:')) cell = { ...cell, orig: undefined, raw: undefined };
          if (cell.f !== undefined) {
            const f = translate(cell.f, down[i] - r, along[j] - c);
            if (f !== cell.f) cell = { ...cell, f, raw: undefined };
          }
        }
        landed.add(key);
        this.putCell(sheet, key, cell);
      }));
      if (moved && from !== sheet) this.put(from, 'merges', from.merges.filter((m) => !clip.merges.includes(m)));
      if (added.length || kept.length !== sheet.merges.length) this.put(sheet, 'merges', [...kept, ...added]);
      if (moved) this.follow(from, sheet, new Map(rows.map((r, i) => [r, down[i]])), new Map(cols.map((c, j) => [c, along[j]])), landed);
      if (sheet.cells.size > LIMITS.cells) throw new SheetError('This sheet cannot hold more cells.', '呢張工作表放唔落更多儲存格。');
    });
    return { range: to, moved };
  }

  /**
   * Every reference into cells that were moved goes with them. `rows` and `cols` say where each line went. A block of
   * which some stayed where it was, out of sight, is still read where it was.
   */
  private follow(from: Sheet, to: Sheet, rows: Map<number, number>, cols: Map<number, number>, landed: Set<number>) {
    const within = (p: { r?: number; c?: number }) => p.r !== undefined && p.c !== undefined && rows.has(p.r) && cols.has(p.c);
    const still = from === to && [...rows, ...cols].every(([a, b]) => a === b);
    /** Whether all the lines between two went, and lie together again. */
    const whole = (lines: Map<number, number>, a = 0, b = a) => {
      const [low, high] = [Math.min(a, b), Math.max(a, b)];
      for (let i = low; i <= high; i++) if (!lines.has(i)) return false;
      if (lines.get(high)! - lines.get(low)! !== high - low) throw new SheetError('A formula, name or chart reads those cells as one block, and where they would go some lines are out of sight. Show every row and column there first.', '有公式、名稱或者圖表將嗰啲格當做一整塊嚟讀，但係要放嘅地方有啲行或者欄收埋咗。請先顯示返嗰度所有行同欄。');
      return true;
    };
    const moved = (formula: string, was: string, now: string) => mapRefs(formula, (ref: Ref) => {
      const target = ref.sheet ?? was;
      if (target.toLowerCase() === from.name.toLowerCase() && within(ref.a) && (!ref.b || (within(ref.b) && (still || (whole(rows, ref.a.r, ref.b.r) && whole(cols, ref.a.c, ref.b.c)))))) {
        if (still) return ref;
        const shift = (p: { r?: number; c?: number }) => ({ ...p, r: rows.get(p.r!)!, c: cols.get(p.c!)! });
        return { ...ref, a: shift(ref.a), b: ref.b && shift(ref.b), sheet: ref.sheet !== undefined || to.name !== now ? to.name : undefined };
      }
      // A formula that went to another sheet still means the cells of the one it came from.
      return ref.sheet === undefined && was !== now ? { ...ref, sheet: was } : ref;
    });
    for (const sheet of this.workbook.sheets) for (const [key, cell] of sheet.cells) {
      if (cell.f === undefined) continue;
      const came = sheet === to && landed.has(key);
      const f = moved(cell.f, came ? from.name : sheet.name, sheet.name);
      if (f !== cell.f) this.putCell(sheet, key, { ...cell, f, raw: undefined });
    }
    this.names((d) => moved(d.formula, '', ''));
    this.charts((f) => moved(f, '', ''));
  }

  /**
   * Goes on with `from` over the rest of `to`, which is longer than it in one direction: evenly spaced numbers and
   * dates and words that end in a number count on, everything else is repeated, and formulas are copied as by hand.
   * Lines that are out of sight are passed over.
   */
  fill(sheet: Sheet, from: Range, to: Range) {
    const g = normal(from), t = normal(to), down = t.r1 < g.r1 || t.r2 > g.r2;
    if ((t.r2 - t.r1 + 1) * (t.c2 - t.c1 + 1) > 1_000_000) throw new SheetError('That selection is too large for one change.', '揀得太大，一次改唔晒。');
    this.command(() => {
      const rows = seenLines(sheet.rows, down ? t.r1 : g.r1, down ? t.r2 : g.r2), cols = seenLines(sheet.cols, down ? g.c1 : t.c1, down ? g.c2 : t.c2);
      const places = down ? rows : cols, first = lower(places, down ? g.r1 : g.c1), size = lower(places, (down ? g.r2 : g.c2) + 1) - first;
      if (!size || !rows.length || !cols.length) throw unseen();
      if (sheet.merges.some((m) => among(rows, m.r1, m.r2) && among(cols, m.c1, m.c2))) throw new SheetError('Joined cells are in the way. Split them first.', '有合併咗嘅格仔擋住，請先拆開。');
      for (const line of down ? cols : rows) {
        const place = (i: number): [number, number] => (down ? [places[i], line] : [line, places[i]]);
        const source = Array.from({ length: size }, (_, i) => { const [r, c] = place(first + i); return sheet.cells.get(keyOf(r, c)); });
        if (source.some((x) => x?.fx)) throw new SheetError('An array formula cannot be moved or copied here.', '陣列公式喺呢度唔可以搬或者抄。');
        const next = this.series(source);
        for (let i = 0; i < places.length; i++) {
          if (i >= first && i < first + size) continue;
          const n = i - first, k = ((n % size) + size) % size, like = source[k], [r, c] = place(i), [r0, c0] = place(first + k), old = sheet.cells.get(keyOf(r, c));
          let s = like?.s ?? styleUnder(sheet.styled, r0, c0);
          const keep = { note: old?.note, orig: undefined };
          const f = like?.f === undefined ? undefined : translate(like.f, r - r0, c - c0);
          const v: Value = f !== undefined ? new CellError('#NAME?') : next ? next(n) : like?.v ?? null;
          // What comes next may need more decimals than what it was counted on from.
          if (isText(this.workbook) && typeof v === 'number') s = this.restyle(s, { numFmt: inFull(v, this.workbook.styles[s].numFmt, this.workbook.date1904) });
          this.putCell(sheet, keyOf(r, c), v === null && !s && !old?.note ? undefined : { v, f, s, ...keep });
        }
      }
      if (sheet.cells.size > LIMITS.cells) throw new SheetError('This sheet cannot hold more cells.', '呢張工作表放唔落更多儲存格。');
    });
  }
  /** How a run of cells counts on, or nothing when it is only repeated. */
  private series(source: (Cell | undefined)[]): ((n: number) => Value) | null {
    if (source.some((x) => !x || x.f !== undefined)) return null;
    const even = (list: number[], alone: number): [number, number] | null => {
      const step = list.length > 1 ? list[1] - list[0] : alone;
      return step && list.every((x, i) => Math.abs(x - list[0] - i * step) < 1e-9 * Math.max(1, Math.abs(x))) ? [list[0], step] : null;
    };
    const values = source.map((x) => x!.v);
    if (values.every((v): v is number => typeof v === 'number')) {
      const dated = isDateFormat(this.workbook.styles[source[0]!.s]?.numFmt ?? 'General');
      const run = even(values, dated ? (values[0] < 1 ? 1 / 24 : 1) : 0);
      return run && ((n) => Number((run[0] + n * run[1]).toPrecision(15)));
    }
    const parts = values.map((v) => (typeof v === 'string' ? /^(.*?)(\d{1,9})$/s.exec(v) : null));
    if (!parts.every((p): p is RegExpExecArray => !!p && p[1] === parts[0]![1] && !!p[1].trim())) return null;
    const run = even(parts.map((p) => Number(p[2])), 1), wide = parts[0][2].startsWith('0') ? parts[0][2].length : 0;
    return run && ((n) => { const x = run[0] + n * run[1]; return x < 0 ? parts[0][0] : parts[0][1] + String(x).padStart(wide, '0'); });
  }

  // Charts.
  addChart(chart: Omit<Chart, 'id' | 'part' | 'fixed' | 'touched'>): Chart {
    const made: Chart = { ...chart, id: Math.max(0, ...this.workbook.charts.map((c) => c.id)) + 1 };
    this.command(() => this.put(this.workbook, 'charts', [...this.workbook.charts, made]));
    return made;
  }
  changeChart(id: number, patch: Partial<Pick<Chart, 'title' | 'alt' | 'kind' | 'labels' | 'series' | 'at' | 'size' | 'stack'>>) {
    const was = this.workbook.charts.find((c) => c.id === id);
    if (!was) return;
    if (was.fixed) throw new SheetError('This chart is kept as it is and cannot be changed here.', '呢個圖表原封保留，喺呢度改唔到。');
    this.command(() => this.put(this.workbook, 'charts', this.workbook.charts.map((c) => (c === was ? { ...was, ...patch, touched: true } : c))));
  }
  removeChart(id: number) {
    const was = this.workbook.charts.find((c) => c.id === id);
    if (!was) return;
    if (was.fixed) throw new SheetError('This chart is kept as it is and cannot be taken out here.', '呢個圖表原封保留，喺呢度攞唔走。');
    this.command(() => this.put(this.workbook, 'charts', this.workbook.charts.filter((c) => c !== was)));
  }
  /** Charts read their cells by place, so what moves the cells is told to them too. */
  private charts(change: (formula: string) => string, moved?: (chart: Chart) => Partial<Chart>) {
    let touched = false;
    const next = this.workbook.charts.map((chart) => {
      const place = moved?.(chart), series = chart.series.map((s) => {
        const ref = (f?: string) => (f === undefined ? undefined : change(f));
        const now = { ...s, nameRef: ref(s.nameRef), cats: ref(s.cats), vals: change(s.vals) };
        return now.nameRef === s.nameRef && now.cats === s.cats && now.vals === s.vals ? s : now;
      });
      if (!place && series.every((s, i) => s === chart.series[i])) return chart;
      touched = true;
      return { ...chart, series, ...place };
    });
    if (touched) this.put(this.workbook, 'charts', next);
  }

  // Formatting.
  private restyle(index: number, patch: StylePatch): number {
    const old = this.workbook.styles[index];
    const border = patch.border ? { ...old.border, ...patch.border } : 'border' in patch ? undefined : old.border;
    return styleIndex(this.workbook, { ...old, ...patch, border });
  }
  /** Bold, colours, borders, number format and the rest. A border side set to undefined is removed. */
  setStyle(sheet: Sheet, range: Range, patch: StylePatch) { this.setStyles(sheet, [[range, patch]]); }
  /** Several looks as one change, such as a line round a block. */
  setStyles(sheet: Sheet, parts: [Range, StylePatch][]) {
    const seen = this.sight(sheet, parts.map(([range]) => range));
    this.command(() => { for (const [range, patch] of parts) {
      const g = this.bounded(sheet, range), made = new Map<number, number>();
      const styled = sheet.styled.filter((a) => overlaps(a, g));
      // The file's own xlsx cell keeps everything it said; only the style it names changes.
      const renamed = (raw: string | undefined, s: number) => {
        if (raw === undefined || this.workbook.format !== 'xlsx') return undefined;
        const end = raw.indexOf('>');
        const open = raw.slice(0, raw[end - 1] === '/' ? end - 1 : end).replace(/\ss=(["'])\d*\1/, '');
        return `${open}${s ? ` s="${s}"` : ''}${raw.slice(raw[end - 1] === '/' ? end - 1 : end)}`;
      };
      for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) {
        if (!seen(r, c)) continue;
        const key = keyOf(r, c), cell = sheet.cells.get(key), was = cell?.s ?? styleUnder(styled, r, c);
        let s = made.get(was);
        if (s === undefined) made.set(was, (s = this.restyle(was, patch)));
        if (s !== was) this.putCell(sheet, key, cell ? { ...cell, s, raw: renamed(cell.raw, s) } : { v: null, s });
      }
    } });
  }
  private line(sheet: Sheet, which: 'rows' | 'cols', index: number, change: { size?: number; hidden?: boolean }) {
    const map = new Map(sheet[which]);
    map.set(index, { ...map.get(index), ...change, ...(change.size === undefined ? {} : { auto: undefined }) });
    this.put(sheet, which, map);
  }
  setColumnWidth(sheet: Sheet, col: number, pixels: number) {
    this.command(() => this.line(sheet, 'cols', col, { size: Math.round(Math.max(0, Math.min(2000, pixels))) }));
  }
  setRowHeight(sheet: Sheet, row: number, pixels: number) {
    this.command(() => this.line(sheet, 'rows', row, { size: Math.round(Math.max(0, Math.min(1000, pixels))) }));
  }
  /** One size for several rows or columns, or whether they are seen. */
  setLines(sheet: Sheet, which: 'rows' | 'cols', from: number, to: number, change: { size?: number; hidden?: boolean }) {
    if (to - from >= 100_000) throw new SheetError('That selection is too large for one change.', '揀得太大，一次改唔晒。');
    const max = which === 'rows' ? 1000 : 2000;
    this.command(() => {
      const map = new Map(sheet[which]);
      for (let i = from; i <= to; i++) map.set(i, { ...map.get(i), ...(change.size === undefined ? {} : { size: Math.round(Math.max(1, Math.min(max, change.size))), auto: undefined }), ...(change.hidden === undefined ? {} : { hidden: change.hidden, filtered: false }) });
      this.put(sheet, which, map);
    });
  }
  /** A size of its own for each of several rows or columns. */
  setSizes(sheet: Sheet, which: 'rows' | 'cols', sizes: Map<number, number>) {
    const max = which === 'rows' ? 1000 : 2000;
    this.command(() => {
      const map = new Map(sheet[which]);
      for (const [i, size] of sizes) map.set(i, { ...map.get(i), size: Math.round(Math.max(1, Math.min(max, size))), auto: undefined });
      this.put(sheet, which, map);
    });
  }
  freeze(sheet: Sheet, rows: number, cols: number) {
    this.command(() => this.put(sheet, 'frozen', { rows: Math.max(0, Math.min(1000, rows)), cols: Math.max(0, Math.min(100, cols)) }));
  }
  /** The cells that joining this range would empty. */
  joining(sheet: Sheet, range: Range): number {
    const g = normal(range);
    return this.within(sheet, g).filter(([key, cell]) => key !== keyOf(g.r1, g.c1) && ((cell.v !== null && cell.v !== '') || cell.f !== undefined)).length;
  }
  /** Joins cells into one. Only the first keeps its content, as in other spreadsheets; `joining` says what goes. */
  merge(sheet: Sheet, range: Range) {
    this.command(() => {
      const g = normal(range);
      if (g.r1 === g.r2 && g.c1 === g.c2) return;
      if (sheet.merges.some((m) => overlaps(m, g))) throw new SheetError('Those cells are already partly merged.', '嗰啲格有部分已經合併咗。');
      if (sheet.locked.some((m) => overlaps(m, g))) throw new SheetError('Cells of a table cannot be merged.', '表格入面嘅儲存格唔可以合併。');
      for (const [key, cell] of this.within(sheet, g)) {
        if (key !== keyOf(g.r1, g.c1) && (cell.v !== null || cell.f !== undefined)) this.putCell(sheet, key, cell.s || cell.note || cell.orig ? { v: null, s: cell.s, note: cell.note, orig: cell.orig } : undefined);
      }
      this.put(sheet, 'merges', [...sheet.merges, g]);
    });
  }
  unmerge(sheet: Sheet, range: Range) {
    this.command(() => {
      const left = sheet.merges.filter((m) => !overlaps(m, normal(range)));
      if (left.length !== sheet.merges.length) this.put(sheet, 'merges', left);
    });
  }

  // Rows and columns.
  insertRows(sheet: Sheet, at: number, count = 1) { this.shift(sheet, { axis: 'r', at, n: count }); }
  /** Takes rows out. Those among them that are out of sight stay. */
  deleteRows(sheet: Sheet, at: number, count = 1) { this.takeOut(sheet, 'r', at, count); }
  insertColumns(sheet: Sheet, at: number, count = 1) { this.shift(sheet, { axis: 'c', at, n: count }); }
  deleteColumns(sheet: Sheet, at: number, count = 1) { this.takeOut(sheet, 'c', at, count); }

  private takeOut(sheet: Sheet, axis: 'r' | 'c', at: number, count: number) {
    const max = axis === 'r' ? MAX_ROWS : MAX_COLS, fits = count > 0 && count <= max && Number.isInteger(count) && Number.isInteger(at) && at >= 0 && at < max;
    const lines = fits ? seenLines(axis === 'r' ? sheet.rows : sheet.cols, at, Math.min(max, at + count) - 1) : [];
    if (fits && !lines.length) throw unseen();
    this.shift(sheet, fits ? takingOut(axis, lines) : { axis, at, n: -count });
  }

  private shift(sheet: Sheet, by: Shift) {
    const { axis, at, n } = by, max = axis === 'r' ? MAX_ROWS : MAX_COLS;
    if (!n || !Number.isInteger(n) || !Number.isInteger(at) || at < 0 || at >= max || Math.abs(n) > max) throw new SheetError('Rows and columns cannot be moved like that.', '行同欄唔可以咁樣移。');
    const end = axis === 'r' ? 'r2' : 'c2';
    if (sheet.pinned.some((g) => g[end] >= at)) throw new SheetError('A chart, rule, filter, shape or control in this file points at cells there and cannot be moved here, so nothing was changed.', '檔案入面有圖表、規則、篩選、圖形或者控制項指住嗰邊嘅儲存格，喺呢度移唔到，所以乜都冇改。');
    if (sheet.locked.some((g) => g[end] >= at)) throw new SheetError('A table or pivot table is in the way. Rows and columns cannot be moved through it here.', '有表格或者樞紐分析表擋住，喺呢度唔可以移行或者欄穿過佢。');
    const moveRange = <T extends Range>(g: T): T | null => {
      const [a, b] = axis === 'r' ? [g.r1, g.r2] : [g.c1, g.c2];
      const now = span(by, a, b);
      if (!now || now[0] >= max) return null;
      const [x, y] = [now[0], Math.min(now[1], max - 1)];
      return axis === 'r' ? { ...g, r1: x, r2: y } : { ...g, c1: x, c2: y };
    };
    const moveIndex = (i: number): number | null => {
      if (goneFrom(by, i)) return null;
      const to = near(by, i);
      return to < max ? to : null;
    };
    this.command(() => {
      for (const other of this.workbook.sheets) {
        const done = new Map<string, string>();
        const rewrite = (cell: Cell): Cell => {
          if (cell.f === undefined) return cell;
          let f = done.get(cell.f);
          if (f === undefined) done.set(cell.f, (f = shiftRefs(cell.f, other.name, sheet.name, by)));
          let fx = cell.fx;
          if (other === sheet && fx?.ref) fx = { ...fx, ref: shiftRefs(fx.ref, other.name, sheet.name, by) };
          return f === cell.f && fx === cell.fx ? cell : { ...cell, f, fx, raw: undefined };
        };
        if (other === sheet) {
          const cells = new Map<number, Cell>();
          for (const [key, cell] of other.cells) {
            const r = rowOf(key), c = colOf(key);
            const i = moveIndex(axis === 'r' ? r : c);
            if (i === null) {
              if (n > 0 && (cell.v !== null || cell.f !== undefined)) throw new SheetError('There is content at the very end of the sheet, so nothing can be inserted.', '工作表最尾仲有嘢，所以插唔到。');
              continue;
            }
            const next = rewrite(cell);
            // The file's own XML moves with its cell; a changed address is written when it is saved.
            cells.set(axis === 'r' ? keyOf(i, c) : keyOf(r, i), next);
          }
          this.put(other, 'cells', cells);
        } else {
          for (const [key, cell] of other.cells) {
            const next = rewrite(cell);
            if (next !== cell) this.putCell(other, key, next);
          }
        }
      }
      const which = axis === 'r' ? 'rows' : 'cols';
      const lines = new Map<number, any>();
      for (const [i, line] of sheet[which]) {
        const to = moveIndex(i);
        if (to !== null) lines.set(to, line);
      }
      this.put(sheet, which, lines);
      this.put(sheet, 'merges', sheet.merges.flatMap((g) => { const m = moveRange(g); return m && (m.r1 !== m.r2 || m.c1 !== m.c2) ? [m] : []; }));
      if (sheet.filter) {
        const old = sheet.filter, range = moveRange(old.range);
        const moved = <T>(map: Map<number, T>) => new Map([...map].flatMap(([col, x]): [number, T][] => {
          const to = axis === 'c' ? moveIndex(col) : col;
          return to === null ? [] : [[to, x]];
        }));
        // A change away from the filtered cells leaves the filter the file had.
        const same = range && rangeName(range) === rangeName(old.range)
          && (axis === 'r' || [...old.columns.keys(), ...(old.file?.keys() ?? [])].every((col) => moveIndex(col) === col));
        if (!same) this.put(sheet, 'filter', range ? { ...old, range, columns: moved(old.columns), file: old.file && moved(old.file) } : undefined);
      }
      const frozen = axis === 'r' ? sheet.frozen.rows : sheet.frozen.cols;
      if (at < frozen) {
        const next = near(by, frozen);
        this.put(sheet, 'frozen', axis === 'r' ? { ...sheet.frozen, rows: next } : { ...sheet.frozen, cols: next });
      }
      this.put(sheet, 'stuck', sheet.stuck.flatMap((g) => moveRange(g) ?? []));
      // Inserted lines take no style from the file, so an area they fall into is cut in two.
      const start = axis === 'r' ? 'r1' : 'c1';
      this.put(sheet, 'styled', sheet.styled.flatMap((g) => (n > 0 && g[start] < at && g[end] >= at ? [{ ...g, [end]: at - 1 }, { ...g, [start]: at }] : [g])).flatMap((g) => moveRange(g) ?? []));
      this.put(sheet, 'shifts', [...sheet.shifts, by]);
      this.names((d) => shiftRefs(d.formula, '', sheet.name, by));
      const place = (i: number) => Math.min(max - 1, near(by, i));
      const corner = (s: Chart['at']) => ({ ...s, [axis]: place(s[axis]) });
      this.charts((f) => shiftRefs(f, '', sheet.name, by), (chart) => (chart.sheet === sheet.id && (place(chart.at[axis]) !== chart.at[axis] || (chart.to && place(chart.to[axis]) !== chart.to[axis])) ? { at: corner(chart.at), to: chart.to && corner(chart.to) } : undefined) as Partial<Chart>);
    });
  }

  private names(change: (d: DefinedName) => string) {
    let touched = false;
    const next = this.workbook.names.map((d) => {
      const formula = change(d);
      if (formula === d.formula) return d;
      touched = true;
      return { ...d, formula };
    });
    if (touched) this.put(this.workbook, 'names', next);
  }

  // Sheets.
  addSheet(name?: string, at = this.workbook.sheets.length): Sheet {
    const wb = this.workbook;
    if (wb.sheets.length >= LIMITS.sheets) throw new SheetError('A workbook cannot hold more sheets.', '活頁簿放唔落更多工作表。');
    if (wb.format === 'csv' || wb.format === 'tsv') throw new SheetError('A CSV or TSV file holds one sheet. Save as a workbook to add more.', 'CSV 或者 TSV 只可以放一張工作表。另存做活頁簿先加得。');
    let n = wb.sheets.length + 1;
    while (name === undefined && wb.sheets.some((s) => s.name.toLowerCase() === `sheet${n}`)) n++;
    const given = name ?? `Sheet${n}`;
    checkSheetName(wb, given);
    const sheet = newSheet(wb, given);
    this.command(() => this.arrange([...wb.sheets.slice(0, at), sheet, ...wb.sheets.slice(at)]));
    return sheet;
  }
  renameSheet(sheet: Sheet, name: string) {
    checkSheetName(this.workbook, name, sheet);
    const old = sheet.name;
    if (old === name) return;
    if (this.workbook.format === 'ods' && sheet.pinned.length) throw new SheetError('Charts, rules or filters in this file name this sheet, so it cannot be renamed here.', '檔案入面嘅圖表、規則或者篩選用緊呢張工作表嘅名，所以喺呢度改唔到名。');
    this.command(() => {
      for (const other of this.workbook.sheets) for (const [key, cell] of other.cells) {
        if (cell.f === undefined) continue;
        // A formula kept as OpenDocument wrote it names sheets its own way.
        if (cell.fx?.odf !== undefined) {
          const odf = renameOdf(cell.fx.odf, old, name);
          if (odf !== cell.fx.odf) this.putCell(other, key, { ...cell, f: odf.replace(/^(of:)?=/, ''), fx: { ...cell.fx, odf }, raw: undefined });
          continue;
        }
        const f = renameRefs(cell.f, old, name);
        if (f !== cell.f) this.putCell(other, key, { ...cell, f, raw: undefined });
      }
      this.names((d) => renameRefs(d.formula, old, name));
      this.charts((f) => renameRefs(f, old, name));
      this.put(sheet, 'name', name);
      this.put(this.workbook, 'restructured', true);
    });
  }
  moveSheet(sheet: Sheet, to: number) {
    const list = this.workbook.sheets.filter((s) => s !== sheet);
    if (list.length === this.workbook.sheets.length) return;
    list.splice(Math.max(0, Math.min(list.length, to)), 0, sheet);
    this.command(() => this.arrange(list));
  }
  deleteSheet(sheet: Sheet) {
    const wb = this.workbook;
    if (wb.sheets.length < 2 || !wb.sheets.includes(sheet)) throw new SheetError('A workbook needs at least one sheet.', '活頁簿最少要有一張工作表。');
    this.command(() => {
      const order = wb.sheets.map((s) => s.name);
      this.arrange(wb.sheets.filter((s) => s !== sheet));
      for (const other of wb.sheets) for (const [key, cell] of other.cells) {
        if (cell.f === undefined) continue;
        const f = renameRefs(cell.f, sheet.name, null, order);
        if (f !== cell.f) this.putCell(other, key, { ...cell, f, raw: undefined });
      }
      this.names((d) => renameRefs(d.formula, sheet.name, null, order));
      if (wb.charts.some((c) => c.sheet === sheet.id)) this.put(wb, 'charts', wb.charts.filter((c) => c.sheet !== sheet.id));
      this.charts((f) => renameRefs(f, sheet.name, null, order));
    });
  }
  /** A new list of sheets; names that belong to one sheet follow it to its new place. */
  private arrange(sheets: Sheet[]) {
    const old = this.workbook.sheets;
    const names = this.workbook.names.flatMap((d) => {
      if (d.sheet === undefined) return [d];
      const at = sheets.indexOf(old[d.sheet]);
      return at < 0 ? [] : [at === d.sheet ? d : { ...d, sheet: at }];
    });
    this.put(this.workbook, 'sheets', sheets);
    this.put(this.workbook, 'names', names);
    this.put(this.workbook, 'restructured', true);
  }

  /** Compact only the selected rectangle. Do not delete unrelated cells on the same rows. */
  removeDuplicates(sheet: Sheet, range: Range): number {
    const g = normal(range), remove = new Set(duplicateRows(sheet, g));
    if (!remove.size) return 0;
    this.command(() => {
      let to = g.r1;
      for (let from = g.r1; from <= g.r2; from++) {
        if (remove.has(from)) continue;
        if (to !== from) for (let c = g.c1; c <= g.c2; c++) {
          const cell = sheet.cells.get(keyOf(from, c));
          this.putCell(sheet, keyOf(to, c), cell && { ...cell, raw: undefined });
        }
        to++;
      }
      for (; to <= g.r2; to++) for (let c = g.c1; c <= g.c2; c++) {
        const k = keyOf(to, c);
        if (sheet.cells.has(k)) this.putCell(sheet, k, undefined);
      }
    });
    return remove.size;
  }

  // Sorting and filtering.
  sort(sheet: Sheet, range: Range, keys: SortKey[], options: { header?: boolean } = {}) {
    this.command(() => {
      const used = extent(sheet);
      const g = normal(range);
      const top = g.r1 + (options.header ? 1 : 0);
      const bottom = Math.min(g.r2, used.r), right = Math.min(g.c2, used.c);
      if (bottom <= top || right < g.c1) return;
      const area = { r1: top, c1: g.c1, r2: bottom, c2: right };
      if (sheet.merges.some((m) => overlaps(m, area))) throw new SheetError('Merged cells cannot be sorted. Unmerge them first.', '合併咗嘅儲存格唔可以排序，請先取消合併。');
      if (sheet.tables.some((t) => t.header && overlaps(headerRow(t), area))) throw new SheetError('A table header names its columns, so it cannot be sorted into the rows.', '表格標題係欄名，唔可以排序排入啲行度。');
      if (sheet.stuck.some((m) => overlaps(m, area))) throw new SheetError('A comment, link or anchored shape there stays where it is, so these rows cannot be sorted here.', '嗰度有註解、連結或者固定咗嘅圖形，佢哋唔會跟住行，所以喺呢度排唔到序。');
      if ((bottom - top + 1) * (right - g.c1 + 1) > 2_000_000) throw new SheetError('That selection is too large to sort.', '揀得太大，排唔到序。');
      const value = (r: number, c: number) => sheet.cells.get(keyOf(r, c))?.v ?? null;
      const order = Array.from({ length: bottom - top + 1 }, (_, i) => top + i).sort((a, b) => {
        for (const key of keys) {
          const x = value(a, key.col), y = value(b, key.col);
          // Empty cells go last whichever way the sort runs; errors just before them.
          const weight = (v: Value) => (v === null || v === '' ? 2 : v instanceof CellError ? 1 : 0);
          if (weight(x) !== weight(y)) return weight(x) - weight(y);
          if (weight(x)) continue;
          const d = compare(x, y);
          if (d) return key.descending ? -d : d;
        }
        return a - b;
      });
      const before = order.map((from) => Array.from({ length: right - g.c1 + 1 }, (_, j) => sheet.cells.get(keyOf(from, g.c1 + j))));
      if (before.some((row) => row.some((cell) => cell?.fx?.ref))) throw new SheetError('An array formula there covers a fixed block, so these rows cannot be sorted.', '嗰度有陣列公式佔住一個固定範圍，所以呢啲行排唔到序。');
      order.forEach((from, i) => {
        const to = top + i;
        if (from === to) return;
        before[i].forEach((cell, j) => {
          const f = cell?.f === undefined ? undefined : translate(cell.f, to - from, 0);
          this.putCell(sheet, keyOf(to, g.c1 + j), cell && { ...cell, f, raw: f === cell.f ? cell.raw : undefined });
        });
      });
      this.hiddenRows(sheet, area, order);
    });
  }
  /**
   * After a sort: a row that is out of sight stays so wherever it went, for it is what the row says that hid it. Its
   * height belongs to the place and stays there.
   */
  private hiddenRows(sheet: Sheet, area: Range, order: number[]) {
    const f = sheet.filter;
    if (f && f.range.r1 < area.r2 && f.range.r2 >= area.r1) {
      const tested = [...new Set([...f.columns.keys(), ...(f.file?.keys() ?? [])])], moved = tested.filter((c) => c >= area.c1 && c <= area.c2).length;
      if (tested.length && !moved) return;
      // Only some of what was tested has moved, or the heading too: then every row is tested again.
      if (moved && (moved < tested.length || area.r1 <= f.range.r1 || area.r2 > f.range.r2)) { this.showRows(sheet, f.range, f.columns, untested(f.columns, f.file)); return; }
    }
    if (!order.some((from) => sheet.rows.get(from)?.hidden)) return;
    const rows = new Map(sheet.rows);
    order.forEach((from, i) => {
      const was = sheet.rows.get(from), to = area.r1 + i, now = sheet.rows.get(to);
      if (!!was?.hidden !== !!now?.hidden || !!was?.filtered !== !!now?.filtered) rows.set(to, { ...now, hidden: !!was?.hidden, filtered: !!was?.filtered });
    });
    this.put(sheet, 'rows', rows);
  }

  /** Shows only the rows whose text in `col` is one of `allowed`; null shows them all again. */
  filter(sheet: Sheet, range: Range, col: number, allowed: string[] | null) {
    this.command(() => {
      const g = normal(range);
      const columns = new Map(sheet.filter?.columns);
      if (allowed) columns.set(col, allowed); else columns.delete(col);
      // The column chosen here takes the place of what the file said about it; of that, only the
      // settings of its button, on the opening tag, stay.
      const file = new Map(sheet.filter?.file), was = file.get(col);
      if (was !== undefined) {
        const tag = `${was.slice(0, was.indexOf('>')).replace(/\/$/, '')}/>`;
        if (allowed || /Button=/.test(tag)) file.set(col, tag); else file.delete(col);
      }
      // A filter has no column outside its range; what was chosen for one there goes.
      for (const map of [columns, file]) for (const c of [...map.keys()]) if (c < g.c1 || c > g.c2) map.delete(c);
      // A criterion that cannot be tested may be what hid a row, so then only the rows that a
      // filter chosen here hid are shown again.
      this.showRows(sheet, g, columns, untested(columns, file));
      this.put(sheet, 'filter', { ...sheet.filter, range: g, columns, file });
    });
  }
  clearFilter(sheet: Sheet) {
    this.command(() => {
      if (!sheet.filter) return;
      this.showRows(sheet, sheet.filter.range, new Map());
      this.put(sheet, 'filter', undefined);
    });
  }
  /** The text a cell shows, which is what a filter compares. */
  text(sheet: Sheet, r: number, c: number): string {
    const cell = sheet.cells.get(keyOf(r, c));
    return cell ? formatValue(cell.v, this.workbook.styles[cell.s]?.numFmt ?? 'General', this.workbook.date1904).text : '';
  }
  /** With `keep`, only rows hidden here are shown: a criterion that cannot be tested may have hidden the others. */
  private showRows(sheet: Sheet, g: Range, columns: Map<number, string[]>, keep = false) {
    const rows = new Map(sheet.rows);
    const tests = [...columns].map(([col, allowed]) => [col, new Set(allowed)] as const);
    for (let r = g.r1 + 1; r <= Math.min(g.r2, extent(sheet).r); r++) {
      const hidden = !tests.every(([col, allowed]) => allowed.has(this.text(sheet, r, col)));
      const line = rows.get(r);
      if (hidden !== !!line?.hidden && (hidden || !keep || line?.filtered)) rows.set(r, { ...line, hidden, filtered: hidden });
    }
    // Rows the filter hid that its range no longer covers are not left behind.
    for (const [r, line] of rows) if (line.filtered && line.hidden && (r <= g.r1 || r > g.r2)) rows.set(r, { ...line, hidden: false, filtered: false });
    this.put(sheet, 'rows', rows);
  }
}
