// What a press, an arrow and a letter mean at every stage of typing, for mouse, finger, pen, keys and input methods, in
// the cell and in the line above the sheet. And csv files that quote more than they have to. Every file is made up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Editor, createWorkbook, open, save, type Workbook } from '../src/docs/sheets';
import { Grid, waits } from '../src/docs/sheets/screen/grid';

/** The page of the tests has no pointer events of its own. */
class Press extends MouseEvent {
  pointerId: number; pointerType: string;
  constructor(kind: string, o: PointerEventInit = {}) { super(kind, o); this.pointerId = o.pointerId ?? 1; this.pointerType = o.pointerType ?? 'mouse'; }
}
// In this page nothing has a size: the sheet begins at 0,0, its heads are 48 wide and 34 high, a cell is 104 by 34.
const spot = (ref: string) => { const [, c, r] = /^([A-Z])(\d+)$/.exec(ref)!; return { clientX: 48 + (c.charCodeAt(0) - 65) * 104 + 20, clientY: 34 + (Number(r) - 1) * 34 + 10 }; };
const book = (): Workbook => { const wb = createWorkbook(), e = new Editor(wb); e.setCells(wb.sheets[0], [['Plant', 'Place', 'Kilos'], ['Basil', 'North', 3], ['Mint', 'South', 4], ['Chilli', 'East', 5], ['Okra', 'West', 6]].flatMap((l, r) => l.map((v, c) => ({ r, c, value: v })))); return wb; };
type By = 'mouse' | 'touch' | 'pen';

const made: Grid[] = [], said: string[] = [];
beforeEach(() => { vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f)); });
afterEach(() => { for (const g of made) g.destroy(); made.length = said.length = 0; document.body.replaceChildren(); vi.unstubAllGlobals(); });
function desk(wb = book(), readOnly = false) {
  const host = document.createElement('div'); document.body.append(host);
  const editor = new Editor(wb), grid = new Grid(host, editor, { readOnly, changed: () => {}, looked: () => {}, say: (m) => { said.push(m); }, funnel: () => {}, chart: () => {} });
  made.push(grid);
  const { pen, bar, scroll } = grid, focused = () => document.activeElement as HTMLTextAreaElement;
  const at = (kind: string, ref: string, by: By, more: object = {}, on: EventTarget = scroll) => { const e = new Press(kind, { bubbles: true, cancelable: true, button: 0, pointerId: by === 'mouse' ? 1 : 2, pointerType: by, ...spot(ref), ...more }); on.dispatchEvent(e); return e; };
  /** What a browser sends for a press, with the focus going where it would go. */
  const press = (ref: string, by: By = 'mouse', more: object = {}) => {
    const down = at('pointerdown', ref, by, more); at('pointerup', ref, by, more, window);
    // Only for a finger does the mouse press come although the other was taken; it is what moves the focus.
    if (by !== 'touch' && down.defaultPrevented) return;
    const m = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, ...spot(ref) });
    if (scroll.dispatchEvent(m)) scroll.focus();
  };
  /** A key and, where nothing takes it, the letter it makes at the caret. */
  const key = (k: string, more: KeyboardEventInit = {}) => {
    const f = focused(), e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...more });
    if (!f.dispatchEvent(e) || !('setRangeText' in f)) return;
    if (k === 'Backspace') f.setRangeText('', Math.max(0, f.selectionStart - 1), f.selectionEnd, 'end'); else if (k.length === 1) f.setRangeText(k, f.selectionStart, f.selectionEnd, 'end'); else return;
    f.dispatchEvent(new InputEvent('input', { bubbles: true }));
  };
  const type = (text: string) => { for (const k of text) key(k); };
  /** Words by an input method: what it works on first, and what comes of it; without that it is still at work. */
  const compose = (first: string, out?: string) => {
    const f = focused(), from = f.selectionStart;
    f.dispatchEvent(new CompositionEvent('compositionstart')); f.setRangeText(first, from, f.selectionEnd, 'end'); f.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }));
    if (out === undefined) return;
    f.setRangeText(out, from, from + first.length, 'end'); f.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true })); f.dispatchEvent(new CompositionEvent('compositionend'));
  };
  const cell = (ref: string) => grid.raw(Number(ref.slice(1)) - 1, ref.charCodeAt(0) - 65), now = () => `${String.fromCharCode(65 + grid.active.c)}${grid.active.r + 1}`;
  const go = (ref: string) => { grid.choose({ r1: Number(ref.slice(1)) - 1, c1: ref.charCodeAt(0) - 65, r2: Number(ref.slice(1)) - 1, c2: ref.charCodeAt(0) - 65 }); pen.focus(); };
  go('E7');
  return { grid, editor, pen, bar, scroll, at, press, key, type, compose, cell, now, go, focused, text: () => grid.text };
}
const later = () => new Promise((ok) => setTimeout(ok, 5));

