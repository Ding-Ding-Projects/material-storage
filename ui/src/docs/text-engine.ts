// The text document engine as the frame sees it: its page, its facts and its actions.
import { tp } from '../i18n';
import type { DocAction, Editing, Engine, Kept, Spot } from './engine';
import { Block, DocModel, DocError, Paragraph, mount, open, paragraphsOf, plainText, save } from './text';
import { labels } from './text/mount';

const words = (s: string): number => {
  if (!Intl.Segmenter) return s.split(/\s+/).filter(Boolean).length;
  let n = 0;
  for (const x of new Intl.Segmenter(undefined, { granularity: 'word' }).segment(s)) if (x.isWordLike) n++;
  return n;
};
const FONTS = ['Google Sans Flex', 'Noto Serif', 'Noto Sans HK', 'Google Sans Code', 'Arial', 'Times New Roman'];
const SIZES = [9, 10, 11, 12, 14, 16, 18, 22, 28, 36, 48];
const colours = (): [string, string][] => [['', tp('Automatic', '自動')], ['000000', tp('Black', '黑')], ['C1211F', tp('Red', '紅')], ['B25000', tp('Orange', '橙')], ['00682E', tp('Green', '綠')], ['2155CD', tp('Blue', '藍')], ['7B3FBF', tp('Purple', '紫')], ['5F6368', tp('Grey', '灰')]];
const marks = (): [string, string][] => [['', tp('No marker', '唔畫')], ['FFFF00', tp('Yellow', '黃')], ['B9F6CA', tp('Green', '綠')], ['B3E5FC', tp('Blue', '藍')], ['FFCDD2', tp('Pink', '粉紅')]];
const NONE = { bold: undefined, italic: undefined, underline: undefined, strike: undefined, script: 'none' as const, color: '', highlight: '', font: '', size: undefined };

function keptIn(blocks: Block[], add: (label: string, text: string, id: number) => void): void {
  for (const b of blocks) {
    if (b.type === 'kept') { if (b.label || b.text) add(b.label, b.text, b.id); }
    else if (b.type === 'paragraph') { for (const i of b.inlines) if (i.type === 'kept' && i.label) add(i.label, i.text, b.id); }
    else for (const r of b.rows) for (const c of r.cells) keptIn(c.blocks, add);
  }
}
const coloured = (m: DocModel): boolean => [...paragraphsOf(m).values()].some((p) => p.inlines.some((i) => i.type === 'text' && (!!i.color || !!i.highlight)));

