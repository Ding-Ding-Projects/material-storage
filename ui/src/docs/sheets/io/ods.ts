// OpenDocument spreadsheets. A table that did not change is left exactly as it was; a changed one is
// written again with its untouched cells copied over and everything else in it kept in place.
import { Borders, Cell, CellError, LIMITS, MAX_COLS, MAX_ROWS, Sheet, SheetError, Style, Value, Workbook, colOf, keyOf, newSheet, rowOf } from '../model';
import { XNode, Splice, append, attrs, escapeXml, find, kid, kids, parseXml, retag, splice, textOf } from '../xml';
import { formatValue, fromSerial, isDateFormat, parseDate } from '../format';
import { quoteSheet } from '../formula/tokens';
import { Entries, part, utf8, writePackage } from './package';
import { fromOdf, toOdf } from './ods-formula';
import { colour } from './common';

interface Table { columns: string; rows: Map<string, number> }
interface OdsMeta {
  styleNames: Map<number, string>;
  styleCount: number;
  names: Workbook['names'];
  /** Each sheet's table as it was read, by sheet id. */
  tables: Map<number, { index: number; cols: Sheet['cols'] }>;
}
const META = new WeakMap<Workbook, OdsMeta>();
const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n';
const NS = ['office', 'table', 'text', 'style', 'fo', 'of', 'number', 'svg', 'xlink']
  .map((n) => ` xmlns:${n}="${n === 'fo' ? 'urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0' : n === 'svg' ? 'urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0' : n === 'xlink' ? 'http://www.w3.org/1999/xlink' : `urn:oasis:names:tc:opendocument:xmlns:${n === 'number' ? 'datastyle' : n}:1.0`}"`).join('');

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

const SIDES = ['top', 'right', 'bottom', 'left'] as const;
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

/** The words of a cell, without its comment. */
function cellText(cell: XNode): string {
  let size = 0;
  const walk = (n: XNode): string => n.kids.map((k) => {
    if (typeof k === 'string') return k;
    if (k.local === 's') { const many = Math.min(LIMITS.text, Number(k.attrs['text:c'] ?? 1) || 1); size += many; if (size > 1_000_000) throw new SheetError('A cell in this file holds too much text.'); return ' '.repeat(many); }
    if (k.local === 'tab') return '\t';
    if (k.local === 'line-break') return '\n';
    return k.local === 'annotation' ? '' : walk(k);
  }).join('');
  return kids(cell, 'p').map(walk).join('\n');
}

/** Rows or columns wherever grouping has put them. */
function lines(table: XNode, item: string, out: XNode[] = []): XNode[] {
  for (const k of kids(table)) {
    if (k.local === item) out.push(k);
    else if (k.local === `${item}s` || k.local === `${item}-group` || k.local === `${item === 'table-row' ? 'table-header-rows' : 'table-header-columns'}`) lines(k, item, out);
  }
  return out;
}
const isLine = (n: XNode) => /^table-(header-)?(row|column)(s|-group)?$/.test(n.local);
const spanOf = (n: XNode, name: string) => Math.max(1, Number(n.attrs[name] ?? 1) || 1);