describe('where a formula wants a place', () => {
  it('behind a sign that needs one, and nowhere else', () => {
    const at = (x: string) => waits(x.replace('|', ''), x.indexOf('|'));
    for (const x of ['=|', '=1+|', '=SUM(|', '=SUM(|)', '=SUM(C2,|', '=SUM(C2, |)', '=C2:|', '="a"&|', "='My, list'!A1*|", '＝１＋|', '=IF(|,1,2)', '=|-5', '=IF(A1>|', '=|C2+1', '=C2+|C3', '=1+|5', '=|SUM(C2)']) expect(at(x), x).toBe(true);
    for (const x of ['|', '|=1+', 'a+|', '=C2|', '=SUM(C2)|', '=5%|', '|=C2+1', '=C|2', '=C2|+C3', '="Hello, |', '="Hello, |"', "='My, |", '=C2|+1']) expect(at(x), x).toBe(false);
  });
});

describe.each(['mouse', 'touch', 'pen'] as By[])('pressing cells by %s', (by) => {
  describe.each(['cell', 'line above'])('while typing in the %s', (place) => {
    const begin = (wb?: Workbook) => { const s = desk(wb); if (place === 'line above') s.bar.focus(); return s; };
    const field = (s: ReturnType<typeof desk>) => (place === 'cell' ? s.pen : s.bar);

    it('nothing typed: chooses the cell', () => {
      const s = desk(); if (place === 'line above') s.bar.focus();
      s.press('B3', by); expect([s.now(), s.focused() === s.pen, s.grid.stage, s.cell('E7')]).toEqual(['B3', true, 'nothing', '']);
    });
    it('words typed: puts them in and chooses the cell', () => {
      const s = begin(); s.type('words'); expect(s.grid.stage).toBe('words');
      s.press('B3', by); expect([s.cell('E7'), s.now(), s.focused() === s.pen, s.grid.stage]).toEqual(['words', 'B3', true, 'nothing']);
      s.type('x'); s.key('Enter'); expect(s.cell('B3')).toBe('x');
    });
    it('a formula that waits: puts the place in and goes on; another press changes it', async () => {
      const s = begin(); s.type('=1+'); expect(s.grid.stage).toBe('waits');
      s.press('C2', by); await later(); expect([s.text(), s.grid.stage, s.focused() === field(s), s.cell('E7')]).toEqual(['=1+C2', 'pointed', true, '']);
      s.press('C4', by); await later(); expect([s.text(), s.grid.stage]).toEqual(['=1+C4', 'pointed']);
      s.key('Enter'); expect([s.cell('E7'), s.editor.text(s.grid.sheet, 6, 4)]).toEqual(['=1+C4', '6']);
    });
    it('more typed behind a place: the next one is added, and the first one stays', async () => {
      for (const [parts, want] of [[['=', 'C2', '+', 'C4'], '=C2+C4'], [['=SUM(', 'C2', ',', 'C4', ')'], '=SUM(C2,C4)'], [['=', 'C2', '*2+', 'C4'], '=C2*2+C4'], [['=SUM(', 'C2', ':', 'C4', ')/', 'C5'], '=SUM(C2:C4)/C5'], [['=', 'C2', '+', 'C2', '+', 'C2'], '=C2+C2+C2']] as [string[], string][]) {
        const s = begin(); for (const [i, x] of parts.entries()) { if (i % 2) s.press(x, by); else s.type(x); await later(); }
        expect(s.text()).toBe(want); s.key('Enter'); expect([s.cell('E7'), said]).toEqual([want, []]);
      }
    });
    it('a place that was typed by hand is not taken away: the formula goes in', () => {
      const s = begin(); s.type('=C2'); expect(s.grid.stage).toBe('words'); s.press('C4', by); expect([s.cell('E7'), s.now()]).toEqual(['=C2', 'C4']);
    });
    it('a place that was typed over again and back is settled too', () => {
      const s = begin(); s.type('='); s.press('C2', by); s.type('+'); s.key('Backspace'); expect([s.text(), s.grid.stage]).toEqual(['=C2', 'words']);
    });
    it('a formula with something missing stays, with the reason, and the typing goes on', async () => {
      const s = begin(); s.type('=SUM(C2'); s.press('C4', by); await later();
      expect([said.length, s.text(), s.focused() === field(s)]).toEqual([1, '=SUM(C2', true]);
      s.type(',5)'); s.key('Enter'); expect(s.cell('E7')).toBe('=SUM(C2,5)');
    });
    it('commas in quotes are words, not a place to point at', () => {
      const s = begin(); s.type('="Hello, '); s.press('C4', by); expect(s.text()).toBe('="Hello, ');
      s.type('"&'); s.press('A2', by); expect(s.text()).toBe('="Hello, "&A2');
    });
    it('an input method has its word put down first, and the press then does its work', async () => {
      const s = begin(); s.compose('=1＋', '＝１＋'); s.press('C2', by); await later(); expect(s.text()).toBe('＝１＋C2');
      s.compose('+', '＋'); s.press('C4', by); await later(); expect(s.text()).toBe('＝１＋C2＋C4'); s.key('Enter'); expect(s.cell('E7')).toBe('=1+C2+C4');
      const t = begin(); t.compose('ngo'); t.press('B3', by); await later(); field(t).dispatchEvent(new CompositionEvent('compositionend'));
      expect([t.cell('E7'), t.now(), t.grid.stage, t.cell('B3')]).toEqual(['ngo', 'B3', 'nothing', 'South']);
      const u = begin(); u.type('=1+'); u.compose('2*'); u.press('C4', by); await later(); field(u).dispatchEvent(new CompositionEvent('compositionend'));
      expect([u.text(), u.grid.stage === 'nothing']).toEqual(['=1+2*C4', false]);
    });
  });
  it('the letters of a column and the number of a row are the whole of it', () => {
    const s = desk(), C = { clientX: 300, clientY: 10 }, two = { clientX: 10, clientY: 78 };
    s.type('=SUM('); s.press('A1', by, C); expect([s.text(), s.grid.stage, s.now()]).toEqual(['=SUM(C:C', 'pointed', 'E7']); s.type(')-SUM('); s.press('A1', by, two); expect(s.text()).toBe('=SUM(C:C)-SUM(2:2');
    s.press('C4', by); s.type(')'); s.key('Enter'); expect([s.cell('E7'), s.editor.text(s.grid.sheet, 6, 4)]).toEqual(['=SUM(C:C)-SUM(C4)', '13']);
    s.go('E7'); s.type('='); s.press('A1', by, { clientX: 10, clientY: 10 }); expect([s.text(), s.grid.stage]).toEqual(['=', 'waits']);
  });
  it('a joined cell gives the place where its words are', () => {
    const wb = book(); new Editor(wb).merge(wb.sheets[0], { r1: 1, c1: 2, r2: 2, c2: 3 });
    const s = desk(wb); s.type('='); s.press('D3', by); expect(s.text()).toBe('=C2');
  });
  it('the sheet is not brought back to the formula while a place is looked for', () => {
    const s = desk(), moved = vi.spyOn(s.grid, 'reveal'); s.type('='); moved.mockClear(); s.press('C4', by); s.type('+'); s.press('C5', by);
    expect([moved.mock.calls.length, s.text()]).toEqual([0, '=C4+C5']);
  });
  it('a file that is only looked at stays as it is', () => {
    const s = desk(book(), true); s.press('B3', by); s.press('B3', by); expect([s.now(), s.grid.stage]).toEqual(['B3', 'nothing']);
  });
});

