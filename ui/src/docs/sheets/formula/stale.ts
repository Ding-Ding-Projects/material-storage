// What the last calculation of each workbook left marked, for those who only have the workbook,
// such as saving it as text.
import { Sheet, Workbook, colOf, keyOf, refName, rowOf } from '../model';

export const STALE = new WeakMap<Workbook, Set<number>>();

export const nodeId = (sheet: number, key: number) => sheet * 2 ** 35 + key;

/** The cells of one sheet whose value may be out of date, as "A1", row by row. */
export function staleCells(wb: Workbook, index = 0): string[] {
  const sheet: Sheet | undefined = wb.sheets[index], stale = STALE.get(wb);
  if (!sheet || !stale) return [];
  const base = nodeId(sheet.id, 0), end = base + keyOf(1_048_575, 16_383);
  const keys: number[] = [];
  for (const id of stale) if (id >= base && id <= end) keys.push(id - base);
  return keys.sort((a, b) => a - b).map((k) => refName(rowOf(k), colOf(k)));
}
