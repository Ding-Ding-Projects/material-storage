// Very long values in the places a file can put them. Each case opens, draws the numbers, edits and saves, and has a
// bound on the time: work that grows with the square of a length fails it by a wide margin.
import { describe, it, expect } from 'vitest';
import { writeZip } from '../src/tools/convert/archive';
import { readZip } from '../src/docs/text/zip';
import { open, save, format, listMarks, DocError, DocModel, Paragraph, Table, Block } from '../src/docs/text';

const enc = (s: string) => new TextEncoder().encode(s);
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const n = (x: string) => `urn:oasis:names:tc:opendocument:xmlns:${x}`;
const NS = `xmlns:office="${n('office:1.0')}" xmlns:text="${n('text:1.0')}" xmlns:style="${n('style:1.0')}" xmlns:table="${n('table:1.0')}" xmlns:draw="${n('drawing:1.0')}" xmlns:svg="${n('svg-compatible:1.0')}" xmlns:fo="${n('xsl-fo-compatible:1.0')}" xmlns:xlink="http://www.w3.org/1999/xlink"`;

const docx = (body: string, more: Record<string, string> = {}) => writeZip({
  '[Content_Types].xml': enc('<Types><Default Extension="xml" ContentType="application/xml"/></Types>'),
  'word/document.xml': enc(`<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${body}</w:body></w:document>`),
  ...Object.fromEntries(Object.entries(more).map(([k, v]) => [k, enc(v)])),
});
const odt = (body: string, autos = '', more: Record<string, string> = {}) => writeZip({
  mimetype: enc('application/vnd.oasis.opendocument.text'),
  'content.xml': enc(`<office:document-content ${NS}><office:automatic-styles>${autos}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`),
  ...Object.fromEntries(Object.entries(more).map(([k, v]) => [k, enc(v)])),
});
const rtf = (body: string) => enc(`{\\rtf1\\ansi ${body}}`);

const paragraphs = (blocks: Block[], out: Paragraph[] = []): Paragraph[] => { for (const b of blocks) if (b.type === 'paragraph') out.push(b); else if (b.type === 'table') for (const r of b.rows) for (const c of r.cells) paragraphs(c.blocks, out); return out; };
const length = (p: Paragraph) => p.inlines.reduce((s, i) => s + (i.type === 'text' ? i.text.length : 1), 0);

/** Everything a person does that reads the values again: the numbers, a look put on all the words, and a save. */
function work(file: Uint8Array, kind: string) {
  const m: DocModel = open(file, `a.${kind}`);
  listMarks(m.blocks, m.kind);
  for (const p of paragraphs(m.blocks)) { format(m, p, 0, length(p), { bold: true }); p.align = p.align === 'center' ? 'right' : 'center'; }
  save(m);
}
function quick(run: () => void, ms = 3000) {
  const at = performance.now();
  try { run(); } catch (e) { if (!(e instanceof DocError)) throw e; }
  expect(performance.now() - at).toBeLessThan(ms);
}
const SPACES = ' '.repeat(100_000);
const LONG = 'n'.repeat(200_000);

