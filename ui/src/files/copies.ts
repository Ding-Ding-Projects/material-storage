// The sheet behind the line: every file that is on its way, waits, was not sent, or arrived lately. A press on one shows
// where each of its copies is. Phones have no room for a panel beside the files, so they get the details as a sheet too.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, plain } from '../c';
import { tp } from '../i18n';
import { openModal, redrawModals } from '../modal';
import { formatTime } from '../ui';
import { bytes } from '../kit/format';
import type { Item, Place, Stand } from './client';
import { choose } from './actions';
import { act, copiesNow, EXTRA, me, places } from './state';
import { bar, device, ADD, line, nameOf, named, press, resting, ruined, safetyLine, USE, wordFor } from './safety';
import { detailsSheet, placeIcon } from './details';
import { dotFor, dotPicture, fresh, onDots } from './dot';
import './thumb';

const top = (title: string, close: () => void) => html`<div class="sheet-head"><h2 data-user-text>${title}</h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${close}>×</button></div>`;
const stay = (): TemplateResult | typeof nothing => { const d = device(); return d === 'computer' ? nothing : html`<p class="up-stay">${plain() ? nothing : icon('mobile')}<span>${d === 'ios' ? tp('Keep the app open. Sending stops when you leave it and goes on when you come back.', '唔好離開個 app。離開就會停送，返嚟會繼續。') : tp('Keep the app open if you can. Sending may stop when you leave it and goes on when you come back.', '可以嘅話唔好離開個 app。離開可能會停送，返嚟會繼續。')}</span></p>`; };
/** What is said beside a file in the sheet: where it goes, or what it waits for. */
function words(x: Item, kind: 'sending' | 'waiting' | 'failed' | 'finished'): string {
  const s = x.stand as Stand | undefined, all = places(), w = wordFor(x);
  if (kind === 'sending') { const to = nameOf(all.find((p) => p.id === (s?.next ?? s)?.place)), share = s?.next?.share ?? s?.share, p = share === undefined ? '' : ` ${Math.floor(share * 100)}%`; return tp(`Sending${p}, to ${to[0]}`, `送緊${p}，去 ${to[1]}`); }
  if (kind === 'finished') { const at = named(s?.at ?? [], all), t = formatTime((x as Item & { at: number }).at, { date: false, zone: false }); return tp(`Safe at ${at[0]}, ${t}`, `穩陣，喺 ${at[1]}，${t}`); }
  // A place that is held up is named. Otherwise the file is simply not at the front yet.
  const held = all.filter((p) => !p.off && !p.away && !EXTRA.includes(p.kind)), stuck = held.length && held.every((p) => p.trouble || (p.pausedUntil ?? 0) > Date.now()) ? nameOf(held[0]) : undefined;
  if (kind === 'waiting' && s?.s === 'wait') return stuck ? tp(`Waiting for ${stuck[0]}`, `等緊 ${stuck[1]}`) : tp('Waiting to be sent', '等緊送');
  // It is safe already, and the further copy waits for a place that is held up.
  const next = kind === 'waiting' && s?.s === 'safe' ? held.filter((p) => !s.at.includes(p.id)) : [];
  if (next.length && next.every((p) => p.trouble || (p.pausedUntil ?? 0) > Date.now())) { const at = named(s!.at, all), to = nameOf(next[0]); return tp(`Safe at ${at[0]}. A further copy waits for ${to[0]}`, `喺 ${at[1]} 穩陣，多一份等緊 ${to[1]}`); }
  return w ? tp(...w.text) : '';
}
function row(y: Item, kind: 'sending' | 'waiting' | 'failed' | 'finished'): TemplateResult {
  const x = fresh(y), d = dotFor(x), s = x.stand as Stand | undefined, share = s?.next ? s.next.share : s?.share, text = words(x, kind), w = wordFor(x), why = kind === 'failed' ? s?.why : undefined;
  return html`<li data-key=${x.id}><button class="up-file" aria-haspopup="dialog" @click=${() => openDetails(x.id)}>${plain() ? nothing : html`<f-thumb .file=${x}></f-thumb>`}<span class="up-text"><b data-user-text>${x.name}</b><span class="f-st ${kind === 'sending' ? 'go' : w?.tone ?? ''}">${d ? dotPicture(d, s?.share, kind === 'sending' ? '' : undefined) : nothing}<span>${text}</span><small>${bytes(x.size)}</small></span>${kind === 'sending' ? bar(share ?? null, x.name) : nothing}</span></button>${resting(why?.reason) ? btn(tp(...USE), () => void act('place.off', { id: why!.place, off: false }), { kind: 'text' }) : kind === 'failed' && ruined(x) ? btn(tp(...ADD), () => choose(x.parent ?? 'root', 'files'), { kind: 'text' }) : kind === 'failed' ? btn(tp('Try again', '再試'), () => void act('sync'), { kind: 'text' }) : nothing}</li>`;
}
function need(p: Place): TemplateResult {
  const n = nameOf(p), l = { kind: '', tone: 'no' as const, icon: '', head: ['', ''] as const, text: ['', ''] as const };
  return html`<li class="up-need">${plain() ? nothing : html`<span class="f-mk" data-kind=${p.kind}>${icon(placeIcon(p.kind))}</span>`}<span class="up-text"><b>${tp(n[0].charAt(0).toUpperCase() + n[0].slice(1), n[1])}</b><span>${p.trouble!.signIn ? tp('Does not accept the sign-in any more', '唔再收呢個登入') : tp('Full. Make room or use another place', '滿咗。騰啲位或者用另一個地方')}</span></span>${p.trouble!.signIn ? btn(tp('Connect again', '再接駁'), (e) => press({ ...l, button: { do: 'reconnect', label: ['', ''], place: p } }, e), { kind: 'tonal' }) : btn(tp('See', '睇吓'), () => { shut(); location.hash = '#/places'; }, { kind: 'tonal' })}</li>`;
}
let shut = (): void => {};
const part = (title: string, n: number, body: unknown, more = 0) => (n ? html`<section><h3>${title} <small>${n}</small></h3><ul class="up-list">${body}</ul>${more > 0 ? html`<p class="muted">${tp(`and ${more} more`, `仲有 ${more} 個`)}</p>` : nothing}</section>` : nothing);

