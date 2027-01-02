// "Can I delete the app from this phone?" One plain answer. Yes only when the engine saw every file, its list and the
// account at a place outside, and the person can get in again. Otherwise what is missing, each with the button that helps.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, plain } from '../c';
import { tp } from '../i18n';
import { openModal, redrawModals } from '../modal';
import { bytes } from '../kit/format';
import { zh } from '../cantonese';
import type { Leave, Place } from './client';
import { call } from './client';
import { act, jobsNow, me, places } from './state';
import { device, named, openCopies, Pair, when } from './safety';
import { input, showSheet, signOut } from './auth';
import { dotPicture } from './dot';
import { drivesNow, nameOf, show } from './my-drives';

const phone = () => device() !== 'computer';
export const question = (): string => (phone() ? tp('Can I delete the app from this phone?', '可唔可以刪咗呢部電話個 app？') : tp('Can I remove the app from this computer?', '可唔可以移除呢部電腦個 app？'));
const files = (n: number): Pair => [n === 1 ? '1 file' : `${n} files`, `${n} 個檔案`];
type Why = Leave['why'][number];
/** The places of every drive, because the answer is about all of them. */
const known = (): Place[] => [...places(), ...drivesNow().flatMap((d) => d.places as unknown as Place[])];
/** These are about the files of one drive. The rest is about the account. */
const OF_DRIVE = ['place', 'inside', 'resting', 'failed', 'waiting', 'work', 'answer', 'checking', 'rest', 'damaged'];
interface Row { icon: string; head: Pair; text: Pair; /** What a person gave a name: an account, a document. */ names?: string[]; does?: [Pair, () => unknown] }
const connect = (e?: Event): void => { const at = (e?.currentTarget as Element | undefined) ?? document.body; void import('./places-page').then((m) => m.connectHere(at)); };
// The answer is asked for when the sheet opens, after something was done about it, and when the sending came to rest.
let seen: Leave | undefined, wrong = '', asking = false, worked = false, tried = '';
/** An answer is from now or it is none: when looking again fails, the one from before goes. */
async function look(fresh = true): Promise<void> { if (asking) return; asking = true; wrong = ''; redrawModals(); try { seen = await call<Leave>('leave', { fresh }); } catch (e) { seen = undefined; wrong = zh((e as Error).message) || tp('That did not work.', '唔得。'); } asking = false; worked = false; redrawModals(); }
const adding = (): boolean => jobsNow().some((w) => (w.kind === 'in' || w.kind === 'web') && !w.ended);
/** A yes is only about what was there when it was given. Since then something was added, changed or is being sent, and the next answer comes when that is done. */
const past = (v: Leave): boolean => { const s = me().standing; return (s?.open ?? 0) > 0 || (s?.stamp ?? 0) > (v.stamp ?? Infinity) || adding(); };
const again = (): void => void look();
const AGAIN: Pair = ['Try again', '再試'], toPlaces = (): void => { shut(); location.hash = '#/places'; }, send = async (): Promise<void> => { await act('sync'); await look(); };

