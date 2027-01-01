// Raised and lowered letters are drawn as such, numbers are written in the file's own kind, a Word hyphen that never
// breaks a line is a hyphen, and many groups in rich text cost no more than their size.
import { describe, it, expect } from 'vitest';
import { writeZip } from '../src/tools/convert/archive';
import { open, save, mount, format, listMarks, plainText, DocError, DocModel, Editor, Paragraph } from '../src/docs/text';
import { readZip } from '../src/docs/text/zip';

const enc = (s: string) => new TextEncoder().encode(s);
const latin = (x: Uint8Array) => String.fromCharCode(...x);
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const docx = (body: string, numbering = '') => writeZip({
  '[Content_Types].xml': enc('<Types><Default Extension="xml" ContentType="application/xml"/></Types>'),
  'word/document.xml': enc(`<w:document xmlns:w="${W}"><w:body>${body}</w:body></w:document>`),
  ...(numbering && { 'word/numbering.xml': enc(`<w:numbering xmlns:w="${W}">${numbering}</w:numbering>`) }),
});
const n = (x: string) => `urn:oasis:names:tc:opendocument:xmlns:${x}`;
const NS = `xmlns:office="${n('office:1.0')}" xmlns:text="${n('text:1.0')}" xmlns:style="${n('style:1.0')}" xmlns:fo="${n('xsl-fo-compatible:1.0')}"`;
const odt = (body: string, autos = '') => writeZip({
  mimetype: enc('application/vnd.oasis.opendocument.text'),
  'content.xml': enc(`<office:document-content ${NS}><office:automatic-styles>${autos}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`),
});
const rtf = (body: string) => enc(`{\\rtf1\\ansi\\deff0 ${body}}`);
const main = (bytes: Uint8Array, part = 'word/document.xml') => new TextDecoder().decode(readZip(bytes).entries.find((e) => e.name === part)!.data);
const paras = (m: DocModel) => m.blocks.filter((x): x is Paragraph => x.type === 'paragraph');

function page(m: DocModel) {
  const host = document.body.appendChild(document.createElement('div'));
  const editor = mount(host, m);
  return { host, editor, done: () => { editor.destroy(); host.remove(); } };
}
/** The letters of the page, each raised one followed by ^ and each lowered one by _. */
function drawn(m: DocModel): string {
  const { host, done } = page(m);
  const out = Array.from(host.querySelectorAll('p span'), (s) => {
    const how = (s as HTMLElement).style.verticalAlign;
    return Array.from(s.textContent!, (c) => c + (how === 'super' ? '^' : how === 'sub' ? '_' : '')).join('');
  }).join('');
  done();
  return out;
}
const select = (host: HTMLElement, from: number, to = from, span = 0) => {
  const text = host.querySelectorAll('p span')[span].firstChild!;
  getSelection()!.setBaseAndExtent(text, from, text, to);
};
const send = (host: HTMLElement, inputType: string, data?: string) =>
  host.querySelector('.doc-text')!.dispatchEvent(new InputEvent('beforeinput', { inputType, data, bubbles: true, cancelable: true }));
/** Puts the caret at the end of a span and types there. */
function typeAfter(m: DocModel, span: number, words: string, act?: (e: Editor) => void) {
  const { host, editor, done } = page(m);
  select(host, host.querySelectorAll('p span')[span].textContent!.length, undefined, span);
  send(host, 'insertText', words);
  act?.(editor);
  done();
}

const run = (t: string, rPr = '') => `<w:r>${rPr}<w:t xml:space="preserve">${t}</w:t></w:r>`;
const SUP = '<w:rPr><w:vertAlign w:val="superscript"/></w:rPr>', SUB = '<w:rPr><w:vertAlign w:val="subscript"/></w:rPr>';
const position = (name: string, value: string) => `<style:style style:name="${name}" style:family="text"><style:text-properties style:text-position="${value}"/></style:style>`;
const FILES = {
  docx: () => docx(`<w:p>${run('10')}${run('6', SUP)}${run(' H')}${run('2', SUB)}</w:p>`),
  rtf: () => rtf('\\pard 10\\super 6\\nosupersub  H\\sub 2\\nosupersub\\par'),
  odt: () => odt('<text:p><text:span text:style-name="N">10</text:span><text:span text:style-name="U">6</text:span> H<text:span text:style-name="D">2</text:span></text:p>',
    position('N', '0% 100%') + position('U', 'super 58%') + position('D', '-33% 58%')),
};

