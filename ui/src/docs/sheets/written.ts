// How numbers are written out with nothing lost. A text file holds only what its cells say, so what a cell of one shows
// has to be what is written to the file; and a sum has to show more than the first cell it was made of happens to show.
import { formatValue, isDateFormat, plainNumber } from './format';
import type { Workbook } from './model';
import { lookOf, parseInput } from './typed';

/** Whether this is a file of plain text, where the look of a number is only the way it is written. */
export const isText = (wb: Workbook) => wb.format === 'csv' || wb.format === 'tsv';

/** Whether what this format shows for a number says all of it: typed again, it would be the same number. */
export function saysAll(v: number, fmt: string, date1904: boolean): boolean {
  const shown = formatValue(v, fmt, date1904).text, n = Number(shown), back = Number.isNaN(n) ? parseInput(shown, date1904).v : n;
  if (typeof back !== 'number') return false;
  // Days and times are told apart to the thousandth of a second, numbers by the 15 digits a spreadsheet keeps.
  return back === v || (isDateFormat(fmt) ? Math.abs(back - v) < 5e-9 : plainNumber(back) === plainNumber(v));
}

/** Money, percents, thousands and decimals: every format that the way a number is typed can ask for. */
const SHAPE = /^("[^"]*"|\$)?(#,##0|0|#)(?:\.(0+))?(%)?$/;
/** This format with as many decimals as the number needs, or the plain one when there is none that shows all of it. */
export function inFull(v: number, fmt: string, date1904: boolean): string {
  if (fmt === 'General' || saysAll(v, fmt, date1904)) return fmt;
  if (isDateFormat(fmt)) { const exact = `${fmt}:ss`; return /h:mm$/.test(fmt) && saysAll(v, exact, date1904) ? exact : fmt; }
  const m = SHAPE.exec(fmt);
  if (m) for (let n = Math.max(m[1] ? 2 : 1, (m[3]?.length ?? 0) + 1); n <= 20; n++) {
    const wider = `${m[1] ?? ''}${m[2]}.${'0'.repeat(n)}${m[4] ?? ''}`;
    if (saysAll(v, wider, date1904)) return wider;
  }
  return 'General';
}

/**
 * The format for a number that was typed into a text file, whatever its cell held before. Nothing when it is a time with
 * parts of a second, which no format shows: then the words themselves are what is kept.
 */
export function typedLook(text: string, v: number, fmt: string | undefined, date1904: boolean): string | undefined {
  if (!fmt || !isDateFormat(fmt)) return inFull(v, lookOf(text) ?? 'General', date1904);
  const look = inFull(v, /(^|[ T])0\d:/.test(text.trim()) ? fmt.replace(/h:mm/, 'hh:mm') : fmt, date1904);
  return saysAll(v, look, date1904) ? look : undefined;
}

/** What a format says of a number above nought, without its colours and the room it leaves, so that two can be compared. */
const bare = (fmt: string) => (fmt === 'General' ? '0' : fmt.split(';')[0].replace(/\[\$([^\]-]*)[^\]]*\]/g, '"$1"').replace(/\[[^\]]*\]|[_*]./g, '').replace(/"\$"/g, '$').trim());

/** What is made of several numbers, such as their sum, in the look they share and with every decimal it has. */
export function madeOf(n: number, formats: Set<string>, text: boolean): string {
  const [first = 'General'] = formats;
  // One look that a person gave to all of them is the look they want. In a text file nobody can give any.
  if (formats.size < 2 && !text) return formatValue(n, isDateFormat(first) ? 'General' : first, false).text;
  const shapes = [...formats].map((f) => SHAPE.exec(bare(f))), one = shapes[0];
  const alike = !!one && shapes.every((m) => m && m[1] === one[1] && m[4] === one[4]);
  const sign = alike ? one[1] ?? '' : '', end = alike ? one[4] ?? '' : '', places = sign ? Math.max(...shapes.map((m) => m![3]?.length ?? 0)) : 0;
  const fmt = `${sign}${shapes.some((m) => m?.[2] === '#,##0') ? '#,##0' : '0'}${places ? `.${'0'.repeat(places)}` : ''}${end}`;
  return formatValue(n, inFull(n, fmt, false), false).text;
}
