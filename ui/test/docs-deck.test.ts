// The slide editor: every way a person changes a slide ends in the file, and what cannot be done is said.
import { unzipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { slidesEngine } from '../src/docs/slides-engine';
import type { DocAction, Editing } from '../src/docs/engine';
import { canEdit, isSlides } from '../src/docs/engine';
import { open, plainText, type Deck } from '../src/docs/slides';
import { emptySlides } from '../src/docs/deck/empty';
import { aligned, angleTo, offered, pulled, snapped } from '../src/docs/deck/geometry';
import { idsTwice } from './docs-slides-ids';
import { b as bytesOf, odp, pptx, t as textOf } from './docs-slides-fixtures';
import { nameOf } from '../src/docs/deck/desk';
import type { Entries } from '../src/tools/convert/archive';
import { settings } from '../src/settings';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const made: Editing[] = [], said: string[] = [];
afterEach(() => { for (const e of made.splice(0)) e.destroy(); document.body.replaceChildren(); said.length = 0; vi.restoreAllMocks(); });
function edit(bytes: Uint8Array = emptySlides(), name = 'a.pptx', readOnly = false) {
  const host = document.body.appendChild(document.createElement('div')); let changes = 0;
  const e = slidesEngine.open(bytes, name, host, { readOnly, onChange: () => { changes++; }, onLook: () => {}, ask: { text: async () => null, picture: async () => null, say: (t) => { said.push(t); } } });
  made.push(e);
  const act = (id: string, value?: string): void => { const a = e.actions().find((x) => x.id === id); if (!a) throw new Error(`no ${id}`); if (a.off) throw new Error(a.off); a.run(value); };
  return { e, host, act, get changes() { return changes; }, action: (id: string): DocAction => e.actions().find((x) => x.id === id)!, file: (): Deck => open(e.bytes() as Uint8Array, name),
    stage: host.querySelector<HTMLElement>('.deck-stage')!, rows: () => Array.from(host.querySelectorAll<HTMLElement>('.deck-row')), words: () => host.querySelector<HTMLElement>('.deck-words')! };
}
type Ed = ReturnType<typeof edit>;
const press = (el: Element, key: string, o: KeyboardEventInit = {}): boolean => el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...o }));
const type = (d: Ed, data: string): void => { d.words().dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data, bubbles: true, cancelable: true })); };
const edited = (d: Ed, inputType: string): void => { d.words().dispatchEvent(new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true })); };
const point = (el: Element, kind: string, x: number, y: number, o: Record<string, unknown> = {}): void => { const e = new MouseEvent(kind, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, ...o }); Object.assign(e, {}); Object.defineProperties(e, { pointerId: { value: 1 }, pointerType: { value: (o.pointerType as string) ?? 'mouse' } }); el.dispatchEvent(e); };
const text = (d: Deck, slide: number, n: number): string => plainText(d.slide(slide).items[n].text);
const choose = (d: Ed, n = 0): void => { d.stage.focus(); for (let i = 0; i <= n; i++) press(d.stage, 'Tab'); };

describe('a new presentation', () => {
  it('has one empty title slide, five layouts, and can be opened and saved again', () => {
    const d = open(emptySlides(), 'n.pptx');
    expect([d.count, d.width, d.height]).toEqual([1, 960, 540]);
    expect(d.layouts().map((l) => l.name)).toEqual(['Title Slide', 'Title and Content', 'Two Contents', 'Title Only', 'Blank']);
    expect(d.slide(0).items.map((i) => i.placeholder)).toEqual(['ctrTitle', 'subTitle']);
    for (const l of d.layouts()) d.run({ type: 'addSlide', at: d.count, layout: l.id });
    d.run({ type: 'text', slide: 2, id: d.slide(2).items[1].id, text: 'a\nb' });
    const again = open(d.save(), 'n.pptx');
    expect(again.count).toBe(6); expect(idsTwice(d.save())).toEqual([]);
    expect(again.slide(2).items[1].text!.map((p) => p.bullet)).toEqual(['•', '•']);
  });
  it('belongs to the editor by its name', () => { expect(['a.pptx', 'B.ODP', 'a.ppt', 'a.key', 'a.docx'].map((n) => [canEdit(n), isSlides(n)])).toEqual([[true, true], [true, true], [false, false], [false, false], [true, false]]); });
});

describe('geometry', () => {
  const b = { x: 100, y: 100, w: 200, h: 100, rot: 0 };
  it('pulls a corner, and keeps the shape when asked', () => {
    expect(pulled(b, 'se', 20, 10, false)).toMatchObject({ x: 100, y: 100, w: 220, h: 110 });
    expect(pulled(b, 'nw', 20, 10, false)).toMatchObject({ x: 120, y: 110, w: 180, h: 90 });
    const k = pulled(b, 'se', 100, 0, true); expect(k.w / k.h).toBeCloseTo(2);
  });
  it('keeps the other corner of a turned box where it is', () => {
    const turned = { ...b, rot: 90 }, n = pulled(turned, 'e', 0, 40, false), end = (x: typeof n) => [x.x + x.w / 2, x.y + x.h / 2 - x.w / 2];
    expect(n.w).toBeCloseTo(240); expect(end(n)[0]).toBeCloseTo(end(turned)[0]); expect(end(n)[1]).toBeCloseTo(end(turned)[1]);
  });
  it('turns to the pointer, and in steps with Shift', () => { expect(angleTo(b, 200, 0, false)).toBeCloseTo(0); expect(angleTo(b, 400, 150, false)).toBeCloseTo(90); expect(angleTo(b, 400, 160, true) % 15).toBe(0); });
  it('lines up with the middle of the slide and with the edges of others', () => {
    const s = snapped({ x: 378, y: 50, w: 200, h: 100 }, offered([], 960, 540), 6); expect([s.dx, s.guides.map((g) => g.way)]).toEqual([2, ['x']]);
    expect(snapped({ x: 378, y: 50, w: 200, h: 100 }, offered([], 960, 540), 0).guides).toEqual([]);
  });
  it('aligns several with each other and one with the slide', () => {
    const l = [{ id: 'a', x: 10, y: 0, w: 10, h: 10, rot: 0 }, { id: 'b', x: 50, y: 30, w: 30, h: 10, rot: 0 }, { id: 'c', x: 200, y: 60, w: 10, h: 10, rot: 0 }];
    expect(aligned(l, 'left', 960, 540).map((x) => x.x)).toEqual([10, 10, 10]);
    expect(aligned(l.slice(0, 1), 'centre', 960, 540)[0].x).toBe(475);
    const a = aligned(l, 'across', 960, 540).map((x) => x.x); expect(a[1] - 20).toBeCloseTo(a[2] - (a[1] + 30));
  });
});

