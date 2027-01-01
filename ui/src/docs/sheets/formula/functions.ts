// Mathematics, statistics, logic, information and lookup functions.
import { CellError, MAX_COLS, MAX_ROWS, Value, colName } from '../model';
import { Area, Ctx, Matrix, Result, checkSize, compare, criterion, fail, matrix, matcher, numberIn, readNumber, scalar, textCost, toBool, toNumber, toText, Spend } from './values';
import { parse } from './parse';
import { quoteSheet } from './tokens';

/** An argument, worked out only when the function asks for it. */
export type Arg = (() => Result) & { empty?: boolean };
export type Fn = (a: Arg[], x: Ctx) => Result;

export const FUNCTIONS: Record<string, Fn> = Object.create(null);
export function define(names: string, min: number, max: number, fn: Fn) {
  const checked: Fn = (a, x) => (a.length < min || a.length > max ? fail('#VALUE!') : fn(a, x));
  for (const n of names.split(' ')) FUNCTIONS[n] = checked;
}
const MANY = 255;

export const val = (a: Arg, x: Ctx) => scalar(a(), x);
export const num = (a: Arg, x: Ctx) => toNumber(val(a, x));
export const int = (a: Arg, x: Ctx) => Math.trunc(num(a, x));
export const str = (a: Arg, x: Ctx) => toText(val(a, x));
export const opt = (a: Arg | undefined, x: Ctx, other: number) => (a && !a.empty ? num(a, x) : other);
export const finite = (n: number) => (Number.isFinite(n) ? n : fail('#NUM!'));

/** Each value of the arguments, saying whether it came out of the sheet or was written in the formula. */
export function each(a: Arg[], x: Ctx, visit: (v: Value, fromCell: boolean) => void) {
  for (const arg of a) {
    const r = arg();
    if (r instanceof Area || Array.isArray(r)) for (const row of matrix(r, x)) for (const v of row) visit(v, true);
    else visit(r, false);
  }
}
/** The numbers as SUM takes them: text and TRUE in cells are passed over, written ones are counted. */
export function numbers(a: Arg[], x: Ctx): number[] {
  const out: number[] = [];
  each(a, x, (v, cell) => {
    if (v instanceof CellError) throw v;
    if (typeof v === 'number') out.push(v);
    else if (!cell && v !== null) out.push(toNumber(v));
  });
  return out;
}
/** As AVERAGEA takes them: text in cells counts as 0, TRUE as 1. */
function allValues(a: Arg[], x: Ctx): number[] {
  const out: number[] = [];
  each(a, x, (v, cell) => { if (v !== null) out.push(cell && typeof v === 'string' ? 0 : toNumber(v)); });
  return out;
}

