// Faults that showed when the sheet editor was used like any other: moving formulas onto themselves, sorting what is
// filtered, held rows, large workbooks, replacing in numbers, joining, low rows and wide digits. Every file is made up.
import { afterEach, describe, expect, it } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { emptyWorkbook, sheetEngine } from '../src/docs/sheet-engine';
import { CellError, Editor, MAX_COLS, createWorkbook, keyOf, open, parseInput, save, saveBeside, type Cell, type Range, type Sheet, type Workbook } from '../src/docs/sheets';
import { editable } from '../src/docs/sheets/cell-text';
import { letters } from '../src/docs/sheets/screen/grid';
import { newFinder, search } from '../src/docs/find';
import type { Editing } from '../src/docs/engine';
import { desk } from './docs-sheets-desk';

const b = (s: string) => new TextEncoder().encode(s);
const zip = (parts: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, b(v)])));
const part = (bytes: Uint8Array, name: string) => { const x = unzipSync(bytes)[name]; return x && new TextDecoder().decode(x); };
const range = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const book = (rows: (string | number | null)[][], format: 'xlsx' | 'ods' = 'xlsx'): Workbook => {
  const wb = createWorkbook(format), editor = new Editor(wb);
  editor.setCells(wb.sheets[0], rows.flatMap((line, r) => line.flatMap((v, c) => (v === null ? [] : [typeof v === 'string' ? { r, c, input: v } : { r, c, value: v }]))));
  return wb;
};
const values = (sheet: Sheet) => [...sheet.cells].filter(([, c]) => c.v !== null || c.f !== undefined).sort((x, y) => x[0] - y[0]).map(([k, c]) => [k, c.f, c.v instanceof CellError ? c.v.code : c.v]);

const said: string[] = [];
let made: Editing[] = [];
afterEach(() => { for (const d of made) d.destroy(); made = []; said.length = 0; document.body.replaceChildren(); });
/** The editor on the page, as a person has it. */
function screen(bytes: Uint8Array = emptyWorkbook(), name = 'n.xlsx') {
  const host = document.createElement('div'); document.body.append(host);
  const d = sheetEngine.open(bytes, name, host, { readOnly: false, onChange: () => {}, ask: { text: async () => null, picture: async () => null, say: (m) => { said.push(m); } } });
  made.push(d);
  const pen = host.querySelector<HTMLTextAreaElement>('.sx-pen')!, where = host.querySelector<HTMLInputElement>('.sx-name')!, scroll = host.querySelector<HTMLElement>('.sx-scroll')!;
  const key = (k: string, more: KeyboardEventInit = {}, at: Element = pen) => at.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...more }));
  const go = (ref: string) => { where.focus(); where.value = ref; key('Enter', {}, where); pen.focus(); };
  const enter = (ref: string, text: string) => { go(ref); pen.value = text; pen.dispatchEvent(new InputEvent('input', { bubbles: true })); key('Enter'); };
  const act = (id: string) => d.actions().find((x) => x.id === id)!.run(undefined);
  const clip = (kind: 'copy' | 'cut' | 'paste', put: Record<string, string> = {}) => { const e = new Event(kind, { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown }; e.clipboardData = { getData: (t: string) => put[t] ?? '', setData: (t: string, v: string) => { put[t] = v; }, clearData: () => {} }; pen.dispatchEvent(e); return put; };
  const sheet = () => open(new Uint8Array(d.bytes()), name).sheets[0];
  return { d, host, scroll, key, go, enter, act, clip, sheet, cell: (r: number, c: number) => sheet().cells.get(keyOf(r, c)), shown: (ref: string) => host.querySelector(`[data-cell="${ref}"]`)?.textContent ?? '' };
}