export function readOds(files: Entries, bytes: Uint8Array): Workbook {
  const manifest = part(files, 'META-INF/manifest.xml');
  if (manifest && find(manifest.root, 'encryption-data').length) throw new SheetError('This file is locked with a password, so it cannot be opened.');
  const doc = part(files, 'content.xml');
  const root = doc && kids(doc.root)[0];
  const body = kid(kid(root ?? undefined, 'body'), 'spreadsheet');
  if (!doc || !body) throw new SheetError('This is not an OpenDocument spreadsheet.');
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
      if (i >= LIMITS.styles) throw new SheetError('This workbook has too many different cell styles.');
      styleOf.set(name, i);
      meta.styleNames.set(i, name);
    }
    return i;
  };
  const widthOf = (name: string, child: string, attribute: string) => pixels(kid(byName.get(name), child)?.attrs[attribute]);

  const tables = kids(body, 'table');
  if (!tables.length) throw new SheetError('This workbook has no sheets.');
  if (tables.length > LIMITS.sheets) throw new SheetError('This workbook has too many sheets.');
  let total = 0;
  tables.forEach((table, index) => {
    const sheet = newSheet(wb, table.attrs['table:name'] ?? `Sheet${index + 1}`);
    sheet.dirty = false;
    wb.sheets.push(sheet);
    let c = 0;
    for (const col of lines(table, 'table-column')) {
      const many = spanOf(col, 'table:number-columns-repeated');
      const size = widthOf(col.attrs['table:style-name'], 'table-column-properties', 'style:column-width');
      const hidden = col.attrs['table:visibility'] === 'collapse';
      if ((size !== undefined || hidden) && many <= 1024) for (let i = 0; i < many && c + i < MAX_COLS; i++) sheet.cols.set(c + i, { size, hidden, attrs: { ...col.attrs } });
      c += many;
    }
    let r = 0;
    for (const row of lines(table, 'table-row')) {
      const down = spanOf(row, 'table:number-rows-repeated');
      const size = widthOf(row.attrs['table:style-name'], 'table-row-properties', 'style:row-height');
      const hidden = !!row.attrs['table:visibility'] && row.attrs['table:visibility'] !== 'visible';
      const items: { c: number; many: number; node: XNode }[] = [];
      let at = 0, content = false;
      for (const node of kids(row)) {
        const many = spanOf(node, 'table:number-columns-repeated');
        if (node.local === 'table-cell' || node.local === 'covered-table-cell') {
          const holds = node.attrs['office:value-type'] !== undefined || node.attrs['table:formula'] !== undefined || node.kids.some((k) => typeof k !== 'string');
          // Long runs of formatted but empty cells only fill out the grid; they are left out.
          if (holds || (node.attrs['table:style-name'] && many <= 256)) { items.push({ c: at, many, node }); content ||= holds; }
        }
        at += many;
      }
      const repeat = content ? down : Math.min(down, down <= 1000 ? down : 0);
      if ((hidden || (size !== undefined && down <= 1000)) && down <= 10_000) for (let i = 0; i < down && r + i < MAX_ROWS; i++) sheet.rows.set(r + i, { size, hidden, attrs: { ...row.attrs } });
      for (let i = 0; i < repeat; i++) {
        if (r + i >= MAX_ROWS) throw new SheetError('This workbook has a row outside the sheet.');
        for (const item of items) for (let j = 0; j < item.many; j++) {
          if (item.c + j >= MAX_COLS) throw new SheetError('This workbook has a cell outside the sheet.');
          const cell = readCell(doc.text, item.node, style(item.node.attrs['table:style-name']), wb);
          if (!cell) continue;
          sheet.cells.set(keyOf(r + i, item.c + j), cell);
          if (++total > LIMITS.cells) throw new SheetError('This workbook has more cells than can be opened.');
          const wide = spanOf(item.node, 'table:number-columns-spanned'), tall = spanOf(item.node, 'table:number-rows-spanned');
          if (wide > 1 || tall > 1) {
            if (sheet.merges.length >= LIMITS.merges) throw new SheetError('This workbook has too many merged cells.');
            sheet.merges.push({ r1: r + i, c1: item.c + j, r2: Math.min(MAX_ROWS, r + i + tall) - 1, c2: Math.min(MAX_COLS, item.c + j + wide) - 1 });
          }
        }
      }
      r += down;
    }
    meta.tables.set(sheet.id, { index, cols: sheet.cols });
  });

  for (const named of kids(kid(body, 'named-expressions'), 'named-range')) {
    const address = named.attrs['table:cell-range-address'] ?? '';
    const formula = fromOdf(`of:=[${address}]`);
    if (formula) wb.names.push({ name: named.attrs['table:name'] ?? '', formula });
  }
  meta.styleCount = wb.styles.length;
  META.set(wb, meta);
  return wb;
}