describe('a finger', () => {
  it('opens the chosen cell with a second press, with the caret behind the words and the focus in them', async () => {
    const s = desk(); s.press('B3', 'touch'); expect(s.grid.stage).toBe('nothing');
    s.press('B3', 'touch'); await later(); expect([s.grid.stage, s.focused() === s.pen, s.pen.selectionStart]).toEqual(['words', true, 5]);
    s.type(' side'); s.press('A5', 'touch'); expect([s.cell('B3'), s.now()]).toEqual(['South side', 'A5']);
  });
  it('leaves the caret behind the words though the mouse press that follows lands in them; after that the caret can be put anywhere', () => {
    const s = desk(), follow = () => { const m = new MouseEvent('mousedown', { bubbles: true, cancelable: true }); s.pen.dispatchEvent(m); return m.defaultPrevented; };
    s.press('B3', 'touch'); s.at('pointerdown', 'B3', 'touch'); s.at('pointerup', 'B3', 'touch', {}, window); expect([follow(), s.pen.selectionStart]).toEqual([true, 5]);
    s.pen.dispatchEvent(new Press('pointerdown', { bubbles: true })); expect(follow()).toBe(false);
  });
  it('that scrolls or is taken over by the browser presses nothing', () => {
    const s = desk(); s.type('=1+');
    s.at('pointerdown', 'C2', 'touch'); s.at('pointerup', 'C5', 'touch', {}, window); s.at('pointerdown', 'C2', 'touch'); s.at('pointercancel', 'C2', 'touch', {}, window);
    expect(s.text()).toBe('=1+');
  });
  it('keeps the focus in the words even where the browser gives it to the sheet', async () => {
    const s = desk(); s.type('=1+'); s.scroll.focus(); await later(); expect([s.focused() === s.pen, s.grid.stage]).toEqual([true, 'waits']);
    s.key('Escape'); s.bar.focus(); s.type('=2+'); s.scroll.focus(); await later(); expect([s.focused() === s.bar, s.grid.stage]).toEqual([true, 'waits']);
  });
});