describe('typing in a box', () => {
  it('every letter is in the file at once, also lines, breaks and deleted letters', () => {
    const d = edit(); choose(d); press(d.stage, 'Enter'); expect(document.activeElement).toBe(d.words());
    type(d, 'Roof'); type(d, ' garden'); expect(text(d.file(), 0, 0)).toBe('Roof garden');
    edited(d, 'insertParagraph'); type(d, '二'); edited(d, 'insertLineBreak'); type(d, '👩‍🌾'); expect(text(d.file(), 0, 0)).toBe('Roof garden\n二\v👩‍🌾');
    edited(d, 'deleteContentBackward'); expect(text(d.file(), 0, 0)).toBe('Roof garden\n二\v');
    edited(d, 'deleteWordBackward'); edited(d, 'deleteWordBackward'); expect(text(d.file(), 0, 0)).toMatch(/^Roof garden/);
    expect(d.e.history().undo).toBe(true);
  });
  it('a word of an input method is in the file while it is still being put together, and once after', () => {
    const d = edit(); choose(d); press(d.stage, 'Enter');
    const w = d.words(), line = w.querySelector('[data-p]')!;
    w.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    const t = document.createTextNode('ha'); line.prepend(t); w.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true } as InputEventInit));
    expect(text(d.file(), 0, 0)).toBe('ha'); expect(d.words()).toBe(w); expect(t.isConnected).toBe(true);
    let after = 0; d.e.written!(() => { after++; }); expect(after).toBe(0);
    t.data = '蝦'; w.dispatchEvent(new CompositionEvent('compositionend', { data: '蝦', bubbles: true }));
    expect([text(d.file(), 0, 0), after]).toEqual(['蝦', 1]);
  });
  it('undo takes back a burst, redo brings it, and both keep the box open', () => {
    const d = edit(); choose(d); press(d.stage, 'Enter'); type(d, 'one'); type(d, ' two');
    press(d.words(), 'z', { ctrlKey: true }); expect(text(d.file(), 0, 0)).toBe(''); expect(d.words()).toBeTruthy();
    press(d.words(), 'y', { ctrlKey: true }); expect(text(d.file(), 0, 0)).toBe('one two');
  });
  it('a look with only a caret is for what is typed next, and with a stretch for that stretch', () => {
    const d = edit(); choose(d, 1); press(d.stage, 'Enter'); type(d, 'plain '); d.act('bold'); expect(d.action('bold').on).toBe(true); type(d, 'bold');
    const runs = d.file().slide(0).items[1].text![0].runs; expect(runs.map((r) => [r.text, !!r.bold])).toEqual([['plain ', false], ['bold', true]]);
    press(d.words(), 'a', { ctrlKey: true }); d.act('italic'); d.act('size', '40'); d.act('colour', 'c1211f');
    expect(d.file().slide(0).items[1].text![0].runs.every((r) => r.italic && r.size === 40 && r.color === '#c1211f')).toBe(true);
  });
  it('makes lists, and Tab takes a line in', () => {
    const d = edit(); d.act('slide-new'); choose(d, 1); press(d.stage, 'Enter'); type(d, 'a'); d.act('numbers');
    expect(d.action('numbers').on).toBe(true); press(d.words(), 'Tab');
    expect(d.file().slide(1).items[1].text![0]).toMatchObject({ level: 1 });
    d.act('numbers'); expect(d.file().slide(1).items[1].text![0].bullet).toBeUndefined();
  });
  it('Escape goes back to the box, then to the slide; a letter on a chosen box takes the place of its words', () => {
    const d = edit(); choose(d); press(d.stage, 'Enter'); type(d, 'old'); press(d.words(), 'Escape');
    expect(d.words()).toBeNull(); expect(document.activeElement).toBe(d.stage);
    press(d.stage, 'n'); type(d, 'new'); expect(text(d.file(), 0, 0)).toBe('new');
    press(d.words(), 'Escape'); press(d.stage, 'Escape'); expect(d.action('remove').off).toBeTruthy();
  });
  it('writes in the cells of a table, and Tab behind the last one makes a row', () => {
    const d = edit(); d.act('table', '2x2'); press(d.stage, 'Enter'); type(d, 'a'); press(d.words(), 'Tab'); type(d, 'b'); press(d.words(), 'Tab'); press(d.words(), 'Tab'); press(d.words(), 'Tab'); type(d, 'e');
    const t = d.file().slide(0).items[2]; expect(t.cells!.map((r) => r.map((c) => plainText(c.text)))).toEqual([['a', 'b'], ['', ''], ['e', '']]);
    d.act('column-remove'); expect(d.file().slide(0).items[2].cells!.map((r) => r.length)).toEqual([1, 1, 1]);
    // A table of ours is a plain grid: its first row is dark on light, as other programs show it.
    expect(t.cells![0][0].text[0].runs[0].color).not.toBe('#ffffff');
  });
});

describe('things on the stage', () => {
  it('the keyboard goes from thing to thing, moves, sizes, turns and removes', () => {
    const d = edit(); d.act('shape', 'rect'); const was = d.file().slide(0).items[2];
    press(d.stage, 'ArrowRight'); press(d.stage, 'ArrowDown', { ctrlKey: true }); press(d.stage, 'ArrowRight', { shiftKey: true }); press(d.stage, 'ArrowRight', { altKey: true });
    const now = d.file().slide(0).items[2]; expect([now.x - was.x, now.y - was.y, now.w - was.w, now.rot].map((n) => Math.round(n))).toEqual([6, 1, 6, 15]);
    press(d.stage, 'Delete'); expect(d.file().slide(0).items).toHaveLength(2);
  });
  it('a pull with the mouse moves, one step to undo, and a handle sizes', () => {
    const d = edit(); d.act('shape', 'rect'); const was = d.file().slide(0).items[2], scale = parseFloat(d.host.querySelector<HTMLElement>('.deck-sheet')!.style.width) / 960;
    const drawn = () => d.host.querySelector(`.deck-draw [data-id="${was.id}"] *`)!, n = d.changes;
    point(drawn(), 'pointerdown', 100, 100); for (const x of [110, 150, 180]) point(d.stage, 'pointermove', x, 120, { altKey: true }); expect(d.changes).toBe(n); point(d.stage, 'pointerup', 180, 120, { altKey: true });
    const moved = d.file().slide(0).items[2]; expect(moved.x - was.x).toBeCloseTo(80 / scale, 0); expect(moved.y - was.y).toBeCloseTo(20 / scale, 0); expect(d.changes).toBe(n + 1);
    point(d.host.querySelector('[data-handle="se"]')!, 'pointerdown', 0, 0); point(d.stage, 'pointermove', 40, 40, { altKey: true }); point(d.stage, 'pointerup', 40, 40, { altKey: true });
    expect(d.file().slide(0).items[2].w - was.w).toBeCloseTo(40 / scale, 0);
    d.e.undo(); d.e.undo(); expect(d.file().slide(0).items[2].x).toBeCloseTo(was.x, 1);
  });
  it('a pull given up with Escape or by the system changes nothing', () => {
    const d = edit(); d.act('shape', 'rect'); const n = d.changes, id = d.file().slide(0).items[2].id, drawn = () => d.host.querySelector(`.deck-draw [data-id="${id}"] *`)!;
    point(drawn(), 'pointerdown', 0, 0); point(d.stage, 'pointermove', 50, 50); press(d.stage, 'Escape'); point(d.stage, 'pointerup', 50, 50);
    point(drawn(), 'pointerdown', 0, 0); point(d.stage, 'pointermove', 50, 50); d.stage.dispatchEvent(new Event('pointercancel')); expect(d.changes).toBe(n);
  });
  it('a first touch chooses and does not move, so that a finger can scroll', () => {
    const d = edit(); d.act('shape', 'rect'); press(d.stage, 'Escape'); const n = d.changes, id = d.file().slide(0).items[2].id, drawn = () => d.host.querySelector(`.deck-draw [data-id="${id}"] *`)!, touch = { pointerType: 'touch' };
    point(drawn(), 'pointerdown', 0, 0, touch); point(d.stage, 'pointermove', 50, 50, touch); point(d.stage, 'pointerup', 0, 0, touch); expect(d.changes).toBe(n); expect(d.action('remove').off).toBeUndefined();
    point(drawn(), 'pointerdown', 0, 0, touch); point(d.stage, 'pointermove', 50, 50, touch); point(d.stage, 'pointerup', 50, 50, touch); expect(d.changes).toBe(n + 1);
  });
  it('orders, aligns, groups and takes apart', () => {
    const d = edit(); d.act('shape', 'rect'); d.act('shape', 'ellipse'); const [, , a, b] = d.file().slide(0).items.map((i) => i.id);
    d.act('back'); expect(d.file().slide(0).items[0].id).toBe(b); d.act('front'); expect(d.file().slide(0).items[3].id).toBe(b);
    press(d.stage, 'a', { ctrlKey: true }); d.act('line-left'); expect(new Set(d.file().slide(0).items.map((i) => Math.round(i.x))).size).toBe(1);
    press(d.stage, 'Escape'); choose(d, 2); point(d.host.querySelector(`.deck-draw [data-id="${b}"] *`)!, 'pointerdown', 0, 0, { shiftKey: true }); point(d.stage, 'pointerup', 0, 0, { shiftKey: true });
    d.act('group'); expect(d.file().slide(0).items.map((i) => i.kind)).toContain('group'); d.act('ungroup'); expect(d.file().slide(0).items).toHaveLength(4); expect(a).toBeTruthy();
  });
  it('copies a thing with the keyboard, also to another slide', () => {
    const d = edit(); d.act('shape', 'rect'); press(d.stage, 'd', { ctrlKey: true }); expect(d.file().slide(0).items).toHaveLength(4);
    const data = new Map<string, string>(), clip = { setData: (k: string, v: string) => { data.set(k, v); }, getData: (k: string) => data.get(k) ?? '', files: [] };
    const fire = (kind: string) => { const e = new Event(kind, { bubbles: true, cancelable: true }); Object.defineProperty(e, 'clipboardData', { value: clip }); d.stage.dispatchEvent(e); };
    fire('cut'); expect(d.file().slide(0).items).toHaveLength(3); d.act('slide-new'); d.stage.focus(); fire('paste'); expect(d.file().slide(1).items).toHaveLength(3);
    data.set('text/plain', 'from somewhere else'); press(d.stage, 'Escape'); fire('paste'); expect(text(d.file(), 1, 3)).toBe('from somewhere else');
  });
  it('sets exact places and a description in the panel, every letter at once', () => {
    const d = edit(); d.act('shape', 'rect'); const side = d.host.querySelector('.deck-side')!, x = side.querySelector<HTMLInputElement>('input[type=number][step], .deck-pair input')!;
    x.value = '42'; x.dispatchEvent(new Event('change', { bubbles: true })); expect(d.file().slide(0).items[2].x).toBeCloseTo(42);
    const t = side.querySelector('textarea')!; t.value = 'A red box'; t.dispatchEvent(new InputEvent('input', { bubbles: true })); expect(d.file().slide(0).items[2].descr).toBe('A red box');
  });
});

