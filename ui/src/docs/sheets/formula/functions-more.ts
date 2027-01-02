// Text, date, time and money functions.
import { CellError, LIMITS, Value } from '../model';
import { formatValue, fromSerial, toSerial } from '../format';
import { Arg, define, each, finite, int, num, numbers, opt, str, val } from './functions';
import { Ctx, fail, matrix, readNumber, matcher, toBool, toNumber, toText } from './values';

const long = (s: string) => (s.length > LIMITS.text ? fail() : s);

define('LEN', 1, 1, (a, x) => str(a[0], x).length);
define('LOWER', 1, 1, (a, x) => str(a[0], x).toLowerCase());
define('UPPER', 1, 1, (a, x) => str(a[0], x).toUpperCase());
define('PROPER', 1, 1, (a, x) => str(a[0], x).toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, (_, p: string, c: string) => p + c.toUpperCase()));
define('TRIM', 1, 1, (a, x) => str(a[0], x).replace(/ +/g, ' ').replace(/^ | $/g, ''));
define('CLEAN', 1, 1, (a, x) => str(a[0], x).replace(/[\x00-\x1f]/g, ''));
const count = (a: Arg | undefined, x: Ctx, other = 1) => { const n = Math.trunc(opt(a, x, other)); return n < 0 ? fail() : n; };
define('LEFT', 1, 2, (a, x) => str(a[0], x).slice(0, count(a[1], x)));
define('RIGHT', 1, 2, (a, x) => { const s = str(a[0], x), n = count(a[1], x); return n ? s.slice(-n) : ''; });
define('MID', 3, 3, (a, x) => { const from = int(a[1], x); return from < 1 ? fail() : str(a[0], x).substr(from - 1, count(a[2], x)); });
define('REPT', 2, 2, (a, x) => { const s = str(a[0], x), n = count(a[1], x); return s.length * n > LIMITS.text ? fail() : s.repeat(n); });
define('EXACT', 2, 2, (a, x) => str(a[0], x) === str(a[1], x));
define('CONCAT CONCATENATE', 1, 255, (a, x) => {
  let out = '';
  each(a, x, (v) => { out = long(out + toText(v)); });
  return out;
});
define('TEXTJOIN', 3, 255, (a, x) => {
  const sep = str(a[0], x), skip = toBool(val(a[1], x));
  const parts: string[] = [];
  let size = 0;
  each(a.slice(2), x, (v) => {
    const s = toText(v);
    if (!skip || s !== '') { parts.push(s); size += s.length + sep.length; if (size > LIMITS.text * 2) fail(); }
  });
  return long(parts.join(sep));
});
define('SUBSTITUTE', 3, 4, (a, x) => {
  const s = str(a[0], x), old = str(a[1], x), put = str(a[2], x);
  if (!old) return s;
  const parts = s.split(old);
  if (a[3]) {
    const n = int(a[3], x);
    if (n < 1) return fail();
    return n >= parts.length ? s : long(parts.slice(0, n).join(old) + put + parts.slice(n).join(old));
  }
  return parts.length * put.length > LIMITS.text * 2 ? fail() : long(parts.join(put));
});
define('REPLACE', 4, 4, (a, x) => { const s = str(a[0], x), from = int(a[1], x); return from < 1 ? fail() : long(s.slice(0, from - 1) + str(a[3], x) + s.slice(from - 1 + count(a[2], x))); });
define('FIND', 2, 3, (a, x) => {
  const from = Math.trunc(opt(a[2], x, 1)), at = from < 1 ? -1 : str(a[1], x).indexOf(str(a[0], x), from - 1);
  return at < 0 ? fail() : at + 1;
});
define('SEARCH', 2, 3, (a, x) => {
  const pattern = str(a[0], x), text = str(a[1], x), from = Math.trunc(opt(a[2], x, 1));
  if (from < 1 || from > text.length + 1) return fail();
  if (!/[*?~]/.test(pattern)) { const at = text.toLowerCase().indexOf(pattern.toLowerCase(), from - 1); return at < 0 ? fail() : at + 1; }
  if (text.length > 2000 || pattern.length > 100) return fail();
  x.spend(text.length * text.length);
  const found = matcher(`${pattern}*`, x.spend);
  for (let i = from - 1; i < text.length; i++) if (found(text.slice(i))) return i + 1;
  return fail();
});
define('CHAR UNICHAR', 1, 1, (a, x) => { const n = int(a[0], x); return n >= 1 && n <= 0x10ffff ? String.fromCodePoint(n) : fail(); });
define('CODE UNICODE', 1, 1, (a, x) => str(a[0], x).codePointAt(0) ?? fail());
define('TEXT', 2, 2, (a, x) => {
  const v = val(a[0], x), fmt = str(a[1], x);
  if (v instanceof CellError) throw v;
  if (fmt.length > 255) return fail();
  return formatValue(typeof v === 'string' ? (readNumber(v, x.date1904) ?? v) : v === null ? 0 : v, fmt, x.date1904).text;
});
define('VALUE', 1, 1, (a, x) => { const v = val(a[0], x); return typeof v === 'string' ? (readNumber(v, x.date1904) ?? fail()) : toNumber(v); });
define('NUMBERVALUE', 1, 3, (a, x) => {
  const dec = a[1] ? str(a[1], x)[0] : '.', group = a[2] ? str(a[2], x)[0] : ',';
  if (!dec || !group || dec === group) return fail();
  const t = str(a[0], x).replace(/\s/g, '').split(group).join('').split(dec).join('.');
  return t === '' ? 0 : (readNumber(t) ?? fail());
});
const places = (a: Arg | undefined, x: Ctx) => { const n = Math.trunc(opt(a, x, 2)); return n > 30 || n < -30 ? fail() : n; };
const money = (n: number, d: number, commas: boolean, symbol: string) => {
  const rounded = d >= 0 ? n : Math.round(n / 10 ** -d) * 10 ** -d;
  const zeros = d > 0 ? `.${'0'.repeat(d)}` : '';
  const core = `${symbol}${commas ? '#,##0' : '0'}${zeros}`;
  return formatValue(rounded, symbol ? `${core};(${core})` : core, false).text;
};
define('FIXED', 1, 3, (a, x) => money(num(a[0], x), places(a[1], x), !(a[2] && toBool(val(a[2], x))), ''));
define('DOLLAR', 1, 2, (a, x) => money(num(a[0], x), places(a[1], x), true, '$'));

