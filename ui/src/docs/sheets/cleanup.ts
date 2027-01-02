import { parseCsv } from '../../tools/convert/data';
import type { Input } from './commands';
import { MAX_COLS, Range, Sheet, SheetError, keyOf, normal, overlaps } from './model';

function check(sheet: Sheet, g: Range) {
  if ((g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1) > 250_000)
    throw new SheetError('Choose at most 250,000 cells.', '最多揀 250,000 格。');
  if ([...sheet.merges, ...sheet.stuck, ...sheet.locked, ...sheet.pinned, ...sheet.tables.map(t => t.range)].some(x => overlaps(x, g)))
    throw new SheetError('Choose cells outside merged cells, tables and anchored objects.', '請揀合併格、表格同固定物件以外嘅格仔。');
  for (let r = g.r1; r <= g.r2; r++) if (sheet.rows.get(r)?.hidden)
    throw new SheetError('Show the hidden rows before changing this selection.', '請先顯示揀選範圍入面收埋咗嘅列。');
  for (let c = g.c1; c <= g.c2; c++) if (sheet.cols.get(c)?.hidden)
    throw new SheetError('Show the hidden columns first.', '請先顯示收埋咗嘅欄。');
}

/** Compare typed values, not rounded display text. Keep the first row in each group. */
export function duplicateRows(sheet: Sheet, range: Range): number[] {
  const g = normal(range);
  check(sheet, g);
  const seen = new Set<string>(), duplicates: number[] = [];
  for (let r = g.r1; r <= g.r2; r++) {
    const values = [];
    for (let c = g.c1; c <= g.c2; c++) {
      const cell = sheet.cells.get(keyOf(r, c));
      if (cell?.fx || cell?.note || cell?.orig || cell?.f !== undefined)
        throw new SheetError('Choose plain data without formulas or annotations.', '請揀冇公式同註解嘅普通資料。');
      values.push(cell?.v ?? null);
    }
    if (values.every(v => v === null)) continue;
    const key = JSON.stringify(values);
    if (seen.has(key)) duplicates.push(r);
    else seen.add(key);
  }
  return duplicates;
}

/** Plan every destination before changing anything. Fields always remain literal text. */
export function splitFields(sheet: Sheet, range: Range, separator: string): Input[] {
  const g = normal(range);
  if (g.c1 !== g.c2 || ![',', ';', '|', '\t', ' '].includes(separator))
    throw new SheetError('Select text in one column.', '請揀一欄文字。');
  check(sheet, g);
  const changes: Input[] = [];
  let last = g.c1;
  for (let r = g.r1; r <= g.r2; r++) {
    const cell = sheet.cells.get(keyOf(r, g.c1));
    if (!cell || cell.v === null) continue;
    if (cell.f !== undefined || cell.fx || cell.note || cell.orig || typeof cell.v !== 'string')
      throw new SheetError('Split plain text only. Formulas and numbers were left unchanged.', '只可以拆開純文字。公式同數字冇改動。');
    if (!cell.v.includes(separator)) continue;
    let fields: string[][];
    try { fields = parseCsv(cell.v, separator, 2); } catch { throw new SheetError('Check the quotation marks.', '請檢查引號。'); }
    if (fields.length !== 1) throw new SheetError('Quote line breaks inside a field.', '欄位入面有換行，請用引號括住。');
    if (fields[0].length < 2) continue;
    last = Math.max(last, g.c1 + fields[0].length - 1);
    if (last >= MAX_COLS || changes.length + fields[0].length > 250_000)
      throw new SheetError('The result is too wide or too large.', '結果太闊或者太大。');
    for (const [i, value] of fields[0].entries()) {
      const c = g.c1 + i, other = sheet.cells.get(keyOf(r, c));
      if (i && other && (other.v !== null || other.f !== undefined || other.note || other.fx || other.orig))
        throw new SheetError('Clear the destination cells first. Nothing was overwritten.', '請先清空右邊嘅格仔。冇覆寫任何資料。');
      changes.push({ r, c, value: value || null });
    }
  }
  check(sheet, { ...g, c2: last });
  return changes;
}