describe('the keys after a button or a menu', () => {
  // A menu gives the focus back to where it was before its entry is done: here the row of the slide in the list.
  const fromList = (): Ed => { const d = edit(); d.rows()[0].focus(); expect(document.activeElement).toBe(d.rows()[0]); return d; };
  it('are for the table just put down, and not for the list of slides', () => {
    const d = fromList(); d.act('table', '3x3'); expect(document.activeElement).toBe(d.stage);
    press(document.activeElement!, 'Enter'); type(d, 'a'); press(d.words(), 'Tab'); type(d, 'b');
    const now = d.file(); expect(now.count).toBe(1); expect(now.slide(0).items[2].cells![0].map((c) => plainText(c.text))).toEqual(['a', 'b', '']);
  });
  it('are for a shape, a copy and a picture just put down, so that Delete never takes the slide', async () => {
    const d = fromList(); d.act('slide-new'); d.rows()[1].focus(); d.act('shape', 'rect'); press(document.activeElement!, 'Delete');
    expect([d.file().count, d.file().slide(1).items.length]).toEqual([2, 2]);
    d.act('shape', 'rect'); d.rows()[1].focus(); d.act('again'); expect(document.activeElement).toBe(d.stage);
    const copied = new Event('copy', { bubbles: true, cancelable: true }), data = new Map<string, string>(), clipboardData = { setData: (k: string, v: string) => { data.set(k, v); }, getData: (k: string) => data.get(k) ?? '', files: [] };
    Object.defineProperty(copied, 'clipboardData', { value: clipboardData }); d.stage.dispatchEvent(copied);
    d.rows()[1].focus(); const pasted = new Event('paste', { bubbles: true, cancelable: true }); Object.defineProperty(pasted, 'clipboardData', { value: clipboardData }); d.rows()[1].dispatchEvent(pasted);
    expect(document.activeElement).toBe(d.stage); press(document.activeElement!, 'Delete');
    expect([d.file().count, d.file().slide(1).items.length]).toEqual([2, 4]);
    d.rows()[1].focus(); const PNG = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])], 'dot.png', { type: 'image/png' }), drop = new Event('drop', { bubbles: true, cancelable: true });
    PNG.arrayBuffer ??= async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).buffer;
    Object.defineProperty(drop, 'dataTransfer', { value: { files: [PNG], types: ['Files'] } }); d.stage.dispatchEvent(drop);
    await vi.waitFor(() => expect(d.file().slide(1).items).toHaveLength(5)); expect(document.activeElement).toBe(d.stage);
  });
  it('are for the slide when a button ended the writing, and not lost', () => {
    const d = edit(); d.act('table', '2x2'); press(d.stage, 'Enter'); type(d, 'a'); d.act('row-add'); expect(document.activeElement).toBe(d.stage);
    press(document.activeElement!, 'Enter'); expect(document.activeElement).toBe(d.words()); d.act('slide-new'); expect(document.activeElement).toBe(d.stage);
    press(document.activeElement!, 'PageUp'); expect(d.rows()[0].getAttribute('aria-current')).toBe('true');
  });
});