describe('a long value does not freeze the editor', () => {
  it('OpenDocument: a number format made of spaces', () => {
    const style = `<text:list-style style:name="L"><text:list-level-style-number text:level="1" style:num-format="x${SPACES}${SPACES}"/></text:list-style>`;
    quick(() => work(odt('<text:list text:style-name="L"><text:list-item><text:p>a</text:p></text:list-item></text:list>', style), 'odt'), 1500);
  });

  it('OpenDocument: a long position or size in a style that very many spans use', () => {
    const style = `<style:style style:name="T" style:family="text"><style:text-properties style:text-position="x${SPACES} 1" fo:font-size="${'1'.repeat(100_000)}x" fo:color="#${LONG}"/></style:style>`;
    quick(() => work(odt(`<text:p>${'<text:span text:style-name="T">a</text:span>'.repeat(3000)}</text:p>`, style), 'odt'));
  });

  it('OpenDocument: a long style name on a span that holds very many pieces', () => {
    quick(() => work(odt(`<text:p><text:span text:style-name="${LONG}">${'a<text:tab/>'.repeat(5000)}</text:span></text:p>`), 'odt'));
    quick(() => work(odt(`<text:p><text:a xlink:href="#a" office:name="${LONG}" xmlns:office="${n('office:1.0')}"><text:span text:style-name="${LONG}">${'a<text:tab/>'.repeat(5000)}</text:span></text:a></text:p>`), 'odt'));
  });

  it('OpenDocument: a long parent style name, with very many paragraphs changed', () => {
    const style = `<style:style style:name="P" style:family="paragraph" style:parent-style-name="${LONG}${LONG}"/>`;
    quick(() => work(odt('<text:p text:style-name="P">a</text:p>'.repeat(3000), style), 'odt'));
  });

  it('OpenDocument: a long list style name that very many inner lists take', () => {
    const name = LONG + LONG;
    const inner = '<text:list><text:list-item><text:p>b</text:p></text:list-item></text:list>'.repeat(5000);
    const style = `<text:list-style style:name="${name}"><text:list-level-style-number text:level="2" style:num-format="1"/></text:list-style>`;
    quick(() => work(odt(`<text:list text:style-name="${name}"><text:list-item>${inner}</text:list-item></text:list>`, style), 'odt'));
  });

  it('OpenDocument: text nested deep inside a kept part', () => {
    const body = `${'<text:x><text:s/>'.repeat(250)}${'y'.repeat(2_000_000)}${'</text:x>'.repeat(250)}`;
    quick(() => work(odt(`<text:p>${body}</text:p>`), 'odt'), 1500);
  });

  it('Word: text nested deep inside a kept part', () => {
    const body = `${'<w:x><w:tab/>'.repeat(250)}<w:t>${'y'.repeat(2_000_000)}</w:t>${'</w:x>'.repeat(250)}`;
    quick(() => work(docx(`<w:p>${body}</w:p>`), 'docx'), 1500);
  });

  it('Word: a long list number in a style that very many paragraphs use', () => {
    const id = '7'.repeat(400_000);
    const styles = `<w:styles xmlns:w="${W}"><w:style w:type="paragraph" w:styleId="S"><w:pPr><w:numPr><w:numId w:val="${id}"/></w:numPr></w:pPr></w:style></w:styles>`;
    const numbering = `<w:numbering xmlns:w="${W}"><w:abstractNum w:abstractNumId="${id}"/><w:num w:numId="${id}"><w:abstractNumId w:val="${id}"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num></w:numbering>`;
    const body = '<w:p><w:pPr><w:pStyle w:val="S"/></w:pPr><w:r><w:t>a</w:t></w:r></w:p>'.repeat(5000);
    quick(() => work(docx(body, { 'word/styles.xml': styles, 'word/numbering.xml': numbering }), 'docx'));
  });

  it('Word: a long heading style number, with very many paragraphs made headings', () => {
    const styles = `<w:styles xmlns:w="${W}"><w:style w:type="paragraph" w:styleId="${LONG}"><w:name w:val="heading 2"/></w:style></w:styles>`;
    const file = docx('<w:p><w:r><w:t>a</w:t></w:r></w:p>'.repeat(3000), { 'word/styles.xml': styles });
    quick(() => { const m = open(file, 'a.docx'); for (const p of paragraphs(m.blocks)) p.heading = 2; expect(save(m).length).toBeLessThan(1_000_000); });
  });

  it('Word: long run properties shared by very many breaks and tabs', () => {
    const rPr = `<w:rPr><w:lang w:val="${LONG}${LONG}"/></w:rPr>`;
    quick(() => work(docx(`<w:p><w:r>${rPr}${'<w:br/><w:tab/>'.repeat(3000)}</w:r></w:p><w:p><w:r>${rPr}${'<w:br/><w:tab/>'.repeat(3000)}</w:r></w:p>`), 'docx'), 5000);
  });

  it('rich text: a long word, and tab stops after it', () => {
    quick(() => work(rtf(`\\pard\\tq${LONG}\\tx1 \\brdrt\\brdr${LONG} a\\par${'{\\tq' + 'n'.repeat(50) + '\\tx2 b}'}\\par`), 'rtf'));
  });

  it('rich text: long names and field words inside deep groups', () => {
    const deep = (inside: string) => `${'{x '.repeat(200)}${inside}${'}'.repeat(200)}`;
    quick(() => work(rtf(`\\pard{\\field{\\*\\fldinst PAGE}{\\fldrslt ${deep('y'.repeat(3_000_000))}}}\\par`), 'rtf'), 2000);
    quick(() => work(rtf(`\\pard{\\field{\\*\\fldinst ${deep('y'.repeat(3_000_000))}}{\\fldrslt z}}\\par`), 'rtf'), 2000);
  });

  it('OpenDocument: repeated cells inside repeated rows are counted as written out', () => {
    const cell = `<table:table-cell table:number-columns-repeated="1000"><text:p>${'z'.repeat(700)}</text:p></table:table-cell>`;
    const table = `<table:table><table:table-row table:number-rows-repeated="200">${cell}</table:table-row></table:table>`;
    const m = open(odt(table), 'a.odt');
    // 200,000 cells of that size are far over what repeats may add, so the table is kept as it is.
    expect(m.blocks[0].type).toBe('kept');
    expect((m.blocks[0] as unknown as Table).rows).toBeUndefined();
  });
});

