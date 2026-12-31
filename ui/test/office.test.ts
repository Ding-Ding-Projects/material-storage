import { describe, it, expect } from 'vitest';
import { convert, convertParquet, unpackZst } from '../src/tools/convert/convert';
import { writeZip } from '../src/tools/convert/archive';
import { readXlsx, writeXlsx } from '../src/tools/convert/office';
import { detect } from '../src/tools/convert/catalog';
// @ts-ignore a plain module of the desktop tests
import { ROWS } from '../../desktop/test/rows-parquet.mjs';

const b = (s: string) => new TextEncoder().encode(s);
const t = (x: Uint8Array) => new TextDecoder().decode(x);
const NOTE = '# Title *one*\n\nHello **bold** and *slanted* and ~~gone~~ with a [link](https://huggingface.co/docs).\n\n## Second\n\n- one\n- two\n  - inner **x**\n    1. deep\n- three\n\n1. first\n2. second\n\n| Name | Count |\n| --- | --- |\n| café | 3 |\n| a\\|b | 4 |\n\n> quoted\n\n```\nlet x = 1;\n```\n\n香港 end.\n';

describe('office files', () => {
  it('Markdown becomes Word and comes back the same, tables, nested lists and all', () => {
    const word = convert(b(NOTE), 'a.md', 'markdown', 'docx');
    expect(word.name).toBe('a.docx');
    expect(detect(word.bytes, 'a.docx').id).toBe('docx');
    expect(t(convert(word.bytes, 'a.docx', 'docx', 'markdown').bytes)).toBe(NOTE);
    expect(t(convert(word.bytes, 'a.docx', 'docx', 'text').bytes)).toContain('Name\tCount\n');
  });
  it('plain text with marks stays plain text in Word', () => {
    const word = convert(b('# not a heading\n1. not a list *x* <b>'), 'a.txt', 'text', 'docx');
    expect(t(convert(word.bytes, 'a.docx', 'docx', 'text').bytes).trim()).toBe('# not a heading\n1. not a list *x* <b>');
  });
  it('reads OpenDocument, e-books and rich text, and runs nothing from them', () => {
    const odt = writeZip({ 'content.xml': b('<office:document-content xmlns:office="o" xmlns:text="t" xmlns:style="s" xmlns:fo="f"><office:automatic-styles><style:style style:name="T1"><style:text-properties fo:font-weight="bold"/></style:style></office:automatic-styles><office:body><office:text><text:h text:outline-level="2">Head</text:h><text:p>A<text:s text:c="2"/><text:span text:style-name="T1">b</text:span></text:p></office:text></office:body></office:document-content>') });
    expect(t(convert(odt, 'a.odt', 'odt', 'markdown').bytes)).toBe('## Head\n\nA **b**\n');
    const epub = writeZip({ 'META-INF/container.xml': b('<container><rootfiles><rootfile full-path="O/b.opf"/></rootfiles></container>'), 'O/b.opf': b('<package><manifest><item id="a" href="t/one.xhtml"/><item id="p" href="i/p.png"/></manifest><spine><itemref idref="a"/></spine></package>'), 'O/i/p.png': new Uint8Array([1, 2, 3]), 'O/t/one.xhtml': b('<html><head><title>no</title></head><body><div><h1>One</h1><script>alert(1)</script><p onclick="x()">Hi <a href="javascript:x()">there</a> <img src="../i/p.png" alt="pic"/></p></div></body></html>') });
    const page = t(convert(epub, 'a.epub', 'epub', 'html').bytes);
    expect(page).toContain('<h1>One</h1>'); expect(page).toContain('data:image/png;base64,AQID');
    expect(page).not.toMatch(/alert|onclick|javascript:/);
    expect(t(convert(b("{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}{\\b Bold} it\\'92s \\u39321?\\par two\\par}"), 'a.rtf', 'rtf', 'markdown').bytes)).toBe('**Bold** it’s 香\n\ntwo\n');
  });
  it('tables go into Excel with their kinds and come back, dates as dates', () => {
    const rows = [['name', 'n', 'yes'], ['=1+1', 1.5, true], ['香\n港', -3, false]];
    expect(readXlsx(writeXlsx(rows))[0].rows).toEqual(rows);
    const x = convert(b('[{"a":1,"b":"x"},{"a":null,"b":"007"}]'), 'a.json', 'json', 'xlsx');
    expect(JSON.parse(t(convert(x.bytes, 'a.xlsx', 'xlsx', 'json').bytes))).toEqual([{ a: 1, b: 'x' }, { a: null, b: '007' }]);
    const dated = writeZip({ 'xl/workbook.xml': b('<workbook><sheets><sheet name="S" r:id="r1"/></sheets></workbook>'), 'xl/_rels/workbook.xml.rels': b('<Relationships><Relationship Id="r1" Target="worksheets/s.xml"/></Relationships>'), 'xl/styles.xml': b('<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>'), 'xl/worksheets/s.xml': b('<worksheet><sheetData><row r="1"><c r="B1" t="inlineStr"><is><t>when</t></is></c></row><row r="3"><c r="B3" s="1"><v>46382</v></c></row></sheetData></worksheet>') });
    expect(readXlsx(dated)[0].rows).toEqual([[null, 'when'], [], [null, '2026-12-26']]);
  });
  it('Parquet and Zstandard are read', async () => {
    const csv = await convertParquet(new Uint8Array(ROWS), 'r.parquet', 'csv');
    expect(t(csv.bytes).trim().split('\n').length).toBe(41);
    expect(csv.name).toBe('r.csv');
    // "hello" as one raw Zstandard block.
    expect(t(unpackZst(new Uint8Array([0x28, 0xb5, 0x2f, 0xfd, 0x20, 5, 0x29, 0, 0, 0x68, 0x65, 0x6c, 0x6c, 0x6f])))).toBe('hello');
    expect(() => unpackZst(b('not packed at all'))).toThrow(/damaged/);
  });
});
