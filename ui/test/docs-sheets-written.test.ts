// A text file holds only what its cells say. So what is typed is what is shown and what is saved, whatever the cell held
// before, and what is added up below the sheet is never rounded to the look of the first cell. Every file is made up.
import { afterEach, describe, expect, it } from 'vitest';
import { sheetEngine } from '../src/docs/sheet-engine';
import type { Editing } from '../src/docs/engine';
import { View } from '../src/docs/frame';
import type { Session } from '../src/docs/session';
import { Editor, createWorkbook, keyOf, open, save, type Workbook } from '../src/docs/sheets';
import { editable } from '../src/docs/sheets/cell-text';
import { madeOf } from '../src/docs/sheets/written';
import { desk } from './docs-sheets-desk';

const bytes = (text: string) => new TextEncoder().encode(text);
const back = (wb: Workbook) => new TextDecoder().decode(save(wb));
/** What one cell shows and what its file gets after each of these was typed over the one before. */
const typed = (was: string, ...inputs: string[]) => {
  const wb = open(bytes(`${/,/.test(was) ? `"${was}"` : was}\n`), 'a.csv'), sheet = wb.sheets[0], editor = new Editor(wb);
  return inputs.map((x) => { editor.setInput(sheet, 0, 0, x); return [editor.text(sheet, 0, 0), back(wb).replace(/\n$/, '').replace(/^"(.*)"$/, '$1')]; });
};
const same = (...texts: string[]) => texts.map((x) => [x, x]);

let host: HTMLElement | undefined, made: { destroy(): void }[] = [];
afterEach(() => { for (const d of made) d.destroy(); made = []; document.body.replaceChildren(); });
function screen(file: Uint8Array, name: string) {
  host = document.createElement('div'); document.body.append(host);
  const d: Editing = sheetEngine.open(file, name, host, { readOnly: false, onChange: () => {}, ask: { text: async () => null, picture: async () => null, say: () => {} } });
  made.push(d);
  const where = host.querySelector<HTMLInputElement>('.sx-name')!;
  return { d, go: (ref: string) => { where.focus(); where.value = ref; where.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); }, facts: () => d.facts().join(' | ') };
}

describe('typing over a number of a text file', () => {
  it('shows and saves a date, a time or an amount as it was typed, whatever stood there', () => {
    for (const was of ['$5', '1,234', '5%', '12.50', 'HK$5.00', '7', 'soil', '2026-01-01'])
      expect(typed(was, '2026-01-05', '12:30', '$12.50', '2.5%', '1,234.567', '42', '12.50', '6')).toEqual(same('2026-01-05', '12:30', '$12.50', '2.5%', '1,234.567', '42', '12.50', '6'));
  });
  it('keeps every digit, also when the marks are typed in a way that is put right', () => {
    expect(typed('$5', '$ 12.505', '12.345 %', '($5.255)', '＄７.25', '+5.50', '$-3.125')).toEqual(same('$12.505', '12.345%', '-$5.255', '$7.25', '5.50', '-$3.125'));
  });
  it('keeps the seconds and the nought of a time, and parts of a second as the words they are', () => {
    expect(typed('$5', '2026-01-05 12:30:15', '09:30', '09:30:05', '9:30', '2026-01-05 08:05', '12:30:15.5')).toEqual(same('2026-01-05 12:30:15', '09:30', '09:30:05', '9:30', '2026-01-05 08:05', '12:30:15.5'));
  });
  it('works after the cell was emptied, and a formula does not take the look on either', () => {
    const wb = open(bytes('$5,5%,$7\n'), 'a.csv'), sheet = wb.sheets[0], editor = new Editor(wb);
    editor.clear(sheet, { r1: 0, c1: 0, r2: 0, c2: 1 });
    expect([sheet.cells.size, back(wb)]).toEqual([1, ',,$7\n']);
    editor.undo(); expect(back(wb)).toBe('$5,5%,$7\n'); editor.redo();
    editor.setInput(sheet, 0, 0, '2026-01-05'); editor.setInput(sheet, 0, 1, '0.125'); editor.setInput(sheet, 0, 2, '=B1*2');
    expect([0, 1, 2].map((c) => editor.text(sheet, 0, c))).toEqual(['2026-01-05', '0.125', '0.25']);
    expect(back(wb)).toBe('2026-01-05,0.125,0.25\n');
  });
  it('gives the signs to be edited, so that changing one digit does not lose them', () => {
    const wb = open(bytes('$5,"1,234",5%,HK$1.50,-$2.00\n'), 'a.csv'), sheet = wb.sheets[0];
    expect([0, 1, 2, 3, 4].map((c) => editable(wb, sheet, 0, c))).toEqual(['$5', '1,234', '5%', 'HK$1.50', '-$2.00']);
  });
  it('leaves the looks of a workbook alone', () => {
    const wb = createWorkbook('xlsx'), sheet = wb.sheets[0], editor = new Editor(wb);
    editor.setInput(sheet, 0, 0, '$5'); editor.setInput(sheet, 0, 0, '12.50'); expect(editor.text(sheet, 0, 0)).toBe('$13');
    editor.setInput(sheet, 1, 0, '5%'); editor.setInput(sheet, 1, 0, '20'); expect(editor.text(sheet, 1, 0)).toBe('20%');
    editor.clear(sheet, { r1: 0, c1: 0, r2: 1, c2: 0 }); editor.setInput(sheet, 0, 0, '7'); expect(editor.text(sheet, 0, 0)).toBe('$7');
  });
});