describe('a value that is also the name of something every object has', () => {
  const NAMES = ['constructor', '__proto__', 'toString'];
  it('Word: an alignment and an element', () => {
    for (const name of NAMES) {
      const m = open(docx(`<w:p><w:pPr><w:jc w:val="${name}"/></w:pPr><${name}/><w:r><w:t>a</w:t></w:r></w:p>`), 'a.docx');
      const p = paragraphs(m.blocks)[0];
      expect(p.align).toBe('');
      expect(p.inlines[0]).toMatchObject({ type: 'kept', label: '' });
    }
  });
  it('OpenDocument: an alignment', () => {
    for (const name of NAMES) {
      const m = open(odt('<text:p text:style-name="P">a</text:p>', `<style:style style:name="P" style:family="paragraph"><style:paragraph-properties fo:text-align="${name}"/></style:style>`), 'a.odt');
      expect(paragraphs(m.blocks)[0].align).toBe('');
    }
  });
  it('rich text: a control word, and a character name in XML', () => {
    const words = (m: DocModel) => paragraphs(m.blocks)[0].inlines.map((i) => (i.type === 'text' ? i.text : '')).join('');
    expect(words(open(rtf('\\pard a\\constructor b\\par'), 'a.rtf'))).toBe('ab');
    for (const name of NAMES) expect(() => open(docx(`<w:p><w:r><w:t>&${name};</w:t></w:r></w:p>`), 'a.docx')).toThrow(DocError);
  });
});

/* ---------- names longer than any real one ---------- */

describe('a name too long to be a real one is left in the file', () => {
  it('OpenDocument keeps the paragraph, span or list whole', () => {
    const body = `<text:p text:style-name="${LONG}">one</text:p><text:p>two <text:span text:style-name="${LONG}">three</text:span></text:p><text:list text:style-name="${LONG}"><text:list-item><text:p>four</text:p></text:list-item></text:list>`;
    const m = open(odt(body), 'a.odt');
    expect(m.blocks.map((b) => b.type)).toEqual(['kept', 'paragraph', 'kept']);
    expect((m.blocks[1] as Paragraph).inlines[1]).toMatchObject({ type: 'kept', text: 'three' });
    format(m, m.blocks[1] as Paragraph, 0, 3, { bold: true });
    const xml = new TextDecoder().decode(readZip(save(m)).entries.find((e) => e.name === 'content.xml')!.data);
    expect(xml).toContain(`<text:p text:style-name="${LONG}">one</text:p>`);
    expect(xml).toContain(`<text:span text:style-name="${LONG}">three</text:span>`);
    expect(xml).toContain('<text:list-item><text:p>four</text:p></text:list-item>');
  });
  it('the styles a change adds are counted over the whole document', () => {
    const style = `<style:style style:name="T" style:family="text"><style:text-properties fo:country="${'c'.repeat(100_000)}"/></style:style>`;
    const spans = Array.from({ length: 60 }, (_, i) => `<text:span text:style-name="O${i}"><text:span text:style-name="T">a</text:span></text:span>`).join('');
    const outer = Array.from({ length: 60 }, (_, i) => `<style:style style:name="O${i}" style:family="text"><style:text-properties fo:font-size="${i + 1}pt"/></style:style>`).join('');
    const m = open(odt(`<text:p>${spans}</text:p>`, style + outer), 'a.odt');
    format(m, paragraphs(m.blocks)[0], 0, 60, { bold: true });
    expect(() => save(m)).toThrow(DocError);
  });
});

