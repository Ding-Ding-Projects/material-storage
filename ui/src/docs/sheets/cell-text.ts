// What cells say in words: as a person types them, as they go to the clipboard and come back; and where rows and columns
// lie on the screen. The grid is built on these.
import type { Editor } from './commands';
import { parseInput } from './typed';
import { isText, saysAll } from './written';
import { CellError, Range, Sheet, Workbook, extent, keyOf } from './model';
import { formatValue, fromSerial, isDateFormat, isPercentFormat, parseDate } from './format';

/** The most characters taken from the clipboard at once. */
export const PASTE = 5_000_000;

/** Clipboard text as rows of cells. A cell that holds a line break or a tab is written in quotes. */
export function parseTsv(text: string): string[][] {
  const quoted = /"((?:[^"]|"")*)"(?=\t|\n|$)/y, plain = /[^\t\n]*/y;
  const all = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  const rows: string[][] = [[]];
  for (let at = 0; ; at++) {
    quoted.lastIndex = plain.lastIndex = at;
    const q = all[at] === '"' ? quoted.exec(all) : null;
    rows[rows.length - 1].push(q ? q[1].replace(/""/g, '"') : plain.exec(all)![0]);
    at = q ? quoted.lastIndex : plain.lastIndex;
    if (at >= all.length) return rows;
    if (all[at] === '\n') rows.push([]);
  }
}
export const tsvCell = (s: string) => (/[\t\r\n]/.test(s) || s.startsWith('"') ? `"${s.replace(/"/g, '""')}"` : s);
export const lineEnds = (s: string) => s.replace(/\r\n?/g, '\n').replace(/\n$/, '');

/** Positions along one side: everything is the default size except the few lines listed. */
export class Axis {
  private odd: number[];
  private extra: number[];
  constructor(private base: number, lines: Map<number, { size?: number; hidden?: boolean }>, readonly count: number) {
    this.odd = [...lines.keys()].filter((i) => i < count && (lines.get(i)!.hidden || lines.get(i)!.size !== undefined)).sort((a, b) => a - b);
    this.extra = [0];
    for (const i of this.odd) {
      const line = lines.get(i)!;
      this.extra.push(this.extra[this.extra.length - 1] + (line.hidden ? 0 : line.size!) - base);
    }
  }
  /** Where line `i` starts. */
  start(i: number): number {
    let lo = 0, hi = this.odd.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (this.odd[mid] < i) lo = mid + 1; else hi = mid; }
    return i * this.base + this.extra[lo];
  }
  size(i: number) { return this.start(i + 1) - this.start(i); }
  get total() { return this.start(this.count); }
  /** The line under a position. */
  at(position: number): number {
    let lo = 0, hi = this.count - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.start(mid) <= position) lo = mid; else hi = mid - 1; }
    return lo;
  }
}

/** Whether typing this text back would make something else of it. Long text is only ever text. */
export const readAsOther = (text: string, date1904: boolean): boolean => {
  const t = text.trim();
  if (t.length > 64) return false;
  return /^(true|false|[-\d.,%]+|\d{4}-\d\d?-\d\d?(\D.*)?|\d\d?:\d\d(:\d\d(\.\d+)?)?)$/i.test(t) || parseInput(t, date1904).v !== t;
};

