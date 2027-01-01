// @vitest-environment jsdom
// Each kind of preview, read from files made here.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { load, Preview } from '../src/files/preview/load';
import { safeHtml, framePage } from '../src/files/preview/doc';
import { textOf } from '../src/files/preview/sniff';
import { shows } from '../src/files/kinds';
import { pack, writeTar } from '../src/tools/convert/archive';
import { convert } from '../src/tools/convert/convert';
import { markdownToDocx } from '../src/tools/convert/office';
import { b, blobAddresses, book, noise, PNG, src, zip } from './preview-kit';
// @ts-ignore a plain module of the desktop tests
import { ROWS } from '../../desktop/test/rows-parquet.mjs';

blobAddresses();
const open = <K extends Preview['as']>(name: string, data: Uint8Array, _as: K) => load(src(name, data), shows(name)) as Promise<Extract<Preview, { as: K }>>;

describe('which way a file is shown', () => {
  it('has a way for every name', () => {
    expect(['a.xlsx', 'a.pptx', 'a.zip', 'a.cr2', 'a.eml', 'a.ttf', 'a.csv', 'a.svg', 'a.heic', 'a.mkv', 'a.docx', 'a.nothing', 'README'].map(shows))
      .toEqual(['sheet', 'slides', 'archive', 'raw', 'mail', 'font', 'text', 'picture', 'picture', 'video', 'office', 'sniff', 'sniff']);
  });
});

describe('sheets', () => {
  it('reads Excel: tabs, shared words, dates, and only the first rows and columns', async () => {
    const p = await open('a.xlsx', book(500), 'sheet');
    expect(p.sheets.map((s) => s.name)).toEqual(['First', '<Second>']);
    expect(p.sheets[0].rows[0]).toEqual(['name', '', '<img src=x onerror=alert(1)>']);
    expect(p.sheets[0].rows[1]).toEqual(['Chan', '2026-12-26', '']);
    expect(p.sheets[0].rows.length).toBe(200);
    // A later sheet is read when its tab is opened.
    await p.open!(1);
    expect(p.sheets[1].rows).toEqual([['7']]);
    expect(p.note).toContain('200');
  });
  it('reads the start of a sheet too large to read whole', async () => {
    const p = await open('a.xlsx', book(40_000), 'sheet');
    expect(p.sheets[0].rows.length).toBe(200); expect(p.sheets[0].more).toBe(true);
  });
  it('reads OpenDocument sheets with repeated cells and rows', async () => {
    const cell = (t: string, more = '') => `<table:table-cell${more}><text:p>${t}</text:p></table:table-cell>`;
    const p = await open('a.ods', zip({ 'content.xml': `<office:document-content><office:body><office:spreadsheet><table:table table:name="T"><table:table-row>${cell('a', ' table:number-columns-repeated="2"')}<table:table-cell table:number-columns-repeated="1000000"/></table:table-row><table:table-row table:number-rows-repeated="3"><table:table-cell/></table:table-row><table:table-row>${cell('z')}</table:table-row><table:table-row table:number-rows-repeated="1048000"><table:table-cell/></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>` }), 'sheet');
    expect(p.sheets[0].rows).toEqual([['a', 'a'], ['', ''], ['', ''], ['', ''], ['z', '']]);
  });
  it('reads Parquet', async () => {
    const p = await open('r.parquet', new Uint8Array(ROWS), 'sheet');
    expect(p.sheets[0].rows.length).toBe(41);
  });
  it('says damaged for a broken workbook and Parquet file', async () => {
    await expect(load(src('a.xlsx', b('not a zip at all, only words')), 'sheet')).rejects.toThrow(/damaged/);
    await expect(load(src('a.parquet', noise(400)), 'sheet')).rejects.toThrow(/damaged/);
  });
});

describe('why the viewer reads these itself', () => {
  it('the converter has no web page for Excel, OpenDocument sheets or PowerPoint', async () => {
    for (const [name, data] of [['a.xlsx', book(2)], ['a.ods', zip({ 'content.xml': '<a/>' })], ['a.pptx', zip({ 'ppt/presentation.xml': '<a/>' })]] as const) await expect((async () => convert(data, name, name.slice(2), 'html'))()).rejects.toThrow();
  });
});

