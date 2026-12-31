// CSV and TSV. Every cell is kept exactly as written: only text that would be written back the same
// way becomes a number, so "007", "1.10" and long ids stay text.
import { parseCsv, writeCsv } from '../../../tools/convert/data';
import { Cell, CellError, LIMITS, MAX_COLS, MAX_ROWS, SheetError, Workbook, colOf, createWorkbook, keyOf, rowOf } from '../model';
import { formatValue } from '../format';
import { utf8 } from './package';

/** The width of every row as it was, so trailing empty cells come back. */
const WIDTHS = new WeakMap<Workbook, number[]>();

export function readDelimited(bytes: Uint8Array, format: 'csv' | 'tsv', name: string): Workbook {
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  let text: string;
  try {
    text = new TextDecoder(wide, { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes);
  }
  const bom = text.charCodeAt(0) === 0xfeff;
  if (bom) text = text.slice(1);
  const head = text.slice(0, text.search(/[\r\n]|$/));
  const sep = format === 'tsv' ? '\t' : head.includes(';') && !head.includes(',') ? ';' : ',';
  const eol = /\r\n|\n|\r/.exec(text)?.[0] ?? '\n';
  const rows = parseCsv(text, sep);
  if (rows.length > MAX_ROWS) throw new SheetError('This table has more rows than a sheet can hold.');
  const title = name.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '').replace(/[\[\]:*?\/\\']/g, ' ').slice(0, 31).trim();
  const wb = createWorkbook(format, [title || 'Sheet1']);
  wb.dirty = false;
  wb.csv = { sep, eol, bom, trailing: /[\r\n]$/.test(text) };
  const sheet = wb.sheets[0];
  sheet.dirty = false;
  let count = 0;
  rows.forEach((row, r) => {
    if (row.length > MAX_COLS) throw new SheetError('This table has more columns than a sheet can hold.');
    row.forEach((value, c) => {
      if (value === '') return;
      if (++count > LIMITS.cells) throw new SheetError('This table has more cells than can be opened.');
      const n = Number(value);
      sheet.cells.set(keyOf(r, c), { v: value.trim() === value && String(n) === value && Number.isFinite(n) ? n : value, s: 0 });
    });
  });
  WIDTHS.set(wb, rows.map((r) => r.length));
  return wb;
}

/** One sheet as text; formulas are written as their values. */
export function writeDelimited(wb: Workbook, format: 'csv' | 'tsv', index = 0): Uint8Array {
  const sheet = wb.sheets[index];
  const shape = wb.csv ?? { sep: ',', eol: '\r\n', bom: false, trailing: true };
  const sep = format === 'tsv' ? '\t' : shape.sep === '\t' ? ',' : shape.sep;
  const widths = WIDTHS.get(wb) ?? [];
  const rows: string[][] = widths.map((w) => new Array(w).fill(''));
  const cells = [...sheet.cells].filter(([, cell]: [number, Cell]) => cell.v !== null).sort((a, b) => a[0] - b[0]);
  for (const [key, cell] of cells) {
    const r = rowOf(key), c = colOf(key);
    while (rows.length <= r) rows.push([]);
    const row = rows[r];
    while (row.length < c) row.push('');
    const fmt = wb.styles[cell.s]?.numFmt ?? 'General';
    const v = cell.v;
    row[c] = typeof v === 'string' ? v : typeof v === 'number' && fmt === 'General' ? String(v) : v instanceof CellError ? v.code : formatValue(v, fmt, wb.date1904).text;
  }
  // Rows that were emptied or deleted leave no tail behind.
  while (rows.length && rows[rows.length - 1].every((x) => x === '') && rows.length > widths.length) rows.pop();
  const text = rows.map((r) => writeCsv([r], sep).slice(0, -1)).join(shape.eol) + (shape.trailing && rows.length ? shape.eol : '');
  return utf8((shape.bom ? '\ufeff' : '') + text);
}
