// What stands beside the grid: sorting and filtering, and the settings of a chart.
import { nothing, TemplateResult } from 'lit';
import { html } from '../../../words';
import { btn, icon, plain, select, toggle } from '../../../c';
import { tp } from '../../../i18n';
import { toast } from '../../../ui';
import { Chart, ChartKind, Range, colName, extent, keyOf, SheetError } from '../model';
import type { Grid } from './grid';
import { block, headed, untotalled } from './place';
import { readCells, saidCells, seriesOf } from './chart-cells';
import { png } from './picture';

/** The block that is sorted and filtered, and what was chosen for it. */
export interface Sorting { range: Range; header: boolean; by: number; down: boolean; col: number; look: string; comparison?: string; threshold?: string }
/** The most values listed at once. */
const LISTED = 200;
export const kinds = (): [ChartKind, string][] => [['bar', tp('Bars', '橫條')], ['column', tp('Columns', '直欄')], ['line', tp('Line', '折線')], ['area', tp('Area', '面積')], ['scatter', tp('Dots at two numbers', '散點')], ['pie', tp('Shares of a whole', '佔比')]];

/** The chosen rows from one side of their block to the other, so that what belongs together is never torn apart. */
function wholeRows(grid: Grid, g: Range): Range {
  const sides = [grid.active, { r: g.r1, c: g.c1 }, { r: g.r1, c: g.c2 }].map((at) => block(grid.sheet, at));
  return { ...g, c1: Math.min(g.c1, ...sides.map((x) => x.c1)), c2: Math.max(g.c2, ...sides.map((x) => x.c2)) };
}
export function sorting(grid: Grid, col?: number): Sorting {
  const f = grid.sheet.filter?.range, a = grid.active, g = grid.range, many = g.r1 !== g.r2 && !grid.whole.rows && !grid.whole.cols;
  const range = f && (col !== undefined || (a.c >= f.c1 && a.c <= f.c2)) ? f : many ? untotalled(grid.sheet, wholeRows(grid, g)) : untotalled(grid.sheet, block(grid.sheet, a)), at = Math.max(range.c1, Math.min(range.c2, col ?? a.c));
  return { range, header: headed(grid.sheet, range), by: at, down: false, col: at, look: '' };
}
/** Puts the rows in order. What was chosen stays chosen; the cells in it are others. */
export function sort(grid: Grid, s: Sorting): void {
  grid.attempt(() => grid.editor.sort(grid.sheet, s.range, [{ col: s.by, descending: s.down }], { header: s.header }));
}
/** How many rows of the block are seen, and how many there are. */
export function rowsSeen(grid: Grid, range: Range): [number, number] {
  const last = Math.min(range.r2, extent(grid.sheet).r), all = Math.max(0, last - range.r1);
  let gone = 0;
  for (const [r, line] of grid.sheet.rows) if (line.hidden && r > range.r1 && r <= last) gone++;
  return [all - gone, all];
}
const values = new WeakMap<object, { mark: string; list: [string, number][] }>();
/** The different things a column shows, in the order they come, with how often. */
function valuesIn(grid: Grid, range: Range, col: number): [string, number][] {
  const mark = `${grid.sheet.id}:${range.r1}:${range.r2}:${col}:${grid.revision}`, was = values.get(grid);
  if (was?.mark === mark) return was.list;
  const count = new Map<string, number>();
  for (let r = range.r1 + 1; r <= Math.min(range.r2, extent(grid.sheet).r); r++) { const t = grid.editor.text(grid.sheet, r, col); count.set(t, (count.get(t) ?? 0) + 1); }
  const list = [...count].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
  values.set(grid, { mark, list });
  return list;
}

// The saved filter records a set of displayed values. Do not let two
// differently rounded numbers silently fall on the wrong side of a limit.
export function matchingNumbers(grid: Grid, s: Sorting): string[] {
  const limit = Number(s.threshold);
  if (!s.threshold?.trim() || !Number.isFinite(limit)) throw new SheetError('Enter a number.', '請輸入數字。');
  const matches = new Map<string, boolean>();
  const end = Math.min(s.range.r2, extent(grid.sheet).r);
  for (let r = s.range.r1 + 1; r <= end; r++) {
    const v = grid.sheet.cells.get(keyOf(r, s.col))?.v;
    const yes = typeof v === 'number' && (s.comparison === 'max' ? v <= limit : s.comparison === 'above' ? v > limit : s.comparison === 'below' ? v < limit : v >= limit);
    const label = grid.editor.text(grid.sheet, r, s.col);
    if (matches.has(label) && matches.get(label) !== yes)
      throw new SheetError('Different values look identical. Show more decimals or change the cell format first.', '唔同嘅值顯示成一樣。請先增加小數位或者改格式。');
    matches.set(label, yes);
  }
  return [...matches].filter(([, yes]) => yes).map(([label]) => label);
}

