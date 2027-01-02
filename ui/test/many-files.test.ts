// Files the person picks always arrive, or the app says why not, and several can be picked with a finger.
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askFiles } from '../src/files/picker';
import * as pick from '../src/files/pick';
import { start as startHold } from '../src/files/hold';
import { useDoor } from '../src/files/client';
import { choose } from '../src/files/actions';
import { contextMenu } from '../src/ui';
import '../src/select-box';
import * as state from '../src/files/state';

const boxes = () => [...document.querySelectorAll<HTMLInputElement>('input.asks-files')];
const give = (i: HTMLInputElement, l: File[]) => { Object.defineProperty(i, 'files', { value: l, configurable: true }); i.dispatchEvent(new Event('change')); };
beforeEach(() => { for (const b of boxes()) b.remove(); vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); useDoor(undefined); });

describe('the picker', () => {
  it('stays in the page until the answer is there, so it cannot be cleared from memory', async () => {
    const p = askFiles({ many: true }); expect(boxes()).toHaveLength(1); await new Promise((r) => setTimeout(r, 30)); expect(boxes()).toHaveLength(1);
    give(boxes()[0], [new File(['a'], 'a.txt')]); expect((await p).map((f) => f.name)).toEqual(['a.txt']); expect(boxes()).toHaveLength(0);
  });
  it('ends when it is called off, and when the next one opens', async () => {
    const a = askFiles(); boxes()[0].dispatchEvent(new Event('cancel')); expect(await a).toEqual([]);
    const b = askFiles(), c = askFiles(); expect(await b).toEqual([]); expect(boxes()).toHaveLength(1); give(boxes()[0], [new File(['c'], 'c')]); expect(await c).toHaveLength(1);
  });
  it('is the only way a file is asked for from code', () => {
    const wrong = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && !f.endsWith('picker.ts') && /createElement\('input'\)[^\n]*type = 'file'/.test(readFileSync(`src/${f}`, 'utf8'))); expect(wrong).toEqual([]);
  });
});

describe('after a pick', () => {
  // What is picked waits for open files, so somebody is signed in here.
  beforeEach(async () => { useDoor({ call: async (op: string) => ({ value: op === 'state' ? { signedIn: true, locked: false, places: [], ready: {}, can: {}, settings: {} } : [] }), on: () => () => {} } as never); state.start(); await vi.waitFor(() => expect(state.open()).toBe(true)); });
  const said = () => document.querySelector('.toast-host')?.textContent ?? '';
  const door = (answers: Record<string, (o: any) => unknown>) => { const asked: [string, any][] = []; useDoor({ call: async (op: string, o: any) => { asked.push([op, o]); const f = answers[op]; try { return { value: f ? await f(o) : {} }; } catch (e) { return { failed: { message: (e as Error).message } }; } }, on: () => () => {} } as never); return asked; };
  it('every file is handed on, with its size, and it says that they come', async () => {
    const asked = door({ clashes: () => [], bring: () => ({ work: 'w1' }) }); choose('root', 'files'); give(boxes()[0], [new File(['abc'], 'a.txt'), new File(['b'], 'b.txt')]);
    await vi.waitFor(() => expect(asked.map(([op]) => op)).toEqual(['clashes', 'bring'])); expect(asked[0][1].sizes).toEqual([3, 1]); expect(asked[1][1].from.files.map((f: any) => f.path)).toEqual(['a.txt', 'b.txt']); expect(said()).toContain('Adding 2 files');
  });
  it('a reason is said when nothing comes of it', async () => {
    door({ clashes: () => [], bring: () => { throw new Error('Sign in first.'); } }); choose('root', 'files'); give(boxes()[0], [new File(['a'], 'a')]); await vi.waitFor(() => expect(said()).toContain('Sign in first.'));
    door({ clashes: () => [], bring: () => ({ count: 0 }) }); choose('root', 'files'); give(boxes()[0], [new File(['a'], '.DS_Store')]); await vi.waitFor(() => expect(said()).toContain('There was nothing in it to add.'));
  });
});