describe('the list of slides', () => {
  const many = (): Ed => { const d = edit(); for (const t of ['B', 'C', 'D']) { d.act('slide-new'); choose(d); press(d.stage, 'Enter'); type(d, t); press(d.words(), 'Escape'); } d.rows()[0].click(); return d; };
  const order = (d: Ed): string => { const f = d.file(); return Array.from({ length: f.count }, (_, i) => text(f, i, 0) || 'A').join(''); };
  it('chooses several and takes them elsewhere with the keyboard, copies and removes them', () => {
    const d = many(); expect(order(d)).toBe('ABCD');
    press(d.rows()[0], 'ArrowDown', { shiftKey: true }); expect(d.rows().map((r) => r.getAttribute('aria-selected'))).toEqual(['true', 'true', 'false', 'false']);
    press(d.rows()[1], 'ArrowDown', { ctrlKey: true }); expect(order(d)).toBe('CABD');
    press(d.rows()[2], 'd', { ctrlKey: true }); expect(order(d)).toBe('CABABD');
    press(d.rows()[3], 'Delete'); expect(order(d)).toBe('CABD'); d.e.undo(); d.e.undo(); d.e.undo(); expect(order(d)).toBe('ABCD');
  });
  it('takes them elsewhere with the mouse', () => {
    const d = many(); d.rows().forEach((r, i) => { r.getBoundingClientRect = () => ({ left: 0, right: 100, width: 100, top: i * 100, bottom: i * 100 + 100, height: 100, x: 0, y: i * 100 }) as DOMRect; });
    const list = d.host.querySelector('.deck-list')!; point(d.rows()[3], 'pointerdown', 50, 350); point(list, 'pointermove', 50, 120); expect(d.host.querySelector('.deck-row.before')).toBe(d.rows()[1]); point(list, 'pointerup', 50, 120);
    expect(order(d)).toBe('ADBC');
  });
  it('a finger that moves at once scrolls, and one that rests carries the slide', () => {
    vi.useFakeTimers();
    try {
      const d = many(), list = d.host.querySelector('.deck-list')!, t = { pointerType: 'touch' }; d.rows().forEach((r, i) => { r.getBoundingClientRect = () => ({ left: 0, right: 100, width: 100, top: i * 100, bottom: i * 100 + 100, height: 100 }) as DOMRect; });
      point(d.rows()[3], 'pointerdown', 50, 350, t); point(list, 'pointermove', 50, 120, t); point(list, 'pointerup', 50, 120, t); expect(order(d)).toBe('ABCD');
      point(d.rows()[3], 'pointerdown', 50, 350, t); vi.advanceTimersByTime(400); point(list, 'pointermove', 50, 20, t); point(list, 'pointerup', 50, 20, t); expect(order(d)).toBe('DABC');
    } finally { vi.useRealTimers(); }
  });
  it('nothing scrolls under a finger that carries a slide, and everything does under one that does not', () => {
    vi.useFakeTimers();
    const heard = vi.spyOn(window, 'addEventListener');
    try {
      const d = many(), list = d.host.querySelector('.deck-list')!, t = { pointerType: 'touch' }, scrolls = (cancelable = true) => list.dispatchEvent(new Event('touchmove', { bubbles: true, cancelable }));
      // A browser asks only a listener that says it may refuse, and only one that is there before the finger. In the docked
      // pages it overlooks one on the list, so this must be the window.
      const at = heard.mock.calls.filter(([type]) => String(type) === 'touchmove'); expect(at.map(([, , o]) => (o as AddEventListenerOptions).passive)).toEqual([false]);
      expect(scrolls()).toBe(true);
      point(d.rows()[3], 'pointerdown', 50, 350, t); expect(scrolls()).toBe(true); vi.advanceTimersByTime(400); expect(list.classList.contains('moving')).toBe(true);
      const stopped = new Event('touchmove', { bubbles: true, cancelable: true }); let inside = true; list.addEventListener('touchmove', (e) => { inside = e.defaultPrevented; }, { once: true });
      list.dispatchEvent(stopped); expect([inside, stopped.defaultPrevented]).toEqual([false, true]);
      point(list, 'pointerup', 50, 350, t); expect(scrolls()).toBe(true); expect(order(d)).toBe('ABCD');
      // Gone with the editor.
      point(d.rows()[3], 'pointerdown', 50, 350, t); vi.advanceTimersByTime(400); expect(scrolls()).toBe(false); d.e.destroy(); made.splice(made.indexOf(d.e), 1); expect(window.dispatchEvent(new Event('touchmove', { cancelable: true }))).toBe(true);
    } finally { vi.useRealTimers(); }
  });
  it('a carried slide takes the page along where the list has no end of its own', () => {
    const d = many(), list = d.host.querySelector<HTMLElement>('.deck-list')!; d.host.style.overflowY = 'auto';
    Object.defineProperties(d.host, { scrollHeight: { value: 2000 }, clientHeight: { value: 400 } }); d.host.getBoundingClientRect = () => ({ left: 0, right: 100, width: 100, top: 0, bottom: 400, height: 400 }) as DOMRect;
    point(d.rows()[0], 'pointerdown', 50, 100); point(list, 'pointermove', 50, 390); expect(d.host.scrollTop).toBe(12); point(list, 'pointermove', 50, 10); expect(d.host.scrollTop).toBe(0); point(list, 'pointerup', 50, 10);
  });
  it('a finger that rests gets the menu when it is lifted, and none when it carried the slide away', () => {
    vi.useFakeTimers();
    try {
      const d = many(), list = d.host.querySelector('.deck-list')!, t = { pointerType: 'touch' }; d.rows().forEach((r, i) => { r.getBoundingClientRect = () => ({ left: 0, right: 100, width: 100, top: i * 100, bottom: i * 100 + 100, height: 100 }) as DOMRect; });
      let menus = 0; d.host.addEventListener('contextmenu', () => { menus++; }); const rest = () => { point(d.rows()[3], 'pointerdown', 50, 350, t); vi.advanceTimersByTime(400); point(d.rows()[3], 'contextmenu', 50, 350); };
      rest(); expect([menus, list.classList.contains('moving')]).toEqual([0, true]); point(list, 'pointerup', 50, 350, t); expect([menus, order(d)]).toEqual([1, 'ABCD']);
      rest(); point(list, 'pointermove', 50, 20, t); point(list, 'pointerup', 50, 20, t); expect([menus, order(d)]).toEqual([1, 'DABC']);
    } finally { vi.useRealTimers(); }
  });
  it('never removes the last slide, and says so', () => { const d = edit(); d.act('slide-remove'); expect(d.file().count).toBe(1); expect(said[0]).toContain('at least one slide'); });
  it('colours, hides and sizes', () => {
    const d = many(); press(d.rows()[0], 'a', { ctrlKey: true }); d.act('page-colour', 'eaf0ff'); d.act('hide'); d.act('slide-size', 'old');
    const f = d.file(); expect([f.width, f.height]).toEqual([720, 540]); expect(f.slides.every((s) => s.hidden && 'color' in s.background && s.background.color === '#eaf0ff')).toBe(true);
  });
  it('keeps the notes of each slide', () => {
    const d = many(), t = d.host.querySelector<HTMLTextAreaElement>('.deck-notes textarea')!; t.value = 'Say\nhello'; t.dispatchEvent(new InputEvent('input', { bubbles: true })); d.rows()[1].click();
    expect(d.host.querySelector<HTMLTextAreaElement>('.deck-notes textarea')!.value).toBe(''); expect(d.file().slide(0).notes).toBe('Say\nhello');
  });
  it('a stretch begins at the slide in front, however it came there', () => {
    const on = (d: Ed): string => d.rows().map((r) => (r.getAttribute('aria-selected') === 'true' ? 'x' : '-')).join('');
    const upTo = (d: Ed, i: number): void => { d.rows()[i].dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })); };
    let d = many(); press(d.stage, 'PageDown'); press(d.stage, 'PageDown'); upTo(d, 3); expect(on(d)).toBe('--xx');
    // Pulled the other way, it still begins where it began.
    upTo(d, 1); expect(on(d)).toBe('-xx-'); press(d.rows()[1], 'ArrowUp', { shiftKey: true }); expect(on(d)).toBe('xxx-');
    d = many(); d.host.querySelector<HTMLElement>('.deck-turner')!.querySelectorAll<HTMLElement>('button, md-icon-button')[1].click(); upTo(d, 2); expect(on(d)).toBe('-xx-');
    d = many(); d.act('slide-new'); upTo(d, 2); expect(on(d)).toBe('-xx--');
    d.e.undo(); upTo(d, 1); expect(on(d)).toBe('xx--');
    d = many(); press(d.rows()[0], 'd', { ctrlKey: true }); upTo(d, 2); expect(on(d)).toBe('-xx--');
    d = many(); d.rows()[2].click(); press(d.rows()[2], 'Delete'); upTo(d, 1); expect(on(d)).toBe('-xx');
  });
  it('undo and redo bring the slide they change to the front, and say so', () => {
    const d = many(), now = (): number => d.rows().findIndex((r) => r.classList.contains('now')), says = (): string => d.host.querySelector('.deck-say')!.textContent!;
    const t = d.host.querySelector<HTMLTextAreaElement>('.deck-notes textarea')!; t.value = 'Hi'; t.dispatchEvent(new InputEvent('input', { bubbles: true }));
    d.rows()[2].click(); choose(d); d.e.undo(); expect([now(), says()]).toEqual([0, 'Undone on slide 1']); expect(d.file().slide(0).notes).toBe('');
    // What was chosen belongs to the slide that is no longer in front.
    press(d.stage, 'Delete'); expect(order(d)).toBe('ABCD');
    d.rows()[3].click(); d.e.redo(); expect([now(), says()]).toEqual([0, 'Done again on slide 1']); expect(d.file().slide(0).notes).toBe('Hi');
    d.rows()[3].click(); press(d.rows()[3], 'Delete'); d.rows()[0].click(); d.e.undo(); expect([now(), order(d)]).toEqual([3, 'ABCD']); d.rows()[0].click(); d.e.redo(); expect([now(), order(d)]).toEqual([2, 'ABC']);
  });
  it('undo of a move follows the slide, and the open box stays its own', () => {
    for (const bytes of [undefined, odp()]) {
      const d = bytes ? edit(bytes, 'a.odp') : many(); if (bytes) for (const x of ['B', 'C', 'D']) { d.rows()[0].click(); d.act('slide-copy'); choose(d); press(d.stage, 'Enter'); d.words().dispatchEvent(new InputEvent('beforeinput', { inputType: 'deleteSoftLineBackward', bubbles: true, cancelable: true })); type(d, x); press(d.words(), 'Escape'); }
      const first = order(d); d.rows()[2].click(); press(d.rows()[2], 'ArrowDown', { ctrlKey: true }); const moved = order(d); expect(moved).not.toBe(first);
      choose(d); press(d.stage, 'Enter'); const mine = text(d.file(), 3, 0);
      d.e.undo(); expect(order(d)).toBe(first); expect(d.rows()[2].classList.contains('now')).toBe(true);
      type(d, 'XX'); expect(text(d.file(), 2, 0)).toBe(`${mine}XX`); expect(text(d.file(), 3, 0)).not.toContain('XX');
    }
  });
  it('undo of words replaced on other slides shows one of them', () => {
    const d = many(); d.rows()[0].click(); const hits = d.e.find.pieces(); const at = hits.findIndex((p) => p.text === 'C'); expect(at).toBeGreaterThan(-1);
    d.e.find.replace([{ id: at, from: 0, to: 1, text: 'Z' }]); expect(order(d)).toBe('ABZD'); d.rows()[0].click(); d.e.undo(); expect(order(d)).toBe('ABCD'); expect(d.rows()[2].classList.contains('now')).toBe(true);
  });
  it('a letter costs the same with one slide as with many', () => {
    // Every label asks which language it is to be in, so the labels that are made again can be counted.
    {
      const cost = (n: number): number => {
        const d = edit(); for (let i = 1; i < n; i++) d.act('slide-new'); choose(d); press(d.stage, 'Enter'); type(d, 'a');
        const ask = vi.spyOn(settings, 'effective'); type(d, 'b'); const count = ask.mock.calls.length; ask.mockRestore(); return count;
      };
      const few = cost(2), lots = cost(40); expect(few).toBeGreaterThan(0); expect(lots).toBeLessThanOrEqual(few + 3);
    }
  });
});

