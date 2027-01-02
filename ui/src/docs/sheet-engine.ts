// The workbook engine as the frame of the editor sees it: the grid, its facts and its actions. This file and what it
// brings in are fetched when a workbook is first opened.
import { plain } from '../c';
import { tp } from '../i18n';
import { settings } from '../settings';
import { zh } from '../cantonese';
import { confirm, contextMenu, MenuItem } from '../ui';
import css from '../styles/sheets.css?inline';
import type { DocAction, Editing, Engine, Hit, Judged, Kept, Piece } from './engine';
import { Borders, CellError, Chart, Edge, Editor, FUNCTIONS, MAX_COLS, MAX_ROWS, Range, Sheet, Workbook, colName, checkSheetName, createWorkbook, extent, formatValue, isDateFormat, keyOf, open, openBeside, rangeName, save, saveBeside, staleCells } from './sheets';
import { general } from './sheets/format';
import { areaOf } from './sheets/io/chart-xml';
import { replaced } from './sheets/cell-text';
import { covered, nextSeen, seenLines } from './sheets/lines';
import { numberlike } from './sheets/typed';
import { isText, madeOf } from './sheets/written';
import { keptParts } from './sheets/io/kept';
import { duplicateRows, splitFields } from './sheets/cleanup';
import { Grid } from './sheets/screen/grid';
import { block, joined, untotalled } from './sheets/screen/place';
import { Sorting, chartPanel, rowsSeen, sort, sortPanel, sorting } from './sheets/screen/panels';
import { seriesOf } from './sheets/screen/chart-cells';
import { paper } from './sheets/screen/paper';

const MONEY: [string, string][] = [['HKD', '"HK$"'], ['CAD', '$'], ['EUR', '"€"'], ['GBP', '"£"'], ['JPY', '"¥"']];
const colours = (): [string, string][] => [['', tp('Automatic', '自動')], ['#000000', tp('Black', '黑')], ['#C1211F', tp('Red', '紅')], ['#B25000', tp('Orange', '橙')], ['#00682E', tp('Green', '綠')], ['#2155CD', tp('Blue', '藍')], ['#7B3FBF', tp('Purple', '紫')], ['#5F6368', tp('Grey', '灰')]];
const fills = (): [string, string][] => [['', tp('No colour', '冇顏色')], ['#FFF2B3', tp('Yellow', '黃')], ['#CDEFD3', tp('Green', '綠')], ['#CFE4FF', tp('Blue', '藍')], ['#FFD9DC', tp('Pink', '粉紅')], ['#E9DDFF', tp('Purple', '紫')], ['#E3E5E8', tp('Grey', '灰')]];
/** The functions offered by name. Every other one can be typed. */
const COMMON = ['SUM', 'AVERAGE', 'COUNT', 'COUNTA', 'MIN', 'MAX', 'IF', 'SUMIF', 'COUNTIF', 'VLOOKUP', 'ROUND', 'TODAY', 'CONCATENATE', 'LEFT', 'IFERROR'].filter((n) => FUNCTIONS[n as keyof typeof FUNCTIONS] || (FUNCTIONS as { has?: (n: string) => boolean }).has?.(n));

