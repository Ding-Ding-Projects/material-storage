// Reading xlsx. Only what the editor works with is taken out; the package is kept beside it.
import { Cell, CellError, LIMITS, MAX_COLS, MAX_ROWS, Sheet, SheetError, Value, Workbook, keyOf, newSheet, parseRange, parseRef, styleIndex } from '../model';
import { XNode, attr, kid, kids, textOf } from '../xml';
import { translate, tokenize } from '../formula/tokens';
import { parseDate } from '../format';
import { Entries, part, relations } from './package';
import { readStyles, themeColours } from './styles';
import { NEWER } from './common';

export interface XlsxMeta {
  main: string;
  styles: string | null;
  strings: string | null;
  sst: string[];
  theme: string[];
  styleCount: number;
  names: Workbook['names'];
  /** By sheet id: what was read, to tell what the person changed. */
  sheets: Map<number, { frozen: Sheet['frozen']; filter: Sheet['filter'] }>;
}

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
  return f.indexOf('_xl') < 0 ? f : tokenize(f).map((t) => {
    if (t.t !== 'func') return t.s;
    const name = t.s.replace(/^_xlfn\.(_xlws\.)?/i, '');
    return NEWER.has(name.toUpperCase()) ? name : t.s;
  }).join('');
}

export function readXlsxPackage(files: Entries, wb: Workbook): XlsxMeta {
  const main = relations(files, '').find((r) => r.type === 'officeDocument')?.target ?? 'xl/workbook.xml';
  const book = part(files, main);
  const root = book && kids(book.root)[0];
  if (!root || root.local !== 'workbook') throw new SheetError('This is not an Excel workbook.');
  const rels = relations(files, main);
  const target = (type: string) => rels.find((r) => r.type === type && !r.external)?.target ?? null;
  const themeName = target('theme');
  const theme = themeColours(themeName ? (part(files, themeName)?.root ?? null) : null);
  const meta: XlsxMeta = { main, styles: target('styles'), strings: target('sharedStrings'), sst: [], theme, styleCount: 1, names: [], sheets: new Map() };

  wb.date1904 = ['1', 'true'].includes(kid(root, 'workbookPr')?.attrs.date1904 ?? '');
  wb.styles = readStyles(meta.styles ? (part(files, meta.styles)?.root ?? null) : null, theme);
  if (wb.styles.length > LIMITS.styles) throw new SheetError('This workbook has too many different cell styles.');
  meta.styleCount = wb.styles.length;
  const strings = meta.strings ? part(files, meta.strings) : null;
  if (strings) meta.sst = kids(kids(strings.root)[0], 'si').map(richText);

  const listed = kids(kid(root, 'sheets'), 'sheet');
  if (!listed.length) throw new SheetError('This workbook has no sheets.');
  if (listed.length > LIMITS.sheets) throw new SheetError('This workbook has too many sheets.');
  let total = 0;
  for (const entry of listed) {
    const sheet = newSheet(wb, entry.attrs.name ?? `Sheet${wb.sheets.length + 1}`);
    sheet.dirty = false;
    const rel = rels.find((r) => r.id === attr(entry, 'id'));
    if (rel && !rel.external) sheet.part = rel.target;
    wb.sheets.push(sheet);
    // Chart sheets and macro sheets are listed but have no cells to read.
    if (rel?.type === 'worksheet' && sheet.part) total += readSheet(files, sheet, wb, meta.sst, total);
    meta.sheets.set(sheet.id, { frozen: sheet.frozen, filter: sheet.filter });
  }

  for (const d of kids(kid(root, 'definedNames'), 'definedName')) {
    const { name, localSheetId, ...rest } = d.attrs;
    const at = localSheetId === undefined ? undefined : Number(localSheetId);
    wb.names.push({ name: name ?? '', formula: plainFormula(textOf(d)), sheet: at, attrs: { ...rest } });
  }
  meta.names = wb.names;
  return meta;
}

