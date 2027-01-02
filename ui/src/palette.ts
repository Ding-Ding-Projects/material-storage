// Ctrl+Shift+F: one search over pages, settings, repositories and actions.
import { nothing } from 'lit';
import { t, tp } from './i18n';
import { settings } from './settings';
import { openModal, Modal } from './modal';
import { veil } from './files/veil';
import { me } from './files/state';
import { newSearch, searchBox, filterBy } from './regex/search-box';
import { buildCommands, remember, withRecents, Command } from './commands';
import { openCatalog } from './catalog';
import { ITEMS, SECTION_ICONS } from './views/settings-items';
import { html } from './words';
import { chip, icon } from './c';
import { PAGES } from './pages';
import { TOOLS } from './views/tools/registry';
import { everything } from './files/state';
import { iconFor } from './files/kinds';
import type { Item } from './files/client';

let modal: Modal | null = null;
let search = newSearch();
let sel = 0;
type Group = Command['group'];
const GROUPS: Group[] = ['files', 'pages', 'settings', 'actions'];
let only: Group | '' = '';

// Files are found by name, straight from the list this window has already.
let icons = new Map<string, string>();
function filesFor(text: string): Command[] {
  const q = search.regex ? '' : text.trim().toLowerCase(), all = everything().value?.items; if (q.length < 1 || !all) return [];
  const found = all.filter((x) => x.name.toLowerCase().includes(q)).sort((a, b) => Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)) || b.mtime - a.mtime).slice(0, 12); icons = new Map(found.map((x) => [x.id, iconFor(x)]));
  return found.map((x): Command => ({ id: `file:${x.id}`, group: 'files', label: x.name, detail: all.find((p) => p.id === x.parent)?.name ?? tp('My files', '我的檔案'), run: () => void import('./files/actions').then((m) => m.openItem(x as Item)) }));
}
const iconOf = (c: Command): string => {
  const [kind, id] = c.id.split(/:(.*)/);
  if (kind === 'page') return PAGES.find((p) => p.id === id)?.icon ?? 'article';
  if (kind === 'tool') return TOOLS.find((x) => x.id === id)?.icon ?? 'build';
  if (kind === 'section') return SECTION_ICONS[id as keyof typeof SECTION_ICONS] ?? 'settings';
  if (kind === 'setting' || kind === 'flip') { const i = ITEMS.find((x) => x.id === id); return i ? SECTION_ICONS[i.section] : 'settings'; }
  return kind === 'file' ? icons.get(id) ?? 'draft' : 'bolt';
};

export function openPalette(): void {
  // It finds files by name, and nobody may read those on the lock screen.
  if (veil.on || me().locked) return;
  if (modal) return;
  search = newSearch();
  sel = 0; only = '';
  const run = (c: Command) => { modal?.close(); remember(c.id); c.run(); };
  const redraw = () => modal?.redraw();
  let unsubscribe = () => {};
  modal = openModal(() => {
    const all = buildCommands({ newTab: openCatalog });
    const ordered = search.text ? all.map((command) => ({ command, recent: false })) : withRecents(all, settings.get().recentCommands);
    const shownText = ({ command: c }: { command: Command }) => `${t(`command.group.${c.group}`)} ${c.label} ${c.detail ?? ''}`;
    const found = filterBy(search, ordered, (x) => `${shownText(x)} ${x.command.words ?? ''}`, redraw);
    const every = [...filesFor(search.text).map((command) => ({ command, recent: false })), ...found.items];
    const counts = new Map(GROUPS.map((g) => [g, every.filter((x) => x.command.group === g).length]));
    if (only && !counts.get(only)) only = '';
    const list = (only ? every.filter((x) => x.command.group === only) : every).slice(0, 80);
    sel = Math.min(sel, Math.max(0, list.length - 1));
    const move = (to: number) => {
      sel = Math.max(0, Math.min(to, list.length - 1));
      redraw();
      document.getElementById(`cmd-${sel}`)?.scrollIntoView({ block: 'nearest' });
    };
    return html`<div @keydown=${(e: KeyboardEvent) => {
      if (!(e.target as HTMLElement).closest('.search-row') && !(e.target as HTMLElement).closest('[role="listbox"]')) return;
      if ((e.target as HTMLElement).closest('.palette-control')) return; // arrows belong to the control
      if (e.key === 'ArrowDown') { move(sel + 1); e.preventDefault(); }
      if (e.key === 'ArrowUp') { move(sel - 1); e.preventDefault(); }
      if (e.key === 'Enter' && list[sel] && !(e.target as HTMLElement).closest('button, md-filter-chip, .palette-control')) { e.preventDefault(); run(list[sel].command); }
    }}>
      <div class="sheet-head">${searchBox({ label: t('palette.placeholder'), state: search, onChange: () => { sel = 0; redraw(); }, id: 'palette-input' })}
        <button class="plain-btn sheet-close" aria-label=${t('action.close')} @click=${() => modal?.close()}>×</button></div>
      <div class="chip-row palette-kinds" role="group" aria-label=${tp('What to look through', '喺邊類搵')}>${chip(tp('Everything', '全部'), !only, () => { only = ''; sel = 0; redraw(); })}${GROUPS.filter((g) => counts.get(g)).map((g) => chip(`${t(`command.group.${g}`)} ${counts.get(g)}`, only === g, () => { only = only === g ? '' : g; sel = 0; redraw(); }))}</div>
      <ul role="listbox" aria-label=${t('palette.placeholder')}>${list.map((x, n) => { const { command: c, recent } = x; return html`<li role="option" id="cmd-${n}" tabindex="-1" aria-selected=${String(n === sel)} class=${n === sel ? 'sel' : ''} @click=${() => run(c)}>
        <span class="mark-of ${c.group}" aria-hidden="true">${icon(iconOf(c))}</span><span class="what">${valueControl(c, redraw) ?? html`<span class="label">${c.label}</span>`}<span class="detail">${recent ? t('command.recent') : t(`command.group.${c.group}`)}${c.detail ? `, ${c.detail}` : ''}</span></span></li>`; })}</ul>
      <p class="muted palette-foot" role="status"><span>${found.pending ? t('regex.running') : list.length ? tp(`${every.length} found`, `搵到 ${every.length} 個`) : t('command.none')}</span><span class="palette-keys"><kbd>↑</kbd><kbd>↓</kbd> ${tp('move', '郁')} <kbd>Enter</kbd> ${tp('open', '開')} <kbd>Esc</kbd> ${tp('close', '閂')}</span></p></div>`;
  }, { label: t('palette.placeholder'), className: 'palette', stays: false, onClose: () => { modal = null; unsubscribe(); } });
  unsubscribe = settings.subscribe(redraw);
  focusInput();
}

/**
 * A setting found by a search is changed where it is found: the row holds the same control as the
 * settings page, so validation, saving and history are the same.
 */
function valueControl(c: Command, redraw: () => void) {
  if (!search.text || !c.id.startsWith('setting:')) return undefined;
  const item = ITEMS.find((i) => `setting:${i.id}` === c.id);
  return item && html`<div class="label palette-control" @click=${(e: Event) => e.stopPropagation()}><span>${c.label}</span> ${item.control(settings.get(), redraw)}</div>`;
}

function focusInput(): void {
  requestAnimationFrame(() => document.getElementById('palette-input')?.focus());
}
