// Faults found by checking the finished document editor. Each test fails without its fix.
import { describe, it, expect, afterEach } from 'vitest';
import { writeZip } from '../src/tools/convert/archive';
import { open, save, mount, plainText, listMarks, DocModel, Editor, Paragraph, Block } from '../src/docs/text';
import { textEngine } from '../src/docs/text-engine';
import { menuFor, openItem } from '../src/files/actions';
import { setDocOpen } from '../src/docs/opening';

const enc = (s: string) => new TextEncoder().encode(s);
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const WP = (t: string) => `<w:p>${t && `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`}</w:p>`;
const TBL = (...rows: string[][]) => `<w:tbl><w:tblPr/><w:tblGrid>${'<w:gridCol w:w="100"/>'.repeat(rows[0].length)}</w:tblGrid>${rows.map((r) => `<w:tr>${r.map((c) => `<w:tc>${WP(c)}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`;
const docx = (body: string) => writeZip({ '[Content_Types].xml': enc('<Types/>'), 'word/document.xml': enc(`<w:document xmlns:w="${W}"><w:body>${body}</w:body></w:document>`) });

const SHAPES: Record<string, string> = {
  'a table first, two paragraphs after': TBL(['Name', 'Price'], ['Tea', '12']) + WP('Total due') + WP('Signed'),
  'a line, a table, two paragraphs': WP('Intro') + TBL(['a', 'b']) + WP('one') + WP('two'),
  'a table between lines': WP('up') + WP('over') + TBL(['a', 'b'], ['c', 'd']) + WP('down') + WP('end'),
  'two tables in a row': TBL(['a', 'b']) + TBL(['c', 'd']) + WP('after') + WP('last'),
  'only a table': TBL(['a', 'b'], ['c', 'd']),
  'an empty paragraph after a table': TBL(['a']) + WP('') + WP('word') + WP(''),
};

let editor: Editor | undefined;
afterEach(() => { editor?.destroy(); editor = undefined; document.body.innerHTML = ''; });
const boxes = () => Array.from(document.querySelectorAll<HTMLElement>('.doc-text :is(p,h1,h2,h3,h4,h5,h6)[data-id]'));
const spot = (box: HTMLElement, at: number): [Node, number] => {
  const text = box.querySelector('span[data-i]')?.firstChild;
  return text ? [text, at] : [box, 0];
};
const fire = (inputType: string, data?: string) => document.querySelector('.doc-text')!.dispatchEvent(new InputEvent('beforeinput', { inputType, data, bubbles: true, cancelable: true }));
const letters = (blocks: Block[]): string => blocks.map((x) => (x.type === 'paragraph' ? plainText(x) : x.type === 'table' ? x.rows.map((r) => r.cells.map((c) => letters(c.blocks)).join('')).join('') : '')).join('');

const WAYS: Record<string, { put: string; do: (e: Editor) => void }> = {
  typing: { put: 'x', do: () => fire('insertText', 'x') },
  Enter: { put: '', do: () => fire('insertParagraph') },
  'Shift+Enter': { put: '\n', do: () => fire('insertLineBreak') },
  Delete: { put: '', do: () => fire('deleteContentForward') },
  'pasted lines': { put: 'yz', do: (e) => e.words('y\nz') },
  'a page break': { put: '', do: (e) => e.pageBreak() },
};

describe('a change over a selection that starts in a table', () => {
  for (const [shape, body] of Object.entries(SHAPES)) {
    for (const [way, how] of Object.entries(WAYS)) {
      it(`${way}, ${shape}: every selection keeps the words outside it`, () => {
        const file = docx(body);
        const start = open(file, 'a.docx');
        document.body.innerHTML = '';
        editor = mount(document.body, start);
        const sizes = boxes().map((p) => p.textContent!.length);
        editor.destroy();
        const places = sizes.flatMap((n, i) => [...new Set([0, n >> 1, n])].map((at) => [i, at]));
        const wrong: string[] = [];
        for (const [i, a] of places) for (const [j, z] of places) {
          if (j < i || (i === j && z <= a)) continue;
          // A selection that ends at the very start of a later paragraph is taken to end before it.
          if (j > i && a === 0 && z === 0) continue;
          document.body.innerHTML = '';
          const model = open(file, 'a.docx');
          editor = mount(document.body, model);
          const all = boxes(), words = all.map((p) => p.textContent!);
          getSelection()!.setBaseAndExtent(...spot(all[i], a), ...spot(all[j], z));
          const want = words.slice(0, i).join('') + words[i].slice(0, a) + how.put + words[j].slice(z) + words.slice(j + 1).join('');
          try {
            how.do(editor);
            const got = letters(model.blocks), drawn = boxes().map((p) => p.textContent).join('').replace(/\n/g, '');
            if (got !== want) wrong.push(`${i}:${a}-${j}:${z} model ${JSON.stringify(got)} wanted ${JSON.stringify(want)}`);
            if (drawn !== got.replace(/\n/g, '')) wrong.push(`${i}:${a}-${j}:${z} page ${JSON.stringify(drawn)} model ${JSON.stringify(got)}`);
            if (letters(open(save(model), 'a.docx').blocks) !== got) wrong.push(`${i}:${a}-${j}:${z} saved differs`);
          } catch (e) { wrong.push(`${i}:${a}-${j}:${z} ${(e as Error).message}`); }
          editor.destroy();
        }
        expect(wrong.slice(0, 5)).toEqual([]);
      });
    }
  }
});

describe('a change that fails half way', () => {
  it('is taken back whole and said', () => {
    const model = open(docx(WP('one') + WP('two')), 'a.docx'), said: string[] = [];
    editor = mount(document.body, model, { check: () => { throw new Error('made for the test'); }, say: (m) => said.push(m) });
    const [a, b] = boxes();
    getSelection()!.setBaseAndExtent(...spot(a, 0), ...spot(b, 3));
    editor.words('z'.repeat(600_000));
    expect(letters(model.blocks)).toBe('onetwo');
    expect(boxes().map((p) => p.textContent).join('')).toBe('onetwo');
    expect(said).toHaveLength(1);
  });
});

const n = (x: string) => `urn:oasis:names:tc:opendocument:xmlns:${x}`;
const odt = () => writeZip({ mimetype: enc('application/vnd.oasis.opendocument.text'), 'content.xml': enc(`<office:document-content xmlns:office="${n('office:1.0')}" xmlns:text="${n('text:1.0')}" xmlns:style="${n('style:1.0')}"><office:automatic-styles></office:automatic-styles><office:body><office:text><text:p>one</text:p><text:p>two</text:p><text:p>three</text:p></office:text></office:body></office:document-content>`) });
const rtf = () => enc('{\\rtf1\\ansi one\\par two\\par three\\par}');
const FILES: Record<string, () => Uint8Array> = { 'a.docx': () => docx(WP('one') + WP('two') + WP('three')), 'a.odt': odt, 'a.rtf': rtf };
/** Kind, level, sign and words of every paragraph. */
const lists = (m: DocModel) => { const marks = listMarks(m.blocks, m.kind); return m.blocks.filter((b): b is Paragraph => b.type === 'paragraph').map((p) => `${p.list ? `${p.list.kind[0]}${p.list.level} ${marks.get(p.id)}` : ''}${plainText(p)}`); };
const caret = (k: number) => { const t = boxes()[k].querySelector('span')!.firstChild!; getSelection()!.setBaseAndExtent(t, 0, t, 0); };

describe('list choices are saved as they are shown', () => {
  /** b or n and the level for each of the three lines; - leaves a line alone. */
  const CHOICES = ['b0 n1 n1', 'n0 b1 n0', 'b0 n2 n2', 'n0 n1 b0', 'b0 b1 b0', 'n0 - n0', 'b1 b0 n0', 'n2 n0 b1', 'b0 b0 b0', 'n0 b0 n0', 'b1 n1 n1'];
  for (const name of Object.keys(FILES)) for (const spec of CHOICES) {
    it(`${name}: ${spec}`, () => {
      const model = open(FILES[name](), name);
      editor = mount(document.body, model);
      spec.split(' ').forEach((s, k) => { if (s !== '-') { caret(k); editor!.paragraph({ list: { kind: s[0] === 'b' ? 'bullet' : 'number', level: Number(s[1]) } }); } });
      expect(lists(open(save(model), name))).toEqual(lists(model));
    });
  }
  it('changing one item of a list leaves the others', () => {
    const model = open(odt(), 'a.odt');
    editor = mount(document.body, model);
    for (const k of [0, 1, 2]) { caret(k); editor.paragraph({ list: { kind: 'number', level: 0 } }); }
    const saved = open(save(model), 'a.odt');
    editor.destroy();
    document.body.innerHTML = '';
    editor = mount(document.body, saved);
    caret(1);
    editor.paragraph({ list: { kind: 'bullet', level: 0 } });
    expect(lists(open(save(saved), 'a.odt')).map((x) => x.slice(0, 2))).toEqual(['n0', 'b0', 'n0']);
  });
});

describe('only what a file keeps is offered', () => {
  const made = (bytes: Uint8Array, name: string) => {
    const host = document.body.appendChild(document.createElement('div'));
    return textEngine.open(bytes, name, host, { readOnly: false, onChange: () => {}, ask: { say: () => {}, text: async () => null, picture: async () => null } as never });
  };
  it('rich text offers no table, and none can be put in', () => {
    const d = made(rtf(), 'a.rtf');
    expect(d.actions().map((a) => a.id)).not.toContain('table');
    d.destroy();
    const model = open(rtf(), 'a.rtf');
    editor = mount(document.body, model);
    editor.table(2, 2);
    expect(model.blocks.every((b) => b.type === 'paragraph')).toBe(true);
  });
  it('no list is made inside an OpenDocument table, and the buttons say why', () => {
    const d = made(odt(), 'a.odt');
    caret(0);
    d.actions().find((a) => a.id === 'table')!.run('2x2');
    expect(d.actions().filter((a) => a.id === 'bullets' || a.id === 'numbers').map((a) => !!a.off)).toEqual([true, true]);
    d.actions().find((a) => a.id === 'bullets')!.run();
    const table = open(new Uint8Array(d.bytes()), 'a.odt').blocks.find((b) => b.type === 'table');
    expect(table?.type).toBe('table');
    d.destroy();
  });
});

describe('what is linked in rich text stays', () => {
  const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
  const linked = (inside: string) => enc(`{\\rtf1\\ansi see {\\field{\\*\\fldinst{HYPERLINK "https://example.com"}}{\\fldrslt ${inside}}} here\\par}`);
  const words = (bytes: Uint8Array) => (open(bytes, 'a.rtf').blocks[0] as Paragraph).inlines.map((i) => `${i.type === 'text' ? i.text : i.type}${i.link ? '*' : ''}`).join('|');

  it('a tab, a line break and a page break', () => {
    expect(words(linked('one\\tab two\\line three\\page four'))).toBe('see |one*|tab*|two*|break*|three*|break*|four*| here');
  });
  it('a picture put in linked words', () => {
    const model = open(linked('onetwo'), 'a.rtf');
    editor = mount(document.body, model);
    const text = boxes()[0].querySelectorAll('span')[1].firstChild!;
    getSelection()!.setBaseAndExtent(text, 3, text, 3);
    editor.picture(PNG);
    const p = model.blocks[0] as Paragraph;
    p.inlines.find((i) => i.type === 'image')!.link = 'https://example.com';
    expect(words(save(model))).toBe('see |one*|image*|two*| here');
  });
  it('the words of a field that stays kept', () => {
    const p = open(enc('{\\rtf1\\ansi p {\\field{\\*\\fldinst PAGE}{\\fldrslt \\u20013?\\tab x}}\\par}'), 'a.rtf').blocks[0] as Paragraph;
    expect(p.inlines[1]).toMatchObject({ type: 'kept', text: '\u4e2d\tx' });
  });
});

it('a rich text file that begins with a link shows it', () => {
  const p = open(enc('{\\rtf1\\ansi {\\field{\\*\\fldinst{HYPERLINK "https://example.com"}}{\\fldrslt site}}\\par}'), 'a.rtf').blocks[0] as Paragraph;
  expect(plainText(p)).toBe('site');
});

/** A clipboard as the browser hands it to the page. */
const board = () => { const held = new Map<string, string>(); return { held, setData: (t: string, v: string) => void held.set(t, v), getData: (t: string) => held.get(t) ?? '' }; };
const act = (type: 'cut' | 'copy' | 'paste', clipboardData: ReturnType<typeof board>) => document.querySelector('.doc-text')!.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { clipboardData }));
const span = (a: number, from: number, b = a, to = from) => {
  const at = (k: number, n: number): [Node, number] => { let left = n; for (const c of Array.from(boxes()[k].childNodes) as HTMLElement[]) { if (c.dataset?.i === undefined) continue; const text = c.dataset.atom === undefined ? c.firstChild : null, size = text ? text.textContent!.length : 1; if (left <= size && text) return [text, left]; if (!text && left === 0) return [boxes()[k], Array.prototype.indexOf.call(boxes()[k].childNodes, c)]; left -= size; } return [boxes()[k], boxes()[k].childNodes.length]; };
  getSelection()!.setBaseAndExtent(...at(a, from), ...at(b, to));
};
const DOTS = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const shape = (m: DocModel) => m.blocks.map(function one(b): string { return b.type === 'table' ? `T(${b.rows.map((r) => r.cells.map((c) => c.blocks.map(one).join('+')).join(',')).join(';')})` : b.type === 'kept' ? 'KEPT' : `${b.heading ? `h${b.heading}` : 'p'}:${b.inlines.map((i) => (i.type === 'text' ? `${i.bold ? '*' : ''}${i.text}` : i.type)).join('|')}`; });
const back = (m: DocModel, name: string) => shape(open(save(m), name));

