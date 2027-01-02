// The charts of an OpenDocument file, read so that they can be shown with the values their cells hold now. They are
// written back as they were: the file points at their cells from outside the cells, which is not rewritten here.
import { Chart, ChartKind, Series, Workbook, refName } from '../model';
import { XNode, attr, find, kid, kids, textOf } from '../xml';
import { quoteSheet } from '../formula/tokens';
import { addresses } from './ods-address';
import { Entries, part } from './package';

const KINDS: Record<string, ChartKind> = { bar: 'column', line: 'line', area: 'area', circle: 'pie', ring: 'pie', scatter: 'scatter' };
const MOST = 500;
const pixels = (size: string | undefined) => {
  const m = /^(-?[\d.]+)(cm|mm|in|pt|pc|px)$/.exec(size ?? '');
  return m ? Math.round(Number(m[1]) * { cm: 96 / 2.54, mm: 96 / 25.4, in: 96, pt: 96 / 72, pc: 16, px: 1 }[m[2] as 'cm']) : 0;
};
/** An address of the file as a formula names it. */
function place(value: string | undefined): string | undefined {
  const list = addresses(value ?? ''), a = list[0], b = list[1] ?? a;
  return a?.sheet === undefined || list.length > 2 ? undefined : `${quoteSheet(a.sheet)}!${refName(a.r, a.c)}:${refName(b.r, b.c)}`;
}

function readChart(root: XNode): Pick<Chart, 'title' | 'kind' | 'labels' | 'series' | 'stack'> | null {
  const chart = find(root, 'chart').map((n) => (n.attrs['chart:class'] ? n : kid(n, 'chart'))).find(Boolean), plot = kid(chart, 'plot-area');
  if (!chart || !plot) return null;
  const style = (name: string | undefined) => kid(find(root, 'style').find((s) => s.attrs['style:name'] === name), 'chart-properties')?.attrs ?? {};
  const look = style(plot.attrs['chart:style-name']), across = look['chart:vertical'] === 'true';
  const kindOf = (name: string | undefined): ChartKind | undefined => { const k = KINDS[(name ?? '').replace(/^chart:/, '')]; return k === 'column' && across ? 'bar' : k; };
  const kind = kindOf(chart.attrs['chart:class']), cats = place(attr(find(plot, 'categories')[0], 'cell-range-address')), domain = place(attr(find(plot, 'domain')[0], 'cell-range-address'));
  const series = kids(plot, 'series').flatMap((s): Series[] => {
    const vals = place(s.attrs['chart:values-cell-range-address']), own = kindOf(s.attrs['chart:class'] ?? chart.attrs['chart:class']);
    return vals && own ? [{ name: '', nameRef: place(s.attrs['chart:label-cell-address']), cats: own === 'scatter' ? place(attr(kid(s, 'domain'), 'cell-range-address')) ?? domain : cats, vals, kind: own }] : [];
  });
  return {
    title: find(kid(chart, 'title'), 'p').map(textOf).join(' '), kind: kind && series.length ? kind : 'other', series,
    labels: [look, ...kids(plot, 'series').map((s) => style(s.attrs['chart:style-name']))].some((x) => /value/.test(x['chart:data-label-number'] ?? '')),
    stack: look['chart:stacked'] === 'true' ? 'stacked' : look['chart:percentage'] === 'true' ? 'percent' : undefined,
  };
}

export function readOdsCharts(files: Entries, body: XNode, wb: Workbook): void {
  const out: Chart[] = [], tables = kids(body, 'table');
  tables.forEach((table, index) => {
    const sheet = wb.sheets[index];
    const take = (frame: XNode, at: Chart['at']) => {
      const href = kids(frame, 'object').map((o) => attr(o, 'href')).find(Boolean), doc = href && out.length < MOST ? part(files, `${href.replace(/^\.\//, '').replace(/\/$/, '')}/content.xml`) : null;
      const made = doc && readChart(doc.root);
      if (made) out.push({ ...made, id: out.length + 1, sheet: sheet.id, alt: textOf(kid(frame, 'desc') ?? kid(frame, 'title')), at, size: { w: pixels(frame.attrs['svg:width']) || 400, h: pixels(frame.attrs['svg:height']) || 260 }, part: href, fixed: true });
    };
    for (const shapes of kids(table, 'shapes')) for (const f of find(shapes, 'frame')) take(f, { r: 0, c: 0, x: pixels(f.attrs['svg:x']), y: pixels(f.attrs['svg:y']) });
    // A frame that stands on a cell is kept with that cell.
    for (const [key, cell] of sheet.cells) {
      if (!cell.orig?.includes('<draw:object')) continue;
      const c = key % 16_384, r = Math.floor(key / 16_384);
      for (const node of frames(table, cell.orig)) take(node, { r, c, x: pixels(node.attrs['svg:x']), y: pixels(node.attrs['svg:y']) });
    }
  });
  wb.charts = out;
}
/** The frames of the cell whose XML this is, found in the tree that was read already. */
function frames(table: XNode, xml: string): XNode[] {
  const href = /xlink:href="([^"]*)"/.exec(xml)?.[1];
  return find(table, 'frame').filter((f) => kids(f, 'object').some((o) => attr(o, 'href') === href));
}
