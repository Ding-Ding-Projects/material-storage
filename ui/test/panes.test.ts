// Going from one panel to another that stands beside it must not take the keyboard from where the person pressed.
import { beforeAll, describe, expect, it } from 'vitest';
import { inside } from './inside';
import { startShell } from '../src/shell';
import { place } from '../src/dock';
import { settings } from '../src/settings';

const wait = (ms = 60) => new Promise((ok) => setTimeout(ok, ms));
const pane = (root: HTMLElement, route: string) => root.querySelector<HTMLElement>(`.dock-page[data-route="${route}"]`)!;

describe('two panels side by side', () => {
  let root: HTMLElement;
  beforeAll(async () => {
    await inside(); settings.set({ openTabs: ['home', 'help'], pinnedTabs: [], closedTabs: [] });
    root = document.createElement('div'); document.body.append(root); location.hash = '#/home'; startShell(root); await wait();
    place('help', 'right'); await wait(); location.hash = '#/home'; await wait();
  });
  it('keeps the keyboard and the place in a panel that was pressed in, every time', async () => {
    expect([!!pane(root, 'home'), !!pane(root, 'help')]).toEqual([true, true]);
    for (const route of ['help', 'home', 'help', 'home']) {
      const field = pane(root, route).appendChild(document.createElement('input')); pane(root, route).scrollTop = 40;
      field.focus(); location.hash = `#/${route}`; await wait();
      expect([document.activeElement === field, pane(root, route).scrollTop], route).toEqual([true, 40]); field.remove();
    }
  });
  it('still goes to the new page for a link inside one panel, and for another tab chosen from outside', async () => {
    pane(root, 'home').focus(); location.hash = '#/help'; await wait();
    expect(document.activeElement?.id).toBe('content');
    const link = pane(root, 'help'); link.focus(); location.hash = '#/settings'; await wait(); expect(document.activeElement?.id).toBe('content');
  });
});
