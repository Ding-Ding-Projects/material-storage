// @vitest-environment jsdom
// What reaches the window is limited in one place for every kind of file: a total of elements and letters,
// counted over all slides, sheets and pages. What is left out is said. Text kept for changing stays whole.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { zipSync } from 'fflate';
import { useDoor } from '../src/files/client';
import { view } from '../src/files/viewer';
import { load } from '../src/files/preview/load';
import { shows } from '../src/files/kinds';
import { settings } from '../src/settings';
import { b, blobAddresses, src, zip } from './preview-kit';

blobAddresses();
const files = new Map<string, Uint8Array>(), writes: { id: string; text: string }[] = [];
useDoor({ on: () => () => {}, call: async (op, o: any) => {
  if (op === 'item') { const d = files.get(o.id)!; return { value: { id: o.id, name: o.id, size: d.length, mtime: 0 } }; }
  if (op === 'write') { writes.push(o); files.set(o.id, b(o.text)); return { value: { id: o.id } }; }
  if (op !== 'read') return { value: undefined };
  const d = files.get(o.id)!, from = o.from ?? 0;
  return { value: d.slice(from, o.length === undefined ? d.length : from + o.length) };
} });
const $ = <T extends Element = HTMLElement>(q: string) => document.querySelector<T & HTMLElement>(q)!;
const until = <T extends Element = HTMLElement>(q: string) => vi.waitFor(() => { const e = document.querySelector<T & HTMLElement>(q); if (!e) throw new Error(`no ${q}`); return e; }, { timeout: 20_000 });
const press = (key: string, ctrlKey = false) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey, bubbles: true, cancelable: true }));
const see = (name: string, data: Uint8Array) => { files.set(name, data); view({ id: name, kind: 'file', name, parent: 'root', trash: false, star: false, color: '', note: '', tags: [], size: data.length, mtime: 0, versions: 1 }); };
afterEach(async () => {
  for (let i = 0; i < 3 && document.querySelector('.f-viewer'); i++) { press('Escape'); await new Promise((ok) => setTimeout(ok, 30)); }
  document.body.innerHTML = ''; writes.length = 0; files.clear(); vi.unstubAllGlobals(); vi.useRealTimers(); settings.set({ language: 'en' });
});

const ELEMENTS = 15_000, LETTERS = 400_000, LEFT = /rest is left out/, LEFT_YUE = /後面嗰啲冇顯示/;
const open = (name: string, data: Uint8Array): Promise<any> => load(src(name, data), shows(name));
const packed = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, b(v)])), { level: 9 });
const rels = (...l: [string, string][]) => `<Relationships>${l.map(([i, t]) => `<Relationship Id="${i}" Target="${t}"/>`).join('')}</Relationships>`;
const pptx = (ids: number, slide: string, more: Record<string, string> = {}) => packed({ 'ppt/presentation.xml': `<p:presentation>${'<p:sldId r:id="r1"/>'.repeat(ids)}</p:presentation>`, 'ppt/_rels/presentation.xml.rels': rels(['r1', 'slides/s.xml']), 'ppt/slides/s.xml': slide, ...more });
const drawnHtml = (html: string) => { const d = new DOMParser().parseFromString(html, 'text/html').body; return { elements: d.querySelectorAll('*').length, letters: d.textContent!.length }; };
const within = (html: string) => { const n = drawnHtml(html); expect(n.elements).toBeLessThanOrEqual(ELEMENTS); expect(n.letters).toBeLessThanOrEqual(LETTERS + 100); expect(n.elements).toBeGreaterThan(100); };
const both = async (name: string, data: Uint8Array) => { const p = await open(name, data); expect(p.note).toMatch(LEFT); settings.set({ language: 'yue' }); expect((await open(name, data)).note).toMatch(LEFT_YUE); settings.set({ language: 'en' }); return p; };

const docx = (body: string) => packed({ 'word/document.xml': `<w:document><w:body>${body}</w:body></w:document>` });
const para = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;

