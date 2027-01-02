// The panel beside the files: what the picked one is, where its copies are, what others can see of it,
// and its older versions.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, iconBtn, plain } from '../c';
import { tp } from '../i18n';
import { formatTime, contextMenu } from '../ui';
import { bytes } from '../kit/format';
import type { AtPlace, FolderStand, Full, Item, Place, Stand } from './client';
import { about, act, EXTRA, folder, full, me, places } from './state';
import { bigDot, dotFrom, dotKey, dotPicture, fresh, menuHead } from './dot';
import { openLeave, question } from './leave';
import { hereName } from './my-drives';
import { openModal, type Modal } from '../modal';
import * as pick from './pick';
import { choose, details, exportThem, go, menuFor, openItem, share, star, bin } from './actions';
import { iconFor, kindOf, toneFor } from './kinds';
import { ADD, nameOf, named, Pair, reason, ruined, when, wordFor } from './safety';
import { hrefOf, inside, NOOK } from './nook';
import { view } from './viewer';

export const placeName = (p: Pick<Place, 'kind' | 'dir' | 'base'>): string => (p.kind === 'github' ? 'GitHub' : p.kind === 'dockerhub' ? 'Docker Hub' : p.kind === 'quay' ? 'Quay.io' : p.kind === 'huggingface' ? 'Hugging Face' : p.kind === 'telegram' ? 'Telegram' : p.kind === 'radicle' ? 'Radicle' : p.kind === 'host' ? tp('Your own host', '你自己部機') : tp('A folder', '資料夾'));
export const placeIcon = (k: Place['kind']): string => ({ github: 'code', dockerhub: 'deployed_code', quay: 'anchor', huggingface: 'mood', telegram: 'send', radicle: 'hub', host: 'dns', folder: 'hard_drive' })[k];
const row = (i: string, a: unknown, b: unknown, bad = false) => html`<div class="f-fact ${bad ? 'bad' : ''}">${plain() ? nothing : icon(i)}<span>${a}</span><small>${b}</small></div>`;

