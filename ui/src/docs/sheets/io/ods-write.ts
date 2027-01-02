// Saving OpenDocument. A table that did not change is left exactly as it was. In a changed one, every
// row, cell, column, group and header that was not edited keeps its own XML, repeats included.
import { writeHeld } from './ods-view';
import { Cell, CellError, DefinedName, LIMITS, MAX_COLS, MAX_ROWS, Line as SheetLine, Range, Sheet, SheetError, Value, Workbook, colOf, keyOf, rowOf, sameValue, styleUnder } from '../model';
import { XNode, Splice, append, attrs, escapeXml, kid, kids, parseXml, retag, splice } from '../xml';
import { formatValue, fromSerial, isDateFormat, isPercentFormat } from '../format';
import { quoteSheet, renameRefs } from '../formula/tokens';
import { styleXml } from './ods-style';
import { Entries, part, utf8 } from './package';
import { fromOdf, toOdf } from './ods-formula';
import { cellValue, isCell, lines, META, OdsMeta, RowRecord, saysMore, spanOf, TableRecord } from './ods';
import { lower } from '../lines';
import { pieces, repeated, repeatOf, segments, unmoved, walker } from './ods-axis';

const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n';
const NS = ['office', 'table', 'text', 'style', 'fo', 'of', 'number', 'svg', 'xlink']
  .map((n) => ` xmlns:${n}="${n === 'fo' ? 'urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0' : n === 'svg' ? 'urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0' : n === 'xlink' ? 'http://www.w3.org/1999/xlink' : `urn:oasis:names:tc:opendocument:xmlns:${n === 'number' ? 'datastyle' : n}:1.0`}"`).join('');
const SKELETON = `${HEAD}<office:document-content${NS} office:version="1.2"><office:automatic-styles/><office:body><office:spreadsheet/></office:body></office:document-content>`;

const ROWS = 'table:number-rows-repeated';
const COLS = 'table:number-columns-repeated';
const isRowWrap = (n: XNode) => n.local === 'table-rows' || n.local === 'table-row-group' || n.local === 'table-header-rows';
const isColWrap = (n: XNode) => n.local === 'table-columns' || n.local === 'table-column-group' || n.local === 'table-header-columns';
const NONE = { [COLS]: undefined, 'table:number-columns-spanned': undefined, 'table:number-rows-spanned': undefined };
const VALUE_ATTRS = ['table:formula', 'office:value-type', 'office:value', 'office:boolean-value', 'office:date-value', 'office:time-value', 'office:string-value', 'office:currency', 'calcext:value-type'];

const textXml = (s: string) => s.split('\n').map((line) => `<text:p>${escapeXml(line).replace(/\t/g, '<text:tab/>').replace(/^ | (?= )|(?<= ) $/g, '<text:s/>')}</text:p>`).join('');

function valueAttrs(cell: Cell, fmt: string, date1904: boolean): Record<string, string | undefined> {
  const { v } = cell;
  if (typeof v === 'boolean') return { 'office:value-type': 'boolean', 'office:boolean-value': String(v) };
  if (typeof v === 'string' || v instanceof CellError) return { 'office:value-type': 'string' };
  if (v === null) return {};
  if (isDateFormat(fmt)) {
    const p = fromSerial(v, date1904);
    const two = (n: number) => String(n).padStart(2, '0');
    if (p && v >= 1) return { 'office:value-type': 'date', 'office:date-value': `${p.y}-${two(p.m)}-${two(p.d)}${v % 1 ? `T${two(p.h)}:${two(p.min)}:${two(p.s)}` : ''}` };
    if (p) return { 'office:value-type': 'time', 'office:time-value': `PT${two(p.h)}H${two(p.min)}M${two(p.s)}S` };
  }
  return { 'office:value-type': isPercentFormat(fmt) ? 'percentage' : 'float', 'office:value': String(v) };
}

