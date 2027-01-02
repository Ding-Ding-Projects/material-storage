// The other pages about files: Home, Recent, Starred, Photos, Shared, Search and the bin.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, iconBtn, plain } from '../c';
import { tp } from '../i18n';
import { redraw } from '../load';
import { bytes } from '../kit/format';
import { copy, formatTime, superConfirm } from '../ui';
import { filterBy, newSearch, searchBox, SearchState } from '../regex/search-box';
import type { Item, Crumb } from './client';
import { liveRow, showLink, stopAll } from './share';
import { lastLinks } from './lasting';
import { act, copyPlaces, copyState, everything, keep, list, me, places, shares, again } from './state';
import { groupOf } from './kinds';
import { arrange, beside, files, bars, sieve, viewSwitch, selectButton, placeIcon, placeName } from './view';
import { detailsPanel } from './details';
import { knock } from './nook';
import * as pick from './pick';
import * as a from './actions';

const wait = html`<div class="f-none" aria-busy="true"></div>`;
const page = (title: string, tools: unknown, body: unknown, items?: Item[], where: 'list' | 'bin' = 'list', lead?: string): TemplateResult => html`<div class="f-page ${items && a.panelOpen() && where !== 'bin' ? 'with-info' : ''}" @click=${(e: MouseEvent) => { if (beside(e)) pick.clear(); }}><section class="f-sheet"><header class="f-head"><div><h1>${title}</h1>${lead ? html`<p class="muted">${lead}</p>` : nothing}</div><div class="f-tools">${tools}</div></header>${items?.length ? bars(where, items) : nothing}${body}</section>${items && a.panelOpen() && where !== 'bin' ? detailsPanel(items) : nothing}</div>`;
const tools = () => html`${iconBtn('info', a.panelOpen() && !a.slim() ? tp('Hide details', '收埋詳情') : tp('Show details', '顯示詳情'), () => a.details())}${viewSwitch()}`;
const none = (i: string, h: string, p: string) => html`<span class="f-ic big" data-tone="grey">${icon(i)}</span><h2>${h}</h2><p>${p}</p>`;

export function listPage(what: 'recent' | 'starred'): TemplateResult {
  const l = list(what).value as Item[] | undefined, r = what === 'recent';
  return page(r ? tp('Recent', '最近') : tp('Starred', '加星'), tools(), !l ? wait : files(sieve(l), { where: 'list', key: what, sorted: r, empty: r ? none('schedule', tp('Nothing yet', '仲未有嘢'), tp('What you add or change shows up here, newest first.', '你加或者改過嘅嘢會喺度，最新行先。')) : none('star', tp('No stars yet', '仲未有星'), tp('Press S on a file to find it here.', '喺檔案上面撳 S，就會喺度見到。')) }), l ?? []);
}
export function binPage(): TemplateResult {
  const l = list('bin').value as Item[] | undefined;
  return page(tp('Bin', '垃圾桶'), l?.length ? btn(tp('Empty the bin', '清空垃圾桶'), async () => { if (await superConfirm(tp('everything in the bin', '垃圾桶入面所有嘢'), '', tp('Delete', '刪除'))) await act('emptyBin', {}, tp('The bin is empty', '垃圾桶清空咗')); }, { kind: 'outlined', icon: 'delete_sweep' }) : nothing, !l ? wait : files(l, { where: 'bin', key: 'bin', empty: none('delete', tp('The bin is empty', '垃圾桶係空嘅'), tp('What you delete waits here until you empty it.', '刪咗嘅嘢會喺度等到你清空為止。')) }), l ?? [], 'bin', tp('Things stay here until you delete them. Copies someone already took from a public place, and everything at Radicle, stay there locked.', '啲嘢會留喺度，直到你刪除。人哋喺公開地方攞咗嘅副本，同埋 Radicle 上面嘅，會繼續鎖住咁留喺嗰度。'));
}

