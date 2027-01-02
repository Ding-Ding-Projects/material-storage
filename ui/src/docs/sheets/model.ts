// The workbook as the editor holds it. Rows and columns count from 0. Cells are never changed in
// place: a change puts a new object in the map, so undo can keep the old ones.

import { tp } from '../../i18n';
import type { Shift } from './lines';

export const MAX_ROWS = 1_048_576;
export const MAX_COLS = 16_384;
/** What a file may ask of this device. A file over any of these is refused, not cut short. */
export const LIMITS = {
  fileBytes: 100_000_000,
  unpackedBytes: 300_000_000,
  entries: 10_000,
  cells: 2_000_000,
  sheets: 500,
  text: 32_767,
  formula: 8_192,
  styles: 65_000,
  merges: 100_000,
  /** Rows and columns with their own size or visibility, over all sheets. */
  lines: 1_000_000,
};

/** A refusal a person reads, so it is always given in both languages. */
export class SheetError extends Error {
  constructor(en: string, yue: string) { super(tp(en, yue)); }
}

export class CellError {
  constructor(readonly code: string) {}
  toString() { return this.code; }
}
export type Value = number | string | boolean | CellError | null;

export interface Cell {
  readonly v: Value;
  /** The formula without its "=", in A1 form. */
  readonly f?: string;
  /** Index into `Workbook.styles`. */
  readonly s: number;
  /** The cell's own XML as the file had it, written back while the cell is untouched. */
  readonly raw?: string;
  /** Index in the file's shared strings, so formatted text stays formatted. */
  readonly ss?: number;
  /** A comment the file kept inside the cell (OpenDocument), as its XML. It stays with the cell. */
  readonly note?: string;
  /** An OpenDocument cell that says more than its value (currency, validation, link, shape), as its XML. */
  readonly orig?: string;
  /** An array or data table formula: its attributes are kept and its value is not recalculated. */
  readonly fx?: Record<string, string>;
}

export interface Edge { style: string; color?: string }
export interface Borders { top?: Edge; right?: Edge; bottom?: Edge; left?: Edge }
export interface Style {
  numFmt: string;
  fontName?: string;
  fontSize?: number; // points
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** "#rrggbb". */
  color?: string;
  fill?: string;
  border?: Borders;
  align?: 'left' | 'center' | 'right';
  wrap?: boolean;
  /** The style of the file this one was made from, so everything not changed here is kept. */
  base?: number;
}

export interface Range { r1: number; c1: number; r2: number; c2: number }
export interface Line { size?: number; hidden?: boolean; /** The program that wrote the file chose the height, for its own letters. */ auto?: boolean; /** Hidden by a filter chosen here, so it may be shown again. */ filtered?: boolean; attrs?: Record<string, string> }
export interface Filter {
  range: Range;
  /** The values each column shows, for the criteria this editor can test. */
  columns: Map<number, string[]>;
  /**
   * The criterion of each column as the xlsx file wrote it. A column listed here and not in
   * `columns` has a criterion this editor cannot test (custom, date, top ten, colour, dynamic).
   */
  file?: Map<number, string>;
  /** The filter element's own attributes, and what it holds besides its columns, such as the sort. */
  attrs?: Record<string, string>;
  rest?: string[];
}
/** A table of an xlsx file. Its header cells are the names of its columns, here and in formulas. */
export interface Table {
  name: string;
  range: Range;
  header: boolean;
  totals: boolean;
  part: string;
  /** The header cells' words and the totals row's cells as the file had them, by column. */
  titles: (string | undefined)[];
  sums: (Cell | undefined)[];
}

/** What one line, set of bars or ring of a chart reads. The places are formulas that name their sheet. */
export interface Series { name: string; nameRef?: string; cats?: string; vals: string; kind: ChartKind }
export type ChartKind = 'bar' | 'column' | 'line' | 'area' | 'scatter' | 'pie';
/** A corner of a chart: a cell, and how far into it in pixels. */
export interface Spot { r: number; c: number; x: number; y: number }
export interface Chart {
  readonly id: number;
  /** The id of the sheet it stands on. */
  readonly sheet: number;
  readonly title: string;
  readonly alt: string;
  readonly kind: ChartKind | 'other';
  readonly stack?: 'stacked' | 'percent';
  readonly labels: boolean;
  readonly series: readonly Series[];
  readonly at: Spot;
  /** The corner it reaches to, or its own size in pixels. */
  readonly to?: Spot;
  readonly size?: { w: number; h: number };
  /** The part of the file it was read from. */
  readonly part?: string;
  /** It holds something this editor cannot write, so it is shown and kept as it is. */
  readonly fixed?: boolean;
  /** Changed here since it was read, beyond following its cells. */
  readonly touched?: boolean;
}