/* ---------- every attribute ---------- */

const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const VALUES = [`x${' '.repeat(100_000)}y`, '1'.repeat(100_000), 'a, '.repeat(30_000), '%1<'.replace('<', '').repeat(40_000), '#'.repeat(100_000),
  // Runs that a pattern could try from every place: endings that never come, and steps up a folder.
  `${'.'.repeat(50_000)}${'1'.repeat(50_000)}x`, '../;%9 '.repeat(15_000), `${'-1'.repeat(50_000)}pt`];
const label = (v: string) => `${v.slice(0, 4)}...`;

const many = (f: (i: number) => string, count = 40) => Array.from({ length: count }, (_, i) => f(i)).join('');
const FULL_DOCX: Record<string, string> = {
  '_rels/.rels': `<Relationships><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`,
  '[Content_Types].xml': '<Types><Default Extension="xml" ContentType="application/xml"/></Types>',
  'word/_rels/document.xml.rels': `<Relationships><Relationship Id="rId5" Type="${R}/image" Target="media/a.png"/><Relationship Id="rId6" Type="${R}/hyperlink" Target="https://example.org/" TargetMode="External"/><Relationship Id="rId7" Type="${R}/styles" Target="styles.xml"/><Relationship Id="rId8" Type="${R}/numbering" Target="numbering.xml"/></Relationships>`,
  'word/styles.xml': `<w:styles xmlns:w="${W}"><w:style w:type="paragraph" w:styleId="H"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr></w:style></w:styles>`,
  'word/numbering.xml': `<w:numbering xmlns:w="${W}"><w:abstractNum w:abstractNumId="0"><w:styleLink w:val="L"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlRestart w:val="0"/><w:isLgl w:val="1"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:numStyleLink w:val="L"/></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="3"/></w:lvlOverride></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`,
  'word/document.xml': `<w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:w14="urn:w14" xmlns:wp="urn:wp" xmlns:a="urn:a"><w:body>${many(() => `<w:p w14:paraId="A" w:rsidR="B"><w:pPr><w:pStyle w:val="H"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr><w:jc w:val="both"/><w:outlineLvl w:val="1"/><w:pageBreakBefore w:val="1"/><w:sectPr><w:type w:val="nextPage"/></w:sectPr></w:pPr><w:r w:rsidR="C"><w:rPr><w:b w:val="1"/><w:i w:val="0"/><w:strike w:val="1"/><w:u w:val="single"/><w:vertAlign w:val="superscript"/><w:color w:val="FF0000"/><w:highlight w:val="red"/><w:shd w:fill="00FF00"/><w:rFonts w:ascii="F" w:hAnsi="F"/><w:sz w:val="20"/></w:rPr><w:t xml:space="preserve">a</w:t><w:br w:type="page"/><w:br w:clear="all"/><w:tab/><w:sym w:char="F0B7" w:font="Symbol"/></w:r><w:hyperlink r:id="rId6" w:anchor="t" w:tooltip="t"><w:r><w:t>link</w:t></w:r></w:hyperlink><w:r><w:drawing><wp:inline><wp:extent cx="9525" cy="9525"/><wp:docPr id="1" name="p" descr="d"/><a:blip r:embed="rId5" r:link="rId5"/></wp:inline></w:drawing></w:r><w:fldSimple w:instr="PAGE"/><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>`, 8)}<w:tbl><w:tblPr><w:tblStyle w:val="G"/></w:tblPr><w:tblGrid><w:gridCol w:w="1"/><w:gridCol w:w="1"/></w:tblGrid><w:tr w14:paraId="A"><w:trPr><w:gridBefore w:val="1"/><w:gridAfter w:val="0"/></w:trPr><w:tc><w:tcPr><w:gridSpan w:val="1"/><w:vMerge w:val="restart"/></w:tcPr><w:p/></w:tc></w:tr><w:tr><w:trPr><w:gridBefore w:val="1"/></w:trPr><w:tc><w:tcPr><w:vMerge w:val="continue"/></w:tcPr><w:p/></w:tc></w:tr></w:tbl></w:body></w:document>`,
};
const FULL_ODT: Record<string, string> = {
  'META-INF/manifest.xml': `<manifest:manifest xmlns:manifest="urn:m"><manifest:file-entry manifest:full-path="/" manifest:media-type="x"/></manifest:manifest>`,
  'styles.xml': `<office:document-styles ${NS}><office:styles><style:style style:name="Base" style:family="paragraph" style:parent-style-name="Standard" style:master-page-name="M"/></office:styles></office:document-styles>`,
  'content.xml': `<office:document-content ${NS}><office:automatic-styles><style:style style:name="P" style:family="paragraph" style:parent-style-name="Base" style:master-page-name="M" style:display-name="d"><style:paragraph-properties fo:text-align="center" fo:break-before="page" fo:margin-left="1cm"/></style:style><style:style style:name="T" style:family="text" style:parent-style-name="Base"><style:text-properties fo:font-weight="bold" fo:font-style="italic" style:text-underline-style="solid" style:text-line-through-style="solid" style:text-position="super 58%" fo:color="#ff0000" fo:background-color="#00ff00" style:font-name="F" fo:font-size="12pt"/></style:style><text:list-style style:name="L"><text:list-level-style-number text:level="1" style:num-format="1" style:num-prefix="(" style:num-suffix=")" text:start-value="2" text:display-levels="1"/><text:list-level-style-bullet text:level="2" text:bullet-char="o"/></text:list-style></office:automatic-styles><office:body><office:text><text:list text:style-name="L" xml:id="l" text:continue-numbering="true" text:continue-list="l"><text:list-item text:start-value="4"><text:p text:style-name="P" xml:id="p" text:class-names="c">item</text:p><text:list><text:list-item><text:p>deep</text:p></text:list-item></text:list></text:list-item></text:list>${many(() => '<text:h text:style-name="P" text:outline-level="2" text:id="i"><text:span text:style-name="T">a<text:s text:c="2"/><text:tab text:tab-ref="1"/><text:line-break/></text:span><text:a xlink:type="simple" xlink:href="https://example.org/" office:name="n"><text:span text:style-name="T">l</text:span></text:a><draw:frame draw:name="f" svg:width="1cm" svg:height="1cm"><draw:image xlink:href="Pictures/a.png"/><svg:desc>d</svg:desc></draw:frame><text:note text:id="n"/></text:h>', 8)}<table:table table:name="t" table:style-name="s"><table:table-column table:number-columns-repeated="2"/><table:table-row table:number-rows-repeated="1" table:style-name="r"><table:table-cell table:number-columns-repeated="1" table:number-columns-spanned="1" table:number-rows-spanned="2" office:value-type="string" xml:id="c"><text:p>x</text:p></table:table-cell><table:covered-table-cell table:number-columns-repeated="1"/></table:table-row></table:table></office:text></office:body></office:document-content>`,
};

