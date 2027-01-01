// Where the cells of a sheet lie on the screen, and how a person moves among them.
import { Axis } from '../cell-text';
import { Line, MAX_COLS, MAX_ROWS, Range, Sheet, colName, extent, keyOf, normal, overlaps } from '../model';

export interface At { r: number; c: number }
/** Sizes at 100%, in pixels. A file counts smaller pixels than are comfortable to read, so its columns are drawn wider. */
export const ROW = 34, ROW_TOUCH = 44, COL = 104, HEAD = 48, WIDER = 1.2;
/** The most rows and columns past the content that can be scrolled to. */
const SPARE_ROWS = 60, SPARE_COLS = 8;
/** A browser cannot scroll further than about this; a longer sheet gets lower rows. */
const TALLEST = 30_000_000;

export class Place {
  rows!: Axis; cols!: Axis;
  zoom = 1;
  touch = false;
  private made: unknown[] = [];
  /** Works the sizes out again when anything they come from has changed. True when they have. */
  measure(sheet: Sheet, far: At, used: At): boolean {
    const r = Math.min(MAX_ROWS, Math.max(used.r, far.r, sheet.frozen.rows) + 1 + SPARE_ROWS), c = Math.min(MAX_COLS, Math.max(used.c, far.c, sheet.frozen.cols, 12) + 1 + SPARE_COLS);
    const now = [sheet.rows, sheet.cols, r, c, this.zoom, this.touch];
    if (now.every((x, i) => x === this.made[i])) return false;
    this.made = now;
    const row = Math.min((this.touch ? ROW_TOUCH : ROW) * this.zoom, TALLEST / r);
    this.rows = new Axis(row, shown(sheet.rows, this.zoom, row), r);
    this.cols = new Axis(COL * this.zoom, shown(sheet.cols, this.zoom, 0), c);
    return true;
  }
  get head() { return Math.round(HEAD * Math.max(1, this.zoom)); }
  get top() { return Math.round((this.touch ? 40 : ROW) * Math.max(1, this.zoom)); }
  /** A size on the screen as the file counts it. */
  inFile(px: number) { return px / this.zoom / WIDER; }
}
function shown(lines: Map<number, Line>, zoom: number, least: number): Map<number, Line> {
  const out = new Map<number, Line>();
  for (const [i, line] of lines) if (line.hidden || line.size !== undefined) out.set(i, { hidden: line.hidden, size: line.size === undefined ? undefined : Math.max(line.auto ? least : 1, line.size * WIDER * zoom) });
  return out;
}
/** The next line that is seen; the same one when there is none. */
export function next(axis: Axis, i: number, by: number): number {
  const to = by > 0 ? axis.at(axis.start(i + 1)) : axis.start(i) <= 0 ? i : axis.at(axis.start(i) - .01);
  return axis.size(to) ? to : i;
}
/** The selection with every joined cell that it touches, whole. */
export function spread(sheet: Sheet, range: Range): Range {
  let g = normal(range);
  for (let grew = sheet.merges.length > 0; grew;) {
    grew = false;
    for (const m of sheet.merges) if (overlaps(m, g) && (m.r1 < g.r1 || m.c1 < g.c1 || m.r2 > g.r2 || m.c2 > g.c2)) {
      g = { r1: Math.min(g.r1, m.r1), c1: Math.min(g.c1, m.c1), r2: Math.max(g.r2, m.r2), c2: Math.max(g.c2, m.c2) };
      grew = true;
    }
  }
  return g;
}
export const joined = (sheet: Sheet, r: number, c: number): Range | undefined => sheet.merges.find((m) => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2);
const holds = (sheet: Sheet, r: number, c: number) => { const v = sheet.cells.get(keyOf(r, c))?.v; return v !== null && v !== undefined && v !== ''; };