/** A number format with one decimal more or fewer. Nothing when it has none to change. */
export function decimals(fmt: string, by: number, sample: unknown): string | undefined {
  if (isDateFormat(fmt) || fmt === '@') return undefined;
  if (fmt === 'General') { const places = typeof sample === 'number' ? /\.(\d+)$/.exec(general(sample))?.[1].length ?? 0 : 0, n = Math.max(0, Math.min(10, places + by)); return `0${n ? `.${'0'.repeat(n)}` : ''}`; }
  // Words in a format stand in quotes, in brackets or behind a backslash, and are left alone.
  let first = true;
  return fmt.replace(/"[^"]*"|\[[^\]]*\]|\\.|;|[#0?,]*[#0?](?:\.[#0?]+)?/g, (m) => {
    if (m === ';') { first = true; return m; }
    if (!first || !/^[#0?,]*[#0?](\.|$)/.test(m)) return m;
    first = false;
    const [whole, part = ''] = m.split('.'), n = Math.max(0, Math.min(10, part.length + by));
    return whole + (n ? `.${n <= part.length ? part.slice(0, n) : part + '0'.repeat(n - part.length)}` : '');
  });
}
const kindOf = (fmt: string): string => (fmt === 'General' ? 'plain' : isDateFormat(fmt) ? 'date' : /%/.test(fmt) ? 'percent' : MONEY.some(([, sign]) => fmt.includes(sign)) || /\[\$/.test(fmt) ? 'money' : 'number');

/** Workbooks that were read before they are shown, by the bytes they were read from. Each is shown once. */
const READ = new WeakMap<Uint8Array, Workbook>();

export const sheetEngine: Engine = {
  async ready(bytes, name) { READ.set(bytes, await openBeside(bytes, name)); },
  open(bytes, name, host, o): Editing {
    const wb: Workbook = READ.get(bytes) ?? open(bytes, name), csv = isText(wb), ods = wb.format === 'ods', doc = host.ownerDocument;
    READ.delete(bytes);
    if (!doc.getElementById('sheets-css')) doc.head.append(Object.assign(doc.createElement('style'), { id: 'sheets-css', textContent: css }));
    const editor = new Editor(wb);
    let looked = 0, side: '' | 'sort' | 'chart' = '', sorts: Sorting | undefined, currency = MONEY.find(([, sign]) => wb.styles.some((s) => s.numFmt.includes(sign)))?.[0] ?? 'HKD';
    const say = (message: string) => o.ask.say(zh(message));
    const look = () => { looked++; o.onLook?.(); };
    const grid = new Grid(host, editor, {
      readOnly: o.readOnly,
      changed: () => { facts = added = undefined; looked++; tabs(); o.onChange(); },
      looked: () => { facts = added = undefined; tabs(); look(); },
      say,
      funnel: (col) => openSort(col),
      chart: (id) => { if (id !== undefined) { side = 'chart'; } else if (side === 'chart') side = ''; look(); },
    });
    const row = doc.createElement('nav');
    row.className = 'sx-tabs';
    grid.el.append(row);

    // ---- The row of sheets ----
    let drawn = '';
    function tabs(): void {
      const seen = wb.sheets.filter((s) => !s.hidden || s === grid.sheet), mark = JSON.stringify([seen.map((s) => [s.id, s.name]), grid.sheet.id, tp('1', '2'), plain()]);
      if (mark === drawn) return;
      drawn = mark;
      grid.wording();
      row.setAttribute('aria-label', tp('Sheets', '工作表'));
      const button = (label: string, sign: string, run: (e: MouseEvent) => void) => { const b = doc.createElement('button'); b.type = 'button'; b.className = 'dx-i'; b.title = label; b.setAttribute('aria-label', label); if (plain()) b.textContent = label; else { const i = doc.createElement('md-icon'); i.textContent = sign; i.setAttribute('aria-hidden', 'true'); b.append(i); } b.addEventListener('click', run); return b; };
      const list = doc.createElement('div'); list.className = 'sx-list';
      for (const s of seen) {
        const b = doc.createElement('button'); b.type = 'button'; b.className = 'sx-tab'; b.textContent = s.name; b.dataset.userText = ''; b.setAttribute('aria-pressed', String(s === grid.sheet));
        b.addEventListener('click', () => { grid.show(s); grid.focus(); });
        b.addEventListener('dblclick', () => void rename(s));
        b.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); grid.show(s); contextMenu(e.clientX, e.clientY, menuOf(s)); });
        b.addEventListener('keydown', (e) => { const to = e.key === 'ArrowRight' ? b.nextElementSibling : e.key === 'ArrowLeft' ? b.previousElementSibling : null; if (to) { e.preventDefault(); (to as HTMLElement).focus(); } if (e.key === 'F2') { e.preventDefault(); void rename(s); } });
        list.append(b);
      }
      const had = row.contains(doc.activeElement);
      row.replaceChildren(...(o.readOnly ? [] : [button(tp('New sheet', '新工作表'), 'add', add)]), button(tp('All sheets', '所有工作表'), 'list', (e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); contextMenu(r.left, r.top, [...wb.sheets.map((s): MenuItem => ({ label: s.hidden ? `${s.name} (${tp('kept out of sight', '收埋咗')})` : s.name, icon: s === grid.sheet ? 'check' : 'table', run: () => { grid.show(s); grid.focus(); } })), ...(o.readOnly ? [] : menuOf(grid.sheet))]); }), list);
      const now = list.querySelector<HTMLElement>('[aria-pressed="true"]');
      now?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      if (had) now?.focus();
    }
    const oneOnly = csv ? tp('A CSV file holds one sheet.', 'CSV 檔案得一張工作表。') : undefined;
    function add(): void {
      if (oneOnly) { say(oneOnly); return; }
      grid.attempt(() => { const made = editor.addSheet(undefined, wb.sheets.indexOf(grid.sheet) + 1); grid.show(made); });
      grid.focus();
    }
    async function rename(s: Sheet): Promise<void> {
      if (o.readOnly) return;
      if (oneOnly) { say(oneOnly); return; }
      const typed = await o.ask.text(tp('Name of the sheet', '工作表個名'), s.name, (v): Judged => { try { checkSheetName(wb, v.trim(), s); return { value: v.trim() }; } catch (e) { return { wrong: zh((e as Error).message) }; } });
      if (typed !== null && typed !== s.name) grid.attempt(() => editor.renameSheet(s, typed));
      grid.focus();
    }
    function menuOf(s: Sheet): MenuItem[] {
      if (o.readOnly) return [];
      const at = wb.sheets.indexOf(s), last = wb.sheets.length < 2 ? tp('This is the only sheet.', '得呢張工作表。') : undefined;
      return [
        { label: tp('Rename the sheet', '工作表改名'), icon: 'edit', disabled: oneOnly, run: () => void rename(s) },
        { label: tp('Move to the left', '向左搬'), icon: 'arrow_back', disabled: oneOnly ?? (at ? undefined : tp('It is the first one.', '已經係第一張。')), run: () => { grid.attempt(() => editor.moveSheet(s, at - 1)); } },
        { label: tp('Move to the right', '向右搬'), icon: 'arrow_forward', disabled: oneOnly ?? (at < wb.sheets.length - 1 ? undefined : tp('It is the last one.', '已經係最後一張。')), run: () => { grid.attempt(() => editor.moveSheet(s, at + 1)); } },
        { label: tp('Take the sheet out', '攞走張工作表'), icon: 'delete', disabled: oneOnly ?? last, run: () => void (async () => { if (await confirm(tp(`Take out “${s.name}”?`, `攞走「${s.name}」？`), tp('Undo brings it back while the file is open.', '檔案未閂之前，復原可以攞返。'), tp('Take it out', '攞走'))) grid.attempt(() => editor.deleteSheet(s)); grid.focus(); })() },
      ];
    }

    // ---- Beside the grid ----
    function funnels(): void { const f = side === 'sort' && sorts?.header ? sorts.range : grid.sheet.filter?.range; if (f?.r1 !== grid.funnels?.r1 || f?.c1 !== grid.funnels?.c1 || f?.c2 !== grid.funnels?.c2) { grid.funnels = f; grid.again(); } }
    function openSort(col?: number): void {
      if (!grid.commit()) return;
      if (o.readOnly) return;
      if (side === 'sort' && col === undefined) { close(); return; }
      if (sorts && side === 'sort' && col !== undefined) Object.assign(sorts, { by: col, col, look: '' }); else sorts = sorting(grid, col);
      grid.cards.choose(undefined);
      side = 'sort'; look();
    }
    function close(): void { const was = side; side = ''; if (was === 'chart') grid.cards.choose(undefined); look(); grid.focus(); }

    // ---- What can be done ----
    const styleNow = () => { const { r, c } = grid.active, m = joined(grid.sheet, r, c), cell = grid.sheet.cells.get(keyOf(m?.r1 ?? r, m?.c1 ?? c)); return { style: wb.styles[cell?.s ?? 0] ?? wb.styles[0], cell }; };
    const give = (patch: Parameters<Editor['setStyle']>[2]) => { grid.attempt(() => editor.setStyle(grid.sheet, grid.range, patch)); };
    function lines(which: string): void {
      // The outermost lines are those that are in sight.
      const f = grid.filled, rs = seenLines(grid.sheet.rows, f.r1, f.r2), cs = seenLines(grid.sheet.cols, f.c1, f.c2), g = { r1: rs[0] ?? f.r1, r2: rs[rs.length - 1] ?? f.r2, c1: cs[0] ?? f.c1, c2: cs[cs.length - 1] ?? f.c2 }, e: Edge = { style: 'thin', color: '#5F6368' }, parts: [Range, { border: Borders | undefined }][] = [];
      if (which === 'none') parts.push([g, { border: undefined }]);
      else if (which === 'all') parts.push([g, { border: { top: e, right: e, bottom: e, left: e } }]);
      else if (which === 'bottom') parts.push([{ ...g, r1: g.r2 }, { border: { bottom: e } }]);
      else parts.push([{ ...g, r2: g.r1 }, { border: { top: e } }], [{ ...g, r1: g.r2 }, { border: { bottom: e } }], [{ ...g, c2: g.c1 }, { border: { left: e } }], [{ ...g, c1: g.c2 }, { border: { right: e } }]);
      grid.attempt(() => editor.setStyles(grid.sheet, parts));
    }
    function move(which: 'above' | 'below' | 'left' | 'right'): void {
      const g = grid.range, w = grid.whole, sheet = grid.sheet, rows = which === 'above' || which === 'below', n = rows ? g.r2 - g.r1 + 1 : g.c2 - g.c1 + 1;
      if ((rows && w.cols) || (!rows && w.rows)) { say(rows ? tp('Choose fewer rows first.', '先揀少啲列。') : tp('Choose fewer columns first.', '先揀少啲欄。')); return; }
      const at = which === 'above' ? g.r1 : which === 'below' ? g.r2 + 1 : which === 'left' ? g.c1 : g.c2 + 1;
      if (grid.attempt(() => (rows ? editor.insertRows(sheet, at, n) : editor.insertColumns(sheet, at, n)))) grid.select(rows ? { r: at, c: w.rows ? 0 : g.c1 } : { r: w.cols ? 0 : g.r1, c: at }, rows ? { r: at + n - 1, c: w.rows ? MAX_COLS - 1 : g.c2 } : { r: w.cols ? MAX_ROWS - 1 : g.r2, c: at + n - 1 });
    }
    function remove(rows: boolean): void {
      const g = grid.range, w = grid.whole;
      if (rows ? w.cols : w.rows) { say(rows ? tp('Choose fewer rows first.', '先揀少啲列。') : tp('Choose fewer columns first.', '先揀少啲欄。')); return; }
      if (grid.attempt(() => (rows ? editor.deleteRows(grid.sheet, g.r1, g.r2 - g.r1 + 1) : editor.deleteColumns(grid.sheet, g.c1, g.c2 - g.c1 + 1)))) grid.select({ r: nextSeen(grid.sheet.rows, g.r1, 1, MAX_ROWS)[0] ?? g.r1, c: nextSeen(grid.sheet.cols, g.c1, 1, MAX_COLS)[0] ?? g.c1 });
    }
    function hide(rows: boolean, hidden: boolean): void {
      const g = grid.range, w = grid.whole, used = extent(grid.sheet), last = rows ? w.cols : w.rows;
      // To bring lines back, the ones on both sides of them are chosen; with everything chosen, all come back.
      const from = rows ? g.r1 : g.c1, to = rows ? (w.cols ? used.r : g.r2) : w.rows ? used.c : g.c2;
      if (hidden && last) { say(tp('Not every line can be put out of sight.', '唔可以全部收埋。')); return; }
      grid.attempt(() => editor.setLines(grid.sheet, rows ? 'rows' : 'cols', from, to, { hidden }));
    }
    async function size(rows: boolean): Promise<void> {
      const g = grid.filled, now = rows ? grid.place.rows.size(g.r1) : grid.place.cols.size(g.c1);
      const typed = await o.ask.text(rows ? tp('Height of the rows, in pixels', '列高（像素）') : tp('Width of the columns, in pixels', '欄闊（像素）'), String(Math.round(now / grid.place.zoom)), (v): Judged => { const n = Number(v.trim()); return v.trim() && n >= 10 && n <= 1000 ? { value: String(n) } : { wrong: tp('Type a number from 10 to 1000.', '打 10 至 1000 嘅數字。') }; });
      if (typed !== null) grid.attempt(() => editor.setLines(grid.sheet, rows ? 'rows' : 'cols', rows ? g.r1 : g.c1, rows ? g.r2 : g.c2, { size: Number(typed) / 1.2 }));
      grid.focus();
    }
    /** Writes what adds up the numbers above, before or in what is chosen. */
    function total(name: 'SUM' | 'AVERAGE'): void {
      const g = grid.filled, sheet = grid.sheet, number = (r: number, c: number) => typeof sheet.cells.get(keyOf(r, c))?.v === 'number';
      if (!grid.commit()) return;
      if (g.r1 !== g.r2) {
        // Under each column of numbers.
        const r = nextSeen(sheet.rows, g.r2 + 1, 1, MAX_ROWS)[0] ?? MAX_ROWS, cols = Array.from({ length: g.c2 - g.c1 + 1 }, (_, i) => g.c1 + i).filter((c) => { for (let x = g.r1; x <= g.r2; x++) if (number(x, c)) return true; return false; });
        if (!cols.length || r >= MAX_ROWS) { say(tp('There are no numbers in those cells.', '嗰啲格仔入面冇數字。')); return; }
        if (cols.some((c) => (sheet.cells.get(keyOf(r, c))?.v ?? null) !== null)) { say(tp('The cell below is not empty. Choose an empty cell for it.', '下面嗰格唔係空，請揀個空格。')); return; }
        if (grid.attempt(() => editor.setCells(sheet, cols.map((c) => ({ r, c, input: `=${name}(${rangeName({ r1: g.r1, c1: c, r2: g.r2, c2: c })})` }))))) grid.select({ r, c: cols[0] }, { r, c: cols[cols.length - 1] });
        return;
      }
      const { r, c } = grid.active;
      let from = r, left = c;
      while (from > 0 && number(from - 1, c)) from--;
      if (from === r) while (left > 0 && number(r, left - 1)) left--;
      const range = from < r ? rangeName({ r1: from, c1: c, r2: r - 1, c2: c }) : left < c ? rangeName({ r1: r, c1: left, r2: r, c2: c - 1 }) : '';
      start(`=${name}(${range}`, range ? ')' : '');
    }
    /** A formula is begun in the cell and left open, so that its cells can be pointed at. */
    function start(before: string, after = ''): void {
      grid.focus();
      if (!grid.edit(false, before + after)) return;
      grid.pen.setSelectionRange(before.length, before.length); o.onChange();
    }
    function newChart(): void {
      if (!grid.commit()) return;
      const g = grid.range, one = g.r1 === g.r2 && g.c1 === g.c2, range = one || grid.whole.rows || grid.whole.cols ? untotalled(grid.sheet, block(grid.sheet, grid.active)) : g, series = seriesOf(grid.sheet, range, range.r2 - range.r1 > 8 ? 'column' : 'bar');
      if (!series.length) { say(tp('Choose some cells with numbers first.', '先揀啲有數字嘅格仔。')); return; }
      if (series.length > 50) { say(tp('That is too many columns for one chart.', '一個圖表放唔落咁多欄。')); return; }
      const narrow = grid.el.clientWidth && grid.el.clientWidth < 700, at = narrow ? { r: range.r2 + 2, c: range.c1, x: 0, y: 0 } : { r: Math.max(range.r1, grid.sheet.frozen.rows), c: range.c2 + 2, x: 0, y: 0 };
      let made: Chart | undefined;
      const named = series.length === 1 && series[0].nameRef ? areaOf(wb, series[0].nameRef) : undefined, title = (named && editor.text(named.sheet, named.range.r1, named.range.c1)) || (settings.effective().language === 'yue' ? '圖表' : 'Chart');
      if (!grid.attempt(() => { made = editor.addChart({ sheet: grid.sheet.id, title, alt: '', kind: series[0].kind, labels: series.length === 1, series, at, size: { w: narrow ? 320 : 440, h: 280 } }); })) return;
      grid.reveal({ r: Math.min(at.r + 7, grid.place.rows.count - 1), c: Math.min(at.c + 3, grid.place.cols.count - 1) }); grid.reveal(at);
      grid.cards.choose(made!.id);
      grid.el.querySelector<HTMLElement>(`[data-chart="${made!.id}"]`)?.focus({ preventScroll: true });
    }

    const noLooks = csv ? { off: tp('A CSV file keeps only what the cells say. Save it as XLSX to give it looks.', 'CSV 淨係留低格仔嘅字，想有樣式就另存做 XLSX。') } : {};
    const noChart = csv ? tp('A CSV file cannot hold charts.', 'CSV 檔案放唔到圖表。') : ods ? tp('New charts cannot be written into an ODS file yet. The ones in it are shown and kept.', '暫時未可以喺 ODS 檔案加圖表，入面有嘅會顯示同保留。') : undefined;
    function actions(): DocAction[] {
      const { style, cell } = styleNow(), g = grid.range, w = grid.whole, one = g.r1 === g.r2 && g.c1 === g.c2, sheet = grid.sheet, fmt = style.numFmt, kind = kindOf(fmt), held = sheet.frozen, chart = grid.cards.chart;
      const a = (id: string, task: string, group: string, sign: string, label: string, run: (v?: string) => void, more: Partial<DocAction> = {}): DocAction => ({ id, task, group, icon: sign, label, run: (v) => { try { run(v); } catch (e) { say((e as Error).message); } }, ...more });
      const clip = (id: 'cut' | 'copy', sign: string, label: string, key: string) => a(id, 'cells', 'clip', sign, label, () => { grid.focus(); if (!doc.execCommand?.(id)) say(tp(`Press ${key} to do this here.`, `喺呢度請撳 ${key}。`)); }, { shortcut: key });
      const view = [a('formulas', 'view', 'show', 'function', tp('Show the formulas', '顯示公式'), () => { grid.formulas = !grid.formulas; grid.again(); look(); }, { on: grid.formulas, named: true })];
      if (o.readOnly) return [clip('copy', 'content_copy', tp('Copy', '複製'), 'Ctrl+C'), ...view].map((x) => ({ ...x, task: 'view' }));
      const paste = (plainly: boolean) => { void (navigator.clipboard?.readText ? navigator.clipboard.readText() : Promise.reject()).then((t) => grid.paste(t, plainly), () => { if (grid.held) grid.paste(undefined, plainly); else say(tp('Press Ctrl+V to paste here.', '喺呢度請撳 Ctrl+V 貼上。')); }); grid.focus(); };
      const number = (id: string, sign: string, label: string, to: string) => a(id, 'numbers', 'number', sign, label, () => give({ numFmt: to }), { on: kind === id, named: true, ...noLooks });
      const places = (by: number) => { const next = decimals(fmt, by, cell?.v); if (next) give({ numFmt: next }); };
      const noPlaces = csv ? noLooks : decimals(fmt, 1, cell?.v) ? {} : { off: tp('A date has no decimals.', '日期冇小數位。') };
      const sortBy = (down: boolean) => { if (!grid.commit()) return; const s = sorts && side === 'sort' && grid.active.c >= sorts.range.c1 && grid.active.c <= sorts.range.c2 && sorts.range.r1 <= grid.active.r ? sorts : sorting(grid); s.by = grid.active.c; s.down = down; sort(grid, s); };
      const sizes = (rows: boolean) => [a(rows ? 'row-size' : 'column-size', 'view', rows ? 'row-size' : 'column-size', rows ? 'height' : 'width', rows ? tp('Row height', '列高') : tp('Column width', '欄闊'), (v) => { if (v === 'type') void size(rows); else if (v === 'fit') grid.fitted(rows ? 'rows' : 'cols', rows ? grid.filled.r1 : grid.filled.c1, rows ? grid.filled.r2 : grid.filled.c2); else hide(rows, v === 'hide'); }, { named: true, ...noLooks, choices: [['fit', tp('Fit what is in it', '啱啱好')], ['type', tp('Type a size', '打個數字')], ['hide', tp('Put out of sight', '收埋')], ['show', tp('Bring back what is out of sight', '顯示返收埋咗嘅')]] })];
      return [
        a('paste', 'cells', 'clip', 'content_paste', tp('Paste', '貼上'), () => paste(false), { shortcut: 'Ctrl+V' }), clip('cut', 'content_cut', tp('Cut', '剪下'), 'Ctrl+X'), clip('copy', 'content_copy', tp('Copy', '複製'), 'Ctrl+C'),
        a('paste-values', 'cells', 'clip', 'content_paste_go', tp('Paste only what they say', '淨係貼數值'), () => paste(true), { shortcut: 'Ctrl+Shift+V' }),
        a('brush', 'cells', 'clip', 'format_paint', tp('Copy the look', '複製樣式'), () => { grid.brush = grid.brush === undefined ? grid.sheet.cells.get(keyOf(grid.active.r, grid.active.c))?.s ?? 0 : undefined; look(); }, { on: grid.brush !== undefined, ...noLooks }),
        a('empty', 'cells', 'clip', 'backspace', one ? tp('Empty the cell', '清空格仔') : tp('Empty the cells', '清空啲格仔'), () => { grid.attempt(() => editor.clear(sheet, g)); }, { shortcut: 'Delete' }),
        a('cell-font', 'cells', 'look', 'font_download', tp('Font', '字款'), v => give({ fontName: v }), {
          named: true, value: style.fontName, choices: ['Arial', 'Calibri', 'Courier New', 'Georgia', 'Noto Sans HK', 'Times New Roman', 'Verdana'].map(name => [name, name]), ...noLooks,
        }),
        a('cell-size', 'cells', 'look', 'format_size', tp('Font size', '字體大小'), v => {
          const size = Number(v);
          if (size > 0 && size <= 409) give({ fontSize: size });
        }, { named: true, value: String(style.fontSize), choices: [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 72].map(size => [String(size), size + ' pt']), ...noLooks }),
        a('bold', 'cells', 'look', 'format_bold', tp('Bold', '粗體'), () => give({ bold: !style.bold || undefined }), { shortcut: 'Ctrl+B', on: !!style.bold, ...noLooks }),
        a('italic', 'cells', 'look', 'format_italic', tp('Italic', '斜體'), () => give({ italic: !style.italic || undefined }), { shortcut: 'Ctrl+I', on: !!style.italic, ...noLooks }),
        a('underline', 'cells', 'look', 'format_underlined', tp('Underline', '底線'), () => give({ underline: !style.underline || undefined }), { shortcut: 'Ctrl+U', on: !!style.underline, ...noLooks }),
        a('colour', 'cells', 'look', 'format_color_text', tp('Text colour', '文字顏色'), (v) => give({ color: v || undefined }), { choices: colours(), value: style.color ?? '', ...noLooks }),
        a('fill', 'cells', 'look', 'format_color_fill', tp('Cell colour', '格仔顏色'), (v) => give({ fill: v || undefined }), { choices: fills(), value: style.fill ?? '', ...noLooks }),
        a('lines', 'cells', 'look', 'border_all', tp('Lines', '框線'), (v) => lines(v!), { choices: [['all', tp('Round every cell', '每格都有')], ['out', tp('Round all of them', '淨係外框')], ['bottom', tp('Below', '淨係下面')], ['none', tp('No lines', '冇框線')]], ...noLooks }),
        ...([['left', 'format_align_left', tp('Align left', '靠左對齊')], ['center', 'format_align_center', tp('Align centre', '置中對齊')], ['right', 'format_align_right', tp('Align right', '靠右對齊')]] as const).map(([v, sign, label]) => a(`align-${v}`, 'cells', 'align', sign, label, () => give({ align: style.align === v ? undefined : v }), { on: style.align === v, ...noLooks })),
        a('wrap', 'cells', 'align', 'wrap_text', tp('Wrap the text', '自動換行'), () => give({ wrap: !style.wrap || undefined }), { on: !!style.wrap, ...noLooks }),
        joined(sheet, grid.active.r, grid.active.c) ? a('split', 'cells', 'align', 'cell_merge', tp('Split the cell', '拆開格仔'), () => { grid.attempt(() => editor.unmerge(sheet, g)); }, { on: true, ...noLooks })
          : a('join', 'cells', 'align', 'cell_merge', tp('Join cells', '合併格仔'), () => void join(sheet, g), one ? { off: tp('Choose more than one cell first.', '先揀多過一格。') } : noLooks),
        a('row-above', 'cells', 'rows', 'add_row_above', tp('Row above', '上面加一列'), () => move('above')), a('row-below', 'cells', 'rows', 'add_row_below', tp('Row below', '下面加一列'), () => move('below')),
        a('row-out', 'cells', 'rows', 'delete_sweep', g.r1 === g.r2 || w.cols ? tp('Take the row out', '攞走呢列') : tp('Take the rows out', '攞走呢啲列'), () => remove(true)),
        a('column-left', 'cells', 'columns', 'add_column_left', tp('Column to the left', '左邊加一欄'), () => move('left')), a('column-right', 'cells', 'columns', 'add_column_right', tp('Column to the right', '右邊加一欄'), () => move('right')),
        a('column-out', 'cells', 'columns', 'delete_forever', g.c1 === g.c2 || w.rows ? tp('Take the column out', '攞走呢欄') : tp('Take the columns out', '攞走呢啲欄'), () => remove(false)),

        number('plain', 'text_fields', tp('As it is', '照原樣'), 'General'), number('number', 'numbers', tp('Number', '數字'), '#,##0.00'), number('money', 'payments', tp('Money', '銀碼'), `${MONEY.find(([id]) => id === currency)![1]}#,##0.00`), number('percent', 'percent', tp('Percent', '百分比'), '0%'), number('date', 'calendar_month', tp('Date', '日期'), 'yyyy-mm-dd'),
        a('fewer', 'numbers', 'decimals', 'decimal_decrease', tp('Fewer decimals', '少啲小數位'), () => places(-1), noPlaces), a('more', 'numbers', 'decimals', 'decimal_increase', tp('More decimals', '多啲小數位'), () => places(1), noPlaces),
        a('currency', 'numbers', 'currency', 'currency_exchange', tp('Currency', '貨幣'), (v) => { currency = v!; give({ numFmt: `${MONEY.find(([id]) => id === v)![1]}#,##0.00` }); }, { named: true, value: currency, choices: [['HKD', 'HK$'], ['CAD', '$'], ['EUR', '€'], ['GBP', '£'], ['JPY', '¥']], ...noLooks }),

        a('sort-up', 'data', 'order', 'arrow_upward', tp('Smallest first', '細行先'), () => sortBy(false), { named: true }), a('sort-down', 'data', 'order', 'arrow_downward', tp('Largest first', '大行先'), () => sortBy(true), { named: true }),
        a('distinct', 'data', 'order', 'difference', tp('Remove duplicates', '移除重複列'), () => void distinct(sheet, g), { named: true }),
        a('split-text', 'data', 'order', 'splitscreen', tp('Split text into columns', '拆開文字做幾欄'), (v) => {
          if (!v) return;
          grid.attempt(() => {
            const fields = splitFields(sheet, g, v);
            if (fields.length) editor.setCells(sheet, fields);
            else say(tp('No matching separators.', '搵唔到呢個分隔符號。'));
          });
        }, { named: true, choices: [[',', tp('Comma', '逗號')], [';', tp('Semicolon', '分號')], ['|', tp('Vertical bar', '直線')], ['\t', tp('Tab', '定位字元')], [' ', tp('Space', '空格')]] }),
        a('sort', 'data', 'order', 'filter_alt', tp('Sort and filter', '排序同篩選'), () => openSort(), { on: side === 'sort', named: true }),
        a('sum', 'data', 'total', 'functions', tp('Sum', '總和'), () => total('SUM'), { named: true }), a('average', 'data', 'total', 'avg_pace', tp('Average', '平均'), () => total('AVERAGE'), { named: true }),
        a('fill-down', 'data', 'fill', 'keyboard_double_arrow_down', tp('Copy down', '向下複製'), () => grid.copyOn(true), { named: true, shortcut: 'Ctrl+D' }), a('fill-right', 'data', 'fill', 'keyboard_double_arrow_right', tp('Copy to the right', '向右複製'), () => grid.copyOn(false), { named: true, shortcut: 'Ctrl+R' }),

        a('chart', 'insert', 'things', 'bar_chart', tp('Chart', '圖表'), newChart, { named: true, off: noChart }),
        a('function', 'insert', 'things', 'function', tp('Function', '函數'), (v) => start(`=${v}(`), { named: true, choices: COMMON.map((n): [string, string] => [n, n]) }),
        a('sheet', 'insert', 'things', 'table', tp('New sheet', '新工作表'), add, { named: true, off: oneOnly }),

        a('hold-row', 'view', 'hold', 'vertical_align_top', held.rows > 1 ? tp(`Hold the top ${held.rows} rows`, `定住最頂 ${held.rows} 列`) : tp('Hold the top row', '定住最頂一列'), () => { grid.attempt(() => editor.freeze(sheet, held.rows ? 0 : 1, held.cols)); }, { on: held.rows > 0, named: true, ...noLooks }),
        a('hold-column', 'view', 'hold', 'align_horizontal_left', held.cols > 1 ? tp(`Hold the first ${held.cols} columns`, `定住頭 ${held.cols} 欄`) : tp('Hold the first column', '定住第一欄'), () => { grid.attempt(() => editor.freeze(sheet, held.rows, held.cols ? 0 : 1)); }, { on: held.cols > 0, named: true, ...noLooks }),
        a('hold-here', 'view', 'hold', 'grid_4x4', tp('Hold all above and before this cell', '定住呢格上面同左邊'), () => { grid.attempt(() => editor.freeze(sheet, grid.active.r, grid.active.c)); }, { ...(csv ? noLooks : grid.active.r + grid.active.c && grid.active.r < 100 && grid.active.c < 50 ? {} : { off: tp('Choose a cell near the top left first, but not the first one.', '先揀左上角附近嘅格仔，唔好揀第一格。') }) }),
        ...view, ...sizes(true), ...sizes(false),
        ...(chart ? [a('chart-out', 'insert', 'chart', 'delete', tp('Take the chart out', '攞走個圖表'), () => { if (grid.attempt(() => editor.removeChart(chart.id))) { grid.cards.choose(undefined); grid.focus(); } }, chart.fixed ? { off: tp('This chart is kept as it is.', '呢個圖表原封保留。') } : {})] : []),
      ];
    }

    /** Joining empties every cell but the first, so it is asked about when there is something in them. */
    async function distinct(sheet: Sheet, g: Range) {
      if (!grid.commit()) return;
      let n = 0;
      if (!grid.attempt(() => { n = duplicateRows(sheet, g).length; })) return;
      if (!n) { say(tp('No duplicate rows found.', '冇重複列。')); return; }
      const revision = grid.revision;
      if (await confirm(tp(`Remove duplicate rows (${n})?`, `移除 ${n} 列重複資料？`),
        tp(`Keep the first occurrence and move cells up within ${rangeName(g)} only. Cells outside that range stay put.`, `保留第一次出現嘅資料。只會喺 ${rangeName(g)} 範圍內向上移，其他格仔唔會郁。`),
        tp('Remove duplicates', '移除重複列'))) {
        if (revision !== grid.revision || sheet !== grid.sheet) { say(tp('The sheet changed. Select the range again.', '工作表改咗，請再揀範圍。')); return; }
        grid.attempt(() => { editor.removeDuplicates(sheet, g); });
      }
      grid.focus();
    }
    async function join(sheet: Sheet, g: Range): Promise<void> {
      const n = editor.joining(sheet, g);
      if (!n || await confirm(tp('Join these cells?', '合併呢啲格仔？'), tp(`Only the first cell keeps what is in it. ${n === 1 ? '1 other cell is' : `${n.toLocaleString('en-CA')} other cells are`} emptied. Undo brings it back while the file is open.`, `淨係第一格嘅內容會留低，另外 ${n.toLocaleString('en-CA')} 格會清空。檔案未閂之前，復原可以攞返。`), tp('Join them', '合併'))) grid.attempt(() => editor.merge(sheet, g));
      grid.focus();
    }

    // ---- Finding ----
    let pieces: { at: string; list: Piece[] } | undefined;
    const cellOf = (id: number) => { const sheet = wb.sheets.find((s) => s.id === Math.floor(id / 2 ** 35)), key = id % 2 ** 35; return { sheet, r: Math.floor(key / MAX_COLS), c: key % MAX_COLS }; };
    function texts(): Piece[] {
      const at = `${grid.revision}|${grid.sheet.hidden ? grid.sheet.id : ''}`;
      if (pieces?.at !== at) {
        const list: Piece[] = [];
        for (const sheet of wb.sheets) {
          // What is out of sight cannot be shown, so it is not found and never changed unseen.
          if (sheet.hidden && sheet !== grid.sheet) continue;
          const keys: number[] = [];
          for (const [key, cell] of sheet.cells) if (cell.v !== null && cell.v !== '' && !sheet.rows.get(Math.floor(key / MAX_COLS))?.hidden && !sheet.cols.get(key % MAX_COLS)?.hidden) keys.push(key);
          keys.sort((x, y) => x - y);
          const hidden = covered(sheet, keys);
          for (const key of keys) { if (hidden.has(key)) continue; const cell = sheet.cells.get(key)!; list.push({ id: sheet.id * 2 ** 35 + key, text: formatValue(cell.v, wb.styles[cell.s]?.numFmt ?? 'General', wb.date1904).text }); }
        }
        pieces = { at, list };
      }
      return pieces.list;
    }
    let was: { sheet: Sheet; r: number; c: number } | undefined, now: Hit | undefined;
    function mark(hits: Hit[], current: number, reveal?: boolean): void {
      if (hits.length) was ??= { sheet: grid.sheet, ...grid.active };
      grid.found = new Map(); for (const h of hits) grid.found.set(h.id, (grid.found.get(h.id) ?? 0) + 1);
      now = hits[current]; grid.foundNow = now?.id ?? -1;
      if (now && reveal) { const at = cellOf(now.id); if (at.sheet) { grid.show(at.sheet); grid.reveal(at); } }
      grid.again();
    }
    function replace(edits: (Hit & { text: string })[]): number {
      const by = new Map<number, (Hit & { text: string })[]>();
      for (const e of edits) by.set(e.id, [...(by.get(e.id) ?? []), e]);
      const words = new Map(texts().map((p) => [p.id, p.text])), list = new Map<Sheet, { r: number; c: number; input?: string; value?: string }[]>();
      let done = 0, left = 0, round = 0;
      for (const [id, all] of by) {
        const { sheet, r, c } = cellOf(id), cell = sheet?.cells.get(keyOf(r, c));
        if (!sheet || !cell) continue;
        // What a formula works out is not written anywhere, so it cannot be replaced.
        if (cell.f !== undefined || cell.v instanceof CellError) { left += all.length; continue; }
        let text: string | undefined = words.get(id)!;
        if (typeof cell.v === 'string') for (const e of [...all].sort((x, y) => y.from - x.from)) text = text.slice(0, e.from) + e.text + text.slice(e.to);
        else text = replaced(wb, sheet, r, c, text, all);
        if (text === undefined) { round += all.length; continue; }
        // Words stay words, so that "007" does not become 7.
        list.set(sheet, [...(list.get(sheet) ?? []), typeof cell.v === 'string' ? { r, c, value: text } : { r, c, input: text }]);
        done += all.length;
      }
      if (!grid.attempt(() => editor.setCellsIn([...list]))) return 0;
      const why = [
        left && tp(left === 1 ? '1 place is worked out by a formula and was left as it is.' : `${left} places are worked out by formulas and were left as they are.`, `有 ${left} 個位係公式計出嚟，冇改到。`),
        round && tp(round === 1 ? '1 place shows a number in another way than it is kept, rounded for example, and was left as it is.' : `${round} places show a number in another way than it is kept, rounded for example, and were left as they are.`, `有 ${round} 個位顯示嘅數同入面儲嘅唔同，例如四捨五入咗，冇改到。`),
      ].filter(Boolean);
      if (why.length) say(why.join(' '));
      return done;
    }

    // ---- Facts below ----
    let facts: string[] | undefined, added: string[] | undefined;
    /** The sum, average and count of what is chosen. Nothing for one cell. */
    function sums(): string[] {
      const out: string[] = [], { sheet } = grid, g = grid.filled, looks = new Set<string>();
      if (g.r1 === g.r2 && g.c1 === g.c2) return out;
      let sum = 0, numbers = 0, full = 0, like = 0;
      const take = (r: number, c: number) => { const cell = sheet.cells.get(keyOf(r, c)); if (!cell || cell.v === null || cell.v === '' || sheet.rows.get(r)?.hidden || sheet.cols.get(c)?.hidden) return; full++; if (typeof cell.v === 'number') { looks.add(wb.styles[cell.s]?.numFmt ?? 'General'); numbers++; sum += cell.v; } else if (typeof cell.v === 'string' && numberlike(cell.v)) like++; };
      if ((g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1) > sheet.cells.size) { for (const key of sheet.cells.keys()) { const r = Math.floor(key / MAX_COLS), c = key % MAX_COLS; if (r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2) take(r, c); } }
      else for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) take(r, c);
      if (numbers) {
        // An average may go on for ever; eleven digits of it are as many as a plain cell shows.
        const exact = Number((sum / numbers).toPrecision(15)), average = String(exact).replace(/\D/g, '').length > 13 ? Number(exact.toPrecision(11)) : exact;
        out.push(`${tp('Sum', '總和')}: ${madeOf(Number(sum.toPrecision(15)), looks, csv)}`, `${tp('Average', '平均')}: ${madeOf(average, looks, csv)}`);
      }
      if (full) out.push(`${tp('Count', '數量')}: ${full.toLocaleString('en-CA')}`);
      if (like) out.push(tp(like === 1 ? '1 cell looks like a number but holds words, so it is not added up' : `${like.toLocaleString('en-CA')} cells look like numbers but hold words, so they are not added up`, `有 ${like.toLocaleString('en-CA')} 格似數字但係當文字，所以冇計落去`));
      return out;
    }
    function said(): string[] {
      const out: string[] = [], { sheet } = grid, f = sheet.filter?.range ?? (side === 'sort' ? sorts?.range : undefined);
      if (f) { const [seen, all] = rowsSeen(grid, f); out.push(tp(`${seen} of ${all} rows shown`, `${all} 列入面顯示緊 ${seen} 列`)); }
      out.push(...(added ??= sums()));
      const stale = staleCells(wb, wb.sheets.indexOf(sheet)).length;
      if (stale) out.push(tp(stale === 1 ? '1 value may be out of date' : `${stale} values may be out of date`, `有 ${stale} 個數值可能過咗時`));
      if (ods && sheet.filter) out.push(tp('An OpenDocument file keeps which rows are hidden, not the filter', 'OpenDocument 檔案會記住邊啲列收埋咗，但唔會記住個篩選'));
      if (csv) out.push(tp('CSV keeps what the cells say, not formulas or looks', 'CSV 淨係留低格仔嘅字，唔留公式同樣式'));
      return out;
    }

    tabs();
    funnels();
    /** The file as it was last written, and how the workbook stood then. */
    let kept: { at: string; bytes?: Uint8Array; later?: Promise<Uint8Array> } | undefined;
    const stand = () => { const p = grid.pending; return `${grid.revision}|${p ? `${p.sheet.id}|${p.r}|${p.c}|${p.text}` : ''}`; };
    const asTyped = <T,>(write: () => T): T => { const p = grid.pending; return p ? editor.pending(p.sheet, p.r, p.c, p.text, write) : write(); };
    return {
      desk: {
        quick: ['bold', 'money', 'sort', 'row-below', 'chart'],
        menu: () => ({
          groups: grid.on === 'chart' ? ['chart'] : grid.on === 'rows' ? ['clip', 'rows', 'row-size', 'look'] : grid.on === 'cols' ? ['clip', 'columns', 'column-size', 'number', 'order', 'look'] : ['clip', 'rows', 'columns', 'number', 'order', 'look', 'align', 'fill', 'things'],
          names: {
            rows: [tp('Rows and columns', '列同欄'), 'table_rows'], columns: [tp('Rows and columns', '列同欄'), 'table_rows'], number: [tp('Number look', '數字樣式'), 'numbers'], order: [tp('Sort and filter', '排序同篩選'), 'filter_alt'], fill: [tp('Copy on', '延續'), 'arrow_downward'],
            total: [tp('Data', '資料'), 'filter_alt'], hold: [tp('View', '檢視'), 'visibility'], decimals: [tp('Number look', '數字樣式'), 'numbers'],
          },
        }),
        keys: () => [['Ctrl+Z', tp('Undo', '復原')], ['Ctrl+Y, Ctrl+Shift+Z', tp('Redo', '重做')], ['F2', tp('Type in the cell, or move in what is typed', '喺格仔入面打字，或者喺啲字入面移動')], ['Enter, Tab', tp('Keep it and go down, or to the right', '確定，再去下一格或者右邊')], ['Alt+Enter', tp('A new line in the cell', '格仔入面開新行')], ['Ctrl+Enter', tp('Put it into every chosen cell', '放入所有揀咗嘅格仔')], ['F4', tp('Hold a place in a formula with $', '用 $ 定住公式入面嘅位')],
          ['Shift+← → ↑ ↓', tp('Choose more cells', '揀多啲格仔')], ['Ctrl+← → ↑ ↓', tp('To the end of the filled cells', '去到有嘢嘅格仔盡頭')], ['Ctrl+Space, Shift+Space', tp('The whole column, the whole row', '成欄，成列')], ['Ctrl+A', tp('Every cell', '所有格仔')], ['Ctrl+Home, Ctrl+End', tp('The first and the last cell', '第一格同最後一格')], ['Ctrl+PageUp, Ctrl+PageDown', tp('The sheet before and after', '上一張同下一張工作表')],
          ['Delete', tp('Empty the cells', '清空啲格仔')], ['Ctrl+;', tp('Today’s date', '今日日期')], ['Shift+F10', tp('The menu of the cells', '格仔嘅選單')], ['Esc, Tab', tp('Leave the cells', '離開啲格仔')]],
        side: () => {
          funnels();
          const chart = side === 'chart' ? grid.cards.chart : undefined;
          // The sheet was changed under it: the block is looked for anew.
          if (side === 'sort' && sorts && (sorts.range.c1 > grid.active.c || sorts.range.c2 < grid.active.c) && grid.sheet.filter?.range !== sorts.range && !grid.el.parentElement) sorts = sorting(grid);
          if (side === 'sort' && sorts && !o.readOnly) return { label: tp('Sort and filter', '排序同篩選'), body: sortPanel(grid, sorts, look), close };
          if (chart) return { label: tp('Chart', '圖表'), body: chartPanel(grid, chart, look), close };
          return undefined;
        },
        zoom: { least: 60, most: 160, set: (p) => { grid.place.zoom = p / 100; grid.again(); } },
        looked: () => looked,
        brief: () => (added ??= sums()),
      },
      // Words that are typed but not finished are in every copy of the file, so there is nothing to take in first.
      settle: () => {},
      written: (run) => grid.written(run),
      hold: () => grid.hold(),
      bytes: () => (kept?.at === stand() && kept.bytes) || (kept = { at: stand(), bytes: asTyped(() => save(wb, wb.format, 0)) }).bytes!,
      later: () => {
        const at = stand();
        if (kept?.at !== at) {
          const mine: typeof kept = (kept = { at });
          mine.later = asTyped(() => saveBeside(wb)).then((bytes) => (mine.bytes = bytes), (e) => { if (kept === mine) kept = undefined; throw e; });
        }
        return kept.bytes ? Promise.resolve(kept.bytes) : kept.later!;
      },
      tasks: () => (o.readOnly ? [] : [{ id: 'cells', label: tp('Cells', '格仔'), icon: 'edit' }, { id: 'numbers', label: tp('Numbers', '數字格式'), icon: 'numbers' }, { id: 'data', label: tp('Data', '資料'), icon: 'filter_alt' }, { id: 'insert', label: tp('Insert', '加入'), icon: 'add' }]),
      actions,
      undo: () => grid.undo(), redo: () => grid.redo(),
      history: () => ({ undo: editor.canUndo || !!grid.pending, redo: editor.canRedo }),
      facts: () => (facts ??= said()),
      outline: () => [],
      kept: (): Kept[] => keptParts(wb).map((k) => ({ label: k.label, text: k.sheet ? `${k.sheet.name}${k.count > 1 ? ` × ${k.count}` : ''}` : k.count > 1 ? `× ${k.count}` : tp('In the file', '喺個檔案入面'), count: k.count, show: () => { if (k.sheet) { grid.show(k.sheet); grid.focus(); } } })),
      notes: [], coloured: false,
      count: () => [[tp('Cells with something in them', '有嘢嘅格仔'), wb.sheets.reduce((n, s) => n + s.cells.size, 0)]],
      find: { pieces: texts, mark, replace, where: () => { const at = now && cellOf(now.id); return at && at.sheet === grid.sheet ? grid.rectOf(at.r, at.c) : undefined; }, leave: (hit) => { const at = hit && cellOf(hit.id), stayed = !was || (was.sheet === grid.sheet || at?.sheet === grid.sheet) && was.r === grid.active.r && was.c === grid.active.c; was = undefined; if (at?.sheet && stayed) { grid.show(at.sheet); grid.select({ r: at.r, c: at.c }); } grid.focus(); } },
      printable: () => paper(grid, say),
      destroy: () => grid.destroy(),
    };
  },
};
/** A new file: one sheet with nothing in it. */
export const emptyWorkbook = (): Uint8Array => save(createWorkbook(), 'xlsx', 0);