/** With more than one drive it says which one, and what helps is there. */
function rowOf(w: Why): Row {
  const r = row(w), d = drivesNow().length > 1 && OF_DRIVE.includes(w.code) ? drivesNow().find((x) => x.id === w.drive) : undefined; if (!d) return r;
  return { ...r, names: [nameOf(d), ...(r.names ?? [])], ...(d.id === me().drive ? {} : { does: [['Open this drive', '打開呢隻碟'], () => { shut(); void show(d.id, '#/places'); }] as Row['does'] }) };
}
/** One thing that is missing, and what helps. */
function row(w: Why): Row & { press?: (e: Event) => unknown } {
  const n = w.n ?? 0, at = named(w.places ?? [], known()), here: Pair = phone() ? ['this phone', '呢部電話'] : ['this computer', '呢部電腦'], f = files(n);
  switch (w.code) {
    case 'place': return { icon: 'add_link', head: ['No storage place is connected', '未接駁儲存地方'], text: [`Your files are only on ${here[0]}.`, `啲檔案淨係喺${here[1]}。`], does: [['Connect one', '接駁'], connect] };
    case 'inside': return { icon: 'add_link', head: ['Your only storage place is on this device', '你得嘅儲存地方都喺呢部機'], text: ['A folder here may go together with the device. Connect a place outside it.', '呢度嘅資料夾會同部機一齊冇咗。接駁一個外面嘅地方。'], does: [['Connect one', '接駁'], connect] };
    case 'resting': return { icon: 'pause', head: ['Your storage places are resting', '啲儲存地方暫停緊'], text: ['Nothing is sent or looked at there until you use one again.', '再用返一個之前，唔會送嘢亦睇唔到。'], does: [['See places', '睇吓啲地方'], toPlaces] };
    case 'failed': return { icon: 'warning', head: [`${f[0]} ${n === 1 ? 'was' : 'were'} not sent`, `${f[1]}送唔到`], text: ['See what each one needs.', '睇吓每個要啲乜。'], does: [['See', '睇吓'], openCopies] };
    case 'waiting': return { icon: 'schedule', head: [`${f[0]} ${n === 1 ? 'is' : 'are'} not uploaded yet`, `${f[1]}仲未上載完`], text: [`${w.bytes ? `${bytes(w.bytes)} to go. ` : ''}Keep the app until the dots are green.`, `${w.bytes ? `仲有 ${bytes(w.bytes)}。` : ''}等到啲點變綠色先好刪。`], does: [['See them', '睇吓'], openCopies] };
    case 'work': return { icon: 'lock', head: ['Files are still coming in', '仲有檔案入緊嚟'], text: ['They are locked on this device first and sent after that.', '會喺呢部機鎖好先，跟住再送。'], does: [['See', '睇吓'], () => { shut(); location.hash = '#/activity'; }] };
    case 'answer': return { icon: 'wifi_off', head: [`${at[0].charAt(0).toUpperCase()}${at[0].slice(1)} did not answer just now`, `${at[1]} 啱啱冇回應`], text: ['So nobody can say what is there.', '所以冇人話到你知嗰邊有啲乜。'], does: [AGAIN, send] };
    case 'checking': return { icon: 'search', head: ['Your places are not looked through yet', '啲地方仲未睇完'], text: ['That takes a moment after a start.', '啱啱開 app 要等一陣。'], does: [AGAIN, again] };
    case 'rest': return { icon: 'history', head: ['Older versions or things in the bin are only here', '舊版本或者垃圾桶啲嘢淨係喺呢度'], text: [`${bytes(w.bytes ?? 0)} would be gone.`, `會冇咗 ${bytes(w.bytes ?? 0)}。`], does: [['Send now', '即刻送'], send] };
    case 'damaged': return { icon: 'warning', head: [n === 1 ? `A part at ${at[0]} is damaged` : `${n} parts at ${at[0]} are damaged`, `${at[1]} 有 ${n} 份壞咗`], text: ['A good copy has to be sent again first.', '要再送過好嘅副本先得。'], does: [['Send now', '即刻送'], send] };
    case 'taken': return { icon: 'badge', head: [`Another account keeps its copy at ${at[0]}`, `另一個戶口嘅副本喺 ${at[1]}`], text: ['It is that account\'s way back in, so yours is not written over it. Connect another place, or the same one with another repository.', '嗰個戶口要靠佢先入得返，所以唔會用你嗰份冚過佢。接駁第二個地方，或者喺同一個地方用另一個儲存庫。'], does: [['See places', '睇吓啲地方'], toPlaces] };
    case 'record': return { icon: 'badge', head: [`No copy of your account is at ${at[0]} yet`, `${at[1]} 仲未有你個戶口嘅副本`], text: ['Without it the recovery key has nothing to open.', '冇咗佢，救命鎖匙冇嘢開得到。'], does: [AGAIN, again] };
    // Of the private vault. It may be hidden, so the sheet does not name it.
    case 'own': return { icon: 'schedule', head: ['Something is not uploaded yet', '仲有嘢未上載'], text: ['A part of this account is only on this device so far. It is sent by itself while the app is open.', '呢個戶口有部分嘢暫時淨係喺呢部機。開住個 app 就會自己送。'], does: [['Send now', '即刻送'], send] };
    case 'draft': return { icon: 'edit_document', head: [n === 1 ? 'A document holds words that are not saved' : `${n} documents hold words that are not saved`, n === 1 ? '有份文件未儲存' : `有 ${n} 份文件未儲存`], text: ['They are only on this device until you save.', '未儲存之前淨係喺呢部機。'], names: w.drafts?.map((d) => d.name).filter((x): x is string => !!x), does: !w.drafts?.[0]?.id ? undefined : [['Open it', '打開'], () => { const { id } = w.drafts![0]; shut(); location.hash = `#/doc/${id}`; }] };
    case 'kept': return { icon: 'group', head: [n === 1 ? 'Another account is on this device too' : `${n} other accounts are on this device too`, n === 1 ? '呢部機仲有另一個戶口' : `呢部機仲有另外 ${n} 個戶口`], text: ['Its files go with the app, and it may hold some that are nowhere else. Sign out here, open that account and ask the same there.', '佢啲檔案會同個 app 一齊冇咗，可能有啲其他地方都冇。喺呢度登出，打開嗰個戶口，再喺嗰邊問一次。'], names: w.accounts, does: [['Sign out', '登出'], () => { shut(); void signOut(); }] };
    case 'door': return { icon: 'add_link', head: ['The recovery key cannot start from these places', '救命鎖匙喺呢啲地方開唔到頭'], text: ['Your account lives on this device only. Connect GitHub, Docker Hub or Quay.io, or move the account to a host.', '你個戶口淨係喺呢部機。接駁 GitHub、Docker Hub 或者 Quay.io，或者將戶口搬去主機。'], does: [['Connect one', '接駁'], connect] };
    case 'host': return { icon: 'wifi_off', head: ['Your account host did not answer', '你個戶口主機冇回應'], text: ['It has to be there when you sign in again.', '你再登入嗰陣要靠佢。'], does: [AGAIN, again] };
    default: return { icon: 'key', head: ['Your recovery key', '你條救命鎖匙'], text: ['This account lives on this device only. Once the app is gone, nothing but that key opens your files.', '呢個戶口淨係喺呢部機。刪咗個 app，就淨係得嗰條鎖匙開到啲檔案。'] };
  }
}
let shut = (): void => {};
const ask = { typed: '', wrong: '', busy: false, lost: false, password: '' };
const clear = (): void => void Object.assign(ask, { typed: '', wrong: '', busy: false, lost: false, password: '' });
async function run(f: () => Promise<unknown>): Promise<void> { if (ask.busy) return; ask.busy = true; ask.wrong = ''; redrawModals(); try { await f(); clear(); await look(false); } catch (e) { ask.wrong = zh((e as Error).message) ?? ''; ask.busy = false; redrawModals(); } }
/** "Do you still have your recovery key?" It can be typed to be sure. What is typed is looked at on this device and forgotten. */
export function askKey(): TemplateResult {
  const k = me().key;
  return html`<section class="leave-key"><h3>${tp('Do you still have your recovery key?', '你條救命鎖匙仲喺度嗎？')}</h3>
    ${k ? html`<p class="muted">${k.how === 'typed' ? tp(`You typed it ${when(k.at)[0]}, and it was the right one.`, `你 ${when(k.at)[1]} 打過，係啱嘅。`) : tp(`You said so ${when(k.at)[0]}. Type it to be sure.`, `你 ${when(k.at)[1]} 話有。打一次就最穩陣。`)}</p>` : html`<div class="row wrap">${btn(tp('Yes, I have it', '喺度'), () => void run(() => call('key.have', { yes: true })), { kind: 'tonal', disabled: ask.busy })}${btn(tp('No', '冇咗'), () => { ask.lost = true; redrawModals(); }, { kind: 'outlined' })}</div>`}
    ${ask.lost && !k ? lost() : html`<form @submit=${(e: Event) => { e.preventDefault(); void run(() => call('key.check', { sheet: ask.typed })); }}>${input('leave-key', tp('Type it, to be sure', '打一次睇吓啱唔啱'), ask.typed, (v) => { ask.typed = v; }, { auto: 'off' })}<p class="muted">${tp('It is only checked on this device. It is not stored or sent.', '淨係喺呢部機度對，唔會存低亦唔會送出去。')}</p>${ask.wrong && !ask.lost ? html`<p class="f-wrong" role="alert">${ask.wrong}</p>` : nothing}${btn(tp('Check it', '對吓'), () => void run(() => call('key.check', { sheet: ask.typed })), { kind: 'outlined', disabled: ask.busy })}</form>`}
    ${k ? btn(tp('I do not have it any more', '我冇咗喇'), () => void run(async () => { await call('key.have', { yes: false }); }), { kind: 'text' }) : nothing}</section>`;
}
const lost = (): TemplateResult => (me().host?.kind === 'device' ? html`<form @submit=${(e: Event) => { e.preventDefault(); void renew(); }}><p>${tp('Then make a new one. The old one stops working.', '噉就整條新嘅，舊嗰條唔再用得。')}</p>${input('leave-password', tp('Your password', '你嘅密碼'), ask.password, (v) => { ask.password = v; }, { type: 'password', auto: 'current-password' })}${ask.wrong ? html`<p class="f-wrong" role="alert">${ask.wrong}</p>` : nothing}<div class="row wrap">${btn(tp('Make a new one', '整條新嘅'), () => void renew(), { kind: 'tonal', disabled: ask.busy })}${btn(tp('Back', '返去'), () => { ask.lost = false; ask.wrong = ''; redrawModals(); }, { kind: 'text' })}</div></form>`
  : html`<p>${tp('You sign in with your account at its host then, so keep its password.', '噉你要靠主機上面個戶口登入，記住個密碼。')}</p>`);
