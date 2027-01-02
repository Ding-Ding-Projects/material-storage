// Settings: one section at a time, compact rows, an undo only on what was changed, and an
// explanation on every row that says where its value comes from. Search looks across everything.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { settings, Settings, defaults } from '../settings';
import { t, tp, tr, tf, hasKey } from '../i18n';
import { btn, icon, plain } from '../c';
import { formatTime, toast, record } from '../ui';
import { theBuild } from '../build';
import { pageHeader } from './parts';
import { newSearch, searchBox, filterBy } from '../regex/search-box';
import { ITEMS, SECTIONS, SECTION_ICONS, SectionId, SettingItem, sectionTitle, isChanged, labelOf, resetItem, shownHere } from './settings-items';
import { motionView } from './motion';

const search = newSearch();
let scrolledTo = '';
let section: SectionId = 'connection';
const open = new Set<string>();

/** The one line under a row's name. */
export const helpKey = (item: SettingItem): string | undefined =>
  [`set.${item.id}.line`, item.help, `set.${item.id}.help`].find((k): k is string => !!k && hasKey(k));

/** Both languages, so a setting is found by whichever name the person knows. */
export function searchText(item: SettingItem): string {
  const keys = [`settings.section.${item.section}`, item.label, helpKey(item), `x.${item.id}`].filter((k): k is string => !!k && hasKey(k));
  return [...keys.flatMap((k) => [tr(k, 'en'), tr(k, 'yue')]), item.named?.() ?? '', item.words ?? ''].join(' ');
}

/** Only the words on screen, to tell when a setting was found by its other name. */
function shownText(item: SettingItem): string {
  return [`settings.section.${item.section}`, item.label, helpKey(item), `x.${item.id}`].flatMap((k) => (k && hasKey(k) ? [tr(k, 'en'), tr(k, 'yue')] : [])).join(' ');
}


const read = (s: any, path: string) => path.split('.').reduce((o, k) => o?.[k], s);

/** Whether the value is the person's own or the one the app ships with, and what that one is. */
export function provenance(item: SettingItem, s: Settings): string {
  if (item.from) return item.from();
  const key = item.keys?.[0];
  if (!key) return t('from.action');
  const shipped = read(defaults, key);
  const value = item.show ? item.show(shipped) : String(shipped);
  return tf(isChanged(item, s) ? 'from.changed' : 'from.shipped', { value });
}

/** Undo one or more rows. Schedules are things the person built, so they can be brought back. */
function undo(items: SettingItem[], update: () => void): void {
  const rules = settings.get().schedules;
  items.forEach(resetItem);
  if (items.some((i) => i.id === 'schedules') && rules.length) {
    toast(t('settings.undone.schedules'), { timeout: 10000, action: t('draft.bringBack'), onAction: () => { settings.set({ schedules: rules }); record('setting', 'schedules brought back'); } });
  }
  update();
}

function row(i: SettingItem, s: Settings, update: () => void): TemplateResult {
  const changed = isChanged(i, s);
  const line = helpKey(i);
  const shown = open.has(i.id);
  const undoName = tf('settings.undo', { name: labelOf(i) });
  return html`<div class="setting-item ${changed ? 'is-changed' : ''}" id="setting-${i.id}">
    <div class="setting-row">
      <div class="setting-text"><span class="label">${labelOf(i)}${changed ? html`<span class="changed-dot" title=${t('settings.changed')}><span class="sr-only">${t('settings.changed')}</span></span>` : nothing}</span>${line ? html`<span class="help">${t(line)}</span>` : nothing}</div>
      <span class="setting-undo">${changed ? html`<button type="button" class="row-icon" aria-label=${undoName} title=${undoName} @click=${() => undo([i], update)}>${plain() ? '↶' : icon('undo')}</button>` : nothing}</span>
      <div class="setting-control">${i.control(s, update)}</div>
      <button type="button" class="row-icon explain-btn" aria-expanded=${String(shown)} aria-controls="explain-${i.id}" aria-label=${tf('settings.explain', { name: labelOf(i) })} title=${tf('settings.explain', { name: labelOf(i) })}
        @click=${() => { if (shown) open.delete(i.id); else open.add(i.id); update(); }}>${plain() ? '?' : icon('info')}</button>
    </div>
    ${shown ? html`<div class="explain" id="explain-${i.id}"><p>${i.explain?.() ?? t(`x.${i.id}`)}</p><p class="from">${provenance(i, s)}</p></div>` : nothing}
    ${i.wide ? html`<div class="setting-wide">${i.wide(s, update)}</div>` : nothing}
  </div>`;
}