export const textEngine: Engine = {
  open(bytes, name, host, o): Editing {
    const model = open(bytes, name);
    const editor = mount(host, model, { readOnly: o.readOnly, onChange: () => o.onChange() });
    const page = host.querySelector<HTMLElement>('.doc-text')!;
    page.setAttribute('aria-label', tp(`Text of ${name}`, `${name} 嘅內文`));
    if (!o.readOnly) { page.setAttribute('role', 'textbox'); page.setAttribute('aria-multiline', 'true'); }
    const show = (id: number) => host.querySelector(`[data-id="${id}"]`)?.scrollIntoView?.({ block: 'center' });
    /** A command that cannot be done says why instead of failing in silence. */
    const safe = (f: () => void) => { try { f(); } catch (e) { o.ask.say(e instanceof DocError ? e.message : String((e as Error).message)); } };

    function actions(): DocAction[] {
      if (o.readOnly) return [];
      const now = editor.current(), look = now?.look ?? {}, para = now?.paragraph;
      const a = (id: string, task: string, group: string, icon: string, label: string, run: (v?: string) => void, more: Partial<DocAction> = {}): DocAction => ({ id, task, group, icon, label, run: (v) => safe(() => run(v)), ...more });
      const clip = (id: 'cut' | 'copy', icon: string, label: string, shortcut: string) => a(id, 'write', 'clip', icon, label, () => { if (!document.execCommand?.(id)) o.ask.say(tp(`Press ${shortcut} to do this here.`, `喺呢度請撳 ${shortcut}。`)); }, { shortcut });
      const list = para?.list;
      // A look is given to words that are selected; with only a caret there is nothing to give it to.
      const pick = now?.selected ? {} : { off: tp('Select some words first.', '先揀啲字。') };
      const paste = !navigator.clipboard?.readText ? [] : [a('paste', 'write', 'clip', 'content_paste', tp('Paste', '貼上'), () => { void navigator.clipboard.readText().then((text) => safe(() => editor.words(text)), () => o.ask.say(tp('Press Ctrl+V to paste here.', '喺呢度請撳 Ctrl+V 貼上。'))); }, { shortcut: 'Ctrl+V' })];
      const out: DocAction[] = [
        ...paste, clip('cut', 'content_cut', tp('Cut', '剪下'), 'Ctrl+X'), clip('copy', 'content_copy', tp('Copy', '複製'), 'Ctrl+C'),
        a('style', 'write', 'style', 'format_paragraph', tp('Paragraph style', '段落樣式'), (v) => editor.paragraph({ heading: Number(v) }), { named: true, value: String(para?.heading ?? 0), choices: [['0', tp('Body text', '內文')], ['1', tp('Title', '大標題')], ['2', tp('Heading 1', '標題 1')], ['3', tp('Heading 2', '標題 2')], ['4', tp('Heading 3', '標題 3')]] }),
        a('font', 'write', 'font', 'font_download', tp('Font', '字型'), (v) => editor.format({ font: v }), { ...pick, named: true, value: look.font ?? '', choices: [['', tp('The file’s font', '檔案嘅字型')], ...FONTS.map((f): [string, string] => [f, f])] }),
        a('size', 'write', 'font', 'format_size', tp('Text size', '字體大細'), (v) => editor.format({ size: v ? Number(v) : undefined }), { ...pick, named: true, value: look.size ? String(look.size) : '', choices: [['', tp('Usual', '平時')], ...SIZES.map((s): [string, string] => [String(s), `${s} pt`])] }),
        a('bold', 'write', 'look', 'format_bold', tp('Bold', '粗體'), () => editor.toggle('bold'), { ...pick, shortcut: 'Ctrl+B', on: !!look.bold }),
        a('italic', 'write', 'look', 'format_italic', tp('Italic', '斜體'), () => editor.toggle('italic'), { ...pick, shortcut: 'Ctrl+I', on: !!look.italic }),
        a('underline', 'write', 'look', 'format_underlined', tp('Underline', '底線'), () => editor.toggle('underline'), { ...pick, shortcut: 'Ctrl+U', on: !!look.underline }),
        a('strike', 'write', 'look', 'strikethrough_s', tp('Strike through', '刪除線'), () => editor.toggle('strike'), { ...pick, on: !!look.strike }),
        a('super', 'write', 'look', 'superscript', tp('Raised letters', '上標'), () => editor.toggle('superscript'), { ...pick, shortcut: 'Ctrl+.', on: look.script === 'super' }),
        a('sub', 'write', 'look', 'subscript', tp('Lowered letters', '下標'), () => editor.toggle('subscript'), { ...pick, shortcut: 'Ctrl+,', on: look.script === 'sub' }),
        a('colour', 'write', 'colour', 'format_color_text', tp('Text colour', '文字顏色'), (v) => editor.format({ color: v }), { ...pick, value: look.color ?? '', choices: colours() }),
        a('marker', 'write', 'colour', 'format_ink_highlighter', tp('Marker', '螢光筆'), (v) => editor.format({ highlight: v }), { ...pick, value: look.highlight ?? '', choices: marks() }),
        a('clear', 'write', 'colour', 'format_clear', tp('Clear the look', '清除格式'), () => editor.format(NONE), pick),
        ...([['left', 'format_align_left', tp('Left', '靠左')], ['center', 'format_align_center', tp('Centre', '置中')], ['right', 'format_align_right', tp('Right', '靠右')], ['justify', 'format_align_justify', tp('Both sides', '兩邊對齊')]] as const).map(([v, icon, label]) => a(`align-${v}`, 'write', 'align', icon, label, () => editor.paragraph({ align: v }), { on: (para?.align || 'left') === v })),
        a('bullets', 'write', 'lists', 'format_list_bulleted', tp('Bullets', '項目符號'), () => editor.paragraph({ list: list?.kind === 'bullet' ? null : { kind: 'bullet', level: list?.level ?? 0 } }), { on: list?.kind === 'bullet' }),
        a('numbers', 'write', 'lists', 'format_list_numbered', tp('Numbers', '編號'), () => editor.paragraph({ list: list?.kind === 'number' ? null : { kind: 'number', level: list?.level ?? 0 } }), { on: list?.kind === 'number' }),
        // Only a list item has levels the three formats all keep.
        ...(list ? [a('outdent', 'write', 'lists', 'format_indent_decrease', tp('Less indent', '減少縮排'), () => editor.paragraph({ list: { kind: list.kind, level: Math.max(0, list.level - 1) } })), a('indent', 'write', 'lists', 'format_indent_increase', tp('More indent', '增加縮排'), () => editor.paragraph({ list: { kind: list.kind, level: Math.min(8, list.level + 1) } }))] : []),

        a('table', 'insert', 'things', 'table', tp('Table', '表格'), (v) => { const [r, c] = v!.split('x').map(Number); editor.table(r, c); }, { named: true, choices: [['2x2', '2 × 2'], ['3x3', '3 × 3'], ['4x3', '4 × 3'], ['5x4', '5 × 4'], ['8x5', '8 × 5']] }),
        a('picture', 'insert', 'things', 'image', tp('Picture', '圖片'), () => { void o.ask.picture().then((data) => { if (data) safe(() => editor.picture(data)); }); }, { named: true }),
        a('link', 'insert', 'things', 'link', tp('Link', '連結'), () => { void o.ask.text(tp('Link address', '連結網址'), look.link ?? 'https://').then((href) => { if (href !== null) safe(() => editor.link(href)); }); }, { named: true, shortcut: 'Ctrl+K' }),
        ...(look.link ? [a('unlink', 'insert', 'things', 'link_off', tp('Take the link off', '攞走連結'), () => editor.link(''), { named: true, ...pick })] : []),
        a('break', 'insert', 'things', 'insert_page_break', tp('Page break', '分頁'), () => editor.pageBreak(), { named: true }),

        ...(now?.table ? [
          a('row-add', 'table', 'rows', 'add_row_below', tp('Row below', '下面加一行'), () => editor.row('add'), { named: true }),
          a('row-remove', 'table', 'rows', 'delete_sweep', tp('Take the row out', '刪除呢行'), () => editor.row('remove'), { named: true }),
          a('column-add', 'table', 'columns', 'add_column_right', tp('Column right', '右邊加一欄'), () => editor.column('add'), { named: true }),
          a('column-remove', 'table', 'columns', 'delete_forever', tp('Take the column out', '刪除呢欄'), () => editor.column('remove'), { named: true }),
        ] : []),
      ];
      return out;
    }

    return {
      bytes: () => save(model),
      tasks: () => (o.readOnly ? [] : [{ id: 'write', label: tp('Write', '寫嘢'), icon: 'edit' }, { id: 'insert', label: tp('Insert', '插入'), icon: 'add' }, ...(editor.current()?.table ? [{ id: 'table', label: tp('Table', '表格'), icon: 'table' }] : [])]),
      actions,
      find: { pieces: () => editor.texts(), mark: (hits, current, reveal) => editor.mark(hits, current, reveal), replace: (edits) => safe(() => editor.replace(edits)) },
      count: () => {
        const all = editor.texts().map((t) => t.text.replace(/\uFFFC/g, ''));
        const letters = (s: string) => [...s].length;
        return [
          [tp('Words', '字詞'), all.reduce((n, t) => n + words(t), 0)],
          [tp('Characters', '字元'), all.reduce((n, t) => n + letters(t.replace(/\n/g, '')), 0)],
          [tp('Characters without spaces', '字元（唔計空格）'), all.reduce((n, t) => n + letters(t.replace(/\s/g, '')), 0)],
          [tp('Paragraphs with words', '有字嘅段落'), all.filter((t) => t.trim()).length],
        ];
      },
      printable: () => {
        const copy = page.cloneNode(true) as HTMLElement;
        for (const name of ['contenteditable', 'role', 'aria-multiline']) copy.removeAttribute(name);
        for (const e of Array.from(copy.querySelectorAll('[data-found]'))) e.removeAttribute('data-found');
        const sheet = document.createElement('div');
        sheet.className = 'dx-page';
        sheet.append(copy);
        return sheet;
      },
      undo: () => editor.undo(),
      redo: () => editor.redo(),
      history: () => editor.history(),
      facts: () => {
        const n = [...paragraphsOf(model).values()].reduce((sum, p) => sum + words(plainText(p)), 0);
        return [tp(n === 1 ? '1 word' : `${n} words`, `${n} 個字詞`), { docx: 'Word', odt: 'OpenDocument', rtf: 'RTF' }[model.kind]];
      },
      outline: (): Spot[] => model.blocks.filter((b): b is Paragraph => b.type === 'paragraph' && !!b.heading && !!plainText(b).trim()).map((p) => ({ text: plainText(p), level: p.heading, show: () => show(p.id) })),
      kept: (): Kept[] => {
        const found = new Map<string, Kept>();
        keptIn(model.blocks, (label, text, id) => { const k = labels()[label] ?? tp('Kept part', '保留部分'), have = found.get(k); if (have) have.count++; else found.set(k, { label: k, text: text.slice(0, 120), count: 1, show: () => show(id) }); });
        return [...found.values()];
      },
      notes: model.notes,
      coloured: coloured(model),
      destroy: () => editor.destroy(),
    };
  },
};