describe('formulas that are cut and pasted over the place they came from', () => {
  // Each sum needs the one below it, so the order has to be worked out from what reads what.
  const upward = () => book([...Array.from({ length: 12 }, (_, i) => [`Step ${i}`, `=B${i + 2}+1`, `=SUM(B${i + 1}:B13)`]), ['End', 1, '=COUNT(B1:B13)']]);

  it('one row up and one row down they give what a fresh reading gives, and go back', () => {
    for (const by of [-1, 1]) {
      const wb = upward(), sheet = wb.sheets[0], editor = new Editor(wb), before = values(sheet);
      let told = 0;
      editor.subscribe(() => { told++; });
      editor.paste(editor.copy(sheet, range(4, 0, 6, 2), true), sheet, { r: 4 + by, c: 0 });
      expect([sheet.cells.get(keyOf(4 + by, 0))!.v, told]).toEqual(['Step 4', 1]);
      // Going down, the last one reads its own place now: a circle, which a file holds without a value.
      expect(values(sheet).map(([k, f, v]) => [k, f, v === '#CIRC!' ? null : v])).toEqual(values(open(save(wb), 'a.xlsx').sheets[0]));
      expect(values(sheet).some((x) => x[2] === '#CIRC!')).toBe(by > 0);
      editor.undo(); expect(values(sheet)).toEqual(before);
      editor.redo(); editor.undo(); expect(values(sheet)).toEqual(before);
    }
  });

  it('in very many made-up sheets, wherever they go', () => {
    let seed = 7;
    const any = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let turn = 0; turn < 150; turn++) {
      const ref = () => `${'ABCD'[any(4)]}${any(12) + 1}`;
      const wb = book(Array.from({ length: 12 }, () => Array.from({ length: 4 }, () => [any(50), `=${ref()}+1`, `=SUM(${ref()}:${ref()})`, `=IF(${ref()}>3,${ref()},0)`][any(4)])));
      const sheet = wb.sheets[0], editor = new Editor(wb), before = values(sheet), r = any(8) + 1, c = any(2), area = range(r, c, r + any(4), c + any(3));
      editor.paste(editor.copy(sheet, area, true), sheet, { r: r + any(3) - 1, c: Math.max(0, c + any(3) - 1) });
      const now = values(sheet);
      // Read from nothing, every formula says the same.
      const fresh = new Editor(wb); fresh.setCells(sheet, [...sheet.cells].filter(([, x]) => x.f !== undefined).map(([k, x]) => ({ r: Math.floor(k / MAX_COLS), c: k % MAX_COLS, formula: x.f })));
      expect(values(sheet), `turn ${turn}`).toEqual(now);
      editor.undo(); expect(values(sheet), `turn ${turn}, back`).toEqual(before);
    }
  });

  it('a change is always shown, even when working out the sums goes wrong', () => {
    const wb = upward(), sheet = wb.sheets[0], editor = new Editor(wb), engine = (editor as unknown as { engine: { recalc: (...a: unknown[]) => unknown } }).engine, real = engine.recalc.bind(engine);
    let told = 0, times = 0;
    editor.subscribe(() => { told++; });
    engine.recalc = (...a) => { if (!times++) throw new TypeError('no such place'); return real(...a); };
    editor.setCells(sheet, [{ r: 12, c: 1, value: 5 }]);
    expect([told, sheet.cells.get(keyOf(0, 1))!.v]).toEqual([1, 17]);
  });
});

describe('sorting rows of which some are out of sight', () => {
  const veg = () => book([['Name', 'Place', 'Kilos'], ['Mint', 'North', 3], ['Basil', 'South', 1], ['Choi sum', 'North', 2], ['Radish', 'South', 9], ['Ginger', 'North', 1]]);
  const seen = (sheet: Sheet) => [1, 2, 3, 4, 5].filter((r) => !sheet.rows.get(r)?.hidden).map((r) => sheet.cells.get(keyOf(r, 0))!.v);
  it('keeps a filter on the rows it is about', () => {
    const wb = veg(), sheet = wb.sheets[0], editor = new Editor(wb);
    editor.filter(sheet, range(0, 0, 5, 2), 1, ['North']);
    expect(seen(sheet)).toEqual(['Mint', 'Choi sum', 'Ginger']);
    editor.sort(sheet, range(0, 0, 5, 2), [{ col: 2 }], { header: true });
    expect(seen(sheet)).toEqual(['Ginger', 'Choi sum', 'Mint']);
    expect(seen(open(save(wb), 'a.xlsx').sheets[0])).toEqual(['Ginger', 'Choi sum', 'Mint']);
    editor.undo(); expect(seen(sheet)).toEqual(['Mint', 'Choi sum', 'Ginger']);
  });
  it('tests the rows again when only the column of the filter was sorted, and not when that stayed', () => {
    const wb = veg(), sheet = wb.sheets[0], editor = new Editor(wb);
    editor.filter(sheet, range(0, 0, 5, 2), 1, ['North']);
    editor.sort(sheet, range(1, 2, 5, 2), [{ col: 2 }]);
    expect(seen(sheet)).toEqual(['Mint', 'Choi sum', 'Ginger']);
    editor.sort(sheet, range(1, 1, 5, 1), [{ col: 1 }]);
    expect(seen(sheet)).toEqual(['Mint', 'Basil', 'Choi sum']);
  });
  it('leaves the height of a row at its place, and a row hidden by hand goes with its words', () => {
    const wb = veg(), sheet = wb.sheets[0], editor = new Editor(wb);
    editor.setSizes(sheet, 'rows', new Map([[1, 40]]));
    sheet.rows.set(4, { ...sheet.rows.get(4), hidden: true });
    editor.sort(sheet, range(1, 0, 5, 2), [{ col: 2, descending: true }]);
    expect(seen(sheet)).not.toContain('Radish');
    expect([sheet.rows.get(1)?.size, seen(sheet).length]).toEqual([40, 4]);
  });
});

