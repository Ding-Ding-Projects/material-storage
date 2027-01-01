// Every change to a workbook goes through here, so it can be undone, redone and recalculated.
// A change is a list of swaps: each one holds the value it replaced, and swapping it again puts the
// new value back, so undo and redo are the same walk in two directions.
import { Cell, CellError, DefinedName, LIMITS, MAX_COLS, MAX_ROWS, Range, Sheet, SheetError, Style, Value, Workbook, colOf, extent, keyOf, newSheet, normal, overlaps, rowOf, styleIndex, styleUnder } from './model';
import { Engine, Report } from './formula/engine';
import { renameRefs, shiftRefs, shiftSpan, translate } from './formula/tokens';
import { compare } from './formula/values';
import { formatValue, parseDate } from './format';

type Step = { o: any; k: string; v: any } | { m: Map<number, Cell>; k: number; v: Cell | undefined; sheet: Sheet };

export interface Input { r: number; c: number; /** As a person types it. */ input?: string; value?: Value; formula?: string }
export interface SortKey { col: number; descending?: boolean }
export type StylePatch = Partial<Omit<Style, 'base'>>;

const HISTORY = 200;

/** What typed text means: a formula, a number, TRUE or FALSE, a date, or text. "007" stays text. */
export function parseInput(text: string, date1904: boolean): { v: Value; f?: string; fmt?: string } {
  if (text.length > LIMITS.text) throw new SheetError('A cell can hold at most 32,767 characters.', '一格最多放得 32,767 個字元。');
  if (text === '') return { v: null };
  if (text.startsWith("'")) return { v: text.slice(1) };
  if (text.startsWith('=') && text.length > 1) {
    if (text.length > LIMITS.formula) throw new SheetError('This formula is too long.', '呢條公式太長喇。');
    // Shown until the engine works it out, and kept if it cannot.
    return { v: new CellError('#NAME?'), f: text.slice(1) };
  }
  const t = text.trim();
  if (/^(true|false)$/i.test(t)) return { v: t.toUpperCase() === 'TRUE' };
  if (/^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/.test(t)) {
    const n = Number(t);
    // A long id would be rounded as a number, so it stays text.
    return Number.isFinite(n) && t.replace(/[-.]|[eE].*$/g, '').length <= 15 ? { v: n } : { v: text };
  }
  if (/^-?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(t)) return { v: Number(t.replace(/,/g, '')), fmt: t.includes('.') ? '#,##0.00' : '#,##0' };
  if (/^-?(0|[1-9]\d*)(\.\d+)?%$/.test(t)) return { v: Number(t.slice(0, -1)) / 100, fmt: t.includes('.') ? '0.00%' : '0%' };
  const time = /^([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d(?:\.\d+)?))?$/.exec(t);
  if (time) return { v: (Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3] ?? 0)) / 86_400, fmt: time[3] === undefined ? 'h:mm' : 'h:mm:ss' };
  const date = parseDate(t, date1904);
  if (date) return { v: date.serial, fmt: date.time ? 'yyyy-mm-dd h:mm' : 'yyyy-mm-dd' };
  return { v: text };
}

export function checkSheetName(wb: Workbook, name: string, self?: Sheet) {
  if (!name || name.length > 31 || /[\[\]:*?\/\\]/.test(name) || /^'|'$/.test(name)) throw new SheetError('A sheet name is 1 to 31 characters, without [ ] : * ? / \\ and not starting or ending with an apostrophe.', '工作表名要 1 至 31 個字元，唔可以有 [ ] : * ? / \\，開頭同結尾亦唔可以係撇號。');
  if (wb.sheets.some((s) => s !== self && s.name.toLowerCase() === name.toLowerCase())) throw new SheetError(`There is already a sheet called ${name}.`, `已經有張工作表叫 ${name}。`);
}

