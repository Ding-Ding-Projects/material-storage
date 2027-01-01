// Saving xlsx. The package that was opened is the starting point: a part is rewritten only when
// something in it changed, and inside a sheet only the pieces the editor owns are replaced.
import { Cell, CellError, Sheet, Workbook, colOf, extent, keyOf, rangeName, refName, rowOf } from '../model';
import { XNode, Splice, append, attrs, escapeXml, find, kid, kids, parseXml, retag, setChild, splice, textOf } from '../xml';
import { renameColumns, tokenize } from '../formula/tokens';
import { moveReferences, movedXml } from './xlsx-refs';
import { Entries, folderOf, part, relations, relsOf, utf8 } from './package';
import { writeCharts } from './xlsx-charts';
import { SKELETON_STYLES, extendStyles } from './styles';
import { XlsxMeta, px } from './xlsx-read';
import { CELLS, NEWER } from './common';

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
const KIND = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const WORKBOOK_ORDER = 'fileVersion fileSharing workbookPr workbookProtection bookViews sheets functionGroups externalReferences definedNames calcPr oleSize customWorkbookViews pivotCaches smartTagPr smartTagTypes webPublishing fileRecoveryPr webPublishObjects extLst'.split(' ');
const SHEET_ORDER = 'sheetPr dimension sheetViews sheetFormatPr cols sheetData sheetCalcPr sheetProtection protectedRanges scenarios autoFilter sortState dataConsolidate customSheetViews mergeCells phoneticPr conditionalFormatting dataValidations hyperlinks printOptions pageMargins pageSetup headerFooter rowBreaks colBreaks customProperties cellWatches ignoredErrors smartTags drawing legacyDrawing legacyDrawingHF picture oleObjects controls webPublishItems tableParts extLst'.split(' ');

/** Text for a string part: control characters are written as `_x000B_`, as the format asks. */
const stringXml = (s: string) => escapeXml(s.replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, (c) => `_x${c.charCodeAt(0).toString(16).padStart(4, '0').toUpperCase()}_`));
const tText = (p: string, s: string) => `<${p}t${/^\s|\s$|\n/.test(s) ? ' xml:space="preserve"' : ''}>${stringXml(s)}</${p}t>`;

const fileFormula = (f: string) => tokenize(f).map((t) => (t.t === 'func' && NEWER.has(t.s.toUpperCase()) ? `_xlfn.${t.s}` : t.s)).join('');