describe('numbers of a text file that are put in without typing', () => {
  const rows = (wb: Workbook) => { const e = new Editor(wb), s = wb.sheets[0]; return [0, 1, 2, 3].map((r) => e.text(s, r, 0)); };
  it('counted on from two cells are shown as they are saved', () => {
    for (const [a, b, c, d] of [['$5', '$7.50', '$10', '$12.50'], ['$1', '$1.25', '$1.50', '$1.75'], ['1%', '1.5%', '2%', '2.5%'], ['1.5', '2.25', '3', '3.75'], ['1.50', '2.25', '3.00', '3.75'], ['10:00', '10:30', '11:00', '11:30']]) {
      const wb = open(bytes(`${a}\n${b}\n`), 'a.csv'), sheet = wb.sheets[0], editor = new Editor(wb);
      // Times of a text file are words until they are typed.
      if (a.includes(':')) [a, b].forEach((x, r) => editor.setInput(sheet, r, 0, x));
      editor.fill(sheet, { r1: 0, c1: 0, r2: 1, c2: 0 }, { r1: 0, c1: 0, r2: 3, c2: 0 });
      expect(rows(wb)).toEqual([a, b, c, d]); expect(back(wb)).toBe(`${a}\n${b}\n${c}\n${d}\n`);
    }
  });
  it('pasted as values stay the date or the amount they were', () => {
    const wb = open(bytes('$5.25\nx\n\n\n'), 'a.csv'), place = document.createElement('div'); document.body.append(place);
    const d = desk(place, wb), put: Record<string, string> = {}; made.push(d);
    d.editor.setInput(d.sheet, 1, 0, '2026-01-05');
    const clip = (kind: string) => { const e = new Event(kind, { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown }; e.clipboardData = { getData: (t: string) => put[t] ?? '', setData: (t: string, v: string) => { put[t] = v; }, clearData: () => {} }; d.pen.dispatchEvent(e); };
    d.select({ r1: 0, c1: 0, r2: 1, c2: 0 }); clip('copy');
    d.select({ r1: 2, c1: 0, r2: 2, c2: 0 }); d.grid.paste(undefined, true);
    expect(rows(wb)).toEqual(['$5.25', '2026-01-05', '$5.25', '2026-01-05']);
  });
});

describe('the sum and the average below the sheet', () => {
  it('have every decimal they need in a text file', () => {
    const { go, facts } = screen(bytes('a,b,c,d,e\n$5,"1,000",5%,$5.00,$1\n$5.25,2.5,2.5%,5%,$1\n,,,,$2\n'), 'Mixed.csv');
    go('A2:A3'); expect(facts()).toMatch(/Sum: \$10\.25 \| Average: \$5\.125 \|/);
    go('B2:B3'); expect(facts()).toMatch(/Sum: 1,002\.5 \| Average: 501\.25 \|/);
    go('C2:C3'); expect(facts()).toMatch(/Sum: 7\.5% \| Average: 3\.75% \|/);
    go('D2:D3'); expect(facts()).toMatch(/Sum: 5\.05 \| Average: 2\.525 \|/);
    go('E2:E4'); expect(facts()).toMatch(/Sum: \$4 \| Average: \$1\.3333333333 \|/);
    go('E2:E3'); expect(facts()).toMatch(/Sum: \$2 \| Average: \$1 \|/);
  });
  it('follow the one look of a workbook, and are not rounded to the first of several', () => {
    const looks = (...x: string[]) => new Set(x);
    expect(madeOf(5.125, looks('$#,##0.00'), false)).toBe('$5.13');
    expect(madeOf(1002.5, looks('#,##0', 'General'), false)).toBe('1,002.5');
    expect(madeOf(10.25, looks('$#,##0', '$#,##0.00'), false)).toBe('$10.25');
    expect(madeOf(10.5, looks('_-"$"* #,##0_-;-"$"* #,##0_-', '$0.00;[Red]-$0.00', '[$$-409]#,##0'), false)).toBe('$10.50');
    expect(madeOf(8, looks('"€"#,##0.00', '$#,##0.00'), false)).toBe('8');
    expect(madeOf(46028, looks('yyyy-mm-dd', 'General'), false)).toBe('46028');
  });
  it('are given to a phone alone, and only when there is something to add up', () => {
    const { d, go } = screen(bytes('$5\n$5.25\n'), 'Mixed.csv');
    go('A1'); expect(d.desk!.brief()).toEqual([]);
    go('A1:A2'); expect(d.desk!.brief()).toEqual(['Sum: $10.25', 'Average: $5.125', 'Count: 2']);
    const was = globalThis.matchMedia, v = new View({ phase: 'ready', name: 'Mixed.csv', parent: 'root', edits: 0, doc: d, sheet: host!, readOnly: false } as unknown as Session);
    const foot = () => [...v.el.querySelectorAll('.dx-foot')].map((f) => [...f.querySelectorAll('span')].map((x) => x.textContent).join(' | '));
    globalThis.matchMedia = ((q: string) => ({ matches: /max-width/.test(q), addEventListener: () => {} })) as unknown as typeof matchMedia;
    try {
      document.body.append(v.el); v.draw(); expect(foot()).toEqual(['Sum: $10.25 | Average: $5.125 | Count: 2']);
      go('A1'); v.draw(); expect(foot()).toEqual([]);
    } finally { globalThis.matchMedia = was; }
  });
});
