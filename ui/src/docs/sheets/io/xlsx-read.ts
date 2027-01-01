// Reading xlsx. Only what the editor works with is taken out; the package is kept beside it.
import { Cell, CellError, LIMITS, MAX_COLS, MAX_ROWS, Sheet, SheetError, Value, Workbook, addStyled, keyOf, newSheet, parseRange, parseRef } from '../model';
import { XNode, attr, find, kid, kids, textOf } from '../xml';
import { translate, tokenize } from '../formula/tokens';
import { parseDate } from '../format';
import { Entries, part, reading, relations } from './package';
import { Steps } from '../steps';
import { readStyles, themeColours } from './styles';
import { NEWER } from './common';
import { readCharts } from './xlsx-charts';

export interface XlsxMeta {
  main: string;
  styles: string | null;
  strings: string | null;
  sst: string[];
  theme: string[];
  styleCount: number;
  names: Workbook['names'];
  /** By sheet id: what was read, to tell what the person changed. */
  sheets: Map<number, { name: string; part?: string; frozen: Sheet['frozen']; filter: Sheet['filter'] }>;
}

/** What has been used up so far, over the whole file. */
interface Spent { columns: number; shared: number; rows: number; merges: number; read: Set<string>; dated: Map<number, number> }

/** Names that all point at one large part would have it read over and over. */
function once(spent: Spent, name: string) {
  if (spent.read.has(name)) throw new SheetError('This workbook uses one of its parts twice.', '呢本活頁簿有個部件用咗兩次。');
  spent.read.add(name);
}

/** The most formula text that shared formulas may expand to. */
const SHARED_TEXT = 20_000_000;
/** The most columns with a width or a look in a workbook: those of some 120 sheets that set every one. */
const COLUMNS = 2_000_000;

export const px = (width: number) => Math.round(width * 7 + 5);