function panel(id: SectionId, items: SettingItem[], s: Settings, update: () => void): TemplateResult {
  const changed = items.filter((i) => isChanged(i, s));
  return html`<section class="settings-panel" aria-labelledby="settings-${id}">
    <header><h2 id="settings-${id}">${sectionTitle(id)}</h2>
      ${changed.length ? btn(tf('settings.undoSection', { count: changed.length }), () => undo(changed, update), { kind: 'text', icon: 'undo' }) : nothing}</header>
    ${items.map((i) => row(i, s, update))}
  </section>`;
}

/** The parts that decide how the app speaks. */
const VOICE: SectionId[] = ['language', 'wording', 'sound', 'schedules', 'access', 'school'];
const PLACES: [string, string, string, string, string][] = [['#/appearance', 'palette', 'Look', '樣', 'Colours, logo and the look of any one thing'], ['#/settings/voice', 'chat', 'Words and voice', '用字同聲', 'Language, funny level and reading aloud'], ['#/locks', 'lock', 'Locks', '鎖', 'Pages and settings that ask first'], ['#/notifications', 'notifications', 'Notifications', '通知', 'What finished and what went wrong'], ['#/history', 'history', 'History and export', '歷史同匯出', 'Every change, and taking it all along'], ['#/extensions', 'extension', 'Extensions', '擴充功能', 'Small programs that add to the app'], ['#/places', 'cloud', 'Storage places', '儲存地方', 'Where the locked copies are kept']];
const PLACES_YUE: Record<string, string> = { '#/appearance': '顏色、標誌同每樣嘢嘅樣', '#/settings/voice': '語言、搞笑程度同朗讀', '#/locks': '要先問過嘅頁同設定', '#/notifications': '做完咩、邊度出事', '#/history': '每個改動，同埋帶走晒', '#/extensions': '幫個 app 加嘢嘅細程式', '#/places': '上咗鎖嘅副本擺喺邊' };
/** What a person looks for most, beside the first section: the plain look, the version and the other places. */
function beside(s: Settings): TemplateResult {
  const b = theBuild(), isPlain = s.look === 'plain';
  return html`<aside class="settings-more" aria-label=${tp('Often looked for', '成日搵嘅')}>
    <section class="card h-warm"><h2>${icon('contrast')}${tp('Plain look', '簡單樣')}</h2><p>${tp('No fancy look, no motion, no web fonts. It needs less memory and keeps every feature.', '冇靚樣、冇動畫、冇網頁字型。慳記憶體，功能一樣唔少。')}</p><div class="row">${btn(isPlain ? tp('Back to the modern look', '用返現代樣') : tp('Use the plain look', '用簡單樣'), () => settings.set({ look: isPlain ? 'modern' : 'plain' }), { kind: 'tonal' })}</div></section>
    <section class="card"><h2>${icon('system_update_alt')}${t('nav.updates')}</h2><dl class="h-facts"><div><dt>${tp('This version', '呢個版本')}</dt><dd>${b?.version ?? tp('Unknown', '唔知')}</dd></div>${b?.changed ? html`<div><dt>${tp('Updated', '更新')}</dt><dd>${formatTime(Date.parse(b.changed), { seconds: true })}</dd></div>` : nothing}</dl><p><a href="#/updates">${tp('Look for a newer one', '睇吓有冇新版')}</a></p></section>
    <section class="card"><h2>${icon('apps')}${tp('More places to set things', '其他設定嘅地方')}</h2><ul class="h-rows small">${PLACES.map(([h, i, en, yue, about]) => html`<li>${icon(i)}<a href=${h}><strong>${tp(en, yue)}</strong><small class="muted">${tp(about, PLACES_YUE[h])}</small></a></li>`)}</ul></section></aside>`;
}

