// Who has the keyboard after the address changed: one rule, whatever order the press, the focus, a menu and the address come in.
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { html } from 'lit';
import { inside } from './inside';
import { startShell } from '../src/shell';
import { place } from '../src/dock';
import { openModal } from '../src/modal';
import { settings } from '../src/settings';
import { contextMenu } from '../src/ui';

const wait = (ms = 60) => new Promise((ok) => setTimeout(ok, ms));
const pane = (route: string) => document.querySelector<HTMLElement>(`.dock-page[data-route="${route}"]`)!;
const menu = () => document.querySelector<HTMLElement>('.context-menu');
const open = () => contextMenu(20, 20, [{ label: 'Bold', run: () => {} }]);
const fire = (at: Element, type: string, more: EventInit = {}) => at.dispatchEvent(new Event(type, { bubbles: true, composed: true, ...more }));
const key = (k: string) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, composed: true }));
/** Every order of some steps in which the ones of `fixed` keep theirs. */
const orders = (all: string[], fixed: string[] = []): string[][] => (all.length < 2 ? [all] : all.flatMap((x, i) => orders(all.filter((_, j) => j !== i)).map((l) => [x, ...l]))).filter((l) => fixed.every((x, i) => !i || l.indexOf(fixed[i - 1]) < l.indexOf(x)));

describe('the keyboard after the address changed', () => {
  let page: HTMLElement, words: HTMLElement, other: HTMLElement;
  beforeAll(async () => {
    await inside(); settings.set({ openTabs: ['home', 'help', 'search'], pinnedTabs: [], closedTabs: [] });
    const root = document.createElement('div'); root.id = 'app'; document.body.append(root); location.hash = '#/home'; startShell(root); await wait();
    place('help', 'right'); await wait();
  });
  // Written in the panel in front, with another one beside it that is pressed next.
  const written = (into: HTMLElement) => { const e = document.createElement('div'); e.setAttribute('contenteditable', 'true'); e.tabIndex = 0; e.className = 'written'; e.textContent = 'Some words'; into.append(e); return e; };
  beforeEach(async () => {
    location.hash = '#/home'; await wait();
    other = written(pane('home')); other.focus();
    page = pane('help'); words = written(page);
  });
  afterEach(() => { key('Escape'); menu()?.remove(); document.querySelectorAll('.written').forEach((e) => e.remove()); });
  /** Steps with a turn of the page between them, or all in one go: a browser does both. */
  const run = async (steps: string[], does: Record<string, () => void>, slow: boolean) => { for (const s of steps) { does[s](); if (slow) await wait(25); } await wait(); };
  const arrives = () => { location.hash = '#/help'; };

  for (const slow of [false, true]) {
    const pace = slow ? ', slowly' : ', at once';
    for (const how of ['a left click', 'a tap with a finger', 'a click in a field such as Find'])
      for (const steps of orders(['press', 'focus', 'address'], ['press', 'focus'])) it(`${how}: ${steps.join(', ')}${pace}`, async () => {
        const at = how.includes('field') ? page.appendChild(document.createElement('input')) : words; at.classList.add('written');
        await run(steps, { press: () => fire(at, 'pointerdown'), focus: () => at.focus(), address: arrives }, slow);
        expect(document.activeElement).toBe(at);
      });
    for (const steps of orders(['press', 'focus', 'address', 'menu'], ['press', 'focus', 'menu'])) it(`a right click: ${steps.join(', ')}${pace}`, async () => {
      await run(steps, { press: () => fire(words, 'pointerdown'), focus: () => words.focus(), address: arrives, menu: () => { fire(words, 'contextmenu'); open(); } }, slow);
      expect(menu()?.contains(document.activeElement), 'the menu stays, with the keyboard').toBe(true);
      key('Escape'); expect(menu()).toBeNull(); expect(document.activeElement).toBe(words);
    });
    for (const steps of orders(['press', 'address', 'menu'], ['press', 'menu'])) it(`a finger held, which opens the menu before the page has the focus: ${steps.join(', ')}${pace}`, async () => {
      await run(steps, { press: () => fire(words, 'pointerdown'), address: arrives, menu: () => { fire(words, 'contextmenu'); open(); } }, slow);
      expect(menu()?.contains(document.activeElement)).toBe(true);
      key('Escape'); expect(document.activeElement).toBe(words);
    });
    for (const steps of orders(['focus', 'address', 'menu'], ['focus', 'menu'])) it(`the menu key: ${steps.join(', ')}${pace}`, async () => {
      await run(steps, { focus: () => words.focus(), address: arrives, menu: () => { key('ContextMenu'); open(); } }, slow);
      expect(menu()?.contains(document.activeElement)).toBe(true);
      key('Escape'); expect(document.activeElement).toBe(words);
    });
    for (const steps of orders(['press', 'address', 'dialog'], ['press', 'dialog'])) it(`a dialog: ${steps.join(', ')}${pace}`, async () => {
      let m: ReturnType<typeof openModal> | undefined;
      await run(steps, { press: () => { fire(words, 'pointerdown'); words.focus(); }, address: arrives, dialog: () => { m = openModal(() => html`<input autofocus>`, { label: 'A question' }); } }, slow);
      expect(document.activeElement?.matches('[aria-modal="true"] input')).toBe(true);
      m!.close(); expect(document.activeElement).toBe(words);
    });
    for (const steps of orders(['focus', 'address', 'menu'], ['focus', 'menu'])) it(`the search field at the top, and its menu: ${steps.join(', ')}${pace}`, async () => {
      const find = document.getElementById('find') ?? document.body.appendChild(Object.assign(document.createElement('input'), { id: 'find' }));
      await run(steps.filter((s) => s !== 'menu'), { focus: () => find.focus(), address: () => { location.hash = '#/search'; } }, slow);
      expect(document.activeElement).toBe(find);
      location.hash = '#/home'; await wait();
      await run(steps, { focus: () => { fire(find, 'pointerdown'); find.focus(); }, address: () => { location.hash = '#/search'; }, menu: open }, slow);
      expect(menu()?.contains(document.activeElement)).toBe(true);
      key('Escape'); expect(document.activeElement).toBe(find);
    });
  }

  it('goes to the new page when the one a menu was opened on is left, and the menu goes', async () => {
    fire(other, 'pointerdown'); open(); expect(menu()).not.toBeNull();
    location.hash = '#/help'; await wait();
    expect(menu()).toBeNull(); expect(document.activeElement?.id).toBe('content');
  });
  it('and when another page comes into the same panel', async () => {
    words.focus(); arrives(); await wait(); fire(words, 'pointerdown'); open();
    location.hash = '#/search'; await wait();
    expect(menu()).toBeNull(); expect(document.activeElement?.id).toBe('content');
  });
  it('goes to the page in front when a dialog closes that was opened on a page which is gone', async () => {
    const m = openModal(() => html`<input autofocus>`, { label: 'A question' });
    arrives(); await wait(); expect(document.activeElement?.matches('[aria-modal="true"] input')).toBe(true);
    other.remove(); m.close(); expect(document.activeElement?.id).toBe('content');
  });
  it('stays with a menu of the row of tabs over a panel that comes to the front', async () => {
    const tab = page.closest('.dv-groupview')?.querySelector('.mr-tab') ?? null; expect(tab).not.toBeNull();
    fire(tab!, 'pointerdown'); open(); arrives(); await wait();
    expect(menu()?.contains(document.activeElement)).toBe(true);
  });
});