export function sortPanel(grid: Grid, s: Sorting, redraw: () => void): TemplateResult {
  const { sheet, editor } = grid, g = s.range, names = Array.from({ length: Math.min(500, g.c2 - g.c1 + 1) }, (_, i): [string, string] => { const c = g.c1 + i; return [String(c), (s.header && editor.text(sheet, g.r1, c)) || tp(`Column ${colName(c)}`, `${colName(c)} 欄`)]; });
  const f = sheet.filter?.range.r1 === g.r1 ? sheet.filter : undefined, all = s.header ? valuesIn(grid, g, s.col) : [], allowed = f?.columns.get(s.col), on = new Set(allowed ?? all.map(([v]) => v)), other = !allowed && f?.file?.has(s.col) && !f.file.get(s.col)!.endsWith('/>');
  const looked = s.look.trim().toLowerCase(), list = looked ? all.filter(([v]) => v.toLowerCase().includes(looked)) : all, [seen, rows] = rowsSeen(grid, g);
  const show = (next: Set<string>) => { grid.attempt(() => editor.filter(sheet, g, s.col, next.size === all.length ? null : [...next])); redraw(); };
  const order = (down: boolean, label: string, i: string) => html`<button type="button" aria-pressed=${String(s.down === down)} @click=${() => { s.down = down; sort(grid, s); redraw(); }}>${plain() ? nothing : icon(i)}${label}</button>`;
  return html`<div class="sx-group">${select(tp('Sort by', '排序根據'), String(s.by), names, (v) => { s.by = Number(v); sort(grid, s); redraw(); })}
      <div class="sx-seg" role="group" aria-label=${tp('Order', '次序')}>${order(false, tp('Up', '向上'), 'arrow_upward')}${order(true, tp('Down', '向下'), 'arrow_downward')}</div>
      ${toggle(tp('The first row is a heading', '第一列係標題'), s.header, (v) => { s.header = v; redraw(); })}</div>
    ${!s.header ? html`<p class="muted">${tp('To show only some rows, the block needs a heading.', '想淨係顯示部分列，要有標題先得。')}</p>` : html`<div class="sx-group">${select(tp('Show only', '只顯示'), String(s.col), names, (v) => { s.col = Number(v); s.look = ''; redraw(); })}
      ${other ? html`<p class="muted">${tp('This column has a filter from another program. It is kept until you choose something here.', '呢欄有其他程式整嘅篩選。你喺度揀咗嘢之前都會保留。')}</p>` : nothing}
      ${select(tp('Number comparison', '比較數字'), s.comparison ?? 'min', [['min', tp('At least', '至少')], ['max', tp('At most', '最多')], ['above', tp('Greater than', '大過')], ['below', tp('Less than', '細過')]], v => { s.comparison = v; redraw(); })}
      <form class="row wrap" @submit=${(e: Event) => { e.preventDefault(); grid.attempt(() => editor.filter(sheet, g, s.col, matchingNumbers(grid, s))); redraw(); }}>
        <label class="dx-in"><input type="number" required step="any" data-no-draft aria-label=${tp('Compare with', '比較數值')} .value=${s.threshold ?? ''} @input=${(e: Event) => { s.threshold = (e.target as HTMLInputElement).value; }}></label>
        <button type="submit" class="h-pill">${tp('Filter numbers', '篩選數字')}</button>
      </form>
      <small class="muted">${tp('Selects current matching values. Reapply after editing.', '揀出而家符合條件嘅數值。編輯之後請再篩選。')}</small>
      ${all.length > 8 ? html`<label class="dx-in"><input type="text" data-no-draft autocomplete="off" aria-label=${tp('Look for a value', '搵個值')} placeholder=${tp('Look for a value', '搵個值')} .value=${s.look} @input=${(e: Event) => { s.look = (e.target as HTMLInputElement).value; redraw(); }}></label>` : nothing}
      <div class="row wrap">${btn(tp('All of them', '全部'), () => show(new Set([...on, ...list.map(([v]) => v)])), { kind: 'text' })}${btn(tp('None of them', '全部唔要'), () => { const next = new Set(on); for (const [v] of list) next.delete(v); show(next); }, { kind: 'text' })}</div>
      <div class="sx-values">${list.slice(0, LISTED).map(([v, n]) => toggle(`${v || tp('(empty)', '（空）')} (${n})`, on.has(v), (yes) => { const next = new Set(on); if (yes) next.add(v); else next.delete(v); show(next); }))}</div>
      ${list.length > LISTED ? html`<p class="muted">${tp(`The first ${LISTED} of ${list.length} values are listed. Look for one to see the others.`, `列出 ${list.length} 個值入面頭 ${LISTED} 個，其他可以喺上面搵。`)}</p>` : nothing}</div>`}
    <p class="muted" role="status">${tp(`${seen} of ${rows} rows shown`, `${rows} 列入面顯示緊 ${seen} 列`)}</p>
    ${btn(tp('Show every row', '顯示所有列'), () => { grid.attempt(() => editor.clearFilter(sheet)); redraw(); }, { kind: 'tonal', icon: 'visibility', disabled: !sheet.filter, why: sheet.filter ? undefined : tp('Every row is shown.', '全部列都顯示緊。') })}`;
}

