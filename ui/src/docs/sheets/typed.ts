// What typed text means. Everything a person types, pastes as words or puts in by replacing goes through here.
import { CellError, LIMITS, SheetError, Value } from './model';
import { broken, unclosed } from './formula/parse';
import { formatValue, parseDate } from './format';

/** `bare`: a number without a sign for money or percent, so that its cell may still say what it counts. */
export interface Typed { v: Value; f?: string; fmt?: string; bare?: boolean }

/** Wide letters, digits and signs as the plain ones they stand for. */
export const narrow = (text: string) => text.replace(/[\uff01-\uff5e]/g, (x) => String.fromCharCode(x.charCodeAt(0) - 0xfee0)).replace(/\u3000/g, ' ');
/** Whether typed text is a formula. One sign alone is a word. */
export const isFormula = (text: string) => text.length > 1 && /^[=\uff1d]/.test(text);
/**
 * The formula in typed text, without its first sign. What stands in quotes stays as it is, and so does a name that holds
 * other letters, such as that of a sheet or a defined name.
 */
function formulaOf(text: string): string {
  return text.slice(1).replace(/"(?:[^"]|"")*"?|\uff02([^\uff02]*)\uff02|'(?:[^']|'')*'?|[\p{L}\p{N}_.]+|[^]/gu, (all, words?: string) => {
    if (words !== undefined) return `"${words.replace(/"/g, '""')}"`;
    if (all.startsWith('"') || all.startsWith("'")) return all;
    const plain = narrow(all);
    return /^[\x00-\x7f]*$/.test(plain) ? plain : all;
  });
}

/** A number as people type it: a sign, "$" or "HK$", separators, a percent sign, or "($5)". */
// Spaces belong to the sign or mark before them, so no two parts of the pattern can share them.
const NUMBER = /^(?:(\()\s*)?(?:([+-])\s*)?(?:(HK\$|\$)\s*)?(?:([+-])\s*)?((?:(?:0|[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d*)(?:\.\d*)?)|\.\d+)([eE][+-]?\d+)?\s*(?:(%)\s*)?(\))?$/;
/** No number, date or time that is typed is longer than this; anything longer is text. */
const TYPED = 64;

function parseNumber(t: string): Typed | null {
  const m = NUMBER.exec(t);
  if (!m) return null;
  const [, open, before, money, after, digits, exp, percent, close] = m;
  const grouped = digits.includes(',');
  if (!!open !== !!close || (open && !money) || [before, after, open].filter(Boolean).length > 1 || (money && percent) || (exp && (money || grouped))) return null;
  // A long id would be rounded as a number, so it stays text.
  if (digits.replace(/[.,]/g, '').replace(/^0+/, '').length > 15) return null;
  const size = Number(digits.replace(/,/g, '') + (exp ?? ''));
  if (!Number.isFinite(size)) return null;
  const n = (open || before === '-' || after === '-' ? -size : size) / (percent ? 100 : 1);
  const places = /\.\d/.test(digits) ? '.00' : '';
  const fmt = money ? `${money === '$' ? '$' : '"HK$"'}#,##0${places}` : percent ? `0${places}%` : grouped ? `#,##0${places}` : undefined;
  return { v: n, fmt, bare: !money && !percent };
}

/** The number format with the signs, thousands and decimals a number is typed with; nothing when the plain one does. */
export function lookOf(text: string): string | undefined {
  const t = narrow(text).trim(), read = t.length > TYPED ? null : parseNumber(t);
  if (!read || String(read.v) === t || /e/i.test(t)) return undefined;
  const places = /\.(\d+)/.exec(t)?.[1].length ?? 0;
  const fmt = `${t.includes('HK$') ? '"HK$"' : t.includes('$') ? '$' : ''}${/(^|\D)\./.test(t) ? '#' : t.includes(',') ? '#,##0' : '0'}${places ? `.${'0'.repeat(places)}` : ''}${t.endsWith('%') ? '%' : ''}`;
  return fmt === '0' ? undefined : fmt;
}
/**
 * The number format that shows a number to the letter the way it is written, as 0.00 does for 12.50; nothing when it
 * needs none or there is none. So a text file can hold numbers that count, and every digit of them comes back.
 */
export function lasting(text: string): string | undefined {
  const fmt = lookOf(text), v = fmt && parseNumber(text)?.v;
  return typeof v === 'number' && formatValue(v, fmt!, false).text === text ? fmt : undefined;
}
/** Whether words look like a number, as "007", " 12" and "12,50" do, though they are not one and do not count. */
export const numberlike = (text: string) => text.length <= TYPED && /^[\s($+-]*(?:HK\$)?[\d.,\s]*[%)\s]*$/.test(text) && /\d/.test(text);

/** Refuses typed text that is a formula with something missing, so that the typing goes on. */
export function checkFormula(text: string) {
  if (isFormula(text) && broken(formulaOf(text))) throw new SheetError('This formula is not finished. Look at its brackets and quotes, or begin with \' to write words.', "呢條公式未完整。睇下啲括號同引號，或者開頭加 ' 當文字。");
}
/** A formula with the round brackets put in that are missing at its end, as in =SUM(A1,A2. Other text comes back as it is. */
export function closed(text: string): string {
  const n = isFormula(text) ? unclosed(formulaOf(text)) : 0, whole = text.trimEnd() + ')'.repeat(n);
  return n && !broken(formulaOf(whole)) ? whole : text;
}

/**
 * What typed text means: a formula, a number, TRUE or FALSE, a date, or text. "007" stays text. The wide letters of
 * Chinese and Japanese input methods count as the plain ones, except in text, which stays as it was typed.
 */
export function parseInput(text: string, date1904: boolean): Typed {
  if (text.length > LIMITS.text) throw new SheetError('A cell can hold at most 32,767 characters.', '一格最多放得 32,767 個字元。');
  if (text === '') return { v: null };
  if (text.startsWith("'")) return { v: text.slice(1) };
  if (isFormula(text)) {
    if (text.length > LIMITS.formula) throw new SheetError('This formula is too long.', '呢條公式太長喇。');
    // Shown until the engine works it out, and kept if it cannot.
    return { v: new CellError('#NAME?'), f: formulaOf(text) };
  }
  const t = narrow(text).trim();
  if (t.length > TYPED) return { v: text };
  if (/^(true|false)$/i.test(t)) return { v: t.toUpperCase() === 'TRUE' };
  const number = parseNumber(t);
  if (number) return number;
  const time = /^([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d(?:\.\d+)?))?$/.exec(t);
  if (time) return { v: (Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3] ?? 0)) / 86_400, fmt: time[3] === undefined ? 'h:mm' : 'h:mm:ss' };
  const date = parseDate(t, date1904);
  if (date) return { v: date.serial, fmt: date.time ? 'yyyy-mm-dd h:mm' : 'yyyy-mm-dd' };
  return { v: text };
}
