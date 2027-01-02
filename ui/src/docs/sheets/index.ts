// The sheet editor's engine: open a file, change it through the editor, save it again, and mount a
// plain grid on it.
import { Format, SheetError, Workbook, createWorkbook, LIMITS } from './model';
import { readPackage, writePackage } from './io/package';
import { pack, slowly } from './io/slowly';
import { Steps, bit, finish } from './steps';
import { sameCharts } from './io/xlsx-charts';
import { readDelimited, writeDelimited } from './io/csv';
import { readOds } from './io/ods';
import { odsParts } from './io/ods-write';
import { XlsxMeta, readXlsxPackage } from './io/xlsx-read';
import { xlsxParts } from './io/xlsx-write';

const XLSX = new WeakMap<Workbook, XlsxMeta>();

/** The format of a file, from its name and its first bytes. */
export function formatOf(bytes: Uint8Array, name: string): Format {
  const end = name.toLowerCase().split('.').pop() ?? '';
  const zipped = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (/^(xlsx|xlsm|xltx|xltm)$/.test(end)) return 'xlsx';
  if (/^(ods|ots)$/.test(end)) return 'ods';
  if (end === 'tsv' || end === 'tab') return 'tsv';
  if (end === 'csv') return 'csv';
  if (end === 'xls' || end === 'xlsb') throw new SheetError(`The old .${end} format cannot be opened. Save the file as .xlsx first.`, `舊版 .${end} 格式開唔到。請先另存做 .xlsx。`);
  if (!zipped) return 'csv';
  // An OpenDocument file names its type in its first entry.
  return new TextDecoder('latin1').decode(bytes.subarray(0, 100)).includes('opendocument.spreadsheet') ? 'ods' : 'xlsx';
}

export const open = (bytes: Uint8Array, name: string): Workbook => finish(opening(bytes, name));
/** The same, read without holding up the page. */
export const openBeside = (bytes: Uint8Array, name: string): Promise<Workbook> => bit(opening(bytes, name));

function* opening(bytes: Uint8Array, name: string): Steps<Workbook> {
  if (bytes.length > LIMITS.fileBytes) throw new SheetError('This file is too large to open here.', '呢個檔案太大，喺呢度開唔到。');
  const format = formatOf(bytes, name);
  if (format === 'csv' || format === 'tsv') {
    const wb = yield* readDelimited(bytes, format, name);
    wb.source = { bytes: bytes.slice(), files: {} };
    return wb;
  }
  const source = bytes.slice();
  const files = readPackage(source);
  yield;
  if (format === 'ods') return yield* readOds(files, source);
  const wb = createWorkbook('xlsx', []);
  wb.dirty = false;
  wb.source = { bytes: source, files };
  XLSX.set(wb, yield* readXlsxPackage(files, wb));
  return wb;
}

/**
 * The workbook as a file, in its own format unless another is asked for. An unchanged workbook gives
 * back the bytes it was opened from. A CSV or TSV holds only the sheet named by `sheet`.
 */
export function save(wb: Workbook, format: Format = wb.format, sheet = 0): Uint8Array {
  if (format === wb.format && !wb.dirty && wb.source) return wb.source.bytes.slice();
  if (format === 'csv' || format === 'tsv') return writeDelimited(wb, format, sheet);
  if (format === 'ods') return writePackage(odsParts(wb));
  return writePackage(finish(xlsxParts(wb, XLSX.get(wb))));
}

/** The same file, written beside the work on the page. It is the workbook as it is now, whatever is changed meanwhile. */
export function saveBeside(wb: Workbook): Promise<Uint8Array> {
  const plain = wb.format === 'csv' || wb.format === 'tsv' || (!wb.dirty && wb.source);
  // Cells and lines are put in the place of others, never changed themselves, so a copy of the lists is enough.
  if (plain) return Promise.resolve(save(wb));
  if (wb.format === 'ods') return Promise.resolve(pack(odsParts(wb)));
  const now: Workbook = { ...wb, styles: [...wb.styles], sheets: wb.sheets.map((s) => ({ ...s, cells: new Map(s.cells) })) };
  sameCharts(now, wb);
  return slowly(xlsxParts(now, XLSX.get(wb)));
}

export * from './model';
export { Editor, checkSheetName } from './commands';
export { parseInput, checkFormula } from './typed';
export type { Clip, Input, SortKey, StylePatch } from './commands';
export { Engine } from './formula/engine';
export { staleCells, staleNotice } from './formula/stale';
export type { Report } from './formula/engine';
export { FUNCTIONS } from './formula/functions';
export { formatValue, toSerial, fromSerial, isDateFormat } from './format';
