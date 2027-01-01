// CSV and TSV. Every cell is kept exactly as written: only text that would be written back the same way becomes a
// number. "12.50" is one that shows two decimals, and so counts in sums; "007" and long ids stay text.
import { parseCsv, writeCsv } from '../../../tools/convert/data';
import { Cell, CellError, LIMITS, MAX_COLS, MAX_ROWS, Sheet, SheetError, Workbook, colOf, createWorkbook, keyOf, rowOf, styleIndex } from '../model';
import { formatValue, isDateFormat, plainNumber } from '../format';
import { Written, decode, encode } from './encoding';
import { goneFrom, near } from '../lines';
import { Steps } from '../steps';
import { lasting, parseInput } from '../typed';
import { saysAll } from '../written';

/** A row now: how many cells it has, and which row of the file it was; -1 for a new one. */
interface Row { w: number; i: number }
/** The width of every row as it was, so trailing empty cells come back. */
const WIDTHS = new WeakMap<Workbook, number[]>();
/** The text of a file that quotes more than it has to, or ends its lines in several ways, and where each row lies in it. */
interface Kept { text: string; at: number[]; end: number[]; all: boolean }
const KEPT = new WeakMap<Workbook, Kept>();
const WRITTEN = new WeakMap<Workbook, Written>();