// ---- Search over every name, tag and note ----
export const find: SearchState = newSearch();
let index: { from: unknown; paths: Map<string, Crumb[]>; items: Item[] } | null = null;
export function withPaths(): Item[] | undefined {
  const v = everything().value; if (!v) return undefined; if (index?.from === v) return index.items;
  const by = new Map(v.items.map((x) => [x.id, x])), paths = new Map<string, Crumb[]>(), path = (id: string | null): Crumb[] => { if (!id || id === 'root') return []; if (!paths.has(id)) { const x = by.get(id); paths.set(id, x ? [...path(x.parent), { id, name: x.name }] : []); } return paths.get(id)!; };
  const items = v.items.map((x) => ({ ...x, path: path(x.parent) })); index = { from: v, paths, items }; return items;
}
export function searchPage(): TemplateResult {
  const l = withPaths(), f = l && find.text ? filterBy(find, l, (x) => `${x.name} ${x.tags.join(' ')} ${x.note} ${x.path!.map((c) => c.name).join('/')}`, redraw) : undefined, items = f?.items.slice(0, 3000) ?? []; if (!find.text) pick.show([], 'search');
  return page(tp('Search', '搵嘢'), tools(), html`<div @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter' && find.text.trim().length > 3) void knock({ word: find.text }).then((yes) => { if (yes) { find.text = ''; redraw(); } }); }}>${searchBox({ label: tp('Names, tags, notes and folders', '檔名、標籤、備註同資料夾'), state: find, onChange: redraw, id: 'files-search' })}</div>${f?.error ? nothing : !find.text ? html`<div class="f-none">${none('search', tp('What are you looking for?', '搵緊乜？'), tp('Searching happens on this device. Turn on Regex to search with a pattern.', '喺呢部機度搵。開「正規表示式」就可以用樣式搵。'))}</div>` : files(sieve(items), { where: 'list', key: 'search', empty: f?.pending ? html`<p>${tp('Looking', '搵緊')}</p>` : none('search_off', tp('Nothing found', '搵唔到'), tp('Try fewer letters.', '試下打少啲字。')) })}`, items);
}

// ---- Photos ----
export function photosPage(): TemplateResult {
  const l = withPaths()?.filter((x) => x.kind === 'file' && ['picture', 'video'].includes(groupOf(x.name))).sort((x, y) => y.mtime - x.mtime);
  if (l) pick.show(l, 'photos');
  const months = new Map<string, Item[]>(); for (const x of (l ?? []).slice(0, 1500)) { const m = new Date(x.mtime).toLocaleDateString(document.documentElement.lang || undefined, { year: 'numeric', month: 'long' }); months.set(m, [...(months.get(m) ?? []), x]); }
  return page(tp('Photos', '相片'), html`${l?.length ? selectButton() : nothing}${iconBtn('info', tp('Details', '詳情'), () => a.details())}`, !l ? wait : !l.length ? html`<div class="f-none">${none('photo_library', tp('No photos yet', '仲未有相'), tp('Pictures and videos from every folder show up here by month.', '所有資料夾嘅相同片會喺度按月份排好。'))}</div>` : html`${[...months].map(([m, p]) => html`<h3>${m}</h3><div class="f-photos">${p.map((x) => html`<button class=${pick.isPicked(x.id) ? 'on' : ''} data-key=${x.id} aria-label=${x.name} title=${x.name} @click=${(e: MouseEvent) => { if (e.ctrlKey || e.metaKey || e.shiftKey || pick.count()) pick.tap(x.id, { ctrl: !e.shiftKey, shift: e.shiftKey }); else void import('./viewer').then((v) => v.view(x, l)); }} @contextmenu=${(e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); pick.set([x.id]); void import('../ui').then((u) => u.contextMenu(e.clientX, e.clientY, a.menuFor([x], 'list'))); }}><f-thumb .file=${x}></f-thumb>${groupOf(x.name) === 'video' ? html`<i>${icon('play_circle')}</i>` : nothing}</button>`)}</div>`)}`, l ?? []);
}

