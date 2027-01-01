// Sheets of rows: Excel, OpenDocument, comma or tab separated text, and Parquet. Only the first rows and
// columns are read and drawn, and the preview says so.
import { Compressors, FileMetaData, parquetMetadataAsync, parquetReadObjects } from 'hyparquet';
import { parquetHeader } from 'hyparquet/src/column.js';
import { snappyUncompress } from 'hyparquet/src/snappy.js';
import { tp } from '../../i18n';
import { unpack } from '../../kit/unpack';
import { parseCsv } from '../../tools/convert/data';
import { commentsNote, leftOut, sheetWithin } from './limit';
import { damaged, Src, tooLarge } from './source';
import { all, bare, Node, odfText, paragraphs, words, xml } from './xml';
import { openZip, unsealed, Zip } from './zip';

export interface Sheet { name: string; rows: string[][]; more: boolean; /** On the last one shown: sheets after it are left out, as there are too many, or the file was only read in part. */ later?: 'many' | 'cut'; /** Not read yet: a sheet is read when its tab is opened. */ unread?: boolean; /** Why it could not be read. */ wrong?: string; /** Part of it is left out of the drawing. */ over?: boolean; /** Some cells name a word past the part of the list that is read. */ unworded?: boolean; /** Something floats over its cells, which is not shown. */ floats?: boolean; /** It holds comments, which are not shown. */ commented?: boolean }
export const ROWS = 200, COLUMNS = 50, SHEETS = 20;
const CELL = 500, PART = 8 << 20, SHEET_PART = 2 << 20, SHARED = 32 << 20;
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

/** Up to and with the last line end, whichever kind the file uses. */
const wholeLines = (t: string) => t.slice(0, Math.max(t.lastIndexOf('\n'), t.lastIndexOf('\r')) + 1);