export interface Sheet {
  readonly id: number;
  name: string;
  /** The file keeps it out of the row of sheets. */
  hidden?: boolean;
  cells: Map<number, Cell>;
  /** Only rows and columns that differ from the default. Sizes are pixels. */
  rows: Map<number, Line>;
  cols: Map<number, Line>;
  merges: Range[];
  frozen: { rows: number; cols: number };
  filter?: Filter;
  /** The part of the package (xlsx) or the table number (ods) this sheet came from. */
  part?: string;
  tables: Table[];
  /** Ranges held by tables or pivot tables: rows and columns may not be moved through them. */
  locked: Range[];
  /** Ranges the file points at from outside the cells that cannot be rewritten here: nothing moves them. */
  pinned: Range[];
  /** Cells with a comment, link or anchored shape kept by position: they cannot be sorted. */
  stuck: Range[];
  /** Where the file styles positions that hold no cell (long runs, rows, columns); the first match counts. */
  styled: (Range & { s: number })[];
  /** Insertions and deletions since the file was opened, for ranges kept outside the cells. */
  shifts: Shift[];
  dirty: boolean;
}

export interface DefinedName { name: string; formula: string; sheet?: number; attrs?: Record<string, string> }

export type Format = 'xlsx' | 'ods' | 'csv' | 'tsv';

export interface Workbook {
  format: Format;
  sheets: Sheet[];
  styles: Style[];
  date1904: boolean;
  names: DefinedName[];
  /** Every chart, in the order of the file. Like cells, one is never changed in place. */
  charts: Chart[];
  /** True once anything differs from the file that was opened. */
  dirty: boolean;
  /** Sheets or names were added, removed, renamed or moved. */
  restructured: boolean;
  nextSheetId: number;
  /** The package as opened, for writing back what this editor does not understand. */
  source?: { bytes: Uint8Array; files: Record<string, Uint8Array> };
  csv?: { sep: string; eol: string; bom: boolean; trailing: boolean; encoding?: import('./io/encoding').Encoding };
}

export const keyOf = (r: number, c: number) => r * MAX_COLS + c;
export const rowOf = (key: number) => Math.floor(key / MAX_COLS);
export const colOf = (key: number) => key % MAX_COLS;

