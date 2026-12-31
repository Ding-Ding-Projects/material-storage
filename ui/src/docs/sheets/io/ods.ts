// Reading OpenDocument spreadsheets. What was read from each row and column element is noted, so
// that saving can tell what was edited and keep the rest of the file as it was (ods-write.ts).
import { Borders, Cell, CellError, LIMITS, Line, MAX_COLS, MAX_ROWS, Range, Sheet, SheetError, Style, Value, Workbook, colIndex, colOf, keyOf, newSheet, rowOf } from '../model';
import { XNode, find, kid, kids, textOf } from '../xml';
import { parseDate } from '../format';
import { Entries, part } from './package';
import { fromOdf } from './ods-formula';
import { addresses } from './ods-address';
import { colour } from './common';

/** One row element as it was read: the line and the cells the model was given from it. */
export interface RowRecord {
  line?: Line;
  /** How many of the element's repeats were given that line. */
  taken: number;
  /** By the order of the cell elements; absent when the row's cells were not taken. */
  cells?: (Cell | null)[];
}
export interface TableRecord { index: number; rows: RowRecord[]; cols: { line?: Line; taken: number }[]; merges: Range[] }
export interface OdsMeta {
  styleNames: Map<number, string>;
  styleCount: number;
  names: Workbook['names'];
  /** Each sheet's table as it was read, by sheet id. */
  tables: Map<number, TableRecord>;
}
export const META = new WeakMap<Workbook, OdsMeta>();

const pixels = (length: string | undefined) => {
  const m = /^([\d.]+)(cm|mm|in|pt|px)$/.exec(length ?? '');
  return m ? Math.round(Number(m[1]) * { cm: 96 / 2.54, mm: 96 / 25.4, in: 96, pt: 96 / 72, px: 1 }[m[2] as 'cm']) : undefined;
};

