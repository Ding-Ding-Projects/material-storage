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
    for (const x of ['=|', '=1+|', '=SUM(|', '=SUM(|)', '=SUM(C2,|', '=SUM(C2, |)', '=C2:|', '="a"&|', "='My, list'!A1*|", '＝１＋|', '=IF(|,1,2)', '=|-5', '=IF(A1>|']) expect(at(x), x).toBe(true);
    for (const x of ['|', '|=1+', 'a+|', '=C2|', '=SUM(C2)|', '=5%|', '="Hello, |', '="Hello, |"', "='My, |", '=|C2+1', '=C2|+1', '=1+|5']) expect(at(x), x).toBe(false);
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