// ---- Shared links ----
export function sharedPage(): TemplateResult {
  const l = shares().value, on = (l ?? []).filter((s: any) => s.live && s.state === 'on').length;
  return page(tp('Shared', '分享'), html`${on > 1 ? btn(tp('Stop all', '全部停止'), () => void stopAll(), { kind: 'text', icon: 'link_off' }) : nothing}${btn(tp('Open a link someone sent', '打開人哋送嘅連結'), () => void import('./link').then((m) => m.askLink()), { kind: 'tonal', icon: 'link' })}`, html`${!l ? wait : !l.length ? html`<div class="f-none">${none('link', tp('No shared links', '未有分享連結'), tp('Pick a file and press Share. The link holds the key, so only people you give it to can open the file.', '揀個檔案撳「分享」。鎖匙喺條連結入面，淨係你俾咗連結嘅人先開到。'))}</div>` : html`<ul class="f-links">${l.map((s: any) => s.live ? liveRow(s) : html`<li><span class="f-ic" data-tone="blue">${icon('link')}</span><div><strong data-user-text>${s.name}</strong><small>${bytes(s.size)}, ${formatTime(s.made)}</small></div>${btn(tp('Copy the link', '複製連結'), () => void copy(s.link, tp('The link', '條連結')), { kind: 'text', icon: 'content_copy' })}${btn(tp('Stop sharing', '停止分享'), async () => { const r = await act('unshare', { id: s.id }, tp('The link no longer works', '條連結冇用喇')); if (r) again(); }, { kind: 'text', icon: 'link_off' })}</li>`)}</ul>`}${lastLinks(showLink)}`, undefined, 'list', tp('Each link opens what you picked and nothing else.', '每條連結淨係開到你揀咗嘅嘢。'));
}

// ---- Home ----
export function homePage(): TemplateResult {
  const s = me(), recent = list('recent').value as Item[] | undefined, all = everything().value?.items, total = all?.reduce((n, x) => n + (x.kind === 'file' ? x.size : 0), 0) ?? 0, count = all?.filter((x) => x.kind === 'file').length ?? 0, l = (recent ?? []).slice(0, 8), on = copyPlaces(), copies = copyState(); pick.show(l, 'home');
  const hour = new Date().getHours(), hello = hour < 5 ? tp('Still up?', '仲未瞓？') : hour < 12 ? tp('Good morning', '早晨') : hour < 18 ? tp('Good afternoon', '午安') : tp('Good evening', '晚安');
  return html`<div class="f-page"><section class="f-sheet f-home"><header class="f-head"><div><h1>${hello}</h1><p class="muted">${count ? tp(`${count} ${count === 1 ? 'file' : 'files'}, ${bytes(total)}, locked with your key.`, `${count} 個檔案，${bytes(total)}，用你條鎖匙鎖住。`) : tp('Your storage is empty. Drop something in.', '你個儲存係空嘅，掉啲嘢入嚟啦。')}</p></div><div class="f-tools">${btn(tp('Add files', '加檔案'), () => a.choose('root', 'files'), { icon: 'upload_file', important: true })}</div></header>
    <div class="f-cards">
      <a class="f-card" href="#/places">${plain() ? nothing : icon({ none: 'cloud_off', busy: 'cloud_sync', trouble: 'sync_problem', check: 'cloud', open: 'cloud_upload', done: 'cloud_done' }[copies])}<strong>${copies === 'none' ? tp('Only on this device', '淨係喺呢部機') : copies === 'busy' ? tp(`Sending ${s.sync!.done} of ${s.sync!.total}`, `送緊 ${s.sync!.done} / ${s.sync!.total}`) : copies === 'trouble' ? tp('A place needs a look', '有個地方要睇下') : copies === 'check' ? tp('Checking your places', '睇緊啲地方') : copies === 'open' ? tp('Not everything is copied yet', '仲未抄晒') : tp('Everything is copied', '全部都抄好')}</strong><small>${on.length ? on.map(placeName).join(', ') : tp('Connect a free place, so a lost device loses nothing', '接駁個免費地方，冇咗部機都唔怕')}</small></a>
      ${s.can.drive ? html`<a class="f-card" href="#/drives">${plain() ? nothing : icon('hard_drive')}<strong>${tp('Use it as a drive', '當隻碟咁用')}</strong><small>${tp('Your files in every program', '每個程式都見到你啲檔案')}</small></a>` : nothing}
      <a class="f-card" href="#/photos">${plain() ? nothing : icon('photo_library')}<strong>${tp('Photos', '相片')}</strong><small>${tp('Every picture, by month', '所有相，按月份')}</small></a>
      <button class="f-card" @click=${() => void import('./twins').then((m) => m.openTwins())}>${plain() ? nothing : icon('content_copy')}<strong>${tp('Find twins', '搵重複')}</strong><small>${tp('The same file in more than one folder', '同一個檔案擺咗幾個地方')}</small></button></div>
    ${l.length ? html`<h2>${tp('Lately', '最近')}</h2>${files(l, { where: 'list', key: 'home', sorted: true, empty: html`` })}<p><a href="#/recent">${tp('All recent files', '所有最近嘅檔案')}</a></p>` : nothing}</section></div>`;
}
export { keep, arrange, placeIcon };