describe.each([['pptx', pptx()], ['odp', odp()]] as const)('notes with breaks inside a paragraph: %s', (kind, bytes) => {
  it('keeps them where nobody wrote', () => {
    const start = open(bytes, `a.${kind}`); start.run({ type: 'notes', slide: 0, text: 'one\vtwo\nthree\vfour' });
    const d = edit(start.save(), `a.${kind}`), t = d.host.querySelector<HTMLTextAreaElement>('.deck-notes textarea')!, put = (v: string): string => { t.value = v; t.dispatchEvent(new InputEvent('input', { bubbles: true })); return d.file().slide(0).notes; };
    expect(t.value).toBe('one\ntwo\nthree\nfour');
    expect(put('one\ntwo\nthree\nfour!')).toBe('one\vtwo\nthree\vfour!');
    expect(put('one\ntwo\nand\nthree\nfour!')).toBe('one\vtwo\nand\nthree\vfour!');
    expect(put('onetwo\nand\nthree\nfour!')).toBe('onetwo\nand\nthree\vfour!');
    expect(put('')).toBe('');
  });
});

describe.each([['pptx', pptx()], ['odp', odp()]] as const)('a file from elsewhere: %s', (kind, bytes) => {
  it('can be written in, and opens again with the change and nothing twice', () => {
    const d = edit(bytes, `a.${kind}`); choose(d); press(d.stage, 'Enter'); type(d, '!'); expect(text(d.file(), 0, 0)).toBe('Hello World!'); expect(idsTwice(d.e.bytes() as Uint8Array)).toEqual([]);
  });
  it('keeps every part as it was when nothing was changed', () => { expect(unzipSync(edit(bytes, `a.${kind}`).e.bytes() as Uint8Array)).toEqual(unzipSync(bytes)); });
  it('can only be looked at as an earlier version', () => {
    const d = edit(bytes, `a.${kind}`, true); expect(d.e.actions().map((a) => a.id)).toEqual(['show', 'show-first']); choose(d); press(d.stage, 'Enter'); press(d.stage, 'Delete'); press(d.rows()[0], 'Delete'); expect([d.words(), d.changes]).toEqual([null, 0]);
  });
});