// Dates and times. Serial numbers follow the workbook's own date system.
const parts = (serial: number, x: Ctx) => fromSerial(serial, x.date1904) ?? fail('#NUM!');
const dateOf = (a: Arg, x: Ctx) => {
  const v = val(a, x);
  return typeof v === 'string' ? (readNumber(v, x.date1904) ?? fail()) : toNumber(v);
};
const serial = (y: number, m: number, d: number, x: Ctx) => { const n = toSerial(y, m, d, x.date1904); return n >= 0 && n < 2_958_466 ? n : fail('#NUM!'); };
const today = (x: Ctx) => Math.floor(x.now);

define('DATE', 3, 3, (a, x) => {
  let y = int(a[0], x);
  if (y >= 0 && y < 1900) y += 1900;
  return y > 9999 || y < 0 ? fail('#NUM!') : serial(y, int(a[1], x), int(a[2], x), x);
});
define('DATEVALUE', 1, 1, (a, x) => Math.floor(readNumber(str(a[0], x), x.date1904) ?? fail()));
define('TIME', 3, 3, (a, x) => { const t = (int(a[0], x) * 3600 + int(a[1], x) * 60 + int(a[2], x)) / 86_400; return t < 0 ? fail('#NUM!') : t % 1; });
define('TIMEVALUE', 1, 1, (a, x) => {
  const text = str(a[0], x).trimEnd();
  // A time is short; a date before it is the most that may stand in front.
  if (text.length > 64) return fail();
  const m = /(\d{1,2}):(\d\d)(?::(\d\d))?(?:\s*([AP]M))?$/i.exec(text);
  if (!m) return fail();
  const h = m[4] ? (Number(m[1]) % 12) + (m[4].toUpperCase() === 'PM' ? 12 : 0) : Number(m[1]);
  return ((h * 3600 + Number(m[2]) * 60 + Number(m[3] ?? 0)) / 86_400) % 1;
});
define('TODAY', 0, 0, (_, x) => today(x));
define('NOW', 0, 0, (_, x) => x.now);
const part = (name: string, f: (p: NonNullable<ReturnType<typeof fromSerial>>) => number) => define(name, 1, 1, (a, x) => f(parts(dateOf(a[0], x), x)));
part('YEAR', (p) => p.y); part('MONTH', (p) => p.m); part('DAY', (p) => p.d);
part('HOUR', (p) => p.h); part('MINUTE', (p) => p.min); part('SECOND', (p) => p.s);
define('WEEKDAY', 1, 2, (a, x) => {
  const d = parts(dateOf(a[0], x), x).weekday, kind = Math.trunc(opt(a[1], x, 1));
  if (kind === 1 || kind === 17) return d + 1;
  if (kind === 2 || kind === 11) return ((d + 6) % 7) + 1;
  if (kind === 3) return (d + 6) % 7;
  return kind >= 12 && kind <= 16 ? ((d - (kind - 10) + 7) % 7) + 1 : fail('#NUM!');
});
define('WEEKNUM', 1, 2, (a, x) => {
  const n = Math.floor(dateOf(a[0], x)), p = parts(n, x), kind = Math.trunc(opt(a[1], x, 1));
  const start = serial(p.y, 1, 1, x);
  const first = parts(start, x).weekday;
  const offset = kind === 2 || kind === 11 ? (first + 6) % 7 : first;
  return Math.floor((n - start + offset) / 7) + 1;
});
define('ISOWEEKNUM', 1, 1, (a, x) => {
  const n = Math.floor(dateOf(a[0], x));
  const thursday = n - ((parts(n, x).weekday + 6) % 7) + 3;
  return Math.floor((thursday - serial(parts(thursday, x).y, 1, 1, x)) / 7) + 1;
});
define('DAYS', 2, 2, (a, x) => Math.floor(dateOf(a[0], x)) - Math.floor(dateOf(a[1], x)));
function days360(from: number, to: number, european: boolean, x: Ctx) {
  const a = parts(from, x), b = parts(to, x);
  const d1 = Math.min(a.d, 30);
  const d2 = european || d1 === 30 ? Math.min(b.d, 30) : b.d;
  return (b.y - a.y) * 360 + (b.m - a.m) * 30 + d2 - d1;
}
define('DAYS360', 2, 3, (a, x) => days360(dateOf(a[0], x), dateOf(a[1], x), !!a[2] && toBool(val(a[2], x)), x));
function monthsOn(start: number, months: number, x: Ctx) {
  const p = parts(start, x);
  const last = parts(serial(p.y, p.m + months + 1, 1, x) - 1, x).d;
  return serial(p.y, p.m + months, Math.min(p.d, last), x);
}
define('EDATE', 2, 2, (a, x) => monthsOn(dateOf(a[0], x), int(a[1], x), x));
define('EOMONTH', 2, 2, (a, x) => { const p = parts(dateOf(a[0], x), x); return serial(p.y, p.m + int(a[1], x) + 1, 1, x) - 1; });
function fullMonths(from: number, to: number, x: Ctx) {
  const a = parts(from, x), b = parts(to, x);
  return (b.y - a.y) * 12 + b.m - a.m - (b.d < a.d ? 1 : 0);
}
define('DATEDIF', 3, 3, (a, x) => {
  const from = Math.floor(dateOf(a[0], x)), to = Math.floor(dateOf(a[1], x)), unit = str(a[2], x).toUpperCase();
  if (from > to) return fail('#NUM!');
  const months = fullMonths(from, to, x);
  if (unit === 'D') return to - from;
  if (unit === 'M') return months;
  if (unit === 'Y') return Math.floor(months / 12);
  if (unit === 'YM') return months % 12;
  if (unit === 'MD') return to - monthsOn(from, months, x);
  if (unit === 'YD') return to - monthsOn(from, Math.floor(months / 12) * 12, x);
  return fail('#NUM!');
});
function holidays(a: Arg | undefined, x: Ctx) {
  return new Set(a ? numbers([a], x).map(Math.floor) : []);
}
const working = (n: number, off: Set<number>, x: Ctx) => { const d = parts(n, x).weekday; return d !== 0 && d !== 6 && !off.has(n); };
define('NETWORKDAYS', 2, 3, (a, x) => {
  let from = Math.floor(dateOf(a[0], x)), to = Math.floor(dateOf(a[1], x)), sign = 1;
  if (from > to) { [from, to] = [to, from]; sign = -1; }
  if (to - from > 200_000) return fail('#NUM!');
  const off = holidays(a[2], x);
  x.spend(to - from);
  let n = 0;
  for (let d = from; d <= to; d++) if (working(d, off, x)) n++;
  return n * sign;
});
define('WORKDAY', 2, 3, (a, x) => {
  let d = Math.floor(dateOf(a[0], x)), left = int(a[1], x);
  if (Math.abs(left) > 100_000) return fail('#NUM!');
  const off = holidays(a[2], x), step = Math.sign(left);
  x.spend(Math.abs(left) * 2);
  while (left) { d += step; if (working(d, off, x)) left -= step; }
  return d;
});
define('YEARFRAC', 2, 3, (a, x) => {
  let from = Math.floor(dateOf(a[0], x)), to = Math.floor(dateOf(a[1], x));
  if (from > to) [from, to] = [to, from];
  const basis = Math.trunc(opt(a[2], x, 0));
  if (basis === 0 || basis === 4) return days360(from, to, basis === 4, x) / 360;
  if (basis === 2) return (to - from) / 360;
  if (basis === 3) return (to - from) / 365;
  if (basis !== 1) return fail('#NUM!');
  const a1 = parts(from, x).y, b1 = parts(to, x).y;
  return (to - from) / ((serial(b1 + 1, 1, 1, x) - serial(a1, 1, 1, x)) / (b1 - a1 + 1));
});