export function colName(c: number): string {
  let s = '';
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
export function colIndex(name: string): number {
  let n = 0;
  for (const ch of name.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}
export const refName = (r: number, c: number) => colName(c) + (r + 1);
export const rangeName = (g: Range) => (g.r1 === g.r2 && g.c1 === g.c2 ? refName(g.r1, g.c1) : `${refName(g.r1, g.c1)}:${refName(g.r2, g.c2)}`);

export function parseRef(text: string): { r: number; c: number } | null {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/.exec(text);
  if (!m) return null;
  const c = colIndex(m[1]), r = Number(m[2]) - 1;
  return r >= 0 && r < MAX_ROWS && c < MAX_COLS ? { r, c } : null;
}
export function parseRange(text: string): Range | null {
  const [a, b = a] = text.split(':');
  const x = parseRef(a), y = parseRef(b);
  return x && y ? normal({ r1: x.r, c1: x.c, r2: y.r, c2: y.c }) : null;
}
export const normal = (g: Range): Range => ({ r1: Math.min(g.r1, g.r2), c1: Math.min(g.c1, g.c2), r2: Math.max(g.r1, g.r2), c2: Math.max(g.c1, g.c2) });
export const overlaps = (a: Range, b: Range) => a.r1 <= b.r2 && b.r1 <= a.r2 && a.c1 <= b.c2 && b.c1 <= a.c2;

export function newSheet(wb: Pick<Workbook, 'nextSheetId'>, name: string): Sheet {
  return { id: wb.nextSheetId++, name, cells: new Map(), rows: new Map(), cols: new Map(), merges: [], frozen: { rows: 0, cols: 0 }, tables: [], locked: [], pinned: [], stuck: [], styled: [], shifts: [], dirty: true };
}

export function createWorkbook(format: Format = 'xlsx', names: string[] = ['Sheet1']): Workbook {
  const wb: Workbook = { format, sheets: [], styles: [{ numFmt: 'General' }], date1904: false, names: [], charts: [], dirty: true, restructured: false, nextSheetId: 1 };
  for (const name of names) wb.sheets.push(newSheet(wb, name));
  return wb;
}

export const sheetByName = (wb: Workbook, name: string) => {
  const low = name.toLowerCase();
  return wb.sheets.find((s) => s.name.toLowerCase() === low);
};

/** The most areas of `styled` kept for one sheet. */
const STYLED = 10_000;
/** Notes that the file styles an area, joined to the last one where they continue each other. */
export function addStyled(sheet: Sheet, area: Range & { s: number }) {
  INDEX.delete(sheet.styled);
  const last = sheet.styled[sheet.styled.length - 1];
  if (last && last.s === area.s && last.c1 === area.c1 && last.c2 === area.c2 && last.r2 + 1 === area.r1) last.r2 = area.r2;
  else if (sheet.styled.length < STYLED) sheet.styled.push({ ...area });
}
/** The areas of one span of rows: from each column in `from` on, the area `owner` names holds. */
interface Band { r1: number; r2: number; from: number[]; owner: Int32Array }
interface Index { /** Areas running the whole height of the sheet. */ full?: Band; bands: Band[]; /** The greatest last row of the bands up to each one. */ reach: number[] }
const INDEX = new WeakMap<Sheet['styled'], Index>();

function band(styled: Sheet['styled'], list: number[]): Band {
  const from = [...new Set(list.flatMap((i) => [styled[i].c1, styled[i].c2 + 1]))].sort((a, b) => a - b);
  const at = new Map(from.map((c, i) => [c, i]));
  const owner = new Int32Array(from.length).fill(-1);
  // The first area to cover a stretch has it; `next` leads past stretches already given away.
  const next = from.map((_, i) => i);
  const free = (i: number) => { while (next[i] !== i) i = next[i] = next[next[i]]; return i; };
  for (const i of list) {
    const end = at.get(styled[i].c2 + 1)!;
    for (let j = free(at.get(styled[i].c1)!); j < end; j = free(j + 1)) { owner[j] = i; next[j] = j + 1; }
  }
  return { r1: styled[list[0]].r1, r2: styled[list[0]].r2, from, owner };
}

function indexOf(styled: Sheet['styled']): Index {
  let index = INDEX.get(styled);
  if (index) return index;
  const spans = new Map<string, number[]>();
  styled.forEach((g, i) => {
    const key = `${g.r1},${g.r2}`, list = spans.get(key);
    if (list) list.push(i); else spans.set(key, [i]);
  });
  index = { bands: [], reach: [] };
  for (const list of spans.values()) {
    const b = band(styled, list);
    if (b.r1 === 0 && b.r2 === MAX_ROWS - 1) index.full = b; else index.bands.push(b);
  }
  index.bands.sort((a, b) => a.r1 - b.r1);
  let reach = -1;
  for (const b of index.bands) index.reach.push((reach = Math.max(reach, b.r2)));
  INDEX.set(styled, index);
  return index;
}

/** The last place in an ascending list that is not above `value`, or -1. */
const upTo = <T>(list: T[], value: number, of: (x: T) => number) => {
  let low = 0, high = list.length;
  while (low < high) { const mid = (low + high) >> 1; if (of(list[mid]) <= value) low = mid + 1; else high = mid; }
  return low - 1;
};

/** The style a position without a cell has: that of the first area over it. */
export function styleUnder(styled: Sheet['styled'], r: number, c: number): number {
  if (styled.length <= 8) return styled.find((g) => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2)?.s ?? 0;
  const { full, bands, reach } = indexOf(styled);
  let first = -1;
  const look = (b: Band) => {
    const i = b.owner[upTo(b.from, c, (x) => x)] ?? -1;
    if (i >= 0 && (first < 0 || i < first)) first = i;
  };
  if (full) look(full);
  for (let i = upTo(bands, r, (b) => b.r1); i >= 0 && reach[i] >= r; i--) if (bands[i].r2 >= r) look(bands[i]);
  return first < 0 ? 0 : styled[first].s;
}

/** The last row and column that hold a cell, or -1. */
export function extent(sheet: Sheet): { r: number; c: number } {
  let r = -1, c = -1;
  for (const key of sheet.cells.keys()) {
    const row = rowOf(key), col = colOf(key);
    if (row > r) r = row;
    if (col > c) c = col;
  }
  return { r, c };
}

export const sameValue = (a: Value, b: Value) => a === b || (a instanceof CellError && b instanceof CellError && a.code === b.code) || (a !== a && b !== b);

/** By list of styles: where the first of each kind stands, and how far the list has been read. */
const STYLES = new WeakMap<Style[], { at: Map<string, number>; read: number }>();

/** The index of a style like this one, added to the table if it is new. */
export function styleIndex(wb: Workbook, style: Style): number {
  let known = STYLES.get(wb.styles);
  if (!known) STYLES.set(wb.styles, (known = { at: new Map(), read: 0 }));
  // A list of styles only grows, so each one is read once and not searched for again.
  for (; known.read < wb.styles.length; known.read++) {
    const key = styleKey(wb.styles[known.read]);
    if (!known.at.has(key)) known.at.set(key, known.read);
  }
  const at = known.at.get(styleKey(style));
  if (at !== undefined) return at;
  if (wb.styles.length >= LIMITS.styles) throw new SheetError('This workbook has too many different cell styles.', '呢本活頁簿嘅儲存格樣式太多喇。');
  wb.styles.push(style);
  return wb.styles.length - 1;
}
const edge = (e?: Edge) => (e ? `${e.style}/${e.color ?? ''}` : '');
const styleKey = (s: Style) => [JSON.stringify([s.fontName, s.fontSize]), s.numFmt, !!s.bold, !!s.italic, !!s.underline, s.color ?? '', s.fill ?? '', edge(s.border?.top), edge(s.border?.right), edge(s.border?.bottom), edge(s.border?.left), s.align ?? '', !!s.wrap, s.base ?? ''].join('|');