export function textSheet(text: string, sep: string, cut = false, name = ''): Sheet {
  let t = cut ? wholeLines(text) : text;
  let rows: string[][];
  // One row more than is shown says whether there are more.
  try { rows = parseCsv(t, sep, ROWS + 1); }
  catch {
    // Cut in the middle of a quoted cell: the last quote and what follows it are left out.
    if (!cut) throw damaged();
    t = t.slice(0, t.lastIndexOf('"'));
    try { rows = parseCsv(wholeLines(t), sep, ROWS + 1); } catch { throw damaged(); }
  }
  const more = cut || rows.length > ROWS || rows.some((r) => r.length > COLUMNS);
  return sheetWithin({ name, rows: squared(rows.slice(0, ROWS).map((r) => r.slice(0, COLUMNS).map(short))), more });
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

/** The text up to the end of the row after the last one shown, what follows, and the namespace prefix. */
function firstRows(text: string, row: RegExp): { head: string; rest: string; prefix: string } {
  let n = 0;
  for (let m = row.exec(text); m; m = row.exec(text)) if (++n > ROWS) return { head: text.slice(0, row.lastIndex), rest: text.slice(row.lastIndex), prefix: m[1] ?? m[2] ?? '' };
  return { head: text, rest: '', prefix: '' };
}

const written = (n: Node): string => n.kids.map((k) => (k.tag === 't' ? words(k) : k.tag === 'rPh' ? '' : written(k))).join('');

/** The words of a workbook's list at the places asked for, parsing those alone. */
function listedWords(text: string, asked: Set<number>): Map<number, string> {
  const start = /<(?:[\w.-]+:)?si(?=[\s/>])/g, starts: number[] = [], parts: string[] = [], found: number[] = [];
  let last = -1; for (const i of asked) if (i > last) last = i;
  for (let m = start.exec(text); m && starts.length <= last + 1; m = start.exec(text)) starts.push(m.index);
  for (const i of asked) {
    if (!(i >= 0 && i < starts.length)) continue;
    const one = text.slice(starts[i], starts[i + 1] ?? text.length), end = /<\/(?:[\w.-]+:)?si\s*>/.exec(one);
    const entry = end ? one.slice(0, end.index + end[0].length) : /^<[^<>]*\/>/.exec(one)?.[0];
    if (entry) { parts.push(entry); found.push(i); }
  }
  // The reading guide written over East Asian words (rPh) is not part of them.
  const read = all(bare(xml(`<sst>${parts.join('')}</sst>`)), 'si');
  return new Map(found.map((place, i) => [place, read[i] ? written(read[i]) : '']));
}

const unread = (name: string): Sheet => ({ name, rows: [], more: false, unread: true });

/** The names of the sheets, and the rows of the one numbered `on`. */
export async function xlsxSheets(s: Src, on = 0): Promise<Sheet[]> {
  // Some programs write every element with a namespace prefix, so names are compared without it.
  const z = await openZip(s), part = (b: Uint8Array | string) => bare(xml(b)), book = part(await z.take('xl/workbook.xml', PART));
  const entries = all(book, 'sheets').flatMap((x) => all(x, 'sheet')); if (!entries.length) throw damaged();
  const out = entries.slice(0, SHEETS).map((e) => unread(short(e.at.name ?? '')));
  if (entries.length > SHEETS) out[out.length - 1].later = 'many';
  const entry = entries[on]; if (!entry || !out[on]) throw damaged();
  const links = new Map(all(part(await z.take('xl/_rels/workbook.xml.rels', PART)), 'Relationship').map((r) => [r.at.Id, r.at.Target]));
  // The relationship prefix is usually r, but any name may be bound to it.
  const id = Object.entries(entry.at).find(([k]) => k.endsWith(':id'))?.[1], target = links.get(id ?? '') ?? '';
  const whole = await prefix(z, target.startsWith('/') ? target.slice(1) : `xl/${target}`, SHEET_PART, 'row', (p) => `</${p}sheetData></${p}worksheet>`);
  // Parsing stops after the rows that are shown.
  // Only up to the end of the sheet's own rows: what follows may hold other elements named row.
  const after = whole.text.search(/<\/(?:[\w.-]+:)?sheetData\s*>/), first = firstRows(after < 0 ? whole.text : whole.text.slice(0, after), /<\/((?:[\w.-]+:)?)row>|<((?:[\w.-]+:)?)row(?:\s[^<>]*)?\/>/g);
  const text = first.rest ? `${first.head}</${first.prefix}sheetData></${first.prefix}worksheet>` : whole.text;
  const rows: Node[][] = []; let more = whole.cut, next = 0;
  // Only the rows of the sheet itself: a drawing's anchor has elements named row too.
  for (const r of all(part(text), 'sheetData').flatMap((d) => d.kids.filter((k) => k.tag === 'row'))) {
    const y = r.at.r ? Number(r.at.r) - 1 : next; next = y + 1;
    if (!(y >= 0 && y < ROWS)) { more = true; continue; }
    const row: Node[] = (rows[y] = []); let after = 0;
    for (const c of r.kids.filter((k) => k.tag === 'c')) {
      const x = c.at.r ? column(c.at.r) : after; after = x + 1;
      if (x >= 0 && x < COLUMNS) row[x] = c; else more = true;
    }
  }
  const valueOf = (c: Node) => { const v = c.kids.find((k) => k.tag === 'v'); return v ? words(v) : ''; };
  const asked = new Set(rows.flatMap((r) => (r ?? []).filter((c) => c?.at.t === 's').map((c) => Number(valueOf(c)))));
  const list = asked.size ? await z.head('xl/sharedStrings.xml', SHARED) : { bytes: new Uint8Array(0), cut: false };
  const shared = listedWords(new TextDecoder().decode(list.bytes), asked);
  const styles = part(await z.take('xl/styles.xml', PART));
  const from1904 = /^(1|true)$/.test(all(book, 'workbookPr')[0]?.at.date1904 ?? '');
  const codes = new Map(all(styles, 'numFmts').flatMap((x) => all(x, 'numFmt')).map((f) => [Number(f.at.numFmtId), f.at.formatCode ?? '']));
  const known = new Map<number, ReturnType<typeof formatted>>();
  const styled = (id: number) => { if (!known.has(id)) known.set(id, formatted(codes.get(id) ?? BUILT_IN[id] ?? '', from1904)); return known.get(id); };
  const shows = all(styles, 'cellXfs').flatMap((x) => x.kids.filter((k) => k.tag === 'xf')).map((x) => styled(Number(x.at.numFmtId)));
  let unworded = false;
  const cell = (c: Node): string => {
    const raw = valueOf(c), t = c.at.t;
    if (t === 's') { const found = shared.get(Number(raw)); if (found === undefined && list.cut) unworded = true; return found ?? '…'; }
    if (t === 'inlineStr') return written(c);
    if (t === 'b') return raw === '1' ? 'TRUE' : 'FALSE';
    const show = raw && t !== 'str' && t !== 'e' ? shows[Number(c.at.s ?? -1)] : undefined;
    return show ? show(Number(raw)) : raw;
  };
  const drawn = squared(rows.map((r) => Array.from(r ?? [], (c) => (c ? short(cell(c)) : ''))));
  // Charts, pictures and text boxes lie in a part of their own, named after the rows.
  const floats = (await drawnOver(z, target.startsWith('/') ? target.slice(1) : `xl/${target}`, whole.text.slice(Math.max(0, after)))) || undefined;
  out[on] = { name: out[on].name, later: out[on].later, rows: drawn, more, unworded: unworded || undefined, floats };
  return out;
}

/** Whether the drawing a sheet points to holds anything, as programs also write drawings that are empty.
 *  One that cannot be found or read to its end counts, so nothing is called empty by mistake. */
async function drawnOver(z: Zip, sheet: string, tail: string): Promise<boolean> {
  const element = /<(?:[\w.-]+:)?drawing(?=[\s/>])[^<>]*>/.exec(tail)?.[0];
  if (!element) return false;
  const id = /\bid="([^"]*)"/.exec(element)?.[1];
  const at = sheet.lastIndexOf('/') + 1, folder = sheet.slice(0, at);
  const rels = bare(xml(new TextDecoder().decode((await z.head(`${folder}_rels/${sheet.slice(at)}.rels`, 1 << 20)).bytes)));
  const to = all(rels, 'Relationship').find((r) => r.at.Id === id)?.at.Target;
  if (!to) return true;
  const path: string[] = [];
  for (const p of (to.startsWith('/') ? to : folder + to).split('/')) if (p === '..') path.pop(); else if (p && p !== '.') path.push(p);
  const drawing = await z.head(path.join('/'), 1 << 20);
  return !drawing.bytes.length || drawing.cut || /<(?:[\w.-]+:)?(?:sp|pic|graphicFrame|grpSp|cxnSp|contentPart)[\s/>]/.test(new TextDecoder().decode(drawing.bytes));
}

