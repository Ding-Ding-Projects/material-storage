// Times and durations in sheets, XML with namespace prefixes, notes that are not content, and rich text in
// code pages other than the Western one. All files are made up here.
import { describe, expect, it } from 'vitest';
import { load, Preview } from '../src/files/preview/load';
import { shows } from '../src/files/kinds';
import { b, src, zip } from './preview-kit';

const open = <K extends Preview['as']>(name: string, data: Uint8Array, _as: K) => load(src(name, data), shows(name)) as Promise<Extract<Preview, { as: K }>>;

/** A one-sheet workbook. `formats` are number format ids or format codes; each value is shown with the one in its place. */
function workbook(cells: [format: number | string, value: number][], p = '', extra = '') {
  const t = p ? `${p}:` : '', ns = p ? ` xmlns:${p}="urn:main"` : '';
  const codes = cells.map(([f], i) => (typeof f === 'string' ? { id: 200 + i, code: f } : { id: f, code: '' }));
  return zip({
    'xl/workbook.xml': `<${t}workbook${ns}><${t}workbookPr/><${t}sheets><${t}sheet name="One" r:id="r1"/></${t}sheets></${t}workbook>`,
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Target="worksheets/a.xml"/></Relationships>',
    'xl/styles.xml': `<${t}styleSheet${ns}><${t}numFmts>${codes.filter((c) => c.code).map((c) => `<${t}numFmt numFmtId="${c.id}" formatCode="${c.code.replace(/"/g, '&quot;')}"/>`).join('')}</${t}numFmts><${t}cellXfs>${codes.map((c) => `<${t}xf numFmtId="${c.id}"/>`).join('')}</${t}cellXfs></${t}styleSheet>`,
    'xl/worksheets/a.xml': `<${t}worksheet${ns}><${t}sheetData>${cells.map(([, v], i) => `<${t}row r="${i + 1}"><${t}c r="A${i + 1}" s="${i}"><${t}v>${v}</${t}v></${t}c></${t}row>`).join('')}</${t}sheetData>${extra}</${t}worksheet>`,
  });
}
const column = async (data: Uint8Array) => (await open('a.xlsx', data, 'sheet')).sheets[0].rows.map((r) => r[0]);

describe('Excel times and durations', () => {
  it('shows a time of day without a date', async () => {
    expect(await column(workbook([['h:mm', 0.375], [20, 0.375], [18, 0.75], ['hh:mm:ss', 0.5], [19, 0.375], [21, 0.375], ['h:mm AM/PM', 46382.25], ['[$-409]h:mm;@', 0.375]])))
      .toEqual(['09:00', '09:00', '18:00', '12:00:00', '09:00:00', '09:00:00', '06:00', '09:00']);
  });
  it('shows a duration as hours, minutes or seconds that go on past a day', async () => {
    expect(await column(workbook([['[h]:mm', 1.5625], [46, 1.5625], ['[mm]:ss', 0.0625], ['[ss]', 0.001], ['[h]:mm', -0.5]])))
      .toEqual(['37:30', '37:30:00', '90:00', '86', '-12:00']);
  });
  it('shows minutes and seconds, with tenths where asked', async () => {
    expect(await column(workbook([[45, 90.5 / 86400], [47, 90.5 / 86400], ['mm:ss', 61 / 86400]]))).toEqual(['00:01:31', '00:01:30.5', '00:01:01']);
  });
  it('still shows dates as dates, and plain numbers as numbers', async () => {
    expect(await column(workbook([['yyyy-mm-dd', 46382], ['d/m/yy h:mm', 46382.375], ['mmm', 46382], [27, 46382], [57, 46382], ['0.00" hours"', 7.5], ['#,##0_d;[Red]-#,##0', 12], ['0.00E+00', 5]])))
      .toEqual(['2026-12-26', '2026-12-26 09:00:00', '2026-12-26', '2026-12-26', '2026-12-26', '7.5', '12', '5']);
  });
});