describe('a mouse and a pen', () => {
  it('pull a range, with Shift make it larger, and the next one is added behind a comma', () => {
    const s = desk(); s.type('=SUM('); s.at('pointerdown', 'C2', 'mouse'); s.at('pointermove', 'C4', 'mouse', {}, window); s.at('pointerup', 'C4', 'mouse', {}, window); expect(s.text()).toBe('=SUM(C2:C4');
    s.press('C5', 'mouse', { shiftKey: true }); expect(s.text()).toBe('=SUM(C2:C5');
    s.type(','); s.at('pointerdown', 'A2', 'mouse'); s.at('pointermove', 'B3', 'mouse', {}, window); s.at('pointerup', 'B3', 'mouse', {}, window); expect(s.text()).toBe('=SUM(C2:C5,A2:B3');
  });
  it('pull over several columns, and only from side to side', () => {
    const s = desk(), at = (c: number, r: number) => ({ clientX: 48 + c * 104 + 20, clientY: r }); s.type('=SUM('); s.at('pointerdown', 'A1', 'mouse', at(2, 10)); s.at('pointermove', 'A1', 'mouse', at(3, 200), window); s.at('pointerup', 'A1', 'mouse', at(3, 200), window); expect(s.text()).toBe('=SUM(C:D');
    s.press('A1', 'mouse', { ...at(1, 10), shiftKey: true }); expect(s.text()).toBe('=SUM(B:C');
  });
  it('a letter typed while pulling settles the place', () => {
    const s = desk(); s.type('='); s.at('pointerdown', 'C2', 'mouse'); s.type('+1'); s.at('pointermove', 'C4', 'mouse', {}, window); s.at('pointerup', 'C4', 'mouse', {}, window); expect(s.text()).toBe('=C2+1');
  });
  it('a pen that turns out to scroll has not pointed at anything', () => {
    const s = desk(); s.type('='); s.press('C2', 'pen'); s.type('+'); s.at('pointerdown', 'C4', 'pen'); expect(s.text()).toBe('=C2+C4'); s.at('pointercancel', 'C4', 'pen', {}, window); expect([s.text(), s.grid.stage]).toEqual(['=C2+', 'waits']);
  });
  it('the bars that scroll the sheet are no cells', () => {
    const s = desk(); Object.defineProperties(s.scroll, { clientWidth: { value: 500 }, clientHeight: { value: 300 } });
    s.type('=1+'); s.at('pointerdown', 'A1', 'mouse', { clientX: 505 }); s.at('pointerdown', 'A1', 'mouse', { clientY: 305 }); expect(s.text()).toBe('=1+');
  });
});