describe('the total that reaches the window', () => {
  it('is counted over all slides', async () => {
    const p = await both('a.pptx', pptx(100, `<p:sld>${'<a:p><a:t>x</a:t></a:p>'.repeat(13_000)}</p:sld>`));
    const lines = p.deck.slides.reduce((n: number, s: any) => n + s.lines.length, 0);
    expect(lines + p.deck.slides.length * 3).toBeLessThanOrEqual(ELEMENTS);
    expect(lines).toBeGreaterThan(10_000);
    expect(p.note).toMatch(/of 100 slides/);
  }, 120_000);
  it('counts the letters of slides too, and one very long line', async () => {
    const p = await open('a.pptx', pptx(100, `<p:sld><a:p><a:t>${'word '.repeat(20_000)}</a:t></a:p></p:sld>`));
    expect(p.deck.slides.every((s: any) => s.lines.every((l: string) => l.length <= 10_001))).toBe(true);
    expect(p.deck.slides.flatMap((s: any) => s.lines).join('').length).toBeLessThanOrEqual(LETTERS + 100);
    expect(p.note).toMatch(LEFT);
  }, 60_000);
  it('is counted over all pages of slides in OpenDocument', async () => {
    const p = await both('a.odp', zip({ 'content.xml': `<a>${`<draw:page>${'<text:p>x</text:p>'.repeat(1000)}</draw:page>`.repeat(40)}</a>` }));
    expect(p.deck.slides.reduce((n: number, s: any) => n + s.lines.length, 0)).toBeLessThanOrEqual(ELEMENTS);
  }, 60_000);
  it('cuts a Word document', async () => { within((await both('a.docx', docx(para('x').repeat(40_000)))).html); }, 120_000);
  it('cuts rich text', async () => { within((await both('a.rtf', b(`{\\rtf1 ${'x\\par '.repeat(40_000)}}`))).html); }, 60_000);
  it('cuts an OpenDocument text', async () => { within((await both('a.odt', zip({ 'content.xml': `<office:document-content><office:body><office:text>${'<text:p>some words</text:p>'.repeat(40_000)}</office:text></office:body></office:document-content>` }))).html); }, 120_000);
  it('cuts the page of an e-mail', async () => {
    const p = await both('a.eml', b(`Subject: s\r\nContent-Type: text/html\r\n\r\n${'<p>x</p>'.repeat(100_000)}`));
    within(p.mail.html);
  }, 60_000);
  it('cuts the text of an e-mail', async () => {
    const p = await both('a.eml', b(`Subject: s\r\n\r\n${'x\n'.repeat(100_000)}`));
    expect(p.mail.text.split('\n').length).toBeLessThanOrEqual(20_001);
  }, 60_000);
  it('cuts a sheet of long cells, in every kind of workbook', async () => {
    const cell = 'word '.repeat(100);
    const p = await both('a.xlsx', packed({ 'xl/workbook.xml': '<workbook><sheets><sheet name="s" r:id="r1"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': rels(['r1', 'a.xml']), 'xl/a.xml': `<worksheet><sheetData>${`<row>${`<c t="str"><v>${cell}</v></c>`.repeat(50)}</row>`.repeat(200)}</sheetData></worksheet>` }));
    expect(p.sheets[0].rows.flat().join('').length).toBeLessThanOrEqual(LETTERS);
    expect(p.sheets[0].rows.length).toBeGreaterThan(10);
  }, 60_000);
  it('cuts the drawing of comma separated text', async () => {
    see('a.csv', b(`${Array(50).fill('word '.repeat(100)).join(',')}\n`.repeat(200)));
    await until('.pv-sheet table');
    expect($('.pv-sheet tbody').textContent!.length + $('.pv-sheet thead').textContent!.length).toBeLessThanOrEqual(LETTERS + 2000);
    expect($('.pv-note').textContent).toMatch(LEFT);
  }, 60_000);
  it('cuts Markdown set out as a page', async () => {
    see('a.md', b('- x\n'.repeat(40_000)));
    const f = await until<HTMLIFrameElement>('iframe.pv-frame');
    within(f.srcdoc.slice(f.srcdoc.indexOf('<body>')));
    expect($('.pv-note').textContent).toMatch(LEFT);
  }, 120_000);
  it('counts elements the browser would make out of unclosed and hidden tags', async () => {
    see('a.md', b(`<x "> ${'<p>a</p>'.repeat(20_000)} <x y="">\n\n${Array.from({ length: 300 }, (_, i) => `<b id=${i}>`).join('')}\n\n${'<p>a</p>'.repeat(3000)}`));
    const f = await until<HTMLIFrameElement>('iframe.pv-frame');
    expect(drawnHtml(f.srcdoc).elements).toBeLessThanOrEqual(ELEMENTS * 2);
  }, 120_000);
});