export class Editor {
  readonly engine: Engine;
  private done: Step[][] = [];
  private undone: Step[][] = [];
  private steps: Step[] = [];
  private listeners = new Set<() => void>();
  /** What the last recalculation found: circular references and formulas left as they were. */
  report: Report;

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
    if (moved) {
      this.engine.reset();
      const all: [Sheet, number][] = [];
      for (const sheet of this.workbook.sheets) for (const [key, cell] of sheet.cells) if (cell.f !== undefined) all.push([sheet, key]);
      this.report = this.engine.recalc(all);
    } else {
      const cells: [Sheet, number][] = [];
      for (const s of steps) if ('m' in s) cells.push([s.sheet, s.k]);
      if (cells.length) this.report = this.engine.recalc(cells);
    }
    for (const listener of this.listeners) listener();
  }

  // Cells.
  setCells(sheet: Sheet, list: Input[]) {
    this.command(() => {
      for (const item of list) {
        if (!(item.r >= 0 && item.r < MAX_ROWS && item.c >= 0 && item.c < MAX_COLS)) throw new SheetError('That cell is outside the sheet.', '嗰格喺工作表外面。');
        const key = keyOf(item.r, item.c), old = sheet.cells.get(key);
        let s = old?.s ?? styleUnder(sheet.styled, item.r, item.c);
        let v: Value = item.value ?? null, f = item.formula?.replace(/^=/, '');
        if (item.input !== undefined) {
          if (this.workbook.styles[s].numFmt === '@') v = item.input;
          else {
            const read = parseInput(item.input, this.workbook.date1904);
            ({ v, f } = read);
            if (read.fmt && this.workbook.styles[s].numFmt === 'General') s = this.restyle(s, { numFmt: read.fmt });
          }
        } else if (f !== undefined) v = new CellError('#NAME?');
        const note = old?.note, orig = old?.orig;
        this.putCell(sheet, key, v === null && f === undefined && (!old || (!s && !note && !orig)) ? undefined : { v, f, s, note, orig });
      }
      if (sheet.cells.size > LIMITS.cells) throw new SheetError('This sheet cannot hold more cells.', '呢張工作表放唔落更多儲存格。');
    });
  }
  setInput(sheet: Sheet, r: number, c: number, input: string) {
    this.setCells(sheet, [{ r, c, input }]);
  }
  /** Empties the cells and keeps their formatting. */
  clear(sheet: Sheet, range: Range) {
    this.command(() => {
      for (const [key, cell] of this.inside(sheet, range)) {
        if (cell.v !== null || cell.f !== undefined) this.putCell(sheet, key, cell.s || cell.note || cell.orig ? { v: null, s: cell.s, note: cell.note, orig: cell.orig } : undefined);
      }
    });
  }

  private inside(sheet: Sheet, g: Range): [number, Cell][] {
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

  // Formatting.
  private restyle(index: number, patch: StylePatch): number {
    const old = this.workbook.styles[index];
    const border = patch.border ? { ...old.border, ...patch.border } : 'border' in patch ? undefined : old.border;
    return styleIndex(this.workbook, { ...old, ...patch, border });
  }
  /** Bold, colours, borders, number format and the rest. A border side set to undefined is removed. */
  setStyle(sheet: Sheet, range: Range, patch: StylePatch) {
    this.command(() => {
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
        const key = keyOf(r, c), cell = sheet.cells.get(key), was = cell?.s ?? styleUnder(styled, r, c);
        let s = made.get(was);
        if (s === undefined) made.set(was, (s = this.restyle(was, patch)));
        if (s !== was) this.putCell(sheet, key, cell ? { ...cell, s, raw: renamed(cell.raw, s) } : { v: null, s });
      }
    });
  }
  private line(sheet: Sheet, which: 'rows' | 'cols', index: number, change: { size?: number; hidden?: boolean }) {
    const map = new Map(sheet[which]);
    map.set(index, { ...map.get(index), ...change });
    this.put(sheet, which, map);
  }
  setColumnWidth(sheet: Sheet, col: number, pixels: number) {
    this.command(() => this.line(sheet, 'cols', col, { size: Math.round(Math.max(0, Math.min(2000, pixels))) }));
  }
  setRowHeight(sheet: Sheet, row: number, pixels: number) {
    this.command(() => this.line(sheet, 'rows', row, { size: Math.round(Math.max(0, Math.min(1000, pixels))) }));
  }
  freeze(sheet: Sheet, rows: number, cols: number) {
    this.command(() => this.put(sheet, 'frozen', { rows: Math.max(0, Math.min(1000, rows)), cols: Math.max(0, Math.min(100, cols)) }));
  }
  merge(sheet: Sheet, range: Range) {
    this.command(() => {
      const g = normal(range);
      if (g.r1 === g.r2 && g.c1 === g.c2) return;
      if (sheet.merges.some((m) => overlaps(m, g))) throw new SheetError('Those cells are already partly merged.', '嗰啲格有部分已經合併咗。');
      if (sheet.locked.some((m) => overlaps(m, g))) throw new SheetError('Cells of a table cannot be merged.', '表格入面嘅儲存格唔可以合併。');
      // As in other spreadsheets, only the first cell keeps its content.
      for (const [key, cell] of this.inside(sheet, g)) {
        if (key !== keyOf(g.r1, g.c1) && (cell.v !== null || cell.f !== undefined)) this.putCell(sheet, key, cell.s || cell.orig ? { v: null, s: cell.s, orig: cell.orig } : undefined);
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
  insertRows(sheet: Sheet, at: number, count = 1) { this.shift(sheet, 'r', at, count); }
  deleteRows(sheet: Sheet, at: number, count = 1) { this.shift(sheet, 'r', at, -count); }
  insertColumns(sheet: Sheet, at: number, count = 1) { this.shift(sheet, 'c', at, count); }
  deleteColumns(sheet: Sheet, at: number, count = 1) { this.shift(sheet, 'c', at, -count); }

  private shift(sheet: Sheet, axis: 'r' | 'c', at: number, n: number) {
    const max = axis === 'r' ? MAX_ROWS : MAX_COLS;
    if (!n || !Number.isInteger(n) || !Number.isInteger(at) || at < 0 || at >= max || Math.abs(n) > max) throw new SheetError('Rows and columns cannot be moved like that.', '行同欄唔可以咁樣移。');
    const end = axis === 'r' ? 'r2' : 'c2';
    if (sheet.pinned.some((g) => g[end] >= at)) throw new SheetError('A chart, rule, filter, shape or control in this file points at cells there and cannot be moved here, so nothing was changed.', '檔案入面有圖表、規則、篩選、圖形或者控制項指住嗰邊嘅儲存格，喺呢度移唔到，所以乜都冇改。');
    if (sheet.locked.some((g) => g[end] >= at)) throw new SheetError('A table or pivot table is in the way. Rows and columns cannot be moved through it here.', '有表格或者樞紐分析表擋住，喺呢度唔可以移行或者欄穿過佢。');
    const moveRange = <T extends Range>(g: T): T | null => {
      const [a, b] = axis === 'r' ? [g.r1, g.r2] : [g.c1, g.c2];
      const span = shiftSpan(a, b, at, n);
      if (!span || span[0] >= max) return null;
      const [x, y] = [span[0], Math.min(span[1], max - 1)];
      return axis === 'r' ? { ...g, r1: x, r2: y } : { ...g, c1: x, c2: y };
    };
    const moveIndex = (i: number): number | null => {
      if (i < at) return i;
      if (n < 0 && i < at - n) return null;
      return i + n < max ? i + n : null;
    };
    this.command(() => {
      for (const other of this.workbook.sheets) {
        const rewrite = (cell: Cell): Cell => {
          if (cell.f === undefined) return cell;
          const f = shiftRefs(cell.f, other.name, sheet.name, axis, at, n);
          let fx = cell.fx;
          if (other === sheet && fx?.ref) fx = { ...fx, ref: shiftRefs(fx.ref, other.name, sheet.name, axis, at, n) };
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
        const range = moveRange(sheet.filter.range);
        const columns = new Map<number, string[]>();
        for (const [col, allowed] of sheet.filter.columns) {
          const to = axis === 'c' ? moveIndex(col) : col;
          if (to !== null) columns.set(to, allowed);
        }
        this.put(sheet, 'filter', range ? { range, columns } : undefined);
      }
      const frozen = axis === 'r' ? sheet.frozen.rows : sheet.frozen.cols;
      if (at < frozen) {
        const next = Math.max(0, n > 0 ? frozen + n : frozen - Math.min(-n, frozen - at));
        this.put(sheet, 'frozen', axis === 'r' ? { ...sheet.frozen, rows: next } : { ...sheet.frozen, cols: next });
      }
      this.put(sheet, 'stuck', sheet.stuck.flatMap((g) => moveRange(g) ?? []));
      // Inserted lines take no style from the file, so an area they fall into is cut in two.
      const start = axis === 'r' ? 'r1' : 'c1';
      this.put(sheet, 'styled', sheet.styled.flatMap((g) => (n > 0 && g[start] < at && g[end] >= at ? [{ ...g, [end]: at - 1 }, { ...g, [start]: at }] : [g])).flatMap((g) => moveRange(g) ?? []));
      this.put(sheet, 'shifts', [...sheet.shifts, { axis, at, n }]);
      this.names((d) => shiftRefs(d.formula, '', sheet.name, axis, at, n));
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
        const f = renameRefs(cell.f, old, name);
        if (f !== cell.f) this.putCell(other, key, { ...cell, f, raw: undefined });
      }
      this.names((d) => renameRefs(d.formula, old, name));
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
      this.arrange(wb.sheets.filter((s) => s !== sheet));
      for (const other of wb.sheets) for (const [key, cell] of other.cells) {
        if (cell.f === undefined) continue;
        const f = renameRefs(cell.f, sheet.name, null);
        if (f !== cell.f) this.putCell(other, key, { ...cell, f, raw: undefined });
      }
      this.names((d) => renameRefs(d.formula, sheet.name, null));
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
    });
  }

  /** Shows only the rows whose text in `col` is one of `allowed`; null shows them all again. */
  filter(sheet: Sheet, range: Range, col: number, allowed: string[] | null) {
    this.command(() => {
      const g = normal(range);
      const columns = new Map(sheet.filter?.columns);
      if (allowed) columns.set(col, allowed); else columns.delete(col);
      this.showRows(sheet, g, columns);
      this.put(sheet, 'filter', { range: g, columns });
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
  private showRows(sheet: Sheet, g: Range, columns: Map<number, string[]>) {
    const rows = new Map(sheet.rows);
    const tests = [...columns].map(([col, allowed]) => [col, new Set(allowed)] as const);
    for (let r = g.r1 + 1; r <= Math.min(g.r2, extent(sheet).r); r++) {
      const hidden = !tests.every(([col, allowed]) => allowed.has(this.text(sheet, r, col)));
      if (hidden !== !!rows.get(r)?.hidden) rows.set(r, { ...rows.get(r), hidden });
    }
    this.put(sheet, 'rows', rows);
  }
}