describe('with a finger', () => {
  const touch = (el: Element, type: string, o: object = {}) => el.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 5, clientY: 5, ...o }), { pointerType: 'touch' }));
  const items = ['a', 'b', 'c'].map((id) => ({ id, name: id, kind: 'file' }) as never); let opened: string[] = [];
  startHold();
  beforeEach(() => { vi.useFakeTimers(); opened = []; pick.show([], 'other'); pick.show(items, 'here'); document.querySelector('.f-grid')?.remove(); document.body.insertAdjacentHTML('beforeend', `<div class="f-grid">${['a', 'b', 'c'].map((k) => `<div class="f-tile" data-key="${k}" draggable="true"><button class="f-dots">.</button></div>`).join('')}</div>`); for (const e of document.querySelectorAll<HTMLElement>('.f-tile')) e.addEventListener('click', () => opened.push(e.dataset.key!)); });
  afterEach(() => vi.useRealTimers());
  const el = (k: string) => document.querySelector(`[data-key=${k}]`)!, tap = (k: string) => { touch(el(k), 'pointerdown'); touch(el(k), 'pointerup'); touch(el(k), 'click'); }, hold = (k: string) => { touch(el(k), 'pointerdown'); vi.advanceTimersByTime(600); touch(el(k), 'pointerup'); touch(el(k), 'click'); };
  it('a tap opens, a hold picks, and then a tap adds one or takes it away', () => {
    tap('a'); expect(opened).toEqual(['a']); hold('a'); expect(pick.ids()).toEqual(['a']); tap('b'); tap('c'); expect(pick.ids()).toEqual(['a', 'b', 'c']); tap('b'); expect(pick.ids()).toEqual(['a', 'c']); expect(opened).toEqual(['a']);
  });
  it('moving the finger scrolls, and the menu Android asks for on a long touch does not take its place', () => {
    touch(el('a'), 'pointerdown'); touch(el('a'), 'pointermove', { clientY: 60 }); vi.advanceTimersByTime(600); expect(pick.count()).toBe(0);
    touch(el('b'), 'pointerdown'); const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); el('b').dispatchEvent(e); expect(e.defaultPrevented).toBe(true); vi.advanceTimersByTime(600); expect(pick.ids()).toEqual(['b']);
  });
  it('"Select" begins it without a hold, also with a mouse, and ends with the button', () => {
    pick.begin(); const e = Object.assign(new MouseEvent('pointerdown', { bubbles: true }), { pointerType: 'mouse' }); el('a').dispatchEvent(e); el('a').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); expect(pick.ids()).toEqual(['a']); expect(opened).toEqual([]);
    pick.all(); expect(pick.count()).toBe(3); pick.done(); expect(pick.choosing()).toBe(false); expect(pick.count()).toBe(0);
  });
});

describe('the keyboard of a phone', () => {
  const press = (pointerType: string) => document.body.dispatchEvent(Object.assign(new MouseEvent('pointerdown', { bubbles: true }), { pointerType }));
  it('stays away when a finger opens a menu or a list, and the search bar is there all the same', async () => {
    press('touch'); contextMenu(5, 5, [{ label: 'One', run: () => {} }, { label: 'Two', run: () => {} }]); const menu = document.querySelector('.context-menu')!; expect(menu.querySelector('.search-row input')).toBeTruthy(); expect(document.activeElement).toBe(menu); menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const box = document.createElement('mr-select') as any; box.options = [['a', 'A'], ['b', 'B']]; document.body.append(box); await Promise.resolve(); press('touch'); box.shadowRoot.querySelector('button').click(); const pop = [...document.querySelectorAll('*')].find((e) => e.shadowRoot?.querySelector('.pop'))!; expect(pop.shadowRoot!.querySelector('input')).toBeTruthy(); expect(pop.shadowRoot!.activeElement?.tagName).toBe('UL'); box.remove();
  });
  it('is ready at once with a mouse or a keyboard', () => { press('mouse'); contextMenu(5, 5, [{ label: 'One', run: () => {} }]); expect(document.activeElement?.tagName).toBe('INPUT'); });
});

describe('how the copies stand', () => {
  it('is never called copied before a place has said so', () => {
    const s = state.me(), place = { id: 'p', kind: 'dockerhub', off: false, away: false, bytes: 0, parts: 0 } as never; const as = (sync: object, places = [place]) => { Object.assign(s, { places, sync: { state: 'idle', at: 0, done: 0, total: 0, errors: [], holes: 0, ...sync } }); return state.copyState(); };
    expect(as({}, [])).toBe('none'); expect(as({ told: false, open: 1 })).toBe('check'); expect(as({ told: true, open: 2 })).toBe('open'); expect(as({ told: true, open: 2, state: 'working', total: 3 })).toBe('busy'); expect(as({ told: true, open: 0 })).toBe('done'); expect(as({ told: true, open: 0, state: 'trouble' })).toBe('trouble');
  });
});

describe("the iPhone's own picker", () => {
  it('hands on what was picked at once, before any of it was read', async () => {
    const asked: [string, any][] = [], native: [string, any][] = []; useDoor({ call: async (op: string, o: any) => { asked.push([op, o]); return { value: op === 'clashes' ? [] : { work: 'w' } }; }, on: () => () => {} } as never);
    let items: unknown[] = [{ id: '1', name: 'IMG_1.HEIC', path: [] }, { id: '2', name: 'IMG_1.HEIC', path: [] }]; vi.stubGlobal('Capacitor', { getPlatform: () => 'ios', isPluginAvailable: () => true, nativePromise: async (p: string, what: string, o: any) => { native.push([`${p}.${what}`, o]); return { items }; } });
    choose('root', 'files'); await vi.waitFor(() => expect(asked.map(([op]) => op)).toEqual(['bring'])); expect(native[0][0]).toBe('Pick.pick'); expect(native[0][1].what).toBe('ask'); expect(asked[0][1]).toEqual({ parent: 'root', clash: 'apart', from: { picked: items } }); expect(boxes()).toHaveLength(0);
    items = [{ id: '3', name: 'a.txt', path: [], size: 4 }]; asked.length = 0; choose('root', 'files'); await vi.waitFor(() => expect(asked.map(([op]) => op)).toEqual(['clashes', 'bring'])); expect(asked[0][1]).toEqual({ parent: 'root', names: ['a.txt'], sizes: [4] }); vi.unstubAllGlobals();
  });
});
