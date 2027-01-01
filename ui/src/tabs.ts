// Browser-style tabs: which are open, pinned and recently closed. dock.ts shows them.
// The state functions are pure so they can be tested; pinned tabs always sit first.
import { nothing, TemplateResult } from 'lit';
import { shortcut } from './records/shortcuts';
import { withoutPages } from './workspace-prefs';
import { settings } from './settings';
import { t, tf, tp } from './i18n';
import { icon, plain } from './c';
import { toast, MenuItem } from './ui';
import { PAGES } from './pages';
import { drafts } from './drafts';
import { html } from './words';

export interface TabState { openTabs: string[]; pinnedTabs: string[]; closedTabs: string[] }

export function normalise(s: TabState): TabState {
  const open = [...new Set(s.openTabs)];
  const pinned = open.filter((k) => s.pinnedTabs.includes(k));
  return { openTabs: [...pinned, ...open.filter((k) => !pinned.includes(k))], pinnedTabs: pinned, closedTabs: s.closedTabs.filter((k) => !open.includes(k)) };
}

/** Closes tabs, remembering them in order for reopening. Pinned tabs stay. */
export function closeKeys(s: TabState, keys: string[]): TabState {
  const gone = keys.filter((k) => s.openTabs.includes(k) && !s.pinnedTabs.includes(k));
  return normalise({ openTabs: s.openTabs.filter((k) => !gone.includes(k)), pinnedTabs: s.pinnedTabs, closedTabs: [...s.closedTabs.filter((k) => !gone.includes(k)), ...gone] });
}

export const closeOthers = (s: TabState, keep: string): TabState => closeKeys(s, s.openTabs.filter((k) => k !== keep));

export function reopenLast(s: TabState): { state: TabState; key?: string } {
  const key = s.closedTabs[s.closedTabs.length - 1];
  if (!key) return { state: s };
  return { key, state: normalise({ ...s, openTabs: [...s.openTabs, key], closedTabs: s.closedTabs.slice(0, -1) }) };
}

export function togglePin(s: TabState, key: string): TabState {
  const pinnedTabs = s.pinnedTabs.includes(key) ? s.pinnedTabs.filter((k) => k !== key) : [...s.pinnedTabs, key];
  return normalise({ ...s, pinnedTabs });
}

/** Moves a tab to where another one is. A tab cannot leave its pinned or unpinned group. */
export function moveTo(s: TabState, key: string, target: string): TabState {
  const from = s.openTabs.indexOf(key);
  const to = s.openTabs.indexOf(target);
  if (from < 0 || to < 0 || from === to || s.pinnedTabs.includes(key) !== s.pinnedTabs.includes(target)) return s;
  const openTabs = [...s.openTabs];
  openTabs.splice(from, 1);
  openTabs.splice(to, 0, key);
  return { ...s, openTabs };
}

export function moveBy(s: TabState, key: string, delta: -1 | 1): TabState {
  const target = s.openTabs[s.openTabs.indexOf(key) + delta];
  return target ? moveTo(s, key, target) : s;
}

/** The name of a folder, asked from the part that knows the files. */
let nameOf: (id: string) => string | undefined = () => undefined;
export const nameFolders = (f: typeof nameOf): void => { nameOf = f; };
let documentName: (id: string) => string | undefined = () => undefined;
export const nameDocuments = (f: typeof documentName): void => { documentName = f; };
/** Asked before a tab closes. Giving false keeps it open, and the asker closes it later if it should. */
let mayClose: (key: string) => boolean = () => true;
export const guardTabs = (f: typeof mayClose): void => { mayClose = f; };
const renames = new Set<(from: string, to: string) => void>();
/** Told when a tab takes another address, before the tabs are drawn again. Gives back how to stop listening. */
export const onRename = (f: (from: string, to: string) => void): (() => void) => { renames.add(f); return () => renames.delete(f); };
/**
 * The same tab, now showing something under another address. Nobody went anywhere, so the address is put in without a
 * change of page being announced: that would take the focus and scroll to the top in the middle of writing.
 */