describe('what is moved about inside a document arrives as it was', () => {
  for (const name of Object.keys(FILES)) {
    it(`${name}: a picture alone, cut and pasted`, () => {
      const model = open(FILES[name](), name);
      editor = mount(document.body, model);
      span(0, 3);
      editor.picture(DOTS);
      span(0, 3, 0, 4);
      const data = board();
      act('cut', data);
      expect(shape(model)[0]).toBe('p:one');
      span(1, 3);
      act('paste', data);
      expect(shape(model)).toEqual(['p:one', 'p:two|image', 'p:three']);
      expect(back(model, name)).toEqual(shape(model));
    });
    it(`${name}: a heading with bold words, cut and pasted into an empty line, and pasted twice`, () => {
      const model = open(FILES[name](), name);
      editor = mount(document.body, model);
      span(0, 0);
      editor.paragraph({ heading: 2 });
      span(0, 0, 0, 3);
      editor.toggle('bold');
      span(0, 0, 0, 3);
      const data = board();
      act('cut', data);
      span(2, 5);
      editor.words('\n');
      act('paste', data);
      expect(shape(model).slice(-2)).toEqual(['p:three', expect.stringMatching(/^h2:\*one$/)]);
      editor.words('\n');
      act('paste', data);
      expect(shape(model).join()).toContain('one');
      expect(back(model, name).join().match(/\*one/g)).toHaveLength(2);
    });
    it(`${name}: words with looks into the middle of a line, and several lines`, () => {
      const model = open(FILES[name](), name);
      editor = mount(document.body, model);
      span(0, 0, 0, 3);
      editor.toggle('bold');
      span(0, 1, 1, 2);
      const data = board();
      act('cut', data);
      expect(shape(model)).toEqual(['p:*o|o', 'p:three']);
      span(1, 5);
      act('paste', data);
      expect(shape(model)).toEqual(['p:*o|o', 'p:three|*ne', 'p:tw']);
      expect(back(model, name)).toEqual(shape(model));
    });
  }
  for (const name of ['a.docx', 'a.odt']) {
    it(`${name}: a whole table, cut and pasted elsewhere, and copied beside itself`, () => {
      const model = open(FILES[name](), name);
      editor = mount(document.body, model);
      span(0, 3);
      editor.table(2, 2);
      editor.words('cell');
      const made = shape(model);
      const table = made.find((x) => x.startsWith('T('))!;
      // From the end of the line above to the start of the line below.
      const below = boxes().findIndex((b, k) => k > 0 && !b.closest('table'));
      span(below, 0);
      editor.words('after');
      span(0, 0);
      editor.paragraph({ heading: 2 });
      const before = shape(model);
      span(0, 3, below, 0);
      const data = board();
      act('cut', data);
      expect(shape(model).join()).not.toContain('T(');
      // Put back where it was, everything is as before: the line under the table is no heading.
      act('paste', data);
      expect(shape(model)).toEqual(before);
      editor.undo();
      span(boxes().length - 1, boxes()[boxes().length - 1].textContent!.length);
      act('paste', data);
      expect(shape(model).filter((x) => x === table)).toHaveLength(1);
      expect(back(model, name).filter((x) => x === table)).toHaveLength(1);
      act('paste', data);
      expect(back(model, name).filter((x) => x === table)).toHaveLength(2);
    });
  }
  it('words from elsewhere are only words, also when they read the same', () => {
    const model = open(FILES['a.docx'](), 'a.docx');
    editor = mount(document.body, model);
    span(0, 0, 0, 3);
    editor.toggle('bold');
    span(0, 0, 0, 3);
    act('copy', board());
    const other = board();
    other.setData('text/plain', 'one');
    span(2, 5);
    act('paste', other);
    expect(shape(model)[2]).toBe('p:threeone');
    editor.paste('one');
    expect(shape(model)[2]).toBe('p:threeone|*one');
  });
});

