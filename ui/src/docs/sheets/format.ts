// Number formats as spreadsheets write them, and the two ways of counting dates.
import { CellError, LIMITS, Value } from './model';

const DAY = 86_400_000;
const EPOCH_1900 = Date.UTC(1899, 11, 30);
const EPOCH_1904 = Date.UTC(1904, 0, 1);

export interface Parts { y: number; m: number; d: number; h: number; min: number; s: number; weekday: number }

/** The calendar day and time of a serial number. In the 1900 system day 60 is the 29 February 1900 that never was. */
export function fromSerial(serial: number, date1904: boolean): Parts | null {
  if (!(serial >= 0 && serial < 2_958_466)) return null;
  let ms = Math.round(serial * DAY);
  const day = Math.floor(ms / DAY);
  ms -= day * DAY;
  const time = { h: Math.floor(ms / 3_600_000), min: Math.floor(ms / 60_000) % 60, s: Math.floor(ms / 1000) % 60 };
  const weekday = date1904 ? (day + 5) % 7 : (day + 6) % 7;
  if (!date1904 && day === 60) return { y: 1900, m: 2, d: 29, weekday, ...time };
  if (!date1904 && day === 0) return { y: 1900, m: 1, d: 0, weekday, ...time };
  const date = new Date((date1904 ? EPOCH_1904 : EPOCH_1900) + (day + (!date1904 && day < 60 ? 1 : 0)) * DAY);
  return { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate(), weekday, ...time };
}

/** The serial number of a day; months and days outside their ranges roll over. */
export function toSerial(y: number, m: number, d: number, date1904: boolean): number {
  const date = new Date(0);
  date.setUTCFullYear(y, m - 1, d);
  date.setUTCHours(0, 0, 0, 0);
  if (date1904) return Math.round((date.getTime() - EPOCH_1904) / DAY);
  const n = Math.round((date.getTime() - EPOCH_1900) / DAY);
  return n < 61 ? n - 1 : n;
}

/** "2026-03-09", with or without a time, as a serial number. */
export function parseDate(text: string, date1904: boolean): { serial: number; time: boolean } | null {
  const m = /^(\d{4})-(\d\d?)-(\d\d?)(?:[ T](\d\d?):(\d\d)(?::(\d\d(?:\.\d+)?))?Z?)?$/.exec(text.trim());
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map((x) => Number(x ?? 0));
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s >= 60 || new Date(Date.UTC(y, mo - 1, d)).getUTCDate() !== d) return null;
  const serial = toSerial(y, mo, d, date1904) + (h * 3600 + mi * 60 + s) / 86_400;
  return serial >= 0 ? { serial, time: m[4] !== undefined } : null;
}

/** A number as text with every digit it holds (15), as a formula joins it and a text file keeps it. */
export function plainNumber(n: number): string {
  if (!Number.isFinite(n)) return '#NUM!';
  const short = String(Number(n.toPrecision(15)));
  const at = short.indexOf('e');
  if (at < 0) return short;
  const digits = short.slice(0, at).replace(/[-.]/g, ''), power = Number(short.slice(at + 1));
  // Small numbers are written out while that stays short enough to read.
  if (power < 0 && digits.length - power <= 20) return `${n < 0 ? '-' : ''}0.${'0'.repeat(-power - 1)}${digits}`;
  return `${short.slice(0, at)}E${power < 0 ? '-' : '+'}${String(Math.abs(power)).padStart(2, '0')}`;
}

export function general(n: number): string {
  if (!Number.isFinite(n)) return '#NUM!';
  const abs = Math.abs(n);
  if (abs !== 0 && (abs >= 1e11 || abs < 1e-9)) return n.toExponential(5).replace(/\.?0+e/, 'E').replace('e', 'E');
  return String(Number(n.toPrecision(11)));
}