const renew = (): Promise<void> => run(async () => { const { sheet } = await call<{ sheet: string }>('key.new', { password: ask.password }); shut(); showSheet(sheet); });

const line = (i: string, head: string, text: unknown, act: unknown = nothing, names: string[] = []) => html`<li>${plain() ? nothing : icon(i)}<div><b>${head}</b>${names.map((x) => html`<span data-user-text>${x}</span>`)}<span>${text}</span></div>${act}</li>`;
export function leaveView(close: () => void): TemplateResult {
  // What changed and is not being sent is looked at once. Then the answer says what it waits for.
  const change = seen?.yes && past(seen) && !adding() ? `${me().standing?.open} ${me().standing?.stamp}` : '';
  if (me().sync?.state === 'working') worked = true; else if (seen && !asking && (worked || (change && change !== tried))) { worked = false; tried = change; void Promise.resolve().then(() => look(false)); }
  const v = seen, top = html`<div class="sheet-head"><h2>${question()}</h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${close}>×</button></div>`;
  if (!v) return html`${top}<p class="muted" aria-busy="true">${wrong || tp('Looking at your places', '睇緊你啲地方')}</p>${wrong ? btn(tp(...AGAIN), again, { kind: 'tonal' }) : nothing}`;
  const n = v.why.length, at = named(v.places, known()), key = v.why.some((w) => w.code === 'key'), ios = device() === 'ios';
  const old = v.yes && past(v), open = me().standing?.open ?? 0;
  const answer = old ? html`<div class="up-verdict me">${dotPicture('go', undefined, '')}<span class="up-text"><b>${tp('Not now, something is still on its way', '而家未得，仲有嘢送緊')}</b><span>${open ? tp(`${files(open)[0]} ${open === 1 ? 'is' : 'are'} not uploaded yet. Keep the app until the new answer is here.`, `${files(open)[1]}仲未上載完。等到有新答案先好刪個 app。`) : tp('Something changed since the last look. Keep the app until the new answer is here.', '上次睇完之後有嘢改過。等到有新答案先好刪個 app。')}</span></span></div>`
    : v.yes ? html`<div class="up-verdict ok">${dotPicture('up', undefined, '')}<span class="up-text"><b>${tp('Yes, you can', '可以')}</b><span>${v.files ? tp(`${v.files === 1 ? 'Your file is' : `All ${v.files} files are`} at ${at[0]}, looked at just now.`, `${v.files} 個檔案全部喺 ${at[1]}，啱啱睇過。`) : tp('There are no files yet.', '仲未有檔案。')}</span></span></div>`
    : html`<div class="up-verdict no">${dotPicture('bad', undefined, '')}<span class="up-text"><b>${tp('No, not yet', '仲未得')}</b><span>${tp(n === 1 ? 'One thing is missing.' : `${n} things are missing.`, `爭 ${n} 樣嘢。`)}</span></span></div>`;
  const chats = (n?: number) => (n ? tp(n === 1 ? '1 chat with a model' : `${n} chats with models`, `${n} 段同模型嘅對話`) : ''), downloads = (n?: number) => (n ? tp(n === 1 ? '1 download that is not finished' : `${n} downloads that are not finished`, `${n} 個未完成嘅下載`) : '');
  /** Of another account: what was counted before it was locked, and without a count that it goes all the same. */
  const theirs = (v.gone.others ?? []).map((x) => ({ email: x.email, text: x.chats === undefined || x.downloads === undefined ? tp('Its chats and unfinished downloads go as well, if it has any.', '佢有嘅對話同未完成嘅下載都會一齊冇咗。') : [chats(x.chats), downloads(x.downloads)].filter(Boolean).join(tp(', ', '、')) })).filter((x) => x.text);
  const spoiled = v.gone.spoiled ?? [];
  const gone = [v.gone.face ? tp('The key behind Face ID or the fingerprint. Turn it on again on the next device.', 'Face ID 或者指紋後面嗰條鎖匙。喺下一部機再開過。') : '', v.gone.pin ? tp('The PIN of the private vault. The next device asks once for its recovery code.', '私人夾萬個 PIN。下一部機要打一次佢條救命鎖匙。') : '', chats(v.gone.chats), downloads(v.gone.downloads)].filter(Boolean);
  return html`${top}<div role="status">${answer}</div>
    ${asking && !old ? html`<p class="muted" aria-busy="true">${tp('Looking once more. This answer is from before.', '再睇緊，呢個係之前嘅答案。')}</p>` : nothing}
    ${n ? html`<ul class="leave-list">${v.why.map((w) => { const r = rowOf(w); return line(r.icon, tp(...r.head), tp(...r.text), r.does ? btn(tp(...r.does[0]), (e: Event) => void r.does![1].call(null, ...([e] as unknown as [])), { kind: 'tonal' }) : nothing, r.names); })}</ul>` : nothing}
    ${key || v.way.by === 'key' && (v.yes || me().key) ? askKey() : nothing}
    <section><h3>${tp('To get in again you need', '再入返嚟要有')}</h3><ul class="leave-list">${v.way.by === 'host' ? line('account_circle', tp('Your account', '你個戶口'), html`<span data-user-text>${v.way.email}</span>${v.way.password ? tp(', with your password', '，同埋密碼') : ''}${v.way.google ? tp(v.way.password ? ' or with Google' : ', with Google', v.way.password ? '，或者用 Google' : '，用 Google') : ''}`) : line('key', tp('Your recovery key', '你條救命鎖匙'), tp('On the sign-in page press "I have an account", "I forgot it", and then "Open from a storage place".', '喺登入嗰版撳「我有戶口」、「唔記得咗」，再撳「喺儲存地方打開」。'))}${v.way.by === 'key' && v.way.sign.length ? line('login', tp(`The sign-in of ${named(v.way.sign, known())[0]}`, `${named(v.way.sign, known())[1]} 嘅登入`), tp('The next device asks for it once.', '下一部機會問你一次。')) : nothing}</ul></section>
    ${v.others?.length ? html`<section><h3>${tp('Other accounts on this device', '呢部機嘅其他戶口')}</h3><ul class="leave-list">${v.others.map((x) => line('account_circle', tp('Safe elsewhere when it signed out', '登出嗰陣喺其他地方穩陣'), tp(`Looked at ${when(x.at)[0]}.`, `${when(x.at)[1]} 睇過。`), nothing, [x.email]))}</ul></section>` : nothing}
    <section><h3>${tp('What goes with the app', '會同個 app 一齊冇咗嘅嘢')}</h3>${gone.length || theirs.length || spoiled.length ? html`<ul class="leave-gone">${gone.map((g) => html`<li>${g}</li>`)}${theirs.map((x) => html`<li><span data-user-text>${x.email}</span>: ${x.text}</li>`)}${spoiled.map((x) => html`<li><span data-user-text>${x.name}</span>: ${tp('An older version, or the one in the bin, is damaged on this device and lies nowhere else.', '舊版本或者垃圾桶嗰份喺呢部機壞咗，其他地方都冇。')}</li>`)}</ul>` : html`<p class="muted">${tp('Nothing else.', '冇其他嘢。')}</p>`}<p class="muted">${tp('A file that "Make room" took off this device stays at its storage place. That alone is always fine. Deleting the app takes everything off this device.', '「騰位」攞走咗嘅檔案照樣喺佢個儲存地方，淨係噉做一定冇問題。刪 app 就會將呢部機所有嘢一齊清走。')}</p>${ios ? html`<p class="muted">${tp('"Offload App" of the iPhone is something else: it keeps what the app has stored.', 'iPhone 嘅「卸載 App」係另一樣嘢，會留返個 app 存低嘅資料。')}</p>` : nothing}</section>
    <div class="actions row">${btn(tp('Look again', '再睇過'), again, { kind: 'text', icon: 'sync', disabled: asking })}</div>`;
}
export function openLeave(): void {
  if (document.querySelector('.leave-sheet')) return; clear(); seen = undefined; tried = ''; again();
  const m = openModal((mm) => leaveView(() => mm.close()), { label: question(), className: 'sheet up-sheet leave-sheet', onClose: clear }); shut = () => m.close();
}
