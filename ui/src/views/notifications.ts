import { nothing } from 'lit';
import { notifications, filterNotices, Notice, NoticeFilter, NoticeSource } from '../notifications';
import { readRules, setRules, SOURCES } from '../notice-rules';
import { t, tf, tp } from '../i18n';
import { btn, chip, icon, plain, textField, toggle } from '../c';
import { confirm, formatTime } from '../ui';
import { newSearch, searchBox, filterBy } from '../regex/search-box';
import { pageHeader, card, empty } from './parts';
import { Selection, bulkBar, rowCheck, BulkAction } from '../records/selection';
import { exportData } from '../exports';
import { html, jobName } from '../words';

let filter: NoticeFilter = 'all';
const search = newSearch();
const sel = new Selection();

const ABOUT: Record<NoticeSource, [string, string]> = { action: ['Work that ended', '做完嘅嘢'], watch: ['Watched repositories', '睇住嘅倉庫'], fetch: ['Pages that did not load', '開唔到嘅頁'], reminder: ['Reminders', '提你'] };
/** What reaches the person and where, one row for each kind. */
function rulesCard(update: () => void) {
  const r = readRules(), set = (k: 'here' | 'outside', s: NoticeSource) => { setRules({ [k]: { ...r[k], [s]: !r[k][s] } }); update(); };
  const mark = (k: 'here' | 'outside', s: NoticeSource, place: string) => html`<td><button class="h-tick ${r[k][s] ? 'on' : ''}" role="switch" aria-checked=${String(r[k][s])} aria-label=${`${tp(...ABOUT[s])}: ${place}`} @click=${() => set(k, s)}>${plain() ? (r[k][s] ? '[x]' : '[ ]') : icon(r[k][s] ? 'check' : 'remove')}</button></td>`;
  const here = tp('Here', '喺度'), out = tp('On the desktop', '桌面');
  return card(html`<h2>${icon('tune')}${tp('What reaches you', '咩會話你知')}</h2><table class="h-ticks"><thead><tr><th></th><th scope="col">${here}</th><th scope="col">${out}</th></tr></thead><tbody>${SOURCES.map((s) => html`<tr><th scope="row">${tp(...ABOUT[s])}</th>${mark('here', s, here)}${mark('outside', s, out)}</tr>`)}</tbody></table>
    <p class="muted">${tp('Desktop messages come only while the app is not in front. Work that failed is always listed here.', '個 app 唔喺前面先會彈出嚟。做唔到嘅嘢一定會列喺度。')}</p>
    ${toggle(tp('Quiet hours', '靜音時段'), r.quiet, (v) => { setRules({ quiet: v }); update(); }, tp('Nothing pops up then', '嗰陣咩都唔彈'))}
    ${r.quiet ? html`<div class="h-two">${textField(tp('From', '由'), r.from, (v) => { setRules({ from: v }); update(); }, { type: 'time', id: 'quiet-from' })}${textField(tp('To', '到'), r.to, (v) => { setRules({ to: v }); update(); }, { type: 'time', id: 'quiet-to' })}</div>` : nothing}`);
}

export function notificationsView(update: () => void) {
  const stored = notifications.all();
  const all = stored;
  const found = filterBy(search, filterNotices(all, filter), (n) => `${n.title} ${n.detail ?? ''}`, update);
  const filters: NoticeFilter[] = ['all', 'unread', 'problems', 'watched'];
  let removed: Notice[] = [];
  const actions: BulkAction<Notice>[] = [
    { id: 'read', label: t('notices.bulkRead'), skip: (n) => (n.read ? t('notices.alreadyRead') : null), run: (items) => items.forEach((n) => notifications.markRead(n.id)) },
    { id: 'export', label: t('action.export'), run: (items) => exportData('notifications', items) },
    { id: 'dismiss', label: t('notices.dismiss'), destructive: true, run: (items) => { removed = items; items.forEach((n) => notifications.remove(n.id)); }, undo: () => notifications.putBack(removed) },
  ];
  const order = found.items.map((n) => n.id);
  return html`${pageHeader(t('nav.notifications'), t('notices.about'))}
    <div class="h-two-col"><div class="h-main">${card(html`
      <p class="muted">${tf('notices.summary', { unread: filterNotices(all, 'unread').length })}</p>
      <div class="chip-row" role="group" aria-label=${t('notices.filter')}>${filters.map((f) => chip(t(`notices.filter.${f}`), filter === f, () => { filter = f; update(); }))}</div>
      ${searchBox({ label: t('notices.search'), state: search, onChange: update })}
      <div class="row">
        ${btn(t('notices.markAll'), () => { notifications.markAllRead(); update(); }, { kind: 'tonal', disabled: !notifications.unread(), why: t('notices.noUnread') })}
        ${btn(t('notices.clear'), async () => { if (await confirm(t('notices.clear'), t('notices.clear.lost'), t('notices.clear'))) { notifications.clear(); update(); } }, { kind: 'text', disabled: !stored.length, why: t('notices.nothing') })}
      </div>
      ${found.pending ? html`<p aria-busy="true">${t('regex.running')}</p>` : found.items.length ? html`${bulkBar({ sel, page: found.items, matches: found.items, idOf: (n) => n.id, title: (n) => jobName(n.title), actions, update })}<ul class="notices">${found.items.map((n) => html`<li data-m="notice:${n.id}" class="notice ${n.tone} ${n.read ? '' : 'unread'}">${rowCheck(sel, n.id, order, jobName(n.title), update)}
          <div><strong>${n.read ? nothing : html`<span class="badge">${t('notices.new')}</span> `}${jobName(n.title)}</strong>
          ${n.detail ? html`<span class="help">${n.detail}</span>` : nothing}
          <span class="help">${t(`notices.source.${n.source}`)} · ${formatTime(n.at)}</span></div>
          <span class="row"><a class="notice-link" href=${n.href} @click=${() => notifications.markRead(n.id)}>${t('notices.open')}</a>
          ${btn(t('notices.dismiss'), () => { notifications.remove(n.id); update(); }, { kind: 'text' })}</span></li>`)}</ul>`
        : empty(all.length ? t('notices.noMatch') : t('notices.empty'), 'notifications', all.length
          ? btn(t('empty.clearFilters'), () => { filter = 'all'; search.text = ''; update(); }, { kind: 'tonal', icon: 'filter_alt_off' })
          : btn(t('empty.browse'), () => { location.hash = '#/files'; }, { kind: 'tonal', icon: 'travel_explore' }))}
    `)}</div><div class="h-side">${rulesCard(update)}</div></div>`;
}
