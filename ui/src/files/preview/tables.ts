// Sheets of rows: Excel, OpenDocument, comma or tab separated text, and Parquet. Only the first rows and
// columns are read and drawn, and the preview says so.
import { Compressors, FileMetaData, parquetMetadataAsync, parquetReadObjects } from 'hyparquet';
import { parquetHeader } from 'hyparquet/src/column.js';
import { snappyUncompress } from 'hyparquet/src/snappy.js';
import { tp } from '../../i18n';
import { unpack } from '../../kit/unpack';
import { parseCsv } from '../../tools/convert/data';
import { damaged, Src, tooLarge } from './source';
import { all, bare, Node, odfText, paragraphs, words, xml } from './xml';
import { openZip, Zip } from './zip';

export interface Sheet { name: string; rows: string[][]; more: boolean; /** On the last one shown: sheets after it are left out, as there are too many, or the file was only read in part. */ later?: 'many' | 'cut' }
export const ROWS = 200, COLUMNS = 50, SHEETS = 20;
const CELL = 500, PART = 8 << 20, SHEET_PART = 2 << 20;
const short = (s: string) => (s.length > CELL ? `${s.slice(0, CELL)}…` : s);

/** The start of a large XML part, ending after its last whole element of that name. `close` is given the
 *  namespace prefix that element was written with, and gives what closes the part. */