/** Where each sheet of an OpenDocument workbook begins and ends, found without parsing it. */
function tablesIn(text: string): { open: string; from: number; to: number }[] {
  const tag = /<table:table(?=[\s/>])[^<>]*>|<\/table:table\s*>/g, out: { open: string; from: number; to: number }[] = [];
  let depth = 0;
  for (let m = tag.exec(text); m; m = tag.exec(text)) {
    if (m[0][1] === '/') { if (depth && !--depth) out[out.length - 1].to = tag.lastIndex; continue; }
    const empty = m[0].endsWith('/>');
    if (!depth) out.push({ open: m[0], from: m.index, to: empty ? tag.lastIndex : text.length });
    if (!empty) depth++;
  }
  return out;
}

export async function odsSheets(s: Src, on = 0): Promise<Sheet[]> {
  const z = await openZip(s); await unsealed(z); if (!z.has('content.xml')) throw damaged();
  const part = await prefix(z, 'content.xml', PART, 'table:table-row', () => '</table:table>');
  const tables = tablesIn(part.text); if (!tables.length) throw part.cut && !part.text ? tooLarge(PART) : damaged();
  const out = tables.slice(0, SHEETS).map((t) => unread(short(all(xml(t.open.endsWith('/>') ? t.open : `${t.open}</table:table>`), 'table:table')[0]?.at['table:name'] ?? '')));
  if (tables.length > SHEETS) out[out.length - 1].later = 'many'; else if (part.cut) out[out.length - 1].later = 'cut';
  const table = tables[on]; if (!table || !out[on]) throw damaged();
  const first = firstRows(part.text.slice(table.from, table.to), /<\/table:table-row\s*>|<table:table-row(?:\s[^<>]*)?\/>/g);
  const t = xml(first.rest ? `${first.head}</table:table>` : first.head);
  const rows: string[][] = []; let empty = 0;
  let more = (part.cut && on === tables.length - 1) || /<text:p|office:value=/.test(first.rest);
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
    for (let i = 0; i < Math.min(empty, ROWS); i++) if (rows.length < ROWS) rows.push([]); else more = true;
    empty = 0;
    for (let i = 0; i < Math.min(times, ROWS); i++) if (rows.length < ROWS) rows.push(row); else more = true;
  }
  const own = part.text.slice(table.from, table.to);
  // An empty frame or group shows nothing.
  const floats = /<draw:(?:custom-shape|rect|ellipse|line|path|polygon|connector)[\s/>]|<draw:frame(?=[\s>])[^<>]*(?<!\/)>(?!\s*<\/draw:frame>)/.test(own) || undefined;
  out[on] = { name: out[on].name, later: out[on].later, rows: squared(rows), more, floats, commented: /<office:annotation[\s/>]/.test(own) || undefined };
  return out;
}

