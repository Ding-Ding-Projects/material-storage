// The page of the Codex reset meter and the small one on the home page. What the source says and what the person
// typed stay clearly apart, and the source is named beside every number that comes from it.
import { nothing, TemplateResult } from 'lit';
import { btn, chip, icon, plain, select, textField, toggle } from '../c';
import { celebrate } from '../celebrate';
import { exportData } from '../exports';
import { tp } from '../i18n';
import { redraw } from '../load';
import { openModal } from '../modal';
import { filterBy, newSearch, searchBox } from '../regex/search-box';
import { RESET_KINDS } from '../settings';
import { card, pageHeader } from '../views/parts';
import { html } from '../words';
import { busy, canRead, FIVE, isNew, KINDS, type Kind, look, onReset, onScreen, own, prefs, reading, setOwn, setPrefs, SOURCE, WEEK } from './state';
import { clockOf, dayAt, momentOf, readWhen, said, span } from './time';

/** A count that runs by itself, so the page is not drawn again each second. */
class ResetCount extends HTMLElement {
  #timer?: ReturnType<typeof setInterval>;
  static observedAttributes = ['at', 'to'];
  attributeChangedCallback() { this.tick(); }
  connectedCallback() { this.tick(); this.#timer = setInterval(() => this.tick(), 1000); }
  disconnectedCallback() { clearInterval(this.#timer); }
  tick() { const to = Number(this.getAttribute('to')), at = Number(this.getAttribute('at')); if (!to && !at) return; const t = span(to ? to - Date.now() : Date.now() - at); if (this.textContent !== t) this.textContent = t; if (to && Date.now() >= to && !this.dataset.over) { this.dataset.over = '1'; redraw(); } }
}
if (!customElements.get('reset-count')) customElements.define('reset-count', ResetCount);
onReset(() => { if (location.hash.startsWith('#/resets') || !location.hash || location.hash === '#/home') celebrate(tp('Codex limits were reset', 'Codex 上限重設咗')); });

export const credit = (): TemplateResult => html`<a class="rs-credit" href=${SOURCE} target="_blank" rel="noopener noreferrer">${tp('Data: codex-reset.com', '資料：codex-reset.com')}</a>`;
const WHY: Record<string, () => string> = { 'The source asks to wait a while.': () => tp('The source asks to wait a while.', '資料來源叫你等陣先。') };
const away = (s: string) => WHY[s]?.() ?? tp('The source could not be reached.', '而家搵唔到資料來源。');
const ago = () => reading()?.readAt ? tp(`Read ${said(reading()!.readAt!)}`, `${said(reading()!.readAt!)} 讀`) : '';

function lastCard(): TemplateResult {
  const r = reading(), p = prefs();
  return html`<section class="card rs-last rs-k-reset"><h2>${icon('restart_alt')}${tp('Last reset for everyone', '上次全部人重設')}</h2>
    ${r?.last ? html`<p class="h-big" id="rs-last"><reset-count at=${r.last}></reset-count></p><p>${tp(`since ${said(r.last)}`, `由 ${said(r.last)} 起計`)}</p>${r.stale || r.away ? html`<p><span class="label-chip" id="rs-known">${tp('Last known', '最後知道')}</span></p>` : nothing}` : html`<p id="rs-none">${!canRead() ? tp('The app on a computer reads this. Your own two times work here too.', '電腦版先讀到呢樣。你自己兩個時間喺呢度都用到。') : !p.read ? tp('Reading is switched off. Your own two times go on working.', '讀取熄咗。你自己兩個時間照樣用到。') : busy() ? tp('Reading…', '讀緊…') : tp('Nothing was read yet.', '仲未讀到嘢。')}</p>`}
    <p class="row wrap sb"><small>${ago()}</small>${credit()}</p></section>`;
}
function ownCard(which: 'five' | 'week'): TemplateResult {
  const o = own(which), five = which === 'five', name = five ? tp('My 5-hour reset', '我嘅 5 個鐘重設') : tp('My weekly reset', '我嘅每週重設');
  return html`<section class="card" data-own=${which}><h2>${icon(five ? 'timer' : 'date_range')}${name}</h2>
    ${!o ? html`<p>${tp('Type the time that Codex shows you.', '寫低 Codex 顯示俾你嘅時間。')}</p>` : o.full ? html`<p class="h-big">${tp('Should be full again', '應該又滿返')}</p><p>${tp(`The time you typed, ${said(o.at)}, has passed. Codex itself shows whether it is so.`, `你寫嘅 ${said(o.at)} 已經過咗。係咪真係咁，Codex 會顯示。`)}</p>`
      : html`<p class="h-big"><reset-count to=${o.at}></reset-count></p><p>${tp(`until ${said(o.at)}`, `到 ${said(o.at)}`)}</p>`}
    ${o ? html`<div class="h-bar rs-bar" role="meter" aria-label=${name} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(o.share * 100)}><i style=${`width:${Math.max(2, o.share * 100)}%`}></i></div>` : nothing}
    ${o?.check ? html`<div class="rs-check" role="status"><p>${tp('Everyone was reset after you typed this. Please check the time in Codex.', '你寫咗之後所有人重設過。請喺 Codex 睇返個時間。')}</p><div class="row wrap">${btn(tp('It is still right', '仲係啱'), () => setOwn(which, o.at), { kind: 'text' })}</div></div>` : nothing}
    <div class="row wrap">${btn(o ? tp('Change the time', '改時間') : tp('Type the time', '寫時間'), () => ask(which), { kind: 'tonal', icon: 'edit_calendar' })}${five ? btn(tp('My 5 hours start now', '我嘅 5 個鐘而家開始'), () => setOwn('five', Date.now() + FIVE), { kind: 'text', icon: 'play_arrow' }) : o?.full ? btn(tp(`Perhaps ${said(nextWeek(o.at))}?`, `可能係 ${said(nextWeek(o.at))}？`), () => setOwn('week', nextWeek(o.at)), { kind: 'text', icon: 'event_repeat' }) : nothing}${o ? btn(tp('Clear', '清'), () => setOwn(which, 0), { kind: 'text' }) : nothing}</div></section>`;
}
const nextWeek = (at: number) => { let t = at; while (t <= Date.now()) t += WEEK; return t; };

/** Asks for a date and time: written any usual way, or put together below. */
function ask(which: 'five' | 'week'): void {
  const most = which === 'five' ? FIVE : WEEK, start = own(which)?.at, first = start && start > Date.now() ? start : Date.now() + most / 2; let text = '', at: number | undefined = start && start > Date.now() ? start : undefined, plus = 0;
  let { h, mi } = clockOf(first); mi -= mi % 5; for (let i = 0; i < 9; i++) if (JSON.stringify(dayAt(Date.now(), i)) === JSON.stringify(dayAt(first))) plus = i;
  const two = (n: number) => String(n).padStart(2, '0'), pick = (redrawIt: () => void) => { text = ''; at = momentOf(dayAt(Date.now(), plus), h, mi); redrawIt(); };
  openModal((m) => { const wrong = text.trim() && at === undefined, gone = at !== undefined && at <= Date.now(), far = at !== undefined && at - Date.now() > most + 60_000, ok = at !== undefined && !gone && !far;
    return html`<h2 class="md-typescale-headline-small">${which === 'five' ? tp('When does your 5-hour limit reset?', '你嘅 5 個鐘上限幾時重設？') : tp('When does your weekly limit reset?', '你嘅每週上限幾時重設？')}</h2><p>${tp('Codex shows it under its usage, or with the command /status. What you type stays on this computer.', 'Codex 喺用量嗰度會顯示，或者打 /status。你寫嘅嘢只會留喺呢部電腦。')}</p>
      ${textField(tp('Date and time', '日期同時間'), text, (v) => { text = v; at = readWhen(v); m.redraw(); }, { id: 'rs-text', placeholder: tp('18:40, tomorrow 9am, in 3 h 20 min', '18:40、聽日 09:00、3 個鐘 20 分鐘後') })}
      ${which === 'week' ? html`<div class="row wrap h-chips" role="group" aria-label=${tp('Day', '日子')}>${Array.from({ length: 8 }, (_, i) => chip(said(momentOf(dayAt(Date.now(), i), 12, 0)).replace(/ [^ ]*$/, ''), !text && plus === i, () => { plus = i; pick(m.redraw); }))}</div>` : html`<div class="row wrap h-chips">${[1, 2, 3, 4].map((n) => chip(tp(`In ${n} h`, `${n} 個鐘後`), false, () => { text = ''; at = Date.now() + n * 3_600_000; m.redraw(); }))}</div>`}
      <div class="h-two">${select(tp('Hour', '鐘'), String(h), Array.from({ length: 24 }, (_, i) => [String(i), two(i)] as [string, string]), (v) => { h = Number(v); if (which === 'five') plus = momentOf(dayAt(Date.now()), h, mi) > Date.now() ? 0 : 1; pick(m.redraw); }, 'rs-hour')}${select(tp('Minute', '分'), String(mi), Array.from({ length: 12 }, (_, i) => [String(i * 5), two(i * 5)] as [string, string]), (v) => { mi = Number(v); if (which === 'five') plus = momentOf(dayAt(Date.now()), h, mi) > Date.now() ? 0 : 1; pick(m.redraw); }, 'rs-minute')}</div>
      <p role="status" id="rs-said" class=${wrong || gone || far ? 'h-error' : ''}>${wrong ? tp('That does not read as a time yet. Try 18:40 or tomorrow 9am.', '仲未睇得明係咩時間。試下 18:40 或者聽日 09:00。') : gone ? tp('That time has passed already.', '呢個時間已經過咗。') : far ? (which === 'five' ? tp('That is more than 5 hours away.', '呢個離而家多過 5 個鐘。') : tp('That is more than a week away.', '呢個離而家多過一個禮拜。')) : at !== undefined ? tp(`${said(at)}, in ${span(at - Date.now())}`, `${said(at)}，仲有 ${span(at - Date.now())}`) : tp('Write it, or put it together above.', '寫低佢，或者喺上面砌出嚟。')}</p>
      <div class="row end">${btn(tp('Cancel', '取消'), () => m.close(), { kind: 'text' })}${btn(tp('Keep it', '留低'), () => { if (at !== undefined) setOwn(which, at); m.close(); }, { disabled: !ok, why: tp('Give a time first.', '先寫個時間。') })}</div>`; }, { label: tp('Your reset time', '你嘅重設時間'), className: 'sheet' });
}

const SURE: Record<string, () => string> = { low: () => tp('low', '低'), medium: () => tp('medium', '中'), high: () => tp('high', '高') };
function estimate(): TemplateResult {
  const c = reading()?.chance, one = (n: number, w: string, id: string) => html`<div><strong id=${id}>${n}%</strong><span>${w}</span><div class="h-bar rs-bar" aria-hidden="true"><i style=${`width:${Math.max(1, n)}%`}></i></div></div>`;
  return card(html`<h2>${icon('trending_up')}${tp('Estimate of the next one', '估計下次幾時')}</h2>${c ? html`<div class="p-two rs-odds">${one(c.in24, tp('within 24 hours', '24 個鐘內'), 'rs-24')}${one(c.in48, tp('within 48 hours', '48 個鐘內'), 'rs-48')}</div><p>${c.sure ? tp(`Confidence: ${c.sure}. `, `信心：${SURE[c.sure]?.() ?? c.sure}。`) : ''}${tp(`Made ${said(c.made)}, read ${said(reading()!.chanceRead!)}.`, `${said(c.made)} 計，${said(reading()!.chanceRead!)} 讀。`)}</p>` : html`<p id="rs-no-odds">${!prefs().read ? tp('Reading is switched off.', '讀取熄咗。') : tp('There is no recent estimate.', '冇新鮮嘅估計。')}</p>`}
    <p class="muted">${tp("A guess by the community, not OpenAI's word. A higher number is not a reset.", '社群估嘅，唔係 OpenAI 講嘅。數字高咗唔等於重設咗。')}</p><p class="rs-end">${credit()}</p>`);
}

let find = newSearch(), only = '';
function updates(): TemplateResult {
  const all = reading()?.events ?? [], l = filterBy(find, all.filter((e) => !only || e.kind === only), (e) => `${KINDS[e.kind].name()} ${e.words}`, redraw).items;
  return card(html`<div class="row sb wrap"><h2>${icon('campaign')}${tp('Updates', '最新消息')}</h2>${btn(tp('Export', '匯出'), () => exportData('codex-resets', all.map((e) => ({ time: new Date(e.at).toISOString(), kind: e.kind, summary: e.words, link: e.url, source: SOURCE }))), { kind: 'text', icon: 'download', disabled: !all.length, why: tp('Nothing was read yet.', '仲未讀到嘢。') })}</div>
    ${all.length ? html`<div class="row wrap h-chips">${RESET_KINDS.filter((k) => all.some((e) => e.kind === k)).map((k) => chip(KINDS[k as Kind].name(), only === k, () => { only = only === k ? '' : k; redraw(); }))}</div>${searchBox({ label: tp('Search the updates', '搵消息'), state: find, onChange: redraw, id: 'rs-search' })}
      ${l.length ? html`<ul class="rs-list">${l.map((e) => html`<li class=${`rs-k-${e.kind}${isNew(e.id) ? ' rs-new' : ''}`} data-key=${e.id}><span class="rs-dot">${plain() ? nothing : icon(KINDS[e.kind].icon)}</span><div><div class="row wrap"><strong>${KINDS[e.kind].name()}</strong><small>${said(e.at)}</small></div>${e.words ? html`<p data-user-text>${e.words}</p>` : nothing}${e.hinted ? html`<small>${tp('Said beforehand. It counts once it is announced.', '預先講嘅，公佈咗先算。')}</small>` : nothing}</div>${e.url ? html`<a class="h-round" href=${e.url} target="_blank" rel="noopener noreferrer" aria-label=${tp(`Open the post about ${KINDS[e.kind].name()}, ${said(e.at)}`, `打開關於${KINDS[e.kind].name()}嘅帖，${said(e.at)}`)}>${plain() ? tp('Open', '打開') : icon('open_in_new')}</a>` : nothing}</li>`)}</ul>` : html`<p>${tp('Nothing fits.', '冇嘢啱。')}</p>`}` : html`<p>${tp('No updates were read yet.', '仲未讀到消息。')}</p>`}<p class="rs-end">${credit()}</p>`);
}

let also: () => unknown = () => nothing;
/** One more choice, where the app runs on something that has a place for it, such as a lock screen. */
export const alsoChoose = (f: typeof also): void => { also = f; };
function choices(): TemplateResult {
  const p = prefs();
  return card(html`<h2>${icon('tune')}${tp('What it reads and tells', '讀啲咩、話你知啲咩')}</h2><div class="h-form">
    ${toggle(tp('Read from codex-reset.com', '由 codex-reset.com 讀'), p.read, (v) => { setPrefs({ read: v }); void look(); }, tp('Every 5 minutes while the meter is on screen or its notices are on. The source then sees your internet address, as any website does. Nothing you type is sent.', '個錶喺畫面或者開咗通知嗰陣，每 5 分鐘讀一次。對方會見到你嘅網絡地址，同去任何網站一樣。你寫嘅嘢唔會送出去。'), 'rs-read')}
    ${toggle(tp('Tell me about new updates', '有新消息話我知'), p.notify, (v) => setPrefs({ notify: v }), tp('It then reads on other pages too, as long as the app is open.', '咁喺其他頁都會讀，只要程式開住。'), 'rs-notify')}
    ${p.notify ? html`<div class="row wrap h-chips" role="group" aria-label=${tp('Kinds to tell about', '邊啲種類要通知')}>${RESET_KINDS.map((k) => chip(KINDS[k as Kind].name(), p.kinds.includes(k), () => setPrefs({ kinds: p.kinds.includes(k) ? p.kinds.filter((x) => x !== k) : [...p.kinds, k] })))}</div>` : nothing}
    ${toggle(tp('Show my 5-hour reset', '顯示我嘅 5 個鐘重設'), p.showFive, (v) => setPrefs({ showFive: v }), undefined, 'rs-five')}${toggle(tp('Show my weekly reset', '顯示我嘅每週重設'), p.showWeek, (v) => setPrefs({ showWeek: v }), undefined, 'rs-week')}${also()}</div>
    <ul class="rs-legend">${RESET_KINDS.map((k) => html`<li class=${`rs-k-${k}`}><span class="rs-dot">${plain() ? nothing : icon(KINDS[k as Kind].icon)}</span><span><strong>${KINDS[k as Kind].name()}</strong> ${KINDS[k as Kind].about()}</span></li>`)}</ul>`);
}

export function resetsView(): TemplateResult {
  onScreen(); const r = reading(), p = prefs();
  return html`${pageHeader(tp('Codex reset meter', 'Codex 重設錶'), tp('This app is not tied to OpenAI, and it cannot see your plan or how much you used.', '呢個程式同 OpenAI 冇關係，亦睇唔到你嘅計劃同用量。'), btn(tp('Read again', '再讀過'), () => void look(true), { kind: 'tonal', icon: 'refresh', disabled: !canRead() || !p.read || busy(), why: !canRead() ? tp('The app on a computer reads this.', '電腦版先讀到。') : !p.read ? tp('Reading is switched off.', '讀取熄咗。') : tp('Reading…', '讀緊…') }))}
    ${r?.away && p.read ? html`<div class="notice info" role="status" id="rs-away">${icon('cloud_off')}<div><p>${away(r.away)} ${r.readAt ? tp(`This is what was known ${said(r.readAt)}.`, `呢啲係 ${said(r.readAt)} 嘅資料。`) : ''} ${tp('It is tried again by itself.', '會自動再試。')}</p></div></div>` : nothing}
    <div class="rs-three">${lastCard()}${p.showFive ? ownCard('five') : nothing}${p.showWeek ? ownCard('week') : nothing}</div>${estimate()}${updates()}${choices()}`;
}

/** The small meter on the home page. It opens the page. */
export function resetsSmall(): TemplateResult {
  onScreen(); const r = reading(), p = prefs(), row = (w: 'five' | 'week', name: string) => { const o = own(w); return o ? html`<li><span class="f1">${name}</span><strong>${o.full ? tp('should be full', '應該滿返') : html`<reset-count to=${o.at}></reset-count>`}</strong></li>` : nothing; };
  return card(html`<div class="row sb"><h2>${icon('timelapse')}${tp('Codex resets', 'Codex 重設')}</h2><a class="h-round" href="#/resets" aria-label=${tp('Open the Codex reset meter', '打開 Codex 重設錶')}>${icon('arrow_forward')}</a></div>
    ${r?.last ? html`<p class="h-big"><reset-count at=${r.last}></reset-count></p><p class="muted">${tp('since the last reset for everyone', '離上次全部人重設')}${r.stale || r.away ? tp(', last known', '，最後知道') : ''}</p>` : html`<p class="muted">${p.read && canRead() ? tp('Nothing was read yet.', '仲未讀到嘢。') : tp('Your own reset times, counted here.', '喺度計你自己嘅重設時間。')}</p>`}
    <ul class="h-rows small">${p.showFive ? row('five', tp('My 5 hours', '我嘅 5 個鐘')) : nothing}${p.showWeek ? row('week', tp('My week', '我嘅一週')) : nothing}</ul>${r?.chance ? html`<p>${tp(`Estimate: ${r.chance.in24}% within 24 hours`, `估計：24 個鐘內 ${r.chance.in24}%`)}</p>` : nothing}<p class="rs-end">${credit()}</p>`);
}