// Money.
const annuity = (rate: number, n: number) => (rate ? ((1 + rate) ** n - 1) / rate : n);
const loan = (a: Arg[], x: Ctx) => ({ x: num(a[0], x), y: num(a[1], x), z: num(a[2], x), fv: opt(a[3], x, 0), due: opt(a[4], x, 0) ? 1 : 0 });
define('PMT', 3, 5, (a, x) => {
  const { x: rate, y: n, z: pv, fv, due } = loan(a, x);
  return n ? finite(-(pv * (1 + rate) ** n + fv) / ((1 + rate * due) * annuity(rate, n))) : fail('#NUM!');
});
define('FV', 3, 5, (a, x) => {
  const { x: rate, y: n, z: pmt, fv: pv, due } = loan(a, x);
  return finite(-(pv * (1 + rate) ** n + pmt * (1 + rate * due) * annuity(rate, n)));
});
define('PV', 3, 5, (a, x) => {
  const { x: rate, y: n, z: pmt, fv, due } = loan(a, x);
  return finite(-(fv + pmt * (1 + rate * due) * annuity(rate, n)) / (1 + rate) ** n);
});
define('NPER', 3, 5, (a, x) => {
  const { x: rate, y: pmt, z: pv, fv, due } = loan(a, x);
  if (!rate) return pmt ? -(pv + fv) / pmt : fail('#NUM!');
  const k = (pmt * (1 + rate * due)) / rate;
  return finite(Math.log((k - fv) / (k + pv)) / Math.log(1 + rate));
});
const npv = (rate: number, flows: number[]) => flows.reduce((s, v, i) => s + v / (1 + rate) ** (i + 1), 0);
define('NPV', 2, 255, (a, x) => finite(npv(num(a[0], x), numbers(a.slice(1), x))));
define('IRR', 1, 2, (a, x) => {
  const flows: number[] = [];
  for (const row of matrix(a[0](), x)) for (const v of row) if (typeof v === 'number') flows.push(v);
  x.spend(flows.length * 200);
  let rate = opt(a[1], x, 0.1);
  for (let i = 0; i < 100; i++) {
    const f = npv(rate, flows);
    const slope = flows.reduce((s, v, k) => s - ((k + 1) * v) / (1 + rate) ** (k + 2), 0);
    const next = rate - f / slope;
    if (!Number.isFinite(next) || next <= -1) break;
    if (Math.abs(next - rate) < 1e-10) return next;
    rate = next;
  }
  return fail('#NUM!');
});

export type { Value };
