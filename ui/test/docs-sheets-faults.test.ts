// Faults a later check found, each with the case that showed it. Every file here is made up.
import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { CellError, Editor, createWorkbook, formatValue, keyOf, open, parseRef, save, type Sheet } from '../src/docs/sheets';
import { desk } from './docs-sheets-desk';
import { translate, renameRefs, shiftRefs } from '../src/docs/sheets/formula/tokens';
import { fromOdf, toOdf } from '../src/docs/sheets/io/ods-formula';

const b = (s: string) => new TextEncoder().encode(s);
const zip = (parts: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, b(v)])));
const at = (sheet: Sheet, ref: string) => sheet.cells.get(keyOf(parseRef(ref)!.r, parseRef(ref)!.c));
const value = (sheet: Sheet, ref: string) => { const v = at(sheet, ref)?.v ?? null; return v instanceof CellError ? v.code : v; };

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (list: [string, string, string][]) => `<Relationships xmlns="p">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${R}/${type}" Target="${target}"/>`).join('')}</Relationships>`;
function xlsx(rows: string, extra: Record<string, string> = {}) {
  return zip({
    '[Content_Types].xml': '<Types xmlns="p"/>',
    '_rels/.rels': rels([['rId1', 'officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${R}"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels([['rId1', 'worksheet', 'worksheets/sheet1.xml'], ['rId2', 'styles', 'styles.xml'], ['rId3', 'sharedStrings', 'sharedStrings.xml']]),
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${MAIN}"><sheetData>${rows}</sheetData></worksheet>`,
    ...extra,
  });
}
const sheetXml = (bytes: Uint8Array) => new TextDecoder().decode(unzipSync(bytes)['xl/worksheets/sheet1.xml']);