describe('the keys', () => {
  it('nothing typed: the arrows move and a letter starts over', () => {
    const s = desk(); s.go('B3'); s.key('ArrowDown'); expect(s.now()).toBe('B4'); s.type('X'); expect([s.text(), s.grid.stage]).toEqual(['X', 'words']);
  });
  it('words typed: the arrows put them in and move; once the caret was put by hand they stay in the words', () => {
    const s = desk(); s.type('ab'); s.key('ArrowLeft'); expect([s.cell('E7'), s.now()]).toEqual(['ab', 'D7']);
    s.type('cd'); s.pen.dispatchEvent(new Press('pointerdown', { bubbles: true })); s.key('ArrowLeft'); expect([s.grid.stage, s.text()]).toEqual(['words', 'cd']);
  });
  it('a formula: the arrows point, Shift makes the place larger, and the next place is added', () => {
    const s = desk(); s.type('='); s.key('ArrowLeft'); s.key('ArrowLeft'); expect(s.text()).toBe('=C7');
    s.type('*'); s.key('ArrowLeft'); expect(s.text()).toBe('=C7*D7');
    s.type('+SUM('); s.key('ArrowUp'); s.key('ArrowUp'); s.key('ArrowUp', { shiftKey: true }); expect(s.text()).toBe('=C7*D7+SUM(E4:E5'); s.key('ArrowDown', { shiftKey: true }); s.key('ArrowDown', { shiftKey: true }); expect(s.text()).toBe('=C7*D7+SUM(E5:E6');
  });
  it('an arrow and a press work on the same place', () => {
    const s = desk(); s.type('='); s.press('C2'); s.key('ArrowDown'); expect(s.text()).toBe('=C3'); s.type('+'); s.key('ArrowUp'); s.press('C5'); expect(s.text()).toBe('=C3+C5');
  });
  it('the arrows go over rows that are out of sight, and never point at the cell itself', () => {
    const wb = book(); wb.sheets[0].rows.set(4, { hidden: true }); wb.sheets[0].rows.set(5, { hidden: true });
    const s = desk(wb); s.type('='); s.key('ArrowUp'); expect(s.text()).toBe('=E4'); s.key('Escape');
    s.go('A1'); s.type('='); s.key('ArrowUp'); expect(s.text()).toBe('=');
  });
  it('the arrows stay in the words of the line above, also when the typing began in the cell', () => {
    const s = desk(); s.type('='); s.bar.focus(); s.key('ArrowLeft'); expect(s.text()).toBe('='); s.key('F2'); s.key('ArrowLeft'); expect(s.text()).toBe('=D7');
  });
  it('a word that an input method gives up leaves the cell as it was', () => {
    const s = desk(); s.go('B3'); s.compose('ngo', ''); expect(s.grid.stage).toBe('nothing'); s.key('Enter'); expect([s.cell('B3'), s.now()]).toEqual(['South', 'B4']);
    s.go('B3'); s.compose('ngo', '我'); s.compose('x', ''); s.key('Enter'); expect(s.cell('B3')).toBe('我');
  });
  it('a word still being worked on goes into the cell the way the input method puts it down', async () => {
    const s = desk(); s.compose('ngo');
    s.pen.addEventListener('blur', () => { s.pen.value = '我'; s.pen.dispatchEvent(new InputEvent('input', { bubbles: true })); s.pen.dispatchEvent(new CompositionEvent('compositionend')); }, { once: true });
    s.press('B3', 'touch'); await later(); expect([s.cell('E7'), s.now(), s.grid.stage, s.focused() === s.pen]).toEqual(['我', 'B3', 'nothing', true]);
  });
  it('the place just pointed at is shown on the sheet until it is settled', async () => {
    const s = desk(), shown = () => [...s.grid.el.querySelectorAll<HTMLElement>('.sx-area.filling')].some((x) => !x.hidden);
    s.type('='); s.press('C2'); await later(); expect(shown()).toBe(true); s.type('+'); await later(); expect(shown()).toBe(false);
  });
});