const shown = (cell: Cell, fmt: string, date1904: boolean) => (cell.v === null ? '' : textXml(typeof cell.v === 'string' ? cell.v : formatValue(cell.v, fmt, date1904).text));
const formulaOf = (cell: Cell) => (cell.f === undefined ? undefined : (cell.fx?.odf ?? toOdf(cell.f)));
const element = (tag: string, own: Record<string, string | number | undefined>, inside: string) => `<${tag}${attrs(own)}${inside ? `>${inside}</${tag}>` : '/>'}`;

/**
 * A changed cell that said more than its value: validation, currency, links and shapes stay. The
 * shown text and value attributes are written again only when the value or number format changed.
 */
function keptXml(cell: Cell, tag: string, own: Record<string, string | number | undefined>, fmt: string, date1904: boolean, was: string): string {
  const source = cell.orig!;
  const node = kids(parseXml(source))[0];
  const same = sameValue(cellValue(node, date1904), cell.v as Value) && fmt === was;
  const all: Record<string, string | number | undefined> = { ...node.attrs, ...NONE, ...own };
  all['table:formula'] = formulaOf(cell);
  if (!same) {
    for (const k of VALUE_ATTRS.slice(1)) all[k] = undefined;
    Object.assign(all, valueAttrs(cell, fmt, date1904));
    if (node.attrs['office:value-type'] === 'currency' && fmt === was && all['office:value-type'] === 'float') Object.assign(all, { 'office:value-type': 'currency', 'office:currency': node.attrs['office:currency'] });
  }
  const written = shown(cell, fmt, date1904);
  let inside = '', noted = false, texted = false;
  for (const k of kids(node)) {
    if (k.local === 'annotation') { inside += cell.note ?? ''; noted = true; }
    else if (k.local === 'p' && !same) { if (!texted) inside += written; texted = true; }
    else { inside += source.slice(k.start, k.end); texted ||= k.local === 'p'; }
  }
  if (!noted) inside = (cell.note ?? '') + inside;
  if (!texted && !same) inside += written;
  return element(tag, all, inside);
}

/** What is being written at one cell position. */
interface Spot {
  cell: Cell | undefined;
  /** The element of the file that sat here, and whether the model could not show what it said. */
  base?: XNode;
  unseen: boolean;
  covered: boolean;
  span?: { wide: number; tall: number };
}

interface Writer {
  text: string;
  date1904: boolean;
  /** False when writing a workbook that was opened from another kind of file. */
  own: boolean;
  styleName: (i: number) => string | undefined;
  /** A style that says nothing, for a plain cell where its row or column would give it another. */
  plain: () => string;
  fmt: (i: number) => string;
  fmtOfName: (name: string | undefined) => string;
}

/** The format an element was read with: that of its style, or what its place gives. */
const fmtOfCell = (w: Writer, node: XNode, under: number) => (node.attrs['table:style-name'] ? w.fmtOfName(node.attrs['table:style-name']) : w.fmt(under));