function readSheet(files: Entries, sheet: Sheet, wb: Workbook, sst: string[], before: number): number {
  const doc = part(files, sheet.part!);
  if (!doc) return 0;
  const { text } = doc;
  const root = kids(doc.root)[0];
  if (root?.local !== 'worksheet') return 0;

  const pane = kid(kid(kid(root, 'sheetViews'), 'sheetView'), 'pane');
  if (pane?.attrs.state?.startsWith('frozen')) sheet.frozen = { rows: Math.min(1000, Number(pane.attrs.ySplit) || 0), cols: Math.min(100, Number(pane.attrs.xSplit) || 0) };

  for (const col of kids(kid(root, 'cols'), 'col')) {
    const { min, max, ...rest } = col.attrs;
    const to = Math.min(MAX_COLS, Number(max));
    for (let c = Math.max(1, Number(min)) - 1; c < to; c++) {
      sheet.cols.set(c, { size: rest.width === undefined ? undefined : px(Number(rest.width)), hidden: rest.hidden === '1' || rest.hidden === 'true', attrs: rest });
    }
  }

  const shared = new Map<string, { f: string; r: number; c: number }>();
  const dateStyle = new Map<number, number>();
  let count = 0, r = -1;
  for (const row of kids(kid(root, 'sheetData'), 'row')) {
    r = row.attrs.r ? Number(row.attrs.r) - 1 : r + 1;
    if (!(r >= 0 && r < MAX_ROWS)) throw new SheetError('This workbook has a row outside the sheet.');
    const { r: _r, spans: _s, ht, hidden, ...rest } = row.attrs;
    const tall = ht !== undefined && rest.customHeight !== undefined && rest.customHeight !== '0';
    const gone = hidden === '1' || hidden === 'true';
    if (tall || gone || Object.keys(rest).some((k) => !k.includes(':'))) sheet.rows.set(r, { size: ht === undefined ? undefined : Math.round((Number(ht) * 96) / 72), hidden: gone, attrs: rest });
    let c = -1;
    for (const node of row.kids) {
      if (typeof node === 'string' || node.local !== 'c') continue;
      const at = node.attrs.r ? parseRef(node.attrs.r) : { r, c: c + 1 };
      if (!at || at.c >= MAX_COLS) throw new SheetError('This workbook has a cell outside the sheet.');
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
            let made = dateStyle.get(s);
            if (made === undefined) dateStyle.set(s, (made = styleIndex(wb, { ...wb.styles[s], numFmt: 'yyyy-mm-dd' })));
            s = made;
          }
        } else if (vText !== '') v = Number.isFinite(Number(vText)) ? Number(vText) : vText;
      }
      let f: string | undefined, fx: Record<string, string> | undefined;
      if (fNode) {
        const own = textOf(fNode);
        if (own.length > LIMITS.formula) throw new SheetError('This workbook has a formula that is too long.');
        const kind = fNode.attrs.t;
        if (kind === 'shared') {
          if (own) {
            f = plainFormula(own);
            shared.set(fNode.attrs.si, { f, r: at.r, c: at.c });
          } else {
            const master = shared.get(fNode.attrs.si);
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
      if (++count + before > LIMITS.cells) throw new SheetError('This workbook has more cells than can be opened.');
    }
  }

  const merges = kids(kid(root, 'mergeCells'), 'mergeCell');
  if (merges.length > LIMITS.merges) throw new SheetError('This workbook has too many merged cells.');
  for (const m of merges) { const g = parseRange(m.attrs.ref ?? ''); if (g) sheet.merges.push(g); }

  const filter = kid(root, 'autoFilter');
  const range = parseRange(filter?.attrs.ref ?? '');
  if (range) {
    const columns = new Map<number, string[]>();
    for (const column of kids(filter, 'filterColumn')) {
      const values = kids(kid(column, 'filters'), 'filter').map((x) => x.attrs.val ?? '');
      if (values.length) columns.set(range.c1 + Number(column.attrs.colId), values);
    }
    sheet.filter = { range, columns };
  }

  for (const rel of relations(files, sheet.part!)) {
    if (rel.external || (rel.type !== 'table' && rel.type !== 'pivotTable')) continue;
    const other = part(files, rel.target);
    if (!other) continue;
    const top = kids(other.root)[0];
    const ref = rel.type === 'table' ? top?.attrs.ref : kid(top, 'location')?.attrs.ref;
    const g = parseRange(ref ?? '');
    if (g) sheet.locked.push(g);
  }
  return count;
}

