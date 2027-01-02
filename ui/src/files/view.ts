// The explorer: a folder as a grid or a list, with a path, filters, a selection, keys, drag and drop,
// and the details beside it. Recent, Starred, Search and the bin use the same rows.
import { nothing, TemplateResult } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { html } from '../words';
import { btn, icon, iconBtn, plain, select } from '../c';
import { tp } from '../i18n';
import { redraw } from '../load';
import { contextMenu, formatTime } from '../ui';
import { bytes } from '../kit/format';
import type { FolderStand, Item, Crumb } from './client';
import { folder } from './state';
import { hereName, hereNamed } from './my-drives';
import { Group, GROUPS, groupOf, iconFor, toneFor } from './kinds';
import * as pick from './pick';
import * as a from './actions';
import { door, hrefOf, inside as inVault } from './nook';
import { detailsPanel, placeIcon, placeName } from './details';
import { safetyLine } from './safety';
import { Dot, dot, dotFor, firstKey, latest, menuHead, NAMES, onDots, standMark } from './dot';
import './thumb';

export type Mode = 'grid' | 'list'; export type Sort = 'name' | 'mtime' | 'size' | 'type';
export interface Look { mode: Mode; sort: Sort; down: boolean }
const KEY = 'material-storage.look.v1';
export const look: Look = { mode: 'grid', sort: 'name', down: false, ...(() => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; } })() };
export const setLook = (p: Partial<Look>) => { Object.assign(look, p); try { localStorage.setItem(KEY, JSON.stringify(look)); } catch { /* no storage */ } redraw(); };
export const filter = { type: '' as '' | 'folder' | Group, state: '' as '' | Dot, when: '' };
export const clearFilters = (): void => { Object.assign(filter, { type: '', state: '', when: '' }); };
/** A folder is shown when anything in it, deep down, is in that state, so the way to it stays open. */
const inState = (x: Item, d: Dot): boolean => { const s = latest(x.id, x.stand); return !s ? false : x.kind === 'folder' ? !!(s as FolderStand)[d as 'up'] || dotFor(x) === d : dotFor(x) === d; };
// The list only follows the dots while it is filtered by them.
let soon: ReturnType<typeof setTimeout> | undefined; onDots(() => { if (filter.state) soon ??= setTimeout(() => { soon = undefined; redraw(); }, 500); });
const DAY = 86_400_000;
const words = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export function arrange(l: Item[], o: Look = look): Item[] {
  const by: Record<Sort, (x: Item, y: Item) => number> = { name: (x, y) => words.compare(x.name, y.name), mtime: (x, y) => x.mtime - y.mtime, size: (x, y) => x.size - y.size, type: (x, y) => groupOf(x.name).localeCompare(groupOf(y.name)) || words.compare(x.name, y.name) };
  return [...l].sort((x, y) => (x.kind === y.kind ? (o.down ? -1 : 1) * by[o.sort](x, y) || words.compare(x.name, y.name) : x.kind === 'folder' ? -1 : 1));
}
const sieve = (l: Item[]) => l.filter((x) => (!filter.type || (filter.type === 'folder' ? x.kind === 'folder' : x.kind === 'file' && groupOf(x.name) === filter.type)) && (!filter.when || x.mtime > Date.now() - Number(filter.when) * DAY) && (!filter.state || inState(x, filter.state)));