function cellXml(w: Writer, spot: Spot, under: number): string {
  const { base, span } = spot;
  let { cell } = spot;
  if (cell && !w.own) cell = { ...cell, raw: undefined, note: undefined, orig: undefined };
  const tag = spot.covered ? 'table:covered-table-cell' : 'table:table-cell';
  const spans = { 'table:number-columns-spanned': span?.wide, 'table:number-rows-spanned': span?.tall };
  const inner = (source: string, node: XNode) => source.slice(node.inner, node.close);
  // A position the model never held keeps what the file said about it.
  if (base && spot.unseen && (!cell || (cell.raw === undefined && cell.orig === undefined))) {
    const own: Record<string, string | number | undefined> = { ...base.attrs, ...NONE, ...spans };
    if (!cell) return element(tag, own, inner(w.text, base));
    for (const k of VALUE_ATTRS) own[k] = undefined;
    if (cell.s) own['table:style-name'] = w.styleName(cell.s);
    else if (under && !base.attrs['table:style-name']) own['table:style-name'] = w.plain();
    own['table:formula'] = formulaOf(cell);
    Object.assign(own, valueAttrs(cell, w.fmt(cell.s), w.date1904));
    const rest = kids(base).filter((k) => k.local !== 'p').map((k) => w.text.slice(k.start, k.end)).join('');
    return element(tag, own, rest + shown(cell, w.fmt(cell.s), w.date1904));
  }
  if (!cell) return element(tag, spans, '');
  // A cell that names no style takes that of its row or column, which after a move may not be its own.
  const style = w.styleName(cell.s) ?? (under ? w.plain() : undefined);
  if (cell.raw !== undefined) {
    const node = kids(parseXml(cell.raw))[0];
    const moved = !node.attrs['table:style-name'] && cell.s !== under ? { 'table:style-name': style } : {};
    return element(tag, { ...node.attrs, ...NONE, ...moved, ...spans }, inner(cell.raw, node));
  }
  if (cell.orig !== undefined) return keptXml(cell, tag, { ...spans, 'table:style-name': style }, w.fmt(cell.s), w.date1904, fmtOfCell(w, kids(parseXml(cell.orig))[0], under));
  const own = { 'table:style-name': style, 'table:formula': formulaOf(cell), ...spans, ...valueAttrs(cell, w.fmt(cell.s), w.date1904) };
  // A value and format that are as the element here had them keep the words it showed them with.
  if (base && !saysMore(base) && sameValue(cellValue(base, w.date1904), cell.v) && fmtOfCell(w, base, under) === w.fmt(cell.s)) {
    const words = kids(base, 'p').map((k) => w.text.slice(k.start, k.end)).join('');
    if (words) return element(tag, own, (cell.note ?? '') + words);
  }
  return element(tag, own, (cell.note ?? '') + shown(cell, w.fmt(cell.s), w.date1904));
}

/** Merged areas that are not where and as the file had them: their positions are written again. */
function changedMerges(sheet: Sheet, was: Range[], rowSegs: ReturnType<typeof segments>, colSegs: ReturnType<typeof segments>, spent: { merged: number }) {
  const key = (m: Range) => `${m.r1},${m.c1},${m.r2},${m.c2}`;
  const changed = new Map<number, Set<number>>();
  const covered = new Set<number>(), spans = new Map<number, { wide: number; tall: number }>();
  const mark = (r1: number, r2: number, c1: number, c2: number) => {
    if ((spent.merged += (r2 - r1) * (c2 - c1)) > LIMITS.cells) throw new SheetError('The merged areas in this workbook are too large to save as OpenDocument.', '呢本活頁簿嘅合併範圍太大，儲存唔到做 OpenDocument。');
    for (let r = r1; r < r2; r++) {
      let set = changed.get(r);
      if (!set) changed.set(r, (set = new Set()));
      for (let c = c1; c < c2; c++) set.add(c);
    }
  };
  const intact = new Map<string, Range>();
  for (const m of was) {
    const down = m.r2 - m.r1 + 1, across = m.c2 - m.c1 + 1;
    const rs = pieces(rowSegs, m.r1, down), cs = pieces(colSegs, m.c1, across);
    if (rs.length === 1 && cs.length === 1 && rs[0].b - rs[0].a === down && cs[0].b - cs[0].a === across) {
      const now = { r1: rs[0].a, c1: cs[0].a, r2: rs[0].b - 1, c2: cs[0].b - 1 };
      intact.set(key(now), now);
    } else for (const r of rs) for (const c of cs) mark(r.a, r.b, c.a, c.b);
  }
  const current = new Set(sheet.merges.map(key));
  for (const [name, m] of intact) if (!current.has(name)) mark(m.r1, m.r2 + 1, m.c1, m.c2 + 1);
  for (const m of sheet.merges) {
    if (intact.has(key(m))) continue;
    mark(m.r1, m.r2 + 1, m.c1, m.c2 + 1);
    spans.set(keyOf(m.r1, m.c1), { wide: m.c2 - m.c1 + 1, tall: m.r2 - m.r1 + 1 });
    for (let r = m.r1; r <= m.r2; r++) for (let c = m.c1; c <= m.c2; c++) if (r !== m.r1 || c !== m.c1) covered.add(keyOf(r, c));
  }
  return { changed, covered, spans };
}