const sum = (l: number[]) => l.reduce((s, n) => s + n, 0);
const mean = (l: number[]) => (l.length ? sum(l) / l.length : fail('#DIV/0!'));
const least = (l: number[]) => l.reduce((m, n) => (n < m ? n : m), l.length ? Infinity : 0);
const most = (l: number[]) => l.reduce((m, n) => (n > m ? n : m), l.length ? -Infinity : 0);
const sorted = (l: number[]) => [...l].sort((p, q) => p - q);
function median(l: number[]) {
  const s = sorted(l), m = s.length >> 1;
  return !s.length ? fail('#NUM!') : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function variance(l: number[], sample: boolean) {
  const n = l.length - (sample ? 1 : 0);
  if (n < 1) return fail('#DIV/0!');
  const m = mean(l);
  return sum(l.map((v) => (v - m) ** 2)) / n;
}
function mode(l: number[]) {
  const count = new Map<number, number>();
  let best = 0, at = 0;
  for (const v of l) count.set(v, (count.get(v) ?? 0) + 1);
  for (const [v, n] of count) if (n > best && n > 1) { best = n; at = v; }
  return best ? at : fail('#N/A');
}
function percentile(l: number[], p: number) {
  const s = sorted(l);
  if (!s.length || p < 0 || p > 1) return fail('#NUM!');
  const h = (s.length - 1) * p, i = Math.floor(h);
  return i + 1 < s.length ? s[i] + (h - i) * (s[i + 1] - s[i]) : s[i];
}
const gcd = (p: number, q: number): number => { while (q) [p, q] = [q, p % q]; return p; };
function whole(a: Arg[], x: Ctx) {
  const l = numbers(a, x).map(Math.trunc);
  return l.some((n) => n < 0 || n > 2 ** 53) ? fail('#NUM!') : l;
}
function factorial(n: number) {
  if (n < 0 || n > 170) return fail('#NUM!');
  let f = 1;
  for (let i = 2; i <= n; i++) f *= i;
  return f;
}

/** Rounds at a decimal place; `how` rounds the size of the number, so both signs go the same way. */
export function roundAt(n: number, places: number, how: (v: number) => number) {
  const f = 10 ** Math.max(-308, Math.min(308, Math.trunc(places)));
  const scaled = Math.abs(n) * f;
  // Binary fractions sit a hair off what was typed; 15 digits is what spreadsheets keep.
  return Number.isFinite(scaled) ? (Math.sign(n) * how(Number(scaled.toPrecision(15)))) / f : n;
}

const math = (names: string, f: (n: number) => number) => define(names, 1, 1, (a, x) => finite(f(num(a[0], x))));
math('ABS', Math.abs); math('SIGN', Math.sign); math('INT', Math.floor); math('SQRT', Math.sqrt); math('EXP', Math.exp);
math('LN', (n) => (n > 0 ? Math.log(n) : NaN)); math('LOG10', (n) => (n > 0 ? Math.log10(n) : NaN));
math('SIN', Math.sin); math('COS', Math.cos); math('TAN', Math.tan); math('ASIN', Math.asin); math('ACOS', Math.acos); math('ATAN', Math.atan);
math('SINH', Math.sinh); math('COSH', Math.cosh); math('TANH', Math.tanh);
math('DEGREES', (n) => (n * 180) / Math.PI); math('RADIANS', (n) => (n * Math.PI) / 180);
math('SQRTPI', (n) => Math.sqrt(n * Math.PI));
math('EVEN', (n) => Math.sign(n) * Math.ceil(Math.abs(n) / 2) * 2);
math('ODD', (n) => (n < 0 ? -1 : 1) * (Math.ceil((Math.abs(n) + 1) / 2) * 2 - 1));
define('PI', 0, 0, () => Math.PI);
define('RAND', 0, 0, () => Math.random());
define('RANDBETWEEN', 2, 2, (a, x) => { const lo = Math.ceil(num(a[0], x)), hi = Math.floor(num(a[1], x)); return hi < lo ? fail('#NUM!') : lo + Math.floor(Math.random() * (hi - lo + 1)); });
define('ATAN2', 2, 2, (a, x) => { const p = num(a[0], x), q = num(a[1], x); return p || q ? Math.atan2(q, p) : fail('#DIV/0!'); });
define('POWER', 2, 2, (a, x) => finite(num(a[0], x) ** num(a[1], x)));
define('LOG', 1, 2, (a, x) => { const n = num(a[0], x), b = opt(a[1], x, 10); return n > 0 && b > 0 ? finite(Math.log(n) / Math.log(b)) : fail('#NUM!'); });
define('MOD', 2, 2, (a, x) => { const n = num(a[0], x), d = num(a[1], x); return d ? n - d * Math.floor(n / d) : fail('#DIV/0!'); });
define('QUOTIENT', 2, 2, (a, x) => { const n = num(a[0], x), d = num(a[1], x); return d ? Math.trunc(n / d) : fail('#DIV/0!'); });
define('TRUNC', 1, 2, (a, x) => roundAt(num(a[0], x), opt(a[1], x, 0), Math.floor));
define('ROUND', 2, 2, (a, x) => roundAt(num(a[0], x), num(a[1], x), Math.round));
define('ROUNDUP', 2, 2, (a, x) => roundAt(num(a[0], x), num(a[1], x), Math.ceil));
define('ROUNDDOWN', 2, 2, (a, x) => roundAt(num(a[0], x), num(a[1], x), Math.floor));
// CEILING and FLOOR as Excel has them: the significance keeps its sign, and the two signs decide
// which way a negative number goes.
const legacy = (name: string, how: (v: number) => number, byNought: 'nought' | 'error') =>
  define(name, 1, 2, (a, x) => {
    const n = num(a[0], x), s = opt(a[1], x, n < 0 ? -1 : 1);
    if (!n) return 0;
    if (!s) return byNought === 'nought' ? 0 : fail('#DIV/0!');
    return n > 0 && s < 0 ? fail('#NUM!') : how(Number((n / s).toPrecision(15))) * s;
  });
legacy('CEILING', Math.ceil, 'nought');
legacy('FLOOR', Math.floor, 'error');
// The newer ones ignore the sign of the significance. CEILING.MATH and FLOOR.MATH have a third
// argument that turns a negative number the other way.
const multiple = (names: string, how: (v: number) => number, other: ((v: number) => number) | null) =>
  define(names, 1, other ? 3 : 2, (a, x) => {
    const n = num(a[0], x), s = Math.abs(opt(a[1], x, 1));
    if (!s) return 0;
    const turned = other && n < 0 && opt(a[2], x, 0) !== 0;
    return (turned ? other : how)(Number((n / s).toPrecision(15))) * s;
  });
multiple('CEILING.MATH', Math.ceil, Math.floor);
multiple('FLOOR.MATH', Math.floor, Math.ceil);
multiple('CEILING.PRECISE ISO.CEILING', Math.ceil, null);
multiple('FLOOR.PRECISE', Math.floor, null);
define('MROUND', 2, 2, (a, x) => { const n = num(a[0], x), s = num(a[1], x); return !s ? 0 : n * s < 0 ? fail('#NUM!') : Math.round(Number((n / s).toPrecision(15))) * s; });
define('FACT', 1, 1, (a, x) => factorial(int(a[0], x)));
define('COMBIN', 2, 2, (a, x) => { const n = int(a[0], x), k = int(a[1], x); if (k < 0 || n < k || n > 1e6) return fail('#NUM!'); let r = 1; for (let i = 1; i <= Math.min(k, n - k); i++) r = finite((r * (n - i + 1)) / i); return Math.round(r); });
define('PERMUT', 2, 2, (a, x) => { const n = int(a[0], x), k = int(a[1], x); if (k < 0 || n < k || k > 1e6) return fail('#NUM!'); let r = 1; for (let i = 0; i < k; i++) r = finite(r * (n - i)); return r; });
define('GCD', 1, MANY, (a, x) => whole(a, x).reduce(gcd, 0));
define('LCM', 1, MANY, (a, x) => finite(whole(a, x).reduce((p, q) => (p && q ? (p / gcd(p, q)) * q : 0), 1)));

const over = (names: string, f: (l: number[]) => number, take = numbers) => define(names, 1, MANY, (a, x) => finite(f(take(a, x))));
/** Running totals ask for longer and longer sums of one column, so how far each got is kept. */
function columnSum(g: Area, x: Ctx): number {
  const key = `sum ${g.sheet.id} ${g.c1} ${g.r1}`;
  let held = x.memo!.get(key) as { sums: number[]; error?: CellError } | undefined;
  if (!held) x.memo!.set(key, (held = { sums: [] }));
  const { sums } = held;
  while (!held.error && sums.length < g.h) {
    const r = g.r1 + sums.length;
    x.spend(1);
    const v = x.value(g.sheet, r, g.c1);
    if (v instanceof CellError) held.error = v;
    else sums.push((sums.length ? sums[sums.length - 1] : 0) + (typeof v === 'number' ? v : 0));
  }
  if (held.error && sums.length < g.h) throw held.error;
  return sums[g.h - 1];
}
define('SUM', 1, MANY, (a, x) => {
  const first = a[0]();
  // A short sum costs less to add up than to keep.
  if (a.length === 1 && x.memo && first instanceof Area && first.w === 1 && first.h > 32 && first.h <= x.rows(first.sheet)) return finite(columnSum(first, x));
  let rest = false;
  return finite(sum(numbers([() => (rest ? a[0]() : ((rest = true), first)), ...a.slice(1)], x)));
});
over('PRODUCT', (l) => (l.length ? l.reduce((p, n) => p * n, 1) : 0)); over('SUMSQ', (l) => sum(l.map((n) => n * n)));
over('AVERAGE', mean); over('MIN', least); over('MAX', most); over('MEDIAN', median); over('MODE MODE.SNGL', mode);
over('AVERAGEA', mean, allValues); over('MINA', least, allValues); over('MAXA', most, allValues);
over('STDEV STDEV.S', (l) => Math.sqrt(variance(l, true))); over('STDEVP STDEV.P', (l) => Math.sqrt(variance(l, false)));
over('VAR VAR.S', (l) => variance(l, true)); over('VARP VAR.P', (l) => variance(l, false));
over('GEOMEAN', (l) => (l.length && l.every((n) => n > 0) ? Math.exp(mean(l.map(Math.log))) : fail('#NUM!')));
over('HARMEAN', (l) => (l.length && l.every((n) => n > 0) ? l.length / sum(l.map((n) => 1 / n)) : fail('#NUM!')));
over('AVEDEV', (l) => { const m = mean(l); return mean(l.map((n) => Math.abs(n - m))); });
over('DEVSQ', (l) => { const m = mean(l); return sum(l.map((n) => (n - m) ** 2)); });

define('COUNT', 1, MANY, (a, x) => { let n = 0; each(a, x, (v, cell) => { if (typeof v === 'number' || (!cell && v !== null && !(v instanceof CellError) && (typeof v === 'boolean' || Number.isFinite(Number(v))))) n++; }); return n; });
define('COUNTA', 1, MANY, (a, x) => { let n = 0; each(a, x, (v) => { if (v !== null) n++; }); return n; });
define('COUNTBLANK', 1, 1, (a, x) => {
  const r = a[0]();
  if (!(r instanceof Area)) return fail();
  let filled = 0;
  for (const row of x.read(r)) for (const v of row) if (v !== null && v !== '') filled++;
  return r.h * r.w - filled;
});

define('LARGE', 2, 2, (a, x) => { const s = sorted(numbers([a[0]], x)), k = Math.ceil(num(a[1], x)); return k >= 1 && k <= s.length ? s[s.length - k] : fail('#NUM!'); });
define('SMALL', 2, 2, (a, x) => { const s = sorted(numbers([a[0]], x)), k = Math.ceil(num(a[1], x)); return k >= 1 && k <= s.length ? s[k - 1] : fail('#NUM!'); });
const ranked = (names: string, average: boolean) =>
  define(names, 2, 3, (a, x) => {
    const n = num(a[0], x), l = numbers([a[1]], x), up = opt(a[2], x, 0) !== 0;
    const same = l.filter((v) => compare(v, n) === 0).length;
    if (!same) return fail('#N/A');
    const first = l.filter((v) => (up ? compare(v, n) < 0 : compare(v, n) > 0)).length + 1;
    return average ? first + (same - 1) / 2 : first;
  });
ranked('RANK RANK.EQ', false);
ranked('RANK.AVG', true);
define('PERCENTILE PERCENTILE.INC', 2, 2, (a, x) => percentile(numbers([a[0]], x), num(a[1], x)));
define('QUARTILE QUARTILE.INC', 2, 2, (a, x) => percentile(numbers([a[0]], x), int(a[1], x) / 4));

define('SUBTOTAL', 2, MANY, (a, x) => {
  const kind = int(a[0], x) % 100;
  const name = ['', 'AVERAGE', 'COUNT', 'COUNTA', 'MAX', 'MIN', 'PRODUCT', 'STDEV', 'STDEVP', 'SUM', 'VAR', 'VARP'][kind];
  if (!name) return fail();
  return FUNCTIONS[name](a.slice(1), x);
});

define('SUMPRODUCT', 1, MANY, (a, x) => {
  const all = a.map((arg) => matrix(arg(), x, true));
  const h = all[0].length, w = all[0][0]?.length ?? 0;
  if (all.some((m) => m.length !== h || (m[0]?.length ?? 0) !== w)) return fail();
  let total = 0;
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    let p = 1;
    for (const m of all) {
      const v = m[r][c];
      if (v instanceof CellError) throw v;
      p *= typeof v === 'number' ? v : 0;
    }
    total += p;
  }
  return total;
});

