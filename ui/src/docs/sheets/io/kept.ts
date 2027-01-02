// What a workbook holds that this editor cannot change: looked for in the file as it was opened, so that a person is
// told what is kept. Nothing here is rewritten.
import { strFromU8 } from 'fflate';
import { tp } from '../../../i18n';
import { Sheet, Workbook } from '../model';
import { relations } from './package';

export interface KeptPart { label: string; count: number; sheet?: Sheet }
type Name = () => string;
const NAMES: Record<string, Name> = {
  comments: () => tp('Comments', '註解'), pictures: () => tp('Pictures', '圖片'), shapes: () => tp('Shapes and text boxes', '圖形同文字方塊'), charts: () => tp('Charts shown but not editable', '睇到但改唔到嘅圖表'),
  pivots: () => tp('Pivot tables', '樞紐分析表'), colours: () => tp('Colours that follow the value', '跟數值變嘅顏色'), allowed: () => tp('Allowed values', '准填嘅值'), links: () => tp('Links', '連結'), sparks: () => tp('Small charts in cells', '格仔入面嘅細圖'),
  controls: () => tp('Buttons and controls', '按鈕同控制項'), outside: () => tp('Links to other workbooks', '連去其他活頁簿'), slicers: () => tp('Slicers', '篩選器按鈕'),
};
const counted = new WeakMap<Workbook, { name: string; count: number; sheet?: number }[]>();
const times = (text: string, tag: string) => { let n = 0; for (const _ of text.matchAll(new RegExp(`<(?:[\\w.-]+:)?(?:${tag})(?=[\\s>/])`, 'g'))) n++; return n; };

function look(wb: Workbook): { name: string; count: number; sheet?: number }[] {
  const files = wb.source?.files, out: { name: string; count: number; sheet?: number }[] = [];
  if (!files) return out;
  const read = (name: string) => (files[name] ? strFromU8(files[name]) : ''), add = (name: string, count: number, sheet?: number) => { if (count) out.push({ name, count, sheet }); };
  if (wb.format === 'ods') {
    const text = read('content.xml');
    add('comments', times(text, 'annotation')); add('pictures', times(text, 'image')); add('shapes', times(text, 'custom-shape|text-box|rect|ellipse|line|polygon'));
    add('colours', times(text, 'conditional-format')); add('allowed', times(text, 'content-validation')); add('links', times(text, 'text:a|a')); add('pivots', times(text, 'data-pilot-table')); add('controls', times(text, 'control'));
    return out;
  }
  for (const sheet of wb.sheets) {
    if (!sheet.part) continue;
    const text = read(sheet.part), rels = relations(files, sheet.part).filter((r) => !r.external);
    add('colours', times(text, 'conditionalFormatting'), sheet.id); add('allowed', times(text, 'dataValidation'), sheet.id); add('links', times(text, 'hyperlink'), sheet.id); add('sparks', times(text, 'sparkline'), sheet.id);
    for (const r of rels) {
      if (r.type === 'comments') add('comments', times(read(r.target), 'comment'), sheet.id);
      else if (r.type === 'pivotTable') add('pivots', 1, sheet.id);
      else if (r.type === 'slicer') add('slicers', 1, sheet.id);
      else if (r.type === 'ctrlProp' || r.type === 'control') add('controls', 1, sheet.id);
      else if (r.type === 'drawing') { const d = read(r.target); add('pictures', times(d, 'pic'), sheet.id); add('shapes', times(d, 'sp|cxnSp'), sheet.id); }
    }
  }
  add('outside', Object.keys(files).filter((f) => /^xl\/externalLinks\/[^/]+\.xml$/.test(f)).length);
  return out;
}
export function keptParts(wb: Workbook): KeptPart[] {
  let list = counted.get(wb);
  if (!list) counted.set(wb, (list = look(wb)));
  const charts = new Map<number, number>();
  for (const c of wb.charts) if (c.fixed) charts.set(c.sheet, (charts.get(c.sheet) ?? 0) + 1);
  const sheet = (id: number | undefined) => wb.sheets.find((s) => s.id === id);
  return [...[...charts].map(([id, count]) => ({ name: 'charts', count, sheet: id })), ...list].filter((x) => x.sheet === undefined || sheet(x.sheet)).map((x) => ({ label: NAMES[x.name](), count: x.count, sheet: sheet(x.sheet) }));
}