describe('text that is drawn in part stays whole for changing', () => {
  const long = `${'line\n'.repeat(30_000)}THE END\n`;
  it.each([['a.txt'], ['a.unknown-kind']])('shows the start of %s, and saves all of it', async (name) => {
    see(name, b(long));
    await until('.pv .f-code');
    expect($('.f-code').textContent!.split('\n').length).toBeLessThanOrEqual(20_002);
    expect($('.pv-note').textContent).toMatch(LEFT);
    $('[aria-label="Change the text"]').click();
    const box = $<HTMLTextAreaElement>('textarea.f-edit');
    expect(box.value).toBe(long);
    box.value = `X${box.value}`; box.dispatchEvent(new Event('input'));
    // Back to reading: only the start is drawn, and saving still writes the whole text.
    $('[aria-label="Read"]').click();
    expect($('.f-code').textContent).not.toContain('THE END');
    press('s', true);
    await vi.waitFor(() => expect(writes.length).toBe(1));
    expect(writes[0].text).toBe(`X${long}`);
  }, 60_000);
  it('breaks a very long line only in the drawing, losing nothing', async () => {
    const one = '中文 words '.repeat(5000);
    see('a.txt', b(one));
    await until('.pv .f-code');
    const drawn = $('.f-code').textContent!;
    expect(Math.max(...drawn.split('\n').map((l) => l.length))).toBeLessThanOrEqual(5000);
    expect(drawn.replace(/\n/g, '')).toBe(one);
    $('[aria-label="Change the text"]').click();
    expect($<HTMLTextAreaElement>('textarea.f-edit').value).toBe(one);
  }, 60_000);
});

describe('a table or a page drawn in part is still saved whole', () => {
  it.each([['a.csv', `${'a,b\n'.repeat(30_000)}THE,END\n`, '.pv-sheet'], ['a.md', `${'- x\n'.repeat(30_000)}\nTHE END\n`, 'iframe.pv-frame']])('%s', async (name, long, drawn) => {
    see(name, b(long));
    await until(drawn);
    $('[aria-label="Change the text"]').click();
    const box = $<HTMLTextAreaElement>('textarea.f-edit');
    expect(box.value).toBe(long);
    box.value = `X${box.value}`; box.dispatchEvent(new Event('input'));
    $('[aria-label="Read"]').click();
    await until(drawn);
    press('s', true);
    await vi.waitFor(() => expect(writes.length).toBe(1));
    expect(writes[0].text).toBe(`X${long}`);
  }, 60_000);
});

describe('rows are cut where the sheet stays sound', () => {
  it('keeps to the rows of the sheet itself, not those of a drawing after it', async () => {
    const p = await open('a.xlsx', packed({ 'xl/workbook.xml': '<workbook><sheets><sheet name="s" r:id="r1"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': rels(['r1', 'a.xml']),
      'xl/a.xml': `<worksheet><sheetData><row><c><v>1</v></c></row></sheetData>${'<anchor><xdr:row>1</xdr:row></anchor>'.repeat(300)}<sheetData/></worksheet>` }));
    expect(p.sheets[0]).toMatchObject({ rows: [['1']], more: false });
  });
  it('reads the first rows of a grouped OpenDocument sheet', async () => {
    const row = (i: number) => `<table:table-row><table:table-cell><text:p>${i}</text:p></table:table-cell></table:table-row>`;
    const p = await open('a.ods', zip({ 'content.xml': `<a><table:table table:name="g"><table:table-row-group>${Array.from({ length: 500 }, (_, i) => row(i)).join('')}</table:table-row-group></table:table></a>` }));
    expect(p.sheets[0].rows.length).toBe(200);
    expect(p.sheets[0].rows[199]).toEqual(['199']);
    expect(p.sheets[0].more).toBe(true);
  });
  it('says why a later sheet cannot be read, on its tab', async () => {
    see('a.xlsx', zip({ 'xl/workbook.xml': '<workbook><sheets><sheet name="one" r:id="r1"/><sheet name="two" r:id="r2"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': rels(['r1', 'a.xml'], ['r2', 'b.xml']), 'xl/a.xml': '<worksheet/>', 'xl/b.xml': `<worksheet>${'<a>'.repeat(20_000)}` }));
    (await until('[role="tab"]:nth-child(2)')).click();
    await vi.waitFor(() => expect($('.pv-sheet, .pv').textContent).toMatch(/damaged/), { timeout: 10_000 });
    (await until('[role="tab"]:nth-child(1)')).click();
    expect(document.querySelector('.f-wait')).toBeNull();
  });
});