/** Where Ctrl and an arrow lead: to the end of what is filled, or to the next filled cell. */
export function leap(sheet: Sheet, from: At, dr: number, dc: number): At {
  const used = extent(sheet), ok = (r: number, c: number) => r >= 0 && c >= 0 && r <= used.r && c <= used.c;
  let { r, c } = from;
  if (!ok(r + dr, c + dc)) return { r: dr < 0 ? 0 : dr > 0 ? Math.max(r, used.r) : r, c: dc < 0 ? 0 : dc > 0 ? Math.max(c, used.c) : c };
  const inside = holds(sheet, r, c) && holds(sheet, r + dr, c + dc);
  do { r += dr; c += dc; } while (ok(r + dr, c + dc) && (inside ? holds(sheet, r + dr, c + dc) : !holds(sheet, r, c)));
  return { r, c };
}
/** The filled block a cell stands in, edged by an empty row and column. */
export function block(sheet: Sheet, at: At): Range {
  const used = extent(sheet), g = { r1: at.r, c1: at.c, r2: at.r, c2: at.c };
  const line = (r1: number, r2: number, c1: number, c2: number) => { for (let r = Math.max(0, r1); r <= Math.min(used.r, r2); r++) for (let c = Math.max(0, c1); c <= Math.min(used.c, c2); c++) if (holds(sheet, r, c)) return true; return false; };
  for (let grew = true; grew;) {
    grew = false;
    while (g.r2 < used.r && line(g.r2 + 1, g.r2 + 1, g.c1 - 1, g.c2 + 1)) { g.r2++; grew = true; }
    while (g.r1 > 0 && line(g.r1 - 1, g.r1 - 1, g.c1 - 1, g.c2 + 1)) { g.r1--; grew = true; }
    while (g.c2 < used.c && line(g.r1 - 1, g.r2 + 1, g.c2 + 1, g.c2 + 1)) { g.c2++; grew = true; }
    while (g.c1 > 0 && line(g.r1 - 1, g.r2 + 1, g.c1 - 1, g.c1 - 1)) { g.c1--; grew = true; }
  }
  // The cell itself may be an empty one beside the block.
  while (g.r1 < g.r2 && !line(g.r1, g.r1, g.c1, g.c2)) g.r1++;
  while (g.r2 > g.r1 && !line(g.r2, g.r2, g.c1, g.c2)) g.r2--;
  while (g.c1 < g.c2 && !line(g.r1, g.r2, g.c1, g.c1)) g.c1++;
  while (g.c2 > g.c1 && !line(g.r1, g.r2, g.c2, g.c2)) g.c2--;
  return g;
}
/** Whether the first row of a block names its columns: words over cells of which some are not words. */
export function headed(sheet: Sheet, g: Range): boolean {
  if (g.r1 === g.r2 || sheet.frozen.rows === g.r1 + 1 || sheet.filter?.range.r1 === g.r1) return g.r1 !== g.r2;
  let other = false;
  for (let c = g.c1; c <= g.c2; c++) {
    const top = sheet.cells.get(keyOf(g.r1, c))?.v;
    if (typeof top !== 'string' || !top) return false;
    for (let r = g.r1 + 1; r <= Math.min(g.r2, g.r1 + 50) && !other; r++) { const v = sheet.cells.get(keyOf(r, c))?.v; other = v !== null && v !== undefined && typeof v !== 'string'; }
  }
  return other;
}
/** The block without the rows of totals at its foot, which add up what is above them and so stay where they are. */
export function untotalled(sheet: Sheet, g: Range): Range {
  const adds = (r: number) => { for (let c = g.c1; c <= g.c2; c++) { const f = sheet.cells.get(keyOf(r, c))?.f; if (f && /^(?:of:)?=?\s*(sum|average|count|counta|min|max|subtotal|product|median)\s*\(/i.test(f)) for (const m of f.matchAll(/\$?([a-z]{1,3})\$?(\d+):\.?\$?([a-z]{1,3})\$?(\d+)/gi)) if (m[1].toUpperCase() === colName(c) && m[3].toUpperCase() === colName(c) && Number(m[2]) - 1 < r - 1 && Number(m[4]) - 1 < r && Number(m[2]) - 1 <= g.r1 + 1) return true; } return false; };
  let r2 = g.r2;
  while (r2 > g.r1 + 1 && adds(r2)) r2--;
  return { ...g, r2 };
}
