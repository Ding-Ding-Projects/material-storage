// A sheet on paper: its filled cells as a table, with the charts below. Lines that are out of sight stay out of it.
import { tp } from '../../../i18n';
import { CellError, colName, extent, keyOf, overlaps } from '../model';
import { formatValue } from '../format';
import type { Grid } from './grid';
import { joined } from './place';
import { picture } from './picture';

/** The most cells put on paper at once. */
const MOST = 200_000;
export function paper(grid: Grid, say: (m: string) => void): HTMLElement {
  const { sheet, editor } = grid, wb = editor.workbook, used = extent(sheet), g = grid.range, many = (g.r1 !== g.r2 || g.c1 !== g.c2) && !joined(sheet, g.r1, g.c1);
  const box = document.createElement('div'); box.className = 'dx-page sx-paper';
  const head = document.createElement('h1'); head.textContent = sheet.name; box.append(head);
  // What is chosen is printed when it is a block; otherwise the whole sheet.
  const r1 = many ? g.r1 : 0, c1 = many ? g.c1 : 0, r2 = many ? Math.min(g.r2, used.r) : used.r, c2 = many ? Math.min(g.c2, used.c) : used.c;
  const cols = Array.from({ length: Math.max(0, c2 - c1 + 1) }, (_, i) => c1 + i).filter((c) => !sheet.cols.get(c)?.hidden), rows: number[] = [];
  for (let r = r1; r <= r2; r++) if (!sheet.rows.get(r)?.hidden) rows.push(r);
  const most = Math.max(1, Math.floor(MOST / Math.max(1, cols.length)));
  if (rows.length > most) { say(tp(`Only the first ${most.toLocaleString('en-CA')} rows are printed. Choose the cells you need to print others.`, `淨係印頭 ${most.toLocaleString('en-CA')} 列。想印其他，請先揀嗰啲格仔。`)); rows.length = most; }
  const table = document.createElement('table'), sizes = document.createElement('colgroup'), body = document.createElement('tbody'), top = document.createElement('thead');
  for (const c of cols) { const s = document.createElement('col'); s.style.width = `${sheet.cols.get(c)?.size ?? 87}px`; sizes.append(s); }
  const held = sheet.frozen.rows;
  for (const r of rows) {
    const line = document.createElement('tr');
    for (const c of cols) {
      const m = joined(sheet, r, c), first = m && rows.find((x) => x >= m.r1) === r && cols.find((x) => x >= m.c1) === c;
      if (m && !first) continue;
      const cell = sheet.cells.get(keyOf(m?.r1 ?? r, m?.c1 ?? c)), style = wb.styles[cell?.s ?? 0] ?? wb.styles[0], d = document.createElement(r < held ? 'th' : 'td'), v = cell?.v ?? null, shown = cell ? formatValue(v, style.numFmt, wb.date1904) : { text: '', color: undefined };
      if (m) { d.rowSpan = rows.filter((x) => x >= m.r1 && x <= m.r2).length; d.colSpan = cols.filter((x) => x >= m.c1 && x <= m.c2).length; }
      d.textContent = grid.formulas && cell?.f !== undefined ? `=${cell.f}` : shown.text;
      d.style.textAlign = style.align ?? (typeof v === 'number' ? 'right' : typeof v === 'boolean' || v instanceof CellError ? 'center' : 'left');
      if (style.fontName) d.style.fontFamily = JSON.stringify(style.fontName);
      if (style.fontSize) d.style.fontSize = `${style.fontSize}pt`;
      d.style.fontWeight = style.bold ? '700' : '400';
      if (style.italic) d.style.fontStyle = 'italic';
      if (style.underline) d.style.textDecoration = 'underline';
      if (style.fill) d.style.background = style.fill;
      if (shown.color ?? style.color) d.style.color = (shown.color ?? style.color)!;
      line.append(d);
    }
    (r < held ? top : body).append(line);
  }
  table.append(sizes, top, body); table.setAttribute('aria-label', `${sheet.name} ${colName(c1)}${r1 + 1}`); box.append(table);
  for (const c of wb.charts) if (c.sheet === sheet.id && (!many || overlaps({ r1: c.at.r, c1: c.at.c, r2: c.at.r, c2: c.at.c }, g))) { const f = document.createElement('figure'), t = document.createElement('figcaption'); t.textContent = c.title; f.append(t, picture(wb, c, 640, 320)); box.append(f); }
  return box;
}
