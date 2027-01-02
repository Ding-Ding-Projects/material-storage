// One chart as its part of an xlsx file says it, both ways. A chart is changed here only when writing it again gives
// the same part that was read, so nothing another program put into one is ever lost: such a chart is shown and kept.
import { Cell, CellError, Chart, ChartKind, Range, Series, Workbook, keyOf, sheetByName } from '../model';
import { XNode, attrs, escapeXml, find, kid, kids, textOf } from '../xml';
import { tokenize } from '../formula/tokens';

const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart', A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const KINDS: Record<string, ChartKind> = { barChart: 'bar', bar3DChart: 'bar', lineChart: 'line', line3DChart: 'line', areaChart: 'area', area3DChart: 'area', scatterChart: 'scatter', pieChart: 'pie', pie3DChart: 'pie', doughnutChart: 'pie' };
/** The most points of one chart that are read or written. */
const POINTS = 5_000;

/** The sheet and cells a chart formula means, when it is one plain area of one sheet. */
export function areaOf(wb: Workbook, formula: string | undefined): { sheet: Workbook['sheets'][number]; range: Range } | null {
  if (!formula) return null;
  const tokens = tokenize(formula.replace(/^=/, '').replace(/^\((.*)\)$/, '$1')).filter((t) => t.s.trim());
  const ref = tokens.length === 1 && tokens[0].t === 'ref' ? tokens[0].ref : undefined;
  if (!ref || ref.external || ref.sheet === undefined) return null;
  const sheet = sheetByName(wb, ref.sheet), { a } = ref, b = ref.b ?? a;
  if (!sheet || a.r === undefined || a.c === undefined || b.r === undefined || b.c === undefined) return null;
  return { sheet, range: { r1: Math.min(a.r, b.r), c1: Math.min(a.c, b.c), r2: Math.max(a.r, b.r), c2: Math.max(a.c, b.c) } };
}
/** The cells a chart formula reads, in order. */
export function cellsOf(wb: Workbook, formula: string | undefined): (Cell | undefined)[] {
  const at = areaOf(wb, formula), out: (Cell | undefined)[] = [];
  if (at) for (let r = at.range.r1; r <= at.range.r2; r++) for (let c = at.range.c1; c <= at.range.c2 && out.length < POINTS; c++) out.push(at.sheet.cells.get(keyOf(r, c)));
  return out;
}

/** The formulas of one series, each with its element, so they can be read and written in the same places. */
function places(ser: XNode): { name?: XNode; cats?: XNode; vals?: XNode } {
  const f = (local: string) => find(kid(ser, local), 'f')[0];
  return { name: f('tx'), cats: f('cat') ?? f('xVal'), vals: f('val') ?? f('yVal') };
}
const allSeries = (root: XNode): { ser: XNode; group: XNode }[] => kids(find(root, 'plotArea')[0]).filter((g) => /Chart$/.test(g.local)).flatMap((group) => kids(group, 'ser').map((ser) => ({ ser, group })));

/** What a chart part says. The caller adds where it stands. */
export function readChart(root: XNode): Pick<Chart, 'title' | 'kind' | 'stack' | 'labels' | 'series'> {
  const groups = kids(find(root, 'plotArea')[0]).filter((g) => /Chart$/.test(g.local));
  const kindOf = (g: XNode): ChartKind | undefined => (KINDS[g.local] === 'bar' ? (kid(g, 'barDir')?.attrs.val === 'bar' ? 'bar' : 'column') : KINDS[g.local]);
  const known = groups.length > 0 && groups.every(kindOf), grouping = kid(groups[0], 'grouping')?.attrs.val;
  const title = kid(find(root, 'chart')[0], 'title');
  return {
    title: find(title, 't').map(textOf).join('') || find(title, 'v').map(textOf).join(' '),
    kind: known ? kindOf(groups[0])! : 'other',
    stack: grouping === 'stacked' ? 'stacked' : grouping === 'percentStacked' ? 'percent' : undefined,
    labels: groups.some((g) => find(g, 'showVal').some((n) => n.attrs.val !== '0')),
    series: !known ? [] : allSeries(root).flatMap(({ ser, group }): Series[] => {
      const at = places(ser);
      return at.vals ? [{ name: find(kid(ser, 'tx'), 'v').map(textOf).join(' '), nameRef: at.name && textOf(at.name), cats: at.cats && textOf(at.cats), vals: textOf(at.vals), kind: kindOf(group)! }] : [];
    }),
  };
}
/** The places in a chart part whose formula is no longer what the chart reads. */
export function movedPlaces(root: XNode, chart: Chart): [XNode, string][] {
  const out: [XNode, string][] = [], list = allSeries(root).map(({ ser }) => places(ser)).filter((p) => p.vals);
  list.forEach((p, i) => {
    const s = chart.series[i];
    if (!s) return;
    for (const [node, f] of [[p.name, s.nameRef], [p.cats, s.cats], [p.vals, s.vals]] as const) if (node && f !== undefined && textOf(node) !== f) out.push([node, f]);
  });
  return out;
}