describe('what the frame asks', () => {
  it('gives the menu of what is under the pointer, and chooses it first', () => {
    const d = edit(); d.act('slide-new'); const row = d.rows()[0]; let asked: string[] = []; row.addEventListener('contextmenu', (e) => { asked = d.e.place!.menu(e as MouseEvent); });
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })); expect(asked).toContain('slides'); expect(d.rows().map((r) => r.getAttribute('aria-selected'))).toEqual(['true', 'false']);
  });
  it('says which parts are kept, where they are, and that macros never run', () => {
    const d = edit(pptx()), kept = d.e.kept(); expect(kept.map((k) => k.label)).toEqual(['Transition, not played here', 'Chart']);
    kept[1].show(); expect(d.e.facts()).toContain('Slide 1 of 2'); expect(d.e.notes![0]).toContain('macros');
    d.act('slide-copy'); expect(d.e.kept().find((k) => k.label === 'Chart')!.count).toBeGreaterThanOrEqual(1);
  });
  it('finds in boxes, cells and notes on every slide, and replaces them all in one step', () => {
    const d = edit(pptx()), f = d.e.find, hits = () => f.pieces().flatMap((p) => [...p.text.matchAll(/o/g)].map((m) => ({ id: p.id, from: m.index!, to: m.index! + 1 })));
    d.rows()[1].click(); const t = d.host.querySelector<HTMLTextAreaElement>('.deck-notes textarea')!; t.value = 'you too'; t.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const all = hits(); expect(all.length).toBe(7); f.mark(all, all.length - 1, true); expect(d.e.facts()[0]).toBe('Slide 2 of 2');
    f.replace(all.map((h) => ({ ...h, text: '00' }))); const file = d.file();
    expect([text(file, 0, 0), file.slide(1).notes, hits().length]).toEqual(['Hell00 W00rld', 'y00u t0000', 0]); d.e.undo(); expect(text(d.file(), 0, 0)).toBe('Hello World');
  });
  it('closing the search opens the box at the place', () => { const d = edit(pptx()); d.e.find.pieces(); d.e.find.mark([{ id: 0, from: 0, to: 5 }], 0, true); d.e.find.leave({ id: 0, from: 0, to: 5 }); type(d, '!'); expect(text(d.file(), 0, 0)).toBe('Hello! World'); });
  describe('words inside a group', () => {
    const into = (p: Entries, name: string, end: string, put: string) => { const s = textOf(p[name]); expect(s).toContain(end); p[name] = bytesOf(s.replace(end, () => put + end)); };
    const xf = (tag: string, more = '') => `<${tag}><a:off x="127000" y="254000"/><a:ext cx="1270000" cy="635000"/>${more}</${tag}>`;
    const box = (id: number, words: string, ph = '') => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="s${id}"/><p:cNvSpPr/><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr>${xf('a:xfrm')}<a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr/><a:p><a:r><a:t>${words}</a:t></a:r></a:p></p:txBody></p:sp>`;
    const group = (id: number, inner: string) => `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="g${id}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${xf('a:xfrm', '<a:chOff x="127000" y="254000"/><a:chExt cx="1270000" cy="635000"/>')}</p:grpSpPr>${inner}</p:grpSp>`;
    const table = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="25" name="t"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${xf('p:xfrm')}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="635000"/><a:gridCol w="635000"/></a:tblGrid><a:tr h="635000"><a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>a zebra</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc><a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>zebra b</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
    const P = () => pptx((p) => into(p, 'ppt/slides/slide2.xml', '</p:spTree>', group(20, box(21, 'one zebra') + group(22, box(23, 'zebra, zebra')) + table)));
    const O = () => odp((p) => into(p, 'content.xml', '<presentation:notes>', '<draw:g draw:id="g"><draw:rect draw:id="in" svg:x="2cm" svg:y="2cm" svg:width="4cm" svg:height="1cm"><text:p>one zebra</text:p></draw:rect><draw:g draw:id="h"><draw:rect draw:id="deep" svg:x="2cm" svg:y="4cm" svg:width="4cm" svg:height="1cm"><text:p>zebra, zebra</text:p></draw:rect></draw:g></draw:g>'));
    const hits = (d: Ed) => d.e.find.pieces().flatMap((p) => [...p.text.matchAll(/zebra/g)].map((m) => ({ id: p.id, from: m.index!, to: m.index! + 5 })));
    const inside = (d: Deck, slide: number): string => JSON.stringify(d.slide(slide).items.filter((i) => i.kind === 'group'));
    it.each([['a.pptx', P, 1, 5], ['a.odp', O, 0, 3]] as const)('are found, shown, replaced in one step and counted: %s', (name, make, slide, n) => {
      const d = edit(make(), name), all = hits(d), before = inside(d.file(), slide); expect(all).toHaveLength(n);
      d.e.find.mark(all, 1, true); expect(d.e.facts()[0]).toContain(`Slide ${slide + 1} of`); expect(d.e.actions().find((a) => a.id === 'ungroup')?.off).toBeUndefined();
      d.e.find.leave(all[1]); expect(said).toEqual([]); expect(d.host.querySelector('.deck-words')).toBeNull();
      const words = (d.e.count() as [string, number][])[2][1]; d.e.find.replace(hits(d).map((h) => ({ ...h, text: 'big okapi' }))); expect((d.e.count() as [string, number][])[2][1]).toBe(words + n);
      const now = inside(d.file(), slide); expect([now.match(/big okapi/g)!.length, /zebra/.test(now)]).toEqual([n, false]); expect(idsTwice(d.e.bytes() as Uint8Array)).toEqual([]);
      d.e.undo(); expect(inside(d.file(), slide)).toBe(before); expect(d.e.place!.countNote).not.toContain('group');
    });
    it('are marked where they stand, in their own box', () => {
      class Paint { ranges: Range[]; constructor(...r: Range[]) { this.ranges = r; } }
      const marks = new Map<string, Paint>(); vi.stubGlobal('CSS', { highlights: marks }); vi.stubGlobal('Highlight', Paint);
      try {
        const d = edit(P()), all = hits(d); d.e.find.mark(all, 2, true); const now = marks.get('dx-find-now')!.ranges, rest = marks.get('dx-find')!.ranges;
        expect(now.map((r) => [r.toString(), r.startContainer.textContent, r.startOffset])).toEqual([['zebra', 'zebra, zebra', 7]]); expect(rest.map((r) => r.toString())).toEqual(Array(4).fill('zebra'));
        expect(new Set(rest.map((r) => r.startContainer.textContent))).toEqual(new Set(['one zebra', 'zebra, zebra', 'a zebra', 'zebra b']));
        // A click on words in a group takes hold of the group.
        expect(now[0].startContainer.parentElement!.closest('[data-id]')!.getAttribute('data-id')).toBe('20');
      } finally { vi.unstubAllGlobals(); }
    });
    it('of a box that shares its number with another are left, and that is said', () => {
      const d = edit(pptx((p) => into(p, 'ppt/slides/slide2.xml', '</p:spTree>', box(30, 'zebra one') + group(20, box(30, 'zebra two'))))), all = hits(d); expect(all).toHaveLength(2);
      expect(d.e.find.replace(all.map((h) => ({ ...h, text: 'okapi' })))).toBe(1); const f = d.file(); expect(plainText(f.slide(1).items[1].text)).toBe('okapi one'); expect(inside(f, 1)).toContain('zebra two'); expect(said[0]).toContain('left as they are');
    });
    it('name the group and the slide for a person who cannot see them', () => {
      const d = edit(pptx((p) => { into(p, 'ppt/slides/slide2.xml', '</p:spTree>', group(20, box(21, 'A garden') + box(23, 'on the roof'))); p['ppt/slides/slide2.xml'] = bytesOf(textOf(p['ppt/slides/slide2.xml']).replace('Untouched', '')); }));
      expect(nameOf(d.file().slide(1).items[1])).toBe('Group: A garden, on the roof');
    });
  });
  it('counts, and puts every slide on a page of its own size', () => {
    const d = edit(pptx()); expect(Object.fromEntries(d.e.count() as [string, number][])).toMatchObject({ Slides: 2 });
    const p = d.e.printable!() as HTMLElement; expect(p.querySelectorAll('.deck-sheet-paper > svg')).toHaveLength(2); expect(p.querySelector('style')!.textContent).toContain('720pt 540pt');
  });
  it('refuses what is damaged or no presentation with a plain reason', () => {
    expect(() => edit(new Uint8Array([1, 2, 3]))).toThrow(/damaged|not a presentation/); expect(() => edit(new Uint8Array([0xd0, 0xcf, 0x11]))).toThrow(/password/);
  });
  it('leaves nothing behind when it is closed', () => { const d = edit(); d.act('show'); expect(document.querySelector('.deck-show')).toBeTruthy(); made.pop()!.destroy(); expect(document.querySelector('.deck-show')).toBeNull(); expect(d.host.childElementCount).toBe(0); });
});

