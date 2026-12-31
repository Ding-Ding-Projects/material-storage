// Sheets of rows: Excel, OpenDocument, comma or tab separated text, and Parquet. Only the first rows and
// columns are read and drawn, and the preview says so.
import { Compressors, FileMetaData, parquetMetadataAsync, parquetReadObjects } from 'hyparquet';
import { parquetHeader } from 'hyparquet/src/column.js';
import { snappyUncompress } from 'hyparquet/src/snappy.js';
import { tp } from '../../i18n';
import { unpack } from '../../kit/unpack';
import { parseCsv } from '../../tools/convert/data';
import { damaged, Src, tooLarge } from './source';
import { all, Node, words, xml } from './xml';
import { openZip, Zip } from './zip';

export interface Sheet { name: string; rows: string[][]; more: boolean }
export const ROWS = 200, COLUMNS = 50, SHEETS = 20;
const CELL = 500, PART = 8 << 20, SHEET_PART = 2 << 20;
const short = (s: string) => (s.length > CELL ? `${s.slice(0, CELL)}…` : s);

/** The start of a large XML part, ending after its last whole element of that name. */
async function prefix(z: Zip, name: string, most: number, end: string, close: string): Promise<{ text: string; cut: boolean }> {
  const r = await z.head(name, most), text = new TextDecoder().decode(r.bytes);
  if (!r.cut) return { text, cut: false };
  const at = text.lastIndexOf(end);
  return { text: at < 0 ? '' : text.slice(0, at + end.length) + close, cut: true };
}
const width = (rows: string[][]) => rows.reduce((n, r) => Math.max(n, r.length), 0);
/** Every row as wide as the widest, and no empty rows at the end. */
function squared(rows: string[][]): string[][] {
  while (rows.length && !rows[rows.length - 1]?.some(Boolean)) rows.pop();
  const n = width(rows);
  return Array.from(rows, (r) => Array.from({ length: n }, (_, i) => r?.[i] ?? ''));
}

export function textSheet(text: string, sep: string, cut = false, name = ''): Sheet {
  let t = cut ? text.slice(0, text.lastIndexOf('\n') + 1) : text;
  let rows: string[][];
  try { rows = parseCsv(t, sep); }
  catch {
    // Cut in the middle of a quoted cell: the last quote and what follows it are left out.
    if (!cut) throw damaged();
    t = t.slice(0, t.lastIndexOf('"'));
    try { rows = parseCsv(t.slice(0, t.lastIndexOf('\n') + 1), sep); } catch { throw damaged(); }
  }
  const more = cut || rows.length > ROWS || rows.some((r) => r.length > COLUMNS);
  return { name, rows: squared(rows.slice(0, ROWS).map((r) => r.slice(0, COLUMNS).map(short))), more };
}

