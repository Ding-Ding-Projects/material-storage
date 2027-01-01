// Between the cells a person chooses and the series a chart reads.
import { Chart, ChartKind, Range, Series, Sheet, Workbook, keyOf, normal, parseRange, rangeName, sheetByName, colName } from '../model';
import { quoteSheet } from '../formula/tokens';
import { areaOf } from '../io/chart-xml';
import { headed } from './place';

const fixedRef = (sheet: Sheet, g: Range) => `${quoteSheet(sheet.name)}!$${colName(g.c1)}$${g.r1 + 1}${g.r1 === g.r2 && g.c1 === g.c2 ? '' : `:$${colName(g.c2)}$${g.r2 + 1}`}`;
/** The series a block of cells makes: names in the first column when it holds words, and a series for each other column. */
export function seriesOf(sheet: Sheet, range: Range, kind: ChartKind): Series[] {
  const g = normal(range), v = (r: number, c: number) => sheet.cells.get(keyOf(r, c))?.v ?? null, full = (r: number) => { let n = 0; for (let c = g.c1; c <= g.c2; c++) if (v(r, c) !== null) n++; return n; };
  // A title over the block is not part of it.
  while (g.r2 > g.r1 && g.c2 > g.c1 && full(g.r1) < 2 && full(g.r1 + 1) > 1) g.r1++;
  // A single row of numbers is one series that runs along it.
  const heads = g.r2 === g.r1 + 1 && g.c2 > g.c1 + 1 && v(g.r1, g.c2) !== null && typeof v(g.r1, g.c2) === 'string';
  if (kind !== 'scatter' && g.c2 > g.c1 + 1 && (g.r1 === g.r2 || heads) && typeof v(g.r2, g.c2) === 'number') {
    const c1 = typeof v(g.r2, g.c1) === 'string' ? g.c1 + 1 : g.c1;
    return [{ kind, name: '', nameRef: c1 > g.c1 ? fixedRef(sheet, { r1: g.r2, c1: g.c1, r2: g.r2, c2: g.c1 }) : undefined, cats: heads ? fixedRef(sheet, { r1: g.r1, c1, r2: g.r1, c2: g.c2 }) : undefined, vals: fixedRef(sheet, { r1: g.r2, c1, r2: g.r2, c2: g.c2 }) }];
  }
  const top = headed(sheet, g) || (g.r2 > g.r1 && typeof v(g.r1, g.c2) === 'string' && typeof v(g.r1 + 1, g.c2) === 'number');
  const from = top ? g.r1 + 1 : g.r1, rows = Array.from({ length: Math.min(50, g.r2 - from + 1) }, (_, i) => from + i), number = (c: number) => rows.some((r) => typeof v(r, c) === 'number');
  // Dots stand at two numbers, so there the first column is a number too.
  const names = g.c2 > g.c1 && (kind === 'scatter' ? number(g.c1) : !number(g.c1) || rows.some((r) => typeof v(r, g.c1) === 'string')), out: Series[] = [];
  for (let c = names ? g.c1 + 1 : g.c1; c <= g.c2; c++) {
    if (!number(c)) continue;
    out.push({ kind, name: '', nameRef: top && v(g.r1, c) !== null ? fixedRef(sheet, { r1: g.r1, c1: c, r2: g.r1, c2: c }) : undefined, cats: names ? fixedRef(sheet, { r1: from, c1: g.c1, r2: g.r2, c2: g.c1 }) : undefined, vals: fixedRef(sheet, { r1: from, c1: c, r2: g.r2, c2: c }) });
    if (kind === 'pie') break;
  }
  return out;
}
/** The one block a chart reads, when its series are columns of one. */
export function cellsRead(wb: Workbook, chart: Chart): { sheet: Sheet; range: Range } | null {
  let sheet: Sheet | undefined, g: Range | undefined;
  for (const s of chart.series) for (const f of [s.nameRef, s.cats, s.vals]) {
    if (!f) continue;
    const a = areaOf(wb, f);
    if (!a || (sheet && a.sheet !== sheet)) return null;
    sheet = a.sheet;
    g = g ? { r1: Math.min(g.r1, a.range.r1), c1: Math.min(g.c1, a.range.c1), r2: Math.max(g.r2, a.range.r2), c2: Math.max(g.c2, a.range.c2) } : a.range;
  }
  return sheet && g ? { sheet, range: g } : null;
}
export function saidCells(wb: Workbook, chart: Chart): string {
  const a = cellsRead(wb, chart);
  return a ? `${quoteSheet(a.sheet.name)}!${rangeName(a.range)}` : chart.series.map((s) => s.vals.replace(/\$/g, '')).join(', ');
}
/** The block a person typed, such as 'By area'!A1:B5. */
export function readCells(wb: Workbook, here: Sheet, typed: string): { sheet: Sheet; range: Range } | null {
  const cut = typed.lastIndexOf('!'), name = typed.slice(0, Math.max(0, cut)).trim().replace(/^'|'$/g, '').replace(/''/g, "'"), sheet = cut < 0 ? here : sheetByName(wb, name), range = parseRange(typed.slice(cut + 1).trim().replace(/\$/g, ''));
  return sheet && range ? { sheet, range } : null;
}