describe('held rows and columns of an OpenDocument file', () => {
  const again = (wb: Workbook) => open(save(wb), 'a.ods');
  it('are saved and read', () => {
    const wb = again(book([['Name', 'Kilos'], ['Mint', 3]], 'ods')), editor = new Editor(wb);
    editor.addSheet('Two & more'); editor.freeze(wb.sheets[0], 2, 1); editor.freeze(wb.sheets[1], 1, 0);
    const back = again(wb);
    expect(back.sheets.map((s) => s.frozen)).toEqual([{ rows: 2, cols: 1 }, { rows: 1, cols: 0 }]);
    expect(part(save(wb), 'META-INF/manifest.xml')).toContain('manifest:full-path="settings.xml"');
    const more = new Editor(back);
    more.renameSheet(back.sheets[1], 'Later'); more.freeze(back.sheets[0], 0, 0);
    const third = again(back);
    expect(third.sheets.map((s) => [s.name, s.frozen])).toEqual([['Sheet1', { rows: 0, cols: 0 }], ['Later', { rows: 1, cols: 0 }]]);
    new Editor(third).deleteSheet(third.sheets[1]);
    expect(part(save(third), 'settings.xml')).not.toContain('Later');
  });
  it('are put beside the other settings, which stay', () => {
    const files = unzipSync(save(book([['a']], 'ods')));
    const own = (inside: string) => `<office:document-settings xmlns:office="o" xmlns:config="c"><office:settings>${inside}<config:config-item-set config:name="ooo:configuration-settings"><config:config-item config:name="Zoom" config:type="int">9</config:config-item></config:config-item-set></office:settings></office:document-settings>`;
    const views = '<config:config-item-set config:name="ooo:view-settings"><config:config-item-map-indexed config:name="Views"><config:config-item-map-entry><config:config-item config:name="ViewId" config:type="string">view1</config:config-item><config:config-item-map-named config:name="Tables"><config:config-item-map-entry config:name="Sheet1"><config:config-item config:name="CursorPositionX" config:type="int">4</config:config-item><config:config-item config:name="VerticalSplitMode" config:type="short">2</config:config-item><config:config-item config:name="VerticalSplitPosition" config:type="int">3</config:config-item></config:config-item-map-entry></config:config-item-map-named></config:config-item-map-entry></config:config-item-map-indexed></config:config-item-set>';
    for (const [inside, rows] of [['', 0], [views, 3]] as const) {
      const wb = open(zipSync({ ...files, 'settings.xml': b(own(inside)) }), 'a.ods'), editor = new Editor(wb);
      expect(wb.sheets[0].frozen.rows).toBe(rows);
      editor.setCells(wb.sheets[0], [{ r: 0, c: 0, value: 'b' }]);
      expect(part(save(wb), 'settings.xml')).toBe(own(inside));
      editor.freeze(wb.sheets[0], 1, 2);
      const xml = part(save(wb), 'settings.xml');
      expect(xml).toContain('>9<'); if (inside) expect(xml).toContain('>4<');
      expect(again(wb).sheets[0].frozen).toEqual({ rows: 1, cols: 2 });
    }
  });
  it('never keep a file from being opened', () => {
    const files = unzipSync(save(book([['a']], 'ods')));
    for (const bad of ['<broken', '<!DOCTYPE x><a/>', '<a/>']) expect(open(zipSync({ ...files, 'settings.xml': b(bad) }), 'a.ods').sheets[0].frozen).toEqual({ rows: 0, cols: 0 });
  });
});