const addPlace = async (e: Event) => { const at = e.currentTarget as Element; (await import('./places-page')).connectHere(at); };
let sheet: Modal | undefined;
const leave = (): void => (sheet ? sheet.close() : details(false));
/** The same details over the page, where there is no room beside the files. */
export function detailsSheet(only?: Item | Item[] | string): void {
  const was = sheet; sheet = undefined; was?.close(); const at = /^#\/files\/([^/?]+)/.exec(location.hash)?.[1] ?? 'root', close = () => mine.close();
  sheet = openModal(() => detailsPanel(pick.around(), folder(at).value?.folder, only), { label: tp('More info', '更多資料'), className: 'sheet f-details', onClose: () => { if (sheet === mine) sheet = undefined; removeEventListener('hashchange', close); } }); const mine = sheet;
  addEventListener('hashchange', close);
}
export function detailsPanel(list: Item[], here?: Item, only?: Item | Item[] | string): TemplateResult {
  if (typeof only === 'string') return oneById(only);
  const l = only ? [only].flat() : pick.items(), one = l.length === 1 ? l[0] : l.length ? undefined : here;
  const head = (title: string, i: string, tone: string) => html`<header>${plain() ? nothing : html`<span class="f-ic" data-tone=${tone}>${icon(i)}</span>`}<h2>${title}</h2>${iconBtn('close', tp('Close details', '閂咗詳情'), leave)}</header>`;
  if (!one) { if (!l.length) return html`<aside class="f-info" aria-label=${tp('More info', '更多資料')}>${head(tp('More info', '更多資料'), 'info', 'grey')}<p class="muted">${tp('Pick something to see more about it.', '揀樣嘢就睇到多啲。')}</p></aside>`; return html`<aside class="f-info" aria-label=${tp('More info', '更多資料')}>${head(tp(`${l.length} picked`, `揀咗 ${l.length} 樣`), 'select_check_box', 'blue')}${manyOf(l)}</aside>`; }
  const top = one.id === 'root' || one.id === NOOK, x = top ? null : full(one.id).value;
  if (top || !x) return html`<aside class="f-info" aria-label=${tp('More info', '更多資料')}>${head(one.id === 'root' ? hereName() : one.id === NOOK ? tp('Private vault', '私人夾萬') : one.name, one.id === NOOK ? 'encrypted' : 'home_storage', 'folder')}${row('folder_open', tp('Here', '呢度'), tp(list.length === 1 ? '1 item' : `${list.length} items`, `${list.length} 樣嘢`))}<p class="muted">${tp('Pick something to see more about it.', '揀樣嘢就睇到多啲。')}</p></aside>`;
  return html`<aside class="f-info" aria-label=${tp('More info', '更多資料')} data-key=${x.id}>${detailsOf(x, leave)}</aside>`;
}
/** From a list that knows nothing but the number of the file. */
function oneById(id: string): TemplateResult {
  const s = full(id), x = s.value; if (x) return html`<aside class="f-info" aria-label=${tp('More info', '更多資料')} data-key=${x.id}>${detailsOf(x, leave)}</aside>`;
  return html`<aside class="f-info" aria-label=${tp('More info', '更多資料')}><header><h2>${tp('More info', '更多資料')}</h2>${iconBtn('close', tp('Close details', '閂咗詳情'), leave)}</header><p class="muted">${x === null ? tp('That is not here any more.', '嗰樣嘢唔喺度喇。') : s.error ? s.error.message : tp('Looking', '睇緊')}</p></aside>`;
}
const filesOf = (n: number): Pair => [n === 1 ? '1 file' : `${n} files`, `${n} 個檔案`];
const day = (a: number, b: number): string => (formatTime(a, { zone: false }).slice(0, 10) === formatTime(b, { zone: false }).slice(0, 10) ? formatTime(a) : tp(`${formatTime(a, { zone: false })} to ${formatTime(b, { zone: false })}`, `${formatTime(a, { zone: false })} 至 ${formatTime(b, { zone: false })}`));
/** Many picked ones: what they are together, each file counted once. */
function manyOf(l: Item[]): TemplateResult {
  const t = about(l.map((x) => x.id)).value, size = t?.size ?? l.reduce((n, x) => n + x.size, 0), s = t?.stand, kinds = Object.entries(t?.kinds ?? {}).sort((x, y) => y[1] - x[1]), on = places().filter((p) => !p.off), more = kinds.length - 4;
  return html`${s ? bigDot({ id: `together ${t!.files}`, kind: 'folder', name: '', stand: s } as Item) : nothing}${s?.files ? answer(s) : nothing}
    <div class="f-stack">${l.slice(0, 4).map((x) => html`<f-thumb .file=${x}></f-thumb>`)}</div>
    <div class="row wrap">${l.some(inside) ? nothing : btn(tp('Share', '分享'), () => share(l), { kind: 'tonal', icon: 'link' })}${btn(tp('Export', '匯出'), () => exportThem(l), { kind: 'tonal', icon: 'ios_share' })}${btn(tp('Bin', '垃圾桶'), () => void bin(l), { kind: 'text', icon: 'delete' })}</div>
    <section><h3>${tp('About them', '關於佢哋')}</h3>${row('data_usage', tp('Together', '總共'), bytes(size))}${t ? html`${row('description', tp('What', '有啲乜'), tp(`${filesOf(t.files)[0]}${t.folders ? `, ${t.folders} ${t.folders === 1 ? 'folder' : 'folders'}` : ''}`, `${filesOf(t.files)[1]}${t.folders ? `，${t.folders} 個資料夾` : ''}`))}
      ${kinds.length ? row('category', tp('Kind', '種類'), `${kinds.slice(0, 4).map(([k, n]) => `${k ? k.toUpperCase() : tp('no ending', '冇副檔名')} ${n}`).join(', ')}${more > 0 ? tp(` and ${more} more`, `，仲有 ${more} 種`) : ''}`) : nothing}
      ${t.newest ? row('schedule', tp('Changed', '改過'), day(t.oldest, t.newest)) : nothing}${t.in.length ? row('folder', tp('In', '喺'), t.in.slice(0, 3).map((c, i) => html`${i ? ', ' : ''}<span data-user-text>${c.id === 'root' ? hereName() : c.id === NOOK ? tp('Private vault', '私人夾萬') : c.name}</span>`)) : nothing}${row('history', tp('Versions', '版本'), String(t.versions))}` : nothing}</section>
    ${s ? perPlace(s, on) : nothing}${foot()}`;
}
/** How many files of a folder, or of many, are complete at each place. */
const perPlace = (s: FolderStand, on: Place[]): TemplateResult | typeof nothing => (!s.files || !on.length ? nothing : html`<section><h3>${tp('Where they are', '擺咗喺邊')}</h3>${on.map((p) => { const n = s.kept?.[p.id] ?? 0, all = n === s.files; return html`<div class="f-fact wide ${all ? 'ok' : ''}">${plain() ? nothing : icon(placeIcon(p.kind))}<span>${placeName(p)}</span><small>${p.away ? tp('Another device sees to it', '另一部機睇住') : all ? tp('All complete', '全部齊') : tp(`${n} of ${s.files} complete`, `${s.files} 個有 ${n} 個齊`)}</small>${p.away ? nothing : dotPicture(all ? 'up' : 'not')}</div>`; })}</section>`);
/** The same plain answer for a folder and for many. */
function answer(s: FolderStand): TemplateResult {
  const d = dotFrom(s), yes = !s.open && !s.unknown, text: Pair = yes ? (d === 'up' ? ['Every one of them is at a storage place, with the list that names it.', '個個都喺儲存地方，寫住名嘅清單都喺度。'] : ['They are safe. A further copy is still to come.', '穩陣，不過仲爭一份副本。']) : d === 'bad' ? ['Some of them need you first.', '有啲要你幫手先。'] : d === 'check' ? ['Your places are still being looked through.', '仲睇緊啲地方。'] : ['Keep the app until the dot is green.', '等粒點變綠色，唔好刪住個 app。'];
  return verdictBox(tp('Are these files safe?', '呢啲檔案穩唔穩陣？'), yes ? ['Yes', '穩陣'] : d === 'check' ? ['Checking', '睇緊'] : ['Not yet', '仲未'], text, yes, d === 'bad');
}
const verdictBox = (q: string, head: Pair, text: Pair, yes: boolean, bad: boolean): TemplateResult => html`<section><h3>${q}</h3><div class="up-verdict ${yes ? 'ok' : bad ? 'no' : 'me'}">${plain() ? nothing : icon(yes ? 'check' : bad ? 'warning' : 'schedule')}<span class="up-text"><b>${tp(...head)}</b><span>${tp(...text)}</span></span></div></section>`;
/** What the dots mean, and the question about the whole app. */
const foot = (): TemplateResult => html`<section><h3>${tp('What the dots mean', '啲點係乜意思')}</h3>${dotKey()}</section><p class="f-question">${btn(question(), openLeave, { kind: 'text', icon: 'help' })}</p>`;
// ---- Where the copies of one file are ----
const PART = (p: AtPlace): Pair => [`${p.parts} of ${p.of} parts${p.size ? `, ${Math.floor((p.bytes / p.size) * 100)}%` : ''}`, `${p.of} 份有 ${p.parts} 份${p.size ? `，${Math.floor((p.bytes / p.size) * 100)}%` : ''}`];
/** Safe or not, and what is still missing. The sheet of the iPhone says the same. */
export function verdictOf(x: Full): { head: Pair; text: Pair; safe: boolean; bad: boolean } | undefined {
  const s = x.stand as Stand | undefined, w = wordFor(x); if (!s || !w) return undefined;
  const each = x.where?.each ?? {}, safe = s.s === 'safe' || s.s === 'spread', p = s.place ? each[s.place] : undefined, n = nameOf(places().find((y) => y.id === s.place)), at = named(s.at, places()), since = s.at.map((id) => each[id]?.since ?? 0), t = s.s === 'safe' && since.length && since.every(Boolean) ? when(Math.min(...since)) : undefined;
  const head: Pair = safe ? ['Yes, it is safe', '穩陣'] : s.s === 'check' ? ['Checking', '睇緊'] : ['Not safe yet', '仲未穩陣'];
  const text: Pair = s.s === 'safe' ? [`At ${at[0]}${t ? `, ${t[0]}` : ''}`, `喺 ${at[1]}${t ? `，${t[1]}` : ''}`] : p && p.parts && !p.here ? [`${p.parts} of ${p.of} parts are at ${n[0]}. The file list follows last.`, `${p.of} 份有 ${p.parts} 份到咗 ${n[1]}，檔案清單最後先送。`] : p?.here ? [`All parts are at ${n[0]}. The file list is still missing.`, `份份都到咗 ${n[1]}，爭張檔案清單。`] : w.text;
  return { head, text, safe, bad: w.tone === 'no' };
}
/** The head of it. */
function verdict(x: Full): TemplateResult | typeof nothing { const v = verdictOf(x); return v ? verdictBox(tp('Is this file safe?', '呢個檔案穩唔穩陣？'), v.head, v.text, v.safe, v.bad) : nothing; }
/** What of it is on this device. */
export const hereOf = (w?: Full['where']): Pair => (w?.hurt ? ['Damaged here, and no good copy is anywhere. Add it again from the original.', '喺呢部機壞咗，其他地方都冇好嘅副本。要由原本嗰份再加過。'] : !w || w.here >= w.packs ? ['All of it, locked', '成個喺度，鎖住咗'] : w.here ? ['A part of it. The rest is fetched when you open it.', '有一部分，其餘開嘅時候先攞。'] : ['Not here. Fetched when you open it.', '唔喺度，開嘅時候先攞。']);
/** What is at one place, in words. Only what the place itself said counts. */
export function atPlace(p: Place, x: Full): Pair {
  const e = x.where?.each?.[p.id], s = x.stand as Stand | undefined;
  if (p.away) return ['Another device sees to it', '另一部機睇住']; if (!e) return ['Checking', '睇緊'];
  if (e.safe) { const t = e.since ? when(e.since) : undefined; return t ? [`Safe since ${t[0]}`, `${t[1]} 起穩陣`] : ['Safe', '穩陣']; }
  if (EXTRA.includes(p.kind) && e.here) return ['Its parts are there', '佢嘅份都喺度']; if (p.kind === 'radicle') return ['Only for starred files', '淨係放加星嘅檔案'];
  if (e.why && e.error && (e.error.signIn || e.error.full || !e.error.again)) { const r = reason(e.why, places().find((y) => y.id === e.whyAt) ?? p); return [`Not sent: ${r[0]}`, `未送到：${r[1]}`]; }
  if (!e.known && s?.s === 'check') return ['Checking', '睇緊']; if (e.here && e.of) return ['All parts, file list still missing', '份份都到咗，爭張檔案清單']; if (e.parts) return PART(e);
  const first = (s?.next?.place ?? s?.place) !== p.id ? places().find((y) => y.id === (s?.next?.place ?? s?.place)) : undefined, n = nameOf(first);
  if (s?.done && !s.short) return ['Not needed there', '嗰度唔使放']; return first ? [`Waiting, comes after ${n[0]}`, `等緊，${n[1]} 之後先到`] : ['Waiting', '等緊'];
}
/** The same four states for one place. Its circle is what this place alone has accepted. */
function placeDot(p: Place, x: Full): TemplateResult | typeof nothing {
  const e = x.where?.each?.[p.id], s = x.stand as Stand | undefined; if (p.away || !e || (s?.done && !e.safe) || (EXTRA.includes(p.kind) && !e.here)) return nothing;
  if (e.safe || (EXTRA.includes(p.kind) && e.here)) return dotPicture('up'); if (!e.known && s?.s === 'check') return dotPicture('check');
  if (e.why && e.error && (e.error.signIn || e.error.full || !e.error.again)) return dotPicture('bad');
  return (s?.next?.place ?? (s?.s === 'send' || (s?.s === 'list' && !s.idle) ? s.place : '')) === p.id ? dotPicture('go', e.size && e.of > 1 ? Math.min(0.99, e.bytes / e.size) : undefined) : dotPicture('not');
}
const ON: Record<string, string> = { ok: 'ok', no: 'bad' };
/** Everything about one file or folder, for the panel beside the files and for the sheet of a phone. */
export function detailsOf(was: Full, close: () => void): TemplateResult {
  const x = fresh(was), sums = x.kind === 'folder' ? (x.stand as FolderStand | undefined) : undefined;
  const w = x.where, on = places().filter((p) => !p.off);
  return html`<header>${plain() ? nothing : html`<span class="f-ic" data-tone=${toneFor(x)}>${icon(iconFor(x))}</span>`}<h2 data-user-text>${x.name}</h2>${iconBtn('close', tp('Close details', '閂咗詳情'), close)}</header>${bigDot(x)}${x.kind === 'file' ? verdict(x) : sums?.files ? answer(sums) : nothing}
    ${x.kind === 'file' ? html`<button class="f-big" aria-label=${tp(`Open ${x.name}`, `打開 ${x.name}`)} @click=${() => openItem(x)}><f-thumb .file=${x}></f-thumb></button>` : nothing}
    ${x.kind === 'file' && ruined(x) ? btn(tp(...ADD), () => choose(x.parent ?? 'root', 'files'), { kind: 'tonal', icon: 'upload_file' }) : nothing}
    <div class="row wrap f-quick">${x.kind === 'file' ? nothing : btn(tp('Open', '打開'), () => go(x.id), { kind: 'tonal', icon: 'folder_open' })}${inside(x) ? nothing : btn(tp('Share', '分享'), () => share([x]), { kind: 'tonal', icon: 'link' })}${btn(tp('Export', '匯出'), () => exportThem([x]), { kind: 'outlined', icon: 'ios_share' })}${iconBtn(x.star ? 'star' : 'star_border', x.star ? tp('Take the star off', '除咗粒星') : tp('Star', '加星'), () => void star([x]))}${iconBtn('more_vert', tp('More', '更多'), (e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); contextMenu(r.left, r.bottom, menuFor([x], 'list'), '', menuHead([x])); })}</div>
    ${x.note ? html`<p class="f-note" data-user-text>${x.note}</p>` : nothing}${x.tags.length ? html`<p class="f-tags">${x.tags.map((g) => html`<span class="badge" data-user-text>${g}</span>`)}</p>` : nothing}
    <section><h3>${tp('About it', '關於佢')}</h3>${row('category', tp('Kind', '種類'), kindOf(x))}${row('data_usage', tp('Size', '大細'), x.kind === 'file' ? bytes(x.size) : tp(`${bytes(x.inside.size)} in ${x.inside.files} ${x.inside.files === 1 ? 'file' : 'files'}`, `${x.inside.files} 個檔案，${bytes(x.inside.size)}`))}${row('schedule', tp('Changed', '改過'), formatTime(x.mtime))}${row('folder', tp('In', '喺'), html`<a href=${x.path.length > 1 ? `#/files/${x.path.at(-2)!.id}` : '#/files'} data-user-text>${x.path.length > 1 ? x.path.at(-2)!.name : hereName()}</a>`)}${x.kind === 'file' ? row('history', tp('Versions', '版本'), String(Math.max(1, x.versions))) : nothing}</section>
    ${sums ? perPlace(sums, on) : nothing}
    ${x.kind === 'file' ? html`<section><h3>${tp('Where it is', '擺咗喺邊')}</h3>${row('computer', tp('This device', '呢部機'), tp(...hereOf(w)), !!w?.hurt)}
      ${on.map((p) => { const e = w?.each?.[p.id], t = atPlace(p, x), tone = e?.safe ? 'ok' : t[0].startsWith('Not sent') ? 'no' : ''; return html`<div class="f-fact wide ${ON[tone] ?? ''}">${plain() ? nothing : icon(placeIcon(p.kind))}<span>${placeName(p)}</span><small>${tp(...t)}</small>${placeDot(p, x)}</div>`; })}
      ${on.length ? html`<p class="muted">${tp('A file is safe at a place once all its parts and the list that names it have arrived there.', '一個檔案嘅每一份，同埋寫住佢個名嘅清單都到咗，先算喺嗰度穩陣。')}</p>` : nothing}
      ${on.length ? nothing : html`<p class="muted">${tp('Only on this device. Connect a storage place so a lost device loses nothing.', '淨係喺呢部機。接駁個儲存地方，冇咗部機都唔怕。')} </p>${btn(tp('Connect one', '接駁'), (e) => void addPlace(e), { kind: 'text', icon: 'add_link' })}`}</section>
    <section><h3>${tp('What others can see', '其他人見到乜')}</h3><p class="muted">${tp('Blocks of random bytes with random names. Not the file name, its real size or its folder.', '一嚿嚿亂碼，連個名都係亂嘅。睇唔到檔名、真正大細同資料夾。')}</p></section>` : nothing}
    ${x.history && x.history.length > 1 ? html`<section><h3>${tp('Versions', '版本')}</h3>${x.history.map((v) => html`<div class="f-fact"><span>${formatTime(v.at)}<small>${bytes(v.size)}${v.device ? `, ${v.device}` : ''}</small></span>${v.now ? html`<span class="badge">${tp('Now', '而家')}</span>` : html`${iconBtn('visibility', tp('Look at it', '睇下'), () => view(x, undefined, false, v.id))}${btn(tp('Bring back', '攞返'), () => void act('bringBack', { id: x.id, version: v.id }, tp('That version is back. The other one is kept.', '嗰個版本返咗嚟，另一個照留。')), { kind: 'text' })}`}</div>`)}</section>` : nothing}
    ${me().copies && on.length && on.length < me().copies! ? html`<p class="muted">${tp(`You asked for ${me().copies} copies and have ${on.length} ${on.length === 1 ? 'place' : 'places'}.`, `你想要 ${me().copies} 份副本，而家得 ${on.length} 個地方。`)} </p>${btn(tp('Add one', '加一個'), (e) => void addPlace(e), { kind: 'text', icon: 'add_link' })}` : nothing}${foot()}`;
}