// The -IF and -IFS family: every range is walked in step with the ranges that are tested.
function area(a: Arg): Area {
  const r = a();
  return r instanceof Area ? r : fail();
}
function select(pairs: Arg[], take: Area, x: Ctx): Value[] {
  const tests: { m: Matrix; ok: (v: Value) => boolean }[] = [];
  let h = 0, w = 0;
  for (let i = 0; i < pairs.length; i += 2) {
    const g = area(pairs[i]);
    const ok = criterion(val(pairs[i + 1], x), x.spend);
    const m = x.read(g);
    h = Math.max(h, m.length);
    w = Math.max(w, m[0]?.length ?? 0);
    tests.push({ m, ok });
  }
  const values = x.read(new Area(take.sheet, take.r1, take.c1, Math.min(MAX_ROWS - 1, take.r1 + h - 1), Math.min(MAX_COLS - 1, take.c1 + w - 1)));
  const out: Value[] = [];
  x.spend(h * w * tests.length);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) if (tests.every((t) => t.ok(t.m[r]?.[c] ?? null))) out.push(values[r]?.[c] ?? null);
  return out;
}
const onlyNumbers = (l: Value[]) => l.filter((v): v is number => { if (v instanceof CellError) throw v; return typeof v === 'number'; });
/** What a value is counted under when a criterion asks for one plain value; null for any other. */
function countKey(v: Value): number | string | null {
  // To the 15 digits kept, which a whole number of that size already is.
  if (typeof v === 'number') return Number.isSafeInteger(v) && v < 1e15 && v > -1e15 ? v : Number(v.toPrecision(15));
  if (typeof v === 'boolean') return `b${v}`;
  return typeof v === 'string' ? `s${v.toLowerCase()}` : null;
}
/** The key of a criterion that means "equals this"; null for operators, patterns and blanks. */
function wanted(want: Value): number | string | null {
  if (typeof want !== 'string') return want instanceof CellError ? null : countKey(want);
  if (want === '' || want.length > 64 || /^[<>=]|[*?~]/.test(want)) return null;
  const num = readNumber(want);
  return countKey(num ?? (/^(true|false)$/i.test(want) ? want.toUpperCase() === 'TRUE' : want));
}
define('COUNTIF', 2, 2, (a, x) => {
  const g = area(a[0]), want = val(a[1], x), key = x.memo && wanted(want);
  if (key != null) {
    // One count of each value serves every formula that asks about the same range.
    const name = `count ${g.sheet.id} ${g.r1} ${g.c1} ${g.r2} ${g.c2}`;
    let counts = x.memo!.get(name) as Map<number | string, number> | undefined;
    if (!counts) {
      counts = new Map();
      for (const row of x.read(g)) for (const v of row) { const k = countKey(numberIn(v) ?? v); if (k !== null) counts.set(k, (counts.get(k) ?? 0) + 1); }
      x.memo!.set(name, counts);
    }
    return counts.get(key) ?? 0;
  }
  const ok = criterion(want, x.spend);
  let n = 0, seen = 0;
  for (const row of x.read(g)) for (const v of row) { seen++; if (ok(v)) n++; }
  // Cells past the end of the sheet's content are empty, and an empty-cell test counts them.
  return ok(null) ? n + g.h * g.w - seen : n;
});
define('COUNTIFS', 2, MANY, (a, x) => (a.length % 2 ? fail() : select(a, area(a[0]), x).length));
define('SUMIF', 2, 3, (a, x) => sum(onlyNumbers(select([a[0], a[1]], area(a[2] ?? a[0]), x))));
define('AVERAGEIF', 2, 3, (a, x) => mean(onlyNumbers(select([a[0], a[1]], area(a[2] ?? a[0]), x))));
const ifs = (names: string, f: (l: number[]) => number) => define(names, 3, MANY, (a, x) => (a.length % 2 ? f(onlyNumbers(select(a.slice(1), area(a[0]), x))) : fail()));
ifs('SUMIFS', sum); ifs('AVERAGEIFS', mean); ifs('MINIFS', least); ifs('MAXIFS', most);

