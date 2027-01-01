// CSV and TSV. Every cell is kept exactly as written: only text that would be written back the same
// way becomes a number, so "007", "1.10" and long ids stay text.
import { parseCsv, writeCsv } from '../../../tools/convert/data';
import { Cell, CellError, LIMITS, MAX_COLS, MAX_ROWS, Sheet, SheetError, Workbook, colOf, createWorkbook, keyOf, rowOf } from '../model';
import { formatValue, isDateFormat, plainNumber } from '../format';
import { Written, decode, encode } from './encoding';
import { parseInput } from '../commands';

/** The width of every row as it was, so trailing empty cells come back. */
const WIDTHS = new WeakMap<Workbook, number[]>();
const WRITTEN = new WeakMap<Workbook, Written>();

export function readDelimited(bytes: Uint8Array, format: 'csv' | 'tsv', name: string): Workbook {
  const read = decode(bytes);
  let { text } = read;
  const bom = text.charCodeAt(0) === 0xfeff;
  if (bom) text = text.slice(1);
  const head = text.slice(0, text.search(/[\r\n]|$/));
  const sep = format === 'tsv' ? '\t' : head.includes(';') && !head.includes(',') ? ';' : ',';
  const eol = /\r\n|\n|\r/.exec(text)?.[0] ?? '\n';
  let rows: string[][];
  try {
    rows = parseCsv(text, sep);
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
  rows.forEach((row, r) => {
    if (row.length > MAX_COLS) throw new SheetError('This table has more columns than a sheet can hold.', '呢個表格嘅欄數多過一張工作表裝得落。');
    row.forEach((value, c) => {
      if (value === '') return;
      if (++count > LIMITS.cells) throw new SheetError('This table has more cells than can be opened.', '呢個表格嘅儲存格太多，開唔到。');
      const n = Number(value);
      sheet.cells.set(keyOf(r, c), { v: value.trim() === value && String(n) === value && Number.isFinite(n) ? n : value, s: 0 });
    });
  });
  WIDTHS.set(wb, rows.map((r) => r.length));
  return wb;
}

/** The widths after rows and columns were put in or taken out since the file was opened. */
function movedWidths(widths: number[], shifts: Sheet['shifts']): number[] {
  const out = [...widths];
  for (const { axis, at, n } of shifts) {
    if (axis === 'c') { for (let i = 0; i < out.length; i++) if (at < out[i]) out[i] = n > 0 ? out[i] + n : out[i] - Math.min(-n, out[i] - at); }
    else if (at < out.length) {
      if (n < 0) out.splice(at, -n);
      else {
        // A new row is as wide as the one it pushes down.
        const width = out[at];
        const rest = out.splice(at);
        for (let i = 0; i < n && out.length < MAX_ROWS; i++) out.push(width);
        for (const w of rest) out.push(w);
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
  const shown = formatValue(v, fmt, date1904).text;
  if (isDateFormat(fmt)) return shown;
  // Money, percentages and thousands are kept when typing them again would give the same number.
  const back = Number.isNaN(Number(shown)) ? parseInput(shown, date1904).v : Number(shown);
  return typeof back === 'number' && (back === v || (worked && plainNumber(back) === full)) ? shown : full;
}

/** One sheet as text; formulas are written as their values. */

export function writeDelimited(wb: Workbook, format: 'csv' | 'tsv', index = 0): Uint8Array {
  const sheet = wb.sheets[index];
  const shape = wb.csv ?? { sep: ',', eol: '\r\n', bom: false, trailing: true };
  const sep = format === 'tsv' ? '\t' : shape.sep === '\t' ? ',' : shape.sep;
  const widths = movedWidths(WIDTHS.get(wb) ?? [], sheet.shifts);
  const rows: string[][] = widths.map((w) => new Array(w).fill(''));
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
  while (rows.length && rows[rows.length - 1].every((x) => x === '') && rows.length > widths.length) rows.pop();
  // Nothing left in any record is an empty file, not a run of blank lines.
  if (sheet.shifts.length && rows.every((r) => !r.length)) rows.length = 0;
  const text = rows.map((r) => writeCsv([r], sep).slice(0, -1)).join(shape.eol) + (shape.trailing && rows.length ? shape.eol : '');
  return encode((shape.bom ? '\ufeff' : '') + text, shape.encoding ?? 'utf-8', WRITTEN.get(wb));
}