describe('slides and documents', () => {
  it('reads the words and pictures of PowerPoint in the order shown', async () => {
    const slide = (t: string, pic = '') => `<p:sld><p:cSld><a:p><a:r><a:t>${t}</a:t></a:r></a:p>${pic}</p:cSld></p:sld>`;
    const p = await open('a.pptx', zip({
      'ppt/presentation.xml': '<p:presentation><p:sldIdLst><p:sldId r:id="b"/><p:sldId r:id="a"/></p:sldIdLst></p:presentation>',
      'ppt/_rels/presentation.xml.rels': '<Relationships><Relationship Id="a" Target="slides/slide1.xml"/><Relationship Id="b" Target="slides/slide2.xml"/></Relationships>',
      'ppt/slides/slide1.xml': slide('one'), 'ppt/slides/slide2.xml': slide('two', '<a:blip r:embed="i"/><a:blip r:embed="far"/>'),
      'ppt/slides/_rels/slide2.xml.rels': '<Relationships><Relationship Id="i" Target="../media/p.png"/><Relationship Id="far" TargetMode="External" Target="https://example.com/x.png"/></Relationships>',
      'ppt/media/p.png': PNG,
    }), 'slides');
    expect(p.deck.slides.map((s) => s.lines)).toEqual([['two'], ['one']]);
    expect(p.deck.slides[0].pictures).toEqual([expect.stringMatching(/^data:image\/png;base64,/)]);
  });
  it('reads OpenDocument slides', async () => {
    const p = await open('a.odp', zip({ 'content.xml': '<office:document-content><office:body><office:presentation><draw:page><draw:frame><draw:text-box><text:p>Hello</text:p></draw:text-box></draw:frame><draw:frame><draw:image xlink:href="Pictures/p.png"/></draw:frame></draw:page></office:presentation></office:body></office:document-content>', 'Pictures/p.png': PNG }), 'slides');
    expect(p.deck.slides).toEqual([{ lines: ['Hello'], pictures: [expect.stringContaining('data:image/png')] }]);
  });
  it('shows rich text, Word and e-books as cleaned pages', async () => {
    expect((await open('a.rtf', b('{\\rtf1\\ansi {\\b Bold}\\par}'), 'doc')).html).toContain('<strong>Bold</strong>');
    expect((await open('a.docx', markdownToDocx('# Head\n\ntext'), 'doc')).html).toContain('<h1>Head</h1>');
    const epub = await open('a.epub', zip({ 'META-INF/container.xml': '<container><rootfiles><rootfile full-path="b.opf"/></rootfiles></container>', 'b.opf': '<package><manifest><item id="a" href="one.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>', 'one.xhtml': '<html><body><p>Page one<script>alert(1)</script></p></body></html>' }), 'doc');
    expect(epub.html).toContain('Page one'); expect(epub.html).not.toContain('alert');
    await expect(load(src('a.docx', b('nothing')), 'office')).rejects.toThrow(/damaged/);
  });
  it('lets no script, remote picture or link through', () => {
    const out = safeHtml('<p onclick="x()">a<img src="https://example.com/t.gif"><img src="data:image/svg+xml;base64,AAAA"><a href="https://example.com/">go</a><iframe src="x"></iframe><meta http-equiv="refresh" content="0;url=x"><style>@import "x"</style><form action="x"><input></form></p>');
    expect(out).not.toMatch(/onclick|<img|<iframe|<meta|<style|<form|<input|href=/);
    expect(out).toContain('title="https://example.com/"');
    expect(framePage(out, { color: 'red;}</style>', background: '', line: '' })).toContain("default-src 'none'; img-src data:; style-src 'unsafe-inline'");
    expect(framePage(out, { color: 'red;}</style>', background: '', line: '' })).not.toContain('red;}');
  });
});