define('TRUE', 0, 0, () => true);
define('FALSE', 0, 0, () => false);
define('NOT', 1, 1, (a, x) => !toBool(val(a[0], x)));
function truths(a: Arg[], x: Ctx) {
  const out: boolean[] = [];
  each(a, x, (v, cell) => {
    if (v instanceof CellError) throw v;
    if (v !== null && !(cell && typeof v === 'string')) out.push(toBool(v));
  });
  return out.length ? out : fail();
}
define('AND', 1, MANY, (a, x) => truths(a, x).every(Boolean));
define('OR', 1, MANY, (a, x) => truths(a, x).some(Boolean));
define('XOR', 1, MANY, (a, x) => truths(a, x).filter(Boolean).length % 2 === 1);
define('IF', 2, 3, (a, x) => (toBool(val(a[0], x)) ? (a[1].empty ? 0 : a[1]()) : a[2] ? (a[2].empty ? 0 : a[2]()) : false));
define('IFS', 2, MANY, (a, x) => {
  for (let i = 0; i + 1 < a.length; i += 2) if (toBool(val(a[i], x))) return a[i + 1]();
  return fail('#N/A');
});
/** The result of an argument, with an error kept as a value instead of thrown. */
function caught(a: Arg, x: Ctx): Value {
  try {
    return val(a, x);
  } catch (e) {
    if (e instanceof CellError) return e;
    throw e;
  }
}
define('IFERROR', 2, 2, (a, x) => { const v = caught(a[0], x); return v instanceof CellError ? a[1]() : v; });
define('IFNA', 2, 2, (a, x) => { const v = caught(a[0], x); return v instanceof CellError && v.code === '#N/A' ? a[1]() : v; });
define('SWITCH', 3, MANY, (a, x) => {
  const v = val(a[0], x);
  let i = 1;
  for (; i + 1 < a.length; i += 2) if (compare(v, val(a[i], x)) === 0) return a[i + 1]();
  return i < a.length ? a[i]() : fail('#N/A');
});
define('CHOOSE', 2, MANY, (a, x) => { const i = int(a[0], x); return i >= 1 && i < a.length ? a[i]() : fail(); });