const said = (cell: Cell | undefined) => (cell?.v === null || cell?.v === undefined ? '' : cell.v instanceof CellError ? cell.v.code : String(cell.v));
/** A place and, for programs that do not work it out first, what it held. */
function strings(wb: Workbook | null, f: string): string {
  const cells = wb ? cellsOf(wb, f) : [];
  return `<c:strRef><c:f>${escapeXml(f)}</c:f>${wb ? `<c:strCache><c:ptCount val="${cells.length}"/>${cells.map((x, i) => (said(x) ? `<c:pt idx="${i}"><c:v>${escapeXml(said(x))}</c:v></c:pt>` : '')).join('')}</c:strCache>` : ''}</c:strRef>`;
}
function numbers(wb: Workbook | null, f: string): string {
  const cells = wb ? cellsOf(wb, f) : [], fmt = wb ? wb.styles[cells.find((x) => typeof x?.v === 'number')?.s ?? 0]?.numFmt ?? 'General' : '';
  return `<c:numRef><c:f>${escapeXml(f)}</c:f>${wb ? `<c:numCache><c:formatCode>${escapeXml(fmt)}</c:formatCode><c:ptCount val="${cells.length}"/>${cells.map((x, i) => (typeof x?.v === 'number' ? `<c:pt idx="${i}"><c:v>${x.v}</c:v></c:pt>` : '')).join('')}</c:numCache>` : ''}</c:numRef>`;
}
const words = (text: string) => `<c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>${escapeXml(text)}</a:t></a:r></a:p></c:rich></c:tx>`;

/** The part of a chart made or changed here. Without a workbook the values it last held are left out. */
export function chartXml(chart: Chart, wb: Workbook | null): string {
  const kind = chart.kind === 'other' ? 'column' : chart.kind, pie = kind === 'pie', scatter = kind === 'scatter', bars = kind === 'bar' || kind === 'column';
  const labels = `<c:dLbls><c:showLegendKey val="0"/><c:showVal val="${chart.labels ? 1 : 0}"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>`;
  const series = chart.series.map((s, i) => {
    const ink = `<a:solidFill><a:schemeClr val="accent${(i % 6) + 1}"/></a:solidFill>`;
    const shape = pie ? '' : kind === 'line' ? `<c:spPr><a:ln w="28575" cap="rnd">${ink}<a:round/></a:ln></c:spPr><c:marker><c:symbol val="none"/></c:marker>`
      : scatter ? `<c:spPr><a:ln w="19050"><a:noFill/></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="7"/><c:spPr>${ink}</c:spPr></c:marker>` : `<c:spPr>${ink}</c:spPr>${bars ? '<c:invertIfNegative val="0"/>' : ''}`;
    const name = s.nameRef ? `<c:tx>${strings(wb, s.nameRef)}</c:tx>` : s.name ? `<c:tx><c:v>${escapeXml(s.name)}</c:v></c:tx>` : '';
    const cats = s.cats ? (scatter ? `<c:xVal>${numbers(wb, s.cats)}</c:xVal>` : `<c:cat>${strings(wb, s.cats)}</c:cat>`) : '';
    return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${name}${shape}${labels}${cats}${scatter ? `<c:yVal>${numbers(wb, s.vals)}</c:yVal>` : `<c:val>${numbers(wb, s.vals)}</c:val>`}${kind === 'line' || scatter ? '<c:smooth val="0"/>' : ''}</c:ser>`;
  }).join('');
  const axes = pie ? '' : '<c:axId val="111111111"/><c:axId val="222222222"/>';
  const grouping = `<c:grouping val="${bars ? 'clustered' : 'standard'}"/><c:varyColors val="0"/>`;
  const group = bars ? `<c:barChart><c:barDir val="${kind === 'bar' ? 'bar' : 'col'}"/>${grouping}${series}${labels}<c:gapWidth val="60"/>${axes}</c:barChart>`
    : kind === 'line' ? `<c:lineChart>${grouping}${series}${labels}<c:marker val="1"/>${axes}</c:lineChart>`
      : kind === 'area' ? `<c:areaChart>${grouping}${series}${labels}${axes}</c:areaChart>`
        : pie ? `<c:pieChart><c:varyColors val="1"/>${series}${labels}<c:firstSliceAng val="0"/></c:pieChart>`
          : `<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/>${series}${labels}${axes}</c:scatterChart>`;
  // Bars run from the top in the order of the cells, as they are read.
  const order = (flip = false) => `<c:scaling><c:orientation val="${flip ? 'maxMin' : 'minMax'}"/></c:scaling><c:delete val="0"/>`;
  const grid = `<c:majorGridlines><c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="D9D9D9"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>`;
  const values = (id: number, cross: number, pos: string, lines: boolean, crosses = 'autoZero') => `<c:valAx><c:axId val="${id}"/>${order()}<c:axPos val="${pos}"/>${lines ? grid : ''}<c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="${cross}"/><c:crosses val="${crosses}"/><c:crossBetween val="${scatter ? 'midCat' : 'between'}"/></c:valAx>`;
  const side = kind === 'bar';
  const both = pie ? '' : scatter ? values(111111111, 222222222, 'b', false) + values(222222222, 111111111, 'l', true)
    : `<c:catAx><c:axId val="111111111"/>${order(side)}<c:axPos val="${side ? 'l' : 'b'}"/><c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:crossAx val="222222222"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>${values(222222222, 111111111, side ? 'b' : 'l', true, side ? 'max' : 'autoZero')}`;
  const legend = pie || chart.series.length > 1 ? `<c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend>` : '';
  return `${HEAD}<c:chartSpace${attrs({ 'xmlns:c': C, 'xmlns:a': A })}><c:roundedCorners val="0"/><c:chart>${chart.title ? `<c:title>${words(chart.title)}<c:overlay val="0"/></c:title>` : ''}<c:autoTitleDeleted val="${chart.title ? 0 : 1}"/><c:plotArea><c:layout/>${group}${both}</c:plotArea>${legend}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>`;
}
const bare = (xml: string) => xml.replace(/<c:(strCache|numCache)>.*?<\/c:\1>/gs, '');
/** Whether this editor would write the part just as it is, apart from the values kept in it. */
export const ours = (text: string, chart: Chart): boolean => bare(text) === chartXml(chart, null);