describe('a workbook whose sheets give every column a look', () => {
  const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const wide = (sheets: number, cols: string) => zip({
    '[Content_Types].xml': '<Types/>', '_rels/.rels': `<Relationships xmlns="p"><Relationship Id="a" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook ${NS}><sheets>${Array.from({ length: sheets }, (_, i) => `<sheet name="S${i}" sheetId="${i + 1}" r:id="r${i}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="p">${Array.from({ length: sheets }, (_, i) => `<Relationship Id="r${i}" Type="${REL}/worksheet" Target="worksheets/sheet${i}.xml"/>`).join('')}</Relationships>`,
    ...Object.fromEntries(Array.from({ length: sheets }, (_, i) => [`xl/worksheets/sheet${i}.xml`, `<worksheet ${NS}><cols>${cols}</cols><sheetData/></worksheet>`])),
  });
  it('is opened, and keeps them', () => {
    const wb = open(wide(30, '<col min="1" max="3" width="20"/><col min="4" max="16384" width="9"/>'), 'a.xlsx');
    expect([wb.sheets.length, wb.sheets[29].cols.size]).toEqual([30, MAX_COLS]);
    new Editor(wb).setSizes(wb.sheets[29], 'cols', new Map([[5, 200]]));
    expect(part(save(wb), 'xl/worksheets/sheet29.xml')).toMatch(/<col min="1" max="3" width="20"\/>.*max="16384" width="9"\/>/);
  });
  it('is still refused when it goes on without end', () => {
    expect(() => open(wide(1, '<col min="1" max="16384" width="9"/>'.repeat(6)), 'a.xlsx')).toThrow(/column/);
    expect(() => open(wide(200, '<col min="1" max="16384" width="9"/>'), 'a.xlsx')).toThrow(/column/);
  });
});

describe('replacing in cells that hold numbers', () => {
  const run = async (v: number, numFmt: string, text: string, put: string) => {
    const wb = createWorkbook(); wb.styles.push({ numFmt }); wb.sheets[0].cells.set(keyOf(0, 0), { v, s: 1 });
    const s = screen(save(wb)), f = newFinder(); f.query.text = text; f.put = put;
    const { hits } = await search(s.d.find.pieces(), f);
    s.d.find.replace(hits);
    return s.cell(0, 0)!.v;
  };
  it('keeps the digits that are not shown', async () => {
    expect(await run(12.3456, '0.00', '12', '13')).toBe(13.3456);
    expect(await run(-1234567.891, '#,##0', '1,234', '5')).toBe(-5567.891);
    expect(await run(.123456, '0.0%', '12', '20')).toBeCloseTo(.203456, 12);
    expect(await run(1234.5, '"HK$"#,##0.00', '234', '000')).toBe(1000.5);
    expect(await run(46027.5, 'yyyy-mm-dd', '2026', '2027')).toBe(46392.5);
  });
  it('leaves a digit that was rounded, and says so', async () => {
    expect(await run(12.3456, '0.00', '35', '40')).toBe(12.3456);
    expect(said.join()).toMatch(/1 place shows a number in another way/);
    expect(await run(9.996, '0.00', '10', '11')).toBe(9.996);
    expect(await run(12345, '0.0,', '12', '13')).toBe(12345);
    expect(await run(20, '0" kg"', 'kg', 'g')).toBe(20);
  });
  it('still changes what is shown whole', async () => {
    expect(await run(1250, '#,##0', '1,250', '7')).toBe(7);
    expect(await run(20, 'General', '20', 'many')).toBe('many');
  });
});