describe('only what is shown is read', () => {
  const book = () => zip({
    'xl/workbook.xml': '<workbook><sheets><sheet name="one" r:id="r1"/><sheet name="two" r:id="r2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': rels(['r1', 'a.xml'], ['r2', 'b.xml']),
    'xl/a.xml': '<worksheet><sheetData><row><c><v>1</v></c></row></sheetData></worksheet>',
    'xl/b.xml': '<worksheet><sheetData><row><c><v>2</v></c></row></sheetData></worksheet>',
  });
  const ods = () => zip({ 'content.xml': `<office:document-content><office:body><office:spreadsheet>${[['one', '1'], ['two &amp; more', '2']].map(([n, v]) => `<table:table table:name="${n}"><table:table-row><table:table-cell><text:p>${v}</text:p></table:table-cell></table:table-row></table:table>`).join('')}</office:spreadsheet></office:body></office:document-content>` });
  it.each([['a.xlsx', book, 'two'], ['a.ods', ods, 'two & more']] as const)('reads a sheet of %s when its tab is opened', async (name, make, second) => {
    const p = await open(name, make());
    expect(p.sheets.map((s: any) => s.name)).toEqual(['one', second]);
    expect(p.sheets[1].rows).toEqual([]);
    await p.open(1);
    expect(p.sheets[1].rows).toEqual([['2']]);
    see(name, make());
    (await until('[role="tab"]:nth-child(2)')).click();
    await vi.waitFor(() => expect($('.pv-sheet thead')?.textContent).toContain('2'), { timeout: 10_000 });
  });
  it('stops reading comma separated text at the last row shown', async () => {
    const { textSheet } = await import('../src/files/preview/load');
    const sheet = textSheet(`${'a,b\n'.repeat(300)}"never ends`, ',');
    expect(sheet.rows.length).toBe(200); expect(sheet.more).toBe(true);
  });
  it('shows a shared word that lies far into a large list, and says when one cannot be reached', async () => {
    const make = (n: number, width: number, at: number) => packed({
      'xl/workbook.xml': '<workbook><sheets><sheet name="s" r:id="r1"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': rels(['r1', 'a.xml']),
      'xl/sharedStrings.xml': `<sst>${Array.from({ length: n }, (_, i) => `<si><t>w${i} ${'y'.repeat(width)}</t></si>`).join('')}</sst>`,
      'xl/a.xml': `<worksheet><sheetData><row><c t="s"><v>0</v></c><c t="s"><v>${at}</v></c></row></sheetData></worksheet>`,
    });
    const near = await open('a.xlsx', make(100_000, 80, 99_000));
    expect(near.sheets[0].rows[0][1]).toContain('w99000');
    expect(near.note).toBeUndefined();
    const far = make(4000, 9000, 3990);
    expect((await open('a.xlsx', far)).note).toMatch(/list of words is too large/);
    settings.set({ language: 'yue' });
    expect((await open('a.xlsx', far)).note).toMatch(/文字清單太大/);
  }, 120_000);
});

describe('archives, e-mail and Parquet are read where they can be ended', () => {
  it.each([['a.zip', () => zip({ x: 'y' })], ['a.eml', () => b('Subject: s\r\n\r\nx')], ['a.parquet', () => b('PAR1 not really PAR1')]] as const)('ends the reading of %s when its time is up', async (name, make) => {
    const end = vi.fn();
    vi.stubGlobal('Worker', class { postMessage() {} terminate() { end(); } });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const told = expect(open(name, make())).rejects.toThrow(/too long/);
    await vi.advanceTimersByTimeAsync(60_000);
    await told;
    expect(end).toHaveBeenCalled();
  });
});

const NOT_SHOWN = /words are not shown/;
const frameOf = (inner: string) => `<p:sld><p:graphicFrame><a:graphic><a:graphicData>${inner}</a:graphicData></a:graphic></p:graphicFrame></p:sld>`;
const slideRels = (...l: [string, string][]) => ({ 'ppt/slides/_rels/s.xml.rels': rels(...l) });

