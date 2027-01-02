// Reading OpenDocument spreadsheets. What was read from each row and column element is noted, so
// that saving can tell what was edited and keep the rest of the file as it was (ods-write.ts).
import { readHeld } from './ods-view';
import { readOdsCharts } from './ods-charts';
import { Cell, CellError, DefinedName, LIMITS, Line, MAX_COLS, MAX_ROWS, Range, Sheet, SheetError, Value, Workbook, addStyled, colOf, keyOf, newSheet, rowOf, styleUnder } from '../model';
import { XNode, find, kid, kids, textOf } from '../xml';
import { parseDate } from '../format';
import { Entries, part, reading } from './package';
import { Steps } from '../steps';
import { fromOdf } from './ods-formula';
import { addresses } from './ods-address';
import { formatCode, readStyle } from './ods-style';
import { tokenize } from '../formula/tokens';

/** One row element as it was read: the line and the cells the model was given from it. */
export interface RowRecord {
  line?: Line;
  /** How many of the element's repeats were given that line. */
  taken: number;
  /** By the order of the cell elements; absent when the row's cells were not taken. */
  cells?: (Cell | null)[];
}
export interface TableRecord { index: number; name: string; rows: RowRecord[]; cols: { line?: Line; taken: number }[]; merges: Range[] }
export interface OdsMeta {
  styleNames: Map<number, string>;
  styleCount: number;
  /** The names read from the file, by where their element starts. */
  named: Map<number, DefinedName>;
  /** Each sheet's table as it was read, by sheet id. */
  tables: Map<number, TableRecord>;
}
export const META = new WeakMap<Workbook, OdsMeta>();

const pixels = (length: string | undefined) => {
  const m = /^([\d.]+)(cm|mm|in|pt|px)$/.exec(length ?? '');
  return m ? Math.round(Number(m[1]) * { cm: 96 / 2.54, mm: 96 / 25.4, in: 96, pt: 96 / 72, px: 1 }[m[2] as 'cm']) : undefined;
};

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

