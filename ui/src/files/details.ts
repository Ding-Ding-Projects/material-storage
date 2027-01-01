// The panel beside the files: what the picked one is, where its copies are, what others can see of it,
// and its older versions.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, iconBtn, plain } from '../c';
import { tp } from '../i18n';
import { formatTime, contextMenu } from '../ui';
import { bytes } from '../kit/format';
import type { Item, Place } from './client';
import { act, folder, full, me, places } from './state';
import { hereName } from './my-drives';
import { openModal, type Modal } from '../modal';
import * as pick from './pick';
import { details, exportThem, go, menuFor, openItem, share, star, bin } from './actions';
import { iconFor, toneFor } from './kinds';
import { hrefOf, inside, NOOK } from './nook';
import { view } from './viewer';

export const placeName = (p: Pick<Place, 'kind' | 'dir' | 'base'>): string => (p.kind === 'github' ? 'GitHub' : p.kind === 'dockerhub' ? 'Docker Hub' : p.kind === 'quay' ? 'Quay.io' : p.kind === 'huggingface' ? 'Hugging Face' : p.kind === 'telegram' ? 'Telegram' : p.kind === 'radicle' ? 'Radicle' : p.kind === 'host' ? tp('Your own host', '你自己部機') : tp('A folder', '資料夾'));
export const placeIcon = (k: Place['kind']): string => ({ github: 'code', dockerhub: 'deployed_code', quay: 'anchor', huggingface: 'mood', telegram: 'send', radicle: 'hub', host: 'dns', folder: 'hard_drive' })[k];
const row = (i: string, a: unknown, b: unknown, bad = false) => html`<div class="f-fact ${bad ? 'bad' : ''}">${plain() ? nothing : icon(i)}<span>${a}</span><small>${b}</small></div>`;