describe('Excel XML with a namespace prefix', () => {
  it('reads a prefixed workbook, shared and inline words included', async () => {
    const data = zip({
      'xl/workbook.xml': '<x:workbook xmlns:x="urn:main"><x:workbookPr date1904="1"/><x:sheets><x:sheet name="Ledger" d3p1:id="r1" xmlns:d3p1="urn:rel"/></x:sheets></x:workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Target="worksheets/a.xml"/></Relationships>',
      'xl/sharedStrings.xml': '<x:sst xmlns:x="urn:main"><x:si><x:t>name</x:t></x:si></x:sst>',
      'xl/styles.xml': '<x:styleSheet xmlns:x="urn:main"><x:cellXfs><x:xf numFmtId="0"/><x:xf numFmtId="14"/></x:cellXfs></x:styleSheet>',
      'xl/worksheets/a.xml': '<x:worksheet xmlns:x="urn:main"><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1" t="inlineStr"><x:is><x:t>Chan</x:t></x:is></x:c><x:c r="C1" s="1"><x:v>0</x:v></x:c></x:row></x:sheetData></x:worksheet>',
    });
    const p = await open('a.xlsx', data, 'sheet');
    expect(p.sheets).toEqual([{ name: 'Ledger', rows: [['name', 'Chan', '1904-01-01']], more: false }]);
  });
  it('reads the start of a prefixed sheet and word list too large to read whole', async () => {
    const row = (i: number) => `<x:row r="${i}"><x:c r="A${i}" t="s"><x:v>0</x:v></x:c><x:c r="B${i}"><x:v>${'7'.repeat(60)}</x:v></x:c></x:row>`;
    const data = zip({
      'xl/workbook.xml': '<x:workbook><x:sheets><x:sheet name="Big" r:id="r1"/></x:sheets></x:workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Target="worksheets/a.xml"/></Relationships>',
      'xl/sharedStrings.xml': `<x:sst><x:si><x:t>first</x:t></x:si>${'<x:si><x:t>more words to fill the list</x:t></x:si>'.repeat(200_000)}</x:sst>`,
      'xl/styles.xml': '<x:styleSheet/>',
      'xl/worksheets/a.xml': `<x:worksheet><x:sheetData>${Array.from({ length: 20_000 }, (_, i) => row(i + 1)).join('')}</x:sheetData></x:worksheet>`,
    });
    const p = await open('a.xlsx', data, 'sheet');
    expect(p.sheets[0].rows.length).toBe(200); expect(p.sheets[0].rows[0][0]).toBe('first'); expect(p.sheets[0].more).toBe(true);
  });
  it('takes rows from the sheet data only, not from where a drawing is anchored', async () => {
    const anchor = '<controls><control><from><xdr:col>1</xdr:col><xdr:row>5</xdr:row></from></control></controls>';
    expect(await column(workbook([[0, 1]], '', anchor))).toEqual(['1']);
    expect((await open('a.xlsx', workbook([[0, 1]], 'x', anchor), 'sheet')).sheets[0].more).toBe(false);
  });
  it('leaves the reading guide of East Asian words out of the cell', async () => {
    const data = zip({
      'xl/workbook.xml': '<workbook><sheets><sheet name="A" r:id="r1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Target="a.xml"/></Relationships>',
      'xl/sharedStrings.xml': '<sst><si><t>東京</t><rPh sb="0" eb="2"><t>トウキョウ</t></rPh></si></sst>',
      'xl/styles.xml': '<styleSheet/>',
      'xl/a.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row></sheetData></worksheet>',
    });
    expect(await column(data)).toEqual(['東京']);
  });
});

