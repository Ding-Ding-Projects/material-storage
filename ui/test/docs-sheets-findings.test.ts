// Faults a later check found, each with the file that showed it. Every file here is made up.
import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { Editor, keyOf, open, save, staleCells, staleNotice, type Workbook } from '../src/docs/sheets';

const b = (s: string) => new TextEncoder().encode(s);
const zip = (parts: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, b(v)])));
const part = (bytes: Uint8Array, name: string) => new TextDecoder().decode(unzipSync(bytes)[name]);
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (list: [string, string, string][]) => `<Relationships xmlns="p">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join('')}</Relationships>`;

/** An xlsx with these sheets: each is the inside of its worksheet element. */
function xlsx(sheets: [string, string][], names = '') {
  const parts: Record<string, string> = {
    '[Content_Types].xml': '<Types/>',
    '_rels/.rels': rels([['rId1', 'officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': `<workbook ${NS}><sheets>${sheets.map(([name], i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${names && `<definedNames>${names}</definedNames>`}</workbook>`,
    'xl/_rels/workbook.xml.rels': rels(sheets.map((_, i) => [`rId${i + 1}`, 'worksheet', `worksheets/sheet${i + 1}.xml`])),
  };
  sheets.forEach(([, inside], i) => { parts[`xl/worksheets/sheet${i + 1}.xml`] = `<worksheet ${NS}>${inside}</worksheet>`; });
  return zip(parts);
}
const n = (ref: string, v: number) => `<c r="${ref}"><v>${v}</v></c>`;
const f = (ref: string, formula: string, v = 0) => `<c r="${ref}"><f>${formula}</f><v>${v}</v></c>`;
const data = (...rows: string[]) => `<sheetData>${rows.map((cells, i) => `<row r="${i + 1}">${cells}</row>`).join('')}</sheetData>`;
const at = (wb: Workbook, r: number, c: number, sheet = 0) => wb.sheets[sheet].cells.get(keyOf(r, c))?.v;
const timed = (run: () => void) => { const start = performance.now(); run(); return performance.now() - start; };

describe('an AutoFilter the editor only partly understands', () => {
  const CUSTOM = '<filterColumn colId="0"><customFilters and="1"><customFilter operator="greaterThan" val="1"/></customFilters></filterColumn>';
  const DATES = '<filterColumn colId="1"><filters><dateGroupItem year="2026" dateTimeGrouping="year"/></filters></filterColumn>';
  const BLANK = '<filterColumn colId="2" hiddenButton="1"><filters blank="1"><filter val="2"/></filters></filterColumn>';
  const TOP = '<filterColumn colId="3"><top10 val="3" filterVal="2"/></filterColumn>';
  const SORT = '<sortState ref="A2:D4"><sortCondition ref="B2:B4"/></sortState>';
  const make = () => xlsx([['S', `${data(n('A1', 1) + n('B1', 1) + n('C1', 1) + n('D1', 1), n('A2', 2) + n('B2', 2) + n('C2', 2) + n('D2', 2), n('A3', 3) + n('B3', 3) + n('C3', 9) + n('D3', 3), n('A4', 4) + n('B4', 4) + n('C4', 2) + n('D4', 4))}<autoFilter ref="A1:D4">${CUSTOM}${DATES}${BLANK}${TOP}${SORT}</autoFilter>`]]);
  const saved = (edit: (e: Editor, wb: Workbook) => void) => {
    const wb = open(make(), 'a.xlsx');
    edit(new Editor(wb), wb);
    return part(save(wb), 'xl/worksheets/sheet1.xml');
  };

  it('is left as it was by a change far from it', () => {
    for (const edit of [(e: Editor, wb: Workbook) => e.insertRows(wb.sheets[0], 20), (e: Editor, wb: Workbook) => e.deleteColumns(wb.sheets[0], 8)]) {
      expect(saved(edit)).toContain(`<autoFilter ref="A1:D4">${CUSTOM}${DATES}${BLANK}${TOP}${SORT}</autoFilter>`);
    }
  });
  it('moves with rows and columns inserted before it, and keeps every criterion', () => {
    const got = saved((e, wb) => { e.insertColumns(wb.sheets[0], 0); e.insertRows(wb.sheets[0], 0, 2); });
    expect(got).toContain(`<autoFilter ref="B3:E6">${CUSTOM}${DATES}${BLANK}${TOP}<sortState ref="B4:E6"><sortCondition ref="C4:C6"/></sortState></autoFilter>`);
  });
  it('loses only the criterion of a deleted column', () => {
    const got = saved((e, wb) => e.deleteColumns(wb.sheets[0], 1));
    expect(got).toContain(`<autoFilter ref="A1:C4">${CUSTOM}${BLANK.replace('colId="2"', 'colId="1"')}${TOP.replace('colId="3"', 'colId="2"')}`);
  });
  it('writes only the column that was filtered anew', () => {
    const got = saved((e, wb) => e.filter(wb.sheets[0], { r1: 0, c1: 0, r2: 3, c2: 3 }, 2, ['2']));
    expect(got).toContain(`<autoFilter ref="A1:D4">${CUSTOM}${DATES}<filterColumn colId="2" hiddenButton="1"><filters><filter val="2"/></filters></filterColumn>${TOP}${SORT}</autoFilter>`);
  });
  it('keeps rows hidden that a criterion it cannot test may have hidden', () => {
    const wb = open(make(), 'a.xlsx');
    const editor = new Editor(wb);
    editor.setRowHeight(wb.sheets[0], 1, 30);
    wb.sheets[0].rows.set(1, { hidden: true });
    editor.filter(wb.sheets[0], { r1: 0, c1: 0, r2: 3, c2: 3 }, 2, ['2', '9']);
    expect(wb.sheets[0].rows.get(1)?.hidden).toBe(true);
  });
});

describe('many default styles of columns', () => {
  it('are looked up without walking them all for every cell', () => {
    const ons = 'xmlns:office="o" xmlns:table="t" xmlns:text="x" xmlns:style="s"';
    const cols = '<table:table-column table:default-cell-style-name="ce1"/><table:table-column table:default-cell-style-name="ce2"/>'.repeat(8190);
    const row = '<table:table-row><table:table-cell table:number-columns-repeated="16370"/><table:table-cell office:value-type="float" office:value="1"/></table:table-row>';
    const bytes = zip({
      mimetype: 'application/vnd.oasis.opendocument.spreadsheet',
      'content.xml': `<office:document-content ${ons}><office:automatic-styles><style:style style:name="ce1" style:family="table-cell"/><style:style style:name="ce2" style:family="table-cell"/></office:automatic-styles><office:body><office:spreadsheet><table:table table:name="S">${cols}${row.repeat(100_000)}</table:table></office:spreadsheet></office:body></office:document-content>`,
    });
    let wb!: Workbook;
    expect(timed(() => { wb = open(bytes, 'a.ods'); })).toBeLessThan(6000);
    // Column 16370 is the first of a pair, so it takes the first of the two styles.
    expect(wb.sheets[0].cells.get(keyOf(0, 16_370))!.s).toBe(1);
  }, 60_000);
});

describe('many defined names', () => {
  it('are found without walking them all for every formula', () => {
    const count = 30_000;
    const names = Array.from({ length: count }, (_, i) => `<definedName name="n${i}">S!$A$1</definedName>`).join('') + '<definedName name="zz">S!$A$1</definedName>';
    const rows = Array.from({ length: count }, (_, i) => f(`B${i + 1}`, 'zz', 5));
    const wb = open(xlsx([['S', data(n('A1', 5) + rows[0], ...rows.slice(1))]], names), 'a.xlsx');
    expect(timed(() => new Editor(wb))).toBeLessThan(3000);
  }, 60_000);
  it('that stand for each other over and over use up the allowance and stop', () => {
    const names = `<definedName name="x">${Array(2000).fill('x').join('+')}</definedName>`;
    const rows = Array.from({ length: 2000 }, (_, i) => f(`A${i + 1}`, 'x', 7));
    const wb = open(xlsx([['S', data(...rows)]], names), 'a.xlsx');
    expect(timed(() => new Editor(wb))).toBeLessThan(8000);
    expect(at(wb, 0, 0)).toBe(7);
  }, 60_000);
  it('a long formula of plain numbers on many rows is counted', () => {
    const long = Array(2500).fill('1').join('+');
    const rows = Array.from({ length: 30_000 }, (_, i) => f(`A${i + 1}`, long, 2500));
    const wb = open(xlsx([['S', data(...rows)]]), 'a.xlsx');
    const editor = new Editor(wb);
    expect(timed(() => editor.insertRows(wb.sheets[0], 0))).toBeLessThan(8000);
  }, 60_000);
});

describe('the height of a row', () => {
  const ROW = '<row r="1" customFormat="false" ht="12.8" customHeight="false" outlineLevel="0">';
  it('is written back as the file had it until it is changed', () => {
    const wb = open(xlsx([['S', `<sheetData>${ROW}${n('A1', 1)}</row><row r="2" ht="15.75">${n('A2', 1)}</row></sheetData>`]]), 'a.xlsx');
    const editor = new Editor(wb);
    editor.setInput(wb.sheets[0], 0, 1, '2');
    const got = part(save(wb), 'xl/worksheets/sheet1.xml');
    expect(got).toContain(ROW);
    expect(got).toContain('<row r="2" ht="15.75">');
    editor.setRowHeight(wb.sheets[0], 0, 40);
    expect(part(save(wb), 'xl/worksheets/sheet1.xml')).toContain('<row r="1" customFormat="false" ht="30" customHeight="1" outlineLevel="0">');
  });
});

describe('a number made into text by a formula', () => {
  it('has all of its digits', () => {
    const wb = open(xlsx([['S', data(n('A1', 4891234567890))]]), 'a.xlsx');
    const editor = new Editor(wb);
    const formulas = ['"SKU-"&A1', 'LEN(A1)', 'RIGHT(A1,4)', '1/3&""', '0.1+0.2&""', '1E+21&""', '-0.0000001&""', '1E-30&""'];
    editor.setCells(wb.sheets[0], formulas.map((formula, i) => ({ r: 1, c: i, formula })));
    expect(formulas.map((_, i) => at(wb, 1, i))).toEqual(['SKU-4891234567890', 13, '7890', '0.333333333333333', '0.3', '1E+21', '-0.0000001', '1E-30']);
  });
});

describe('a reference across several sheets', () => {
  const sheet = (formula = '') => data(n('B1', 1) + (formula && f('C1', formula, 3)));
  const make = () => xlsx([['Jan', sheet()], ['Feb', sheet()], ['Mar', sheet()], ['All', sheet('SUM(Jan:Mar!B1)')]]);
  const after = (edit: (e: Editor, wb: Workbook) => void) => {
    const wb = open(make(), 'a.xlsx');
    edit(new Editor(wb), wb);
    return { wb, formula: wb.sheets[wb.sheets.length - 1].cells.get(keyOf(0, 2))!.f };
  };
  it('follows a renamed end', () => {
    expect(after((e, wb) => e.renameSheet(wb.sheets[2], 'March')).formula).toBe('SUM(Jan:March!B1)');
    expect(after((e, wb) => e.renameSheet(wb.sheets[0], 'A month')).formula).toBe("SUM('A month:Mar'!B1)");
    const done = after((e, wb) => e.renameSheet(wb.sheets[2], 'March'));
    expect(part(save(done.wb), 'xl/worksheets/sheet4.xml')).toContain('<f>SUM(Jan:March!B1)</f>');
  });
  it('is drawn in when an end sheet is deleted', () => {
    expect(after((e, wb) => e.deleteSheet(wb.sheets[2])).formula).toBe('SUM(Jan:Feb!B1)');
    expect(after((e, wb) => e.deleteSheet(wb.sheets[0])).formula).toBe('SUM(Feb:Mar!B1)');
    expect(after((e, wb) => e.deleteSheet(wb.sheets[1])).formula).toBe('SUM(Jan:Mar!B1)');
  });
  it('stays when rows go into one of its sheets, as the address is the same for all of them', () => {
    expect(after((e, wb) => e.insertRows(wb.sheets[1], 0)).formula).toBe('SUM(Jan:Mar!B1)');
  });
  it('follows a renamed sheet in an OpenDocument formula kept as it was written', () => {
    const ons = 'xmlns:office="o" xmlns:table="t" xmlns:text="x" xmlns:of="of"';
    const table = (name: string, inside: string) => `<table:table table:name="${name}"><table:table-column/><table:table-row>${inside}</table:table-row></table:table>`;
    const one = '<table:table-cell office:value-type="float" office:value="1"/>';
    const wb = open(zip({
      mimetype: 'application/vnd.oasis.opendocument.spreadsheet',
      'content.xml': `<office:document-content ${ons}><office:body><office:spreadsheet>${table('Jan', one)}${table('Mar', one)}${table('All', '<table:table-cell table:formula="of:=SUM([$Jan.A1:$Mar.A1])&amp;&quot;$Mar.&quot;" office:value-type="float" office:value="2"/>')}</office:spreadsheet></office:body></office:document-content>`,
    }), 'a.ods');
    new Editor(wb).renameSheet(wb.sheets[1], 'Late March');
    expect(part(save(wb), 'content.xml')).toContain("table:formula=\"of:=SUM([$Jan.A1:$'Late March'.A1])&amp;&quot;$Mar.&quot;\"");
  });
});

describe('saving as text', () => {
  const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
  const STYLES = `<styleSheet ${NS}><numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;HK$&quot;#,##0"/><numFmt numFmtId="165" formatCode="00000"/></numFmts><fonts><font/></fonts><fills><fill/></fills><borders><border/></borders><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="10"/></cellXfs></styleSheet>`;
  it('writes the whole number, not the rounded one shown', () => {
    const parts = unzipSync(xlsx([['S', data('<c r="A1" s="1"><v>1234.567</v></c><c r="B1" s="2"><v>42</v></c><c r="C1" s="3"><v>0.123456</v></c><c r="D1"><v>4891234567890</v></c>')]]));
    parts['xl/styles.xml'] = b(STYLES);
    parts['xl/_rels/workbook.xml.rels'] = b(rels([['rId1', 'worksheet', 'worksheets/sheet1.xml'], ['rId9', 'styles', 'styles.xml']]));
    expect(text(save(open(zipSync(parts), 'a.xlsx'), 'csv'))).toContain('1234.567,00042,0.123456,4891234567890');
  });
  it('tells which values may be out of date', () => {
    const wb = open(xlsx([['S', data(n('A1', 1) + f('B1', 'CUBEVALUE("x","y")', 3))]]), 'a.xlsx');
    const editor = new Editor(wb);
    expect(staleNotice(wb, 0)).toContain('B1');
    expect(staleCells(wb, 0)).toEqual(['B1']);
    editor.setInput(wb.sheets[0], 0, 1, '4');
    expect(staleNotice(wb, 0)).toBeUndefined();
  });
});

describe('numbers in a CSV file that is saved again', () => {
  const dec = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
  const LONG = ['0.30000000000000004', '3.141592653589793', '43.651070000000004', '0.1234567890123456', '1e-7', '1e+21', '12345678901234568'];

  it('are written with every digit they had', () => {
    const wb = open(b(`${LONG.join('\n')}\n`), 'a.csv');
    new Editor(wb).setInput(wb.sheets[0], LONG.length, 0, 'x');
    expect(dec(save(wb)).split(/\r?\n/).slice(0, LONG.length)).toEqual(LONG);
  });

  it('keep the marks they were typed with when nothing is lost by that', () => {
    const wb = open(b('a,b,c,d,e\n'), 'a.csv');
    const editor = new Editor(wb);
    ['$1,200.50', '25%', '1,000', 'HK$5', '-$3.25'].forEach((text, c) => editor.setInput(wb.sheets[0], 1, c, text));
    expect(dec(save(wb)).split(/\r?\n/)[1]).toBe('"$1,200.50",25%,"1,000",HK$5,-$3.25');
  });

  it('are written in full when the format would round them', () => {
    const wb = open(b('a,b\n1234.5678,0.123456\n'), 'a.csv');
    const editor = new Editor(wb);
    editor.setStyle(wb.sheets[0], { r1: 1, c1: 0, r2: 1, c2: 0 }, { numFmt: '$#,##0.00' });
    editor.setStyle(wb.sheets[0], { r1: 1, c1: 1, r2: 1, c2: 1 }, { numFmt: '0%' });
    expect(dec(save(wb)).split(/\r?\n/)[1]).toBe('1234.5678,0.123456');
  });

  it('of a formula are written as a spreadsheet shows them', () => {
    const wb = open(b('0.1,0.2\n'), 'a.csv');
    new Editor(wb).setInput(wb.sheets[0], 0, 2, '=A1+B1');
    expect(dec(save(wb))).toContain('0.1,0.2,0.3\n');
  });
});

describe('a criterion that looks like a number', () => {
  const t = (ref: string, text: string) => `<c r="${ref}" t="inlineStr"><is><t>${text}</t></is></c>`;

  it('matches the same code held as text, in SUMIF and COUNTIF', () => {
    const wb = open(xlsx([['S', data(
      t('A1', '1001') + n('B1', 40) + f('D1', 'SUMIF(A1:A3,"1001",B1:B3)', 120) + f('E1', 'COUNTIF(A1:A3,"1001")', 2),
      t('A2', '1001') + n('B2', 80) + f('D2', 'SUMIF(A1:A3,1001,B1:B3)', 120) + f('E2', 'COUNTIF(A1:A3,A1)', 2),
      t('A3', '2002') + n('B3', 5) + f('D3', 'COUNTIFS(A1:A3,"=1001")', 2) + f('E3', 'COUNTIF(A1:A3,"&lt;&gt;1001")', 1),
    )]]), 'a.xlsx');
    new Editor(wb).setInput(wb.sheets[0], 2, 1, '6');
    expect([at(wb, 0, 3), at(wb, 0, 4), at(wb, 1, 3), at(wb, 1, 4), at(wb, 2, 3), at(wb, 2, 4)]).toEqual([120, 2, 120, 2, 2, 1]);
    expect(staleCells(wb, 0)).toEqual([]);
  });

  it('with leading zeros matches text and numbers alike', () => {
    const wb = open(b('x\n'), 'a.csv');
    const editor = new Editor(wb), s = wb.sheets[0];
    ['00123', '00123', '00123', '123'].forEach((text, r) => editor.setInput(s, r, 0, text));
    ['=COUNTIF(A1:A2,A3)', '=COUNTIF(A1:A2,A1)', '=COUNTIF(A1:A2,"00123")', '=COUNTIF(A1:A4,"00123")', '=COUNTIF(A1:A4,123)', '=COUNTIF(A1:A4,">100")'].forEach((text, c) => editor.setInput(s, 0, c + 2, text));
    expect([2, 3, 4, 5, 6, 7].map((c) => at(wb, 0, c))).toEqual([2, 2, 2, 4, 4, 1]);
  });
});

describe('filtering again beside a criterion that cannot be tested', () => {
  const CUSTOM = '<filterColumn colId="0"><customFilters><customFilter operator="greaterThan" val="0"/></customFilters></filterColumn>';
  const make = () => xlsx([['S', `${data(n('A1', 1) + n('B1', 1), n('A2', 2) + n('B2', 2), n('A3', 3) + n('B3', 3), n('A4', 4) + n('B4', 4))}<autoFilter ref="A1:B4">${CUSTOM}</autoFilter>`]]);
  const hidden = (wb: Workbook) => [1, 2, 3].map((r) => !!wb.sheets[0].rows.get(r)?.hidden);
  const all = { r1: 0, c1: 0, r2: 3, c2: 1 };

  it('shows again the rows that the editor itself hid', () => {
    const wb = open(make(), 'a.xlsx');
    const editor = new Editor(wb);
    editor.filter(wb.sheets[0], all, 1, ['2']);
    expect(hidden(wb)).toEqual([false, true, true]);
    editor.filter(wb.sheets[0], all, 1, ['2', '3']);
    expect(hidden(wb)).toEqual([false, false, true]);
    // The rows move, and what the filter hid is still known.
    editor.insertRows(wb.sheets[0], 0);
    editor.filter(wb.sheets[0], { r1: 1, c1: 0, r2: 4, c2: 1 }, 1, null);
    expect([2, 3, 4].map((r) => !!wb.sheets[0].rows.get(r)?.hidden)).toEqual([false, false, false]);
  });

  it('leaves hidden what was hidden before', () => {
    const parts = unzipSync(make());
    parts['xl/worksheets/sheet1.xml'] = b(new TextDecoder().decode(parts['xl/worksheets/sheet1.xml']).replace('<row r="4">', '<row r="4" hidden="1">'));
    const wb = open(zipSync(parts), 'a.xlsx');
    const editor = new Editor(wb);
    editor.filter(wb.sheets[0], all, 1, ['2']);
    editor.filter(wb.sheets[0], all, 1, null);
    expect(hidden(wb)).toEqual([false, false, true]);
  });

  it('writes no column from outside the range filtered now', () => {
    const wb = open(make(), 'a.xlsx');
    new Editor(wb).filter(wb.sheets[0], { r1: 0, c1: 1, r2: 3, c2: 1 }, 1, ['2']);
    const saved = part(save(wb), 'xl/worksheets/sheet1.xml');
    expect(saved).toContain('<autoFilter ref="B1:B4"><filterColumn colId="0">');
    expect(saved).not.toContain('colId="-1"');
    expect(saved).not.toContain('customFilters');
  });
});

