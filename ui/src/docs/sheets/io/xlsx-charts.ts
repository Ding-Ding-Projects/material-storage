// The charts of an xlsx file: where they stand, and putting new, changed and removed ones back into the package.
import { CELLS } from './common';
import { Chart, Sheet, Spot, Workbook } from '../model';
import { Splice, XNode, append, attr, attrs, escapeXml, find, kid, kids, setChild, splice, textOf } from '../xml';
import { chartXml, movedPlaces, ours, readChart } from './chart-xml';
import { Entries, part, relations, relsOf, utf8 } from './package';

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const XDR = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing', C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', EMU = 9525;
/** The charts as they were read, by workbook. */
const READ = new WeakMap<Workbook, Chart[]>();
/** A copy of a workbook has the charts that were read for it. */
export const sameCharts = (to: Workbook, from: Workbook) => { const read = READ.get(from); if (read) READ.set(to, read); };
/** The most charts that are read from one file. What is beyond them is kept like any other part. */
const MOST = 500;

const number = (n: XNode | undefined, local: string) => Number(textOf(kid(n, local))) || 0;
const spot = (n: XNode | undefined): Spot => ({ r: Math.max(0, number(n, 'row')), c: Math.max(0, number(n, 'col')), x: Math.round(number(n, 'colOff') / EMU), y: Math.round(number(n, 'rowOff') / EMU) });
const anchorsOf = (root: XNode | undefined) => kids(root).filter((n) => /Anchor$/.test(n.local));
/** The chart a drawing places with one of its anchors, by the id of its relation. */
const chartId = (anchor: XNode) => { const frame = kid(anchor, 'graphicFrame'), at = find(frame, 'chart')[0]; return at ? attr(at, 'id') : undefined; };

export function readCharts(files: Entries, wb: Workbook): void {
  const out: Chart[] = [], seen = new Set<string>();
  for (const sheet of wb.sheets) {
    if (!sheet.part) continue;
    for (const drawing of relations(files, sheet.part)) {
      if (drawing.type !== 'drawing' || drawing.external || seen.has(drawing.target)) continue;
      seen.add(drawing.target);
      const rels = relations(files, drawing.target), doc = part(files, drawing.target);
      for (const anchor of anchorsOf(kids(doc?.root)[0])) {
        const id = chartId(anchor), rel = id === undefined ? undefined : rels.find((r) => r.id === id && !r.external && r.type === 'chart');
        const chart = rel && !seen.has(rel.target) ? part(files, rel.target) : null;
        if (!rel || !chart || out.length >= MOST) continue;
        seen.add(rel.target);
        const ext = kid(anchor, 'ext'), frame = find(kid(anchor, 'graphicFrame'), 'cNvPr')[0]?.attrs ?? {}, pos = kid(anchor, 'pos');
        const made: Chart = {
          id: out.length + 1, sheet: sheet.id, ...readChart(chart.root), alt: frame.descr ?? '',
          at: pos ? { r: 0, c: 0, x: Math.round(Number(pos.attrs.x) / EMU) || 0, y: Math.round(Number(pos.attrs.y) / EMU) || 0 } : spot(kid(anchor, 'from')),
          to: kid(anchor, 'to') && spot(kid(anchor, 'to')), size: ext && { w: Math.round(Number(ext.attrs.cx) / EMU) || 400, h: Math.round(Number(ext.attrs.cy) / EMU) || 260 }, part: rel.target,
        };
        const sub = relations(files, rel.target).length;
        out.push(anchor.local === 'oneCellAnchor' && made.kind !== 'other' && !sub && ours(chart.text, made) ? made : { ...made, fixed: true });
      }
    }
  }
  wb.charts = out;
  READ.set(wb, out);
}

/** An anchor for a chart made or changed here. */
const anchorXml = (chart: Chart, rid: string, n: number) => `<xdr:oneCellAnchor${attrs({ 'xmlns:xdr': XDR, 'xmlns:a': A })}><xdr:from><xdr:col>${chart.at.c}</xdr:col><xdr:colOff>${chart.at.x * EMU}</xdr:colOff><xdr:row>${chart.at.r}</xdr:row><xdr:rowOff>${chart.at.y * EMU}</xdr:rowOff></xdr:from><xdr:ext cx="${(chart.size?.w ?? 440) * EMU}" cy="${(chart.size?.h ?? 280) * EMU}"/><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr${attrs({ id: n, name: `Chart ${n}`, descr: chart.alt || undefined })}/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="${C}"><c:chart${attrs({ 'xmlns:c': C, 'xmlns:r': R, 'r:id': rid })}/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:oneCellAnchor>`;