async function prefix(z: Zip, name: string, most: number, element: string, close: (p: string) => string): Promise<{ text: string; cut: boolean }> {
  const r = await z.head(name, most), text = new TextDecoder().decode(r.bytes);
  if (!r.cut) return { text, cut: false };
  let last: RegExpMatchArray | undefined;
  for (const m of text.matchAll(new RegExp(`</((?:[\\w.-]+:)?)${element}>`, 'g'))) last = m;
  return { text: last ? text.slice(0, last.index! + last[0].length) + close(last[1]) : '', cut: true };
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

// The number formats Excel does not write into the file: dates, times of day and durations. 27 to 58 are the
// ones of East Asian systems, and only those that mean the same on all of them are listed.
const BUILT_IN: Record<number, string> = { 14: 'd', 15: 'd', 16: 'd', 17: 'd', 18: 'h:mm', 19: 'h:mm:ss', 20: 'h:mm', 21: 'h:mm:ss', 22: 'd h', 32: 'h:mm', 33: 'h:mm:ss', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0' };
for (const id of [27, 28, 29, 30, 31, 36, 50, 51, 52, 53, 54, 57, 58]) BUILT_IN[id] = 'd';

/** What a number shown with this format is, and how it is to be written. Nothing for a plain number. */
function formatted(code: string, from1904: boolean): ((v: number) => string) | undefined {
  // Words in quotes, escaped letters and padding say nothing about the kind; only the first section counts.
  const first = code.slice(0, 300).replace(/"[^"]*"|\\.|[_*]./g, '').split(';')[0].replace(/am\/pm|a\/p/gi, '');
  const span = /\[(h+|m+|s+)\]/i.exec(first)?.[1][0].toLowerCase(), f = first.replace(/\[[^\]]*\]/g, '');
  const dated = !span && (/[yd]/i.test(f) || (/m/i.test(f) && !/[hs]/i.test(f)));
  if (!dated && !span && !/[hs]/i.test(f)) return undefined;
  if (dated) return (v) => { const d = new Date(Math.round((v - (from1904 ? 24107 : 25569)) * 86400) * 1000); return Number.isNaN(d.getTime()) ? String(v) : d.toISOString().replace('.000Z', '').replace('T00:00:00', '').replace('T', ' '); };
  const places = Math.min(3, /s\.(0+)/i.exec(f)?.[1].length ?? 0), unit = 10 ** places, seconds = /s/i.test(first);
  const two = (n: number) => String(n).padStart(2, '0');
  return (v) => {
    let n = Math.round(Math.abs(v) * 86400 * unit);
    if (!Number.isSafeInteger(n)) return String(v);
    const sign = span && v < 0 && n ? '-' : '';
    // A time of day is what is left of the day; a duration goes on past it.
    if (!span) n %= 86400 * unit;
    const part = places ? `.${String(n % unit).padStart(places, '0')}` : '', all = Math.floor(n / unit);
    const h = Math.floor(all / 3600), m = Math.floor(all / 60), s = all % 60;
    if (span === 's') return `${sign}${all}${part}`;
    if (span === 'm') return `${sign}${m}:${two(s)}${part}`;
    return `${sign}${span ? h : two(h)}:${two(m % 60)}${seconds || s || places ? `:${two(s)}${part}` : ''}`;
  };
}

export async function xlsxSheets(s: Src): Promise<Sheet[]> {
  // Some programs write every element with a namespace prefix, so names are compared without it.
  const z = await openZip(s), part = (b: Uint8Array | string) => bare(xml(b)), book = part(await z.take('xl/workbook.xml', PART));
  const listed = all(book, 'sheets').flatMap((x) => all(x, 'sheet')); if (!listed.length) throw damaged();
  const links = new Map(all(part(await z.take('xl/_rels/workbook.xml.rels', PART)), 'Relationship').map((r) => [r.at.Id, r.at.Target]));
  const sst = await prefix(z, 'xl/sharedStrings.xml', PART, 'si', (p) => `</${p}sst>`);
  // The reading guide written over East Asian words (rPh) is not part of them.
  const written = (n: Node): string => n.kids.map((k) => (k.tag === 't' ? words(k) : k.tag === 'rPh' ? '' : written(k))).join('');
  const shared = all(part(sst.text), 'si').map(written);
  const styles = part(await z.take('xl/styles.xml', PART));
  const from1904 = /^(1|true)$/.test(all(book, 'workbookPr')[0]?.at.date1904 ?? '');
  const codes = new Map(all(styles, 'numFmts').flatMap((x) => all(x, 'numFmt')).map((f) => [Number(f.at.numFmtId), f.at.formatCode ?? '']));
  const known = new Map<number, ReturnType<typeof formatted>>();
  const styled = (id: number) => { if (!known.has(id)) known.set(id, formatted(codes.get(id) ?? BUILT_IN[id] ?? '', from1904)); return known.get(id); };
  const shows = all(styles, 'cellXfs').flatMap((x) => x.kids.filter((k) => k.tag === 'xf')).map((x) => styled(Number(x.at.numFmtId)));
  const cell = (c: Node): string => {
    const v = c.kids.find((k) => k.tag === 'v'), raw = v ? words(v) : '', t = c.at.t;
    if (t === 's') return shared[Number(raw)] ?? '…';
    if (t === 'inlineStr') return written(c);
    if (t === 'b') return raw === '1' ? 'TRUE' : 'FALSE';
    const show = raw && t !== 'str' && t !== 'e' ? shows[Number(c.at.s ?? -1)] : undefined;
    return show ? show(Number(raw)) : raw;
  };
  const out: Sheet[] = [];
  // Several sheets may name one part: it is unpacked and parsed once.
  const done = new Map<string, { rows: string[][]; more: boolean }>();
  const drawn = async (name: string) => {
    const sheet = await prefix(z, name, SHEET_PART, 'row', (p) => `</${p}sheetData></${p}worksheet>`);
    const rows: string[][] = []; let more = sheet.cut, next = 0;
    // Only the rows of the sheet itself: a drawing's anchor has elements named row too.
    for (const r of all(part(sheet.text), 'sheetData').flatMap((d) => d.kids.filter((k) => k.tag === 'row'))) {
      const y = r.at.r ? Number(r.at.r) - 1 : next; next = y + 1;
      if (!(y >= 0 && y < ROWS)) { more = true; continue; }
      const row: string[] = (rows[y] = []); let after = 0;
      for (const c of r.kids.filter((k) => k.tag === 'c')) {
        const x = c.at.r ? column(c.at.r) : after; after = x + 1;
        if (x >= 0 && x < COLUMNS) row[x] = short(cell(c)); else more = true;
      }
    }
    return { rows: squared(rows), more };
  };
  for (const entry of listed.slice(0, SHEETS)) {
    // The relationship prefix is usually r, but any name may be bound to it.
    const id = Object.entries(entry.at).find(([k]) => k.endsWith(':id'))?.[1], target = links.get(id ?? '') ?? '';
    const name = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
    if (!done.has(name)) done.set(name, await drawn(name));
    out.push({ name: short(entry.at.name ?? ''), ...done.get(name)! });
  }
  if (listed.length > SHEETS) out[out.length - 1].later = 'many';
  return out;
}

export async function odsSheets(s: Src): Promise<Sheet[]> {
  const z = await openZip(s); if (!z.has('content.xml')) throw damaged();
  const part = await prefix(z, 'content.xml', PART, 'table:table-row', () => '</table:table></office:spreadsheet></office:body></office:document-content>');
  const tables = all(xml(part.text), 'table:table'); if (!tables.length) throw part.cut && !part.text ? tooLarge(PART) : damaged();
  const out = tables.slice(0, SHEETS).map((t, index): Sheet => {
    const rows: string[][] = []; let more = part.cut && index === tables.length - 1, empty = 0;
    for (const r of all(t, 'table:table-row')) {
      const row: string[] = []; let x = 0;
      for (const c of r.kids.filter((k) => k.tag === 'table:table-cell' || k.tag === 'table:covered-table-cell')) {
        const times = Number(c.at['table:number-columns-repeated'] ?? 1) || 1, text = paragraphs(c, false).map(odfText).join('\n') || c.at['office:value'] || '';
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
  if (tables.length > SHEETS) out[out.length - 1].later = 'many'; else if (part.cut) out[out.length - 1].later = 'cut';
  return out;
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

export function sheetNote(sheets: Sheet[]): string | undefined {
  const later = sheets[sheets.length - 1]?.later;
  return [
    sheets.some((x) => x.more) ? tp(`Only the first ${ROWS} rows and ${COLUMNS} columns are shown, or less for a very large sheet.`, `淨係顯示頭 ${ROWS} 行同 ${COLUMNS} 欄，好大嘅表會再少啲。`) : '',
    later === 'many' ? tp(`Only the first ${SHEETS} sheets are shown. Later sheets are left out.`, `淨係顯示頭 ${SHEETS} 張工作表，之後嘅工作表冇顯示。`)
      : later === 'cut' ? tp('Only the start of this file was read, so any later sheets are not shown.', '淨係讀咗呢個檔嘅開頭，所以之後嘅工作表（如果有）唔會顯示。') : '',
  ].filter(Boolean).join(' ') || undefined;
}