const BUDGET = 64 << 20, UNPACKED = 128 << 20, VALUES = 5_000_000;
const value = (v: unknown, worded: string): string => (v === null || v === undefined ? '' : v instanceof Date ? v.toISOString() : v instanceof Uint8Array ? worded.replace('#', String(v.length)) : typeof v === 'object' ? JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? String(x) : x)) : String(v));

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
export async function parquetSheets(s: Src, worded: string): Promise<Sheet[]> {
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
    return [{ name: '', rows: [heads.map(short), ...rows.map((r) => heads.map((h) => short(value(r[h], worded))))], more: total > rows.length || Object.keys(rows[0] ?? {}).length > COLUMNS }];
  } catch { if (over) throw tooLarge(UNPACKED); throw damaged(); }
}

export function sheetNote(sheets: Sheet[]): string | undefined {
  const later = sheets[sheets.length - 1]?.later;
  return [
    sheets.some((x) => x.more) ? tp(`Only the first ${ROWS} rows and ${COLUMNS} columns are shown, or less for a very large sheet.`, `淨係顯示頭 ${ROWS} 行同 ${COLUMNS} 欄，好大嘅表會再少啲。`) : '',
    sheets.some((x) => x.over) ? leftOut() : '',
    sheets.some((x) => x.commented) ? commentsNote() : '',
    sheets.some((x) => x.floats) ? tp('Charts, pictures and text boxes on sheets are not shown.', '工作表上面嘅圖表、圖同文字方塊冇顯示。') : '',
    sheets.some((x) => x.unworded) ? tp('Some cells show … because the workbook’s list of words is too large to read whole.', '有啲格淨係顯示 …，因為本活頁簿嘅文字清單太大，讀唔晒。') : '',
    later === 'many' ? tp(`Only the first ${SHEETS} sheets are shown. Later sheets are left out.`, `淨係顯示頭 ${SHEETS} 張工作表，之後嘅工作表冇顯示。`)
      : later === 'cut' ? tp('Only the start of this file was read, so any later sheets are not shown.', '淨係讀咗呢個檔嘅開頭，所以之後嘅工作表（如果有）唔會顯示。') : '',
  ].filter(Boolean).join(' ') || undefined;
}
