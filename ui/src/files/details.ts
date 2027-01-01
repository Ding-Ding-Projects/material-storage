// The panel beside the files: what the picked one is, where its copies are, what others can see of it,
// and its older versions.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, iconBtn, plain } from '../c';
import { tp } from '../i18n';
import { formatTime, contextMenu } from '../ui';
import { bytes } from '../kit/format';
import type { AtPlace, Full, Item, Place, Stand } from './client';
import { act, EXTRA, folder, full, me, places } from './state';
import { openModal, type Modal } from '../modal';
import * as pick from './pick';
import { details, exportThem, go, menuFor, openItem, share, star, bin } from './actions';
import { iconFor, toneFor } from './kinds';
import { nameOf, named, Pair, reason, when, wordFor } from './safety';
import { view } from './viewer';

export const placeName = (p: Pick<Place, 'kind' | 'dir' | 'base'>): string => (p.kind === 'github' ? 'GitHub' : p.kind === 'dockerhub' ? 'Docker Hub' : p.kind === 'quay' ? 'Quay.io' : p.kind === 'huggingface' ? 'Hugging Face' : p.kind === 'telegram' ? 'Telegram' : p.kind === 'radicle' ? 'Radicle' : p.kind === 'host' ? tp('Your own host', '你自己部機') : tp('A folder', '資料夾'));
export const placeIcon = (k: Place['kind']): string => ({ github: 'code', dockerhub: 'deployed_code', quay: 'anchor', huggingface: 'mood', telegram: 'send', radicle: 'hub', host: 'dns', folder: 'hard_drive' })[k];
const row = (i: string, a: unknown, b: unknown, bad = false) => html`<div class="f-fact ${bad ? 'bad' : ''}">${plain() ? nothing : icon(i)}<span>${a}</span><small>${b}</small></div>`;