const addPlace = async (e: Event) => { const at = e.currentTarget as Element; (await import('./places-page')).connectHere(at); };
let sheet: Modal | undefined;
/** The same details over the page, where there is no room beside the files. */
export function detailsSheet(only?: Item): void {
  sheet?.close(); const at = /^#\/files\/([^/?]+)/.exec(location.hash)?.[1] ?? 'root', close = () => sheet?.close();
  sheet = openModal(() => detailsPanel(pick.around(), folder(at).value?.folder, only), { label: tp('Details', '詳情'), className: 'sheet f-details', onClose: () => { sheet = undefined; removeEventListener('hashchange', close); } });
  addEventListener('hashchange', close);
}
export function detailsPanel(list: Item[], here?: Item, only?: Item): TemplateResult {
  const l = only ? [only] : pick.items(), one = l.length === 1 ? l[0] : l.length ? undefined : here;
  const head = (title: string, i: string, tone: string) => html`<header>${plain() ? nothing : html`<span class="f-ic" data-tone=${tone}>${icon(i)}</span>`}<h2>${title}</h2>${iconBtn('close', tp('Close details', '閂咗詳情'), () => (sheet ? sheet.close() : details(false)))}</header>`;
  if (!one) { if (!l.length) return html`<aside class="f-info" aria-label=${tp('Details', '詳情')}>${head(tp('Details', '詳情'), 'info', 'grey')}<p class="muted">${tp('Pick something to see more about it.', '揀樣嘢就睇到多啲。')}</p></aside>`; const size = l.reduce((n, x) => n + x.size, 0); return html`<aside class="f-info" aria-label=${tp('Details', '詳情')}>${head(tp(`${l.length} picked`, `揀咗 ${l.length} 樣`), 'select_check_box', 'blue')}<div class="f-stack">${l.slice(0, 4).map((x) => html`<f-thumb .file=${x}></f-thumb>`)}</div>${row('data_usage', tp('Together', '總共'), bytes(size))}<div class="row wrap">${l.some(inside) ? nothing : btn(tp('Share', '分享'), () => share(l), { kind: 'tonal', icon: 'link' })}${btn(tp('Export', '匯出'), () => exportThem(l), { kind: 'tonal', icon: 'ios_share' })}${btn(tp('Bin', '垃圾桶'), () => void bin(l), { kind: 'text', icon: 'delete' })}</div></aside>`; }
  const top = one.id === 'root' || one.id === NOOK, x = top ? null : full(one.id).value;
  if (top || !x) return html`<aside class="f-info" aria-label=${tp('Details', '詳情')}>${head(one.id === 'root' ? hereName() : one.id === NOOK ? tp('Private vault', '私人夾萬') : one.name, one.id === NOOK ? 'encrypted' : 'home_storage', 'folder')}${row('folder_open', tp('Here', '呢度'), tp(list.length === 1 ? '1 item' : `${list.length} items`, `${list.length} 樣嘢`))}<p class="muted">${tp('Pick something to see more about it.', '揀樣嘢就睇到多啲。')}</p></aside>`;
  const w = x.where, on = places().filter((p) => !p.off);
  return html`<aside class="f-info" aria-label=${tp('Details', '詳情')} data-key=${x.id}>${head(x.name, iconFor(x), toneFor(x))}
    ${x.kind === 'file' ? html`<button class="f-big" aria-label=${tp(`Open ${x.name}`, `打開 ${x.name}`)} @click=${() => openItem(x)}><f-thumb .file=${x}></f-thumb></button>` : nothing}
    <div class="row wrap f-quick">${x.kind === 'file' ? nothing : btn(tp('Open', '打開'), () => go(x.id), { kind: 'tonal', icon: 'folder_open' })}${inside(x) ? nothing : btn(tp('Share', '分享'), () => share([x]), { kind: 'tonal', icon: 'link' })}${btn(tp('Export', '匯出'), () => exportThem([x]), { kind: 'outlined', icon: 'ios_share' })}${iconBtn(x.star ? 'star' : 'star_border', x.star ? tp('Take the star off', '除咗粒星') : tp('Star', '加星'), () => void star([x]))}${iconBtn('more_vert', tp('More', '更多'), (e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); contextMenu(r.left, r.bottom, menuFor([x], 'list')); })}</div>
    ${x.note ? html`<p class="f-note" data-user-text>${x.note}</p>` : nothing}${x.tags.length ? html`<p class="f-tags">${x.tags.map((g) => html`<span class="badge" data-user-text>${g}</span>`)}</p>` : nothing}
    ${x.kind === 'file' ? html`<section><h3>${tp('Where it is', '擺咗喺邊')}</h3>${row('computer', tp('This device', '呢部機'), !w || w.here >= w.packs ? tp('all of it', '全部') : w.here ? tp('a part', '一部分') : tp('not kept here', '冇留喺度'))}
      ${on.map((p) => { const n = w?.places[p.id] ?? 0, ok = !w?.packs || n >= w.packs; return row(placeIcon(p.kind), placeName(p), p.away ? tp('another device sees to it', '另一部機睇住') : p.trouble ? tp('has a problem', '有啲問題') : ok ? tp('there', '喺度') : n ? `${Math.round((n / w!.packs) * 100)}%` : tp('not yet', '未送到'), !!p.trouble); })}
      ${on.length ? nothing : html`<p class="muted">${tp('Only on this device. Connect a storage place so a lost device loses nothing.', '淨係喺呢部機。接駁個儲存地方，冇咗部機都唔怕。')} </p>${btn(tp('Connect one', '接駁'), (e) => void addPlace(e), { kind: 'text', icon: 'add_link' })}`}</section>
    <section><h3>${tp('What others can see', '其他人見到乜')}</h3><p class="muted">${tp('Blocks of random bytes with random names. Not the file name, its real size or its folder.', '一嚿嚿亂碼，連個名都係亂嘅。睇唔到檔名、真正大細同資料夾。')}</p></section>` : nothing}
    <section><h3>${tp('About it', '關於佢')}</h3>${row('data_usage', tp('Size', '大細'), x.kind === 'file' ? bytes(x.size) : tp(`${bytes(x.inside.size)} in ${x.inside.files} ${x.inside.files === 1 ? 'file' : 'files'}`, `${x.inside.files} 個檔案，${bytes(x.inside.size)}`))}${row('schedule', tp('Changed', '改過'), formatTime(x.mtime))}${row('folder', tp('In', '喺'), html`<a href=${inside(x) ? hrefOf(x.path.at(-2)?.id ?? NOOK) : x.path.length > 1 ? `#/files/${x.path.at(-2)!.id}` : '#/files'} data-user-text>${x.path.length > 1 ? x.path.at(-2)!.name : inside(x) ? tp('Private vault', '私人夾萬') : hereName()}</a>`)}</section>
    ${x.history && x.history.length > 1 ? html`<section><h3>${tp('Versions', '版本')}</h3>${x.history.map((v) => html`<div class="f-fact"><span>${formatTime(v.at)}<small>${bytes(v.size)}${v.device ? `, ${v.device}` : ''}</small></span>${v.now ? html`<span class="badge">${tp('Now', '而家')}</span>` : html`${iconBtn('visibility', tp('Look at it', '睇下'), () => view(x, undefined, false, v.id))}${btn(tp('Bring back', '攞返'), () => void act('bringBack', { id: x.id, version: v.id }, tp('That version is back. The other one is kept.', '嗰個版本返咗嚟，另一個照留。')), { kind: 'text' })}`}</div>`)}</section>` : nothing}
    ${me().copies && on.length && on.length < me().copies! ? html`<p class="muted">${tp(`You asked for ${me().copies} copies and have ${on.length} ${on.length === 1 ? 'place' : 'places'}.`, `你想要 ${me().copies} 份副本，而家得 ${on.length} 個地方。`)} </p>${btn(tp('Add one', '加一個'), (e) => void addPlace(e), { kind: 'text', icon: 'add_link' })}` : nothing}</aside>`;
}