describe('archives', () => {
  it('lists a ZIP from its end, reading little of it', async () => {
    const s = src('a.zip', zip({ 'big.bin': noise(2_000_000), 'dir/a.txt': 'hi' }));
    const p = await load(s, 'archive') as Extract<Preview, { as: 'list' }>;
    expect(p.list.entries.map((e) => [e.name, e.size])).toEqual([['big.bin', 2_000_000], ['dir/a.txt', 2]]);
    expect(s.asked).toBeLessThan(80_000);
  });
  it('lists a ZIP with bytes put in front, and says damaged for a cut one', async () => {
    const z = zip({ 'a.txt': 'hi' }), longer = new Uint8Array(z.length + 100); longer.set(z, 100);
    expect((await open('a.jar', longer, 'list')).list.total).toBe(1);
    await expect(load(src('a.apk', z.subarray(0, z.length - 30)), 'archive')).rejects.toThrow(/damaged/);
  });
  it('lists TAR header by header, and packed TAR and single files', async () => {
    const long = `${'d/'.repeat(60)}long.txt`, tar = writeTar({ 'big.bin': noise(1_000_000), 'a.txt': b('hello'), [long]: b('x') });
    const s = src('a.tar', tar), p = await load(s, 'archive') as Extract<Preview, { as: 'list' }>;
    expect(p.list.entries.map((e) => e.name)).toEqual(['big.bin', 'a.txt', long]);
    expect(s.asked).toBeLessThan(200_000);
    for (const name of ['a.tar.gz', 'a.tgz']) expect((await open(name, pack(tar), 'list')).list.total).toBe(3);
    const one = await open('notes.txt.gz', pack(noise(70_000)), 'list');
    expect(one.list.entries).toEqual([{ name: 'notes.txt', size: 70_000, time: 0, dir: false }]);
    await expect(load(src('a.tar', noise(2000)), 'archive')).rejects.toThrow(/damaged/);
  });
  it('lists a 7z made by 7-Zip itself, whose list is packed', async () => {
    const need = createRequire(join(__dirname, '../../core/package.json'));
    const make = need('7z-wasm'), wasmBinary = readFileSync(join(dirname(need.resolve('7z-wasm')), '7zz.wasm'));
    const z = await (make.default ?? make)({ wasmBinary, print: () => {}, printErr: () => {} }), fs = z.FS;
    fs.mkdir('/in'); fs.mkdir('/in/folder'); fs.writeFile('/in/empty.txt', new Uint8Array(0));
    for (let i = 0; i < 30; i++) fs.writeFile(`/in/folder/a rather long file name ${i}.txt`, b('same words '.repeat(i + 1)));
    fs.chdir('/in'); z.callMain(['a', '/out.7z', '.']);
    const data = fs.readFile('/out.7z'), p = await open('a.7z', data, 'list');
    expect(p.list.total).toBe(32);
    expect(p.list.entries.find((e) => e.name === 'folder/a rather long file name 4.txt')).toMatchObject({ size: 55, dir: false });
    expect(p.list.entries.find((e) => e.name === 'empty.txt')).toMatchObject({ size: 0, dir: false });
    expect(p.list.entries.find((e) => e.name === 'folder')?.dir).toBe(true);
    fs.chdir('/in'); z.callMain(['a', '/locked.7z', '-psecret', '-mhe=on', '.']);
    await expect(load(src('a.7z', fs.readFile('/locked.7z')), 'archive')).rejects.toThrow(/password/);
    await expect(load(src('a.7z', data.subarray(0, data.length - 9)), 'archive')).rejects.toThrow(/damaged/);
  }, 60_000);
});

const jpeg = (fill: number, kind = 0xc0) => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, kind, 0, 4, 0, 0, 0xff, 0xda, 0, 2, ...Array(fill).fill(7), 0xff, 0xd9]);

describe('pictures the camera keeps', () => {
  it('takes the largest drawable JPEG a TIFF list points to', async () => {
    const small = jpeg(10), large = jpeg(200), lossless = jpeg(900, 0xc3);
    const out = new Uint8Array(4000), v = new DataView(out.buffer);
    out.set([0x49, 0x49, 42, 0]); v.setUint32(4, 8, true);
    const list = (at: number, entries: [number, number, number][], next: number) => { v.setUint16(at, entries.length, true); entries.forEach(([tag, count, value], i) => { const e = at + 2 + i * 12; v.setUint16(e, tag, true); v.setUint16(e + 2, 4, true); v.setUint32(e + 4, count, true); v.setUint32(e + 8, value, true); }); v.setUint32(at + 2 + entries.length * 12, next, true); };
    list(8, [[0x201, 1, 500], [0x202, 1, small.length]], 100);
    list(100, [[0x103, 1, 6], [0x111, 1, 1500], [0x117, 1, lossless.length], [0x14a, 1, 200]], 0);
    list(200, [[0x201, 1, 800], [0x202, 1, large.length]], 0);
    out.set(small, 500); out.set(large, 800); out.set(lossless, 1500);
    const p = await open('a.nef', out, 'image');
    expect(p.url).toMatch(/^blob:/); expect(p.note).toContain('camera');
    const { insideRaw } = await import('../src/files/preview/photo');
    expect((await insideRaw(src('a.nef', out)))?.length).toBe(large.length);
    // No list to go by: it is looked for.
    expect((await insideRaw(src('a.cr3', Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, ...small, 0, ...large, 9]))))?.length).toBe(large.length);
  });
});