describe('joining cells', () => {
  const answer = async (v: string) => { await Promise.resolve(); const dialog = document.querySelector('md-dialog, dialog')!; expect(dialog).toBeTruthy(); const text = dialog.textContent!; (dialog as unknown as { returnValue: string }).returnValue = v; dialog.dispatchEvent(new Event(dialog.localName === 'dialog' && v === 'cancel' ? 'cancel' : 'closed')); await new Promise((r) => setTimeout(r)); return text; };
  it('asks first when other cells would be emptied', async () => {
    const s = screen(save(book([['Basil', 'East'], ['Choi sum', 'South']])));
    s.go('A1:B2'); s.act('join');
    expect(await answer('cancel')).toContain('3 other cells are emptied');
    expect([s.sheet().merges.length, s.cell(1, 1)!.v]).toEqual([0, 'South']);
    s.act('join'); await answer('ok');
    expect([s.sheet().merges.length, s.cell(1, 1)?.v ?? null]).toEqual([1, null]);
  });
  it('does not ask when nothing is lost', () => {
    const s = screen(save(book([['Title', null], [null, null]])));
    s.go('A1:B2'); s.act('join');
    expect([document.querySelector('md-dialog, dialog'), s.sheet().merges.length]).toEqual([null, 1]);
  });
});

describe('a workbook written beside the page', () => {
  it('is the workbook as it was when it was asked for', async () => {
    const wb = open(save(book(Array.from({ length: 3000 }, (_, r) => [`Row ${r}`, r, `=B${r + 1}*2`]))), 'a.xlsx'), sheet = wb.sheets[0], editor = new Editor(wb);
    editor.addChart({ sheet: sheet.id, title: 'T', alt: '', kind: 'column', labels: false, at: { r: 1, c: 5, x: 0, y: 0 }, series: [{ name: '', cats: '', vals: 'Sheet1!$B$1:$B$3' }] } as never);
    editor.setCells(sheet, [{ r: 0, c: 0, value: 'first' }]);
    const now = save(wb), later = saveBeside(wb);
    editor.setCells(sheet, [{ r: 0, c: 0, value: 'second' }, { r: 2999, c: 0, value: 'second' }]); editor.deleteRows(sheet, 5, 10);
    expect(unzipSync(await later)).toEqual(unzipSync(now));
  });
  it('lets other work in between', async () => {
    const wb = book(Array.from({ length: 20_000 }, (_, r) => [`Row ${r}`, r, r + 1, r + 2, r + 3]));
    let turns = 0, over = false;
    const count = () => { if (!over) { turns++; setTimeout(count); } };
    setTimeout(count);
    await saveBeside(wb); over = true;
    expect(turns).toBeGreaterThan(1);
  });
  it('is what the editor hands out, with the words still being typed', async () => {
    const s = screen(save(book([['a'], ['b']]))), pen = s.host.querySelector<HTMLTextAreaElement>('.sx-pen')!;
    s.go('A2'); pen.value = 'half'; pen.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const first = s.d.later!(), same = s.d.later!();
    expect(open(new Uint8Array(await first), 'a.xlsx').sheets[0].cells.get(keyOf(1, 0))!.v).toBe('half');
    expect(await same).toBe(await first);
    expect(s.d.bytes()).toBe(await first);
  });
});

describe('the letters of a low row', () => {
  it('fit between its lines', () => {
    for (const zoom of [.6, 1, 1.6]) for (let h = 8; h < 80; h += .7) for (const lines of [0, 1, 2, 3]) {
      const { size, line, pad = lines ? 6 : 0 } = letters(h, zoom, lines), tall = line ?? size * (lines ? 1.45 : 1.4);
      expect(tall + (lines ? pad : 0), `${h} ${zoom} ${lines}`).toBeLessThanOrEqual(Math.max(1, h - 1) + .001);
      expect(size * 1.2).toBeLessThanOrEqual(tall);
    }
    expect(letters(34, 1, 0)).toEqual({ size: 13.5 });
    expect(letters(34, 1, 1)).toEqual({ size: 13.5 });
  });
  it('are drawn that way', () => {
    const wb = book([['Cash roll-forward']]); wb.sheets[0].rows.set(0, { size: 11, hidden: false, auto: false });
    const host = document.createElement('div'); document.body.append(host);
    const d = desk(host, wb), cell = host.querySelector<HTMLElement>('[data-cell="A1"]')!;
    expect(parseFloat(cell.style.lineHeight)).toBeLessThan(parseFloat(cell.style.height));
    expect(parseFloat(cell.style.fontSize)).toBeLessThan(13.5);
    d.destroy();
  });
});

