import { describe, it, expect } from 'vitest';
import { CellError, Editor, FUNCTIONS, createWorkbook, keyOf, parseRef, type Sheet } from '../src/docs/sheets';

const at = (sheet: Sheet, ref: string) => sheet.cells.get(keyOf(parseRef(ref)!.r, parseRef(ref)!.c));
const value = (sheet: Sheet, ref: string) => { const v = at(sheet, ref)?.v ?? null; return v instanceof CellError ? v.code : v; };
function book(cells: Record<string, string> = {}, names = ['Sheet1']) {
  const editor = new Editor(createWorkbook('xlsx', names));
  const sheet = editor.workbook.sheets[0];
  put(editor, sheet, cells);
  return { editor, sheet };
}
function put(editor: Editor, sheet: Sheet, cells: Record<string, string>) {
  editor.setCells(sheet, Object.entries(cells).map(([ref, input]) => ({ ...parseRef(ref)!, input })));
}

/** Data in A1:C5 that the checks below read. */
const DATA = { A1: '1', A2: '2', A3: '3', A4: '4', A5: '5', B1: 'apple', B2: 'banana', B3: 'cherry', B4: 'apple', B5: 'date', C1: '10', C2: '20', C3: '30', C4: '40', C5: '50' };

const CASES: [string, unknown][] = [
  ['SUM(A1:A5)', 15], ['AVERAGE(A1:A5)', 3], ['MIN(A1:A5)', 1], ['MAX(A1:C5)', 50], ['MEDIAN(A1:A5)', 3], ['COUNT(A1:C5)', 10], ['COUNTA(A1:C5)', 15], ['COUNTBLANK(A1:D5)', 5],
  ['PRODUCT(A1:A5)', 120], ['SUMSQ(1,2,3)', 14], ['ABS(-4)', 4], ['SIGN(-4)', -1], ['INT(-1.5)', -2], ['TRUNC(-1.55,1)', -1.5], ['ROUND(2.5,0)', 3], ['ROUND(-2.5,0)', -3], ['ROUND(1.005,2)', 1.01],
  ['ROUNDUP(1.21,1)', 1.3], ['ROUNDDOWN(1.29,1)', 1.2], ['MROUND(10,3)', 9], ['CEILING(7,5)', 10], ['FLOOR(7,5)', 5], ['EVEN(3)', 4], ['ODD(2)', 3], ['MOD(-3,2)', 1], ['QUOTIENT(7,2)', 3],
  ['SQRT(16)', 4], ['POWER(2,10)', 1024], ['EXP(0)', 1], ['LN(1)', 0], ['LOG(8,2)', 3], ['LOG10(1000)', 3], ['PI()>3.14', true], ['SIN(0)', 0], ['COS(0)', 1], ['TAN(0)', 0], ['ATAN2(1,1)>0.78', true],
  ['DEGREES(PI())', 180], ['FACT(5)', 120], ['COMBIN(5,2)', 10], ['PERMUT(5,2)', 20], ['GCD(12,18)', 6], ['LCM(4,6)', 12],
  ['LARGE(A1:A5,2)', 4], ['SMALL(A1:A5,2)', 2], ['RANK(4,A1:A5)', 2], ['PERCENTILE(A1:A5,0.5)', 3], ['QUARTILE(A1:A5,1)', 2], ['MODE(1,2,2,3)', 2], ['VARP(1,3)', 1], ['STDEVP(1,3)', 1], ['GEOMEAN(2,8)', 4],
  ['SUMIF(B1:B5,"apple",C1:C5)', 50], ['SUMIF(A1:A5,">2")', 12], ['COUNTIF(B1:B5,"a*")', 2], ['COUNTIF(A1:A5,"<>3")', 4], ['AVERAGEIF(B1:B5,"apple",C1:C5)', 25], ['SUMIFS(C1:C5,B1:B5,"apple",A1:A5,">1")', 40],
  ['COUNTIFS(A1:A5,">1",C1:C5,"<50")', 3], ['MAXIFS(C1:C5,B1:B5,"apple")', 40], ['MINIFS(C1:C5,B1:B5,"apple")', 10], ['AVERAGEIFS(C1:C5,B1:B5,"apple")', 25], ['SUMPRODUCT(A1:A5,C1:C5)', 550], ['SUMPRODUCT((B1:B5="apple")*C1:C5)', 50], ['SUBTOTAL(9,A1:A5)', 15],
  ['IF(A1>0,"yes","no")', 'yes'], ['IF(A1>5,1)', false], ['IFS(A1>5,1,TRUE,2)', 2], ['IFERROR(1/0,"bad")', 'bad'], ['IFNA(NA(),7)', 7], ['AND(TRUE,A1=1)', true], ['OR(FALSE,FALSE)', false], ['XOR(TRUE,TRUE,TRUE)', true], ['NOT(TRUE)', false],
  ['SWITCH(A2,1,"a",2,"b","c")', 'b'], ['CHOOSE(2,"a","b")', 'b'],
  ['ISNUMBER(A1)', true], ['ISTEXT(B1)', true], ['ISBLANK(D1)', true], ['ISERROR(1/0)', true], ['ISERR(NA())', false], ['ISNA(NA())', true], ['ISEVEN(4)', true], ['ISODD(4)', false], ['ISLOGICAL(TRUE)', true], ['ISNONTEXT(1)', true], ['N(TRUE)', 1], ['T("x")', 'x'], ['TYPE("x")', 2],
  ['VLOOKUP(3,A1:C5,3,FALSE)', 30], ['VLOOKUP(3.5,A1:C5,2)', 'cherry'], ['HLOOKUP("apple",B1:C5,2,FALSE)', 'banana'], ['LOOKUP(4,A1:A5,C1:C5)', 40], ['INDEX(A1:C5,2,2)', 'banana'], ['SUM(INDEX(A1:C5,0,1))', 15], ['MATCH("cherry",B1:B5,0)', 3], ['MATCH(3.5,A1:A5)', 3],
  ['XMATCH("apple",B1:B5,0,-1)', 4], ['XLOOKUP("date",B1:B5,C1:C5)', 50], ['XLOOKUP("fig",B1:B5,C1:C5,"none")', 'none'], ['ROW(A3)', 3], ['COLUMN(C1)', 3], ['ROWS(A1:B5)', 5], ['COLUMNS(A1:B5)', 2], ['ADDRESS(2,3)', '$C$2'], ['SUM(OFFSET(A1,1,0,2,1))', 5], ['INDIRECT("A"&2)', 2], ['SUM(TRANSPOSE(A1:A3))', 6],
  ['LEN("abc")', 3], ['LOWER("AbC")', 'abc'], ['UPPER("abc")', 'ABC'], ['PROPER("the cat")', 'The Cat'], ['TRIM("  a   b ")', 'a b'], ['CLEAN("a"&CHAR(7))', 'a'], ['LEFT("hello",2)', 'he'], ['RIGHT("hello",2)', 'lo'], ['MID("hello",2,3)', 'ell'],
  ['REPT("ab",3)', 'ababab'], ['EXACT("a","A")', false], ['CONCAT(B1:B2)', 'applebanana'], ['CONCATENATE("a","b")', 'ab'], ['TEXTJOIN(",",TRUE,B1:B3)', 'apple,banana,cherry'], ['SUBSTITUTE("a-a-a","a","b",2)', 'a-b-a'], ['REPLACE("abcdef",2,3,"X")', 'aXef'],
  ['FIND("l","hello")', 3], ['SEARCH("L?O","hello")', 3], ['CHAR(65)', 'A'], ['CODE("A")', 65], ['UNICHAR(9731)', '☃'], ['UNICODE("☃")', 9731], ['TEXT(0.25,"0%")', '25%'], ['TEXT(1234.5,"#,##0.00")', '1,234.50'], ['TEXT(DATE(2026,3,9),"yyyy-mm-dd")', '2026-03-09'],
  ['VALUE("1,234.5")', 1234.5], ['NUMBERVALUE("1.234,5",",",".")', 1234.5], ['FIXED(1234.567,1)', '1,234.6'], ['DOLLAR(-4)', '($4.00)'],
  ['YEAR(DATE(2026,3,9))', 2026], ['MONTH(DATE(2026,3,9))', 3], ['DAY(DATE(2026,3,9))', 9], ['DATE(1900,3,1)', 61], ['DATE(2026,1,1)', 46023], ['HOUR(TIME(13,5,7))', 13], ['MINUTE(TIME(13,5,7))', 5], ['SECOND(TIME(13,5,7))', 7], ['WEEKDAY(DATE(2026,3,9))', 2], ['WEEKNUM(DATE(2026,1,5))', 2], ['ISOWEEKNUM(DATE(2026,1,1))', 1],
  ['DAYS(DATE(2026,3,1),DATE(2026,2,1))', 28], ['DAYS360(DATE(2026,1,30),DATE(2026,2,28))', 28], ['DAY(EDATE(DATE(2026,1,31),1))', 28], ['DAY(EOMONTH(DATE(2024,1,5),1))', 29], ['DATEDIF(DATE(2020,5,1),DATE(2026,4,30),"y")', 5], ['NETWORKDAYS(DATE(2026,3,2),DATE(2026,3,13))', 10], ['DAY(WORKDAY(DATE(2026,3,6),1))', 9], ['YEARFRAC(DATE(2026,1,1),DATE(2026,7,1))', 0.5], ['DATEVALUE("2026-01-01")', 46023], ['TIMEVALUE("6:00 PM")', 0.75], ['TODAY()>46000', true], ['NOW()>46000', true],
  ['ROUND(PMT(0.01,12,1000),2)', -88.85], ['ROUND(FV(0.01,12,-100),2)', 1268.25], ['ROUND(PV(0.01,12,-100),2)', 1125.51], ['ROUND(NPER(0.01,-100,1000),2)', 10.59], ['ROUND(NPV(0.1,100,100),2)', 173.55], ['ROUND(IRR({-100,60,60}),3)', 0.131],
  ['1+2*3^2', 19], ['-2^2', 4], ['50%*4', 2], ['"a"&1&TRUE', 'a1TRUE'], ['1<"a"', true], ['"ABC"="abc"', true], ['{1,2;3,4}', 1], ['SUM({1,2;3,4})', 10], ['1/0', '#DIV/0!'], ['SQRT(-1)', '#NUM!'], ['NA()', '#N/A'], ['A1+B1', '#VALUE!'],
];