describe('OpenDocument notes are not content', () => {
  const ods = (cell: string) => open('a.ods', zip({ 'content.xml': `<office:document-content><office:body><office:spreadsheet><table:table table:name="T"><table:table-row>${cell}</table:table-row></table:table></office:spreadsheet></office:body></office:document-content>` }), 'sheet').then((p) => p.sheets[0].rows);
  const note = '<office:annotation><dc:creator>A</dc:creator><text:p>ask Bob, maybe 9</text:p></office:annotation>';
  it('leaves a cell comment and a drawing on a cell out of the value', async () => {
    expect(await ods(`<table:table-cell office:value="5">${note}<text:p>5</text:p><draw:frame><draw:text-box><text:p>a box</text:p></draw:text-box></draw:frame></table:table-cell>`)).toEqual([['5']]);
    expect(await ods(`<table:table-cell>${note}</table:table-cell><table:table-cell><text:p>b<office:annotation><text:p>inside</text:p></office:annotation></text:p></table:table-cell>`)).toEqual([['', 'b']]);
  });
  it('reads the start of a sheet too large to read whole', async () => {
    const rows = await ods(`<table:table-cell><text:p>x</text:p></table:table-cell></table:table-row>${`<table:table-row><table:table-cell>${note}<text:p>${'y'.repeat(200)}</text:p></table:table-cell></table:table-row>`.repeat(40_000)}<table:table-row>`);
    expect(rows.length).toBe(200); expect(rows[1]).toEqual(['y'.repeat(200)]);
  });
  it('keeps the spaces, tabs and line breaks a cell holds', async () => {
    expect(await ods('<table:table-cell><text:p>a<text:s text:c="3"/>b<text:tab/>c<text:line-break/>d</text:p></table:table-cell>')).toEqual([['a   b\tc\nd']]);
  });
  it('leaves speaker notes and comments off a slide', async () => {
    const data = zip({ 'content.xml': `<office:document-content><office:body><office:presentation><draw:page>${note}<draw:frame><draw:text-box><text:p>Title</text:p></draw:text-box></draw:frame><presentation:notes><draw:frame><draw:text-box><text:p>say this aloud</text:p></draw:text-box></draw:frame></presentation:notes></draw:page></office:presentation></office:body></office:document-content>` });
    expect((await open('a.odp', data, 'slides')).deck.slides).toEqual([{ lines: ['Title'], pictures: [] }]);
  });
});

describe('rich text in other code pages', () => {
  const html = async (rtf: string | Uint8Array) => (await open('a.rtf', typeof rtf === 'string' ? b(rtf) : rtf, 'doc')).html.trim();
  it('reads Traditional Chinese from code page 950', async () => {
    expect(await html("{\\rtf1\\ansi\\ansicpg950 \\'a4\\'a4\\'a4\\'e5 ok}")).toBe('<p>中文 ok</p>');
  });
  it('takes a second byte written as a letter, a brace or a backslash, and one after a line break', async () => {
    // A4 40 is 一, B3 5C is 許, B1 7B is 惋, A4 A4 is 中.
    expect(await html("{\\rtf1\\ansi\\ansicpg950 \\'a4@\\'b3\\\\\\'b1\\{\\'a4\r\n\\'a4}")).toBe('<p>一許惋中</p>');
  });
  it('follows the character set of each font', async () => {
    const rtf = "{\\rtf1\\ansi\\ansicpg950\\deff0{\\fonttbl{\\f0\\fnil\\fcharset136 PMingLiU;}{\\f1\\fswiss\\fcharset0 Arial;}{\\f2\\fnil\\fcharset134 SimSun;}}\\f0 \\'a4\\'a4 {\\f1 caf\\'e9} \\'a4\\'e5 \\f2 \\'d6\\'d0\\plain  \\'a4\\'a4}";
    expect(await html(rtf)).toBe('<p>中 café 文 中 中</p>');
  });
  it('reads Chinese in a Western document by the font alone', async () => {
    expect(await html("{\\rtf1\\ansi\\ansicpg1252{\\fonttbl{\\f0\\fcharset0 Arial;}{\\f1\\fcharset136 MingLiU;}}\\f0 \\'93hi\\'94 \\f1\\'a4\\'a4}")).toBe('<p>“hi” 中</p>');
  });
  it('drops the bytes that stand in for a Unicode letter', async () => {
    expect(await html("{\\rtf1\\ansi\\ansicpg950\\uc2\\u20013\\'a4\\'a4\\u25991\\'a4\\'e5 ok}")).toBe('<p>中文 ok</p>');
  });
  it('reads bytes written as they are, without the escape', async () => {
    const head = b('{\\rtf1\\ansi\\ansicpg950 '), data = new Uint8Array([...head, 0xa4, 0xa4, 0xa4, 0xe5, 0x7d]);
    expect(await html(data)).toBe('<p>中文</p>');
  });
});
