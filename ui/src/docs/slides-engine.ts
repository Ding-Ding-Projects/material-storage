// The slide engine as the frame sees it: its workplace, its facts and its actions.
import { tp } from '../i18n';
import type { DocAction, Editing, Engine, Hit, Kept } from './engine';
import { draw, everything, narrowed, open, plainText, type Command, type ShapeName, type TextFormat } from './slides';
import { Desk, partName, titleOf, type Cell } from './deck/desk';
import type { Align } from './deck/geometry';
import { inks, pages } from './deck/panel';
import { Screen } from './deck/screen';
import { Show, shownIn } from './deck/show';
import { settings } from '../settings';
import css from '../styles/deck.css?inline';

/** The look of the slides comes with their code, so that a start without them carries neither. */
function dress(): void {
  if (document.getElementById('deck-css')) return;
  const s = document.createElement('style'); s.id = 'deck-css'; s.textContent = css; document.head.append(s);
}
const FONTS = ['Arial', 'Calibri', 'Google Sans Flex', 'Noto Serif', 'Noto Sans HK', 'Times New Roman', 'Google Sans Code'];
const SIZES = [10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 54, 66, 80, 96];
const SIZE = (): [string, string, number, number][] => [['wide', tp('16:9 Sideways', '16:9 打橫'), 960, 540], ['old', tp('4:3 Sideways', '4:3 打橫'), 720, 540], ['tall', tp('9:16 Upright', '9:16 打直'), 540, 960], ['a4', tp('A4 Sideways', 'A4 打橫'), 842, 595]];
const SHAPE = (): [ShapeName, string][] => [['rect', tp('Box', '長方形')], ['roundRect', tp('Rounded box', '圓角長方形')], ['ellipse', tp('Circle', '圓形')], ['triangle', tp('Triangle', '三角形')], ['diamond', tp('Diamond', '菱形')], ['rightArrow', tp('Arrow', '箭咀')], ['line', tp('Line', '線')]];
let segmenter: Intl.Segmenter | undefined;
const words = (s: string): number => { if (!Intl.Segmenter) return s.split(/\s+/).filter(Boolean).length; let n = 0; for (const x of (segmenter ??= new Intl.Segmenter(undefined, { granularity: 'word' })).segment(s)) if (x.isWordLike) n++; return n; };
let screens = 0;

/** `whole` is the thing of the slide the words stand in: the box itself, or the group around it. */
interface Place { slide: number; item?: string; whole?: string; cell?: Cell; text: string; /** An earlier thing of the slide has the same number in the file, so a change would reach that one. */ twin?: boolean }