describe('raised and lowered letters', () => {
  for (const [kind, make] of Object.entries(FILES)) {
    it(`are drawn so (${kind})`, () => {
      expect(drawn(open(make(), `a.${kind}`))).toBe('106^ H2_');
    });
    it(`do not take the words typed after them (${kind})`, () => {
      const m = open(docxOr(kind, make), `a.${kind}`);
      typeAfter(m, 1, ' m');
      expect(drawn(m)).toBe('106^ m H2_');
      expect(drawn(open(save(m), `a.${kind}`))).toBe('106^ m H2_');
    });
    it(`still take words typed inside them, and can be turned off and on (${kind})`, () => {
      const m = open(make(), `a.${kind}`);
      let at = page(m);
      select(at.host, 0, 1, 1);
      at.editor.toggle('superscript');
      at.done();
      expect(drawn(open(save(m), `a.${kind}`))).toBe('106 H2_');
      at = page(m);
      select(at.host, 0, 2, 0);
      at.editor.toggle('subscript');
      at.done();
      expect(drawn(open(save(m), `a.${kind}`))).toBe('1_0_6 H2_');
    });
  }
  it('an input method that adds to the end of a raised run does not raise what it added', () => {
    const m = open(FILES.docx(), 'a.docx');
    const { host, done } = page(m);
    const box = host.querySelector('.doc-text')!;
    select(host, 1, 1, 1);
    box.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    const text = host.querySelectorAll('p span')[1].firstChild!;
    text.textContent = '6米';
    getSelection()!.setBaseAndExtent(text, 2, text, 2);
    box.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    done();
    expect(drawn(m)).toBe('106^米 H2_');
  });
});
function docxOr(_kind: string, make: () => Uint8Array) { return make(); }

const marks = (m: DocModel) => { const of = listMarks(m.blocks, m.kind); return paras(m).map((p) => `${of.get(p.id) ?? ''}${plainText(p)}`); };
const lvl = (fmt: string, text = '%1、', start = 1) => `<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="${start}"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>`;
const item = (t: string) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>${run(t)}</w:p>`;
const listed = (fmt: string, start = 1, count = 2) => marks(open(docx(Array.from({ length: count }, () => item('')).join(''), lvl(fmt, '%1', start)), 'a.docx')).map((x) => x.trim());

describe('Chinese and other East Asian numbering', () => {
  it('Word', () => {
    for (const fmt of ['taiwaneseCountingThousand', 'chineseCountingThousand', 'chineseCounting', 'taiwaneseCounting']) expect(listed(fmt, 1), fmt).toEqual(['一', '二']);
    expect(listed('taiwaneseCountingThousand', 10)).toEqual(['十', '十一']);
    expect(listed('chineseCountingThousand', 20)).toEqual(['二十', '二十一']);
    expect(listed('taiwaneseCountingThousand', 101)).toEqual(['一百零一', '一百零二']);
    expect(listed('chineseCountingThousand', 1010)).toEqual(['一千零一十', '一千零一十一']);
    expect(listed('chineseCounting', 100)).toEqual(['一○○', '一○一']);
    expect(listed('ideographDigital', 10)).toEqual(['一〇', '一一']);
    expect(listed('ideographTraditional')).toEqual(['甲', '乙']);
    expect(listed('ideographZodiac', 12)).toEqual(['亥', '13']);
    expect(listed('ideographZodiacTraditional')).toEqual(['甲子', '乙丑']);
    expect(listed('ideographLegalTraditional', 2)).toEqual(['貳', '參']);
    expect(listed('chineseLegalSimplified', 10)).toEqual(['壹拾', '壹拾壹']);
    expect(listed('decimalFullWidth', 9)).toEqual(['９', '１０']);
    expect(listed('decimalEnclosedCircle')).toEqual(['①', '②']);
    expect(listed('decimalEnclosedParen')).toEqual(['⑴', '⑵']);
    expect(listed('ideographEnclosedCircle')).toEqual(['㊀', '㊁']);
    expect(listed('constructor')).toEqual(['1', '2']);
  });
  it('OpenDocument', () => {
    const odtList = (format: string) => {
      const style = `<text:list-style style:name="L"><text:list-level-style-number text:level="1" style:num-format="${format}" style:num-suffix="、"/></text:list-style>`;
      return marks(open(odt('<text:list text:style-name="L"><text:list-item><text:p>甲</text:p></text:list-item><text:list-item><text:p>乙</text:p></text:list-item></text:list>', style), 'a.odt'));
    };
    expect(odtList('一, 二, 三, ...')).toEqual(['一、 甲', '二、 乙']);
    expect(odtList('壹, 貳, 參, ...')).toEqual(['壹、 甲', '貳、 乙']);
    expect(odtList('壹, 贰, 叁, ...')).toEqual(['壹、 甲', '贰、 乙']);
    expect(odtList('甲, 乙, 丙, ...')).toEqual(['甲、 甲', '乙、 乙']);
    expect(odtList('子, 丑, 寅, ...')).toEqual(['子、 甲', '丑、 乙']);
    expect(odtList('１, ２, ３, ...')).toEqual(['１、 甲', '２、 乙']);
    expect(odtList('①, ②, ③, ...')).toEqual(['①、 甲', '②、 乙']);
  });
  it('rich text list tables, with the punctuation given as a Chinese code page writes it', () => {
    const level = (nfc: number) => `{\\*\\listtable{\\list{\\listlevel\\levelnfc${nfc}\\levelstartat1{\\leveltext\\uc2\\'02\\'00\\u12289\\'a1\\'42;}{\\levelnumbers\\'01;}}\\listid5}}{\\*\\listoverridetable{\\listoverride\\listid5\\ls1}}`;
    const list = (nfc: number) => marks(open(rtf(`${level(nfc)}\\pard\\ls1 a\\par\\pard\\ls1 b\\par`), 'a.rtf'));
    expect(list(39)).toEqual(['一、 a', '二、 b']);
    expect(list(35)).toEqual(['一、 a', '二、 b']);
    expect(list(30)).toEqual(['甲、 a', '乙、 b']);
    expect(list(38)).toEqual(['壹、 a', '贰、 b']);
    expect(list(18)).toEqual(['①、 a', '②、 b']);
  });
  it('rich text numbers given on the paragraph, with more than one word around them', () => {
    const list = (kind: string) => marks(open(rtf(`\\pard{\\*\\pn\\pnlvlbody\\${kind}{\\pntxtb\\uc1\\u31532?}{\\pntxta\\uc1\\u26781?\\u65306?}}a\\par b\\par`), 'a.rtf'));
    expect(list('pnzodiac')).toEqual(['第甲條： a', '第乙條： b']);
    expect(list('pnzodiacd')).toEqual(['第子條： a', '第丑條： b']);
    expect(list('pncnum')).toEqual(['第①條： a', '第②條： b']);
  });
});