export function renameTab(from: string, to: string): void {
  const s = state(), w = settings.get().workspace, swap = (l: string[]) => l.map((k) => (k === from ? to : k));
  if (current() === from) history.replaceState(history.state, '', tabHref(to));
  for (const f of renames) f(from, to);
  settings.set({ ...normalise({ openTabs: swap(s.openTabs), pinnedTabs: swap(s.pinnedTabs), closedTabs: s.closedTabs }), workspace: { ...w, locked: swap(w.locked) } });
}
/** The sign a tab folds into while it is not in front. */
export const tabIcon = (key: string): string => (key.startsWith('folder/') ? 'folder' : key.startsWith('doc/') ? 'description' : PAGES.find((p) => p.id === key)?.icon ?? 'tab');

/** A folder opened in a tab of its own keeps that tab; every other page has one. */
export function tabKey(l: { name: string; params: string[] }): string {
  if (l.name === 'folder' && l.params[0]) return `folder/${l.params[0]}`;
  if (l.name === 'doc' && l.params[0]) return `doc/${l.params[0]}`;
  // An address that names no page shows "not found" in the Home tab rather than making a tab of it.
  return PAGES.some((p) => p.id === l.name) ? l.name : 'home';
}
export const tabHref = (key: string): string => `#/${key}`;
export function tabTitle(key: string): string {
  if (key.startsWith('folder/')) return nameOf(key.slice(7)) ?? t('nav.files');
  if (key.startsWith('doc/')) return documentName(key.slice(4)) ?? tp('Document', '文件');
  const p = PAGES.find((x) => x.id === key);
  return p ? (p.emojiOnly ?? t(p.key)) : key;
}

