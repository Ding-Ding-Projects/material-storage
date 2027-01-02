// What a formula works with: single values, areas of a sheet, and arrays. Errors are thrown, so
// every function passes them on without saying so.
import { CellError, Sheet, Value } from '../model';
import { plainNumber, parseDate } from '../format';

export class Area {
  constructor(readonly sheet: Sheet, readonly r1: number, readonly c1: number, readonly r2: number, readonly c2: number) {}
  get h() { return this.r2 - this.r1 + 1; }
  get w() { return this.c2 - this.c1 + 1; }
}
export type Matrix = Value[][];
export type Result = Value | Area | Matrix;

export interface Ctx {
  sheet: Sheet;
  r: number;
  c: number;
  date1904: boolean;
  now: number;
  /** The values of an area, cut to the part of the sheet that holds anything unless `whole`. */
  read(area: Area, whole?: boolean): Matrix;
  value(sheet: Sheet, r: number, c: number): Value;
  /** How many rows of a sheet hold anything. */
  rows(sheet: Sheet): number;
  sheetByName(name: string): Sheet | undefined;
  /** Where sums and counts are kept for the rest of the pass; absent when nothing may be. */
  memo?: Map<string, unknown>;
  /** Counts work, so a hostile formula cannot keep the device busy for ever. */
  spend(n: number): void;
}

export const MAX_ARRAY = 2_000_000;
export class TooMuchWork extends Error {}

export const fail = (code = '#VALUE!'): never => { throw new CellError(code); };
export const checkSize = (h: number, w: number) => { if (h * w > MAX_ARRAY) fail('#NUM!'); };

/** The one value of a result: an area gives the cell in the formula's own row or column. */
export function scalar(r: Result, x: Ctx): Value {
  if (r instanceof Area) {
    if (r.h === 1 && r.w === 1) return x.value(r.sheet, r.r1, r.c1);
    if (r.w === 1 && x.r >= r.r1 && x.r <= r.r2) return x.value(r.sheet, x.r, r.c1);
    if (r.h === 1 && x.c >= r.c1 && x.c <= r.c2) return x.value(r.sheet, r.r1, x.c);
    return fail();
  }
  return Array.isArray(r) ? (r[0]?.[0] ?? null) : r;
}

export const matrix = (r: Result, x: Ctx, whole = false): Matrix => (r instanceof Area ? x.read(r, whole) : Array.isArray(r) ? r : [[r]]);

export function toNumber(v: Value): number {
  if (typeof v === 'number') return v;
  if (v === null) return 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof CellError) throw v;
  const n = readNumber(v);
  return n === null ? fail() : n;
}
/** Text that is plainly a number, a percentage, an amount with thousands or a date. */
export function readNumber(text: string, date1904 = false): number | null {
  let t = text.trim();
  if (t.length > 64) return null;
  const percent = t.endsWith('%');
  if (percent) t = t.slice(0, -1).trim();
  t = t.replace(/^([+-]?)\$/, '$1');
  if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  if (/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t)) {
    const n = Number(t);
    return Number.isFinite(n) ? (percent ? n / 100 : n) : null;
  }
  return percent ? null : (parseDate(t, date1904)?.serial ?? null);
}

export function toText(v: Value): string {
  if (typeof v === 'string') return v;
  if (v === null) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (v instanceof CellError) throw v;
  return plainNumber(v);
}

export function toBool(v: Value): boolean {
  if (typeof v === 'string') {
    if (/^true$/i.test(v)) return true;
    if (/^false$/i.test(v)) return false;
    return fail();
  }
  return toNumber(v) !== 0;
}