describe('a Word hyphen that never breaks a line', () => {
  const body = '<w:p><w:r><w:t>Call 9123</w:t><w:noBreakHyphen/><w:t>4567</w:t></w:r></w:p>';
  it('is drawn and copied', () => {
    const m = open(docx(body), 'a.docx');
    const { host, done } = page(m);
    expect(host.querySelector('p')!.textContent).toBe('Call 9123‑4567');
    done();
    expect(plainText(paras(m)[0])).toBe('Call 9123‑4567');
  });
  it('stays the same mark after an edit, and can be taken out like a letter', () => {
    const m = open(docx(body), 'a.docx');
    typeAfter(m, 0, ' now');
    expect(main(save(m))).toContain('9123</w:t><w:noBreakHyphen/><w:t xml:space="preserve">4567 now</w:t>');
    const { host, done } = page(m);
    select(host, 10, 10);
    send(host, 'deleteContentBackward');
    done();
    expect(main(save(m))).not.toContain('noBreakHyphen');
    expect(plainText(paras(m)[0])).toBe('Call 91234567 now');
  });
  it('a hyphen the file wrote as a letter stays a letter', () => {
    const m = open(docx('<w:p><w:r><w:t>a‑b</w:t></w:r></w:p>'), 'a.docx');
    typeAfter(m, 0, 'c');
    expect(main(save(m))).toContain('a‑bc');
  });
  it('rich text writes it back as its own sign', () => {
    const m = open(rtf('\\pard a\\_b\\par'), 'a.rtf');
    typeAfter(m, 0, 'c');
    expect(latin(save(m))).toContain('a\\_bc');
  });
  it('breaks, returns and tabs in a kept part do not run words together', () => {
    const m = open(docx(`<w:p>${run('a')}<w:r><w:cr/></w:r>${run('b')}<w:r><w:br w:type="column"/></w:r>${run('c')}<w:r><w:ptab w:alignment="right"/></w:r>${run('d')}<w:fldSimple w:instr="x"><w:r><w:t>e</w:t><w:tab/><w:t>f</w:t><w:noBreakHyphen/></w:r></w:fldSimple></w:p>`), 'a.docx');
    expect(plainText(paras(m)[0])).toBe('a\nb\nc\tde\tf‑');
    const control = open(docx('<w:sdt><w:sdtContent><w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="1"/></w:tabs></w:pPr><w:r><w:t>g</w:t></w:r></w:p></w:sdtContent></w:sdt>'), 'a.docx');
    expect((control.blocks[0] as { text: string }).text).toBe('g');
  });
});