/** Every place an attribute is first written, by element and attribute name. */
function places(xml: string): [number, number, string][] {
  const out: [number, number, string][] = [], met = new Set<string>();
  for (const tag of xml.matchAll(/<([\w:-]+)((?:\s+[\w:.-]+="[^"]*")+)\s*\/?>/g))
    for (const a of tag[2].matchAll(/([\w:.-]+)="([^"]*)"/g)) {
      const key = `${tag[1]} ${a[1]}`;
      if (met.has(key) || a[1].startsWith('xmlns')) continue;
      met.add(key);
      const from = tag.index + 1 + tag[1].length + a.index + a[1].length + 2;
      out.push([from, from + a[2].length, key]);
    }
  return out;
}

for (const [kind, parts] of [['docx', FULL_DOCX], ['odt', FULL_ODT]] as const) {
  describe(`a very long value in each attribute of ${kind}`, () => {
    const file = (name: string, text: string) => writeZip({
      ...(kind === 'odt' && { mimetype: enc('application/vnd.oasis.opendocument.text') }),
      ...Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, enc(k === name ? text : v)])),
      [kind === 'docx' ? 'word/media/a.png' : 'Pictures/a.png']: PNG,
    });
    it('opens and saves as it is', () => { work(file('', ''), kind); });
    for (const [name, xml] of Object.entries(parts)) for (const [from, to, what] of places(xml)) {
      it(`${name} ${what}`, () => {
        for (const value of VALUES) {
          const at = performance.now();
          try { work(file(name, xml.slice(0, from) + value + xml.slice(to)), kind); } catch (e) { if (!(e instanceof DocError)) throw new Error(`${label(value)}: ${e}`); }
          expect(performance.now() - at, label(value)).toBeLessThan(2000);
        }
      });
    }
  });
}

