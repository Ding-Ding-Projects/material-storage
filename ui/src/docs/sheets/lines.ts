// Rows and columns as lines: which of them are in sight, and where each one goes when others are put in or taken out.
import { Range, Sheet, colOf, rowOf } from './model';

/** A run of lines taken out, and how many were taken out before it. */
export interface Cut { at: number; n: number; before: number }
/** Lines put in before `at`, or (negative) taken out from `at` on. Taken out in several places, `cuts` names each. */
export interface Shift { axis: 'r' | 'c'; at: number; n: number; cuts?: Cut[] }

/** The first place in an ascending list whose value is not below `value`. */
export function lower<T>(list: T[], value: number, of: (x: T) => number = Number): number {
  let low = 0, high = list.length;
  while (low < high) { const mid = (low + high) >> 1; if (of(list[mid]) < value) low = mid + 1; else high = mid; }
  return low;
}

/** Taking out the lines of an ascending list. */
export function takingOut(axis: 'r' | 'c', lines: number[]): Shift {
  const cuts: Cut[] = [];
  lines.forEach((i, before) => { const last = cuts[cuts.length - 1]; if (last && last.at + last.n === i) last.n++; else cuts.push({ at: i, n: 1, before }); });
  return { axis, at: lines[0], n: -lines.length, ...(cuts.length > 1 ? { cuts } : {}) };
}
export const cutsOf = (s: Shift): Cut[] => s.cuts ?? (s.n < 0 ? [{ at: s.at, n: -s.n, before: 0 }] : []);

/** Where line `i` is afterwards. One that is taken out gives the place of the next line that stays. */
export function near(s: Shift, i: number): number {
  if (i < s.at) return i;
  if (s.n > 0) return i + s.n;
  if (!s.cuts) return Math.max(s.at, i + s.n);
  const cut = s.cuts[lower(s.cuts, i + 1, (x) => x.at) - 1];
  return i - cut.before - Math.min(cut.n, i - cut.at);
}
/** How many lines from `i` on are taken out in one piece; 0 when `i` stays. */
export function goneFrom(s: Shift, i: number): number {
  if (s.n > 0 || i < s.at) return 0;
  if (!s.cuts) return Math.max(0, s.at - s.n - i);
  const cut = s.cuts[lower(s.cuts, i + 1, (x) => x.at) - 1];
  return Math.max(0, cut.at + cut.n - i);
}
/** Where the lines `from` to `to` are afterwards. Null: none of them is left. */
export function span(s: Shift, from: number, to: number): [number, number] | null {
  const a = near(s, from), b = s.n > 0 ? near(s, to) : near(s, to + 1) - 1;
  return b < a ? null : [a, b];
}

/** The lines from `from` to `to` that are in sight. */
export function seenLines(lines: Sheet['rows'], from: number, to: number): number[] {
  const out: number[] = [];
  for (let i = from; i <= to; i++) if (!lines.get(i)?.hidden) out.push(i);
  return out;
}
/** `count` lines in sight, from `from` on. Fewer when the sheet ends before. */
export function nextSeen(lines: Sheet['rows'], from: number, count: number, max: number): number[] {
  const out: number[] = [];
  for (let i = from; i < max && out.length < count; i++) if (!lines.get(i)?.hidden) out.push(i);
  return out;
}
/**
 * Whether a cell is in sight. What is not, whether a filter or a hand hid it, is never changed unseen. A joined cell
 * is in sight when any part of it is, and what it says stands in its first cell.
 */
export function inSight(sheet: Sheet): (r: number, c: number) => boolean {
  const seen = (r: number, c: number) => !sheet.rows.get(r)?.hidden && !sheet.cols.get(c)?.hidden;
  const first = new Set(sheet.merges.filter((m) => !seen(m.r1, m.c1) && partSeen(sheet, m)).map((m) => `${m.r1},${m.c1}`));
  return (r, c) => seen(r, c) || (first.size > 0 && first.has(`${r},${c}`));
}
/** Those of some cells, in the order of the sheet, that lie under a joined cell and so are not seen. */
export function covered(sheet: Sheet, keys: number[]): Set<number> {
  const out = new Set<number>(), merges = [...sheet.merges].sort((a, b) => a.r1 - b.r1);
  let open: Range[] = [], i = 0, row = -1;
  if (merges.length) for (const key of keys) {
    const r = rowOf(key), c = colOf(key);
    if (r !== row) { for (row = r; i < merges.length && merges[i].r1 <= r; i++) open.push(merges[i]); open = open.filter((m) => m.r2 >= r); }
    if (open.some((m) => c >= m.c1 && c <= m.c2 && (r !== m.r1 || c !== m.c1))) out.add(key);
  }
  return out;
}
const anySeen = (lines: Sheet['rows'], from: number, to: number) => { for (let i = from; i <= to; i++) if (!lines.get(i)?.hidden) return true; return false; };
/** Whether anything of an area is in sight. */
export const partSeen = (sheet: Sheet, g: Range) => anySeen(sheet.rows, g.r1, g.r2) && anySeen(sheet.cols, g.c1, g.c2);
/** How many of the ascending `list` lie from `from` to `to`. */
export const among = (list: number[], from: number, to: number) => lower(list, to + 1) - lower(list, from);