describe.each(['mouse', 'touch', 'pen'] as By[])('a formula that is opened again, by %s', (by) => {
  const opened = (text: string, from: number, to = from) => { const s = desk(); s.editor.setInput(s.grid.sheet, 6, 4, text); s.go('E7'); s.key('F2'); s.pen.setSelectionRange(from, to); return s; };
  it('takes a pressed cell where the caret stands, in front of what is there', async () => {
    const s = opened('=C2+C3', 1); s.press('C5', by); await later(); expect([s.text(), s.grid.stage, s.now()]).toEqual(['=C5C2+C3', 'pointed', 'E7']);
    s.press('C4', by); expect(s.text()).toBe('=C4C2+C3'); s.type('+'); s.key('Enter'); expect([s.cell('E7'), s.editor.text(s.grid.sheet, 6, 4), said]).toEqual(['=C4+C2+C3', '12', []]);
    const t = opened('=SUM(C2,C3)', 8); t.press('C5', by); t.type(','); t.key('Enter'); expect(t.cell('E7')).toBe('=SUM(C2,C5,C3)');
  });
  it('is not put in while the new place runs into the one behind it, and says what is missing', () => {
    const s = opened('=C2+C3', 1); s.press('C5', by); s.key('Enter'); expect([said.join(), s.text(), s.cell('E7')]).toEqual([expect.stringMatching(/sign such as \+ or a comma behind C5/), '=C5C2+C3', '=C2+C3']);
    s.key('Enter', { ctrlKey: true }); expect([said.length, s.cell('E7')]).toEqual([2, '=C2+C3']); s.key('Escape'); expect(s.cell('E7')).toBe('=C2+C3');
  });
  it('gives a marked place away for the pressed one', () => {
    const s = opened('=C2+C3', 1, 3); s.press('C5', by); s.key('Enter'); expect(s.cell('E7')).toBe('=C5+C3');
  });
  it('is put in by a press when all of it is marked or the caret is behind it', () => {
    for (const [a, b] of [[0, 6], [6, 6], [0, 0]]) { const s = opened('=C2+C3', a, b); s.press('C5', by); expect([s.cell('E7'), s.now()]).toEqual(['=C2+C3', 'C5']); }
  });
});

describe('a formula without its last brackets', () => {
  it.each([['=SUM(C2,C3', '=SUM(C2,C3)'], ['=SUM(C2,MAX(C3,C4', '=SUM(C2,MAX(C3,C4))'], ['=(C2+C3', '=(C2+C3)'], ['=LEN("a(b"', '=LEN("a(b")'], ['＝SUM（C2', '=SUM(C2)'], ['=YEAR(TODAY(', '=YEAR(TODAY())']])('%s is completed by Enter, by Tab and by Ctrl+Enter', (typed, want) => {
    for (const [k, more] of [['Enter', {}], ['Tab', {}], ['Enter', { ctrlKey: true }]] as const) { const s = desk(); s.type(typed); s.key(k, more); expect([s.cell('E7'), s.grid.stage, said]).toEqual([want, 'nothing', []]); }
  });
  it.each(['=SUM(', '=SUM(C2,', '=SUM(C2+', '=SUM(C2:', '=LEN("a', '=SUM(C2))', '=SUM((', '=SUM(C2 C3', '={1,2'])('%s misses more than that and stays open', (typed) => {
    const s = desk(); s.type(typed); s.key('Enter'); expect([said.length, s.text(), s.cell('E7')]).toEqual([1, typed, '']);
  });
  it('as Function, SUM leaves it: cells are pressed, and Enter does the rest', () => {
    const s = desk(); s.type('=SUM('); s.press('C2'); s.type(','); s.press('C3'); s.key('Enter'); expect([s.cell('E7'), s.editor.text(s.grid.sheet, 6, 4), s.now(), said]).toEqual(['=SUM(C2,C3)', '7', 'E8', []]);
  });
});