export function chartPanel(grid: Grid, c: Chart, redraw: () => void): TemplateResult {
  const { editor } = grid, wb = editor.workbook, change = (patch: Parameters<typeof editor.changeChart>[1]) => { grid.attempt(() => editor.changeChart(c.id, patch)); redraw(); };
  const copy = async () => {
    try {
      const near = grid.el.querySelector(`[data-chart="${c.id}"]`) ?? grid.el, blob = await png(wb, c, near);
      if (!blob) throw new Error();
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      toast(tp('Copied', '複製咗'));
    } catch { toast(tp('The picture could not be copied here.', '喺呢度複製唔到張圖。'), { tone: 'error' }); }
  };
  const field = (label: string, value: string, put: (v: string) => void, long = false) => html`<label class="sx-field"><span>${label}</span>${long
    ? html`<textarea rows="3" maxlength="2000" data-no-draft .value=${value} @change=${(e: Event) => put((e.target as HTMLTextAreaElement).value)}></textarea>`
    : html`<input type="text" maxlength="250" data-no-draft autocomplete="off" .value=${value} @change=${(e: Event) => put((e.target as HTMLInputElement).value)}>`}</label>`;
  const picture = btn(tp('Copy as a picture', '複製做圖'), () => void copy(), { kind: 'tonal', icon: 'content_copy' });
  if (c.fixed || grid.o.readOnly) return html`<p>${c.fixed ? wb.format === 'ods' ? tp('Charts of an ODS file are shown with the values of their cells and kept as they are. They cannot be changed here yet.', 'ODS 檔案嘅圖表會用格仔嘅數值顯示，原封保留，暫時喺呢度改唔到。') : tp('This chart was made in another program and holds things that cannot be written here. It is shown with the values of its cells and kept as it is.', '呢個圖表係其他程式整嘅，有啲嘢喺呢度寫唔到。佢會用格仔嘅數值顯示，原封保留。') : tp('Only reading.', '淨係睇。')}</p>
    <dl class="dx-facts"><dt>${tp('Kind', '種類')}</dt><dd>${kinds().find(([k]) => k === c.kind)?.[1] ?? tp('another kind, not drawn', '其他種類，畫唔到')}</dd><dt>${tp('Cells it reads', '讀邊啲格仔')}</dt><dd>${saidCells(wb, c) || '?'}</dd></dl>${c.kind === 'other' ? nothing : picture}`;
  const read = (typed: string) => {
    const at = readCells(wb, grid.sheet, typed), series = at && c.kind !== 'other' ? seriesOf(at.sheet, at.range, c.kind) : [];
    if (!at || !series.length) { grid.o.say(at ? tp('There are no numbers in those cells.', '嗰啲格仔入面冇數字。') : tp('Type the cells like this: Sheet1!A1:B5', '打格仔嘅位，例如 Sheet1!A1:B5')); redraw(); return; }
    change({ series });
  };
  const turn = (kind: ChartKind) => {
    // Dots and shares read their cells in another way, so their series are made anew.
    const at = readCells(wb, grid.sheet, saidCells(wb, c)), anew = (kind === 'scatter' || kind === 'pie' || c.kind === 'scatter' || c.kind === 'pie') && at ? seriesOf(at.sheet, at.range, kind) : [];
    change({ kind, series: anew.length ? anew : c.series.map((s) => ({ ...s, kind })) });
  };
  return html`${field(tp('Name of the chart', '圖表個名'), c.title, (title) => change({ title }))}
    ${select(tp('Kind', '種類'), c.kind, kinds(), (v) => turn(v as ChartKind))}
    ${field(tp('Cells it reads', '讀邊啲格仔'), saidCells(wb, c), read)}
    ${toggle(tp('Write the numbers on it', '寫埋數字'), c.labels, (labels) => change({ labels }))}
    ${field(tp('Describe the chart for people who cannot see it', '寫低個圖表講咩，畀睇唔到嘅人聽'), c.alt, (alt) => change({ alt }), true)}
    <div class="row wrap">${picture}${btn(tp('Remove it', '攞走佢'), () => { grid.attempt(() => editor.removeChart(c.id)); grid.cards.choose(undefined); grid.focus(); redraw(); }, { kind: 'text', icon: 'delete' })}</div>`;
}
