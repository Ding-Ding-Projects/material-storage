// The New tab dialog: every destination in the app, with search. It is also the More sheet of the
// bottom bar, so nothing is out of reach on a narrow window.
import { nothing } from 'lit';
import { PAGES, PAGE_GROUPS } from './pages';
import { t, tr } from './i18n';
import { icon } from './c';
import { openModal, Modal } from './modal';
import { newSearch, searchBox, filterBy } from './regex/search-box';
import { openEveryTab, tabHref } from './tabs';
import { SECTIONS, sectionTitle } from './views/settings-items';
import { html } from './words';

export interface Destination { href: string; label: string; detail: string; icon: string; words: string }

/** Every destination the New tab dialog lists. */
export function destinations(): Destination[] {
  const words = (key: string) => `${tr(key, 'en')} ${tr(key, 'yue')}`;
  return [
    ...PAGE_GROUPS.flatMap((g) => PAGES.filter((p) => p.group === g)).map((p) => ({ href: tabHref(p.id), label: p.emojiOnly ?? t(p.key), detail: p.emojiOnly ? t(p.key) : t(`catalog.group.${p.group}`), icon: p.icon, words: words(p.key) })),
    { href: '#/settings/motion', label: t('motion.title'), detail: t('nav.settings'), icon: 'animation', words: words('motion.title') },
    ...SECTIONS.map((id) => ({ href: `#/settings/${id}`, label: sectionTitle(id), detail: t('nav.settings'), icon: 'tune', words: words(`settings.section.${id}`) })),
  ];
}

/** Headings while browsing; one list, best found first, while searching. */
function groupsOf(list: Destination[], headings: boolean): { title: string; items: Destination[] }[] {
  if (!headings) return [{ title: '', items: list }];
  const by = new Map<string, Destination[]>();
  for (const d of list) by.set(d.detail, [...(by.get(d.detail) ?? []), d]);
  return [...by].map(([title, items]) => ({ title, items }));
}

let modal: Modal | null = null;

export function openCatalog(): void {
  if (modal) return;
  const search = newSearch();
  const redraw = () => modal?.redraw();
  const title = t('catalog.title');
  modal = openModal((m) => {
    const found = filterBy(search, destinations(), (d) => `${d.label} ${d.detail} ${d.words}`, redraw);
    return html`<div class="sheet-head"><h2>${title}</h2><button class="plain-btn sheet-close" aria-label=${t('action.close')} @click=${() => m.close()}>×</button></div>
      ${searchBox({ label: t('catalog.search'), state: search, onChange: redraw, id: 'catalog-input' })}
      ${groupsOf(found.items, !search.text).map((g) => html`${g.title ? html`<h3 class="catalog-group">${g.title}</h3>` : nothing}<ul class="catalog-list">${g.items.map((d) => html`<li><a href=${d.href} @click=${() => m.close()}>${icon(d.icon)}<span>${d.label}${g.title ? nothing : html`<small>${d.detail}</small>`}</span></a></li>`)}</ul>`)}
      <p class="muted" role="status">${found.pending ? t('regex.running') : found.items.length ? '' : t('command.none')}</p>
      ${found.items.length || search.text ? html`<button class="plain-btn" @click=${() => { openEveryTab(); m.close(); }}>${t('action.openEveryTab')}</button>` : nothing}`;
  }, { label: title, className: 'sheet catalog', stays: false, onClose: () => { modal = null; } });
}