describe('the show', () => {
  const show = () => document.querySelector<HTMLElement>('.deck-show')!, at = () => show().querySelector('.deck-show-at')!.textContent, b = (id: string) => show().querySelector<HTMLElement>(`[data-show=${id}]`)!;
  const four = (): Ed => { const d = edit(); for (let i = 0; i < 3; i++) d.act('slide-new'); d.rows()[2].click(); d.act('hide'); d.rows()[0].click(); return d; };
  it('goes on and back by key and click, passes what is left out, and ends where it was', () => {
    const d = four(), n = d.changes; d.act('show'); expect(at()).toBe('1 / 3'); expect(document.activeElement).toBe(show());
    press(show(), 'ArrowRight'); expect(at()).toBe('2 / 3'); press(show(), ' '); expect(at()).toBe('3 / 3'); press(show(), 'PageUp'); expect(at()).toBe('2 / 3'); press(show(), 'End');
    press(show(), 'n'); expect(show().textContent).toContain('last slide'); press(show(), 'ArrowLeft'); expect(at()).toBe('3 / 3'); press(show(), 'Escape');
    expect(show()).toBeNull(); expect(d.e.facts()[0]).toBe('Slide 4 of 4'); expect(d.changes).toBe(n);
  });
  it('a click goes on, a swipe goes the way of the finger, and a pen draws instead', () => {
    const d = four(); d.act('show'); const s = show().querySelector('.deck-show-slide')!;
    point(s, 'pointerdown', 300, 300); point(s, 'pointerup', 300, 300); expect(at()).toBe('2 / 3');
    point(s, 'pointerdown', 100, 300, { pointerType: 'touch' }); point(s, 'pointerup', 250, 310, { pointerType: 'touch' }); expect(at()).toBe('1 / 3');
    s.querySelector('svg')!.getBoundingClientRect = () => ({ left: 0, top: 0, width: 960, height: 540 }) as DOMRect;
    press(show(), 'd'); point(s, 'pointerdown', 10, 10); point(s, 'pointermove', 50, 50); point(s, 'pointerup', 50, 50); expect([at(), s.querySelectorAll('polyline').length]).toEqual(['1 / 3', 1]);
    b('wipe').click(); expect(s.querySelectorAll('polyline')).toHaveLength(0); expect(d.file().slide(0).items).toHaveLength(2);
  });
  it('goes black, keeps the notes in sight, and says who sees what', () => {
    const d = four(), t = d.host.querySelector<HTMLTextAreaElement>('.deck-notes textarea')!; t.value = 'Smile'; t.dispatchEvent(new InputEvent('input', { bubbles: true }));
    d.act('show'); press(show(), 's'); press(show(), 'b'); expect(show().textContent).toContain('The screen is black'); expect(show().querySelector('.deck-show-notes')!.textContent).toBe('Smile'); expect(show().textContent).toContain('Everyone who sees this screen');
    press(show(), 'ArrowRight'); expect(show().querySelector('.deck-show-black')).toBeNull();
    vi.spyOn(window, 'open').mockReturnValue(null); show().querySelector<HTMLElement>('.deck-show-side md-filled-tonal-button, .deck-show-side button')!.click(); expect(show().textContent).toContain('did not open another window');
  });
  it('the clock can rest', () => {
    vi.useFakeTimers();
    try {
      const d = four(); d.act('show'); press(show(), 's'); vi.advanceTimersByTime(65_000); const clock = () => show().querySelector('[role=timer]')!.textContent; expect(clock()).toBe('01:05');
      const pause = show().querySelector<HTMLElement>('.deck-show-time :is(button, md-text-button)')!; pause.click(); vi.advanceTimersByTime(9000); expect(clock()).toBe('01:05');
      show().querySelector<HTMLElement>('.deck-show-time :is(button, md-text-button)')!.click(); vi.advanceTimersByTime(2000); expect(clock()).toBe('01:07');
    } finally { vi.useRealTimers(); }
  });
  it('hears every key after a button that goes away or can do no more was pressed', () => {
    const d = four(), held = () => show().contains(document.activeElement), push = (e: HTMLElement) => { e.focus(); e.click(); };
    // The browser takes the focus from a button that is switched off, so none may be.
    d.act('show'); press(show(), 'ArrowRight'); push(b('before')); expect(at()).toBe('1 / 3'); expect(b('before').matches(':disabled')).toBe(false); expect(b('before').getAttribute('aria-disabled')).toBe('true'); expect(held()).toBe(true);
    push(b('before')); expect(at()).toBe('1 / 3'); press(document.activeElement!, 'ArrowRight'); expect(at()).toBe('2 / 3'); expect(b('before').hasAttribute('aria-disabled')).toBe(false);
    const s = show().querySelector('.deck-show-slide')!; s.querySelector('svg')!.getBoundingClientRect = () => ({ left: 0, top: 0, width: 960, height: 540 }) as DOMRect;
    press(show(), 'd'); point(s, 'pointerdown', 10, 10); point(s, 'pointermove', 50, 50); point(s, 'pointerup', 50, 50); push(b('wipe')); expect(b('wipe')).toBeNull(); expect(held()).toBe(true);
    const other = document.implementation.createHTMLDocument(''), away = { document: other, closed: false, close() { away.closed = true; } }; vi.spyOn(window, 'open').mockReturnValue(away as unknown as Window);
    press(show(), 's'); push(show().querySelector<HTMLElement>('.deck-show-side :is(md-filled-tonal-button, button)')!); expect(show().textContent).toContain('Only you see this'); expect(held()).toBe(true);
    // Wherever the focus went, the keys are for the show, and only for it.
    let behind = 0; const more = () => { behind++; }; addEventListener('keydown', more);
    (document.activeElement as HTMLElement).blur(); expect(document.activeElement).toBe(document.body);
    press(document.body, 'ArrowLeft'); expect(at()).toBe('1 / 3'); press(other.body, 'ArrowRight'); expect(at()).toBe('2 / 3'); press(document.body, 'b'); expect(show().querySelector('.deck-show-black')).toBeTruthy();
    press(document.body, 'Escape'); expect(show()).toBeNull(); expect(away.closed).toBe(true); expect(behind).toBe(0);
    press(document.body, 'ArrowRight'); expect(behind).toBe(1); removeEventListener('keydown', more);
  });
  it.each(['modern', 'plain'] as const)('Tab goes to everything in the show and back again: %s look', (look) => {
    // The buttons of Material do not run here. This lets them take the focus, as the real ones do.
    settings.set({ look });
    try {
      const d = four(); d.act('show'); press(show(), 's'); show().querySelectorAll<HTMLElement>('md-filled-tonal-button, md-text-button').forEach((e) => { e.tabIndex = -1; }); const way: string[] = [], now = () => document.activeElement as HTMLElement;
      for (let i = 0; i < 12; i++) { press(now(), 'Tab'); way.push(now().dataset.show ?? (now().matches('.deck-show-notes') ? 'the notes' : now().textContent!.replace(/^[a-z_]+(?=[A-Z])/, '').trim())); }
      expect(way.slice(0, 11)).toEqual(['before', 'next', 'dot', 'pen', 'black', 'notes', 'end', 'Window for the audience', 'Pause', 'the notes', 'before']);
      press(now(), 'Tab', { shiftKey: true }); press(now(), 'Tab', { shiftKey: true }); expect(now().matches('.deck-show-notes')).toBe(true);
      // Long notes are read on with the keys up and down; the keys of a clicker still turn the slides.
      expect(press(now(), 'ArrowDown')).toBe(false); expect(at()).toBe('2 / 3');
      Object.defineProperties(now(), { scrollHeight: { value: 900 }, clientHeight: { value: 120 } });
      expect(press(now(), 'ArrowDown')).toBe(true); expect(press(now(), 'End')).toBe(true); expect(at()).toBe('2 / 3'); press(now(), 'PageDown'); expect(at()).toBe('3 / 3');
      // Space on Pause presses it, and turns nothing.
      press(now(), 'Tab', { shiftKey: true }); expect(now().textContent).toContain('Pause'); expect(press(now(), ' ')).toBe(true); expect(press(now(), 'Enter')).toBe(true); expect(at()).toBe('3 / 3');
      now().blur(); press(document.body, 'Tab', { shiftKey: true }); expect(now().matches('.deck-show-notes')).toBe(true);
    } finally { settings.set({ look: 'modern' }); }
  });
  it('the slide on the screen has the shape of a slide, so nothing is drawn beside it and the pen writes where it is', () => {
    const d = four(); d.act('show'); const style = () => show().querySelector('.deck-show-slide svg')!.getAttribute('style')!;
    expect(style()).toContain('aspect-ratio:1.77778'); expect(style()).toContain('width:min(100cqw,177.778cqh)'); expect(style()).toContain('overflow:hidden'); expect(style()).not.toMatch(/height:100%/);
  });
  it('ends when the files are locked', () => { const d = four(); d.act('show'); d.e.place!.rest(); expect(show()).toBeNull(); });
  it('F5 starts from the first slide, and with Shift from this one', () => {
    const d = four(), key = (shiftKey: boolean) => d.e.place!.key(new KeyboardEvent('keydown', { key: 'F5', shiftKey })); d.rows()[1].click();
    expect(key(true)).toBe(true); expect(at()).toBe('2 / 3'); press(show(), 'Escape'); key(false); expect(at()).toBe('1 / 3');
  });
  it('from the first slide means the first one that is not left out', () => {
    const d = four(), opened = () => { const a = at(); press(show(), 'Escape'); return a; };
    const out = (i: number) => { d.rows()[i].click(); d.act('hide'); }, f5 = (shiftKey = false) => d.e.place!.key(new KeyboardEvent('keydown', { key: 'F5', shiftKey }));
    out(0); d.rows()[2].click(); f5(); expect(opened()).toBe('1 / 2'); expect(d.e.facts()[0]).toBe('Slide 2 of 4'); d.act('show-first'); opened(); expect(d.e.facts()[0]).toBe('Slide 2 of 4');
    out(1); d.act('show-first'); expect(opened()).toBe('1 / 1'); expect(d.e.facts()[0]).toBe('Slide 4 of 4');
    // Asked for from this very slide, it is shown. With nothing at all to show, that is said.
    d.rows()[1].click(); f5(true); expect(opened()).toBe('1 / 2'); expect(d.e.facts()[0]).toBe('Slide 2 of 4');
    out(3); for (const start of [() => d.act('show-first'), f5]) { said.length = 0; start(); expect(show()).toBeNull(); expect(said).toEqual(['Every slide is left out of the show. Put one back in, or start from this slide.']); expect(d.e.facts()[0]).toBe('Slide 4 of 4'); }
    f5(true); expect(opened()).toBe('1 / 1');
  });
  it('no key loads the app again, leaves the page or reaches what is behind while the show runs', () => {
    const d = four(); d.act('show'); press(show(), 'ArrowRight'); let behind = 0; const more = () => { behind++; }; addEventListener('keydown', more);
    try {
      for (const [key, o] of [['F5', {}], ['F5', { shiftKey: true }], ['F5', { ctrlKey: true }], ['r', { ctrlKey: true }], ['r', { metaKey: true }], ['ArrowLeft', { altKey: true }], ['BrowserBack', {}], ['BrowserRefresh', {}], ['k', { ctrlKey: true }], ['p', { ctrlKey: true }]] as const) expect([key, press(show(), key, o)]).toEqual([key, false]);
      // Larger and smaller, copying, the whole screen and closing the window stay with the browser.
      for (const [key, o] of [['+', { ctrlKey: true }], ['c', { ctrlKey: true }], ['F11', {}], ['F4', { altKey: true }], ['x', {}]] as const) expect([key, press(show(), key, o)]).toEqual([key, true]);
      expect([at(), behind]).toEqual(['2 / 3', 0]);
      const other = document.implementation.createHTMLDocument(''); vi.spyOn(window, 'open').mockReturnValue({ document: other, closed: false, close() {} } as unknown as Window);
      press(show(), 's'); show().querySelector<HTMLElement>('.deck-show-side :is(md-filled-tonal-button, button)')!.click(); expect(press(other.body, 'F5')).toBe(false);
    } finally { removeEventListener('keydown', more); }
  });
});