interface TableOut {
  w: Writer;
  sheet: Sheet;
  node: XNode | undefined;
  was: TableRecord | undefined;
  columnStyle: (size: number, from?: string) => string;
  rowStyle: (size: number, from?: string) => string;
  /** What the names of this sheet are written as now; null when the file's element stays. */
  named: string | null;
  spent: { merged: number; written: number };
}

function tableXml({ w, sheet, node, was, columnStyle, rowStyle, spent, named }: TableOut): string {
  const { text } = w;
  const rowSegs = segments(sheet.shifts, 'r', MAX_ROWS), colSegs = segments(sheet.shifts, 'c', MAX_COLS);
  const merges = changedMerges(sheet, was?.merges ?? [], rowSegs, colSegs, spent);
  const sameColumns = unmoved(colSegs, MAX_COLS);
  const add = (xml: string) => {
    // Splitting repeats can write one element many times over, so what is written is counted.
    if ((spent.written += xml.length) > LIMITS.unpackedBytes) throw new SheetError('This workbook is too large to save as OpenDocument.', '呢本活頁簿太大，儲存唔到做 OpenDocument。');
    return xml;
  };

  const byRow = new Map<number, number[]>();
  let width = 0;
  for (const key of sheet.cells.keys()) {
    const r = rowOf(key), c = colOf(key);
    let list = byRow.get(r);
    if (!list) byRow.set(r, (list = []));
    list.push(c);
    if (c >= width) width = c + 1;
  }

  const rowNodes = node ? lines(node, 'table-row') : [];
  const record = (k: number): RowRecord | undefined => was?.rows[k];
  const lineAt = (rec: { line?: SheetLine; taken: number } | undefined, offset: number) => (rec && offset < rec.taken ? rec.line : undefined);

  /** Where each cell the model holds from a row element now is, by columns. */
  const spreads = new Map<number, { a: number; b: number; cell: Cell }[]>();
  const spread = (k: number) => {
    let out = spreads.get(k);
    if (out) return out;
    spreads.set(k, (out = []));
    const held = record(k)?.cells;
    if (!held) return out;
    let c = 0, j = 0;
    for (const item of kids(rowNodes[k])) {
      const many = repeatOf(item, COLS);
      if (isCell(item)) {
        const cell = held[j++];
        if (cell) for (const p of pieces(colSegs, c, many)) out.push({ a: p.a, b: p.b, cell });
      }
      c += many;
    }
    return out;
  };

  /** The rows to write anew, and in each the columns. */
  const edited = new Map<number, number[]>();
  const check = (r: number, k: number, offset: number) => {
    const expected = k < 0 ? [] : spread(k);
    const columns = new Set<number>(merges.changed.get(r));
    const own = byRow.get(r) ?? [];
    for (const c of own) {
      let low = 0, high = expected.length;
      while (low < high) {
        const mid = (low + high) >> 1;
        if (expected[mid].b <= c) low = mid + 1; else high = mid;
      }
      const e = expected[low];
      if (!e || e.a > c || e.cell !== sheet.cells.get(keyOf(r, c))) columns.add(c);
    }
    for (const e of expected) for (let c = e.a; c < e.b; c++) if (!sheet.cells.has(keyOf(r, c))) columns.add(c);
    const line = sheet.rows.get(r);
    if (columns.size || line !== lineAt(record(k), offset)) edited.set(r, [...columns].sort((a, b) => a - b));
  };

  const modelRows = [...new Set([...byRow.keys(), ...sheet.rows.keys(), ...merges.changed.keys()])].sort((a, b) => a - b);
  let next = 0, o = 0;
  rowNodes.forEach((row, k) => {
    const down = repeatOf(row, ROWS);
    for (const p of pieces(rowSegs, o, down)) {
      while (next < modelRows.length && modelRows[next] < p.a) check(modelRows[next++], -1, 0);
      const offset = (r: number) => p.orig - o + r - p.a;
      if (spread(k).length) {
        for (let r = p.a; r < p.b; r++) check(r, k, offset(r));
        next = lower(modelRows, p.b);
      } else while (next < modelRows.length && modelRows[next] < p.b) { const r = modelRows[next++]; check(r, k, offset(r)); }
    }
    o += down;
  });
  while (next < modelRows.length) check(modelRows[next++], -1, 0);

  /** The cells of one row: `base` is its element in the file, `r` is set when the row is edited. */
  const cells = (base: XNode | undefined, k: number, r: number, columns: number[]) => {
    const held = k < 0 ? undefined : record(k)?.cells;
    const at = new Map<XNode, number>();
    if (base && columns.length) kids(base).filter(isCell).forEach((n, j) => at.set(n, j));
    const walk = walker({
      text, segs: colSegs, edits: columns, repeat: COLS, isItem: isCell, isWrap: () => false,
      keep: (cell, times) => add(repeated(text, cell, COLS, times)),
      blank: (times) => `<table:table-cell${attrs({ [COLS]: times > 1 ? times : undefined })}/>`,
      edit: (c, cellNode) => {
        const key = keyOf(r, c);
        const changed = !!merges.changed.get(r)?.has(c);
        const spanned = cellNode && !changed ? { wide: spanOf(cellNode, 'table:number-columns-spanned'), tall: spanOf(cellNode, 'table:number-rows-spanned') } : undefined;
        return add(cellXml(w, {
          cell: sheet.cells.get(key),
          base: cellNode,
          unseen: !cellNode || !held?.[at.get(cellNode)!],
          covered: cellNode && !changed ? cellNode.local === 'covered-table-cell' : merges.covered.has(key),
          span: changed || !cellNode ? merges.spans.get(key) : spanned!.wide > 1 || spanned!.tall > 1 ? spanned : undefined,
        }, styleUnder(sheet.styled, r, c)));
      },
    });
    let out = '', from = base?.inner ?? 0;
    if (base) for (const child of kids(base)) {
      out += text.slice(from, child.start) + (walk.take(child) ?? text.slice(child.start, child.end));
      from = child.end;
    }
    return out + walk.rest();
  };

  /** A row's own XML with its cells moved along the columns, made once per element. */
  const moved = new Map<number, string>();
  const keepRow = (row: XNode, times: number, k: number) => {
    if (sameColumns) return add(repeated(text, row, ROWS, times));
    let inside = moved.get(k);
    if (inside === undefined) moved.set(k, (inside = cells(row, k, -1, []) || '<table:table-cell/>'));
    const open = repeated(text, { ...row, end: row.inner } as XNode, ROWS, times).replace(/\/>$/, '>');
    return add(`${open}${inside}</${row.name}>`);
  };

  const rowXml = (r: number, row: XNode | undefined, k: number, offset: number) => {
    const line = sheet.rows.get(r), expected = lineAt(record(k), offset);
    const own: Record<string, string | undefined> = { ...row?.attrs, [ROWS]: undefined };
    if (line !== expected && line) {
      if (line.size !== undefined && line.size !== expected?.size) own['table:style-name'] = rowStyle(line.size, own['table:style-name']);
      if (line.hidden !== undefined && line.hidden !== !!expected?.hidden) own['table:visibility'] = line.hidden ? (sheet.filter ? 'filter' : 'collapse') : undefined;
    }
    return add(`<table:table-row${attrs(own)}>${cells(row, k, r, edited.get(r)!) || '<table:table-cell/>'}</table:table-row>`);
  };

  const rows = walker({
    text, segs: rowSegs, edits: [...edited.keys()].sort((a, b) => a - b), repeat: ROWS,
    isItem: (n) => n.local === 'table-row', isWrap: isRowWrap,
    keep: keepRow,
    blank: (times) => `<table:table-row${attrs({ [ROWS]: times > 1 ? times : undefined })}><table:table-cell/></table:table-row>`,
    edit: (r, row, k, offset) => rowXml(r, row, k, offset),
  });

  // Columns: only those whose width or visibility is not what the file's element gave them.
  const colNodes = node ? lines(node, 'table-column') : [];
  const colEdits: number[] = [];
  const modelCols = [...sheet.cols.keys()].sort((a, b) => a - b);
  let col = 0, col0 = 0, declared = 0;
  const checkCol = (c: number, k: number, offset: number) => { if (sheet.cols.get(c) !== lineAt(was?.cols[k], offset)) colEdits.push(c); };
  colNodes.forEach((n, k) => {
    const many = repeatOf(n, COLS);
    for (const p of pieces(colSegs, col0, many)) {
      while (col < modelCols.length && modelCols[col] < p.a) checkCol(modelCols[col++], -1, 0);
      while (col < modelCols.length && modelCols[col] < p.b) { const c = modelCols[col++]; checkCol(c, k, p.orig - col0 + c - p.a); }
      declared = Math.max(declared, p.b);
    }
    col0 += many;
  });
  while (col < modelCols.length) checkCol(modelCols[col++], -1, 0);
  // Cells written past the last column element need columns to stand in.
  let needed = 0;
  for (const list of edited.values()) if (list.length) needed = Math.max(needed, list[list.length - 1] + 1);

  const columns = walker({
    text, segs: colSegs, edits: colEdits, repeat: COLS,
    isItem: (n) => n.local === 'table-column', isWrap: isColWrap,
    keep: (n, times) => add(repeated(text, n, COLS, times)),
    blank: (times) => `<table:table-column${attrs({ [COLS]: times > 1 ? times : undefined })}/>`,
    edit: (c, n, k, offset) => {
      const line = sheet.cols.get(c), expected = lineAt(was?.cols[k], offset);
      const own: Record<string, string | undefined> = { ...n?.attrs, [COLS]: undefined };
      if (line) {
        if (line.size !== undefined && line.size !== expected?.size) own['table:style-name'] = columnStyle(line.size, own['table:style-name']);
        else if (!n && w.own) Object.assign(own, line.attrs, { [COLS]: undefined });
        if (!!line.hidden !== !!expected?.hidden) own['table:visibility'] = line.hidden ? 'collapse' : undefined;
      }
      return add(`<table:table-column${attrs(own)}/>`);
    },
  });
  const columnsNeeded = () => columns.rest(needed > declared ? needed : 0);

  const children = node ? kids(node) : [];
  const isRowish = (n: XNode) => n.local === 'table-row' || isRowWrap(n);
  const isColish = (n: XNode) => n.local === 'table-column' || isColWrap(n);
  let lastCol = -1, lastRow = -1;
  children.forEach((n, i) => { if (isColish(n)) lastCol = i; if (isRowish(n)) lastRow = i; });

  let out = '', from = node?.inner ?? 0, columnsDone = false, rowsDone = false;
  let namesDone = false;
  children.forEach((child, i) => {
    out += text.slice(from, child.start);
    from = child.end;
    if (child.local === 'named-expressions' && named !== null) {
      out += named;
      namesDone = true;
      return;
    }
    if (lastCol < 0 && !columnsDone && isRowish(child)) { out += columnsNeeded(); columnsDone = true; }
    out += (isColish(child) ? columns.take(child) : isRowish(child) ? rows.take(child) : null) ?? text.slice(child.start, child.end);
    if (i === lastCol) { out += columnsNeeded(); columnsDone = true; }
    if (i === lastRow) { out += rows.rest(); rowsDone = true; }
  });
  if (!columnsDone) out += columnsNeeded();
  if (!rowsDone) out += rows.rest() || (node ? '' : '<table:table-row><table:table-cell/></table:table-row>');
  // The names of a sheet are the last thing in its table.
  if (!namesDone && named) out += named;

  const open = node ? retag(node, { 'table:name': sheet.name }) : `<table:table${attrs({ 'table:name': sheet.name })}>`;
  return `${open}${out}</${node?.name ?? 'table:table'}>`;
}