export function copiesView(close: () => void): TemplateResult {
  const c = copiesNow().value, bad = places().filter((p) => !p.off && !p.away && !EXTRA.includes(p.kind) && (p.trouble?.signIn || p.trouble?.full)), group = (k: 'failed' | 'sending' | 'waiting') => c?.[k] ?? { count: 0, items: [] }, f = group('failed'), s = group('sending'), w = group('waiting'), done = c?.finished ?? [];
  return html`${top(tp('Copies of your files', '檔案嘅副本'), close)}${safetyLine({ still: true })}${stay()}
    ${me().standing?.signedOut ? html`<p class="muted">${tp('This device is no longer signed in at your account. Files are still sent.', '呢部機已經登出咗你個戶口，檔案照送。')}</p>` : nothing}
    ${part(tp('Needs you', '要你幫手'), bad.length, bad.map(need))}
    ${part(tp('Not sent', '未送到'), f.count, f.items.map((x) => row(x, 'failed')), f.count - f.items.length)}
    ${part(tp('Sending now', '送緊'), s.count, s.items.map((x) => row(x, 'sending')), s.count - s.items.length)}
    ${part(tp('Waiting', '等緊'), w.count, w.items.map((x) => row(x, 'waiting')), w.count - w.items.length)}
    ${part(tp('Finished lately', '啱啱搞掂'), done.length, done.map((x) => row(x, 'finished')))}
    ${!c ? html`<p class="muted" aria-busy="true">${tp('Looking', '睇緊')}</p>` : !bad.length && !f.count && !s.count && !w.count && !done.length && !me().standing?.unknown && line().kind !== 'here' ? html`<p class="muted">${tp('Nothing is waiting.', '冇嘢等緊。')}</p>` : nothing}
    <div class="actions row">${f.items.some((x) => !ruined(x) && !resting((x.stand as Stand | undefined)?.why?.reason)) ? btn(tp('Try all again', '全部再試'), () => void act('sync'), { kind: 'tonal', icon: 'sync' }) : nothing}${btn(tp('Storage places', '儲存地方'), () => { close(); location.hash = '#/places'; }, { kind: 'text', icon: 'dns' })}</div>`;
}
export function openCopies(): void {
  if (document.querySelector('.up-sheet')) return;
  const m = openModal((mm) => copiesView(() => mm.close()), { label: tp('Copies of your files', '檔案嘅副本'), className: 'sheet up-sheet' }); shut = () => m.close();
}
/** One file or folder by itself, wherever it was pressed. */
export const openDetails = (id: string): void => detailsSheet(id);
// The amounts in the sheet follow the dots.
onDots(() => { if (document.querySelector('.up-sheet')) redrawModals(); });