// Number formats are elements of their own; this writes one as the format code used elsewhere.
function formatCode(n: XNode): string {
  const literal = (s: string) => (/^[$\-+/():!^&'~{}<>= .,%€£¥]*$/.test(s) ? s : `"${s.replace(/"/g, '')}"`);
  if (n.local === 'boolean-style') return 'General';
  return kids(n).map((k) => {
    const long = k.attrs['number:style'] === 'long';
    switch (k.local) {
      case 'text': return literal(textOf(k));
      case 'currency-symbol': return `"${textOf(k)}"`;
      case 'text-content': return '@';
      case 'number': case 'scientific-number': {
        const decimals = Number(k.attrs['number:decimal-places'] ?? 0);
        const ints = Number(k.attrs['number:min-integer-digits'] ?? 1);
        const base = k.attrs['number:grouping'] === 'true' ? (ints > 1 ? '#,#00' : '#,##0') : '0'.repeat(Math.max(1, Math.min(ints, 30)));
        const tail = decimals > 0 ? `.${'0'.repeat(Math.min(decimals, 30))}` : '';
        return k.local === 'number' ? base + tail : `${base}${tail}E+00`;
      }
      case 'year': return long ? 'yyyy' : 'yy';
      case 'month': return k.attrs['number:textual'] === 'true' ? (long ? 'mmmm' : 'mmm') : long ? 'mm' : 'm';
      case 'day': return long ? 'dd' : 'd';
      case 'day-of-week': return long ? 'dddd' : 'ddd';
      case 'hours': return long ? 'hh' : 'h';
      case 'minutes': return long ? 'mm' : 'm';
      case 'seconds': return long ? 'ss' : 's';
      case 'am-pm': return 'AM/PM';
      default: return '';
    }
  }).join('') || 'General';
}

export const SIDES = ['top', 'right', 'bottom', 'left'] as const;
function readStyle(style: XNode, formats: Map<string, string>): Style {
  const out: Style = { numFmt: formats.get(style.attrs['style:data-style-name']) ?? 'General' };
  const text = kid(style, 'text-properties')?.attrs ?? {}, cell = kid(style, 'table-cell-properties')?.attrs ?? {}, para = kid(style, 'paragraph-properties')?.attrs ?? {};
  if (text['fo:font-weight'] === 'bold') out.bold = true;
  if (text['fo:font-style'] === 'italic') out.italic = true;
  if (text['style:text-underline-style'] && text['style:text-underline-style'] !== 'none') out.underline = true;
  out.color = colour(text['fo:color']);
  if (out.color === '#000000') delete out.color;
  out.fill = colour(cell['fo:background-color']);
  const border: Borders = {};
  for (const side of SIDES) {
    const value = cell[`fo:border-${side}`] ?? cell['fo:border'];
    if (value && value !== 'none') {
      const [width, kind] = value.split(/\s+/);
      border[side] = { style: kind === 'dashed' || kind === 'dotted' || kind === 'double' ? kind : (parseFloat(width) > 1.5 ? 'medium' : 'thin'), color: colour(value.split(/\s+/)[2]) };
    }
  }
  if (Object.keys(border).length) out.border = border;
  const align = para['fo:text-align'];
  if (align === 'center') out.align = 'center';
  if (align === 'end' || align === 'right') out.align = 'right';
  if (align === 'start' || align === 'left') out.align = 'left';
  if (cell['fo:wrap-option'] === 'wrap') out.wrap = true;
  return out;
}

/** The most spaces that `text:s` counts may stand for in one file. */
const SPACES = 10_000_000;

/** The words of a cell, without its comment. `spent` counts the spaces written out for the whole file. */
function cellText(cell: XNode, spent = { spaces: 0 }): string {
  let size = 0;
  const walk = (n: XNode): string => n.kids.map((k) => {
    if (typeof k === 'string') return k;
    if (k.local === 's') { const many = Math.min(LIMITS.text, Number(k.attrs['text:c'] ?? 1) || 1); size += many; spent.spaces += many; if (size > 1_000_000 || spent.spaces > SPACES) throw new SheetError('A cell in this file holds too much text.', '呢個檔案入面嘅文字太多，開唔到。'); return ' '.repeat(many); }
    if (k.local === 'tab') return '\t';
    if (k.local === 'line-break') return '\n';
    return k.local === 'annotation' ? '' : walk(k);
  }).join('');
  return kids(cell, 'p').map(walk).join('\n');
}

/** Rows or columns wherever grouping has put them. */
export function lines(table: XNode, item: string, out: XNode[] = []): XNode[] {
  for (const k of kids(table)) {
    if (k.local === item) out.push(k);
    else if (k.local === `${item}s` || k.local === `${item}-group` || k.local === `${item === 'table-row' ? 'table-header-rows' : 'table-header-columns'}`) lines(k, item, out);
  }
  return out;
}
const isLine = (n: XNode) => /^table-(header-)?(row|column)(s|-group)?$/.test(n.local);
export const isCell = (n: XNode) => n.local === 'table-cell' || n.local === 'covered-table-cell';
export const spanOf = (n: XNode, name: string) => Math.max(1, Number(n.attrs[name] ?? 1) || 1);

export function readOds(files: Entries, bytes: Uint8Array): Workbook {
  const manifest = part(files, 'META-INF/manifest.xml');
  if (manifest && find(manifest.root, 'encryption-data').length) throw new SheetError('This file is locked with a password, so it cannot be opened.', '呢個檔案用密碼鎖住咗，開唔到。');
  const doc = part(files, 'content.xml');
  const root = doc && kids(doc.root)[0];
  const body = kid(kid(root ?? undefined, 'body'), 'spreadsheet');
  if (!doc || !body) throw new SheetError('This is not an OpenDocument spreadsheet.', '呢個唔係 OpenDocument 試算表。');
  const wb: Workbook = { format: 'ods', sheets: [], styles: [{ numFmt: 'General' }], date1904: false, names: [], dirty: false, restructured: false, nextSheetId: 1, source: { bytes, files } };
  wb.date1904 = kid(kid(body, 'calculation-settings'), 'null-date')?.attrs['table:date-value']?.startsWith('1904') ?? false;

  const automatic = kids(kid(root!, 'automatic-styles'));
  const formats = new Map(automatic.filter((n) => n.name.startsWith('number:')).map((n) => [n.attrs['style:name'], formatCode(n)]));
  const byName = new Map(automatic.filter((n) => n.local === 'style').map((n) => [n.attrs['style:name'], n]));
  const meta: OdsMeta = { styleNames: new Map(), styleCount: 1, names: wb.names, tables: new Map() };
  const styleOf = new Map<string, number>();
  const style = (name: string | undefined) => {
    if (!name) return 0;
    let i = styleOf.get(name);
    if (i === undefined) {
      const node = byName.get(name);
      // Each name keeps its own entry, so a saved cell can point back at it.
      i = node ? wb.styles.push({ ...readStyle(node, formats), base: wb.styles.length }) - 1 : 0;
      if (i >= LIMITS.styles) throw new SheetError('This workbook has too many different cell styles.', '呢本活頁簿嘅儲存格樣式太多喇。');
      styleOf.set(name, i);
      meta.styleNames.set(i, name);
    }
    return i;
  };
  // Each size is looked up once, however many rows name the same style.
  const sizes = new Map<string, number | undefined>();
  const widthOf = (name: string, child: string, attribute: string) => {
    const key = `${child} ${name}`;
    if (!sizes.has(key)) sizes.set(key, pixels(kid(byName.get(name), child)?.attrs[attribute]));
    return sizes.get(key);
  };

  const tables = kids(body, 'table');
  if (!tables.length) throw new SheetError('This workbook has no sheets.', '呢本活頁簿冇工作表。');
  if (tables.length > LIMITS.sheets) throw new SheetError('This workbook has too many sheets.', '呢本活頁簿嘅工作表太多喇。');
  let total = 0, merged = 0, held = 0;
  // Rows and columns are counted over the whole file. Sizes past half of the room are left to the
  // file and only hidden ones are still taken; a file that hides more than that is refused.
  const take = (hidden: boolean) => {
    if (held >= (hidden ? LIMITS.lines : LIMITS.lines / 2)) {
      if (hidden) throw new SheetError('This workbook has more hidden rows or columns than can be opened.', '呢本活頁簿收埋咗嘅行或者欄太多，開唔到。');
      return false;
    }
    held++;
    return true;
  };
  const spent = { spaces: 0 };
  tables.forEach((table, index) => {
    const sheet = newSheet(wb, table.attrs['table:name'] ?? `Sheet${index + 1}`);
    sheet.dirty = false;
    wb.sheets.push(sheet);
    const record: TableRecord = { index, rows: [], cols: [], merges: [] };
    let c = 0;
    for (const col of lines(table, 'table-column')) {
      const many = spanOf(col, 'table:number-columns-repeated');
      const size = widthOf(col.attrs['table:style-name'], 'table-column-properties', 'style:column-width');
      const hidden = col.attrs['table:visibility'] === 'collapse';
      const note: TableRecord['cols'][number] = { taken: 0 };
      if ((size !== undefined || hidden) && many <= 1024) {
        const line = (note.line = { size, hidden, attrs: { ...col.attrs } });
        for (let i = 0; i < many && c + i < MAX_COLS && take(hidden); i++, note.taken++) sheet.cols.set(c + i, line);
      }
      record.cols.push(note);
      c += many;
    }
    let r = 0;
    for (const row of lines(table, 'table-row')) {
      const down = spanOf(row, 'table:number-rows-repeated');
      const size = widthOf(row.attrs['table:style-name'], 'table-row-properties', 'style:row-height');
      const hidden = !!row.attrs['table:visibility'] && row.attrs['table:visibility'] !== 'visible';
      const nodes: { c: number; many: number; node: XNode; slot: number; holds: boolean; wide: number; tall: number }[] = [];
      let at = 0, content = false, slot = 0;
      for (const node of kids(row)) {
        const many = spanOf(node, 'table:number-columns-repeated');
        if (isCell(node)) {
          const holds = node.attrs['office:value-type'] !== undefined || node.attrs['table:formula'] !== undefined || node.kids.some((k) => typeof k !== 'string');
          const wide = spanOf(node, 'table:number-columns-spanned'), tall = spanOf(node, 'table:number-rows-spanned');
          // Long runs of formatted but empty cells only fill out the grid; they are left in the file.
          if (holds || wide > 1 || tall > 1 || (node.attrs['table:style-name'] && many <= 256)) {
            nodes.push({ c: at, many, node, slot, holds, wide, tall });
            content ||= holds;
          }
          slot++;
        }
        at += many;
      }
      const repeat = content || down <= 1000 ? down : 0;
      const note: RowRecord = { taken: 0 };
      if ((hidden || (size !== undefined && down <= 1000)) && down <= 10_000) {
        const line = (note.line = { size, hidden, attrs: { ...row.attrs } });
        for (let i = 0; i < down && r + i < MAX_ROWS && take(hidden); i++, note.taken++) sheet.rows.set(r + i, line);
      }
      if (repeat) note.cells = new Array<Cell | null>(slot).fill(null);
      record.rows.push(note);
      // Each cell element is read once, and only those that hold something or merge are repeated.
      // So every turn of the loops below makes a cell or a merge, and their limits bound the work.
      const items = (repeat ? nodes : []).flatMap((item) => {
        const cell = readCell(doc.text, item.node, style(item.node.attrs['table:style-name']), wb, spent);
        note.cells![item.slot] = cell;
        return cell || item.wide > 1 || item.tall > 1 ? [{ ...item, cell }] : [];
      });
      for (let i = 0; items.length && i < repeat; i++) {
        if (r + i >= MAX_ROWS) throw new SheetError('This workbook has a row outside the sheet.', '呢本活頁簿有一行喺工作表範圍外面。');
        for (const item of items) for (let j = 0; j < item.many; j++) {
          if (item.c + j >= MAX_COLS) throw new SheetError('This workbook has a cell outside the sheet.', '呢本活頁簿有一格喺工作表範圍外面。');
          if (item.cell) {
            sheet.cells.set(keyOf(r + i, item.c + j), item.cell);
            if (++total > LIMITS.cells) throw new SheetError('This workbook has more cells than can be opened.', '呢本活頁簿嘅儲存格太多，開唔到。');
          }
          if (item.wide > 1 || item.tall > 1) {
            if (++merged > LIMITS.merges) throw new SheetError('This workbook has too many merged cells.', '呢本活頁簿嘅合併儲存格太多喇。');
            sheet.merges.push({ r1: r + i, c1: item.c + j, r2: Math.min(MAX_ROWS, r + i + item.tall) - 1, c2: Math.min(MAX_COLS, item.c + j + item.wide) - 1 });
          }
        }
      }
      r += down;
    }
    record.merges = [...sheet.merges];
    meta.tables.set(sheet.id, record);
  });

  for (const named of kids(kid(body, 'named-expressions'), 'named-range')) {
    const address = named.attrs['table:cell-range-address'] ?? '';
    const formula = fromOdf(`of:=[${address}]`);
    if (formula) wb.names.push({ name: named.attrs['table:name'] ?? '', formula });
  }
  pinRanges(files, body, wb);
  meta.styleCount = wb.styles.length;
  META.set(wb, meta);
  return wb;
}

/** The value an OpenDocument cell states. */
export function cellValue(node: XNode, date1904: boolean, spent?: { spaces: number }): Value {
  const type = node.attrs['office:value-type'];
  let v: Value = null;
  if (type === 'float' || type === 'percentage' || type === 'currency') v = Number(node.attrs['office:value']) || 0;
  else if (type === 'boolean') v = node.attrs['office:boolean-value'] === 'true';
  else if (type === 'date') {
    const date = parseDate(node.attrs['office:date-value'] ?? '', date1904);
    v = date ? date.serial : (node.attrs['office:date-value'] ?? '');
  } else if (type === 'time') {
    const m = /^PT(\d+)H(\d+)M([\d.]+)S$/.exec(node.attrs['office:time-value'] ?? '');
    v = m ? (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) / 86_400 : cellText(node, spent);
  } else if (type === 'string') v = node.attrs['office:string-value'] ?? cellText(node, spent);
  // LibreOffice writes an error as a string starting with "#" or "Err:".
  if (node.attrs['table:formula'] !== undefined && typeof v === 'string' && /^(#[A-Z/0!?]+|Err:\d+)$/.test(v)) v = new CellError(v);
  return v;
}

/** What a cell can be written from again, out of its value and style alone. */
const PLAIN = new Set(['table:style-name', 'table:formula', 'table:number-columns-repeated', 'table:number-columns-spanned', 'table:number-rows-spanned', 'office:value-type', 'office:value', 'office:boolean-value', 'office:date-value', 'office:time-value', 'office:string-value', 'calcext:value-type']);
const saysMore = (node: XNode) => Object.keys(node.attrs).some((k) => !PLAIN.has(k)) || node.attrs['office:value-type'] === 'currency'
  || kids(node).some((k) => k.local !== 'annotation' && (k.local !== 'p' || kids(k).some((x) => !['s', 'tab', 'line-break'].includes(x.local))));

function readCell(text: string, node: XNode, s: number, wb: Workbook, spent: { spaces: number }): Cell | null {
  const v = cellValue(node, wb.date1904, spent);
  let f: string | undefined, fx: Record<string, string> | undefined;
  const formula = node.attrs['table:formula'];
  if (formula !== undefined) {
    if (formula.length > LIMITS.formula) throw new SheetError('This workbook has a formula that is too long.', '呢本活頁簿有條公式太長。');
    const plain = node.attrs['table:number-matrix-columns-spanned'] === undefined ? fromOdf(formula) : null;
    if (plain === null) { f = formula.replace(/^(of:)?=/, ''); fx = { odf: formula }; }
    else f = plain;
  }
  const annotated = node.kids.some((k) => typeof k !== 'string');
  if (v === null && f === undefined && !s && !annotated) return null;
  const comment = kid(node, 'annotation');
  const raw = text.slice(node.start, node.end);
  return { v, f, s, fx, raw, note: comment && text.slice(comment.start, comment.end), orig: saysMore(node) ? raw : undefined };
}

// What points at cells from somewhere else in the file (charts, rules, filters, print areas, shape
// anchors) is not rewritten here, so rows and columns are not moved under it.
const ADDRESSED = /(-address|-addresses|-ranges)$|^(table:condition|table:expression|calcext:value|calcext:formula)$/;
function pinRanges(files: Entries, body: XNode, wb: Workbook) {
  const byName = new Map(wb.sheets.map((s) => [s.name.toLowerCase(), s]));
  // One box for each sheet is enough to answer "is anything at or past here?". An address that
  // names no sheet counts for all of them, and is added to them once at the end.
  const boxes = new Map<Sheet | null, Range>();
  const pin = (name: string | undefined, r: number, c: number) => {
    const sheet = name === undefined ? null : byName.get(name.toLowerCase());
    if (sheet === undefined) return;
    const box = boxes.get(sheet);
    if (!box) boxes.set(sheet, { r1: r, c1: c, r2: r, c2: c });
    else { box.r1 = Math.min(box.r1, r); box.c1 = Math.min(box.c1, c); box.r2 = Math.max(box.r2, r); box.c2 = Math.max(box.c2, c); }
  };
  const walk = (node: XNode, table: string | undefined) => {
    if (node.local === 'named-range' || node.local === 'named-expression') return;
    if (node.name === 'table:table') table = node.attrs['table:name'];
    const found = Object.entries(node.attrs).filter(([name]) => ADDRESSED.test(name)).map(([name, value]) => ({ base: name.endsWith('base-cell-address'), list: addresses(value) }));
    // Where a condition is read from matters only when the condition itself points somewhere.
    const points = found.filter((x) => !x.base && x.list.length).length;
    for (const { base, list } of found) {
      if (base && !points) continue;
      let sheet = table;
      for (const a of list) {
        if (a.sheet !== undefined) sheet = a.sheet;
        pin(sheet, a.r, a.c);
      }
    }
    for (const k of kids(node)) walk(k, table);
  };
  walk(body, undefined);
  for (const name of Object.keys(files)) if (/\/content\.xml$/.test(name)) { const doc = part(files, name); if (doc) walk(doc.root, undefined); }
  const everywhere = boxes.get(null);
  for (const sheet of wb.sheets) {
    for (const box of [boxes.get(sheet), everywhere]) {
      if (!box) continue;
      const had = sheet.pinned[0];
      if (!had) sheet.pinned.push({ ...box });
      else { had.r1 = Math.min(had.r1, box.r1); had.c1 = Math.min(had.c1, box.c1); had.r2 = Math.max(had.r2, box.r2); had.c2 = Math.max(had.c2, box.c2); }
    }
  }
  // A shape that ends on a cell is kept with the cell it starts in. A repeated cell is looked at once.
  const anchored = new Map<Cell, boolean>();
  for (const sheet of wb.sheets) for (const [key, cell] of sheet.cells) {
    let shape = anchored.get(cell);
    if (shape === undefined) anchored.set(cell, (shape = !!cell.orig?.includes('table:end-cell-address')));
    if (shape) sheet.stuck.push({ r1: rowOf(key), c1: colOf(key), r2: rowOf(key), c2: colOf(key) });
  }
}