const rank = (v: Value) => (typeof v === 'number' ? 1 : typeof v === 'string' ? 2 : 3);
/** The order spreadsheets compare in: numbers, then text without regard to case, then false, true. */
export function compare(a: Value, b: Value): number {
  if (a instanceof CellError) throw a;
  if (b instanceof CellError) throw b;
  if (a === null) a = typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0;
  if (b === null) b = typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0;
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  // Binary fractions sit a hair off what was typed: 0.1+0.2 equals 0.3 to the 15 digits kept.
  if (typeof a === 'number') return a === b ? 0 : Number(a.toPrecision(15)) - Number((b as number).toPrecision(15));
  if (typeof a === 'string') {
    const x = a.toLowerCase(), y = (b as string).toLowerCase();
    return x < y ? -1 : x > y ? 1 : 0;
  }
  return Number(a) - Number(b);
}

/** Work for handling a long text once; the cheap part of what a formula is counted for. */
export const textCost = (v: Value) => (typeof v === 'string' ? v.length >> 6 : 0);
export type Spend = (n: number) => void;

/**
 * A test of text against a pattern with * and ?. No pattern can take more than length times length
 * steps, and `spend` counts them, so long text cannot keep the device busy unnoticed.
 */
export function matcher(pattern: string, spend: Spend): (text: string) => boolean {
  const p: { c: string; lit: boolean }[] = [];
  for (let i = 0; i < pattern.length; i++) {
    if (pattern[i] === '~' && i + 1 < pattern.length) p.push({ c: pattern[++i].toLowerCase(), lit: true });
    else p.push({ c: pattern[i].toLowerCase(), lit: false });
  }
  return (text) => {
    // The text is copied once to lower its case, however early the pattern fails.
    spend(text.length >> 4);
    const s = text.toLowerCase();
    let i = 0, j = 0, star = -1, mark = 0, steps = 0;
    while (i < s.length) {
      if (++steps === 1024) { spend(steps); steps = 0; }
      if (j < p.length && !p[j].lit && p[j].c === '*') { star = j++; mark = i; }
      else if (j < p.length && (p[j].c === s[i] || (!p[j].lit && p[j].c === '?'))) { i++; j++; }
      else if (star >= 0) { j = star + 1; i = ++mark; }
      else break;
    }
    while (j < p.length && !p[j].lit && p[j].c === '*') j++;
    spend(steps);
    return i === s.length && j === p.length;
  };
}

/** The number a cell stands for to a criterion: its own, or the one its text spells, as "00123" does. */
export const numberIn = (v: Value): number | null => (typeof v === 'number' ? v : typeof v === 'string' ? readNumber(v) : null);

/** The test of COUNTIF and its relations: ">5", "<>x", "a*" or a plain value. */
export function criterion(want: Value, spend: Spend): (v: Value) => boolean {
  if (want instanceof CellError) return (v) => v instanceof CellError && v.code === want.code;
  const same = (v: Value, num: number) => { const n = numberIn(v); return n !== null && compare(n, num) === 0; };
  if (typeof want !== 'string') return (v) => (want === null ? v === 0 : typeof want === 'number' ? same(v, want) : v === want);
  const [, op, rest] = /^(<=|>=|<>|<|>|=)?([\s\S]*)$/.exec(want)!;
  const num = readNumber(rest);
  const bool = /^(true|false)$/i.test(rest) ? rest.toUpperCase() === 'TRUE' : null;
  const match = rest === '' || num !== null || bool !== null || (op && op !== '=' && op !== '<>') ? null : matcher(rest, spend);
  const equal = (v: Value): boolean => {
    if (rest === '') return v === null || v === '';
    if (num !== null) return same(v, num);
    if (bool !== null) return v === bool;
    return typeof v === 'string' && match!(v);
  };
  if (!op || op === '=') return equal;
  if (op === '<>') return (v) => !equal(v);
  const test = (d: number) => (op === '<' ? d < 0 : op === '>' ? d > 0 : op === '<=' ? d <= 0 : d >= 0);
  if (num !== null) return (v) => typeof v === 'number' && test(compare(v, num));
  return (v) => {
    if (typeof v !== 'string') return false;
    spend(textCost(v) + textCost(rest));
    return test(compare(v, rest));
  };
}
