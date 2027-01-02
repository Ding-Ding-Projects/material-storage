// Everything the command palette can do: every page, every setting and every action.
import { tp } from './i18n';
import { documentCommands, newDocument, newSheet, newSlides } from './docs/way-in';
import { openInEditor } from './editor';
import { PAGES } from './pages';
import { isIn, isOpen as vaultOpen } from './files/nook';
import { TOOLS } from './views/tools/registry';
import { openAccess } from './a11y';
import { settings } from './settings';
import { t, tf, tr } from './i18n';
import { openEveryTab, closeTab, closeOtherTabs, reopenTab, pinTab, tabKey } from './tabs';
import { ITEMS, SECTIONS, labelOf, sectionTitle, shownHere } from './views/settings-items';
import { parse } from './router';
import { notifications } from './notifications';
import { exportSettings } from './settings-io';
import { download } from './exports';
import { refresh } from './load';
import { resetLayout, openTabSearch, openLayouts } from './dock';

export interface Command { id: string; group: 'pages' | 'settings' | 'actions' | 'files'; label: string; detail?: string; words?: string; run: () => void }

/** The folder on screen, or the top one. */
export const hereFolder = (): string => { const l = parse(location.hash); if (l.name === 'vault' && vaultOpen()) return isIn(l.params[0] ?? '') ? l.params[0] : 'nook'; return ['files', 'folder'].includes(l.name) && l.params[0] ? l.params[0] : 'root'; };
const go = (hash: string) => () => { location.hash = hash; };
const both = (key: string) => `${tr(key, 'en')} ${tr(key, 'yue')}`;

/** Every command the palette lists. */
export function buildCommands(extra: { newTab?: () => void } = {}): Command[] {
  const s = settings.get();
  const here = () => tabKey(parse());
  const action = (id: string, key: string, run: () => void): Command => ({ id: `action:${id}`, group: 'actions', label: t(key), words: both(key), run });
  return [
    ...PAGES.map((p): Command => ({ id: `page:${p.id}`, group: 'pages', label: p.emojiOnly ? `${p.emojiOnly} ${t(p.key)}` : t(p.key), words: both(p.key), run: go(`#/${p.id}`) })),
    ...TOOLS.map((x): Command => ({ id: `tool:${x.id}`, group: 'pages', label: t(x.titleKey), detail: t('nav.tools'), words: `${both(x.titleKey)} ${x.about.join(' ')} ${x.words}`, run: go(`#/tools/${x.id}`) })),
    ...SECTIONS.map((id): Command => ({ id: `section:${id}`, group: 'settings', label: sectionTitle(id), words: both(`settings.section.${id}`), run: go(`#/settings/${id}`) })),
    ...ITEMS.filter(shownHere).map((i): Command => ({ id: `setting:${i.id}`, group: 'settings', label: labelOf(i), detail: sectionTitle(i.section), words: `${both(i.label)} ${i.help ? both(i.help) : ''} ${i.words ?? ''}`, run: go(`#/settings/${i.section}/${i.id}`) })),
    ...ITEMS.filter((i) => i.flip).map((i): Command => {
      const on = i.flip!.get(s);
      return { id: `flip:${i.id}`, group: 'actions', label: tf(on ? 'command.turnOff' : 'command.turnOn', { name: t(i.label) }), words: both(i.label), run: () => i.flip!.set(!i.flip!.get(settings.get())) };
    }),
    ...(['en', 'yue', 'both'] as const).map((v) => action(`language-${v}`, `command.language.${v}`, () => settings.set({ language: v }))),
    action('accessibility', 'a11y.button', openAccess),
    action('motion-editor', 'motion.title', () => { location.hash = '#/settings/motion'; }),
    action('theme-dark', 'command.theme.dark', () => settings.set({ theme: 'dark' })),
    action('theme-light', 'command.theme.light', () => settings.set({ theme: 'light' })),
    action('theme-system', 'command.theme.system', () => settings.set({ theme: 'system' })),
    action('look', 'command.look', () => settings.set({ look: settings.get().look === 'plain' ? 'modern' : 'plain' })),
    ...(extra.newTab ? [action('new-tab', 'tabs.new', extra.newTab)] : []),
    action('every-tab', 'action.openEveryTab', openEveryTab),
    action('close-tab', 'tabs.close', () => closeTab(here())),
    action('close-others', 'tabs.closeOthers', () => closeOtherTabs(here())),
    action('reopen-tab', 'tabs.reopen', reopenTab),
    action('pin-tab', 'command.pin', () => pinTab(here())),
    action('open-editor', 'command.editor.open', () => void openInEditor('')),
    action('layout-reset', 'command.layout.reset', resetLayout),
    action('layout-find', 'command.layout.find', openTabSearch),
    action('layout-save', 'command.layout.save', openLayouts),
    ...([['add-files', 'files.do.add', 'files'], ['add-folder', 'files.do.addFolder', 'folder']] as const).map(([id, key, what]) => action(id, key, () => void import('./files/actions').then((m) => m.choose(hereFolder(), what)))),
    action('new-folder', 'files.do.newFolder', () => void import('./files/actions').then((m) => m.newFolder(hereFolder()))),
    { id: 'action:new-document', group: 'actions', label: tp('New document', '新文件'), words: 'new document docx 新文件', run: () => void newDocument(hereFolder()) },
    { id: 'action:new-sheet', group: 'actions', label: tp('New sheet', '新試算表'), words: 'new sheet spreadsheet workbook xlsx 新試算表', run: () => void newSheet(hereFolder()) },
    { id: 'action:new-slides', group: 'actions', label: tp('New slides', '新簡報'), words: 'new slides presentation pptx 新簡報 投影片', run: () => void newSlides(hereFolder()) },
    ...documentCommands().map((c): Command => ({ id: `action:doc-${c.id}`, group: 'actions', label: c.label, words: c.label, run: c.run })),
    action('send-now', 'files.do.send', () => void import('./files/state').then((m) => m.act('sync'))),
    action('lock-now', 'files.do.lock', () => void import('./files/face').then((m) => m.lockNow())),
    action('mark-read', 'notices.markAll', () => notifications.markAllRead()),
    action('export-settings', 'set.export', () => download('material-storage-settings.json', exportSettings(), 'application/json')),
    action('import-settings', 'set.import', go('#/settings/data/backup')),
    action('reload-data', 'set.api.reload', () => refresh()),
    action('reload-page', 'command.reload', () => location.reload()),
  ];
}

export function remember(id: string): void {
  settings.set({ recentCommands: [id, ...settings.get().recentCommands.filter((x) => x !== id)].slice(0, 8) });
}

/** With nothing typed, the recently used commands come first, newest first. */
export function withRecents(list: Command[], recent: string[]): { command: Command; recent: boolean }[] {
  const first = recent.map((id) => list.find((c) => c.id === id)).filter((c): c is Command => !!c);
  return [...first.map((command) => ({ command, recent: true })), ...list.filter((c) => !first.includes(c)).map((command) => ({ command, recent: false }))];
}