const column = (ref: string) => [...(/^[A-Z]{1,3}/.exec(ref)?.[0] ?? '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const BUILT_IN_DATES = new Set([14, 15, 16, 17, 22]);

export async function xlsxSheets(s: Src): Promise<Sheet[]> {
  const z = await openZip(s), book = xml(await z.take('xl/workbook.xml', PART));
  const listed = all(book, 'sheet'); if (!listed.length) throw damaged();
  const links = new Map(all(xml(await z.take('xl/_rels/workbook.xml.rels', PART)), 'Relationship').map((r) => [r.at.Id, r.at.Target]));
  const sst = await prefix(z, 'xl/sharedStrings.xml', PART, '</si>', '</sst>'), shared = all(xml(sst.text), 'si').map((x) => all(x, 't').map(words).join(''));
  const styles = xml(await z.take('xl/styles.xml', PART));
  const own = new Set(all(styles, 'numFmt').filter((f) => /[ymdh]/i.test((f.at.formatCode ?? '').slice(0, 300).replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''))).map((f) => Number(f.at.numFmtId)));
  const dates = all(styles, 'cellXfs').flatMap((x) => x.kids.filter((k) => k.tag === 'xf')).map((x) => BUILT_IN_DATES.has(Number(x.at.numFmtId)) || own.has(Number(x.at.numFmtId)));
  const from1904 = /^(1|true)$/.test(all(book, 'workbookPr')[0]?.at.date1904 ?? '');
  const day = (v: number) => { const d = new Date(Math.round((v - (from1904 ? 24107 : 25569)) * 86400) * 1000); return Number.isNaN(d.getTime()) ? String(v) : d.toISOString().replace('.000Z', '').replace('T00:00:00', '').replace('T', ' '); };
  const cell = (c: Node): string => {
    const v = c.kids.find((k) => k.tag === 'v'), raw = v ? words(v) : '', t = c.at.t;
    if (t === 's') return shared[Number(raw)] ?? '…';
    if (t === 'inlineStr') return all(c, 't').map(words).join('');
    if (t === 'b') return raw === '1' ? 'TRUE' : 'FALSE';
    return raw && t !== 'str' && t !== 'e' && dates[Number(c.at.s ?? -1)] ? day(Number(raw)) : raw;
  };
  const out: Sheet[] = [];
  for (const entry of listed.slice(0, SHEETS)) {
    const target = links.get(entry.at['r:id']) ?? '', part = await prefix(z, target.startsWith('/') ? target.slice(1) : `xl/${target}`, SHEET_PART, '</row>', '</sheetData></worksheet>');
    const rows: string[][] = []; let more = part.cut, next = 0;
    for (const r of all(xml(part.text), 'row')) {
      const y = r.at.r ? Number(r.at.r) - 1 : next; next = y + 1;
      if (!(y >= 0 && y < ROWS)) { more = true; continue; }
      const row: string[] = (rows[y] = []); let after = 0;
      for (const c of r.kids.filter((k) => k.tag === 'c')) {
        const x = c.at.r ? column(c.at.r) : after; after = x + 1;
        if (x >= 0 && x < COLUMNS) row[x] = short(cell(c)); else more = true;
      }
    }
    out.push({ name: short(entry.at.name ?? ''), rows: squared(rows), more });
  }
  return out;
}

export async function odsSheets(s: Src): Promise<Sheet[]> {
  const z = await openZip(s); if (!z.has('content.xml')) throw damaged();
  const part = await prefix(z, 'content.xml', PART, '</table:table-row>', '</table:table></office:spreadsheet></office:body></office:document-content>');
  const tables = all(xml(part.text), 'table:table'); if (!tables.length) throw damaged();
  return tables.slice(0, SHEETS).map((t, index) => {
    const rows: string[][] = []; let more = part.cut && index === tables.length - 1, empty = 0;
    for (const r of all(t, 'table:table-row')) {
      const row: string[] = []; let x = 0;
      for (const c of r.kids.filter((k) => k.tag === 'table:table-cell' || k.tag === 'table:covered-table-cell')) {
        const times = Number(c.at['table:number-columns-repeated'] ?? 1) || 1, text = all(c, 'text:p').map(words).join('\n') || c.at['office:value'] || '';
        if (text) { for (let i = 0; i < Math.min(times, COLUMNS); i++) if (x + i < COLUMNS) row[x + i] = short(text); else more = true; if (x >= COLUMNS) more = true; }
        x += times;
      }
      // Sheets end with a million empty rows written as one, so empty rows are only kept when something follows.
      const times = Number(r.at['table:number-rows-repeated'] ?? 1) || 1;
      if (!row.length) { empty += times; continue; }
      for (let i = 0; i < Math.min(empty, ROWS); i++) if (rows.length < ROWS) rows.push([]);
      empty = 0;
      for (let i = 0; i < Math.min(times, ROWS); i++) if (rows.length < ROWS) rows.push(row); else more = true;
    }
    return { name: short(t.at['table:name'] ?? ''), rows: squared(rows), more };
  });
}

const BUDGET = 64 << 20, UNPACKED = 128 << 20, VALUES = 5_000_000;
const value = (v: unknown): string => (v === null || v === undefined ? '' : v instanceof Date ? v.toISOString() : v instanceof Uint8Array ? tp(`(${v.length} bytes)`, `（${v.length} 個 byte）`) : typeof v === 'object' ? JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? String(x) : x)) : String(v));