export const slidesEngine: Engine = {
  open(bytes, name, host, o): Editing {
    const deck = open(bytes, name);
    dress();
    let screen: Screen;
    const desk = new Desk(deck, o.readOnly, () => { screen.changed(); o.onChange(); }, o.ask);
    screen = new Screen(desk, host, () => o.onLook?.(), String(++screens));
    screen.render();
    // Another look, another language and another width of the window change what stands around the slide.
    const deaf = settings.subscribe((_s, what) => { if (what.some((k) => ['look', 'language', 'schoolMode'].includes(k))) desk.draw(); });
    const width = typeof matchMedia === 'function' ? matchMedia('(max-width: 1100px)') : undefined, turned = () => desk.draw(); width?.addEventListener?.('change', turned);
    let show: Show | undefined, places: Place[] = [], keptAt = -1, kept: Kept[] = [];

    /** Every stretch of words of the deck that can be searched: boxes, cells and notes, slide by slide, and what is kept together as a group. */
    function pieces(): { id: number; text: string }[] {
      places = [];
      for (let i = 0; i < deck.count; i++) {
        const s = deck.slide(i), ids = new Set<string>();
        for (const { item, whole } of everything(s.items)) {
          const at = { slide: i, item: item.id, whole: whole.id, twin: ids.has(item.id) };
          ids.add(item.id);
          if (item.kind === 'table') item.cells?.forEach((row, r) => row.forEach((c, n) => { if (!c.hidden) places.push({ ...at, cell: [r, n], text: plainText(c.text) }); }));
          else if (item.text) places.push({ ...at, text: plainText(item.text) });
        }
        if (s.notes) places.push({ slide: i, text: s.notes });
      }
      return places.map((p, id) => ({ id, text: p.text }));
    }
    const mark = (hits: Hit[], current: number, reveal?: boolean): void => {
      const now = hits[current], at = now && places[now.id];
      if (at && reveal) { if (desk.at !== at.slide) desk.go(at.slide); if (at.whole) desk.choose([at.whole], at.whole === at.item ? at.cell : undefined); else desk.choose([]); }
      const here = hits.flatMap((h) => { const p = places[h.id]; return p?.item && p.whole && p.slide === desk.at ? [{ ...h, item: p.item, whole: p.whole, cell: p.cell, of: h }] : []; });
      screen.stage.hits = { all: here, now: here.find((h) => h.of === now) };
      screen.render();
    };
    const replace = (edits: (Hit & { text: string })[]): number => {
      desk.stop();
      // From the last to the first, so that no place moves before it is used.
      const can = edits.filter((e) => places[e.id] && !places[e.id].twin), order = can.sort((a, b) => b.id - a.id || b.from - a.from), commands: Command[] = [], now = new Map<number, string>();
      for (const e of order) {
        const p = places[e.id], was = now.get(e.id) ?? p.text, text = was.slice(0, e.from) + e.text + was.slice(e.to);
        now.set(e.id, text);
        const what = { slide: p.slide, text, edit: narrowed(was, text, { at: e.from, gone: e.to - e.from, put: e.text.length }) };
        commands.push(p.item ? { type: 'text', id: p.item, ...(p.cell ? { cell: p.cell } : {}), ...what } : { type: 'notes', ...what });
      }
      if (can.length < edits.length) o.ask.say(tp('Some words were left as they are: their box has the same number in the file as another one.', '有啲字冇改到：佢哋個框喺檔案入面同另一個框用同一個編號。'));
      if (!desk.run(commands)) return 0;
      desk.stale = true; desk.draw();
      return can.length;
    };
    /** From this slide, or from the first one that is not left out. */
    const begin = (from?: number): void => { desk.settle(); if (!deck.count || show) return; if (!shownIn(deck, from).length) { o.ask.say(tp('Every slide is left out of the show. Put one back in, or start from this slide.', '全部投影片都設定咗播放嗰陣唔出。放返一張入去，或者由呢張開始。')); return; } desk.stop(); show = new Show(deck, from, (at) => { show = undefined; if (host.isConnected) desk.go(at); }); };

    function actions(): DocAction[] {
      const a = (id: string, task: string, group: string, icon: string, label: string, run: (v?: string) => void, more: Partial<DocAction> = {}): DocAction => ({ id, task, group, icon, label, run, ...more });
      const shows = [
        a('show', 'show', 'show', 'slideshow', tp('Start the show', '開始播放'), () => begin(desk.at), { named: true, shortcut: 'Shift+F5', off: deck.count ? undefined : tp('There is no slide.', '冇投影片。') }),
        a('show-first', 'show', 'show', 'first_page', tp('From the first slide', '由第一張開始'), () => begin(), { named: true, shortcut: 'F5', off: deck.count ? undefined : tp('There is no slide.', '冇投影片。') }),
      ];
      if (o.readOnly) return shows;
      const now = desk.look(), run = now.run, n = desk.chosen.length, one = n === 1 ? desk.things[0] : undefined, many = desk.slides.size, here = desk.slide;
      const pick = n ? {} : { off: tp('Choose something on the slide first.', '先喺投影片揀樣嘢。') }, look = desk.canLook ? {} : { off: tp('Choose some words or a box first.', '先揀啲字或者一個框。') };
      const clip = (id: 'cut' | 'copy', icon: string, label: string, shortcut: string) => a(id, 'write', 'clip', icon, label, () => {
        if (desk.typing) { if (!document.execCommand?.(id)) o.ask.say(tp(`Press ${shortcut} to do this here.`, `喺呢度請撳 ${shortcut}。`)); return; }
        const text = desk.take(); if (text === undefined) return;
        void navigator.clipboard?.writeText(text).catch(() => {});
        if (id === 'cut') desk.remove();
      }, { shortcut, ...pick });
      const paste = a('paste', 'write', 'clip', 'content_paste', tp('Paste', '貼上'), () => {
        const text = navigator.clipboard?.readText?.();
        if (!text) { if (!desk.put()) o.ask.say(tp('Press Ctrl+V to paste here.', '喺呢度請撳 Ctrl+V 貼上。')); return; }
        void text.then((t) => screen.pasteText(t), () => { if (!desk.put()) o.ask.say(tp('Press Ctrl+V to paste here.', '喺呢度請撳 Ctrl+V 貼上。')); });
      }, { shortcut: 'Ctrl+V' });
      const toggles = ([['bold', 'format_bold', tp('Bold', '粗體'), 'Ctrl+B'], ['italic', 'format_italic', tp('Italic', '斜體'), 'Ctrl+I'], ['underline', 'format_underlined', tp('Underline', '底線'), 'Ctrl+U'], ['strike', 'strikethrough_s', tp('Strike through', '刪除線'), undefined]] as const)
        .map(([id, icon, label, shortcut]) => a(id, 'write', 'look', icon, label, () => desk.toggle(id), { on: !!run[id], ...(shortcut ? { shortcut } : {}), ...look }));
      const font = now.run.font?.split(',')[0].trim() ?? '', size = run.size ? String(Math.round(run.size * 10) / 10) : '';
      const line = (align: Align, icon: string, label: string, off?: string): DocAction => a(`line-${align}`, 'arrange', 'place', icon, label, () => desk.align(align), { ...pick, ...(off ? { off } : {}) });
      const table = one?.kind === 'table' ? one : undefined, cell = desk.cell ?? [0, 0] as Cell;
      const change = (id: string, group: string, icon: string, label: string, change: Extract<Command, { type: 'table' }>['change']) => a(id, 'table', group, icon, label, () => {
        const at = [...cell] as Cell; desk.stop();
        if (!desk.run({ type: 'table', slide: desk.at, id: table!.id, cell: at, change })) { desk.draw(); return; }
        const rows = desk.item(table!.id)?.cells ?? [];
        desk.choose([table!.id], [Math.min(at[0], rows.length - 1), Math.min(at[1], (rows[0]?.length ?? 1) - 1)]);
      }, { named: true });
      const layouts = deck.layouts();
      return [
        paste, clip('cut', 'content_cut', tp('Cut', '剪下'), 'Ctrl+X'), clip('copy', 'content_copy', tp('Copy', '複製'), 'Ctrl+C'),
        a('again', 'write', 'clip', 'library_add', tp('Make another one', '整多個'), () => desk.again(), { shortcut: 'Ctrl+D', ...pick }),
        a('remove', 'write', 'clip', 'delete', tp('Remove', '移除'), () => desk.remove(), { shortcut: 'Delete', ...pick }),
        a('font', 'write', 'font', 'font_download', tp('Font', '字型'), (v) => desk.format({ font: v }), { named: true, value: font, choices: [...(font && !FONTS.includes(font) ? [font] : []), ...FONTS].map((f): [string, string] => [f, f]), ...look }),
        a('size', 'write', 'font', 'format_size', tp('Text size', '字體大細'), (v) => desk.format({ size: Number(v) }), { named: true, value: size, choices: [...new Set([...(size ? [Number(size)] : []), ...SIZES])].sort((x, y) => x - y).map((s): [string, string] => [String(s), `${s} pt`]), ...look }),
        ...toggles,
        a('colour', 'write', 'colour', 'format_color_text', tp('Text colour', '文字顏色'), (v) => desk.format({ color: `#${v}` } as TextFormat), { value: run.color?.slice(1).toLowerCase() ?? '', choices: inks().map(([c, l]): [string, string] => [c.slice(1), l]), ...look }),
        ...([['left', 'format_align_left', tp('Align left', '靠左對齊')], ['center', 'format_align_center', tp('Align centre', '置中對齊')], ['right', 'format_align_right', tp('Align right', '靠右對齊')], ['justify', 'format_align_justify', tp('Align both sides', '兩邊對齊')]] as const).map(([v, icon, label]) => a(`align-${v}`, 'write', 'align', icon, label, () => desk.paragraph({ align: v }), { on: desk.canLook && (now.para?.align ?? 'left') === v, ...look })),
        a('bullets', 'write', 'lists', 'format_list_bulleted', tp('Bullets', '項目符號'), () => desk.list('bullets'), { on: now.list === 'bullets', ...look }),
        a('numbers', 'write', 'lists', 'format_list_numbered', tp('Numbers', '編號'), () => desk.list('numbers'), { on: now.list === 'numbers', ...look }),
        ...(now.list === 'none' ? [] : [a('outdent', 'write', 'lists', 'format_indent_decrease', tp('Less indent', '減少縮排'), () => desk.paragraph({ level: Math.max(0, (now.para?.level ?? 0) - 1) })), a('indent', 'write', 'lists', 'format_indent_increase', tp('More indent', '增加縮排'), () => desk.paragraph({ level: Math.min(8, (now.para?.level ?? 0) + 1) }))]),

        a('slide-new', 'insert', 'slides', 'add_to_queue', tp('New slide', '新投影片'), () => desk.addSlide(), { named: true, shortcut: 'Ctrl+M' }),
        a('slide-copy', 'insert', 'slides', 'control_point_duplicate', many > 1 ? tp(`Copy ${many} slides`, `複製 ${many} 張投影片`) : tp('Copy the slide', '複製投影片'), () => desk.copySlides(), { named: true }),
        a('slide-remove', 'insert', 'slides', 'delete_sweep', many > 1 ? tp(`Remove ${many} slides`, `移除 ${many} 張投影片`) : tp('Remove the slide', '移除投影片'), () => desk.removeSlides(), { named: true }),
        a('slide-up', 'arrange', 'slides', 'move_up', tp('Slide earlier', '投影片移前'), () => desk.moveSlides(Math.min(...desk.slides) - 1), { named: true, shortcut: 'Ctrl+↑', off: Math.min(...desk.slides) > 0 ? undefined : tp('It is the first one.', '已經係第一張。') }),
        a('slide-down', 'arrange', 'slides', 'move_down', tp('Slide later', '投影片移後'), () => desk.moveSlides(Math.max(...desk.slides) + 2), { named: true, shortcut: 'Ctrl+↓', off: Math.max(...desk.slides) < deck.count - 1 ? undefined : tp('It is the last one.', '已經係最後一張。') }),
        a('text', 'insert', 'things', 'text_fields', tp('Text', '文字'), () => desk.add({ type: 'addText', slide: desk.at, box: desk.room(deck.width * 0.5, 48), text: '' }, true), { named: true }),
        a('picture', 'insert', 'things', 'image', tp('Picture', '圖片'), () => { void o.ask.picture().then((b) => desk.picture(b)); }, { named: true }),
        a('shape', 'insert', 'things', 'shapes', tp('Shape', '圖形'), (v) => desk.add({ type: 'addShape', slide: desk.at, shape: v as ShapeName, box: desk.room(v === 'line' ? 240 : 180, v === 'line' ? 1 : v === 'ellipse' || v === 'diamond' || v === 'triangle' ? 180 : 120), ...(v === 'line' ? {} : { fill: '#2155cd' }) }), { named: true, choices: SHAPE() }),
        a('table', 'insert', 'things', 'table', tp('Table', '表格'), (v) => { const [rows, cols] = v!.split('x').map(Number); desk.add({ type: 'addTable', slide: desk.at, rows, cols, box: desk.room(deck.width * 0.7, rows * 36) }); }, { named: true, choices: [['2x2', '2 × 2'], ['3x3', '3 × 3'], ['4x3', '4 × 3'], ['5x4', '5 × 4'], ['8x5', '8 × 5']] }),

        ...(table ? [change('row-add', 'rows', 'add_row_below', tp('Row below', '下面加一行'), 'rowBelow'), change('row-remove', 'rows', 'delete_sweep', tp('Take the row out', '刪除呢行'), 'removeRow'), change('column-add', 'columns', 'add_column_right', tp('Column right', '右邊加一欄'), 'columnRight'), change('column-remove', 'columns', 'delete_forever', tp('Take the column out', '刪除呢欄'), 'removeColumn')] : []),

        a('front', 'arrange', 'order', 'flip_to_front', tp('Bring to the front', '放去最前'), () => desk.order('front'), pick), a('forward', 'arrange', 'order', 'arrow_upward', tp('One step forward', '移前一步'), () => desk.order('forward'), pick),
        a('backward', 'arrange', 'order', 'arrow_downward', tp('One step back', '移後一步'), () => desk.order('backward'), pick), a('back', 'arrange', 'order', 'flip_to_back', tp('Send to the back', '放去最後'), () => desk.order('back'), pick),
        line('left', 'align_horizontal_left', tp('Line up at the left', '左邊對齊')), line('centre', 'align_horizontal_center', tp('Line up in the centre', '左右置中')), line('right', 'align_horizontal_right', tp('Line up at the right', '右邊對齊')),
        line('top', 'align_vertical_top', tp('Line up at the top', '頂部對齊')), line('middle', 'align_vertical_center', tp('Line up in the middle', '上下置中')), line('bottom', 'align_vertical_bottom', tp('Line up at the bottom', '底部對齊')),
        ...(['across', 'down'] as const).map((w) => line(w, w === 'across' ? 'horizontal_distribute' : 'vertical_distribute', w === 'across' ? tp('Same room between, sideways', '左右平均分開') : tp('Same room between, up and down', '上下平均分開'), n < 3 ? tp('Choose three or more things first.', '先揀三樣或者以上。') : undefined)),
        a('middle', 'arrange', 'place', 'filter_center_focus', tp('Put in the middle', '放喺正中'), () => { desk.align('centre'); desk.align('middle'); }, n === 1 ? {} : { off: tp('Choose one thing first.', '先揀一樣嘢。') }),
        a('left-turn', 'arrange', 'turn', 'rotate_left', tp('Turn to the left', '向左轉'), () => desk.turn(-15), { shortcut: 'Alt+←', ...pick }), a('right-turn', 'arrange', 'turn', 'rotate_right', tp('Turn to the right', '向右轉'), () => desk.turn(15), { shortcut: 'Alt+→', ...pick }),
        a('group', 'arrange', 'turn', 'join', tp('Keep together', '綁埋一齊'), () => desk.together(), { shortcut: 'Ctrl+G', off: n > 1 ? undefined : tp('Choose two or more things first.', '先揀兩樣或者以上。') }),
        a('ungroup', 'arrange', 'turn', 'call_split', tp('Take apart', '拆開'), () => desk.apart(), { shortcut: 'Ctrl+Shift+G', off: one?.kind === 'group' ? undefined : tp('Choose a group first.', '先揀一組嘢。') }),
        a('grid', 'arrange', 'grid', 'grid_on', tp('Show the grid', '顯示格線'), () => { desk.grid = !desk.grid; desk.draw(); }, { on: desk.grid, named: true }),

        a('layout', 'design', 'design', 'dashboard', tp('New slide with a layout', '用版面開新投影片'), (v) => desk.addSlide(v), { named: true, choices: layouts.map((l): [string, string] => [l.id, l.name]), off: layouts.length ? undefined : tp('This file has no layouts.', '呢個檔案冇版面配置。') }),
        a('page-colour', 'design', 'design', 'format_color_fill', tp('Page colour', '頁面顏色'), (v) => { if (desk.run([...desk.slides].map((slide): Command => ({ type: 'background', slide, ...(v ? { color: `#${v}` } : {}) })))) { desk.stale = true; desk.draw(); } }, { named: true, value: here && 'color' in here.background ? here.background.color.slice(1) : '', choices: [['', tp('As in the layout', '跟版面配置')], ...pages().map(([c, l]): [string, string] => [c.slice(1), l])] }),
        a('page-picture', 'design', 'design', 'wallpaper', tp('Picture behind the slide', '投影片背景圖'), () => { void o.ask.picture().then((picture) => { if (picture && desk.run([...desk.slides].map((slide): Command => ({ type: 'background', slide, picture })))) { desk.stale = true; desk.draw(); } }); }, { named: true }),
        a('slide-size', 'design', 'design', 'aspect_ratio', tp('Slide size', '投影片大細'), (v) => { const s = SIZE().find(([id]) => id === v)!; if (desk.run({ type: 'slideSize', width: s[2], height: s[3] })) desk.draw(); }, { named: true, value: SIZE().find(([, , w, h]) => Math.abs(w - deck.width) < 2 && Math.abs(h - deck.height) < 2)?.[0] ?? '', choices: SIZE().map(([id, label]) => [id, label]) }),

        ...shows,
        a('hide', 'show', 'notes', 'visibility_off', tp('Leave out of the show', '播放嗰陣唔出'), () => desk.hideSlides(!here?.hidden), { named: true, on: !!here?.hidden }),
        a('notes', 'show', 'notes', 'sticky_note_2', tp('Notes', '備註'), () => { const t = host.querySelector<HTMLTextAreaElement>('.deck-notes textarea'); t?.focus(); t?.scrollIntoView?.({ block: 'nearest' }); }, { named: true }),
        a('props', 'design', 'panel', 'tune', tp('Properties', '屬性'), () => { desk.side = !desk.side; desk.tab = desk.chosen.length ? 'thing' : 'slide'; desk.draw(); }, { named: true, on: desk.side }),
      ];
    }

    return {
      settle: () => desk.settle(),
      written: (run) => (desk.typing ? desk.typing.written(run) : run()),
      hold: () => { const t = desk.typing, at = t?.range(), el = document.activeElement as HTMLElement | null; return () => { if (t && desk.typing === t && at) t.select(...at); else if (el && host.contains(el)) el.focus({ preventScroll: true }); }; },
      bytes: () => { desk.settle(); return deck.save(); },
      tasks: () => (o.readOnly ? [{ id: 'show', label: tp('Show', '播放'), icon: 'slideshow' }] : [{ id: 'write', label: tp('Write', '寫嘢'), icon: 'edit' }, { id: 'insert', label: tp('Insert', '插入'), icon: 'add' }, ...(desk.things.length === 1 && desk.things[0].kind === 'table' ? [{ id: 'table', label: tp('Table', '表格'), icon: 'table' }] : []), { id: 'arrange', label: tp('Arrange', '排位'), icon: 'layers' }, { id: 'design', label: tp('Design', '設計'), icon: 'palette' }, { id: 'show', label: tp('Show', '播放'), icon: 'slideshow' }]),
      actions,
      find: {
        pieces, mark, replace,
        where: () => undefined,
        leave: (hit) => {
          const p = hit && places[hit.id];
          screen.stage.hits = { all: [] };
          if (p?.item && p.slide === desk.at && !o.readOnly && desk.write(p.item, p.cell, hit!.to)) return;
          desk.draw(); desk.toStage();
        },
      },
      count: () => {
        pieces();
        const said = places.filter((p) => p.item).map((p) => p.text), notes = places.filter((p) => !p.item).map((p) => p.text), sum = (list: string[], f: (s: string) => number) => list.reduce((n, s) => n + f(s), 0);
        return [[tp('Slides', '投影片'), deck.count], [tp('Left out of the show', '播放嗰陣唔出'), deck.slides.filter((s) => s.hidden).length], [tp('Words on the slides', '投影片上面嘅字詞'), sum(said, words)], [tp('Characters on the slides', '投影片上面嘅字元'), sum(said, (s) => [...s.replace(/[\n\v]/g, '')].length)], [tp('Words in the notes', '備註嘅字詞'), sum(notes, words)]];
      },
      printable: () => {
        desk.settle();
        const all = document.createElement('div'); all.className = 'deck-paper';
        const page = document.createElement('style'); page.textContent = `@page { size: ${deck.width}pt ${deck.height}pt; margin: 0 }`;
        all.append(page);
        for (let i = 0; i < deck.count; i++) { const d = document.createElement('div'); d.className = 'deck-sheet-paper'; d.style.width = `${deck.width}pt`; d.style.height = `${deck.height}pt`; d.append(draw(deck, i)); all.append(d); }
        return all;
      },
      undo: () => desk.undo(), redo: () => desk.redo(),
      history: () => ({ undo: deck.canUndo, redo: deck.canRedo }),
      facts: () => [deck.count ? tp(`Slide ${desk.at + 1} of ${deck.count}`, `第 ${desk.at + 1} 張，共 ${deck.count} 張`) : tp('No slides', '冇投影片'), ...(desk.slides.size > 1 ? [tp(`${desk.slides.size} slides chosen`, `揀咗 ${desk.slides.size} 張`)] : []), ...(desk.chosen.length > 1 ? [tp(`${desk.chosen.length} things chosen`, `揀咗 ${desk.chosen.length} 樣`)] : []), { pptx: 'PowerPoint', odp: 'OpenDocument' }[deck.kind]],
      outline: () => [],
      kept: () => {
        if (keptAt === desk.shape) return kept;
        keptAt = desk.shape;
        const found = new Map<string, Kept>();
        const add = (label: string, text: string, slide: number, id?: string) => { const have = found.get(label); if (have) have.count++; else found.set(label, { label, text, count: 1, show: () => { desk.go(slide); if (id) desk.choose([id]); } }); };
        for (let i = 0; i < deck.count; i++) {
          const s = deck.slide(i), title = titleOf(s), at = `${tp('Slide', '投影片')} ${i + 1}${title ? `: ${title}` : ''}`;
          for (const x of s.extras) add(x === 'transition' ? tp('Transition, not played here', '轉場，喺呢度唔會出') : tp('Animations, not played here', '動畫，喺呢度唔會出'), at, i);
          for (const { item, whole } of everything(s.items)) if (item.kind === 'unknown') add(partName(item), item.name || at, i, whole.id);
        }
        return (kept = [...found.values()]);
      },
      notes: [
        ...(deck.hasMacros ? [tp('This file carries macros. They are kept as they are and are never run here.', '呢個檔案有巨集。會原封留低，喺呢度唔會執行。')] : []),
      ],
      coloured: false,
      destroy: () => { deaf(); width?.removeEventListener?.('change', turned); show?.end(); desk.stop(); screen.destroy(); },
      place: {
        quick: ['slide-new', 'bold', 'picture', 'props', 'notes'],
        lead: () => { const all = actions(), by = (id: string) => all.filter((x) => x.id === id); return [...by('props').map((x) => ({ ...x, named: false })), ...by('show')]; },
        zoom: (percent) => { desk.zoom = percent; screen.stage.fit(); },
        get countNote() { return tp('Words in charts and other kept parts are not counted.', '圖表同其他保留部分入面嘅字唔計。'); },
        menu: (e) => { screen.point(e); return desk.typing ? ['clip', 'font', 'look', 'colour', 'align', 'lists', 'rows', 'columns'] : desk.chosen.length ? ['clip', 'order', 'place', 'turn', 'rows', 'columns', 'colour', 'align', 'lists', 'panel'] : ['slides', 'things', 'design', 'show', 'notes', 'panel']; },
        get groups(): Record<string, [string, string]> { return { order: [tp('Front and back', '前後次序'), 'layers'], place: [tp('Size and place', '大細同位置'), 'align_horizontal_center'], turn: [tp('Turn and keep together', '轉同綁埋'), 'rotate_right'], slides: [tp('Slides', '投影片'), 'slideshow'], design: [tp('Design', '設計'), 'palette'] }; },
        keys: () => [['Tab, Shift+Tab', tp('Next thing on the slide, or the one before', '投影片上面下一樣嘢，或者上一樣')], [tp('Arrows', '箭咀'), tp('Move what is chosen; with Ctrl in small steps', '移動揀咗嘅嘢，加 Ctrl 就細步啲')], [tp('Shift + arrows', 'Shift + 箭咀'), tp('Make it larger or smaller', '整大或者整細')], [tp('Alt + arrows', 'Alt + 箭咀'), tp('Turn it', '轉佢')], ['Enter, F2', tp('Write in what is chosen', '喺揀咗嘅嘢寫字')], ['Esc', tp('Stop writing, then choose nothing', '停止寫字，再撳就乜都唔揀')], ['PageUp, PageDown', tp('Slide before, next slide', '上一張，下一張')], ['Tab', tp('While writing in a table: the next cell', '喺表格寫字嗰陣：下一格')], [tp('Alt while moving', '移動嗰陣撳 Alt'), tp('Do not line up by itself', '唔好自動對齊')]],
        rest: () => show?.end(),
        key: (e) => {
          if (e.key === 'F5' && !e.ctrlKey && !e.altKey && !e.metaKey) { begin(e.shiftKey ? desk.at : undefined); return true; }
          return false;
        },
      },
    };
  },
};