/** Text of a shared or inline string: its runs, without the phonetic guides. */
function richText(n: XNode | undefined): string {
  let out = '';
  for (const k of kids(n)) {
    if (k.local === 't') out += textOf(k);
    else if (k.local === 'r') out += textOf(kid(k, 't'));
  }
  return out.replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

/** The formula as a person writes it, without the prefixes of newer functions. */
export function plainFormula(f: string): string {
  return f.length > LIMITS.formula || f.indexOf('_xl') < 0 ? f : tokenize(f).map((t) => {
    if (t.t !== 'func') return t.s;
    const name = t.s.replace(/^_xlfn\.(_xlws\.)?/i, '');
    return NEWER.has(name.toUpperCase()) ? name : t.s;
  }).join('');
}

export function* readXlsxPackage(files: Entries, wb: Workbook): Steps<XlsxMeta> {
  const main = relations(files, '').find((r) => r.type === 'officeDocument')?.target ?? 'xl/workbook.xml';
  const book = part(files, main);
  const root = book && kids(book.root)[0];
  if (!root || root.local !== 'workbook') throw new SheetError('This is not an Excel workbook.', '呢個唔係 Excel 活頁簿。');
  const rels = relations(files, main);
  const target = (type: string) => rels.find((r) => r.type === type && !r.external)?.target ?? null;
  const themeName = target('theme');
  const theme = themeColours(themeName ? (part(files, themeName)?.root ?? null) : null);
  const meta: XlsxMeta = { main, styles: target('styles'), strings: target('sharedStrings'), sst: [], theme, styleCount: 1, names: [], sheets: new Map() };

  wb.date1904 = ['1', 'true'].includes(kid(root, 'workbookPr')?.attrs.date1904 ?? '');
  wb.styles = readStyles(meta.styles ? (part(files, meta.styles)?.root ?? null) : null, theme);
  if (wb.styles.length > LIMITS.styles) throw new SheetError('This workbook has too many different cell styles.', '呢本活頁簿嘅儲存格樣式太多喇。');
  meta.styleCount = wb.styles.length;
  const strings = meta.strings ? yield* reading(files, meta.strings) : null;
  if (strings) for (const si of kids(kids(strings.root)[0], 'si')) if (meta.sst.push(richText(si)) % 1024 === 0) yield;

  const listed = kids(kid(root, 'sheets'), 'sheet');
  if (!listed.length) throw new SheetError('This workbook has no sheets.', '呢本活頁簿冇工作表。');
  if (listed.length > LIMITS.sheets) throw new SheetError('This workbook has too many sheets.', '呢本活頁簿嘅工作表太多喇。');
  let total = 0;
  const spent: Spent = { columns: 0, shared: 0, rows: 0, merges: 0, read: new Set(), dated: new Map() };
  const byId = new Map<string, (typeof rels)[number]>();
  for (const r of rels) if (!byId.has(r.id)) byId.set(r.id, r);
  for (const entry of listed) {
    const sheet = newSheet(wb, entry.attrs.name ?? `Sheet${wb.sheets.length + 1}`);
    if (/hidden/i.test(entry.attrs.state ?? '')) sheet.hidden = true;
    sheet.dirty = false;
    const rel = byId.get(attr(entry, 'id') ?? '');
    if (rel && !rel.external) sheet.part = rel.target;
    if (sheet.part) once(spent, sheet.part);
    wb.sheets.push(sheet);
    // Chart sheets and macro sheets are listed but have no cells to read.
    if (rel?.type === 'worksheet' && sheet.part) total += yield* readSheet(files, sheet, wb, meta.sst, total, spent);
    meta.sheets.set(sheet.id, { name: sheet.name, part: sheet.part, frozen: sheet.frozen, filter: sheet.filter });
  }

  for (const d of kids(kid(root, 'definedNames'), 'definedName')) {
    const { name, localSheetId, ...rest } = d.attrs;
    const at = localSheetId === undefined ? undefined : Number(localSheetId);
    wb.names.push({ name: name ?? '', formula: plainFormula(textOf(d)), sheet: at, attrs: { ...rest } });
  }
  meta.names = wb.names;
  // A chart that cannot be read is kept all the same and is only not shown.
  try { readCharts(files, wb); } catch { wb.charts = []; }
  return meta;
}

function* readSheet(files: Entries, sheet: Sheet, wb: Workbook, sst: string[], before: number, spent: Spent): Steps<number> {
  const doc = yield* reading(files, sheet.part!);
  if (!doc) return 0;
  const { text } = doc;
  const root = kids(doc.root)[0];
  if (root?.local !== 'worksheet') return 0;

  const pane = kid(kid(kid(root, 'sheetViews'), 'sheetView'), 'pane');
  if (pane?.attrs.state?.startsWith('frozen')) sheet.frozen = { rows: Math.min(1000, Number(pane.attrs.ySplit) || 0), cols: Math.min(100, Number(pane.attrs.xSplit) || 0) };

  const columns: Sheet['styled'] = [];
  let own = 0;
  for (const col of kids(kid(root, 'cols'), 'col')) {
    const { min, max, ...rest } = col.attrs;
    const to = Math.min(MAX_COLS, Number(max));
    // Every sheet may give a look to each of its columns. Spans written over and over would keep the app busy from a very
    // small file, so a sheet may not go on about the same ones, nor a workbook say more than there is room for.
    const wide = Math.max(0, to - Math.max(1, Number(min)) + 1) || 0;
    if ((own += wide) > 4 * MAX_COLS || (spent.columns += wide) > COLUMNS) throw new SheetError('This workbook describes its column widths too many times over.', '呢本活頁簿重複設定欄闊太多次，開唔到。');
    const from = Math.max(1, Number(min)) - 1, s = Number(rest.style) || 0;
    if (s && wb.styles[s] && from < to) columns.push({ r1: 0, c1: from, r2: MAX_ROWS - 1, c2: to - 1, s });
    // A line is never changed in place, so those of one span are the same one.
    const line = { size: rest.width === undefined ? undefined : px(Number(rest.width)), hidden: rest.hidden === '1' || rest.hidden === 'true', attrs: rest };
    for (let c = from; c < to; c++) sheet.cols.set(c, line);
  }

  const shared = new Map<string, { f: string; r: number; c: number }>();
  let count = 0, r = -1;
  for (const row of kids(kid(root, 'sheetData'), 'row')) {
    r = row.attrs.r ? Number(row.attrs.r) - 1 : r + 1;
    if (!(r >= 0 && r < MAX_ROWS)) throw new SheetError('This workbook has a row outside the sheet.', '呢本活頁簿有一行喺工作表範圍外面。');
    const { r: _r, spans: _s, hidden, ...rest } = row.attrs;
    const ht = rest.ht;
    const tall = ht !== undefined;
    const gone = hidden === '1' || hidden === 'true';
    const own = tall || gone || Object.keys(rest).some((k) => !k.includes(':'));
    if (own && ++spent.rows > LIMITS.lines) throw new SheetError('This workbook has more rows with their own settings than can be opened.', '呢本活頁簿有自己設定嘅行太多，開唔到。');
    if (own) sheet.rows.set(r, { size: ht === undefined ? undefined : Math.round((Number(ht) * 96) / 72), hidden: gone, auto: rest.customHeight !== '1' && rest.customHeight !== 'true', attrs: rest });
    const rowStyle = rest.customFormat === '1' || rest.customFormat === 'true' ? Number(rest.s) || 0 : 0;
    // A row's style stands over a column's, so rows are noted first.
    if (rowStyle && wb.styles[rowStyle]) addStyled(sheet, { r1: r, c1: 0, r2: r, c2: MAX_COLS - 1, s: rowStyle });
    let c = -1;
    for (const node of row.kids) {
      if (typeof node === 'string' || node.local !== 'c') continue;
      const at = node.attrs.r ? parseRef(node.attrs.r) : { r, c: c + 1 };
      if (!at || at.c >= MAX_COLS) throw new SheetError('This workbook has a cell outside the sheet.', '呢本活頁簿有一格喺工作表範圍外面。');
      c = at.c;
      const t = node.attrs.t;
      let s = Number(node.attrs.s ?? 0);
      if (!wb.styles[s]) s = 0;
      const fNode = kid(node, 'f'), vNode = kid(node, 'v');
      const vText = vNode ? textOf(vNode) : null;
      let v: Value = null, ss: number | undefined;
      if (t === 's') {
        const i = Number(vText);
        v = sst[i] ?? '';
        ss = i;
      } else if (t === 'inlineStr') v = richText(kid(node, 'is'));
      else if (vText !== null) {
        if (t === 'str') v = vText;
        else if (t === 'b') v = vText === '1' || vText === 'true';
        else if (t === 'e') v = new CellError(vText);
        else if (t === 'd') {
          const date = parseDate(vText, wb.date1904);
          v = date ? date.serial : vText;
          if (date && wb.styles[s].numFmt === 'General') {
            let made = spent.dated.get(s);
            // Added without looking for a like one: that search would be run once for every style.
            if (made === undefined) {
              if (wb.styles.length >= LIMITS.styles) throw new SheetError('This workbook has too many different cell styles.', '呢本活頁簿嘅儲存格樣式太多喇。');
              spent.dated.set(s, (made = wb.styles.push({ ...wb.styles[s], numFmt: 'yyyy-mm-dd' }) - 1));
            }
            s = made;
          }
        } else if (vText !== '') v = Number.isFinite(Number(vText)) ? Number(vText) : vText;
      }
      let f: string | undefined, fx: Record<string, string> | undefined;
      if (fNode) {
        const own = textOf(fNode);
        if (own.length > LIMITS.formula) throw new SheetError('This workbook has a formula that is too long.', '呢本活頁簿有條公式太長。');
        const kind = fNode.attrs.t;
        if (kind === 'shared') {
          if (own) {
            f = plainFormula(own);
            shared.set(fNode.attrs.si, { f, r: at.r, c: at.c });
          } else {
            const master = shared.get(fNode.attrs.si);
            if (master) {
              // One long formula copied to very many cells is far more work than the file is large.
              if ((spent.shared += master.f.length) > SHARED_TEXT) throw new SheetError('This workbook copies a formula to more cells than can be opened.', '呢本活頁簿將公式抄去太多格，開唔到。');
            }
            if (master) f = translate(master.f, at.r - master.r, at.c - master.c);
          }
        } else {
          f = plainFormula(own);
          if (kind === 'array' || kind === 'dataTable') fx = { ...fNode.attrs };
          else if (!own) f = undefined;
        }
      }
      if (v === null && f === undefined && !s && node.kids.length === 0) continue;
      // A cell that is part of a shared formula is written out in full when its sheet is saved.
      const raw = node.attrs.r && fNode?.attrs.t !== 'shared' ? text.slice(node.start, node.end) : undefined;
      const cell: Cell = { v, f, s, raw, ss, fx };
      sheet.cells.set(keyOf(at.r, at.c), cell);
      if (count % 512 === 0) yield;
      if (++count + before > LIMITS.cells) throw new SheetError('This workbook has more cells than can be opened.', '呢本活頁簿嘅儲存格太多，開唔到。');
    }
  }

  for (const area of columns) addStyled(sheet, area);

  const merges = kids(kid(root, 'mergeCells'), 'mergeCell');
  if ((spent.merges += merges.length) > LIMITS.merges) throw new SheetError('This workbook has too many merged cells.', '呢本活頁簿嘅合併儲存格太多喇。');
  for (const m of merges) { const g = parseRange(m.attrs.ref ?? ''); if (g) sheet.merges.push(g); }

  const filter = kid(root, 'autoFilter');
  const range = parseRange(filter?.attrs.ref ?? '');
  if (range) {
    const columns = new Map<number, string[]>(), file = new Map<number, string>(), rest: string[] = [];
    for (const node of kids(filter)) {
      const xml = text.slice(node.start, node.end);
      if (node.local !== 'filterColumn') { rest.push(xml); continue; }
      const col = range.c1 + Number(node.attrs.colId), filters = kid(node, 'filters');
      if (!(col >= 0 && col < MAX_COLS)) { rest.push(xml); continue; }
      file.set(col, xml);
      // Only a plain list of values, with or without the empty cells, can be tested here.
      if (filters && kids(node).length === 1 && kids(filters).every((x) => x.local === 'filter')) {
        const values = kids(filters).map((x) => x.attrs.val ?? '');
        if (filters.attrs.blank === '1' || filters.attrs.blank === 'true') values.push('');
        if (values.length) columns.set(col, values);
      }
    }
    sheet.filter = { range, columns, file, attrs: { ...filter!.attrs }, rest };
  }

  const linked = relations(files, sheet.part!);
  for (const rel of linked) {
    if (rel.external || (rel.type !== 'table' && rel.type !== 'pivotTable')) continue;
    once(spent, rel.target);
    const other = part(files, rel.target);
    if (!other) continue;
    const top = kids(other.root)[0];
    const ref = rel.type === 'table' ? top?.attrs.ref : kid(top, 'location')?.attrs.ref;
    const g = parseRange(ref ?? '');
    if (g) sheet.locked.push(g);
    if (g && rel.type === 'table') {
      const header = top.attrs.headerRowCount !== '0', totals = Number(top.attrs.totalsRowCount ?? 0) > 0;
      const across = Array.from({ length: g.c2 - g.c1 + 1 }, (_, i) => g.c1 + i);
      sheet.tables.push({
        name: top.attrs.displayName ?? top.attrs.name ?? '', range: g, header, totals, part: rel.target,
        titles: across.map((c) => { const v = header ? sheet.cells.get(keyOf(g.r1, c))?.v : undefined; return typeof v === 'string' ? v : undefined; }),
        sums: across.map((c) => (totals ? sheet.cells.get(keyOf(g.r2, c)) : undefined)),
      });
    }
  }

  // Comments and links are kept by position, so sorting may not move cells out from under them.
  const spots = kids(kid(root, 'hyperlinks'), 'hyperlink').map((n) => n.attrs.ref ?? '');
  for (const rel of linked) {
    if (rel.external || (rel.type !== 'comments' && rel.type !== 'threadedComment')) continue;
    once(spent, rel.target);
    const top = kids(part(files, rel.target)?.root)[0];
    const list = top?.local === 'comments' ? kids(kid(top, 'commentList'), 'comment') : kids(top, 'threadedComment');
    for (const n of list) spots.push(n.attrs.ref ?? '');
  }
  for (const ref of spots) { const g = parseRange(ref); if (g) sheet.stuck.push(g); }
  // Form controls and embedded objects also point at cells in ways that are not rewritten here.
  if (kid(root, 'controls') || kid(root, 'oleObjects') || find(root, 'controls').length || find(root, 'oleObjects').length) sheet.pinned.push({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 });
  return count;
}