/** Reads the heading of every page that will be unpacked and refuses those that claim too much: the reader
 *  sets aside room by what a page says about itself. */
async function claims(s: Src, metadata: FileMetaData): Promise<void> {
  let rows = 0, values = 0, room = 0;
  for (const group of metadata.row_groups) {
    if (rows >= ROWS) return;
    rows += Number(group.num_rows);
    for (const { meta_data: m } of group.columns) {
      if (!m) continue;
      const length = Number(m.total_compressed_size);
      if (!(length >= 0 && length <= BUDGET)) throw tooLarge(BUDGET);
      const b = await s.read(Number(m.dictionary_page_offset || m.data_page_offset), length), reader = { view: new DataView(b.buffer, b.byteOffset, b.byteLength), offset: 0 };
      const flat = m.path_in_schema.length === 1;
      let seen = 0;
      while (reader.offset < b.length - 1 && !(flat && seen >= ROWS)) {
        const h = parquetHeader(reader), data = h.data_page_header?.num_values ?? h.data_page_header_v2?.num_values;
        const count = data ?? h.dictionary_page_header?.num_values ?? 0;
        values += count; room += h.uncompressed_page_size; seen += data ?? 0;
        if (!(count >= 0 && values <= VALUES && h.uncompressed_page_size >= 0 && room <= UNPACKED)) throw tooLarge(UNPACKED);
        if (!(h.compressed_page_size >= 0)) throw damaged();
        reader.offset += h.compressed_page_size;
      }
    }
  }
}

/** Only the list at the end and the parts that hold the first rows are read. */
export async function parquetSheets(s: Src): Promise<Sheet[]> {
  let used = 0, over = false;
  const file = { byteLength: s.size, slice: async (a: number, b = s.size) => { const from = a < 0 ? s.size + a : a; used += b - from; if (used > BUDGET) { over = true; throw tooLarge(BUDGET); } return (await s.read(from, b - from)).slice().buffer as ArrayBuffer; } };
  // Every unpacker counts what it is asked to make room for, before it makes it.
  let made = 0;
  const counted = Object.fromEntries(Object.entries({ ...unpack, SNAPPY: (input: Uint8Array, length: number) => { const out = new Uint8Array(length); snappyUncompress(input, out); return out; } })
    .map(([codec, f]) => [codec, (input: Uint8Array, length: number) => { if (!(length >= 0) || (made += length) > UNPACKED) { over = true; throw tooLarge(UNPACKED); } return f!(input, length); }])) as Compressors;
  try {
    const metadata = await parquetMetadataAsync(file), total = Number(metadata.num_rows);
    await claims(s, metadata).catch((e) => { if ((e as Error).message !== damaged().message) over = true; throw e; });
    const rows = await parquetReadObjects({ file, metadata, compressors: counted, rowStart: 0, rowEnd: Math.min(ROWS, total) });
    const names = metadata.schema.slice(1, 1 + (metadata.schema[0].num_children ?? 0)).map((c) => c.name);
    const heads = (rows.length ? Object.keys(rows[0]) : names).slice(0, COLUMNS);
    return [{ name: '', rows: [heads.map(short), ...rows.map((r) => heads.map((h) => short(value(r[h]))))], more: total > rows.length || Object.keys(rows[0] ?? {}).length > COLUMNS }];
  } catch { if (over) throw tooLarge(UNPACKED); throw damaged(); }
}

export const sheetNote = (sheets: Sheet[]): string | undefined => (sheets.some((x) => x.more) ? tp(`Only the first ${ROWS} rows and ${COLUMNS} columns are shown, or less for a very large sheet.`, `淨係顯示頭 ${ROWS} 行同 ${COLUMNS} 欄，好大嘅表會再少啲。`) : undefined);