const is = (names: string, f: (v: Value) => boolean) => define(names, 1, 1, (a, x) => f(caught(a[0], x)));
is('ISNUMBER', (v) => typeof v === 'number');
is('ISTEXT', (v) => typeof v === 'string');
is('ISNONTEXT', (v) => typeof v !== 'string');
is('ISBLANK', (v) => v === null);
is('ISLOGICAL', (v) => typeof v === 'boolean');
is('ISERROR', (v) => v instanceof CellError);
is('ISERR', (v) => v instanceof CellError && v.code !== '#N/A');
is('ISNA', (v) => v instanceof CellError && v.code === '#N/A');
define('ISEVEN', 1, 1, (a, x) => int(a[0], x) % 2 === 0);
define('ISODD', 1, 1, (a, x) => int(a[0], x) % 2 !== 0);
define('N', 1, 1, (a, x) => { const v = val(a[0], x); if (v instanceof CellError) throw v; return typeof v === 'number' ? v : v === true ? 1 : 0; });
define('T', 1, 1, (a, x) => { const v = val(a[0], x); if (v instanceof CellError) throw v; return typeof v === 'string' ? v : ''; });
define('NA', 0, 0, () => fail('#N/A'));
define('TYPE', 1, 1, (a, x) => {
  const r = a[0]();
  if (Array.isArray(r)) return 64;
  const v = caught(a[0], x);
  return typeof v === 'string' ? 2 : typeof v === 'boolean' ? 4 : v instanceof CellError ? 16 : 1;
});