/** A new or changed name: a range when it is one address, otherwise an expression. */
function namedXml(wb: Workbook, d: DefinedName, node: XNode | undefined): string {
  const odf = toOdf(d.formula);
  const first = `$${quoteSheet(wb.sheets[d.sheet ?? 0].name)}.`;
  const range = /^of:=\[([^\[\]]*)\]$/.exec(odf)?.[1].replace(/(^|:)\./g, `$1${first}`);
  const own: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(node?.attrs ?? d.attrs ?? {})) if (k.startsWith('table:')) own[k] = v;
  own['table:name'] = d.name;
  const expression = !range || node?.local === 'named-expression';
  delete own[expression ? 'table:cell-range-address' : 'table:expression'];
  if (expression) own['table:expression'] = odf;
  else own['table:cell-range-address'] = range;
  return `<table:${expression ? 'named-expression' : 'named-range'}${attrs(own)}/>`;
}

/** The names of the workbook or of one sheet, as they are written now; null when nothing changed. */
function namesXml(wb: Workbook, meta: OdsMeta, text: string, container: XNode | undefined, sheet: number | undefined): string | null {
  const left = new Map(wb.names.filter((d) => d.sheet === sheet).map((d) => [d.name.toLowerCase(), d]));
  /** Where a name is read from follows its sheet when that was renamed. */
  const rebased = (node: XNode, xml: string) => {
    const base = node.attrs['table:base-cell-address'];
    const formula = base === undefined ? null : fromOdf(`of:=[${base}]`);
    if (!formula) return xml;
    let moved = formula;
    for (const s of wb.sheets) {
      const was = meta.tables.get(s.id)?.name;
      if (was !== undefined && was !== s.name) moved = renameRefs(moved, was, s.name);
    }
    if (moved === formula) return xml;
    const next = toOdf(moved).slice(5, -1);
    return xml.replace(/table:base-cell-address="[^"]*"/, () => `table:base-cell-address="${escapeXml(next)}"`);
  };
  let inside = '', from = container?.inner ?? 0, changed = false;
  for (const node of kids(container)) {
    const read = meta.named.get(node.start);
    let xml = text.slice(node.start, node.end);
    if (read) {
      const now = left.get(read.name.toLowerCase());
      left.delete(read.name.toLowerCase());
      const next = !now ? '' : rebased(node, now.formula === read.formula ? xml : namedXml(wb, now, node));
      changed ||= next !== xml;
      xml = next;
    }
    inside += text.slice(from, node.start) + xml;
    from = node.end;
  }
  if (!changed && !left.size) return null;
  inside += container ? text.slice(from, container.close) : '';
  inside += [...left.values()].map((d) => namedXml(wb, d, undefined)).join('');
  return inside && `<table:named-expressions>${inside}</table:named-expressions>`;
}