/** What is in a cell, as a person would type it. */
export const editable = (wb: Workbook, sheet: Sheet, r: number, c: number): string => {
  const cell = sheet.cells.get(keyOf(r, c));
  if (!cell) return '';
  if (cell.f !== undefined) return `=${cell.f}`;
  const fmt = wb.styles[cell.s]?.numFmt ?? 'General';
  // In a text file the signs and decimals belong to what is written, so they are there to be edited.
  if (isText(wb) && typeof cell.v === 'number' && fmt !== 'General' && saysAll(cell.v, fmt, wb.date1904)) return formatValue(cell.v, fmt, wb.date1904).text;
  // Text that would be read as something else when typed back gets the apostrophe that keeps it text.
  if (typeof cell.v === 'string') return /^['=\uff1d]/.test(cell.v) || (fmt !== '@' && readAsOther(cell.v, wb.date1904)) ? `'${cell.v}` : cell.v;
  if (typeof cell.v === 'number' && isDateFormat(fmt)) {
    // A value under one day is a time of day. Anything typing could not read back stays a number.
    const p = fromSerial(cell.v, wb.date1904);
    const ms = Math.round(cell.v * 86_400_000) % 1000;
    const fraction = ms ? `.${String(ms).padStart(3, '0')}` : '';
    if (p && cell.v < 1) return formatValue(cell.v, 'hh:mm:ss', wb.date1904).text + fraction;
    const text = p && formatValue(cell.v, cell.v % 1 ? 'yyyy-mm-dd h:mm:ss' : 'yyyy-mm-dd', wb.date1904).text + fraction;
    if (text && parseDate(text, wb.date1904)) return text;
  }
  if (typeof cell.v !== 'number') return formatValue(cell.v, 'General', wb.date1904).text;
  // The stored number to the 15 digits a spreadsheet keeps, not as the cell rounds it.
  const percent = isPercentFormat(fmt), full = Number((percent ? cell.v * 100 : cell.v).toPrecision(15));
  // Percents are typed as percents, so they are shown that way too.
  return `${/^-?\d{16}/.test(String(full)) ? full.toExponential() : full}${percent ? '%' : ''}`;
};

/**
 * What is typed for a number after parts of what it shows were replaced, or undefined when a part is not written in it:
 * a digit that was rounded, or a sign that only its look puts there. The digits that are not shown stay as they are.
 */
export function replaced(wb: Workbook, sheet: Sheet, r: number, c: number, shown: string, edits: { from: number; to: number; text: string }[]): string | undefined {
  const v = sheet.cells.get(keyOf(r, c))?.v;
  const put = (text: string, place: (i: number) => number) => {
    for (const e of [...edits].sort((x, y) => y.from - x.from)) text = text.slice(0, place(e.from)) + e.text + text.slice(place(e.to - 1) + 1);
    return text;
  };
  const same = (x: unknown, y: number) => typeof x === 'number' && Number(x.toPrecision(15)) === Number(y.toPrecision(15));
  // What is shown says all there is.
  if (typeof v !== 'number' || same(parseInput(shown, wb.date1904).v, v)) return put(shown, (i) => i);
  const full = editable(wb, sheet, r, c);
  if (full.startsWith(shown)) return put(full, (i) => i);
  const a = /^([^\d.]*)(\d[\d,]*(?:\.\d+)?|\.\d+)([^\d]*)$/.exec(shown), b = /^(-?)(\d+(?:\.\d+)?)(%?)$/.exec(full);
  if (!a || !b) return undefined;
  const digits = a[2].replace(/,/g, ''), places = digits.split('.')[1]?.length ?? 0;
  // A look may also show thousands, or another number altogether.
  if (Math.abs(Number(digits) - Number(b[2])) > .500001 * 10 ** -places) return undefined;
  const at = new Map<number, number>();
  if (b[1] && a[1].startsWith('-')) at.set(0, 0);
  if (b[3] && a[3] === '%') at.set(shown.length - 1, full.length - 1);
  for (let i = 0, n = 0; i < a[2].length; i++) {
    if (a[2][i] === ',') continue;
    if (b[2][n] !== a[2][i]) break;
    at.set(a[1].length + i, b[1].length + n++);
  }
  for (const e of edits) for (let i = e.from; i < e.to; i++) if (!at.has(i) && !(shown[i] === ',' && at.has(i - 1) && at.has(i + 1) && e.from < i && e.to > i + 1)) return undefined;
  return put(full, (i) => at.get(i)!);
}

/** The words of a selection as they go to other programs, without the lines that are not seen. */
export function words(editor: Editor, sheet: Sheet, g: Range, row: (r: number) => boolean, col: (c: number) => boolean): string[][] {
  const wb = editor.workbook, used = extent(sheet), lines: string[][] = [];
  for (let r = g.r1; r <= Math.min(g.r2, Math.max(g.r1, used.r)); r++) {
    if (!row(r)) continue;
    const line: string[] = [];
    for (let c = g.c1; c <= Math.min(g.c2, Math.max(g.c1, used.c)); c++) if (col(c)) {
      // A number shown in the plain format goes out in full, not as the cell rounds it.
      const cell = sheet.cells.get(keyOf(r, c));
      const plain = typeof cell?.v === 'number' && (wb.styles[cell.s]?.numFmt ?? 'General') === 'General';
      line.push(plain ? String(Number((cell!.v as number).toPrecision(15))) : editor.text(sheet, r, c));
    }
    lines.push(line);
  }
  return lines;
}