function change(files: Entries, name: string, edit: (root: XNode, text: string) => Splice[]) {
  const doc = part(files, name, CELLS), root = doc && kids(doc.root)[0];
  if (!doc || !root) return;
  const edits = edit(root, doc.text);
  if (edits.length) files[name] = utf8(splice(doc.text, edits));
}
function typed(files: Entries, name: string, content: string) {
  change(files, '[Content_Types].xml', (root, text) => [append(text, root, `<Override${attrs({ PartName: `/${name}`, ContentType: content })}/>`)]);
}
function relate(files: Entries, from: string, target: string, type: string): string {
  const path = relsOf(from), taken = new Set(relations(files, from).map((r) => r.id));
  files[path] ??= utf8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`);
  let n = 1;
  while (taken.has(`rId${n}`)) n++;
  change(files, path, (root, text) => [append(text, root, `<Relationship${attrs({ Id: `rId${n}`, Type: `${R}/${type}`, Target: `/${target}` })}/>`)]);
  return `rId${n}`;
}
const free = (files: Entries, name: (n: number) => string) => { let n = 1; while (files[name(n)]) n++; return name(n); };

/** The drawing a sheet has, or a new one. */
function drawingOf(files: Entries, sheet: string, order: string[]): string {
  const has = relations(files, sheet).find((r) => r.type === 'drawing' && !r.external)?.target;
  if (has && files[has]) return has;
  const name = free(files, (n) => `xl/drawings/drawing${n}.xml`);
  files[name] = utf8(`${HEAD}<xdr:wsDr${attrs({ 'xmlns:xdr': XDR, 'xmlns:a': A })}></xdr:wsDr>`);
  typed(files, name, 'application/vnd.openxmlformats-officedocument.drawing+xml');
  const id = relate(files, sheet, name, 'drawing');
  change(files, sheet, (root, text) => { const p = root.name.includes(':') ? `${root.name.split(':')[0]}:` : ''; return setChild(text, root, 'drawing', `<${p}drawing${attrs({ 'xmlns:r': R, 'r:id': id })}/>`, order); });
  return name;
}

/** Puts the charts of the workbook into the package. What the file says about the others is left alone. */
export function writeCharts(files: Entries, wb: Workbook, parts: Map<number, string>, order: string[]): void {
  const read = READ.get(wb) ?? [], now = new Map(wb.charts.map((c) => [c.id, c]));
  const standing = (c: Chart) => wb.sheets.some((s: Sheet) => s.id === c.sheet);
  for (const was of read) {
    const chart = now.get(was.id), name = was.part!;
    if (!standing(was) || !files[name] || chart === was) continue;
    if (chart && !chart.touched) {
      change(files, name, (root) => movedPlaces(root, chart).map(([node, f]): Splice => [node.inner, node.close, escapeXml(f)]));
      continue;
    }
    const drawing = relations(files, parts.get(was.sheet)!).find((r) => r.type === 'drawing' && relations(files, r.target).some((x) => x.target === name))?.target;
    const rid = drawing && relations(files, drawing).find((r) => r.target === name)?.id;
    if (!drawing || !rid) continue;
    change(files, drawing, (root) => anchorsOf(root).filter((a) => chartId(a) === rid).map((a): Splice => [a.start, a.end, chart ? anchorXml(chart, rid, Number(find(a, 'cNvPr')[0]?.attrs.id) || 2) : '']));
    if (chart) { files[name] = utf8(chartXml(chart, wb)); continue; }
    delete files[name]; delete files[relsOf(name)];
    change(files, relsOf(drawing), (root) => kids(root).filter((n) => n.attrs.Id === rid).map((n): Splice => [n.start, n.end, '']));
    change(files, '[Content_Types].xml', (root) => kids(root).filter((n) => n.attrs.PartName?.replace(/^\//, '') === name).map((n): Splice => [n.start, n.end, '']));
  }
  for (const chart of wb.charts) {
    if (chart.part || !standing(chart)) continue;
    const drawing = drawingOf(files, parts.get(chart.sheet)!, order), name = free(files, (n) => `xl/charts/chart${n}.xml`);
    files[name] = utf8(chartXml(chart, wb));
    typed(files, name, 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml');
    const rid = relate(files, drawing, name, 'chart');
    change(files, drawing, (root, text) => [append(text, root, anchorXml(chart, rid, Math.max(1, ...find(root, 'cNvPr').map((n) => Number(n.attrs.id) || 0)) + 1))]);
  }
}