export function odsParts(wb: Workbook): Entries {
  const own = wb.format === 'ods' && !!wb.source && META.has(wb);
  const meta: OdsMeta = own ? META.get(wb)! : { styleNames: new Map(), styleCount: 1, named: new Map(), tables: new Map() };
  const files: Entries = own ? { ...wb.source!.files } : {
    mimetype: utf8('application/vnd.oasis.opendocument.spreadsheet'),
    'META-INF/manifest.xml': utf8(`${HEAD}<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>`),
    'content.xml': utf8(SKELETON),
  };
  const doc = own ? part(files, 'content.xml')! : { text: SKELETON, root: parseXml(SKELETON) };
  const root = kids(doc.root)[0];
  const automatic = kid(root, 'automatic-styles');
  const body = kid(kid(root, 'body'), 'spreadsheet')!;
  const tables = kids(body, 'table');
  const byName = new Map(kids(automatic).filter((n) => n.local === 'style').map((n) => [n.attrs['style:name'], n]));
  const stylesPart = own ? part(files, 'styles.xml') : null;
  const shared = kids(kid(stylesPart ? kids(stylesPart.root)[0] : undefined, 'styles'));
  // No new style may take a name the file already uses, for a style of any kind.
  const taken = new Set([...kids(automatic), ...shared].map((n) => n.attrs['style:name']));
  const added: string[] = [];
  const made = new Map<number, string>();
  const styleName = (i: number): string | undefined => {
    if (!i) return undefined;
    if (i < meta.styleCount) return meta.styleNames.get(i);
    let name = made.get(i);
    if (!name) {
      let n = i;
      while (taken.has(`ms${n}`) || taken.has(`ms${n}n`)) n += wb.styles.length;
      made.set(i, (name = `ms${n}`));
      const st = wb.styles[i];
      // The style it was made from: an automatic one is copied, a named one becomes the parent.
      const from = own && st.base !== undefined ? meta.styleNames.get(st.base) : undefined;
      const node = from === undefined ? undefined : byName.get(from);
      const was = from === undefined ? wb.styles[0] : wb.styles[st.base!];
      added.push(styleXml(name, st, was, { text: doc.text, node, parent: node ? undefined : from }));
    }
    return name;
  };
  let bare: string | undefined;
  const plain = (): string => {
    if (bare !== undefined) return bare;
    if (shared.some((n) => n.local === 'style' && n.attrs['style:name'] === 'Default' && n.attrs['style:family'] === 'table-cell')) return (bare = 'Default');
    let n = 0;
    while (taken.has(`msp${n}`)) n++;
    added.push(`<style:style style:name="msp${n}" style:family="table-cell"/>`);
    return (bare = `msp${n}`);
  };
  /** A style for a column width or a row height: a copy of the old one with that one property changed. */
  const sized = (prefix: string, family: string, property: string) => {
    const names = new Map<string, string>();
    let n = 0;
    return (size: number, from?: string) => {
      const key = `${size} ${from ?? ''}`;
      let name = names.get(key);
      if (!name) {
        while (taken.has(`${prefix}${n}`)) n++;
        names.set(key, (name = `${prefix}${n++}`));
        const old = from === undefined ? undefined : byName.get(from);
        const held = kid(old, `${family}-properties`);
        const own: Record<string, string | undefined> = { ...held?.attrs, [property]: `${((size * 2.54) / 96).toFixed(3)}cm` };
        if (family === 'table-row') own['style:use-optimal-row-height'] = 'false';
        const head = old ? { ...old.attrs, 'style:name': name } : { 'style:name': name, 'style:family': family, 'style:parent-style-name': from };
        const inside = held ? doc.text.slice(held.inner, held.close) : '';
        added.push(`<style:style${attrs(head)}><style:${family}-properties${attrs(own)}${inside ? `>${inside}</style:${family}-properties>` : '/>'}</style:style>`);
      }
      return name;
    };
  };
  const columnStyle = sized('msc', 'table-column', 'style:column-width');
  const rowStyle = sized('msr', 'table-row', 'style:row-height');

  const formats = new Map([...meta.styleNames].map(([i, name]) => [name, wb.styles[i]?.numFmt ?? 'General']));
  const writer: Writer = {
    text: doc.text,
    date1904: wb.date1904,
    own,
    styleName,
    plain,
    fmt: (i) => wb.styles[i]?.numFmt ?? 'General',
    fmtOfName: (name) => (name && formats.get(name)) || 'General',
  };
  const spent = { merged: 0, written: 0 };

  let xml = wb.sheets.map((sheet, index) => {
    const was = meta.tables.get(sheet.id);
    const node = was ? tables[was.index] : undefined;
    const local = kid(node, 'named-expressions');
    const named = namesXml(wb, meta, doc.text, local, index);
    if (node && !sheet.dirty) {
      if (named === null) return doc.text.slice(node.start, node.end);
      const [a, b] = local ? [local.start, local.end] : [node.close, node.close];
      return doc.text.slice(node.start, a) + named + doc.text.slice(b, node.end);
    }
    return tableXml({ w: writer, sheet, node, was, columnStyle, rowStyle, spent, named });
  }).join('');
  const edits: Splice[] = [];
  const old = kid(body, 'named-expressions');
  const group = namesXml(wb, meta, doc.text, old, undefined);
  if (group !== null) {
    if (old) edits.push([old.start, old.end, group]);
    // Named ranges come right after the tables.
    else xml += group;
  }
  if (tables.length) edits.push([tables[0].start, tables[0].end, xml], ...tables.slice(1).map((t): Splice => [t.start, t.end, '']));
  else edits.push(append(doc.text, body, xml));
  if (added.length) edits.push(automatic ? append(doc.text, automatic, added.join('')) : [root.inner, root.inner, `<office:automatic-styles>${added.join('')}</office:automatic-styles>`]);
  files['content.xml'] = utf8(splice(doc.text, edits));
  writeHeld(files, wb, own);
  return files;
}