describe('a finger, pen or mouse on a chart', () => {
  // In this page the chart stands at F2: 568 from the left and 68 from the top, 440 by 280.
  const charted = (readOnly = false) => {
    const wb = book(), made = new Editor(wb).addChart({ sheet: wb.sheets[0].id, title: 'Kilos', alt: '', kind: 'column', labels: true, series: [{ name: 'Kilos', vals: 'Sheet1!C2:C5', kind: 'column' }], at: { r: 1, c: 5, x: 0, y: 0 } });
    const s = desk(wb, readOnly), on = (q = 'svg') => s.grid.el.querySelector(`.sx-chart ${q}`)!, go = (kind: string, by: By, x: number, y: number, to: EventTarget = window) => s.at(kind, 'A1', by, { clientX: x, clientY: y }, to);
    return { ...s, made, on, go, chosen: () => s.grid.cards.chosen, place: () => ({ ...wb.charts[0].at }) };
  };
  it('a finger that scrolls chooses nothing and ends no typing', () => {
    const s = charted(); s.type('wor');
    const down = s.go('pointerdown', 'touch', 700, 300, s.on()); s.go('pointermove', 'touch', 700, 280); expect([down.defaultPrevented, s.chosen()]).toEqual([false, undefined]);
    s.go('pointercancel', 'touch', 700, 270); s.go('pointerdown', 'touch', 700, 300, s.on()); s.go('pointerup', 'touch', 640, 300);
    expect([s.chosen(), s.text(), s.grid.stage, s.place()]).toEqual([undefined, 'wor', 'words', { r: 1, c: 5, x: 0, y: 0 }]);
  });
  it('a finger that taps chooses it, also where nothing can be changed', () => {
    for (const only of [false, true]) { const s = charted(only); s.go('pointerdown', 'touch', 700, 300, s.on()); s.go('pointerup', 'touch', 703, 301); expect([s.chosen(), s.grid.on, document.activeElement?.classList.contains('sx-chart')]).toEqual([s.made.id, 'chart', true]); }
  });
  it('a tap puts what was typed in first, and what is refused stays open', () => {
    const s = charted(), tap = () => { s.go('pointerdown', 'touch', 700, 300, s.on()); s.go('pointerup', 'touch', 700, 300); };
    s.type('=SUM('); tap(); expect([s.chosen(), s.text(), said.length]).toEqual([undefined, '=SUM(', 1]); s.type('C2)'); tap(); expect([s.chosen(), s.cell('E7')]).toEqual([s.made.id, '=SUM(C2)']);
  });
  it('the corner of a chosen one still follows the finger', () => {
    const s = charted(); s.grid.cards.choose(s.made.id); s.go('pointerdown', 'touch', 1000, 340, s.on('.sx-size')); s.go('pointermove', 'touch', 960, 320); s.go('pointerup', 'touch', 960, 320); expect(s.grid.editor.workbook.charts[0].size).toEqual({ w: 400, h: 260 });
  });
  it('a pen moves it, and chooses nothing when it turns out to scroll', () => {
    const s = charted(); s.go('pointerdown', 'pen', 700, 300, s.on()); s.go('pointermove', 'pen', 700, 280); s.go('pointercancel', 'pen', 700, 280); expect([s.chosen(), s.place().r]).toEqual([undefined, 1]);
    s.go('pointerdown', 'pen', 700, 300, s.on()); s.go('pointermove', 'pen', 700, 334); s.go('pointerup', 'pen', 700, 334); expect([s.chosen(), s.place().r]).toEqual([s.made.id, 2]);
  });
  it('a mouse chooses it at once and moves it', () => {
    const s = charted(); s.go('pointerdown', 'mouse', 700, 300, s.on()); expect(s.chosen()).toBe(s.made.id); s.go('pointermove', 'mouse', 700, 334); s.go('pointerup', 'mouse', 700, 334); expect(s.place().r).toBe(2);
  });
  it('the menu is about the chart it is opened on, chosen before or not', () => {
    const s = charted(); s.on().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 700, clientY: 300 })); expect([s.grid.on, s.chosen()]).toEqual(['chart', s.made.id]);
  });
});

describe('a finger on the numbers and letters at the edge', () => {
  const grip = (s: ReturnType<typeof desk>, what: string) => s.grid.el.querySelector(`[data-${what}] .sx-grip`)!;
  it('scrolls from every line but the one that ends what is chosen, whose size it changes', () => {
    const s = desk(), from = (what: string, x: number, y: number, by: By = 'touch') => s.at('pointerdown', 'A1', by, { clientX: x, clientY: y }, grip(s, what)), to = (kind: string, x: number, y: number) => s.at(kind, 'A1', 'touch', { clientX: x, clientY: y }, window), size = () => [...s.grid.sheet.rows].filter(([, l]) => l.size).map(([i]) => i);
    s.go('B3'); expect(from('row="4"', 20, 200).defaultPrevented).toBe(false); to('pointermove', 20, 150); to('pointerup', 20, 150); expect([size(), s.now()]).toEqual([[], 'B3']);
    expect(from('row="2"', 20, 135).defaultPrevented).toBe(true); to('pointermove', 20, 165); to('pointerup', 20, 165); expect(size()).toEqual([2]);
    expect(from('row="4"', 20, 200, 'mouse').defaultPrevented).toBe(true); to('pointerup', 20, 200);
  });
  it('a tap there chooses the line, and a whole column marks no row', () => {
    const s = desk(), marked = () => [...s.grid.el.querySelectorAll<HTMLElement>('.sx-head.grab')].map((h) => h.textContent);
    s.go('B3'); expect(marked().sort()).toEqual(['3', 'B']);
    s.at('pointerdown', 'A1', 'touch', { clientX: 250, clientY: 10 }, grip(s, 'col="1"').parentElement!); s.at('pointerup', 'A1', 'touch', { clientX: 250, clientY: 10 }, window); expect(marked()).toEqual(['B']);
    s.grid.all(); expect(marked()).toEqual([]);
  });
});