function readCell(text: string, node: XNode, s: number, wb: Workbook): Cell | null {
  const type = node.attrs['office:value-type'];
  let v: Value = null;
  if (type === 'float' || type === 'percentage' || type === 'currency') v = Number(node.attrs['office:value']) || 0;
  else if (type === 'boolean') v = node.attrs['office:boolean-value'] === 'true';
  else if (type === 'date') {
    const date = parseDate(node.attrs['office:date-value'] ?? '', wb.date1904);
    v = date ? date.serial : (node.attrs['office:date-value'] ?? '');
  } else if (type === 'time') {
    const m = /^PT(\d+)H(\d+)M([\d.]+)S$/.exec(node.attrs['office:time-value'] ?? '');
    v = m ? (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) / 86_400 : cellText(node);
  } else if (type === 'string') v = node.attrs['office:string-value'] ?? cellText(node);
  let f: string | undefined, fx: Record<string, string> | undefined;
  const formula = node.attrs['table:formula'];
  if (formula !== undefined) {
    if (formula.length > LIMITS.formula) throw new SheetError('This workbook has a formula that is too long.');
    const plain = node.attrs['table:number-matrix-columns-spanned'] === undefined ? fromOdf(formula) : null;
    if (plain === null) { f = formula.replace(/^(of:)?=/, ''); fx = { odf: formula }; }
    else f = plain;
    // LibreOffice writes an error as a string starting with "#" or "Err:".
    if (typeof v === 'string' && /^(#[A-Z/0!?]+|Err:\d+)$/.test(v)) v = new CellError(v);
  }
  const annotated = node.kids.some((k) => typeof k !== 'string');
  if (v === null && f === undefined && !s && !annotated) return null;
  const comment = kid(node, 'annotation');
  return { v, f, s, fx, raw: text.slice(node.start, node.end), note: comment && text.slice(comment.start, comment.end) };
}

// Saving.
const textXml = (s: string) => s.split('\n').map((line) => `<text:p>${escapeXml(line).replace(/\t/g, '<text:tab/>').replace(/^ | (?= )|(?<= ) $/g, '<text:s/>')}</text:p>`).join('');

/** Formats that can be written as OpenDocument number styles; others are left out. */
function formatStyle(name: string, code: string): string {
  if (code === 'General') return '';
  if (code === '@') return `<number:text-style style:name="${name}"><number:text-content/></number:text-style>`;
  const first = code.split(';')[0].replace(/\[[^\]]*\]/g, '');
  if (isDateFormat(code)) {
    let body = '', last = '';
    for (const m of first.matchAll(/AM\/PM|y+|m+|d+|h+|s+|"([^"]*)"|\\(.)|./gi)) {
      const t = m[0].toLowerCase();
      const long = t.length > 1 ? ' number:style="long"' : '';
      if (t[0] === 'y') body += `<number:year${t.length > 2 ? ' number:style="long"' : ''}/>`;
      else if (t[0] === 'd') body += t.length > 2 ? `<number:day-of-week${t.length > 3 ? ' number:style="long"' : ''}/>` : `<number:day${long}/>`;
      else if (t[0] === 'h') body += `<number:hours${long}/>`;
      else if (t[0] === 's') body += `<number:seconds${long}/>`;
      else if (t === 'am/pm') body += '<number:am-pm/>';
      else if (t[0] === 'm') body += last === 'h' && t.length <= 2 ? `<number:minutes${long}/>` : `<number:month${t.length > 2 ? ` number:textual="true"${t.length > 3 ? ' number:style="long"' : ''}` : long}/>`;
      else body += `<number:text>${escapeXml(m[1] ?? m[2] ?? m[0])}</number:text>`;
      if (/^[ymdhs]/.test(t)) last = t[0];
    }
    return `<number:date-style style:name="${name}">${body}</number:date-style>`;
  }
  const m = /[#0][#0,]*(\.0+)?/.exec(first);
  if (!m) return '';
  const literal = (s: string) => { const t = s.replace(/["\\]|_./g, ''); return t ? `<number:text>${escapeXml(t)}</number:text>` : ''; };
  const number = `<number:number number:decimal-places="${m[1] ? m[1].length - 1 : 0}" number:min-integer-digits="1"${m[0].includes(',') ? ' number:grouping="true"' : ''}/>`;
  const tag = first.includes('%') ? 'percentage-style' : 'number-style';
  return `<number:${tag} style:name="${name}">${literal(first.slice(0, m.index))}${number}${literal(first.slice(m.index + m[0].length))}</number:${tag}>`;
}

/** An automatic cell style for one of ours, starting from the style it was made from. */
function styleXml(name: string, st: Style, base: XNode | undefined, text: string): string {
  const group = (local: string, managed: Record<string, string | undefined>) => {
    const own: Record<string, string | undefined> = { ...kid(base, local)?.attrs, ...managed };
    const xml = attrs(own);
    return xml ? `<style:${local}${xml}/>` : '';
  };
  const cell: Record<string, string | undefined> = { 'fo:background-color': st.fill, 'fo:wrap-option': st.wrap ? 'wrap' : undefined, 'fo:border': undefined };
  for (const side of SIDES) {
    const e = st.border?.[side];
    cell[`fo:border-${side}`] = e ? `${e.style === 'medium' || e.style === 'thick' ? '2pt' : '0.75pt'} ${e.style === 'dashed' || e.style === 'dotted' || e.style === 'double' ? e.style : 'solid'} ${e.color ?? '#000000'}` : undefined;
  }
  const data = formatStyle(`${name}n`, st.numFmt);
  const head = attrs({ 'style:name': name, 'style:family': 'table-cell', 'style:parent-style-name': base?.attrs['style:parent-style-name'], 'style:data-style-name': data ? `${name}n` : undefined });
  return `${data}<style:style${head}>${group('table-cell-properties', cell)}${group('paragraph-properties', { 'fo:text-align': st.align === 'right' ? 'end' : st.align === 'left' ? 'start' : st.align })}${group('text-properties', {
    'fo:font-weight': st.bold ? 'bold' : undefined,
    'fo:font-style': st.italic ? 'italic' : undefined,
    'style:text-underline-style': st.underline ? 'solid' : undefined,
    'fo:color': st.color,
  })}</style:style>`;
}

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
  return { 'office:value-type': fmt.includes('%') ? 'percentage' : 'float', 'office:value': String(v) };
}

function cellXml(cell: Cell | undefined, styleName: string | undefined, fmt: string, date1904: boolean, covered: boolean, span: { wide: number; tall: number } | undefined, repeat: number): string {
  const tag = covered ? 'table:covered-table-cell' : 'table:table-cell';
  const extra = {
    'table:number-columns-repeated': repeat > 1 ? repeat : undefined,
    'table:number-columns-spanned': span?.wide,
    'table:number-rows-spanned': span?.tall,
  };
  if (cell?.raw !== undefined) {
    const node = kids(parseXml(cell.raw))[0];
    const own = { ...node.attrs, 'table:number-columns-repeated': undefined, 'table:number-columns-spanned': undefined, 'table:number-rows-spanned': undefined } as Record<string, string | undefined>;
    const inner = cell.raw.slice(node.inner, node.close);
    return `<${tag}${attrs({ ...own, ...extra })}${inner ? `>${inner}</${tag}>` : '/>'}`;
  }
  if (!cell) return `<${tag}${attrs(extra)}/>`;
  const inside = (cell.note ?? '') + (cell.v === null ? '' : textXml(typeof cell.v === 'string' ? cell.v : formatValue(cell.v, fmt, date1904).text));
  const formula = cell.f === undefined ? undefined : (cell.fx?.odf ?? toOdf(cell.f));
  const own = { 'table:style-name': styleName, 'table:formula': formula, ...extra, ...valueAttrs(cell, fmt, date1904) };
  return `<${tag}${attrs(own)}${inside ? `>${inside}</${tag}>` : '/>'}`;
}

const SKELETON = `${HEAD}<office:document-content${NS} office:version="1.2"><office:automatic-styles/><office:body><office:spreadsheet/></office:body></office:document-content>`;

export function writeOds(wb: Workbook): Uint8Array {
  const own = wb.format === 'ods' && !!wb.source && META.has(wb);
  const meta: OdsMeta = own ? META.get(wb)! : { styleNames: new Map(), styleCount: 1, names: [], tables: new Map() };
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
  const added: string[] = [];
  const made = new Map<number, string>();
  const styleName = (i: number): string | undefined => {
    if (!i) return undefined;
    if (i < meta.styleCount) return meta.styleNames.get(i);
    let name = made.get(i);
    if (!name) {
      let n = i;
      while (byName.has(`ms${n}`)) n += wb.styles.length;
      made.set(i, (name = `ms${n}`));
      const st = wb.styles[i];
      const base = own && st.base !== undefined ? byName.get(meta.styleNames.get(st.base)!) : undefined;
      added.push(styleXml(name, st, base, doc.text));
    }
    return name;
  };
  const columnStyles = new Map<number, string>();
  const columnStyle = (size: number) => {
    let name = columnStyles.get(size);
    if (!name) {
      let n = columnStyles.size;
      while (byName.has(`msc${n}`)) n++;
      columnStyles.set(size, (name = `msc${n}`));
      byName.set(name, null as never);
      added.push(`<style:style style:name="${name}" style:family="table-column"><style:table-column-properties style:column-width="${((size * 2.54) / 96).toFixed(3)}cm"/></style:style>`);
    }
    return name;
  };

  const tableXml = (sheet: Sheet): string => {
    const was = meta.tables.get(sheet.id);
    const node = was ? tables[was.index] : undefined;
    if (node && !sheet.dirty) return doc.text.slice(node.start, node.end);
    const rows = new Map<number, number[]>();
    let width = 1;
    const covered = new Set<number>(), spans = new Map<number, { wide: number; tall: number }>();
    for (const m of sheet.merges) {
      if ((m.r2 - m.r1 + 1) * (m.c2 - m.c1 + 1) > 100_000) throw new SheetError('A merged area in this workbook is too large to save as OpenDocument.');
      spans.set(keyOf(m.r1, m.c1), { wide: m.c2 - m.c1 + 1, tall: m.r2 - m.r1 + 1 });
      for (let r = m.r1; r <= m.r2; r++) for (let c = m.c1; c <= m.c2; c++) if (r !== m.r1 || c !== m.c1) covered.add(keyOf(r, c));
    }
    for (const key of new Set([...sheet.cells.keys(), ...covered, ...spans.keys()])) {
      const r = rowOf(key);
      let list = rows.get(r);
      if (!list) rows.set(r, (list = []));
      list.push(colOf(key));
      width = Math.max(width, colOf(key) + 1);
    }
    for (const r of sheet.rows.keys()) if (!rows.has(r)) rows.set(r, []);

    // The file's own column elements stay while no width changed and no column moved.
    let columns: string;
    if (node && was!.cols === sheet.cols) columns = kids(node).filter((n) => /column/.test(n.local)).map((n) => doc.text.slice(n.start, n.end)).join('');
    else {
      columns = '';
      let next = 0;
      for (const [c, line] of [...sheet.cols].sort((a, b) => a[0] - b[0])) {
        if (c > next) columns += `<table:table-column${attrs({ 'table:number-columns-repeated': c - next > 1 ? c - next : undefined })}/>`;
        const style = line.size === undefined ? line.attrs?.['table:style-name'] : columnStyle(line.size);
        columns += `<table:table-column${attrs({ ...line.attrs, 'table:number-columns-repeated': undefined, 'table:style-name': style, 'table:visibility': line.hidden ? 'collapse' : undefined })}/>`;
        next = c + 1;
      }
      if (width > next) columns += `<table:table-column${attrs({ 'table:number-columns-repeated': width - next > 1 ? width - next : undefined })}/>`;
    }

    let out = '', next = 0;
    for (const r of [...rows.keys()].sort((a, b) => a - b)) {
      if (r > next) out += `<table:table-row${attrs({ 'table:number-rows-repeated': r - next > 1 ? r - next : undefined })}><table:table-cell/></table:table-row>`;
      const line = sheet.rows.get(r);
      let cells = '', at = 0;
      for (const c of rows.get(r)!.sort((a, b) => a - b)) {
        if (c > at) cells += cellXml(undefined, undefined, 'General', wb.date1904, false, undefined, c - at);
        const key = keyOf(r, c), cell = sheet.cells.get(key);
        const s = cell?.s ?? 0;
        cells += cellXml(cell && !own ? { ...cell, raw: undefined, note: undefined } : cell, styleName(s), wb.styles[s]?.numFmt ?? 'General', wb.date1904, covered.has(key), spans.get(key), 1);
        at = c + 1;
      }
      out += `<table:table-row${attrs({ ...line?.attrs, 'table:number-rows-repeated': undefined, 'table:visibility': line?.hidden ? (sheet.filter ? 'filter' : 'collapse') : undefined })}>${cells || '<table:table-cell/>'}</table:table-row>`;
      next = r + 1;
    }
    if (!out) out = '<table:table-row><table:table-cell/></table:table-row>';

    const open = node ? retag(node, { 'table:name': sheet.name }) : `<table:table${attrs({ 'table:name': sheet.name })}>`;
    const rest = node ? kids(node).filter((n) => !isLine(n)) : [];
    const firstLine = node ? kids(node).find(isLine) : undefined;
    const slice = (list: XNode[]) => list.map((n) => doc.text.slice(n.start, n.end)).join('');
    const before = rest.filter((n) => !firstLine || n.start < firstLine.start);
    return `${open}${slice(before)}${columns}${out}${slice(rest.filter((n) => !before.includes(n)))}</${node?.name ?? 'table:table'}>`;
  };

  let xml = wb.sheets.map(tableXml).join('');
  const edits: Splice[] = [];
  if (wb.names !== meta.names) {
    const list = wb.names.map((d) => {
      const address = toOdf(d.formula).slice(4).replace(/^\[|\]$/g, '').replace(/^\./, `$${quoteSheet(wb.sheets[0].name)}.`);
      return `<table:named-range${attrs({ 'table:name': d.name, 'table:cell-range-address': address })}/>`;
    }).join('');
    const group = list && `<table:named-expressions>${list}</table:named-expressions>`;
    const old = kid(body, 'named-expressions');
    if (old) edits.push([old.start, old.end, group]);
    // Named ranges come after the tables.
    else if (tables.length) edits.push([body.close, body.close, group]);
    else xml += group;
  }
  if (tables.length) edits.push([tables[0].start, tables[0].end, xml], ...tables.slice(1).map((t): Splice => [t.start, t.end, '']));
  else edits.push(append(doc.text, body, xml));
  if (added.length) edits.push(automatic ? append(doc.text, automatic, added.join('')) : [root.inner, root.inner, `<office:automatic-styles>${added.join('')}</office:automatic-styles>`]);
  files['content.xml'] = utf8(splice(doc.text, edits));
  return writePackage(files);
}