describe('a change of looks leaves the words selected', () => {
  for (const name of Object.keys(FILES)) it(name, () => {
    const model = open(FILES[name](), name);
    editor = mount(document.body, model);
    span(0, 1, 1, 2);
    const chosen = () => getSelection()!.toString();
    const was = chosen();
    editor.toggle('bold');
    editor.toggle('italic');
    editor.format({ size: 18 });
    editor.paragraph({ align: 'center' });
    editor.paragraph({ list: { kind: 'bullet', level: 0 } });
    expect(chosen()).toBe(was);
    expect(shape(model).slice(0, 2)).toEqual(['p:o|*ne', 'p:*tw|o']);
    expect((model.blocks[0] as Paragraph).inlines[1]).toMatchObject({ italic: true, size: 18 });
    editor.undo();
    expect(chosen()).toBe(was);
  });
});

describe('the setting for a double click on a document', () => {
  const file = { id: 'f1', kind: 'file', name: 'n.docx', size: 1, parent: 'root' } as never;
  afterEach(() => { setDocOpen('here'); delete (globalThis as any).materialStorage; location.hash = ''; });
  const offered = () => menuFor([file]).map((i) => i.label);
  it('opens it here unless another choice was made', () => {
    openItem(file);
    expect(location.hash).toBe('#/doc/f1');
    expect(offered()).not.toContain('Open in Material Docs');
  });
  it('hands it to another program where the app can, and the menu still leads to the editor', () => {
    const handed: string[] = [];
    (globalThis as any).materialStorage = { storage: { outside: (id: string) => handed.push(id) } };
    setDocOpen('other');
    openItem(file);
    expect([handed, location.hash]).toEqual([['f1'], '']);
    expect(offered()).toContain('Open in Material Docs');
  });
  it('a choice that cannot be kept to falls back to the editor', () => {
    setDocOpen('other');
    openItem(file);
    expect(location.hash).toBe('#/doc/f1');
  });
});