describe('csv files that quote more than they have to', () => {
  const b = (x: string) => new TextEncoder().encode(x), change = (text: string, by: (e: Editor, wb: Workbook) => void) => { const wb = open(b(text), 'a.csv'); by(new Editor(wb), wb); return new TextDecoder().decode(save(wb)); };
  const put = (r: number, c: number, x: string) => (e: Editor, wb: Workbook) => e.setInput(wb.sheets[0], r, c, x);
  it('keep the quotes, in the lines nobody changed and in the one that was', () => {
    expect(change('"a","b"\n"1","2"\n', put(0, 0, 'A'))).toBe('"A","b"\n"1","2"\n');
    expect(change('a,"b"\r\n"1",2\r\n"x, y","say ""hi"""', put(1, 1, '3'))).toBe('a,"b"\r\n"1",3\r\n"x, y","say ""hi"""');
    expect(change('a,b\n1,"2"\n', put(0, 1, 'x, y'))).toBe('a,"x, y"\n1,"2"\n');
    expect(change('"a","b"\n"1","2"\n', put(2, 1, 'new'))).toBe('"a","b"\n"1","2"\n"","new"\n');
  });
  it('also after rows and columns were put in, taken out and brought back', () => {
    const text = 'a,"b",c\n"1",2,"3"\n4,"5",6\n';
    expect(change(text, (e, wb) => e.deleteRows(wb.sheets[0], 1, 1))).toBe('a,"b",c\n4,"5",6\n');
    expect(change(text, (e, wb) => e.insertRows(wb.sheets[0], 1, 1))).toBe('a,"b",c\n,,\n"1",2,"3"\n4,"5",6\n');
    expect(change(text, (e, wb) => e.deleteColumns(wb.sheets[0], 0, 1))).toBe('"b",c\n2,"3"\n"5",6\n');
    expect(change(text, (e, wb) => e.insertColumns(wb.sheets[0], 1, 1))).toBe('a,,"b",c\n"1",,2,"3"\n4,,"5",6\n');
    expect(change(text, (e, wb) => { e.deleteRows(wb.sheets[0], 0, 2); e.undo(); e.setInput(wb.sheets[0], 2, 0, '7'); })).toBe('a,"b",c\n"1",2,"3"\n7,"5",6\n');
  });
  it('lines that end in several ways go on doing so', () => {
    expect(change('a,b\r\n1,2\n3,4\r\n', put(2, 0, '5'))).toBe('a,b\r\n1,2\n5,4\r\n');
    expect(change('a,b\n1,2\r\n3,4', put(4, 0, '5'))).toBe('a,b\n1,2\r\n3,4\n\n5');
  });
  it('whatever is in them, a change of one cell changes one line', () => {
    let seed = 11; const any = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let turn = 0; turn < 300; turn++) {
      const cell = () => { const v = ['', 'a', '12.50', 'x, y', 'say "hi"', 'two\nlines', '007', ' b', '=1+1', '$5'][any(10)]; return /[",\n]/.test(v) || any(2) ? `"${v.replace(/"/g, '""')}"` : v; };
      const width = any(4) + 2, rows = Array.from({ length: any(6) + 2 }, () => Array.from({ length: width }, cell).join(',')), eol = ['\n', '\r\n'][any(2)], r = any(rows.length);
      const out = change(rows.join(eol) + eol, put(r, 0, 'changed'));
      const head = rows.slice(0, r).map((x) => x + eol).join(''), tail = rows.slice(r + 1).map((x) => x + eol).join('');
      expect([out.startsWith(head), out.endsWith(tail), /^"?changed"?,/.test(out.slice(head.length))], `turn ${turn}`).toEqual([true, true, true]);
    }
  });
});