const current = () => tabKey({ name: location.hash.replace(/^#\/?/, '').split('/')[0] || 'home', params: location.hash.replace(/^#\/?/, '').split('/').slice(1).map(decodeURIComponent) });
const state = (): TabState => { const s = settings.get(); return { openTabs: s.openTabs, pinnedTabs: s.pinnedTabs, closedTabs: s.closedTabs }; };
const apply = (next: TabState) => settings.set(next);

/** Opens every page tab on first run; on update, only pages the strip has never offered. */
export function initTabs(): void {
  const s = settings.get();
  const all = PAGES.map((p) => p.id);
  const fresh = all.filter((id) => !s.everOffered.includes(id) && !s.closedTabs.includes(id));
  settings.set({ ...normalise({ ...state(), openTabs: [...s.openTabs, ...fresh] }), everOffered: [...new Set([...s.everOffered, ...all])] });
}

export function ensureTab(key: string): void {
  const s = state();
  if (!s.openTabs.includes(key)) apply(normalise({ ...s, openTabs: [...s.openTabs, key], closedTabs: s.closedTabs.filter((k) => k !== key) }));
}

/** After tabs close, move away if the page on screen was one of them. */
function leaveIfClosed(before: string[]): void {
  const now = current();
  const open = settings.get().openTabs;
  if (before.includes(now) && !open.includes(now)) {
    const next = open[Math.max(0, Math.min(before.indexOf(now), open.length) - 1)] ?? 'home';
    location.hash = tabHref(next);
  }
}

export function closeTab(key: string): void {
  const s = state();
  if (s.pinnedTabs.includes(key)) { toast(t('tabs.pinned.keep')); return; }
  if (settings.get().workspace.locked.includes(key)) { toast(t('dock.locked')); return; }
  if (!mayClose(key)) return;
  apply(closeKeys(s, [key]));
  leaveIfClosed(s.openTabs);
  toast(drafts.has(key) ? t('draft.kept') : tf('tabs.closed', { name: tabTitle(key) }), { action: t('tabs.reopen'), onAction: reopenTab });
}

/** Takes tabs out of every list, also the one of closed tabs, without a word. */
/** Takes pages out of the tabs, and out of every arrangement of them that was kept. */
export function dropTabs(which: (key: string) => boolean): void {
  const s = state(), w = settings.get().workspace, left = (l: string[]) => l.filter((k) => !which(k)), clean = (l: object | null) => l && withoutPages(l, which);
  const saved = w.saved.flatMap((x) => { const layout = clean(x.layout); return layout === x.layout ? [x] : layout ? [{ ...x, layout }] : []; }), layout = clean(w.layout), kept = layout !== w.layout || saved.some((x, i) => x !== w.saved[i]) || saved.length !== w.saved.length;
  if (!kept && ![...s.openTabs, ...s.closedTabs].some(which)) return;
  settings.set({ ...normalise({ openTabs: left(s.openTabs), pinnedTabs: left(s.pinnedTabs), closedTabs: left(s.closedTabs) }), workspace: { ...w, layout, saved, locked: left(w.locked) } });
}

export function closeOtherTabs(key: string): void {
  const before = state().openTabs;
  const lockedTabs = settings.get().workspace.locked;
  const pinned = state().pinnedTabs;
  apply(closeKeys(state(), before.filter((k) => k !== key && !lockedTabs.includes(k) && !pinned.includes(k) && mayClose(k))));
  leaveIfClosed(before);
}

export function reopenTab(): void {
  const r = reopenLast(state());
  if (!r.key) { toast(t('tabs.nothingClosed')); return; }
  apply(r.state);
  location.hash = tabHref(r.key);
}

export const pinTab = (key: string): void => apply(togglePin(state(), key));

export function openEveryTab(): void {
  const s = state();
  apply(normalise({ ...s, openTabs: [...s.openTabs, ...PAGES.map((p) => p.id)], closedTabs: [] }));
}

export function tabMenu(key: string, beside?: (d: -1 | 1) => string | undefined): MenuItem[] {
  const s = state();
  const pinned = s.pinnedTabs.includes(key);
  const at = s.openTabs.indexOf(key);
  const moved = (from: TabState, d: -1 | 1) => (!beside ? moveBy(from, key, d) : beside(d) ? moveTo(from, key, beside(d)!) : from);
  const cannotMove = (d: -1 | 1) => (moved(s, d) === s ? t('tabs.edge') : undefined);
  return [
    { label: pinned ? t('tabs.unpin') : t('tabs.pin'), icon: pinned ? 'keep_off' : 'keep', run: () => pinTab(key) },
    { label: t('tabs.close'), icon: 'close', shortcut: shortcut('closeTab'), run: () => closeTab(key), disabled: pinned ? t('tabs.pinned.keep') : at < 0 ? t('tabs.edge') : undefined },
    { label: t('tabs.closeOthers'), icon: 'tab_close', run: () => closeOtherTabs(key), disabled: closeKeys(s, s.openTabs.filter((k) => k !== key && !settings.get().workspace.locked.includes(k))).openTabs.length === s.openTabs.length ? t('tabs.noOthers') : undefined },
    { label: t('tabs.reopen'), icon: 'restore_page', shortcut: shortcut('reopenTab'), run: reopenTab, disabled: s.closedTabs.length ? undefined : t('tabs.nothingClosed') },
    { label: t('tabs.moveLeft'), group: t('dock.gMove'), groupIcon: 'open_with', icon: 'arrow_back', shortcut: 'Alt+Shift+Left', run: () => apply(moved(state(), -1)), disabled: cannotMove(-1) },
    { label: t('tabs.moveRight'), group: t('dock.gMove'), icon: 'arrow_forward', shortcut: 'Alt+Shift+Right', run: () => apply(moved(state(), 1)), disabled: cannotMove(1) },
    { label: t('action.openEveryTab'), group: t('dock.gTabs'), groupIcon: 'tab', icon: 'tab_group', run: openEveryTab },
  ];
}