export function* readDelimited(bytes: Uint8Array, format: 'csv' | 'tsv', name: string): Steps<Workbook> {
  const read = decode(bytes);
  let { text } = read;
  const bom = text.charCodeAt(0) === 0xfeff;
  if (bom) text = text.slice(1);
  const head = text.slice(0, text.search(/[\r\n]|$/));
  const sep = format === 'tsv' ? '\t' : head.includes(';') && !head.includes(',') ? ';' : ',';
  const eol = /\r\n|\n|\r/.exec(text)?.[0] ?? '\n';
  let rows: string[][];
  const at = [0], end: number[] = [];
  try {
    rows = parseCsv(text, sep, Infinity, (to, next) => { end.push(to); at.push(next); });
  } catch {
    throw new SheetError('This table is broken: a quoted cell never ends.', '呢個表格壞咗：有個加咗引號嘅格冇收尾。');
  }
  if (rows.length > MAX_ROWS) throw new SheetError('This table has more rows than a sheet can hold.', '呢個表格嘅行數多過一張工作表裝得落。');
  const title = name.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '').replace(/[\[\]:*?\/\\']/g, ' ').slice(0, 31).trim();
  const wb = createWorkbook(format, [title || 'Sheet1']);
  wb.dirty = false;
  wb.csv = { sep, eol, bom, trailing: /[\r\n]$/.test(text), encoding: read.encoding };
  if (read.written) WRITTEN.set(wb, read.written);
  const sheet = wb.sheets[0];
  sheet.dirty = false;
  let count = 0;
  const looks = new Map<string, number>();
  const cellOf = (value: string): Cell => {
    const n = Number(value);
    if (value.trim() === value && String(n) === value && Number.isFinite(n)) return { v: n, s: 0 };
    // Where semicolons part the cells, a comma may well stand before the decimals.
    const fmt = sep === ';' && value.includes(',') ? undefined : lasting(value), v = fmt && parseInput(value, false).v;
    if (!fmt || typeof v !== 'number' || written(v, false, fmt, false) !== value) return { v: value, s: 0 };
    let s = looks.get(fmt);
    if (s === undefined) looks.set(fmt, (s = styleIndex(wb, { numFmt: fmt })));
    return { v, s };
  };
  for (const [r, row] of rows.entries()) {
    if (r % 64 === 63) yield;
    if (row.length > MAX_COLS) throw new SheetError('This table has more columns than a sheet can hold.', '呢個表格嘅欄數多過一張工作表裝得落。');
    row.forEach((value, c) => {
      if (value === '') return;
      if (++count > LIMITS.cells) throw new SheetError('This table has more cells than can be opened.', '呢個表格嘅儲存格太多，開唔到。');
      sheet.cells.set(keyOf(r, c), cellOf(value));
    });
  }
  WIDTHS.set(wb, rows.map((r) => r.length));
  // Most files quote only what needs it and end every line alike, and come out the same without their old text.
  const rest = eol === '\n' ? /\r/ : eol === '\r' ? /\n/ : /\r(?!\n)|(?<!\r)\n/;
  if (text.includes('"') || rest.test(text)) KEPT.set(wb, { text, at, end, all: rows.length > 0 && rows.every((row, r) => row.length < 2 && !row[0] || cellsOf(text.slice(at[r], end[r]), sep).every((x) => x.quoted)) });
  return wb;
}

/** The cells of one row as they are written, and which of them stand in quotes. */
function cellsOf(row: string, sep: string): { v: string; quoted: boolean }[] {
  const out: { v: string; quoted: boolean }[] = [];
  let v = '', quoted = false, open = false;
  for (let i = 0; i < row.length; i++) {
    const c = row[i];
    if (open) { if (c !== '"') v += c; else if (row[i + 1] === '"') { v += '"'; i++; } else open = false; }
    else if (c === '"' && v === '') open = quoted = true;
    else if (c === sep) { out.push({ v, quoted }); v = ''; quoted = false; }
    else v += c;
  }
  out.push({ v, quoted });
  return out;
}

/** Which column of the file each column now was; undefined for a new one. Nothing when none was moved. */
function columnsBefore(widths: number[], shifts: Sheet['shifts']): (number | undefined)[] | undefined {
  const moved = shifts.filter((s) => s.axis === 'c');
  if (!moved.length) return undefined;
  let out: (number | undefined)[] = Array.from({ length: widths.reduce((n, w) => Math.max(n, w), 0) }, (_, i) => i);
  for (const s of moved) out = s.n < 0 ? out.filter((_, i) => !goneFrom(s, i)) : s.at < out.length ? [...out.slice(0, s.at), ...new Array<undefined>(s.n).fill(undefined), ...out.slice(s.at)] : out;
  return out;
}

/** The rows after rows and columns were put in or taken out since the file was opened. */
function movedRows(widths: number[], shifts: Sheet['shifts']): Row[] {
  let out = widths.map((w, i): Row => ({ w, i }));
  for (const s of shifts) {
    const { axis, at, n } = s;
    if (axis === 'c') { for (const row of out) if (at < row.w) row.w = near(s, row.w); }
    else if (at < out.length) {
      if (n < 0) out = out.filter((_, i) => !goneFrom(s, i));
      else {
        // A new row is as wide as the one it pushes down.
        const width = out[at].w;
        const rest = out.splice(at);
        for (let i = 0; i < n && out.length < MAX_ROWS; i++) out.push({ w: width, i: -1 });
        for (const row of rest) out.push(row);
      }
    }
  }
  return out;
}

/**
 * A number as a text file keeps it: as shown when nothing is lost by that, and in full when it is.
 * A number that was read or typed keeps every digit; a formula's result has the 15 that are shown.
 */
function written(v: number, worked: boolean, fmt: string, date1904: boolean): string {
  const full = worked ? plainNumber(v) : String(v);
  if (fmt === 'General') return full;
  // Money, percentages and thousands are kept when typing them again would give the same number.
  return isDateFormat(fmt) || saysAll(v, fmt, date1904) ? formatValue(v, fmt, date1904).text : full;
}

/** One sheet as text; formulas are written as their values. */
export function writeDelimited(wb: Workbook, format: 'csv' | 'tsv', index = 0): Uint8Array {
  const sheet = wb.sheets[index];
  const shape = wb.csv ?? { sep: ',', eol: '\r\n', bom: false, trailing: true };
  const sep = format === 'tsv' ? '\t' : shape.sep === '\t' ? ',' : shape.sep;
  const old = WIDTHS.get(wb) ?? [], from = movedRows(old, sheet.shifts);
  const rows: string[][] = from.map((x) => new Array(x.w).fill(''));
  const cells = [...sheet.cells].filter(([, cell]: [number, Cell]) => cell.v !== null).sort((a, b) => a[0] - b[0]);
  for (const [key, cell] of cells) {
    const r = rowOf(key), c = colOf(key);
    while (rows.length <= r) rows.push([]);
    const row = rows[r];
    while (row.length < c) row.push('');
    const fmt = wb.styles[cell.s]?.numFmt ?? 'General';
    const v = cell.v;
    row[c] = typeof v === 'string' ? v : v instanceof CellError ? v.code : typeof v === 'number' ? written(v, cell.f !== undefined, fmt, wb.date1904) : formatValue(v, fmt, wb.date1904).text;
  }
  // Rows that were emptied or deleted leave no tail behind.
  while (rows.length && rows[rows.length - 1].every((x) => x === '') && rows.length > from.length) rows.pop();
  // Nothing left in any record is an empty file, not a run of blank lines.
  if (sheet.shifts.length && rows.every((r) => !r.length)) rows.length = 0;
  const kept = sep === shape.sep && index === 0 ? KEPT.get(wb) : undefined, before = kept && columnsBefore(old, sheet.shifts);
  // A row nobody changed is written as it was. In one that is changed every cell keeps its quotes, and what is new in a
  // file that quotes everything is quoted too.
  const line = (row: string[], r: number): string => {
    const i = from[r]?.i ?? -1;
    if (!kept) return writeCsv([row], sep).slice(0, -1);
    const raw = i < 0 ? '' : kept.text.slice(kept.at[i], kept.end[i]), was = i < 0 ? [] : cellsOf(raw, sep);
    if (i >= 0 && !before && was.length === row.length && was.every((x, c) => x.v === row[c])) return raw;
    return row.map((v, c) => { const o = before ? before[c] : c, q = o === undefined ? undefined : was[o]?.quoted; return q ?? kept.all ? `"${v.replace(/"/g, '""')}"` : writeCsv([[v]], sep).slice(0, -1); }).join(sep);
  };
  const last = rows.length - 1;
  const text = rows.map((row, r) => { const i = kept && from[r] ? from[r].i : -1; return line(row, r) + (r < last || shape.trailing ? (i >= 0 && kept!.text.slice(kept!.end[i], kept!.at[i + 1])) || shape.eol : ''); }).join('');
  return encode((shape.bom ? '\ufeff' : '') + text, shape.encoding ?? 'utf-8', WRITTEN.get(wb));
}