describe('rich text whose body opens with a word', () => {
  it('keeps that word in the body', () => {
    for (const [body, want] of [['\\tab a\\par', '\ta'], ['\\u20013?a\\par', '中a'], ['\\emdash a\\par', '\u2014a'], ['\\line a\\par', '\na']]) {
      expect(plainText(paras(open(rtf(body), 'a.rtf'))[0]), body).toBe(want);
    }
  });
});

describe('many groups in rich text with many settings in force', () => {
  const name = (i: number) => `z${String.fromCharCode(97 + Math.floor(i / 26))}${String.fromCharCode(97 + (i % 26))}`;
  const SETTINGS = Array.from({ length: 155 }, (_, i) => `\\${name(i)}`).join('');
  const STOPS = Array.from({ length: 155 }, (_, i) => `\\tx${i + 1}`).join('');
  const quick = (file: Uint8Array) => {
    const at = performance.now();
    try { save(open(file, 'a.rtf')); } catch (e) { if (!(e instanceof DocError)) throw e; }
    expect(performance.now() - at).toBeLessThan(2500);
  };
  it('empty groups', () => { quick(rtf(`${SETTINGS}${STOPS}${'{}'.repeat(100_000)}x\\par`)); });
  it('groups with a letter each', () => { quick(rtf(`${SETTINGS}${STOPS}${'{a}'.repeat(100_000)}\\par`)); });
  it('groups that each change a setting', () => { quick(rtf(`${SETTINGS}${STOPS}${'{\\b a}'.repeat(60_000)}\\par`)); });
  it('groups that each change a tab stop', () => { quick(rtf(`${SETTINGS}${STOPS}${'{\\li1 a}'.repeat(60_000)}\\par`)); });
  it('very many paragraphs', () => { quick(rtf(`${SETTINGS}${STOPS}${'a\\par '.repeat(60_000)}`)); });
  it('very many paragraphs that each change a setting', () => { quick(rtf(`${SETTINGS}${STOPS}${'\\li1 a\\par\\li2 a\\par '.repeat(30_000)}`)); });
  it('pieces go on sharing one copy of the settings, which the undo of the editor does not copy', () => {
    const m = open(rtf(`${SETTINGS}\\tab a\\tab\\par`), 'a.rtf');
    const p = paras(m)[0];
    // The editor's undo copies everything it keeps that is not frozen.
    expect(Object.isFrozen(p.inlines[0].keep!.r)).toBe(true);
    expect(Object.isFrozen(p.keep!.p)).toBe(true);
    expect(p.inlines[2].keep!.r).toBe(p.inlines[0].keep!.r);
  });
  it('a save that would write far more than a document may hold is refused early, with a reason', () => {
    const m = open(rtf(`${SETTINGS}${'\\tab '.repeat(200_000)}\\par`), 'a.rtf');
    format(m, paras(m)[0].id, 0, 200_000, { bold: true });
    const at = performance.now();
    expect(() => save(m)).toThrow(DocError);
    expect(performance.now() - at).toBeLessThan(2500);
  });
  it('what a group sets ends with it', () => {
    const m = open(rtf('\\pard\\b\\tx10 {\\i\\b0\\tx20 a{\\plain b}c}d\\par e\\par'), 'a.rtf');
    const look = (paras(m)[0].inlines as any[]).map((i) => [i.text, i.bold, i.italic]);
    expect(look).toEqual([['a', false, true], ['b', undefined, undefined], ['c', false, true], ['d', true, undefined]]);
    expect(paras(m)[1].keep!.p).toEqual({ '\\tx10': '\\tx10' });
    expect(paras(m)[1].keep!.p).toBe(paras(m)[0].keep!.p);
  });
});