describe('the column names of a table are not cells', () => {
  const structured = ['SUM(Sales[Q1])', 'SUM(Sales[FY24])+Sales[[#Totals],[Q4]]', 'Table1[[#This Row],[Q1]]', 'SUM(Sales[[Q1]:[Q4]])', '[@Q1]*2', "T[a']b Q1]+A1"];

  it('stay as they are when rows, columns and sheets move or a formula is copied', () => {
    for (const f of structured.slice(0, 5)) {
      expect(shiftRefs(f, 'S', 'S', { axis: 'r', at: 0, n: 1 })).toBe(f);
      expect(shiftRefs(f, 'S', 'S', { axis: 'c', at: 0, n: 1 })).toBe(f);
      expect(translate(f, 3, 3)).toBe(f);
      expect(renameRefs(f, 'S', 'T')).toBe(f);
    }
    // A cell beside the brackets still moves, and an escaped bracket does not end the name.
    expect(translate("T[a']b Q1]+A1", 1, 0)).toBe("T[a']b Q1]+A2");
    expect(translate('[1]Sheet1!A1+Sales[Q1]+B2', 1, 0)).toBe('[1]Sheet1!A1+Sales[Q1]+B3');
    expect(shiftRefs('Sales[Q1]+S!Sales[Q1]+B2', 'S', 'S', { axis: 'r', at: 0, n: 1 })).toBe('Sales[Q1]+S!Sales[Q1]+B3');
  });

  it('are saved unchanged after rows and columns are inserted, shared formulas included', () => {
    const bytes = xlsx('<row r="1"><c r="A1"><f>SUM(Sales[Q1])</f><v>1</v></c><c r="B1"><f>SUM(Sales[FY24])+Sales[[#Totals],[Q4]]</f><v>2</v></c></row>'
      + '<row r="2"><c r="A2"><f t="shared" si="0" ref="A2:A3">Table1[[#This Row],[Q1]]</f><v>3</v></c></row><row r="3"><c r="A3"><f t="shared" si="0"/><v>4</v></c></row>');
    const wb = open(bytes, 'a.xlsx');
    const e = new Editor(wb), s = wb.sheets[0];
    expect(at(s, 'A3')!.f).toBe('Table1[[#This Row],[Q1]]');
    e.insertRows(s, 0, 1);
    e.insertColumns(s, 0, 1);
    const xml = sheetXml(save(wb));
    expect(xml).toContain('<f>SUM(Sales[Q1])</f>');
    expect(xml).toContain('<f>SUM(Sales[FY24])+Sales[[#Totals],[Q4]]</f>');
    expect(xml.match(/Table1\[\[#This Row\],\[Q1\]\]/g)).toHaveLength(2);
  });
});

describe('the edit field', () => {
  function field(v: number, numFmt: string) {
    const wb = createWorkbook();
    const sheet = wb.sheets[0];
    wb.styles.push({ numFmt });
    sheet.cells.set(keyOf(0, 0), { v, s: 1 });
    const host = document.body.appendChild(document.createElement('div'));
    const grid = desk(host, wb);
    const key = (k: string, target: Element) => target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    key('F2', grid.pen);
    const input = grid.pen;
    const out = { text: input.value, commit: (text = input.value) => { input.value = text; key('Enter', input); return sheet.cells.get(keyOf(0, 0))!.v; } };
    return out;
  }

  it('shows money as a number, whatever letters its format quotes or names', () => {
    for (const fmt of ['#,##0.00;[Red]-#,##0.00', '"HK$"#,##0.00', '0.00 "pcs/day"', '[$HK$-3C04]#,##0.00', '\\d0.00', '#,##0;[Yellow]-#,##0', '0.00E+00']) {
      expect(field(1234.5, fmt).text, fmt).toBe('1234.5');
    }
  });

  it('shows dates and times as ones, and reads them back', () => {
    expect(field(46023, 'dd/mm/yyyy').text).toBe('2026-01-01');
    expect(field(0.5, 'h:mm').text).toBe('12:00:00');
    expect(field(0.5, 'h:mm').commit('13:30')).toBeCloseTo(13.5 / 24, 12);
    // A number no date has is shown as the number.
    expect(field(-3, 'yyyy-mm-dd').text).toBe('-3');
  });
});

describe('a long number format', () => {
  it('costs no more than its length', () => {
    for (const fmt of ['#,##' + '0'.repeat(200_000), '0'.repeat(200_000) + ' 0/', '#,##' + '0'.repeat(4000), '0'.repeat(4000) + '/', '@'.repeat(100_000)]) {
      const started = Date.now();
      for (let i = 0; i < 50; i++) formatValue(1234.5, fmt, false);
      formatValue('x'.repeat(32_000), fmt, false);
      expect(Date.now() - started, fmt.slice(0, 8) + fmt.length).toBeLessThan(2000);
    }
    expect(formatValue(1234567, '#,##0000000000', false).text).toBe('0,001,234,567');
    expect(formatValue('x'.repeat(32_000), '@@@@', false).text).toHaveLength(32_000);
  });
});

describe('long text in a formula', () => {
  const book = (formula: string, rows: number) => {
    const long = 'a'.repeat(32_000);
    const cells = Array.from({ length: rows }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}" t="s"><v>0</v></c>${i ? '' : `<c r="C1"><f>${formula}</f></c>`}${i === 4 ? '<c r="B5" t="s"><v>1</v></c>' : ''}</row>`).join('');
    return xlsx(cells, { 'xl/sharedStrings.xml': `<sst xmlns="${MAIN}"><si><t>${long}</t></si><si><t>*${'a'.repeat(16_000)}b</t></si></sst>` });
  };

  it('is counted against the work limit, so a wildcard cannot keep the device busy', () => {
    for (const formula of ['COUNTIF(A1:A400,B5)', 'COUNTIFS(A1:A400,B5)', 'SUMIF(A1:A400,B5)', 'MATCH(B5,A1:A400,0)', 'VLOOKUP(B5,A1:A400,1,FALSE)', 'XLOOKUP(B5,A1:A400,A1:A400,,2)']) {
      const started = Date.now();
      const editor = new Editor(open(book(formula, 400), 'a.xlsx'));
      expect(Date.now() - started, formula).toBeLessThan(8000);
      expect(editor.report.gaveUp, formula).toBe(true);
    }
  }, 60_000);

  it('is counted when it is only compared', () => {
    const editor = new Editor(createWorkbook());
    const sheet = editor.workbook.sheets[0];
    const long = 'a'.repeat(32_000);
    sheet.cells.set(keyOf(0, 0), { v: long, s: 0 });
    const started = Date.now();
    editor.setCells(sheet, Array.from({ length: 3000 }, (_, r) => ({ r, c: 1, formula: 'SUMPRODUCT(--(C1:C200000=A1))+COUNTIF(A1,"<"&A1)' })).concat({ r: 199_999, c: 2, formula: '1' }));
    expect(Date.now() - started).toBeLessThan(15_000);
    expect(editor.report.gaveUp).toBe(true);
  }, 60_000);

  it('still matches short patterns against it', () => {
    const editor = new Editor(createWorkbook());
    const sheet = editor.workbook.sheets[0];
    sheet.cells.set(keyOf(0, 0), { v: 'a'.repeat(32_000), s: 0 });
    editor.setInput(sheet, 0, 1, '=COUNTIF(A1,"a*a")');
    expect(value(sheet, 'B1')).toBe(1);
    expect(editor.report.gaveUp).toBe(false);
  });
});

describe('comparing numbers', () => {
  const work = (formula: string) => {
    const editor = new Editor(createWorkbook());
    editor.setInput(editor.workbook.sheets[0], 9, 9, `=${formula}`);
    return value(editor.workbook.sheets[0], 'J10');
  };

  it('goes by 15 digits, as spreadsheets do', () => {
    for (const f of ['0.1+0.2=0.3', '0.1+0.2<=0.3', '0.1+0.2>=0.3', '0.1+0.2-0.3=0', 'NOT(0.1+0.2<>0.3)', 'NOT(0.1+0.2>0.3)', 'COUNTIF({1},1)=0', 'SWITCH(0.1+0.2,0.3,TRUE,FALSE)', 'MATCH(0.3,{0.1,0.30000000000000004},0)=2']) {
      if (!f.startsWith('COUNTIF')) expect(work(f), f).toBe(true);
    }
    expect(work('1.00000000000001=1')).toBe(false);
    expect(work('1E15+1-1E15')).toBe(1);
  });

  it('keeps a balance check true once a cell it reads is typed again', () => {
    const wb = open(xlsx('<row r="1"><c r="A1"><v>0.1</v></c><c r="B1"><v>0.2</v></c><c r="C1"><v>0.3</v></c><c r="D1" t="str"><f>IF(A1+B1=C1,"OK","ERROR")</f><v>OK</v></c><c r="E1"><f>COUNTIF(F1,C1)+SUMIF(F1,"&gt;="&amp;C1)</f></c><c r="F1"><f>A1+B1</f></c></row>'), 'a.xlsx');
    const e = new Editor(wb), s = wb.sheets[0];
    e.setInput(s, 0, 1, '0.2');
    e.setInput(s, 0, 0, '0.1');
    expect([value(s, 'D1'), value(s, 'E1')]).toEqual(['OK', 1.3]);
    expect(sheetXml(save(wb))).toContain('<v>OK</v>');
  });
});

describe('a CSV that is not UTF-8', () => {
  // 姓名,金額 / 陳大文,5 as Excel saves it on a Traditional Chinese Windows.
  const big5 = new Uint8Array([0xa9, 0x6d, 0xa6, 0x57, 0x2c, 0xaa, 0xf7, 0xc3, 0x42, 0x0d, 0x0a, 0xb3, 0xaf, 0xa4, 0x6a, 0xa4, 0xe5, 0x2c, 0x35, 0x0d, 0x0a]);
  const edit = (bytes: Uint8Array, r: number, c: number, text: string) => {
    const wb = open(bytes, 'a.csv');
    const e = new Editor(wb);
    e.setInput(wb.sheets[0], r, c, text);
    return { wb, saved: save(wb) };
  };
  const ascii = (bytes: Uint8Array) => Array.from(bytes, (x) => x.toString(16).padStart(2, '0')).join(' ');

  it('reads Big5 and writes it back as Big5', () => {
    const { wb, saved } = edit(big5, 1, 1, '6');
    expect(value(wb.sheets[0], 'A1')).toBe('姓名');
    expect(value(wb.sheets[0], 'A2')).toBe('陳大文');
    const want = big5.slice();
    want[18] = 0x36;
    expect(ascii(saved)).toBe(ascii(want));
  });

  it('turns to UTF-8 with a mark only for what Big5 has no place for', () => {
    const { saved } = edit(big5, 1, 1, '€😀');
    expect(new TextDecoder('utf-8', { ignoreBOM: true }).decode(saved)).toBe('\ufeff姓名,金額\r\n陳大文,€😀\r\n');
  });

  it('keeps western text as western, byte for byte', () => {
    // Größe,café,año / 5,€,x in windows-1252.
    for (const line of [[0x47, 0x72, 0xf6, 0xdf, 0x65, 0x2c, 0x63, 0x61, 0x66, 0xe9], [0xe9, 0x74, 0xe9, 0x2c, 0x61, 0xf1, 0x6f, 0x2c, 0x80]]) {
      const bytes = new Uint8Array([...line, 0x0a, 0x35, 0x0a]);
      const { wb, saved } = edit(bytes, 1, 0, '6');
      expect(value(wb.sheets[0], 'A1')).toMatch(/^(Größe|été)$/);
      expect(ascii(saved)).toBe(ascii(new Uint8Array([...line, 0x0a, 0x36, 0x0a])));
    }
  });

  it('keeps UTF-16 as UTF-16', () => {
    const utf16 = (s: string, big = false) => new Uint8Array([...'\ufeff' + s].flatMap((ch) => { const n = ch.charCodeAt(0); return big ? [n >> 8, n & 255] : [n & 255, n >> 8]; }));
    for (const big of [false, true]) expect(ascii(edit(utf16('姓,1\r\n', big), 0, 1, '2').saved)).toBe(ascii(utf16('姓,2\r\n', big)));
  });
});

describe('CEILING and FLOOR with negative numbers', () => {
  const work = (formula: string) => {
    const editor = new Editor(createWorkbook());
    editor.setInput(editor.workbook.sheets[0], 0, 0, `=${formula}`);
    return value(editor.workbook.sheets[0], 'A1');
  };

  it('round as Excel does', () => {
    const cases: [string, number | string][] = [
      ['CEILING(2.5,1)', 3], ['CEILING(-2.5,1)', -2], ['CEILING(-2.5,-1)', -3], ['CEILING(2.5,-1)', '#NUM!'], ['CEILING(7,0)', 0], ['CEILING(-2.5,-2)', -4],
      ['FLOOR(2.5,1)', 2], ['FLOOR(-2.5,1)', -3], ['FLOOR(-2.5,-1)', -2], ['FLOOR(2.5,-1)', '#NUM!'], ['FLOOR(7,0)', '#DIV/0!'], ['FLOOR(0,0)', 0],
      ['CEILING.MATH(-5.5,2)', -4], ['CEILING.MATH(-5.5,-2)', -4], ['CEILING.MATH(-5.5,2,-1)', -6], ['FLOOR.MATH(-5.5,2)', -6], ['FLOOR.MATH(-5.5,2,1)', -4], ['FLOOR.MATH(7,0)', 0],
      ['CEILING.PRECISE(-4.3,-2)', -4], ['ISO.CEILING(4.3,-2)', 6], ['FLOOR.PRECISE(-4.3,2)', -6], ['CEILING(4.3)', 5], ['FLOOR(-4.3)', -4],
    ];
    expect(cases.map(([f]) => [f, work(f)])).toEqual(cases);
  });

  it("keeps OpenDocument's own CEILING and FLOOR apart from Excel's", () => {
    // OpenDocument's own rounds a negative number towards the larger one, which is what CEILING.MATH does.
    expect(fromOdf('of:=CEILING([.A1];-1)+FLOOR([.A1];-1;1)')).toBe('CEILING.MATH(A1,-1)+FLOOR.MATH(A1,-1,1)');
    expect(fromOdf('of:=COM.MICROSOFT.CEILING([.A1];-1)&"COM.MICROSOFT.x"')).toBe('CEILING(A1,-1)&"COM.MICROSOFT.x"');
    expect(toOdf('CEILING(A1,-1)+FLOOR(A1,1)')).toBe('of:=COM.MICROSOFT.CEILING([.A1];-1)+COM.MICROSOFT.FLOOR([.A1];1)');
    expect(fromOdf(toOdf('CEILING(A1,-1)'))).toBe('CEILING(A1,-1)');
  });
});

describe('a percent sign that is only text', () => {
  it('does not make an OpenDocument number a percentage', () => {
    for (const [fmt, type] of [['0.00" %"', 'float'], ['#,##0\\%', 'float'], ['0.0%', 'percentage']]) {
      const wb = createWorkbook();
      wb.format = 'ods';
      wb.styles.push({ numFmt: fmt });
      wb.sheets[0].cells.set(keyOf(0, 0), { v: 5, s: 1 });
      const content = new TextDecoder().decode(unzipSync(save(wb))['content.xml']);
      expect(content, fmt).toContain(`office:value-type="${type}"`);
      expect(content.includes('number:percentage-style'), fmt).toBe(type === 'percentage');
    }
  });
});