// Lookups.
/** The place of `want` in a list. 0: exact, with wildcards. 1: last not above. -1: last not below. */
function position(want: Value, list: Value[], kind: number, spend: Spend, fromEnd = false): number {
  const n = list.length, long = textCost(want);
  if (kind === 0) {
    const wild = typeof want === 'string' && /[*?~]/.test(want) ? matcher(want, spend) : null;
    const match = wild ? (v: Value) => typeof v === 'string' && wild(v) : (v: Value) => { if (long) spend(long); return v !== null && !(v instanceof CellError) && typeof v === typeof want && compare(v, want) === 0; };
    for (let i = 0; i < n; i++) { const at = fromEnd ? n - 1 - i : i; if (match(list[at])) return at; }
    return -1;
  }
  // The list is in order, so halving finds it.
  let lo = 0, hi = n - 1, found = -1;
  while (lo <= hi) {
    let mid = (lo + hi) >> 1;
    while (mid > lo && (list[mid] === null || list[mid] instanceof CellError)) mid--;
    const v = list[mid];
    if (v === null || v instanceof CellError) { lo = ((lo + hi) >> 1) + 1; continue; }
    if (long) spend(long);
    const d = compare(v, want) * kind;
    if (d <= 0) { found = mid; lo = ((lo + hi) >> 1) + 1; } else hi = mid - 1;
  }
  return found;
}
/** The closest value that is not past `want` on one side, in a list in any order. */
function nearest(want: Value, list: Value[], side: number, spend: Spend): number {
  let best = -1;
  const long = textCost(want);
  for (let i = 0; i < list.length; i++) {
    const v = list[i];
    if (v === null || v instanceof CellError || typeof v !== typeof want) continue;
    if (long) spend(long);
    const d = compare(v, want);
    if (d === 0) return i;
    if (Math.sign(d) === side && (best < 0 || compare(v, list[best] as Value) * side < 0)) best = i;
  }
  return best;
}
const line = (m: Matrix): Value[] => (m.length === 1 ? m[0] : m.map((r) => r[0]));