export function settingsView(params: string[], update: () => void) {
  if (params[0] === 'motion') return motionView(update);
  const s = settings.get();
  if (params[0] === 'voice') return html`<div class="settings-page"><p>${btn(tp('All settings', '所有設定'), () => { location.hash = '#/settings'; }, { kind: 'text', icon: 'arrow_back' })}</p>${pageHeader(tp('Words and voice', '用字同聲'), tp('How the app speaks to you, aloud and in writing.', '個 app 點樣同你講嘢，用聲同用字。'), ITEMS.find((i) => i.id === 'narratorTest')?.control(s, update))}
    <div class="h-panels settings-cards">${VOICE.map((id) => panel(id, ITEMS.filter((i) => i.section === id), s, update))}</div></div>`;
  const want = params.slice(0, 2).join('/');
  const [asked, item] = params;
  if (want !== scrolledTo) {
    scrolledTo = want;
    section = (SECTIONS as readonly string[]).includes(asked) ? (asked as SectionId) : 'connection';
    search.text = '';
    if (item) requestAnimationFrame(() => {
      const el = document.getElementById(`setting-${item}`);
      el?.scrollIntoView?.({ block: 'center' });
      el?.querySelector<HTMLElement>('.setting-control :is(input, select, button, mr-select, md-switch, md-filled-tonal-button, md-outlined-button)')?.focus({ preventScroll: true });
    });
  }
  const found = filterBy(search, ITEMS.filter(shownHere), searchText, update);
  const searching = !!search.text;
  const direct = searching ? new Set(filterBy(search, found.items, shownText, update).items) : null;
  const count = (id: SectionId) => found.items.filter((i) => i.section === id).length;
  const shown = searching ? SECTIONS.filter((id) => count(id)) : [section];
  const link = (id: SectionId) => {
    const current = !searching && id === section;
    const n = searching ? count(id) : 0;
    const dirty = ITEMS.some((i) => i.section === id && isChanged(i, s));
    return html`<a href="#/settings/${id}" class=${current ? 'current' : ''} aria-current=${current ? 'page' : 'false'} @click=${() => { section = id; search.text = ''; scrolledTo = id; update(); }}>
      ${icon(SECTION_ICONS[id])}<span>${sectionTitle(id)}</span>${searching ? html`<span class="count-pill" aria-label=${tf('settings.matches', { count: n })}>${n}</span>` : dirty ? html`<span class="changed-dot" title=${t('settings.changed')}><span class="sr-only">${t('settings.changed')}</span></span>` : nothing}</a>`;
  };
  const more = !searching && section === 'connection';
  return html`<div class="settings-page ${more ? 'with-more' : ''}">${pageHeader(t('nav.settings'), t('settings.about'), html`<div class="settings-search">${searchBox({ label: t('settings.search'), state: search, onChange: update })}</div>`)}
    <div class="settings-layout">
      ${searching ? nothing : html`<details class="spick"><summary aria-label=${t('settings.pick')}>${icon(SECTION_ICONS[section])}<span>${sectionTitle(section)}</span><span class="muted">${tf('settings.of', { at: SECTIONS.indexOf(section) + 1, count: SECTIONS.length })}</span></summary>
        <nav aria-label=${t('settings.sections')} @click=${(e: Event) => (e.currentTarget as HTMLElement).closest('details')?.removeAttribute('open')}>${SECTIONS.map(link)}</nav></details>`}
      <nav class="settings-nav" aria-label=${t('settings.sections')}>${SECTIONS.map(link)}</nav>
      <div class="settings-body">${searching && !found.pending && shown.length ? html`<p class="settings-count" role="status">${tf('settings.matches', { count: found.items.length })}</p>` : nothing}${found.pending ? html`<p aria-busy="true">${t('regex.running')}</p>`
        : shown.length ? shown.map((id) => panel(id, found.items.filter((i) => i.section === id), s, update))
        : html`<div class="settings-none"><p role="status">${t('settings.noMatch')}</p>${btn(t('settings.clearSearch'), () => { search.text = ''; update(); }, { kind: 'text', icon: 'close' })}</div>`}</div>
      ${more ? beside(s) : nothing}
    </div></div>`;
}