describe('keys and the clipboard', () => {
  it('Ctrl+Home goes to the top when the first row and column are held', () => {
    const s = screen(save(book(Array.from({ length: 200 }, (_, r) => [r, r])))); s.go('B2'); s.act('hold-here');
    s.scroll.scrollTop = 900; s.scroll.scrollLeft = 300; s.key('Home', { ctrlKey: true });
    expect([s.scroll.scrollTop, s.scroll.scrollLeft]).toEqual([0, 0]);
    s.scroll.scrollTop = 900; s.scroll.scrollLeft = 300; s.go('B9'); const top = s.scroll.scrollTop; s.scroll.scrollLeft = 300; s.key('Home');
    expect([s.scroll.scrollTop, s.scroll.scrollLeft]).toEqual([top, 0]);
  });
  it('an empty cell that is copied empties the one it is pasted on', () => {
    const s = screen(save(book([['Basil', null], ['Mint', 2]])));
    s.go('C1'); const put = s.clip('copy'); s.go('A1'); s.clip('paste', put);
    expect([s.cell(0, 0)?.v ?? null, s.cell(1, 0)!.v]).toEqual([null, 'Mint']);
    s.d.undo(); expect(s.cell(0, 0)!.v).toBe('Basil');
    // A clipboard without words, such as one with a picture, still changes nothing.
    s.clip('paste', {}); expect(s.cell(0, 0)!.v).toBe('Basil');
  });
});

describe('wide letters and percents', () => {
  const typed = (text: string) => { const { v, f } = parseInput(text, false); return f ?? v; };
  it('wide digits and signs count like the plain ones', () => {
    expect(['２０', '－１，２３４．５', '５％', '＄５', '２０２６－０１－０５', '１２：３０', 'ＴＲＵＥ'].map(typed)).toEqual([20, -1234.5, .05, 5, 46027, 12.5 / 24, true]);
    expect(['＝１＋１', '=SUM（A1：A3，２）', '＝ＳＵＭ（Ａ１）', '="２０"&A1', '＝＂你好！＂', "='數Ａ'!A1", '＝數Ａ!A1'].map(typed)).toEqual(['1+1', 'SUM(A1:A3,2)', 'SUM(A1)', '"２０"&A1', '"你好！"', "'數Ａ'!A1", '數Ａ!A1']);
  });
  it('words stay as they were typed', () => {
    expect(['２０個', 'ＡＢＣ', '＝', '你好！', "'２０", '００７'].map(typed)).toEqual(['２０個', 'ＡＢＣ', '＝', '你好！', '２０', '００７']);
  });
  it('work on the page, and words that look so are kept as words when typed again', () => {
    const s = screen(); s.enter('A1', '２０'); s.enter('A2', '＝A1+1'); s.enter('A3', "'＝1");
    expect([s.shown('A1'), s.shown('A2'), s.shown('A3')]).toEqual(['20', '21', '＝1']);
    const wb = open(new Uint8Array(s.d.bytes()), 'n.xlsx');
    expect(editable(wb, wb.sheets[0], 2, 0)).toBe("'＝1");
    s.go('A3'); s.key('F2'); s.key('Enter'); expect(s.cell(2, 0)!.v).toBe('＝1');
    s.enter('B1', '＝SUM（A1＋'); expect(said.join()).toMatch(/not finished/);
  });
  it('a number typed in a cell of percents is so many percent', () => {
    const wb = book([]), sheet = wb.sheets[0], editor = new Editor(wb), put = (input: string) => { editor.setInput(sheet, 0, 0, input); const c = sheet.cells.get(keyOf(0, 0))!; return [c.v, editor.text(sheet, 0, 0), editable(wb, sheet, 0, 0)]; };
    editor.setStyle(sheet, range(0, 0), { numFmt: '0%' });
    expect([put('20'), put('20%'), put('0.5'), put('=1/4'), put('many')]).toEqual([[.2, '20%', '20%'], [.2, '20%', '20%'], [.005, '1%', '0.5%'], [.25, '25%', '=1/4'], ['many', 'many', 'many']]);
    // What is shown for typing gives the same number when it is typed again.
    for (const v of [.1, .07, 1 / 3, 1.1, -.29, 123456.789, 1e-9]) { sheet.cells.set(keyOf(0, 0), { ...sheet.cells.get(keyOf(0, 0)), v } as Cell); expect(put(editable(wb, sheet, 0, 0))[0]).toBeCloseTo(v, 12); }
  });
});
