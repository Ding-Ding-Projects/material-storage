// The iPhone draws its own pages and menus. Nothing that the app can do may be missing there.
import { beforeEach, expect, it, vi } from 'vitest';
const sent: { what: string; o: any }[] = [];
vi.mock('../src/ios/native', async (real) => ({ ...(await real<typeof import('../src/ios/native')>()), say: (what: string, o: any = {}) => { sent.push({ what, o: o.json ? JSON.parse(o.json) : o }); } }));
import { moreScreen } from '../src/ios/more';
import { settingsScreen } from '../src/ios/settings';
import { fileMenu, holdMenu } from '../src/ios/menus';
import { BOTTOM_BAR, nameVault, PAGES } from '../src/pages';
import { SECTIONS, sectionTitle } from '../src/views/settings-items';
import { menuFor } from '../src/files/actions';
import { settings } from '../src/settings';
import { t } from '../src/i18n';

beforeEach(() => { sent.length = 0; settings.set({ language: 'en' } as any); });
const lines = (p: { parts: any[] }) => p.parts.filter(Boolean).flatMap((x) => x.items.filter(Boolean));
const file = (o = {}): any => ({ id: 'a', kind: 'file', name: 'Lake.jpg', parent: 'root', trash: false, star: false, color: '', note: '', tags: [], size: 5, mtime: 1, versions: 1, ...o });

it('has every page of the app in the bar or behind More', () => {
  for (const vault of [false, true]) { nameVault(vault); const ids = lines(moreScreen()).map((x) => x.id); for (const p of PAGES) if (!BOTTOM_BAR.includes(p.id) && p.id !== 'drives') expect(ids.includes(p.id) || (p.id === 'confusion' && ids.includes('duck')), p.id).toBe(true); }
  nameVault(false);
});
it('has every part of the settings on the first page of them and behind More', () => {
  for (const l of [lines(settingsScreen()), lines(moreScreen())]) { const all = l.map((x) => x.title); for (const s of SECTIONS) expect(all).toContain(sectionTitle(s)); expect(all).toContain(t('motion.title')); }
});
it.each([['a file', file(), 'files'], ['a file in the bin', file({ trash: true }), 'bin'], ['a folder', file({ kind: 'folder', name: 'Holidays', count: 2 }), 'files'], ['a file in a list', file(), 'list']] as const)('offers everything for %s, by the dots and by holding', (_n, x, where) => {
  const want = menuFor([x], where).map((m) => m.icon).sort(); expect(want.length).toBeGreaterThan(where === 'bin' ? 1 : 8);
  fileMenu(x, where); holdMenu(x, where);
  const sheet = sent.find((s) => s.what === 'sheet')!.o.sections.flatMap((s: any) => s.items.map((i: any) => i.icon)).sort(); expect(sheet).toEqual(want);
  const menu = sent.find((s) => s.what === 'menu')!.o; expect(menu.items.map((i: any) => i.icon).sort()).toEqual([...want, 'checklist'].sort());
  expect(menu.search.hint).toBeTruthy(); expect(sent.find((s) => s.what === 'sheet')!.o.search.hint).toBeTruthy();
});