describe('formulas', () => {
  it('covers more than 80 functions and works each of these out', () => {
    expect(Object.keys(FUNCTIONS).length).toBeGreaterThan(180);
    const { editor, sheet } = book(DATA);
    put(editor, sheet, Object.fromEntries(CASES.map(([f], i) => [`F${i + 1}`, `=${f}`])));
    const got = CASES.map(([f], i) => [f, value(sheet, `F${i + 1}`)]);
    const want = CASES.map(([f, v]) => [f, typeof v === 'number' ? expect.closeTo(v, 6) : v]);
    expect(got).toEqual(want);
    expect(editor.report.unsupported).toEqual([]);
    expect(editor.report.circular).toEqual([]);
  });

  it('recalculates through a chain, across sheets, in the order the cells depend', () => {
    const { editor, sheet } = book({ A1: '1' }, ['Sheet1', 'Other data']);
    const other = editor.workbook.sheets[1];
    put(editor, sheet, { A4: "='Other data'!A1*2", A3: '=A2+1', A2: '=A1+1' });
    put(editor, other, { A1: '=Sheet1!A3+SUM(Sheet1!A1:A2)' });
    expect([value(sheet, 'A2'), value(sheet, 'A3'), value(other, 'A1'), value(sheet, 'A4')]).toEqual([2, 3, 6, 12]);
    put(editor, sheet, { A1: '10' });
    expect([value(sheet, 'A2'), value(sheet, 'A3'), value(other, 'A1'), value(sheet, 'A4')]).toEqual([11, 12, 33, 66]);
    editor.undo();
    expect(value(sheet, 'A4')).toBe(12);
    editor.redo();
    expect(value(sheet, 'A4')).toBe(66);
  });

  it('walks a very long chain without running out of stack', () => {
    const editor = new Editor(createWorkbook());
    const sheet = editor.workbook.sheets[0];
    editor.setCells(sheet, Array.from({ length: 20_000 }, (_, r) => (r ? { r, c: 0, formula: `A${r}+1` } : { r, c: 0, value: 1 })));
    expect(value(sheet, 'A20000')).toBe(20_000);
    editor.setInput(sheet, 0, 0, '5');
    expect(value(sheet, 'A20000')).toBe(20_004);
  });

  it('names circular references, and clears them once they are broken', () => {
    const { editor, sheet } = book({ A1: '=B1', B1: '=C1+1', C1: '=A1', D1: '=A1+1', E1: '=E1', F1: '5' });
    expect(editor.report.circular.sort()).toEqual(['Sheet1!A1', 'Sheet1!B1', 'Sheet1!C1', 'Sheet1!E1']);
    expect([value(sheet, 'A1'), value(sheet, 'D1')]).toEqual(['#CIRC!', '#CIRC!']);
    put(editor, sheet, { C1: '2', E1: '1' });
    expect(editor.report.circular).toEqual([]);
    expect([value(sheet, 'A1'), value(sheet, 'D1')]).toEqual([3, 4]);
  });

  it('keeps a formula it does not know, with its last value', () => {
    const wb = createWorkbook();
    wb.sheets[0].cells.set(keyOf(0, 1), { v: 42, f: 'CUBEVALUE("x",A1)', s: 0 });
    wb.sheets[0].cells.set(keyOf(0, 2), { v: 7, f: '[1]Book!A1', s: 0 });
    wb.sheets[0].cells.set(keyOf(0, 3), { v: null, f: 'B1+C1', s: 0 });
    const editor = new Editor(wb);
    editor.setInput(wb.sheets[0], 0, 0, '1');
    expect(value(wb.sheets[0], 'B1')).toBe(42);
    expect(value(wb.sheets[0], 'D1')).toBe(49);
    expect(editor.report.unsupported.sort()).toEqual(['Sheet1!B1', 'Sheet1!C1']);
    editor.insertRows(wb.sheets[0], 0);
    expect(at(wb.sheets[0], 'B2')).toMatchObject({ f: 'CUBEVALUE("x",A2)', v: 42 });
  });

  it('gives up rather than work for ever', () => {
    const { editor, sheet } = book({ A1: '=SUM(B1:XFD1048576)', A2: '=SUMPRODUCT(B:B,C:C)', XFD1048576: '1' });
    expect(['#NUM!', 1]).toContain(value(sheet, 'A1'));
    expect(editor.report.gaveUp || value(sheet, 'A2') !== null).toBe(true);
  });

  it('does not take a pattern as a regular expression, so no criterion can stall it', () => {
    const { sheet } = book({ A1: 'a'.repeat(3000), B1: `=COUNTIF(A1,"${'*a'.repeat(40)}*b")` });
    expect(value(sheet, 'B1')).toBe(0);
  });
});