const addPlace = async (e: Event) => { const at = e.currentTarget as Element; (await import('./places-page')).connectHere(at); };
let sheet: Modal | undefined;
const leave = (): void => (sheet ? sheet.close() : details(false));
/** The same details over the page, where there is no room beside the files. */
export function detailsSheet(only?: Item): void {
  sheet?.close(); const at = /^#\/files\/([^/?]+)/.exec(location.hash)?.[1] ?? 'root', close = () => sheet?.close();
  sheet = openModal(() => detailsPanel(pick.around(), folder(at).value?.folder, only), { label: tp('Details', '詳情'), className: 'sheet f-details', onClose: () => { sheet = undefined; removeEventListener('hashchange', close); } });
  addEventListener('hashchange', close);
}
export function detailsPanel(list: Item[], here?: Item, only?: Item): TemplateResult {
  const l = only ? [only] : pick.items(), one = l.length === 1 ? l[0] : l.length ? undefined : here;
  const head = (title: string, i: string, tone: string) => html`<header>${plain() ? nothing : html`<span class="f-ic" data-tone=${tone}>${icon(i)}</span>`}<h2 data-user-text>${title}</h2>${iconBtn('close', tp('Close details', '閂咗詳情'), leave)}</header>`;
  if (!one) { if (!l.length) return html`<aside class="f-info" aria-label=${tp('Details', '詳情')}>${head(tp('Details', '詳情'), 'info', 'grey')}<p class="muted">${tp('Pick something to see more about it.', '揀樣嘢就睇到多啲。')}</p></aside>`; const size = l.reduce((n, x) => n + x.size, 0); return html`<aside class="f-info" aria-label=${tp('Details', '詳情')}>${head(tp(`${l.length} picked`, `揀咗 ${l.length} 樣`), 'select_check_box', 'blue')}<div class="f-stack">${l.slice(0, 4).map((x) => html`<f-thumb .file=${x}></f-thumb>`)}</div>${row('data_usage', tp('Together', '總共'), bytes(size))}<div class="row wrap">${btn(tp('Share', '分享'), () => share(l), { kind: 'tonal', icon: 'link' })}${btn(tp('Export', '匯出'), () => exportThem(l), { kind: 'tonal', icon: 'ios_share' })}${btn(tp('Bin', '垃圾桶'), () => void bin(l), { kind: 'text', icon: 'delete' })}</div></aside>`; }
  const x = one.id === 'root' ? null : full(one.id).value;
  if (one.id === 'root' || !x) return html`<aside class="f-info" aria-label=${tp('Details', '詳情')}>${head(one.id === 'root' ? tp('My files', '我的檔案') : one.name, 'home_storage', 'folder')}${row('folder_open', tp('Here', '呢度'), tp(list.length === 1 ? '1 item' : `${list.length} items`, `${list.length} 樣嘢`))}<p class="muted">${tp('Pick something to see more about it.', '揀樣嘢就睇到多啲。')}</p></aside>`;
  return html`<aside class="f-info" aria-label=${tp('Details', '詳情')} data-key=${x.id}>${detailsOf(x, leave)}</aside>`;
}
// ---- Where the copies of one file are ----
const PART = (p: AtPlace): Pair => [`${p.parts} of ${p.of} parts${p.size ? `, ${Math.floor((p.bytes / p.size) * 100)}%` : ''}`, `${p.of} 份有 ${p.parts} 份${p.size ? `，${Math.floor((p.bytes / p.size) * 100)}%` : ''}`];
/** The head of it: safe or not, and what is still missing. */
function verdict(x: Full): TemplateResult | typeof nothing {
  const s = x.stand as Stand | undefined, w = wordFor(x); if (!s || !w) return nothing;
  const each = x.where?.each ?? {}, safe = s.s === 'safe' || s.s === 'spread', p = s.place ? each[s.place] : undefined, n = nameOf(places().find((y) => y.id === s.place)), at = named(s.at, places()), since = s.at.map((id) => each[id]?.since ?? 0), t = s.s === 'safe' && since.length && since.every(Boolean) ? when(Math.min(...since)) : undefined;
  const head: Pair = safe ? ['Safe', '穩陣'] : s.s === 'check' ? ['Checking', '睇緊'] : ['Not safe yet', '仲未穩陣'];
  const text: Pair = s.s === 'safe' ? [`At ${at[0]}${t ? `, ${t[0]}` : ''}`, `喺 ${at[1]}${t ? `，${t[1]}` : ''}`] : p && p.parts && !p.here ? [`${p.parts} of ${p.of} parts are at ${n[0]}. The file list follows last.`, `${p.of} 份有 ${p.parts} 份到咗 ${n[1]}，檔案清單最後先送。`] : p?.here ? [`All parts are at ${n[0]}. The file list is still missing.`, `份份都到咗 ${n[1]}，爭張檔案清單。`] : w.text;
  return html`<div class="up-verdict ${safe ? 'ok' : w.tone === 'no' ? 'no' : 'me'}">${plain() ? nothing : icon(safe ? 'check' : w.icon)}<span class="up-text"><b>${tp(...head)}</b><span>${tp(...text)}</span></span></div>`;
}
/** What is at one place, in words. Only what the place itself said counts. */
function atPlace(p: Place, x: Full): Pair {
  const e = x.where?.each?.[p.id], s = x.stand as Stand | undefined;
  if (p.away) return ['Another device sees to it', '另一部機睇住']; if (!e) return ['Checking', '睇緊'];
  if (e.safe) { const t = e.since ? when(e.since) : undefined; return t ? [`Safe since ${t[0]}`, `${t[1]} 起穩陣`] : ['Safe', '穩陣']; }
  if (EXTRA.includes(p.kind) && e.here) return ['Its parts are there', '佢嘅份都喺度']; if (p.kind === 'radicle') return ['Only for starred files', '淨係放加星嘅檔案'];
  if (e.why && e.error && (e.error.signIn || e.error.full || !e.error.again)) { const r = reason(e.why, places().find((y) => y.id === e.whyAt) ?? p); return [`Not sent: ${r[0]}`, `未送到：${r[1]}`]; }
  if (!e.known && s?.s === 'check') return ['Checking', '睇緊']; if (e.here && e.of) return ['All parts, file list still missing', '份份都到咗，爭張檔案清單']; if (e.parts) return PART(e);
  const first = (s?.next?.place ?? s?.place) !== p.id ? places().find((y) => y.id === (s?.next?.place ?? s?.place)) : undefined, n = nameOf(first);
  if (s?.done) return ['Not needed there', '嗰度唔使放']; return first ? [`Waiting, comes after ${n[0]}`, `等緊，${n[1]} 之後先到`] : ['Waiting', '等緊'];
}
const ON: Record<string, string> = { ok: 'ok', no: 'bad' };
/** Everything about one file or folder, for the panel beside the files and for the sheet of a phone. */
export function detailsOf(x: Full, close: () => void): TemplateResult {
  const w = x.where, on = places().filter((p) => !p.off);
  return html`<header>${plain() ? nothing : html`<span class="f-ic" data-tone=${toneFor(x)}>${icon(iconFor(x))}</span>`}<h2 data-user-text>${x.name}</h2>${iconBtn('close', tp('Close details', '閂咗詳情'), close)}</header>${x.kind === 'file' ? verdict(x) : nothing}
    ${x.kind === 'file' ? html`<button class="f-big" aria-label=${tp(`Open ${x.name}`, `打開 ${x.name}`)} @click=${() => openItem(x)}><f-thumb .file=${x}></f-thumb></button>` : nothing}
    <div class="row wrap f-quick">${x.kind === 'file' ? nothing : btn(tp('Open', '打開'), () => go(x.id), { kind: 'tonal', icon: 'folder_open' })}${btn(tp('Share', '分享'), () => share([x]), { kind: 'tonal', icon: 'link' })}${btn(tp('Export', '匯出'), () => exportThem([x]), { kind: 'outlined', icon: 'ios_share' })}${iconBtn(x.star ? 'star' : 'star_border', x.star ? tp('Take the star off', '除咗粒星') : tp('Star', '加星'), () => void star([x]))}${iconBtn('more_vert', tp('More', '更多'), (e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); contextMenu(r.left, r.bottom, menuFor([x], 'list')); })}</div>
    ${x.note ? html`<p class="f-note" data-user-text>${x.note}</p>` : nothing}${x.tags.length ? html`<p class="f-tags">${x.tags.map((g) => html`<span class="badge" data-user-text>${g}</span>`)}</p>` : nothing}
    ${x.kind === 'file' ? html`<section><h3>${tp('Where it is', '擺咗喺邊')}</h3>${row('computer', tp('This device', '呢部機'), !w || w.here >= w.packs ? tp('All of it, locked', '成個喺度，鎖住咗') : w.here ? tp('A part of it. The rest is fetched when you open it.', '有一部分，其餘開嘅時候先攞。') : tp('Not here. Fetched when you open it.', '唔喺度，開嘅時候先攞。'))}
      ${on.map((p) => { const e = w?.each?.[p.id], t = atPlace(p, x), tone = e?.safe ? 'ok' : t[0].startsWith('Not sent') ? 'no' : ''; return html`<div class="f-fact wide ${ON[tone] ?? ''}">${plain() ? nothing : icon(placeIcon(p.kind))}<span>${placeName(p)}</span><small>${tp(...t)}</small></div>`; })}
      ${on.length ? html`<p class="muted">${tp('A file is safe at a place once all its parts and the list that names it have arrived there.', '一個檔案嘅每一份，同埋寫住佢個名嘅清單都到咗，先算喺嗰度穩陣。')}</p>` : nothing}
      ${on.length ? nothing : html`<p class="muted">${tp('Only on this device. Connect a storage place so a lost device loses nothing.', '淨係喺呢部機。接駁個儲存地方，冇咗部機都唔怕。')} </p>${btn(tp('Connect one', '接駁'), (e) => void addPlace(e), { kind: 'text', icon: 'add_link' })}`}</section>
    <section><h3>${tp('What others can see', '其他人見到乜')}</h3><p class="muted">${tp('Blocks of random bytes with random names. Not the file name, its real size or its folder.', '一嚿嚿亂碼，連個名都係亂嘅。睇唔到檔名、真正大細同資料夾。')}</p></section>` : nothing}
    <section><h3>${tp('About it', '關於佢')}</h3>${row('data_usage', tp('Size', '大細'), x.kind === 'file' ? bytes(x.size) : tp(`${bytes(x.inside.size)} in ${x.inside.files} ${x.inside.files === 1 ? 'file' : 'files'}`, `${x.inside.files} 個檔案，${bytes(x.inside.size)}`))}${row('schedule', tp('Changed', '改過'), formatTime(x.mtime))}${row('folder', tp('In', '喺'), html`<a href=${x.path.length > 1 ? `#/files/${x.path.at(-2)!.id}` : '#/files'} data-user-text>${x.path.length > 1 ? x.path.at(-2)!.name : tp('My files', '我的檔案')}</a>`)}</section>
    ${x.history && x.history.length > 1 ? html`<section><h3>${tp('Versions', '版本')}</h3>${x.history.map((v) => html`<div class="f-fact"><span>${formatTime(v.at)}<small>${bytes(v.size)}${v.device ? `, ${v.device}` : ''}</small></span>${v.now ? html`<span class="badge">${tp('Now', '而家')}</span>` : html`${iconBtn('visibility', tp('Look at it', '睇下'), () => view(x, undefined, false, v.id))}${btn(tp('Bring back', '攞返'), () => void act('bringBack', { id: x.id, version: v.id }, tp('That version is back. The other one is kept.', '嗰個版本返咗嚟，另一個照留。')), { kind: 'text' })}`}</div>`)}</section>` : nothing}
    ${me().copies && on.length && on.length < me().copies! ? html`<p class="muted">${tp(`You asked for ${me().copies} copies and have ${on.length} ${on.length === 1 ? 'place' : 'places'}.`, `你想要 ${me().copies} 份副本，而家得 ${on.length} 個地方。`)} </p>${btn(tp('Add one', '加一個'), (e) => void addPlace(e), { kind: 'text', icon: 'add_link' })}` : nothing}`;
}