const table = (names: string, down: boolean) =>
  define(names, 3, 4, (a, x) => {
    const want = val(a[0], x), m = matrix(a[1](), x), k = int(a[2], x) - 1;
    const sorted = !a[3] || (!a[3].empty && toBool(val(a[3], x)));
    const keys = down ? m.map((r) => r[0]) : (m[0] ?? []);
    if (k < 0) return fail();
    const at = position(want, keys, sorted ? 1 : 0, x.spend);
    if (at < 0) return fail('#N/A');
    const out = down ? m[at][k] : m[k]?.[at];
    return out === undefined ? fail('#REF!') : out;
  });
table('VLOOKUP', true);
table('HLOOKUP', false);

define('LOOKUP', 2, 3, (a, x) => {
  const m = matrix(a[1](), x);
  const wide = (m[0]?.length ?? 0) > m.length;
  const at = position(val(a[0], x), wide ? m[0] : m.map((r) => r[0]), 1, x.spend);
  if (at < 0) return fail('#N/A');
  if (a[2]) return line(matrix(a[2](), x))[at] ?? null;
  return (wide ? m[m.length - 1][at] : m[at][m[at].length - 1]) ?? null;
});
define('MATCH', 2, 3, (a, x) => {
  const kind = Math.sign(opt(a[2], x, 1));
  const at = position(val(a[0], x), line(matrix(a[1](), x)), kind, x.spend);
  return at < 0 ? fail('#N/A') : at + 1;
});
function xfind(want: Value, list: Value[], mode: number, search: number, spend: Spend) {
  let at = position(mode === 2 ? want : typeof want === 'string' ? want.replace(/[*?~]/g, '~$&') : want, list, 0, spend, search < 0);
  if (at < 0 && (mode === 1 || mode === -1)) at = nearest(want, list, mode, spend);
  return at;
}
define('XMATCH', 2, 4, (a, x) => {
  const at = xfind(val(a[0], x), line(matrix(a[1](), x)), opt(a[2], x, 0), opt(a[3], x, 1), x.spend);
  return at < 0 ? fail('#N/A') : at + 1;
});
define('XLOOKUP', 3, 6, (a, x) => {
  const keys = matrix(a[1](), x), list = line(keys);
  const at = xfind(val(a[0], x), list, opt(a[4], x, 0), opt(a[5], x, 1), x.spend);
  if (at < 0) return a[3] && !a[3].empty ? a[3]() : fail('#N/A');
  const r = a[2]();
  const across = keys.length === 1 && list.length > 1;
  if (r instanceof Area) return across ? new Area(r.sheet, r.r1, r.c1 + at, r.r2, r.c1 + at) : new Area(r.sheet, r.r1 + at, r.c1, r.r1 + at, r.c2);
  const m = matrix(r, x);
  return across ? m.map((row) => [row[at] ?? null]) : [m[at] ?? [null]];
});