const COLORS: Record<string, string> = { black: '#000000', red: '#d00000', green: '#007000', blue: '#0000c0', white: '#ffffff', yellow: '#b08000', magenta: '#c000c0', cyan: '#007080' };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** A format longer than this is no real format, and would be walked again for every cell drawn. */
const MAX_FORMAT = 5000;
const usable = (fmt: string) => (fmt.length > MAX_FORMAT ? 'General' : fmt);

type Piece = { lit: string } | { code: string };
type Section = { pieces: Piece[]; color?: string; when?: { op: string; than: number } };
/** Every cell drawn or written out asks again, so each format is taken apart once. */
const taken = new Map<string, Section[]>();
function sections(fmt: string): Section[] {
  let out = taken.get(fmt);
  if (!out) {
    if (taken.size >= 2000) taken.clear();
    taken.set(fmt, (out = takeApart(fmt)));
  }
  return out;
}
function takeApart(fmt: string): Section[] {
  const out: Section[] = [{ pieces: [] }];
  const re = /"([^"]*)"?|\\(.)|_(.)|\*(.)|\[([^\[\]]*)\]|(;)|(General)|(AM\/PM|A\/P)|([yY]+|[mM]+|[dD]+|[hH]+|[sS]+)|(E[+-])|([0#?.,%@/])|([\s\S])/giy;
  let m: RegExpExecArray | null;
  while ((m = re.exec(fmt))) {
    const now = out[out.length - 1];
    if (m[1] !== undefined) now.pieces.push({ lit: m[1] });
    else if (m[2] !== undefined) now.pieces.push({ lit: m[2] });
    else if (m[3] !== undefined) now.pieces.push({ lit: ' ' });
    else if (m[4] !== undefined) continue;
    else if (m[5] !== undefined) {
      const tag = m[5].toLowerCase();
      const when = /^(>=|<=|<>|=|>|<)(-?\d+(?:\.\d+)?)$/.exec(tag);
      if (when) now.when = { op: when[1], than: Number(when[2]) };
      else if (COLORS[tag]) now.color = COLORS[tag];
      else if (/^(h+|m+|s+)$/.test(tag)) now.pieces.push({ code: `[${tag}]` });
      else if (tag.startsWith('$')) now.pieces.push({ lit: m[5].slice(1).split('-')[0] });
    } else if (m[6]) out.push({ pieces: [] });
    else if (m[12] !== undefined) now.pieces.push({ lit: m[12] });
    else now.pieces.push({ code: m[7] ? 'general' : (m[8] ?? m[9] ?? m[10] ?? m[11]) });
    if (out.length > 4) break;
  }
  return out;
}