/** A package with the parts every workbook needs, for a workbook that did not come from xlsx. */
function skeleton(wb: Workbook): { files: Entries; meta: XlsxMeta; parts: Map<number, string> } {
  const parts = new Map(wb.sheets.map((s, i) => [s.id, `xl/worksheets/sheet${i + 1}.xml`]));
  const files: Entries = {
    '[Content_Types].xml': utf8(`${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${KIND}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${KIND}.styles+xml"/>${wb.sheets.map((s) => `<Override PartName="/${parts.get(s.id)}" ContentType="${KIND}.worksheet+xml"/>`).join('')}</Types>`),
    '_rels/.rels': utf8(`${HEAD}<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': utf8(`${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${R}">${wb.date1904 ? '<workbookPr date1904="1"/>' : ''}<bookViews><workbookView/></bookViews><sheets>${wb.sheets.map((s, i) => `<sheet${attrs({ name: s.name, sheetId: i + 1, 'r:id': `rId${i + 1}` })}/>`).join('')}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': utf8(`${HEAD}<Relationships xmlns="${PKG}">${wb.sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${wb.sheets.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`),
    'xl/styles.xml': utf8(SKELETON_STYLES),
  };
  const meta: XlsxMeta = { main: 'xl/workbook.xml', styles: 'xl/styles.xml', strings: null, sst: [], theme: [], styleCount: 1, names: [], sheets: new Map() };
  return { files, meta, parts };
}

/** The parts of the package, with a stop wherever the work may be put down for a moment. */
export function* xlsxParts(wb: Workbook, opened: XlsxMeta | undefined): Generator<void, Entries> {
  const own = !!opened && !!wb.source && wb.format === 'xlsx';
  const made = own ? { files: { ...wb.source!.files }, meta: opened!, parts: new Map(wb.sheets.flatMap((s) => (s.part ? [[s.id, s.part] as [number, string]] : []))) } : skeleton(wb);
  const { files, meta, parts } = made;
  const added: Sheet[] = [];
  for (const sheet of wb.sheets) {
    if (parts.has(sheet.id)) continue;
    let n = 1;
    while (files[`xl/worksheets/sheet${n}.xml`] || [...parts.values()].includes(`xl/worksheets/sheet${n}.xml`)) n++;
    parts.set(sheet.id, `xl/worksheets/sheet${n}.xml`);
    added.push(sheet);
  }

  // Shared strings: the file's own are kept as they are and new ones go after them.
  const at = new Map<string, number>();
  meta.sst.forEach((s, i) => { if (!at.has(s)) at.set(s, i); });
  const fresh: string[] = [];
  const shared = (cell: Cell): number => {
    const v = cell.v as string;
    if (cell.ss !== undefined && meta.sst[cell.ss] === v) return cell.ss;
    let i = at.get(v);
    if (i === undefined) { i = meta.sst.length + fresh.length; fresh.push(v); at.set(v, i); }
    return i;
  };

  let rewritten = false;
  for (const sheet of wb.sheets) {
    if (own && !sheet.dirty) continue;
    const name = parts.get(sheet.id)!;
    const doc = part(files, name, CELLS) ?? { text: `${HEAD}<worksheet xmlns="${MAIN}" xmlns:r="${R}"><sheetData/></worksheet>`, root: null as never };
    const root = kids(doc.root ?? parseXml(doc.text))[0];
    if (root.local !== 'worksheet') continue;
    files[name] = utf8(yield* sheetXml(doc.text, root, wb, sheet, meta, shared));
    yield;
    rewritten = true;
  }

  if (own) moveReferences(files, wb, meta);
  if (own) nameColumns(files, wb);
  writeStrings(files, meta, fresh);
  if (meta.styles) {
    const styles = part(files, meta.styles);
    if (styles && wb.styles.length > meta.styleCount) files[meta.styles] = utf8(extendStyles(styles.text, wb.styles, meta.styleCount, own, meta.theme));
  }
  writeBook(files, wb, meta, parts, added, own, rewritten);
  writeCharts(files, wb, parts, SHEET_ORDER);
  return files;
}

/** A column name as its attribute holds it. */
const columnName = (s: string) => s.replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_').replace(/[\x00-\x1f]/g, (c) => `_x${c.charCodeAt(0).toString(16).padStart(4, '0').toUpperCase()}_`);

/** The table parts follow their header and totals cells, which Excel requires to agree with them. */
function nameColumns(files: Entries, wb: Workbook) {
  const renamed: { table: string; names: Map<string, string> }[] = [];
  const tables = wb.sheets.flatMap((sheet) => sheet.tables.map((table) => ({ sheet, table })));
  for (const { sheet, table } of tables) {
    const doc = part(files, table.part);
    if (!doc) continue;
    const columns = kids(kid(kids(doc.root)[0], 'tableColumns'), 'tableColumn');
    const names = new Map<string, string>(), edits: Splice[] = [];
    columns.forEach((node, i) => {
      const change: Record<string, string | undefined> = {};
      const title = sheet.cells.get(keyOf(table.range.r1, table.range.c1 + i))?.v;
      if (table.header && typeof title === 'string' && title !== table.titles[i]) {
        change.name = columnName(title);
        if (table.titles[i] !== undefined) names.set(table.titles[i]!.toLowerCase(), title);
      }
      const total = table.totals ? sheet.cells.get(keyOf(table.range.r2, table.range.c1 + i)) : undefined;
      if (table.totals && total !== table.sums[i] && total?.f === undefined) {
        if (node.attrs.totalsRowFunction !== undefined) change.totalsRowFunction = undefined;
        if (node.attrs.totalsRowLabel !== undefined) change.totalsRowLabel = typeof total?.v === 'string' ? total.v : undefined;
        const formula = kid(node, 'totalsRowFormula');
        if (formula) edits.push([formula.start, formula.end, '']);
      }
      if (Object.keys(change).length) edits.push([node.start, node.inner, retag(node, change, node.close === node.end)]);
    });
    if (names.size) renamed.push({ table: table.name, names });
    if (edits.length) files[table.part] = utf8(splice(doc.text, edits));
  }
  // Column formulas kept in the table parts name columns too.
  if (!renamed.length) return;
  for (const { table } of tables) {
    const doc = part(files, table.part);
    if (!doc) continue;
    const edits: Splice[] = [];
    for (const local of ['calculatedColumnFormula', 'totalsRowFormula']) for (const node of find(doc.root, local)) {
      let formula = textOf(node);
      for (const r of renamed) formula = renameColumns(formula, r.table, r.names, r.table === table.name);
      if (formula !== textOf(node)) edits.push([node.inner, node.close, escapeXml(formula)]);
    }
    if (edits.length) files[table.part] = utf8(splice(doc.text, edits));
  }
}

function* sheetXml(text: string, root: XNode, wb: Workbook, sheet: Sheet, meta: XlsxMeta, shared: (cell: Cell) => number): Generator<void, string> {
  const p = root.name.includes(':') ? `${root.name.split(':')[0]}:` : '';
  const edits: Splice[] = [];
  const put = (local: string, xml: string) => edits.push(...setChild(text, root, local, xml, SHEET_ORDER));
  const before = meta.sheets.get(sheet.id);
  const used = extent(sheet);

  if (kid(root, 'dimension')) put('dimension', `<${p}dimension ref="${used.r < 0 ? 'A1' : rangeName({ r1: 0, c1: 0, r2: used.r, c2: used.c })}"/>`);

  if (before ? before.frozen !== sheet.frozen : sheet.frozen.rows || sheet.frozen.cols) {
    const { rows, cols } = sheet.frozen;
    const corner = refName(rows, cols);
    const active = rows && cols ? 'bottomRight' : rows ? 'bottomLeft' : 'topRight';
    const pane = rows || cols ? `<${p}pane${attrs({ xSplit: cols || undefined, ySplit: rows || undefined, topLeftCell: corner, activePane: active, state: 'frozen' })}/>` : '';
    const views = kid(root, 'sheetViews');
    const view = kid(views, 'sheetView');
    if (view) {
      // A selection names the pane it was in, so it goes with the old pane.
      const rest = kids(view).filter((n) => n.local !== 'pane' && n.local !== 'selection').map((n) => text.slice(n.start, n.end)).join('');
      edits.push([view.start, view.end, `${retag(view, {})}${pane}${rest}</${view.name}>`]);
    } else put('sheetViews', `<${p}sheetViews><${p}sheetView workbookViewId="0">${pane}</${p}sheetView></${p}sheetViews>`);
  }

  // Columns that look the same side by side are written as one span.
  const cols = [...sheet.cols].sort((a, b) => a[0] - b[0]).map(([c, line]) => {
    const own: Record<string, string | undefined> = { ...line.attrs };
    if (line.size !== undefined && (own.width === undefined || px(Number(own.width)) !== line.size)) {
      own.width = String(Math.max(0, Math.round(((line.size - 5) / 7) * 256) / 256));
      own.customWidth = '1';
    }
    own.hidden = line.hidden ? '1' : undefined;
    return { c, xml: attrs(own) };
  });
  let colXml = '';
  for (let i = 0; i < cols.length;) {
    let j = i;
    while (j + 1 < cols.length && cols[j + 1].c === cols[j].c + 1 && cols[j + 1].xml === cols[i].xml) j++;
    colXml += `<${p}col min="${cols[i].c + 1}" max="${cols[j].c + 1}"${cols[i].xml}/>`;
    i = j + 1;
  }
  put('cols', colXml && `<${p}cols>${colXml}</${p}cols>`);

  const rows = new Map<number, number[]>();
  let n = 0;
  for (const key of sheet.cells.keys()) {
    if (++n % 20_000 === 0) yield;
    let list = rows.get(rowOf(key));
    if (!list) rows.set(rowOf(key), (list = []));
    list.push(key);
  }
  for (const r of sheet.rows.keys()) if (!rows.has(r)) rows.set(r, []);
  const data: string[] = [];
  for (const r of [...rows.keys()].sort((a, b) => a - b)) {
    if (++n % 100 === 0) yield;
    const line = sheet.rows.get(r);
    const own: Record<string, string | undefined> = { r: String(r + 1), ...line?.attrs };
    // The file's own height stays as written until the row is given another one.
    if (line?.size !== undefined && (own.ht === undefined || Math.round((Number(own.ht) * 96) / 72) !== line.size)) {
      own.ht = String(Math.round(line.size * 72 * 100 / 96) / 100);
      own.customHeight = '1';
    }
    own.hidden = line?.hidden ? '1' : undefined;
    const cells = rows.get(r)!.sort((a, b) => a - b).map((key) => cellXml(p, sheet.cells.get(key)!, refName(r, colOf(key)), shared)).join('');
    data.push(`<${p}row${attrs(own)}>${cells}</${p}row>`);
  }
  yield;
  put('sheetData', `<${p}sheetData>${data.join('')}</${p}sheetData>`);

  if (before?.filter !== sheet.filter) {
    const f = sheet.filter;
    put('autoFilter', f ? `<${p}autoFilter${attrs({ ...f.attrs, ref: rangeName(f.range) })}>${filterXml(p, f, sheet)}</${p}autoFilter>` : '');
  }
  put('mergeCells', sheet.merges.length ? `<${p}mergeCells count="${sheet.merges.length}">${sheet.merges.map((m) => `<${p}mergeCell ref="${rangeName(m)}"/>`).join('')}</${p}mergeCells>` : '');

  return splice(text, edits);
}

/** The columns of a filter, each as the file wrote it unless it was chosen anew, then the rest. */
function filterXml(p: string, f: NonNullable<Sheet['filter']>, sheet: Sheet): string {
  const cols = [...new Set([...f.columns.keys(), ...(f.file?.keys() ?? [])])].sort((a, b) => a - b);
  const columns = cols.map((c) => {
    const colId = c - f.range.c1, values = f.columns.get(c);
    const kept = f.file?.get(c)?.replace(/(\scolId=)("[^"]*"|'[^']*')/, `$1"${colId}"`);
    // The file's element stands unless values were chosen here, which leaves only its opening tag.
    if (kept !== undefined && (!kept.endsWith('/>') || !values)) return kept;
    const open = kept !== undefined ? `${kept.slice(0, -2)}>` : `<${p}filterColumn colId="${colId}">`;
    const blank = values!.includes('') ? ' blank="1"' : '';
    return `${open}<${p}filters${blank}>${values!.filter((v) => v !== '').map((v) => `<${p}filter${attrs({ val: v })}/>`).join('')}</${p}filters></${/^<([^\s/>]+)/.exec(open)![1]}>`;
  }).join('');
  // The saved sort order names cells, which have moved with the rows and columns put in or taken out.
  return columns + (f.rest ?? []).map((xml) => movedXml(xml, sheet.shifts)).join('');
}

function cellXml(p: string, cell: Cell, ref: string, shared: (cell: Cell) => number): string {
  if (cell.raw !== undefined) {
    // The file's own cell, with only its address changed if it moved. (OpenDocument XML has none.)
    const own = /\sr=(["'])[^"']*\1/.exec(cell.raw.slice(0, cell.raw.indexOf('>') + 1));
    if (own) return `${cell.raw.slice(0, own.index)} r="${ref}"${cell.raw.slice(own.index + own[0].length)}`;
  }
  const { v } = cell;
  let type: string | undefined, inner = '';
  if (cell.f !== undefined) {
    const f = cell.f ? escapeXml(fileFormula(cell.f)) : '';
    inner = `<${p}f${attrs(cell.fx ?? {})}>${f}</${p}f>`;
    // A circular reference has no value Excel knows, so it is left for the next program to work out.
    if (v !== null && !(v instanceof CellError && v.code === '#CIRC!')) {
      if (typeof v === 'string') type = 'str';
      else if (typeof v === 'boolean') type = 'b';
      else if (v instanceof CellError) type = 'e';
      inner += `<${p}v>${typeof v === 'boolean' ? (v ? 1 : 0) : type === 'str' ? stringXml(v as string) : escapeXml(String(v))}</${p}v>`;
    }
  } else if (typeof v === 'string') {
    type = 's';
    inner = `<${p}v>${shared(cell)}</${p}v>`;
  } else if (typeof v === 'boolean') {
    type = 'b';
    inner = `<${p}v>${v ? 1 : 0}</${p}v>`;
  } else if (v instanceof CellError) {
    type = 'e';
    inner = `<${p}v>${escapeXml(v.code)}</${p}v>`;
  } else if (v !== null) inner = `<${p}v>${v}</${p}v>`;
  return `<${p}c${attrs({ r: ref, s: cell.s || undefined, t: type })}${inner ? `>${inner}</${p}c>` : '/>'}`;
}

function writeStrings(files: Entries, meta: XlsxMeta, fresh: string[]) {
  if (!fresh.length) return;
  const name = meta.strings ?? `${folderOf(meta.main)}sharedStrings.xml`;
  const doc = part(files, name);
  const items = (p: string) => fresh.map((s) => `<${p}si>${tText(p, s)}</${p}si>`).join('');
  if (doc) {
    const root = kids(doc.root)[0];
    const p = root.name.includes(':') ? `${root.name.split(':')[0]}:` : '';
    const open = retag(root, { uniqueCount: String(meta.sst.length + fresh.length), count: undefined });
    const edits: Splice[] = root.close === root.end ? [[root.start, root.end, `${open}${items(p)}</${root.name}>`]] : [[root.start, root.inner, open], append(doc.text, root, items(p))];
    files[name] = utf8(splice(doc.text, edits));
    return;
  }
  files[name] = utf8(`${HEAD}<sst xmlns="${MAIN}" uniqueCount="${fresh.length}">${items('')}</sst>`);
  addPart(files, meta.main, name, `${R}/sharedStrings`, `${KIND}.sharedStrings+xml`);
}

/** Lists a new part in the workbook's relations and in the package's types; returns its relation id. */
function addPart(files: Entries, main: string, name: string, type: string, content: string): string {
  const relName = relsOf(main);
  const taken = new Set(relations(files, main).map((r) => r.id));
  let n = 1;
  while (taken.has(`rId${n}`)) n++;
  const add = (path: string, xml: string) => {
    const doc = part(files, path);
    if (doc) files[path] = utf8(splice(doc.text, [append(doc.text, kids(doc.root)[0], xml)]));
  };
  add(relName, `<Relationship${attrs({ Id: `rId${n}`, Type: type, Target: `/${name}` })}/>`);
  add('[Content_Types].xml', `<Override${attrs({ PartName: `/${name}`, ContentType: content })}/>`);
  return `rId${n}`;
}

function dropParts(files: Entries, main: string, names: Set<string>) {
  if (!names.size) return;
  const ids = new Set(relations(files, main).filter((r) => names.has(r.target)).map((r) => r.id));
  for (const [path, match] of [
    [relsOf(main), (n: XNode) => ids.has(n.attrs.Id)],
    ['[Content_Types].xml', (n: XNode) => names.has((n.attrs.PartName ?? '').replace(/^\//, ''))],
  ] as const) {
    const doc = part(files, path);
    if (doc) files[path] = utf8(splice(doc.text, kids(kids(doc.root)[0]).filter(match).map((n): Splice => [n.start, n.end, ''])));
  }
  for (const name of names) { delete files[name]; delete files[relsOf(name)]; }
}

function writeBook(files: Entries, wb: Workbook, meta: XlsxMeta, parts: Map<number, string>, added: Sheet[], own: boolean, rewritten: boolean) {
  // The calculation chain lists formula cells; when a sheet changed it may be wrong, and it is optional.
  const gone = new Set<string>();
  if (rewritten) for (const r of relations(files, meta.main)) if (r.type === 'calcChain') gone.add(r.target);
  const listed = new Set(wb.sheets.map((s) => parts.get(s.id)!));
  if (own) for (const r of relations(files, meta.main)) if (/sheet$/i.test(r.type) && !r.external && !listed.has(r.target)) gone.add(r.target);
  dropParts(files, meta.main, gone);

  const newIds = new Map<number, string>();
  if (own) for (const sheet of added) newIds.set(sheet.id, addPart(files, meta.main, parts.get(sheet.id)!, `${R}/worksheet`, `${KIND}.worksheet+xml`));

  const namesChanged = wb.names !== meta.names;
  const formulas = rewritten && wb.sheets.some((s) => [...s.cells.values()].some((c) => c.f !== undefined));
  const restructured = own && (wb.restructured || added.length > 0);
  if (!namesChanged && !formulas && !restructured) return;

  const doc = part(files, meta.main)!;
  const root = kids(doc.root)[0];
  const p = root.name.includes(':') ? `${root.name.split(':')[0]}:` : '';
  const edits: Splice[] = [];
  const put = (local: string, xml: string) => edits.push(...setChild(doc.text, root, local, xml, WORKBOOK_ORDER));

  if (restructured) {
    const rels = relations(files, meta.main);
    const old = kids(kid(root, 'sheets'), 'sheet');
    const idOf = new Map(rels.map((r) => [r.target, r.id]));
    const byRid = new Map(old.map((n) => [n.attrs['r:id'] ?? Object.entries(n.attrs).find(([k]) => k.endsWith(':id'))?.[1], n]));
    let next = Math.max(0, ...old.map((n) => Number(n.attrs.sheetId) || 0));
    const list = wb.sheets.map((sheet) => {
      const rid = newIds.get(sheet.id) ?? idOf.get(parts.get(sheet.id)!)!;
      // A new sheet may be given the id of a deleted one; it takes nothing else from it.
      const was = newIds.has(sheet.id) ? undefined : byRid.get(rid);
      return was ? `<${p}sheet${attrs({ ...was.attrs, name: sheet.name })}/>` : `<${p}sheet${attrs({ name: sheet.name, sheetId: ++next, 'xmlns:r': R, 'r:id': rid })}/>`;
    });
    put('sheets', `<${p}sheets>${list.join('')}</${p}sheets>`);
    const view = kid(kid(root, 'bookViews'), 'workbookView');
    if (view && Number(view.attrs.activeTab ?? 0) >= wb.sheets.length) edits.push([view.start, view.inner, retag(view, { activeTab: '0', firstSheet: undefined }, view.close === view.end)]);
  }
  if (namesChanged) {
    // A name the file had keeps its element; only what changed in it is written again. A changed
    // name is a copy that still holds the same attributes object, which tells it from a new one.
    const nodes = kids(kid(root, 'definedNames'), 'definedName');
    const read = new Map(own ? meta.names.map((d, i) => [d.attrs, { d, node: nodes[i] }]) : []);
    const names = wb.names.map((d) => {
      const was = read.get(d.attrs);
      if (was?.d === d) return doc.text.slice(was.node.start, was.node.end);
      const said = was ? was.node.attrs : { name: d.name, ...Object.fromEntries(Object.entries(d.attrs ?? {}).filter(([k]) => !k.startsWith('table:'))) };
      const inside = was && was.d.formula === d.formula ? doc.text.slice(was.node.inner, was.node.close) : escapeXml(fileFormula(d.formula));
      return `<${p}definedName${attrs({ ...said, localSheetId: d.sheet })}>${inside}</${p}definedName>`;
    });
    const old = kid(root, 'definedNames');
    // A list that reads as before is left alone.
    if (names.join('') !== nodes.map((n) => doc.text.slice(n.start, n.end)).join('')) put('definedNames', names.length ? `<${p}definedNames${attrs({ ...old?.attrs })}>${names.join('')}</${p}definedNames>` : '');
  }
  if (formulas) {
    // Asks the next program to work every formula out again, including those kept as they were here.
    const calc = kid(root, 'calcPr');
    if (!calc) put('calcPr', `<${p}calcPr fullCalcOnLoad="1"/>`);
    else edits.push([calc.start, calc.inner, retag(calc, { fullCalcOnLoad: '1' }, calc.close === calc.end)]);
  }
  files[meta.main] = utf8(splice(doc.text, edits));
}