describe('how it looks', () => {
  const css = (...p: string[]) => readFileSync(join(__dirname, '..', ...p), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''), deck = css('src', 'styles', 'deck.css'), plain = css('public', 'plain.css');
  it('lines that are taller than their box are never pushed into each other', () => {
    // Only a flex column takes height away from what stands in it.
    const d = edit(); d.act('slide-new'); choose(d, 1); press(d.stage, 'Enter'); for (let i = 0; i < 30; i++) { type(d, 'A line that is long enough to go on in the next one'); edited(d, 'insertParagraph'); }
    const holders = new Set([...document.querySelectorAll<HTMLElement>('[data-p]')].map((e) => e.parentElement!)); expect(holders.size).toBeGreaterThan(1);
    const kinds = [...holders, ...[...holders].map((e) => e.parentElement!)].filter((e) => e.style.display).map((e) => e.style.display); expect(kinds.length).toBeGreaterThan(1); expect(new Set(kinds)).toEqual(new Set(['grid']));
    expect(/\.deck-words \{([^}]*)\}/.exec(deck)![1]).toMatch(/display: grid;.*grid-auto-rows: max-content/);
  });
  it('every colour of the plain look is one that it has, and its words can be read by day and night', () => {
    const named = new Map([...plain.matchAll(/--([a-z]+): light-dark\((#\w+), (#\w+)\)/g)].map(([, n, day, night]) => [n, [day, night]])), own = new Map([...deck.matchAll(/--(deck-[a-z-]+): ([^;]+);/g)].map(([, n, v]) => [n, v]));
    const last = (v: string): string => { const m = /var\(--(?!md-)([a-z-]+)/.exec(v); return m && own.has(m[1]) ? last(own.get(m[1])!) : m?.[1] ?? v; };
    const asked = [...deck.matchAll(/var\(--(?!md-|deck-|m-|motion-|dot)([a-z-]+)/g)].map((m) => m[1]); expect(asked.length).toBeGreaterThan(10); expect(asked.filter((n) => !named.has(n))).toEqual([]);
    const light = (c: string) => { const [r, g, b] = (c.length === 4 ? [...c.slice(1)].map((x) => x + x) : c.slice(1).match(/../g)!).map((x) => { const v = parseInt(x, 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const against = (a: string, b: string, n: number) => { const [x, y] = [a, b].map((v) => light(named.get(last(`var(--${v})`))![n])).sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    for (const n of [0, 1]) for (const [words, ground] of [['deck-on-ink', 'deck-on'], ['deck-ink', 'deck-low'], ['deck-ink', 'deck-mid'], ['deck-ink', 'deck-high'], ['deck-soft', 'deck-low'], ['deck-soft', 'deck-mid'], ['deck-soft', 'deck-high']]) expect(against(words, ground, n), `${words} on ${ground}, ${n ? 'night' : 'day'}`).toBeGreaterThanOrEqual(4.5);
    // The name of a colour stands beside it, not on it.
    settings.set({ look: 'plain' }); try { const d = edit(); if (!d.host.querySelector('.deck-dot')) d.act('props'); const dot = d.host.querySelector('.deck-dot:not(.none)'); expect(dot?.textContent).toBeTruthy(); expect(dot!.classList.contains('named')).toBe(true); } finally { settings.set({ look: 'modern' }); }
    // The show is dark by day too, so what it takes from the plain look has to be the dark kind.
    expect(/\.deck-show \{([^}]*)\}/.exec(deck)![1]).toContain('color-scheme: dark');
  });
});