describe('mail, fonts, unknown files', () => {
  it('reads an e-mail with encoded words, parts and an attachment', async () => {
    const eml = ['From: =?utf-8?B?6Zmz5aSn5paH?= <a@example.com>', 'Subject: =?utf-8?Q?Hello_there?=', 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="x"', '', '--x', 'Content-Type: multipart/alternative; boundary=y', '', '--y', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: quoted-printable', '', 'caf=C3=A9', '--y', 'Content-Type: text/html', '', '<p>hi<img src="https://example.com/t.gif"></p>', '--y--', '--x', 'Content-Type: application/pdf', 'Content-Disposition: attachment; filename="bill.pdf"', 'Content-Transfer-Encoding: base64', '', 'JVBERg==', '--x--', ''].join('\r\n');
    const p = await open('a.eml', b(eml), 'mail');
    expect(p.mail.head).toEqual([['Subject', 'Hello there'], ['From', '陳大文 <a@example.com>']]);
    expect(p.mail.text).toBe('café');
    expect(p.mail.html).toBe('<p>hi</p>');
    expect(p.mail.files).toEqual([{ name: 'bill.pdf', size: 4 }]);
    await expect(load(src('a.eml', noise(300)), 'mail')).rejects.toThrow(/damaged/);
  });
  it('reads the names of a font', async () => {
    const family = [0, 77, 0, 121], out = new Uint8Array(12 + 16 + 18 + family.length), v = new DataView(out.buffer);
    v.setUint32(0, 0x00010000); v.setUint16(4, 1); v.setUint32(12, 0x6e616d65); v.setUint32(20, 28);
    v.setUint16(30, 1); v.setUint16(32, 18); v.setUint16(34, 3); v.setUint16(40, 1); v.setUint16(42, family.length); out.set(family, 46);
    expect((await open('a.ttf', out, 'font')).names).toEqual([['Family', 'My']]);
    await expect(load({ ...src('a.otf', out), size: 40 << 20 }, 'font')).rejects.toThrow(/too large/);
  });
  it('knows an unknown file by its first bytes and shows its start in hex', async () => {
    const p = await open('tool.bin', Uint8Array.from([0x4d, 0x5a, 0, 0, 1, 2, 3]), 'card');
    expect(p.kind).toContain('Windows program'); expect(p.hex).toContain('000000  4d 5a 00 00');
    expect((await open('notes', b('just words\nand more'), 'text')).text).toContain('just words');
    expect((await open('picture.dat', PNG, 'again')).how).toBe('picture');
    expect((await open('thing.dat', zip({ 'a': 'b' }), 'list')).list.total).toBe(1);
    expect((await load(src('a.ts', Uint8Array.from([0x47, 0, 0, 0])), 'text')).as).toBe('card');
  });
  it('says when a file is empty', async () => {
    expect((await load(src('a.xlsx', new Uint8Array(0)), 'sheet')).as).toBe('empty');
    expect(await load(src('a.txt', new Uint8Array(0)), 'text')).toMatchObject({ as: 'text', text: '', editable: true });
  });
});

describe('text', () => {
  it('reads only the start of a very large one, and does not let it be changed', async () => {
    const s = src('a.log', new Uint8Array(6 << 20).fill(97)), p = await load(s, 'text') as Extract<Preview, { as: 'text' }>;
    expect(p.editable).toBe(false); expect(p.text.length).toBe(1 << 20); expect(p.note).toContain('Only its first');
    expect(s.asked).toBe(1 << 20);
  });
  it('does not let text in other letters be saved over', async () => {
    expect(await load(src('a.txt', Uint8Array.from([99, 97, 102, 0xe9])), 'text')).toMatchObject({ text: 'café', editable: false });
    expect(textOf(Uint8Array.from([0xff, 0xfe, 65, 0]))?.text).toBe('A');
  });
  it('colours source code', async () => {
    expect(((await load(src('a.json', b('{"a":1}')), 'text')) as Extract<Preview, { as: 'text' }>).lines?.join('')).toContain('hljs-');
  });
});