// ---- One item ----
let over = '';
const dragOut = (e: DragEvent, x: Item) => { if (!pick.isPicked(x.id)) pick.set([x.id]); const ids = pick.ids(); e.dataTransfer!.effectAllowed = 'copyMove'; e.dataTransfer!.setData('application/x-material-storage', JSON.stringify(ids)); e.dataTransfer!.setData('text/plain', x.name); };
const onto = (x: Item) => (x.kind !== 'folder' ? {} : { enter: (e: DragEvent) => { if (!e.dataTransfer?.types.some((t) => t === 'Files' || t === 'application/x-material-storage') || pick.isPicked(x.id)) return; e.preventDefault(); e.stopPropagation(); if (over !== x.id) { over = x.id; redraw(); } }, leave: () => { if (over === x.id) { over = ''; redraw(); } }, drop: (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); over = ''; void a.dropped(x.id, e.dataTransfer!); } }) as { enter?: (e: DragEvent) => void; leave?: () => void; drop?: (e: DragEvent) => void };
type Where = 'files' | 'bin' | 'list';
const press = (e: MouseEvent, x: Item) => { e.stopPropagation(); if (touch) { if (pick.count()) pick.tap(x.id, { ctrl: true }); else a.openItem(x); return; } pick.tap(x.id, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey }); };
const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
const menu = (e: MouseEvent, x: Item, where: Where) => { e.preventDefault(); e.stopPropagation(); if (!pick.isPicked(x.id)) pick.set([x.id]); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); contextMenu(e.clientX || r.left, e.clientY || r.bottom, a.menuFor(pick.items(), where), '', menuHead(pick.items())); };
const dots = (x: Item, where: Where) => html`<button class="f-dots" aria-label=${tp(`More for ${x.name}`, `${x.name} 嘅更多`)} aria-haspopup="menu" @click=${(e: MouseEvent) => menu(e, x, where)}>${plain() ? '...' : icon('more_vert')}</button>`;
const marks = (x: Item) => html`${x.star ? html`<span class="f-mark" title=${tp('Starred', '加咗星')}>${plain() ? '*' : icon('star')}</span>` : nothing}${door().moving?.includes(x.id) && !inVault(x) ? html`<span class="f-mark" title=${tp('Moving into the vault', '搬緊入夾萬')}>${plain() ? '>' : icon('encrypted')}</span>` : nothing}`;
function tile(x: Item, where: Where): TemplateResult {
  const o = onto(x), on = pick.isPicked(x.id), cutting = pick.clip.cut && pick.clip.ids.includes(x.id);
  return html`<div class="f-tile ${x.kind} ${on ? 'on' : ''} ${over === x.id ? 'over' : ''} ${cutting ? 'cut' : ''}" data-key=${x.id} role="option" aria-selected=${String(on)} aria-label="${x.name}, ${x.kind === 'folder' ? tp('folder', '資料夾') : bytes(x.size)}${dotFor(x) ? `, ${NAMES[dotFor(x)!]()}` : ''}" tabindex=${on && pick.lead() === x.id ? 0 : -1} draggable="true" @dragstart=${(e: DragEvent) => dragOut(e, x)} @dragover=${o.enter ?? nothing} @dragleave=${o.leave ?? nothing} @drop=${o.drop ?? nothing} @click=${(e: MouseEvent) => press(e, x)} @dblclick=${() => a.openItem(x)} @contextmenu=${(e: MouseEvent) => menu(e, x, where)}>
    <header><span class="f-ic" data-tone=${toneFor(x)}>${icon(iconFor(x))}</span><span class="f-name" data-user-text title=${x.name}>${x.name}</span>${dot(x)}${marks(x)}${dots(x, where)}</header>${x.kind === 'file' ? html`<f-thumb .file=${x}></f-thumb>` : nothing}${standMark(x)}</div>`;
}
const HEADS: [Sort, () => string][] = [['name', () => tp('Name', '名')], ['mtime', () => tp('Changed', '改過')], ['size', () => tp('Size', '大細')]];
const folderOf = (x: Item) => html`<a href=${inVault(x) ? hrefOf(x.path?.at(-1)?.id ?? 'nook') : x.path?.length ? `#/files/${x.path.at(-1)!.id}` : '#/files'} data-user-text>${x.path?.length ? x.path.map((c) => c.name).join(' / ') : inVault(x) ? tp('Private vault', '私人夾萬') : hereName()}</a>`;
const weight = (x: Item) => (x.kind === 'folder' ? (x.count === undefined ? '' : tp(x.count === 1 ? '1 item' : `${x.count} items`, `${x.count} 樣`)) : bytes(x.size));
function rows(l: Item[], where: Where): TemplateResult {
  return html`<table class="f-table" role="grid" aria-multiselectable="true"><thead><tr>${HEADS.map(([s, name]) => html`<th scope="col" class="f-by-${s}" aria-sort=${look.sort === s ? (look.down ? 'descending' : 'ascending') : 'none'}><button @click=${() => setLook(look.sort === s ? { down: !look.down } : { sort: s, down: s !== 'name' })}>${name()}${look.sort === s ? (plain() ? (look.down ? ' v' : ' ^') : icon(look.down ? 'arrow_downward' : 'arrow_upward')) : nothing}</button></th>${s === 'name' ? html`<th scope="col" class="f-copies">${tp('Copies', '副本')}</th>` : nothing}`)}${where === 'list' || where === 'bin' ? html`<th scope="col" class="f-in">${tp('In', '喺')}</th>` : nothing}<th><span class="sr-only">${tp('More', '更多')}</span></th></tr></thead>
    <tbody>${repeat(l, (x) => x.id, (x) => { const o = onto(x), on = pick.isPicked(x.id); return html`<tr class="f-row ${on ? 'on' : ''} ${over === x.id ? 'over' : ''} ${pick.clip.cut && pick.clip.ids.includes(x.id) ? 'cut' : ''}" data-key=${x.id} aria-selected=${String(on)} tabindex=${on && pick.lead() === x.id ? 0 : -1} draggable="true" @dragstart=${(e: DragEvent) => dragOut(e, x)} @dragover=${o.enter ?? nothing} @dragleave=${o.leave ?? nothing} @drop=${o.drop ?? nothing} @click=${(e: MouseEvent) => press(e, x)} @dblclick=${() => a.openItem(x)} @contextmenu=${(e: MouseEvent) => menu(e, x, where)}>
      <th scope="row"><span class="f-ic" data-tone=${toneFor(x)}>${icon(iconFor(x))}</span><span class="f-name" data-user-text title=${x.name}>${x.name}</span>${dot(x)}${marks(x)}<div class="f-under">${standMark(x, weight(x))}${where === 'list' || where === 'bin' ? folderOf(x) : nothing}</div></th><td class="f-copies">${standMark(x)}</td><td class="f-by-mtime">${formatTime(x.mtime, { zone: false })}</td><td class="f-by-size">${weight(x)}</td>${where === 'list' || where === 'bin' ? html`<td class="f-in">${folderOf(x)}</td>` : nothing}<td>${dots(x, where)}</td></tr>`; })}</tbody></table>`;
}
const MANY = 600; const more = new Map<string, number>();
/** Any list of files, in the look the person chose. */
export function files(l: Item[], o: { where: Where; key: string; empty: TemplateResult; sorted?: boolean; parent?: string }): TemplateResult {
  const list = o.sorted ? l : arrange(l), most = more.get(o.key) ?? MANY, cut = list.slice(0, most); pick.show(list, o.key);
  if (!list.length) return html`<div class="f-none">${o.empty}</div>`;
  const kinds = (k: 'folder' | 'file') => cut.filter((x) => x.kind === k), f = kinds('folder'), g = kinds('file');
  return html`<div class="f-items ${look.mode}" role=${look.mode === 'grid' ? 'listbox' : nothing} aria-multiselectable=${look.mode === 'grid' ? 'true' : nothing} aria-label=${tp('Files', '檔案')} @keydown=${(e: KeyboardEvent) => keys(e, o.where, o.parent)}>${look.mode === 'list' ? rows(cut, o.where) : html`${f.length ? html`<h3>${tp('Folders', '資料夾')}</h3><div class="f-grid">${repeat(f, (x) => x.id, (x) => tile(x, o.where))}</div>` : nothing}${g.length ? html`<h3>${tp('Files', '檔案')}</h3><div class="f-grid">${repeat(g, (x) => x.id, (x) => tile(x, o.where))}</div>` : nothing}`}
    ${list.length > most ? btn(tp(`Show ${Math.min(MANY, list.length - most)} more of ${list.length}`, `再顯示 ${Math.min(MANY, list.length - most)} 樣，總共 ${list.length}`), () => { more.set(o.key, most + MANY); redraw(); }, { kind: 'tonal' }) : nothing}</div>`;
}
export function keys(e: KeyboardEvent, where: Where, parent = 'root'): void {
  if ((e.target as HTMLElement).closest('input, textarea, mr-select, button:not(.f-tile), a') && !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
  const l = pick.items(), one = l.length === 1 ? l[0] : undefined, c = e.ctrlKey || e.metaKey, k = e.key.length === 1 ? e.key.toLowerCase() : e.key, done = () => e.preventDefault();
  const wide = () => { const g = (e.currentTarget as HTMLElement).querySelector<HTMLElement>('.f-tile.on')?.parentElement ?? (e.currentTarget as HTMLElement).querySelector('.f-grid'); return look.mode === 'list' || !g ? 1 : getComputedStyle(g).gridTemplateColumns.split(' ').length; };
  const step = (n: number) => { done(); const id = pick.move(n, e.shiftKey); requestAnimationFrame(() => { const el = document.querySelector<HTMLElement>(`.f-items [data-key="${id}"]`); el?.focus({ preventScroll: true }); el?.scrollIntoView({ block: 'nearest' }); }); };
  if (k === 'ArrowRight' && look.mode === 'grid') step(1); else if (k === 'ArrowLeft' && look.mode === 'grid') step(-1); else if (k === 'ArrowDown') step(wide()); else if (k === 'ArrowUp') step(-wide());
  else if (k === 'Enter' && one) { done(); if (c && one.kind === 'folder' && !inVault(one)) location.hash = `#/folder/${one.id}`; else a.openItem(one); } else if (k === ' ' && one && a.canShow(one)) { done(); a.lookAt(one); }
  else if (k === 'Delete' && l.length) { done(); void (where === 'bin' ? a.forget(l) : a.bin(l)); } else if (k === 'Escape') pick.done(); else if (k === 'F2' && one) { done(); void a.rename(one); }
  else if (k === 'Backspace' && where === 'files') { done(); history.back(); }
  else if (c && k === 'a') { done(); pick.all(); } else if (c && k === 'c' && l.length && !getSelection()?.toString()) { done(); a.cut(l, false); } else if (c && k === 'x' && l.length) { done(); a.cut(l, true); } else if (c && k === 'v' && where === 'files') { done(); void a.paste(parent); }
  else if (c && k === 's' && l.length) { done(); void a.download(l); } else if (c && k === 'e' && l.length) { done(); e.stopPropagation(); a.exportThem(l); }
  else if (!c && !e.altKey && e.shiftKey && where === 'files' && ['f', 't', 'u', 'i'].includes(k)) { done(); if (k === 'f') void a.newFolder(parent); else if (k === 't') void a.newText(parent); else a.choose(parent, k === 'u' ? 'files' : 'folder'); }
  else if (!c && !e.altKey && !e.shiftKey && where !== 'bin' && l.length && k === 's') { done(); void a.star(l); } else if (!c && !e.altKey && !e.shiftKey && where !== 'bin' && l.length && k === 'z') { done(); void a.move(l); } else if (!c && !e.altKey && !e.shiftKey && k === 'i') { done(); a.details(); }
}

// ---- The bars above the files ----
export const viewSwitch = (): TemplateResult => html`${selectButton()}<div class="seg f-seg" role="group" aria-label=${tp('View', '檢視')}>${([['list', 'view_list', tp('List', '列表')], ['grid', 'grid_view', tp('Grid', '格仔')]] as const).map(([m, i, n]) => html`<button aria-pressed=${String(look.mode === m)} aria-label=${n} title=${n} @click=${() => setLook({ mode: m })}>${plain() ? n : icon(i)}</button>`)}</div>`;
export function filters(all: Item[]): TemplateResult {
  const has = new Set(all.map((x) => (x.kind === 'folder' ? 'folder' : groupOf(x.name)))), set = (p: Partial<typeof filter>) => { Object.assign(filter, p); redraw(); }, any = filter.type || filter.state || filter.when;
  return html`<div class="f-filters">${select(tp('Type', '類型'), filter.type, [['', tp('Any type', '任何類型')], ['folder', tp('Folders', '資料夾')], ...(Object.entries(GROUPS).filter(([g]) => has.has(g as Group) || filter.type === g).map(([g, s]) => [g, tp(s.en, s.yue)] as [string, string]))], (v) => set({ type: v as typeof filter.type }))}
    ${select(tp('Changed', '改過'), filter.when, [['', tp('Any time', '任何時間')], ['1', tp('Last day', '呢一日')], ['7', tp('Last 7 days', '呢 7 日')], ['30', tp('Last 30 days', '呢 30 日')], ['365', tp('Last year', '呢一年')]], (v) => set({ when: v }))}
    ${select(tp('Upload', '上載'), filter.state, [['', tp('Any state', '任何狀態')], ...(['up', 'go', 'not', 'bad'] as const).map((d) => [d, NAMES[d]()] as [string, string])], (v) => set({ state: v as '' | Dot }))}
    ${any ? btn(tp('Clear', '清除'), () => { clearFilters(); redraw(); }, { kind: 'text', icon: 'filter_alt_off' }) : nothing}<span class="f-gap"></span>
    ${look.mode === 'grid' ? select(tp('Sort by', '排序'), `${look.sort}${look.down ? ' down' : ''}`, [['name', tp('Name, A to Z', '名，A 到 Z')], ['name down', tp('Name, Z to A', '名，Z 到 A')], ['mtime down', tp('Newest first', '最新行先')], ['mtime', tp('Oldest first', '最舊行先')], ['size down', tp('Largest first', '最大行先')], ['size', tp('Smallest first', '最細行先')], ['type', tp('Type', '類型')]], (v) => { const [s, d] = v.split(' '); setLook({ sort: s as Sort, down: !!d }); }) : nothing}</div>`;
}
/** The filters, or what can be done with what is picked. Both keep the same room: if the files moved at the first
 *  press, the second press of a double click would land beside them. */
export const bars = (where: Where, all: Item[]): TemplateResult => html`<div class="f-bars ${picking() ? 'picked' : ''}">${filters(all)}${picking() ? pickedBar(where) : nothing}</div>`;
/** A press on the page itself, beside everything in it. A button that is gone after its press still counts as one. */
export const beside = (e: Event): boolean => !e.composedPath().some((x) => x instanceof Element && x.matches('button, a, input, mr-select, .f-bars, .f-tools, .f-info, .f-tile, .f-row'));
const picking = () => pick.choosing() || !!pick.count();
/** Begins picking without a keyboard or a mouse. It is there wherever files are. */
export const selectButton = (): TemplateResult => iconBtn('checklist', tp('Select', '揀'), pick.begin);
function pickedBar(where: Where): TemplateResult {
  const l = pick.items(), all = a.menuFor(l, where), want = where === 'bin' ? ['restore_from_trash', 'delete_forever'] : ['info', 'link', 'download', 'ios_share', 'folder_zip', 'drive_file_move', 'star', 'delete'];
  return html`<div class="f-picked" role="toolbar" aria-label=${tp('With what is picked', '對揀咗嘅嘢')}>${iconBtn('close', tp('Pick nothing', '唔揀'), pick.done)}<strong>${l.length ? tp(`${l.length} picked`, `揀咗 ${l.length} 樣`) : tp('Press what you want', '撳你想要嘅')}</strong>${l.length < pick.around().length ? iconBtn('select_all', tp('Select all', '全部揀晒'), pick.all) : nothing}${!l.length ? nothing : all.filter((m) => want.includes(m.icon ?? '')).map((m) => iconBtn(m.icon!, m.label, m.run))}${!l.length ? nothing : iconBtn('more_vert', tp('More', '更多'), (e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); contextMenu(r.left, r.bottom, all, '', menuHead(l)); })}</div>`;
}
const crumbs = (path: Crumb[]) => html`<nav class="f-path" aria-label=${tp('Folder', '資料夾')}>${[{ id: 'root', name: hereName() }, ...path].map((c, i, l) => { const drop = onto({ id: c.id, kind: 'folder' } as Item); return html`${i ? (plain() ? ' / ' : icon('chevron_right')) : nothing}${i === l.length - 1 ? html`<h1 ?data-user-text=${c.id !== 'root' || hereNamed()}>${c.name}</h1>` : html`<a class=${over === c.id ? 'over' : ''} href=${c.id === 'root' ? '#/files' : `#/files/${c.id}`} ?data-user-text=${c.id !== 'root' || hereNamed()} @dragover=${drop.enter ?? nothing} @dragleave=${drop.leave ?? nothing} @drop=${drop.drop ?? nothing}>${c.name}</a>`}`; })}</nav>`;

let above = false;
export function folderPage(id = 'root'): TemplateResult {
  const s = folder(id), v = s.value;
  if (s.error && !v) return html`<div class="f-page"><div class="f-none"><h1>${tp('That folder is not here', '搵唔到呢個資料夾')}</h1><p>${s.error.message}</p><a class="h-pill" href="#/files">${tp('To my files', '返去我的檔案')}</a></div></div>`;
  if (!v) return html`<div class="f-page"><div class="f-none" aria-busy="true">${tp('Opening', '打開緊')}</div></div>`;
  const shown = sieve(v.items), inside = files(shown, { where: 'files', key: `folder ${id}`, parent: id, empty: v.items.length ? html`<p>${tp('Nothing here fits those filters.', '冇嘢啱呢啲篩選。')}</p>${btn(tp('Clear them', '清除'), () => { clearFilters(); redraw(); }, { kind: 'tonal' })}` : html`<span class="f-ic big" data-tone="folder">${icon('upload_file')}</span><h2>${tp('Drop files here', '將檔案掉嚟呢度')}</h2><p>${tp('Or press New. They are locked on this device before anything leaves it.', '或者撳「新增」。喺呢部機鎖好先會送出去。')}</p>${btn(tp('Add files', '加檔案'), () => a.choose(id, 'files'), { important: true, icon: 'add' })}` }); // first, so the bar knows what is still picked
  return html`<div class="f-page ${a.panelOpen() ? 'with-info' : ''} ${above ? 'above' : ''}" data-folder=${id} @click=${(e: MouseEvent) => { if (beside(e)) pick.clear(); }} @contextmenu=${(e: MouseEvent) => { if ((e.target as HTMLElement).closest('.f-info, .f-tile, .f-row, input, a')) return; e.preventDefault(); e.stopPropagation(); pick.clear(); contextMenu(e.clientX, e.clientY, a.menuFor([], 'files', id)); }}
    @dragover=${(e: DragEvent) => { if (!e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); if (!above) { above = true; redraw(); } }} @dragleave=${(e: DragEvent) => { if (above && !(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) { above = false; redraw(); } }} @drop=${(e: DragEvent) => { if (!e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); e.stopPropagation(); above = false; redraw(); void a.dropped(id, e.dataTransfer); }}>
    <section class="f-sheet"><header class="f-head">${crumbs(v.path)}<div class="f-tools">${id === 'root' ? nothing : html`${iconBtn('ios_share', tp('Export this folder', '匯出呢個資料夾'), () => a.exportThem([v.folder]))}${iconBtn('more_vert', tp('More for this folder', '呢個資料夾嘅更多'), (e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); contextMenu(r.left, r.bottom, a.menuFor([v.folder], 'list'), '', menuHead([v.folder])); })}`}${iconBtn('info', a.panelOpen() && !a.slim() ? tp('Hide details', '收埋詳情') : tp('Show details', '顯示詳情'), () => a.details())}${viewSwitch()}</div></header>${safetyLine()}${firstKey(v.items.length > 0)}
      ${bars('files', v.items)}
      ${inside}
      ${above ? html`<div class="f-drop" aria-hidden="true">${icon('lock')}<strong>${tp('Let go to lock and keep them here', '放手就鎖好擺喺度')}</strong></div>` : nothing}</section>
    ${a.panelOpen() ? detailsPanel(v.items, v.folder) : nothing}</div>`;
}
export { placeIcon, placeName, sieve };
