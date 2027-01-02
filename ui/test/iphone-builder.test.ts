// The button for the builder stands on every search bar that the iPhone draws, and the page before the files is never empty for long.
// @vitest-environment jsdom
import { render } from 'lit';
import { afterEach, expect, it, vi } from 'vitest';
import { asking, LONG, SOON, standing, startPage, startsAt } from '../src/files/starting';
import { pack } from '../src/ios/describe';
import { menuBuild, menu, regexHelp, sifted } from '../src/ios/menus';
import { toSearch } from '../src/ios/files';
import { newSearch } from '../src/regex/search-box';
import { closeModals } from '../src/modal';
import { settings } from '../src/settings';

const said: any[] = []; (globalThis as any).Capacitor = { PluginHeaders: [{ name: 'Look' }], nativePromise: async (_p: string, _w: string, o: any) => { said.push(o.json ? { ...o, it: JSON.parse(o.json) } : o); return {}; } };
settings.set({ language: 'en' } as any);
afterEach(() => { closeModals(); said.length = 0; });
const field = () => document.querySelector('.build-sheet .search-row > *') as HTMLInputElement, wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const type = (t: string) => { const f = field(); f.value = t; f.dispatchEvent(new Event('input', { bubbles: true })); };

it('has the button on pages, menus and sheets', () => {
  const p = pack({ id: 'x', title: 'X', search: toSearch(), parts: [] }); expect(JSON.parse(p.json).search.build).toBe('Regex builder'); expect(p.does.has('\n@build\n')).toBe(true);
  menu([{ label: 'One', run() {} }]); expect(said.at(-1).it.search).toMatchObject({ build: 'Regex builder', flags: 'i' });
  const s = sifted('x', newSearch(), 'Find', [{ id: 'a', style: 'lines', items: [{ id: '1', title: 'One' }] }]); expect(s.search!.build).toBe('Regex builder'); expect(s.search!.onBuild).toBeTypeOf('function');
});
it('brings a menu back with the pattern that was made', async () => {
  let ran = 0; menu([{ label: 'Rename', run() { ran++; } }, { label: 'Move', run() {} }]); const id = said.at(-1).it.id; menuBuild(id, 're', false);
  expect(document.querySelector('.build-sheet .regex-builder')).toBeTruthy(); type('^re'); closeModals(); await wait(360);
  const m = said.filter((x) => x.what === 'menu').at(-1).it; expect(m.id).not.toBe(id); expect(m.search).toMatchObject({ text: '^re', regex: true }); expect(m.items).toHaveLength(2); expect(ran).toBe(0);
});
it('leaves the search as it was when nothing was made', () => {
  const s = newSearch(); s.text = 'lake'; regexHelp(s, () => {}); expect(s.regex).toBe(true); closeModals(); expect(s).toMatchObject({ text: 'lake', regex: false, builderOpen: false });
});
it('says what it waits for when the start takes long, and offers to try again', () => {
  const at = Date.now(), host = document.createElement('div'), draw = (t: number) => { render(startPage(at + t), host); return host.textContent!.replace(/\s+/g, ' ').trim(); };
  (globalThis as any).Capacitor.isNativePlatform = () => true; (globalThis as any).Capacitor.getPlatform = () => 'ios';
  expect(draw(0)).toBe(''); expect(draw(SOON + 50)).toBe('Opening your files'); startsAt('files'); const done = asking('keep.read');
  const t = draw(LONG + 50); expect(t).toMatch(/This takes too long/); expect(t).toMatch(/Try again/); expect(t).toMatch(/Do not delete the app/); expect(t).toMatch(/files, 1\d s; keep\.read/); done(); expect(standing()).not.toMatch(/keep/);
});