describe('words of SmartArt and charts', () => {
  it('reads those of SmartArt', async () => {
    const p = await open('a.pptx', pptx(1, frameOf('<dgm:relIds r:dm="d1"/>'), { ...slideRels(['d1', '../diagrams/data1.xml']), 'ppt/diagrams/data1.xml': '<dgm:dataModel><dgm:ptLst>' + ['Plan', 'Build', 'Ship'].map((w) => `<dgm:pt><dgm:t><a:p><a:r><a:t>${w}</a:t></a:r></a:p></dgm:t></dgm:pt>`).join('') + '</dgm:ptLst></dgm:dataModel>' }));
    expect(p.deck.slides[0].lines).toEqual(['Plan', 'Build', 'Ship']);
  });
  it('reads those of a chart', async () => {
    const chart = '<c:chartSpace><c:title><c:tx><c:rich><a:p><a:r><a:t>Sales</a:t></a:r></a:p></c:rich></c:tx></c:title><c:ser><c:tx><c:strRef><c:strCache><c:pt><c:v>Buns</c:v></c:pt></c:strCache></c:strRef></c:tx><c:cat><c:strRef><c:strCache><c:pt><c:v>May</c:v></c:pt></c:strCache></c:strRef></c:cat><c:val><c:numRef><c:numCache><c:pt><c:v>7</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser></c:chartSpace>';
    const p = await open('a.pptx', pptx(1, frameOf('<c:chart r:id="c1"/>'), { ...slideRels(['c1', '../charts/chart1.xml']), 'ppt/charts/chart1.xml': chart }));
    expect(p.deck.slides[0].lines).toEqual(['Sales', 'Buns', 'May']);
  });
  it.each([['a newer chart', frameOf('<cx:chart r:id="c9"/>')], ['a missing part', frameOf('<dgm:relIds r:dm="gone"/>')], ['an embedded object', frameOf('<p:oleObj r:id="o1"/>')]])('says so on the slide for %s', async (_what, slide) => {
    see('a.pptx', pptx(1, slide));
    await until('.pv-slides');
    expect($('.pv-slides').textContent).toMatch(NOT_SHOWN);
    expect($('.pv-slides').textContent).not.toContain('Nothing to read');
    press('Escape'); await new Promise((ok) => setTimeout(ok, 30));
    settings.set({ language: 'yue' });
    see('a.pptx', pptx(1, slide));
    await until('.pv-slides');
    expect($('.pv-slides').textContent).toMatch(/啲字冇顯示/);
  });
  it('says nothing of the kind for a table, which is read', async () => {
    const p = await open('a.pptx', pptx(1, frameOf('<a:tbl><a:tr><a:tc><a:txBody><a:p><a:r><a:t>cell</a:t></a:r></a:p></a:txBody></a:tc></a:tr></a:tbl>')));
    expect(p.deck.slides[0]).toMatchObject({ lines: ['cell'] });
    expect(p.deck.slides[0].unread).toBeFalsy();
  });
  it('reads those of a chart in OpenDocument slides, and says when an object cannot be read', async () => {
    const page = (inner: string, more: Record<string, string> = {}) => zip({ 'content.xml': `<a><draw:page><draw:frame>${inner}</draw:frame></draw:page></a>`, ...more });
    const p = await open('a.odp', page('<draw:object xlink:href="./Object 1"/>', { 'Object 1/content.xml': '<office:chart><chart:title><text:p>Sales</text:p></chart:title></office:chart>' }));
    expect(p.deck.slides[0].lines).toEqual(['Sales']);
    expect((await open('a.odp', page('<draw:object-ole xlink:href="./Object 2"/>'))).deck.slides[0].unread).toBe(true);
  });
  it.each([['a.docx', () => zip({ 'word/document.xml': `<w:document><w:body>${para('x')}</w:body></w:document>`, 'word/diagrams/data1.xml': '<a/>' })], ['a.odt', () => zip({ 'content.xml': '<office:document-content><office:body><office:text><text:p>x</text:p></office:text></office:body></office:document-content>', 'Object 1/content.xml': '<a/>' })]] as const)('says that charts and diagrams of %s are not shown', async (name, make) => {
    expect((await open(name, make())).note).toMatch(/charts and diagrams are not shown/);
    settings.set({ language: 'yue' });
    expect((await open(name, make())).note).toMatch(/圖表/);
  });
});

describe('the box for changing text', () => {
  it('is not offered for more lines than it can lay out, and says so', async () => {
    see('a.txt', b('x\n'.repeat(60_000)));
    await until('.pv .f-code');
    expect(document.querySelector('[aria-label="Change the text"]')).toBeNull();
    expect($('.pv-note').textContent).toMatch(/too many lines to change/);
    press('s', true);
    expect(writes).toEqual([]);
    settings.set({ language: 'yue' });
    expect((await open('a.txt', b('x\n'.repeat(60_000)))).note).toMatch(/行數太多/);
  }, 60_000);
  it('does not wrap a very large text of very long lines, which takes far longer to lay out', async () => {
    const long = 'some words '.repeat(60_000);
    see('a.txt', b(long));
    await until('.pv .f-code');
    $('[aria-label="Change the text"]').click();
    expect($<HTMLTextAreaElement>('textarea.f-edit').style.whiteSpace).toBe('pre');
    expect($<HTMLTextAreaElement>('textarea.f-edit').value).toBe(long);
  }, 60_000);
  it('wraps an ordinary text', async () => {
    see('a.txt', b('some words\n'.repeat(100)));
    await until('.pv .f-code');
    $('[aria-label="Change the text"]').click();
    expect($<HTMLTextAreaElement>('textarea.f-edit').style.whiteSpace).toBe('');
  });
});