const isDatePiece = (p: Piece) => 'code' in p && /^(\[|y|m|d|h|s|am\/pm|a\/p)/i.test(p.code);
/** A real percent sign, not one that is quoted or escaped as text. */
export const isPercentFormat = (fmt: string) => sections(usable(fmt))[0].pieces.some((p) => 'code' in p && p.code === '%');
export const isDateFormat = (fmt: string) => usable(fmt) !== 'General' && sections(fmt)[0].pieces.some(isDatePiece);

function dateText(pieces: Piece[], value: number, date1904: boolean): string | null {
  const p = fromSerial(value, date1904);
  if (!p) return null;
  const codes = pieces.map((x) => ('code' in x ? x.code.toLowerCase() : ''));
  const half = codes.some((c) => c === 'am/pm' || c === 'a/p');
  const two = (n: number, len: number) => String(n).padStart(len, '0');
  return pieces.map((piece, i) => {
    if ('lit' in piece) return piece.lit;
    const c = codes[i];
    if (c[0] === '[') {
      const unit = c[1] === 'h' ? 24 : c[1] === 'm' ? 1440 : 86_400;
      return two(Math.floor(value * unit + 1e-9), c.length - 2);
    }
    switch (c[0]) {
      case 'y': return c.length > 2 ? two(p.y, 4) : two(p.y % 100, 2);
      case 'd': return c.length > 3 ? DAYS[p.weekday] : c.length === 3 ? DAYS[p.weekday].slice(0, 3) : two(p.d, c.length);
      case 'h': return two(half ? p.h % 12 || 12 : p.h, Math.min(c.length, 2));
      case 's': return two(p.s, Math.min(c.length, 2));
      case 'm': {
        // "m" means minutes right after an hour or right before seconds.
        const near = (step: number) => { for (let j = i + step; j >= 0 && j < codes.length; j += step) if (/^[\[yhdsm]/.test(codes[j])) return codes[j].replace('[', '')[0]; return ''; };
        if (c.length <= 2 && (near(-1) === 'h' || near(1) === 's')) return two(p.min, c.length);
        return c.length === 3 ? MONTHS[p.m - 1].slice(0, 3) : c.length === 5 ? MONTHS[p.m - 1][0] : c.length > 3 ? MONTHS[p.m - 1] : two(p.m, c.length);
      }
      case 'a': return p.h < 12 ? (c === 'a/p' ? 'A' : 'AM') : c === 'a/p' ? 'P' : 'PM';
      // A dot and zeros after the seconds, and other marks in a date, stay as written.
      default: return piece.code;
    }
  }).join('');
}

/** "# ?/?" and the like: the nearest fraction whose bottom number fits the marks, or the one written. */
function fractionText(fmt: string, value: number): string | null {
  // A run of marks is tried from its first one only, so a long run costs its length once.
  const m = /(?:(?<![#0])([#0]+) +)?(?<![?#0])([?#0]+)\/([?#0]+|[1-9]\d*)/.exec(fmt);
  if (!m) return null;
  const [all, whole, , below] = m;
  const units = whole === undefined ? 0 : Math.floor(value);
  const rest = value - units;
  let top = 0, bottom = /^[1-9]/.test(below) ? Number(below) : 1;
  if (/^[1-9]/.test(below)) top = Math.round(rest * bottom);
  else for (let d = 1, best = Infinity; d < 10 ** Math.min(below.length, 3) && best > 0; d++) {
    const n = Math.round(rest * d), off = Math.abs(rest - n / d);
    if (off < best - 1e-12) { best = off; top = n; bottom = d; }
  }
  const carried = whole !== undefined && top === bottom ? 1 : 0;
  const first = whole === undefined ? '' : String(units + carried);
  const part = carried || (whole !== undefined && !top) ? '' : `${top}/${bottom}`;
  const text = [first === '0' && part && !whole!.includes('0') ? '' : first, part].filter(Boolean).join(' ');
  return fmt.slice(0, m.index).replace(/["\\]/g, '') + text + fmt.slice(m.index + all.length).replace(/["\\]/g, '');
}

function numberText(pieces: Piece[], value: number): string {
  const codes = pieces.map((x) => ('code' in x ? x.code : ''));
  if (codes.includes('/')) {
    const fraction = fractionText(pieces.map((x) => ('lit' in x ? (/^[ \d]+$/.test(x.lit) ? x.lit : `"${x.lit}"`) : x.code)).join(''), value);
    if (fraction !== null) return fraction;
  }
  if (codes.includes('general')) return pieces.map((x) => ('lit' in x ? x.lit : x.code === 'general' ? general(value) : x.code)).join('');
  const digit = (c: string) => c === '0' || c === '#' || c === '?';
  const first = codes.findIndex((c) => digit(c) || c === '.');
  let last = -1;
  for (let i = 0; i < codes.length; i++) if (digit(codes[i]) || codes[i] === '.') last = i;
  const lits = (list: Piece[]) => list.map((x) => ('lit' in x ? x.lit : x.code === ',' ? '' : x.code)).join('');
  if (first < 0) return lits(pieces);
  let scale = value;
  for (const c of codes) if (c === '%') scale *= 100;
  const body = codes.slice(first, last + 1);
  let thousands = body.includes(',');
  for (let i = last + 1; codes[i] === ','; i++) scale /= 1000;
  const eAt = codes.findIndex((c) => /^e[+-]$/i.test(c));
  const mantissa = eAt >= 0 ? codes.slice(first, eAt) : body;
  const dot = mantissa.indexOf('.');
  const after = dot < 0 ? [] : mantissa.slice(dot + 1).filter(digit);
  const decimals = Math.min(after.length, 30);
  const minDecimals = after.filter((c) => c === '0').length;
  const minInts = mantissa.slice(0, dot < 0 ? undefined : dot).filter((c) => c === '0').length;
  let exp = '';
  if (eAt >= 0) {
    const [m, e] = scale.toExponential(decimals).split('e');
    scale = Number(m);
    const zeros = codes.slice(eAt + 1).filter(digit).length;
    exp = 'E' + (Number(e) < 0 ? '-' : codes[eAt][1] === '+' ? '+' : '') + String(Math.abs(Number(e))).padStart(zeros, '0');
    thousands = false;
  }
  const fixed = Math.abs(scale) < 1e21 ? scale.toFixed(decimals) : String(Math.abs(scale));
  let [whole, frac = ''] = fixed.replace('-', '').split('.');
  while (frac.length > minDecimals && frac.endsWith('0')) frac = frac.slice(0, -1);
  if (whole === '0' && minInts === 0) whole = '';
  whole = whole.padStart(minInts, '0');
  if (thousands) {
    const lead = whole.length % 3 || 3;
    const groups = [whole.slice(0, lead)];
    for (let i = lead; i < whole.length; i += 3) groups.push(whole.slice(i, i + 3));
    whole = groups.join(',');
  }
  const tail = eAt >= 0 ? pieces.slice(eAt + 1).filter((x) => !('code' in x && digit(x.code))) : pieces.slice(last + 1);
  return lits(pieces.slice(0, first)) + whole + (frac ? `.${frac}` : '') + exp + lits(tail);
}

/** What a cell shows, and a colour if its format asks for one. */
export function formatValue(value: Value, fmt: string, date1904: boolean): { text: string; color?: string } {
  if (value === null) return { text: '' };
  if (value instanceof CellError) return { text: value.code };
  if (typeof value === 'boolean') return { text: value ? 'TRUE' : 'FALSE' };
  fmt = usable(fmt || 'General');
  const list = sections(fmt);
  if (typeof value === 'string') {
    const text = list[3] ?? (list[0].pieces.some((p) => 'code' in p && p.code === '@') ? list[0] : null);
    if (!text) return { text: value };
    // "@" written over and over would make a text far longer than any cell may hold.
    const times = text.pieces.filter((p) => 'code' in p && p.code === '@').length;
    const shown = times * value.length > LIMITS.text ? value : text.pieces.map((p) => ('lit' in p ? p.lit : p.code === '@' ? value : '')).join('');
    return { text: shown, color: text.color };
  }
  if (fmt === 'General' || fmt === '@') return { text: general(value) };
  let pick = list[0], n = value, sign = value < 0 ? '-' : '';
  if (list.some((s) => s.when)) {
    // Sections with conditions: the first that holds, or else the first without one.
    const holds = ({ op, than }: NonNullable<Section['when']>) => (op === '>' ? value > than : op === '<' ? value < than : op === '>=' ? value >= than : op === '<=' ? value <= than : op === '=' ? value === than : value !== than);
    pick = list.find((s) => s.when && holds(s.when)) ?? list.find((s) => !s.when) ?? list[0];
    // A section only negative numbers reach writes its own minus sign.
    const w = pick.when;
    if (w && ((w.op === '<' && w.than <= 0) || ((w.op === '<=' || w.op === '=') && w.than < 0))) { n = Math.abs(value); sign = ''; }
  } else if (value < 0 && list[1]) { pick = list[1]; n = -value; sign = ''; }
  else if (value === 0 && list[2]) pick = list[2];
  if (pick.pieces.some(isDatePiece)) return { text: dateText(pick.pieces, n, date1904) ?? '########', color: pick.color };
  return { text: sign + numberText(pick.pieces, Math.abs(n)), color: pick.color };
}
