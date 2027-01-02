import { afterEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contextMenu } from '../src/ui';
import { barItems, editItems } from '../src/edit-menu';
import { settings } from '../src/settings';

const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (['vendor', 'app-ui'].includes(e.name) ? [] : files(join(d, e.name))) : /\.(ts|mjs|cjs|js)$/.test(e.name) ? [join(d, e.name)] : []));
const ui = join(__dirname, '../src'), desktop = join(__dirname, '../../desktop/src'), read = (f: string) => readFileSync(f, 'utf8');
afterEach(() => { document.dispatchEvent(new Event('pointerdown')); document.body.replaceChildren(); settings.set({ look: 'modern' }); });

describe('every menu has the search and pattern bar', () => {
  it('no part of the app draws a menu of its own', () => {
    // One place draws the menus of the page, one those of the small windows. The clock tray is drawn by the system.
    const holds = (rx: RegExp, all: string[]) => all.filter((f) => rx.test(read(f))).map((f) => f.replace(/\\/g, '/').split('/src/')[1]).sort();
    const all = [...files(ui), ...files(desktop)];
    expect(holds(/<\w+[^>]*\brole="menu"/, all)).toEqual(['handoff/menu.js', 'ui.ts']);
    expect(holds(/\.popup\(|Menu\.setApplicationMenu\((?!null)/, all)).toEqual([]);
    expect(all.filter((f) => /Menu\.buildFromTemplate/.test(read(f))).flatMap((f) => read(f).split('\n').filter((l) => l.includes('Menu.buildFromTemplate'))).every((l) => l.includes('tray.setContextMenu('))).toBe(true);
    // A right-click or a "more" button that is answered anywhere leads to that one menu.
    const bad: string[] = [];
    // Slides shown to an audience have no menu: a right-click does nothing there.
    for (const f of files(ui).filter((x) => !x.replace(/\\/g, '/').endsWith('/docs/deck/show.ts'))) { const s = read(f); if (/@contextmenu|addEventListener\('contextmenu'|aria-haspopup="menu"/.test(s) && !/contextMenu\(|rowMenu\(|\bmenu\(|w\.menu|onmenu/i.test(s) && !/[\\/]hold\.ts$/.test(f)) bad.push(f); } // hold.ts only keeps a long touch from opening one
    expect(bad).toEqual([]);
    // Every window of the app gets the menus of its text fields.
    for (const f of files(desktop)) if (/new BrowserWindow\(/.test(read(f))) expect(read(f), f).toContain('giveMenus(win');
  });
  for (const look of ['modern', 'plain'] as const) it(`filters by text and by pattern, from the keyboard alone (${look})`, async () => {
    settings.set({ look }); const ran = vi.fn();
    contextMenu(5, 5, [{ label: 'Open the folder', run: () => ran('open') }, { label: 'Copy the name', run: () => ran('copy') }, { label: 'Close', run: () => ran('close') }]);
    const menu = document.querySelector<HTMLElement>('.context-menu')!, field = menu.querySelector<HTMLInputElement>('.search-row input')!, rx = menu.querySelector<HTMLElement>('.rx[aria-pressed]')!, shown = () => [...menu.querySelectorAll('[role=menuitem] span')].map((x) => x.textContent), key = (k: string, on: Element = document.activeElement!) => on.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    const type = (v: string) => { field.value = v; field.dispatchEvent(new Event('input', { bubbles: true })); };
    expect(document.activeElement).toBe(field); type('co'); expect(shown()).toEqual(['Copy the name']); type('zzz'); expect(shown()).toEqual([]); expect(menu.textContent).toContain('No entry matches');
    type('cl'); key('Escape', field); expect(field.value).toBe(''); expect(shown()).toHaveLength(3);
    rx.click(); type('('); expect(menu.querySelector('.regex-error')!.textContent).toMatch(/Pattern error/); expect(menu.textContent).not.toContain('No entry matches');
    rx.click(); type('open'); key('ArrowDown', field); expect((document.activeElement as HTMLElement).textContent).toContain('Open the folder'); key('ArrowUp'); expect(document.activeElement).toBe(field);
    key('Enter', field); expect(ran.mock.calls).toEqual([['open']]); expect(document.querySelector('.context-menu')).toBeNull();
  });
  it('folds groups into one line each, opens one at a time, and a search still finds what is inside', () => {
    const ran = vi.fn(), g = (group: string, label: string) => ({ group, label, run: () => ran(label) });
    contextMenu(5, 5, [{ label: 'Open', run: () => ran('open') }, g('Move', 'Left'), g('Move', 'Right'), g('Size', 'Wider'), g('Size', 'Taller'), g('Alone', 'Only one')]);
    const menu = document.querySelector<HTMLElement>('.context-menu')!, shown = () => [...menu.querySelectorAll('[role=menuitem] > span')].map((x) => x.textContent), at = (t: string) => [...menu.querySelectorAll<HTMLElement>('[role=menuitem]')].find((b) => b.querySelector('span')!.textContent === t)!, key = (k: string) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    expect(shown()).toEqual(['Open', 'Move', 'Size', 'Only one']); at('Move').click(); expect(shown()).toEqual(['Open', 'Move', 'Left', 'Right', 'Size', 'Only one']); expect(at('Move').getAttribute('aria-expanded')).toBe('true');
    at('Size').focus(); key('ArrowRight'); expect(shown()).toEqual(['Open', 'Move', 'Size', 'Wider', 'Taller', 'Only one']); at('Taller').focus(); key('ArrowLeft'); expect(shown()).toEqual(['Open', 'Move', 'Size', 'Only one']); expect(document.activeElement).toBe(at('Size'));
    const field = menu.querySelector<HTMLInputElement>('.search-row input')!; field.value = 'tall'; field.dispatchEvent(new Event('input', { bubbles: true })); expect(shown()).toEqual(['Taller']); at('Taller').click(); expect(ran.mock.calls).toEqual([['Taller']]);
  });
  it('a text field has its usual actions, spelling first, and keeps a password to itself', () => {
    const act = vi.fn(async () => {}), l = editItems({ x: 0, y: 0, editable: true, word: 'teh', words: ['the', 'tea'], can: { undo: false, paste: true } }, act);
    expect(l.slice(0, 3).map((i) => i.label)).toEqual(['the', 'tea', 'Add "teh" to the dictionary']); expect(l.map((i) => i.label)).toEqual(expect.arrayContaining(['Undo', 'Redo', 'Cut', 'Copy', 'Paste', 'Delete', 'Select all']));
    l[1].run(); l.find((i) => i.label === 'Paste')!.run(); expect(act.mock.calls).toEqual([['spell', 'tea'], ['paste']]); expect(l.find((i) => i.label === 'Undo')!.disabled).toBeTruthy();
    expect(editItems({ x: 0, y: 0, editable: true, secret: true, can: { copy: false } }, act).find((i) => i.label === 'Copy')!.disabled).toMatch(/not copied/);
    expect(editItems({ x: 0, y: 0, link: 'https://a.b/', can: {} }, act).map((i) => i.label)).toEqual(['Copy the link', 'Copy', 'Select all']);
    expect(barItems({ x: 0, y: 0, bar: true, large: true }, { minimize() {}, maximize() {}, close() {} }).map((i) => i.label)).toEqual(['Minimise', 'Back to its size', 'Close']);
  });
});