describe('commands', () => {
  it('moves references with inserted and deleted rows and columns, and undoes it', () => {
    const { editor, sheet } = book({ A1: '1', A2: '2', A3: '3', B1: '=SUM(A1:A3)', C1: '=$A$2', D1: '=A3' }, ['Sheet1', 'Two']);
    const two = editor.workbook.sheets[1];
    put(editor, two, { A1: '=Sheet1!A2+1' });
    editor.insertRows(sheet, 1, 2);
    expect(at(sheet, 'B1')!.f).toBe('SUM(A1:A5)');
    expect(at(sheet, 'C1')!.f).toBe('$A$4');
    expect(at(two, 'A1')!.f).toBe('Sheet1!A4+1');
    expect(value(sheet, 'B1')).toBe(6);
    editor.deleteRows(sheet, 3, 1);
    expect([at(sheet, 'B1')!.f, at(sheet, 'C1')!.f, at(two, 'A1')!.f]).toEqual(['SUM(A1:A4)', '#REF!', '#REF!+1']);
    expect([value(sheet, 'B1'), value(sheet, 'C1')]).toEqual([4, '#REF!']);
    editor.undo();
    editor.undo();
    expect([at(sheet, 'B1')!.f, at(sheet, 'C1')!.f, at(two, 'A1')!.f, value(sheet, 'B1')]).toEqual(['SUM(A1:A3)', '$A$2', 'Sheet1!A2+1', 6]);
    editor.insertColumns(sheet, 0);
    expect(at(sheet, 'C1')!.f).toBe('SUM(B1:B3)');
    editor.deleteColumns(sheet, 1);
    expect(at(sheet, 'B1')!.f).toBe('SUM(#REF!)');
  });

  it('adds, renames, moves and deletes sheets', () => {
    const { editor, sheet } = book({ A1: '5' });
    const added = editor.addSheet('Totals');
    put(editor, added, { A1: '=Sheet1!A1*2' });
    editor.renameSheet(sheet, "Year's sales");
    expect(at(added, 'A1')!.f).toBe("'Year''s sales'!A1*2");
    editor.moveSheet(added, 0);
    expect(editor.workbook.sheets.map((s) => s.name)).toEqual(['Totals', "Year's sales"]);
    editor.deleteSheet(sheet);
    expect(value(added, 'A1')).toBe('#REF!');
    expect(() => editor.deleteSheet(added)).toThrow();
    expect(() => editor.addSheet('totals')).toThrow(/already/);
    expect(() => editor.renameSheet(added, 'a/b')).toThrow();
    editor.undo();
    expect(value(added, 'A1')).toBe(10);
    while (editor.canUndo) editor.undo();
    expect(editor.workbook.sheets.map((s) => s.name)).toEqual(['Sheet1']);
  });

  it('merges, formats, sizes, freezes, sorts and filters, each undoable', () => {
    const { editor, sheet } = book({ A1: 'name', B1: 'n', A2: 'b', B2: '2', A3: 'a', B3: '3', A4: 'c', B4: '1', C2: '=B2*10', C3: '=B3*10', C4: '=B4*10' });
    const all = { r1: 0, c1: 0, r2: 3, c2: 2 };
    editor.sort(sheet, all, [{ col: 0 }], { header: true });
    expect([value(sheet, 'A2'), value(sheet, 'A3'), value(sheet, 'A4'), value(sheet, 'C2'), value(sheet, 'C4')]).toEqual(['a', 'b', 'c', 30, 10]);
    expect(at(sheet, 'C2')!.f).toBe('B2*10');
    editor.filter(sheet, all, 0, ['b']);
    expect([sheet.rows.get(1)?.hidden, !!sheet.rows.get(2)?.hidden, sheet.rows.get(3)?.hidden]).toEqual([true, false, true]);
    editor.setStyle(sheet, { r1: 0, c1: 0, r2: 0, c2: 1 }, { bold: true, color: '#ff0000', fill: '#eeeeee', border: { bottom: { style: 'thin' } } });
    editor.setStyle(sheet, { r1: 1, c1: 1, r2: 3, c2: 1 }, { numFmt: '0.00' });
    expect(editor.workbook.styles[at(sheet, 'A1')!.s]).toMatchObject({ bold: true, color: '#ff0000' });
    // Only the row that is in sight gets the look; the two that the filter hides stay as they were.
    expect([editor.text(sheet, 1, 1), editor.text(sheet, 2, 1), editor.text(sheet, 3, 1)]).toEqual(['3', '2.00', '1']);
    editor.setColumnWidth(sheet, 0, 150);
    editor.freeze(sheet, 1, 0);
    editor.merge(sheet, { r1: 6, c1: 0, r2: 6, c2: 2 });
    expect(() => editor.merge(sheet, { r1: 6, c1: 1, r2: 7, c2: 1 })).toThrow(/merged/);
    expect([sheet.cols.get(0)?.size, sheet.frozen.rows, sheet.merges.length]).toEqual([150, 1, 1]);
    while (editor.canUndo) editor.undo();
    expect([sheet.cells.size, sheet.merges.length, sheet.frozen.rows, sheet.cols.size, sheet.filter]).toEqual([0, 0, 0, 0, undefined]);
  });

  it('keeps numbers written as text as text, and reads dates in the workbook date system', () => {
    const { editor, sheet } = book({ A1: '007', A2: "'12", A3: '12345678901234567890', A4: '2026-01-01', A5: '1.10', A6: '45%' });
    expect([value(sheet, 'A1'), value(sheet, 'A2'), value(sheet, 'A3'), value(sheet, 'A4'), value(sheet, 'A5'), value(sheet, 'A6')]).toEqual(['007', '12', '12345678901234567890', 46023, 1.1, 0.45]);
    expect(editor.text(sheet, 3, 0)).toBe('2026-01-01');
    const mac = createWorkbook();
    mac.date1904 = true;
    const other = new Editor(mac);
    other.setInput(mac.sheets[0], 0, 0, '2026-01-01');
    expect(mac.sheets[0].cells.get(0)!.v).toBe(46023 - 1462);
    expect(other.text(mac.sheets[0], 0, 0)).toBe('2026-01-01');
  });
});