export function* readOds(files: Entries, bytes: Uint8Array): Steps<Workbook> {
  const manifest = part(files, 'META-INF/manifest.xml');
  if (manifest && find(manifest.root, 'encryption-data').length) throw new SheetError('This file is locked with a password, so it cannot be opened.', '呢個檔案用密碼鎖住咗，開唔到。');
  const doc = yield* reading(files, 'content.xml');
  const root = doc && kids(doc.root)[0];
  const body = kid(kid(root ?? undefined, 'body'), 'spreadsheet');
  if (!doc || !body) throw new SheetError('This is not an OpenDocument spreadsheet.', '呢個唔係 OpenDocument 試算表。');
  const wb: Workbook = { format: 'ods', sheets: [], styles: [{ numFmt: 'General' }], date1904: false, names: [], charts: [], dirty: false, restructured: false, nextSheetId: 1, source: { bytes, files } };
  wb.date1904 = kid(kid(body, 'calculation-settings'), 'null-date')?.attrs['table:date-value']?.startsWith('1904') ?? false;

  const automatic = kids(kid(root!, 'automatic-styles'));
  const stylesPart = part(files, 'styles.xml');
  const shared = kids(kid(stylesPart ? kids(stylesPart.root)[0] : undefined, 'styles'));
  const namedOf = (list: XNode[], local: (n: XNode) => boolean) => new Map(list.filter(local).map((n) => [n.attrs['style:name'], n]));
  const isStyle = (n: XNode) => n.local === 'style' && n.attrs['style:family'] !== 'table-column' && n.attrs['style:family'] !== 'table-row';
  const byName = namedOf(automatic, (n) => n.local === 'style');
  const common = namedOf(shared, isStyle);
  const ownData = namedOf(automatic, (n) => n.name.startsWith('number:')), commonData = namedOf(shared, (n) => n.name.startsWith('number:'));
  const dataNode = (name: string) => ownData.get(name) ?? commonData.get(name);
  const codes = new Map<string, string | undefined>();
  const format = (name: string) => {
    if (!codes.has(name)) { const n = dataNode(name); codes.set(name, n && formatCode(n, dataNode)); }
    return codes.get(name);
  };
  const meta: OdsMeta = { styleNames: new Map(), styleCount: 1, named: new Map(), tables: new Map() };
  const styleOf = new Map<string, number>();
  const style = (name: string | undefined) => {
    if (!name) return 0;
    let i = styleOf.get(name);
    if (i === undefined) {
      // Each name keeps its own entry, so a saved cell can point back at it, whatever the name is of.
      i = wb.styles.push({ ...readStyle(byName.get(name) ?? common.get(name), (n) => common.get(n), format), base: wb.styles.length }) - 1;
      if (i >= LIMITS.styles) throw new SheetError('This workbook has too many different cell styles.', '呢本活頁簿嘅儲存格樣式太多喇。');
      styleOf.set(name, i);
      meta.styleNames.set(i, name);
    }
    return i;
  };
  /** The style a row or column gives to cells that name none. */
  const defaultOf = (n: XNode) => { const name = n.attrs['table:default-cell-style-name']; return name === 'Default' ? 0 : style(name); };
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
  for (const [index, table] of tables.entries()) {
    const sheet = newSheet(wb, table.attrs['table:name'] ?? `Sheet${index + 1}`);
    sheet.dirty = false;
    wb.sheets.push(sheet);
    const record: TableRecord = { index, name: sheet.name, rows: [], cols: [], merges: [] };
    const columns: Sheet['styled'] = [];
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
      const given = defaultOf(col);
      if (given && c < MAX_COLS) columns.push({ r1: 0, c1: c, r2: MAX_ROWS - 1, c2: Math.min(MAX_COLS, c + many) - 1, s: given });
      c += many;
    }
    let r = 0;
    for (const row of lines(table, 'table-row')) {
      if (record.rows.length % 64 === 63) yield;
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
      // Styled runs that are not held as cells are noted, so that a change there starts from them.
      const rowStyle = defaultOf(row);
      let from = 0;
      for (const node of kids(row)) {
        const many = spanOf(node, 'table:number-columns-repeated');
        const name = node.attrs['table:style-name'];
        const left = name && isCell(node) && (!repeat || many > 256) && !node.kids.some((k) => typeof k !== 'string') && node.attrs['office:value-type'] === undefined;
        if (left && r < MAX_ROWS && from < MAX_COLS) addStyled(sheet, { r1: r, c1: from, r2: Math.min(MAX_ROWS, r + down) - 1, c2: Math.min(MAX_COLS, from + many) - 1, s: style(name) });
        from += many;
      }
      if (rowStyle && r < MAX_ROWS) addStyled(sheet, { r1: r, c1: 0, r2: Math.min(MAX_ROWS, r + down) - 1, c2: MAX_COLS - 1, s: rowStyle });
      const note: RowRecord = { taken: 0 };
      if ((hidden || (size !== undefined && down <= 1000)) && down <= 10_000) {
        const line = (note.line = { size, hidden, auto: kid(byName.get(row.attrs['table:style-name']), 'table-row-properties')?.attrs['style:use-optimal-row-height'] !== 'false', attrs: { ...row.attrs } });
        for (let i = 0; i < down && r + i < MAX_ROWS && take(hidden); i++, note.taken++) sheet.rows.set(r + i, line);
      }
      if (repeat) note.cells = new Array<Cell | null>(slot).fill(null);
      record.rows.push(note);
      // Each cell element is read once, and only those that hold something or merge are repeated.
      // So every turn of the loops below makes a cell or a merge, and their limits bound the work.
      const items = (repeat ? nodes : []).flatMap((item) => {
        const name = item.node.attrs['table:style-name'];
        const s = name ? style(name) : rowStyle || styleUnder(columns, r, item.c);
        // An empty cell is held for a style the file really has; the plain one says nothing.
        const cell = readCell(doc.text, item.node, s, !!name && name !== 'Default' && (byName.has(name) || common.has(name)), wb, spent);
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
    for (const area of columns) addStyled(sheet, area);
    record.merges = [...sheet.merges];
    meta.tables.set(sheet.id, record);
  }

  // Names of the whole workbook, then those of one sheet.
  const containers = [[kid(body, 'named-expressions'), undefined] as const, ...tables.map((t, i) => [kid(t, 'named-expressions'), i] as const)];
  for (const [container, sheet] of containers) for (const node of kids(container)) {
    const formula = namedFormula(node);
    if (formula === null) continue;
    const name: DefinedName = { name: node.attrs['table:name'] ?? '', formula, sheet, attrs: { ...node.attrs } };
    wb.names.push(name);
    meta.named.set(node.start, name);
  }
  pinRanges(files, body, wb, meta.named);
  // A chart that cannot be read is kept all the same and is only not shown.
  try { readOdsCharts(files, body, wb); } catch { wb.charts = []; }
  meta.styleCount = wb.styles.length;
  readHeld(files, wb);
  META.set(wb, meta);
  return wb;
}

/**
 * What a named range or expression stands for; null when it stays in the file only. An expression
 * with a relative reference means something else in every cell, so it is not taken.
 */
function namedFormula(node: XNode): string | null {
  const range = node.local === 'named-range';
  if (!range && node.local !== 'named-expression') return null;
  const said = node.attrs[range ? 'table:cell-range-address' : 'table:expression'] ?? '';
  // One longer than any formula stays in the file only.
  if (said.length > LIMITS.formula) return null;
  if (range) return fromOdf(`of:=[${said}]`) || null;
  const formula = fromOdf(said);
  if (!formula || formula.length > LIMITS.formula) return null;
  const fixed = (p: { r?: number; c?: number; absR?: boolean; absC?: boolean }) => (p.r === undefined || p.absR) && (p.c === undefined || p.absC);
  return tokenize(formula).every((t) => t.t !== 'ref' || (fixed(t.ref.a) && (!t.ref.b || fixed(t.ref.b)))) ? formula : null;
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
export const saysMore = (node: XNode) => Object.keys(node.attrs).some((k) => !PLAIN.has(k)) || node.attrs['office:value-type'] === 'currency'
  || kids(node).some((k) => k.local !== 'annotation' && (k.local !== 'p' || kids(k).some((x) => !['s', 'tab', 'line-break'].includes(x.local))));

function readCell(text: string, node: XNode, s: number, styled: boolean, wb: Workbook, spent: { spaces: number }): Cell | null {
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
  if (v === null && f === undefined && !styled && !annotated) return null;
  const comment = kid(node, 'annotation');
  const raw = text.slice(node.start, node.end);
  return { v, f, s, fx, raw, note: comment && text.slice(comment.start, comment.end), orig: saysMore(node) ? raw : undefined };
}

// What points at cells from somewhere else in the file (charts, rules, filters, print areas, shape
// anchors) is not rewritten here, so rows and columns are not moved under it.
const ADDRESSED = /(-address|-addresses|-ranges)$|^(table:condition|table:expression|calcext:value|calcext:formula)$/;
function pinRanges(files: Entries, body: XNode, wb: Workbook, read: Map<number, unknown>) {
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
  const walk = (node: XNode, table: string | undefined, content = true) => {
    // Names that were read are moved and written with the rest of the workbook.
    if ((node.local === 'named-range' || node.local === 'named-expression') && content && read.has(node.start)) return;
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
    for (const k of kids(node)) walk(k, table, content);
  };
  walk(body, undefined);
  for (const name of Object.keys(files)) if (/\/content\.xml$/.test(name)) { const doc = part(files, name); if (doc) walk(doc.root, undefined, false); }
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