define('INDEX', 2, 3, (a, x) => {
  const r = a[0]();
  let row = opt(a[1], x, 0), col = opt(a[2], x, 0);
  const [h, w] = r instanceof Area ? [r.h, r.w] : [matrix(r, x).length, matrix(r, x)[0]?.length ?? 0];
  if (h === 1 && a.length === 2) [row, col] = [1, row];
  row = Math.trunc(row); col = Math.trunc(col);
  if (row < 0 || col < 0 || row > h || col > w) return fail('#REF!');
  if (r instanceof Area) {
    return new Area(r.sheet, row ? r.r1 + row - 1 : r.r1, col ? r.c1 + col - 1 : r.c1, row ? r.r1 + row - 1 : r.r2, col ? r.c1 + col - 1 : r.c2);
  }
  const m = matrix(r, x);
  if (row && col) return m[row - 1][col - 1];
  if (row) return [m[row - 1]];
  if (col) return m.map((line) => [line[col - 1]]);
  return m;
});
define('ROW', 0, 1, (a, x) => (a[0] ? area(a[0]).r1 : x.r) + 1);
define('COLUMN', 0, 1, (a, x) => (a[0] ? area(a[0]).c1 : x.c) + 1);
define('ROWS', 1, 1, (a, x) => { const r = a[0](); return r instanceof Area ? r.h : matrix(r, x).length; });
define('COLUMNS', 1, 1, (a, x) => { const r = a[0](); return r instanceof Area ? r.w : (matrix(r, x)[0]?.length ?? 0); });
define('TRANSPOSE', 1, 1, (a, x) => { const m = matrix(a[0](), x); return (m[0] ?? []).map((_, c) => m.map((r) => r[c])); });
define('ADDRESS', 2, 5, (a, x) => {
  const r = int(a[0], x), c = int(a[1], x), kind = opt(a[2], x, 1);
  if (r < 1 || c < 1 || r > MAX_ROWS || c > MAX_COLS) return fail();
  const cell = (kind === 1 || kind === 3 ? '$' : '') + colName(c - 1) + (kind === 1 || kind === 2 ? '$' : '') + r;
  return a[4] ? `${quoteSheet(str(a[4], x))}!${cell}` : cell;
});
define('OFFSET', 3, 5, (a, x) => {
  const g = area(a[0]);
  const r = g.r1 + int(a[1], x), c = g.c1 + int(a[2], x);
  const h = Math.trunc(opt(a[3], x, g.h)), w = Math.trunc(opt(a[4], x, g.w));
  if (r < 0 || c < 0 || h < 1 || w < 1 || r + h > MAX_ROWS || c + w > MAX_COLS) return fail('#REF!');
  return new Area(g.sheet, r, c, r + h - 1, c + w - 1);
});
define('INDIRECT', 1, 2, (a, x) => {
  let node;
  try { node = parse(str(a[0], x)); } catch { return fail('#REF!'); }
  if (node.k !== 'ref') return fail('#REF!');
  const { ref } = node;
  const sheet = ref.sheet === undefined ? x.sheet : x.sheetByName(ref.sheet);
  if (!sheet) return fail('#REF!');
  const b = ref.b ?? ref.a;
  const [r1, r2] = [ref.a.r ?? 0, b.r ?? MAX_ROWS - 1].sort((p, q) => p - q);
  const [c1, c2] = [ref.a.c ?? 0, b.c ?? MAX_COLS - 1].sort((p, q) => p - q);
  checkSize(1, 1);
  return new Area(sheet, r1, c1, r2, c2);
});