// Rich text has no attributes: each control word's number and name, and the words inside each group, take their place.
const HEX = [...PNG].map((x) => x.toString(16).padStart(2, '0')).join('');
const FULL_RTF = `{\\rtf1\\ansi\\ansicpg950\\deff0\\uc1{\\fonttbl{\\f0\\fnil\\fcharset136 Font;}}{\\colortbl;\\red255\\green0\\blue0;}{\\stylesheet{\\s1 heading 1;}}{\\*\\listtable{\\list{\\listlevel\\levelnfc39\\levelstartat1\\levelnorestart1\\levellegal1{\\leveltext\\'02\\'00.;}}\\listid5}}{\\*\\listoverridetable{\\listoverride\\listid5{\\lfolevel\\levelstartat3}\\ls1}}\\pard\\s1\\ls1\\ilvl0\\outlinelevel0\\qc\\pagebb\\li720\\fi-360\\tqr\\tx720\\brdrt\\brdrs\\brdrw10\\chbrdr\\brdrs\\f0\\fs20\\cf1\\highlight1\\b\\i\\ul\\strike\\super{\\listtext\\tab}a\\u20013?\\'a4\\'a4\\tab\\line{\\field{\\*\\fldinst{HYPERLINK "https://example.org/"}}{\\fldrslt link}}{\\field{\\*\\fldinst{PAGE}}{\\fldrslt 3}}{\\pict\\pngblip\\picwgoal15\\pichgoal15 ${HEX}}{\\footnote note}\\par\\pard{\\pntext 1.\\tab}{\\*\\pn\\pnlvlbody\\pnlvl1\\pnstart1\\pndec{\\pntxtb (}{\\pntxta )}}\\li720 b\\par c\\par}`;

describe('a very long value in each word of rich text', () => {
  const spots: [number, number, string, (v: string) => string][] = [];
  const met = new Set<string>();
  for (const m of FULL_RTF.matchAll(/\\([a-z]+)(-?\d*) ?/g)) {
    if (met.has(m[1])) continue;
    met.add(m[1]);
    const name = m.index + 1 + m[1].length;
    spots.push([name, name, `the name of \\${m[1]}`, (v) => v.replace(/[^a-z]/g, 'q')]);
    spots.push([name, name + m[2].length, `the number of \\${m[1]}`, (v) => v]);
    spots.push([m.index + m[0].length, m.index + m[0].length, `the words after \\${m[1]}`, (v) => v]);
  }
  for (const [from, to, what, as] of spots) {
    it(what, () => {
      for (const value of VALUES) {
        const at = performance.now();
        try { work(enc(FULL_RTF.slice(0, from) + as(value) + FULL_RTF.slice(to)), 'rtf'); } catch (e) { if (!(e instanceof DocError)) throw new Error(`${label(value)}: ${e}`); }
        expect(performance.now() - at, label(value)).toBeLessThan(2000);
      }
    });
  }
});
