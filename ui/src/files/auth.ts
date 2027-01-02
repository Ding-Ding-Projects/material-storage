// Getting in: one form for a new account and for one that is there, the recovery key, a forgotten
// password, and the lock. Everything secret happens on this device; the account host only sees proof.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, iconBtn, plain, select } from '../c';
import { tp } from '../i18n';
import { zh } from '../cantonese';
import { redraw } from '../load';
import { copy, dialog, sound, toast } from '../ui';
import { download } from '../exports';
import { openModal, Modal } from '../modal';
import { logoSrc } from '../personal/logo';
import { call, HostKind, Kept, signOutAfter } from './client';
import { act, me } from './state';
import { askLink } from './link';
import { byCode, faceOn, isPhone, keptNow, named, offering, pick, useOther } from './face';
import { facePage, keptPage, phoneLock } from './face-pages';
import { veil } from './veil';
import { readInvite } from './invite';
import { googleButton, googleOr, googlePage, googleReady, googleWaiting, waiting } from './google';

type Way = 'new' | 'in' | 'lost' | 'place';
const f = { way: 'new' as Way, place: 'github' as 'github' | 'dockerhub' | 'quay' | 'folder', token: '', user: '', dir: '', before: '' as '' | 'firebase' | 'own' | 'device', email: '', password: '', host: '' as '' | 'firebase' | 'own' | 'device', base: '', invite: '', sheet: '', link: '', show: false, busy: false, wrong: '', sheetToKeep: '' };
const LAST = 'material-storage.host.v1';
try { const l = JSON.parse(localStorage.getItem(LAST) ?? '{}'); if (l.host) { f.host = l.host; f.base = l.base ?? ''; f.way = 'in'; } } catch { /* first time */ }
/** Scanned from another device: the email is known, only the password is missing. */
if (typeof location !== 'undefined' && readInvite(location.hash)) { f.email = readInvite(location.hash); f.way = 'in'; f.host = 'own'; f.base = location.origin; history.replaceState(null, '', '#/home'); }
/** Served by a host of your own, the page belongs to that host. */
const here = typeof location !== 'undefined' && /^https?:$/.test(location.protocol) && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && !(globalThis as any).Capacitor ? location.origin : '';
let served: boolean | undefined;
async function lookHere(): Promise<void> { if (served !== undefined || !/^https?:$/.test(location.protocol) || (globalThis as any).Capacitor) return; served = false; try { const r = await fetch('./api/v1/about'), o = await r.json(); if (o?.name === 'Material Storage') { served = true; if (!f.host) { f.host = 'own'; f.base = here || location.origin; if (o.accounts !== 'first') f.way = 'in'; } redraw(); } } catch { /* not served by a host */ } }
const which = () => f.host || (me().ready.firebase ? 'firebase' : 'device');
const host = (): HostKind => (which() === 'own' ? { kind: 'own', base: f.base } : which() === 'device' ? { kind: 'device' } : { kind: 'firebase' });

/** Six words and a number: long enough for years of guessing, and it can be typed on a phone. */
const WORDS = 'anchor apple arrow autumn bacon badge bamboo banana basket beach berry bicycle biscuit blanket blossom bottle branch bread breeze bridge bubble bucket butter button cabin cactus camera candle canoe canvas carbon carpet carrot castle cedar cello chalk cherry chess cinema circle citrus clay cliff clock cloud clover coach cobalt coconut coffee comet copper coral corner cotton cousin crane crayon cricket crystal curtain daisy dance dawn denim desert diamond dinner dolphin donkey dragonfly drum eagle earth echo elbow ember engine evening fabric falcon feather fern ferry fiddle finger flame flannel flute forest fossil fountain fridge frost galaxy garden garlic ginger glacier globe goose grain grape gravel guitar hammer harbor harvest hazel helmet heron hiking honey horizon igloo indigo island ivory jacket jade jasmine jelly jungle kayak kettle kitten koala ladder lagoon lantern lava lemon lentil library lilac lime linen lizard lobster lotus lunar magnet mango maple marble meadow melon meteor mint mirror mitten monsoon mosaic moss muffin museum napkin nectar needle noodle north nutmeg oasis ocean olive onion opal orbit orchid otter oyster paddle palm panda papaya paper parade parrot pasta peach pebble pelican pencil pepper piano pickle pigeon pillow pine planet plum pocket polar pond popcorn poppy postcard potato prairie pretzel pumpkin puzzle quartz quilt rabbit radish rain raven ribbon river robin rocket rope rose saddle saffron sail salmon sandal sardine satin scarf shadow shell silver sketch sleet slipper snow socket sparrow spice spinach spiral spoon spring spruce squash stable statue stone storm straw summer sunset swan sweater tablet tango teapot temple thimble thunder ticket tiger timber toast tomato trail trumpet tulip tundra tunnel turnip turtle umbrella valley vanilla velvet village violet violin waffle walnut walrus water weasel wheat whistle willow window winter wizard wolf wool yellow yogurt zebra zinc'.split(' ');
export function makePassword(): string { const n = new Uint32Array(7); crypto.getRandomValues(n); return `${[...n.subarray(0, 6)].map((x) => WORDS[x % WORDS.length]).join(' ')} ${10 + (n[6] % 90)}`; }

async function go(): Promise<void> {
  f.busy = true; f.wrong = ''; redraw();
  try {
    const o = { email: f.email, password: f.password, host: host() };
    if (f.way === 'new') { const r = await call('create', { ...o, invite: f.invite || undefined }); f.sheetToKeep = r.sheet; }
    else if (f.way === 'in') await call('signIn', o);
    else if (f.way === 'place') await call('fromPlace', { ...o, sheet: f.sheet, invite: f.invite || undefined, place: { kind: f.place, token: f.token, user: f.user, dir: f.dir } });
    else await call('recover', { ...o, sheet: f.sheet, link: f.link || undefined });
    try { localStorage.setItem(LAST, JSON.stringify({ host: which(), base: f.base })); } catch { /* no storage */ }
    sound('success'); f.password = f.sheet = f.link = f.token = '';
  } catch (e) { const code = (e as any).code; f.wrong = zh((e as Error).message) ?? String(e); if (code === 'taken') f.way = 'in'; if (code === 'invite' || code === 'closed') f.show = true; sound('error'); }
  f.busy = false; redraw();
}
/** Google is only asked for an account at the shared host. */
export const usedShared = (): void => { f.host = 'firebase'; f.password = ''; f.wrong = ''; try { localStorage.setItem(LAST, JSON.stringify({ host: 'firebase', base: f.base })); } catch { /* no storage */ } };
/** The account host is gone: any storage place and the recovery key are enough. The account then lives here, or at another host. */
const toPlace = () => { f.before = f.host; f.host = 'device'; f.way = 'place'; f.wrong = ''; redraw(); };
const back = () => { if (f.way === 'place') { f.host = f.before; f.way = 'lost'; } else f.way = 'in'; f.wrong = ''; redraw(); };
const page = (label: string, url: string) => btn(label, () => { window.open(url, '_blank', 'noopener'); }, { kind: 'text', icon: 'open_in_new' });
function placeFields(): TemplateResult {
  const folder = !!me().can.folder;
  return html`${select(tp('Where your files are', '你啲檔案喺邊'), f.place, [['github', 'GitHub'], ['dockerhub', 'Docker Hub'], ['quay', 'Quay.io'], ...(folder ? [['folder', tp('A folder or a USB disk', '資料夾或者 USB 碟')] as [string, string]] : [])], (v) => { f.place = v as typeof f.place; f.token = ''; f.wrong = ''; redraw(); })}
    ${f.place === 'folder' ? html`<div class="f-go"><span data-user-text>${f.dir || tp('No folder yet', '仲未揀')}</span>${btn(tp('Choose the folder', '揀資料夾'), async () => { const d = await (globalThis as any).materialStorage?.storage?.pickFolder?.(); if (d) { f.dir = d; f.wrong = ''; redraw(); } }, { kind: 'tonal', icon: 'folder_open' })}</div>`
      : html`${f.place === 'dockerhub' || f.place === 'quay' ? input('gate-user', f.place === 'quay' ? tp('Name of the robot account', 'Robot 戶口個名') : tp('Docker Hub name', 'Docker Hub 個名'), f.user, (v) => { f.user = v; }) : nothing}${input('gate-token', 'Token', f.token, (v) => { f.token = v; }, { type: 'password', help: f.place === 'github' ? tp('Open the page, press Generate token, and paste it here.', '打開個頁面，撳 Generate token，再貼喺度。') : f.place === 'quay' ? tp('Open the page, press your name, then Robot Accounts, and copy the token of the robot.', '打開個頁面，撳你個名，再撳 Robot Accounts，抄個 robot 嘅 token。') : tp('Open the page, choose Read, Write, Delete, press Generate, and paste it here.', '打開個頁面，揀 Read, Write, Delete，撳 Generate，再貼喺度。'), end: page(tp('Get one', '攞一個'), f.place === 'github' ? 'https://github.com/settings/tokens/new?scopes=public_repo&description=Material%20Storage' : f.place === 'quay' ? 'https://quay.io/repository/' : 'https://app.docker.com/settings/personal-access-tokens/create') })}`}`;
}
export const input = (id: string, label: string, value: string, set: (v: string) => void, o: { type?: string; auto?: string; help?: unknown; end?: unknown; below?: unknown; focus?: boolean } = {}) => html`<label class="f-in"><span>${label}</span><span class="f-in-row"><input id=${id} type=${o.type ?? 'text'} autocomplete=${o.auto ?? 'off'} data-no-draft autocapitalize="none" spellcheck="false" ?autofocus=${o.focus} .value=${value} @input=${(e: Event) => { set((e.target as HTMLInputElement).value); f.wrong = ''; }}>${o.end ?? nothing}</span>${o.help || o.below ? html`<span class="f-in-help"><small>${o.help ?? nothing}</small>${o.below ?? nothing}</span>` : nothing}</label>`;

/** From the screen of an account that was signed out here. */
export function lostAt(k: Kept): void { Object.assign(f, { way: 'lost', email: k.email, host: k.host.kind, base: k.host.kind === 'own' ? k.host.base : f.base, password: '', wrong: '' }); useOther(); }
export function otherAccount(k: Kept): void { Object.assign(f, { way: 'in', email: f.email === k.email ? '' : f.email, password: '', wrong: '' }); useOther(); }
export function gate(): TemplateResult {
  void lookHere(); const w = which(), s = me(), place = f.way === 'place', lost = f.way === 'lost' || place, mail = lost && w === 'firebase';
  const title = f.way === 'new' ? tp('Your files, locked by you', '你啲檔案，你自己鎖') : f.way === 'in' ? tp('Welcome back', '歡迎返嚟') : tp('Get back in', '入返去');
  const lead = f.way === 'new' ? tp('Pick a password that only you know. Everything is locked on this device, and nobody else can open it. Not even us.', '揀個淨係你知嘅密碼。所有嘢喺呢部機上鎖，其他人開唔到，連我哋都開唔到。') : f.way === 'in' ? tp('Your files, storage places and settings come with you.', '你啲檔案、儲存地方同設定會跟住你。')  : place ? tp('Every storage place keeps what is needed to begin again. Your recovery key opens it, and stays the same.', '每個儲存地方都留低咗重新開始要用嘅嘢。你條救命鎖匙開到，而且唔使換。') : tp('With your recovery key you choose a new password. Nothing is lost.', '用你條救命鎖匙揀過個新密碼，冇嘢會唔見。');
  return html`<div class="f-gate"><div class="f-once"><section>${plain() ? nothing : html`<img src=${logoSrc()} width="56" height="56" alt="">`}<h1>${title}</h1><p>${lead}</p>
      <ul class="f-why">${[['lock', tp('Locked before it leaves', '出門之前先鎖')], ['cloud_done', tp('Free places of your own', '你自己嘅免費地方')], ['devices', tp('On every device', '每部機都有')]].map(([i, x]) => html`<li>${plain() ? nothing : icon(i)}${x}</li>`)}</ul></section>
    <form @submit=${(e: Event) => { e.preventDefault(); void go(); }}>
      ${lost ? nothing : html`<div class="seg f-seg wide" role="group" aria-label=${tp('New or not', '新定舊')}><button type="button" aria-pressed=${String(f.way === 'new')} @click=${() => { f.way = 'new'; redraw(); }}>${tp('New here', '新嚟')}</button><button type="button" aria-pressed=${String(f.way === 'in')} @click=${() => { f.way = 'in'; redraw(); }}>${tp('I have an account', '我有戶口')}</button></div>`}
      ${isPhone() ? (s.kept ?? []).map((k) => btn(tp(`Back to ${k.email}`, `返去 ${k.email}`), () => pick(k.vault), { kind: 'tonal' })) : nothing}
      ${place ? placeFields() : nothing}
      ${w === 'own' ? input('gate-base', tp('Address of your host', '你部機嘅地址'), f.base, (v) => { f.base = v; }, { auto: 'url', help: served && f.base === (here || location.origin) ? tp('This page comes from it.', '呢個頁面就係佢出嘅。') : undefined }) : nothing}
      ${input('gate-email', tp('Email', '電郵'), f.email, (v) => { f.email = v; }, { type: 'email', auto: 'username', focus: !place, help: w === 'device' && (f.way === 'new' || place) ? tp('Only a name for now. No mail is sent.', '暫時當個名用，唔會寄信。') : undefined })}
      ${lost ? input('gate-sheet', tp('Recovery key', '救命鎖匙'), f.sheet, (v) => { f.sheet = v; }, { help: tp('8 groups of 4, from the file or paper you kept.', '8 組，每組 4 個字，喺你留低嘅檔案或者紙上面。') }) : nothing}
      ${mail ? input('gate-link', tp('The link from the email', '電郵入面條連結'), f.link, (v) => { f.link = v; }, { end: btn(tp('Send the email', '寄封信'), async () => { const r = await act('askMail', { email: f.email, host: host() }); if (r) toast(tp('Look in your mail and copy the link without opening it.', '去睇信，複製條連結，唔好撳開佢。')); }, { kind: 'text' }), help: tp('Copy the link from the mail. Do not open it.', '喺封信度複製條連結，唔好撳開。') }) : nothing}
      ${input('gate-password', lost ? tp('New password', '新密碼') : tp('Password', '密碼'), f.password, (v) => { f.password = v; }, { type: f.show ? 'text' : 'password', auto: f.way === 'in' ? 'current-password' : 'new-password', below: f.way === 'in' ? undefined : btn(tp('Make one for me', '幫我整個'), () => { f.password = makePassword(); f.show = true; redraw(); }, { kind: 'text' }), end: html`${iconBtn(f.show ? 'visibility_off' : 'visibility', f.show ? tp('Hide it', '收埋') : tp('Show it', '睇下'), () => { f.show = !f.show; redraw(); })}`, help: f.way === 'in' ? undefined : tp('At least 12 characters. A few words work well.', '最少 12 個字，幾個英文字就好好。') })}
      ${f.wrong ? html`<p class="f-wrong" role="alert">${f.wrong}</p>` : nothing}
      <div class="f-go">${lost ? btn(tp('Back', '返去'), back, { kind: 'text' }) : f.way === 'in' ? btn(tp('I forgot it', '唔記得咗'), () => { f.way = 'lost'; redraw(); }, { kind: 'text' }) : html`<span></span>`}${btn(f.busy ? tp('Making the keys', '整緊鎖匙') : f.way === 'new' ? tp('Start', '開始') : f.way === 'in' ? tp('Sign in', '登入') : place ? tp('Open my files', '打開我啲檔案') : tp('Set it', '設定'), () => void go(), { important: true, disabled: f.busy })}</div>
      <button type="submit" hidden></button>
      ${!lost && w === 'firebase' && googleReady() ? googleOr() : nothing}
      ${f.way === 'lost' ? html`<p class="f-foot">${btn(tp('The host is gone? Open from a storage place.', '主機冇咗？喺儲存地方打開'), toPlace, { kind: 'text', icon: 'cloud_download' })}</p>` : nothing}
      <details class="f-where" ?open=${w === 'own' && !served}><summary>${tp('Where the account lives', '戶口擺喺邊')}: <b>${w === 'own' ? tp('your own host', '你自己部機') : w === 'device' ? tp('this device', '呢部機') : tp('our shared host', '我哋部共用機')}</b></summary>
        ${select(tp('Account host', '戶口主機'), w, [...(s.ready.firebase ? [['firebase', tp('Our shared host, at Firebase. Free.', '我哋嘅共用機，喺 Firebase，免費')] as [string, string]] : []), ['own', tp('A host I run myself', '我自己開嘅機')], ['device', tp('Only this device, for now', '暫時淨係呢部機')]], (v) => { f.host = v as typeof f.host; redraw(); })}
        <p class="muted">${w === 'device' ? tp('Nothing is stored anywhere else. You can move the account to a host later and get it on your other devices.', '唔會擺去第二度。之後可以搬去主機，其他機就用得到。') : tp('It keeps one small locked record: which places you use and your settings. It cannot open it.', '佢淨係留一份細細份、上咗鎖嘅紀錄：你用邊啲地方同埋設定。佢開唔到。')}</p>
        ${(f.way === 'new' || place) && w === 'own' ? input('gate-invite', tp('Invitation or first account code', '邀請碼或者首次開戶碼'), f.invite, (v) => { f.invite = v; }, { type: 'password', auto: 'off' }) : nothing}</details>
      <p class="f-foot">${btn(tp('Open a link someone sent', '打開人哋送嘅連結'), () => askLink(), { kind: 'text', icon: 'link' })}</p></form></div></div>`;
}

const sheetFile = (sheet: string) => `Material Storage recovery key\n\n${sheet}\n\nAccount: ${me().email ?? ''}\nMade: ${new Date().toISOString().slice(0, 10)}\n\nWhoever has this key can open your files. Print it, or keep it away from this device.\nWith it you can set a new password, or open your files from any storage place when the account host is gone.\n`;
/** Shown once, right after a new account. It stays until the key was kept or the person says so. */
export function keepSheet(): TemplateResult | null {
  if (!f.sheetToKeep) return null; const s = f.sheetToKeep, leave = async () => { if (!kept && (await dialog(tp('Go on without keeping it?', '唔留低就走？'), tp('Without this key a forgotten password cannot be repaired by anyone.', '冇咗條鎖匙，唔記得密碼就冇人救到你。'), [{ label: tp('Go back', '返去'), value: 'cancel', primary: true }, { label: tp('Go on', '照走'), value: 'ok' }], 'danger')) !== 'ok') return; f.sheetToKeep = ''; kept = false; location.hash = '#/files'; redraw(); };
  return html`<div class="f-gate"><div class="f-once one"><section><h1>${tp('Keep this key', '收好條鎖匙')}</h1><p>${tp('If you ever forget your password, this is the only way back in. It is shown once.', '萬一唔記得密碼，淨係靠佢入返去。淨係顯示一次。')}</p>
    <div class="f-words" role="text" aria-label=${s}>${s.split(' ').map((w) => html`<span>${w}</span>`)}</div>
    <div class="f-go">${btn(tp('Copy', '複製'), () => { void copy(s, tp('The key', '條鎖匙')); kept = true; redraw(); }, { kind: 'text', icon: 'content_copy' })}${btn(tp('Print', '列印'), () => { kept = true; print(); redraw(); }, { kind: 'text', icon: 'print' })}${btn(tp('Save as a file', '存做檔案'), () => { download('Material Storage recovery key.txt', sheetFile(s), 'text/plain'); kept = true; redraw(); }, { kind: kept ? 'tonal' : 'filled', icon: 'download', important: !kept })}${btn(tp('Next', '下一步'), () => void leave(), { kind: kept ? 'filled' : 'outlined', important: kept })}</div></section></div></div>`;
}
let kept = false;
/** The same page for a recovery key that was made anew. */
export const showSheet = (sheet: string): void => { f.sheetToKeep = sheet; kept = false; redraw(); };

let unlock = '', bad = '', opening = false;
export function lockPage(): TemplateResult {
  const go = async () => { opening = true; bad = ''; redraw(); try { await call('unlock', { password: unlock }); unlock = ''; } catch (e) { bad = zh((e as Error).message) ?? ''; } opening = false; redraw(); };
  return html`<div class="f-gate"><div class="f-once one small"><form @submit=${(e: Event) => { e.preventDefault(); void go(); }}><h1>${tp('Locked', '鎖住咗')}</h1><p data-user-text>${me().email}</p>${waiting('unlock') ? googleWaiting() : html`${me().ways?.password === false ? nothing : input('unlock', tp('Password', '密碼'), unlock, (v) => { unlock = v; }, { type: 'password', auto: 'current-password', focus: true })}${bad ? html`<p class="f-wrong" role="alert">${bad}</p>` : nothing}<div class="f-go">${btn(tp('Sign out', '登出'), () => void signOut(), { kind: 'text' })}${me().ways?.password === false ? nothing : btn(opening ? tp('Opening', '打開緊') : tp('Open', '打開'), () => void go(), { important: true, disabled: opening })}</div>${googleReady() && me().ways?.google ? html`<div class="f-or"><span>${tp('or', '或者')}</span></div>${googleButton('unlock')}` : nothing}`}<button type="submit" hidden></button></form></div></div>`;
}
export async function signOut(): Promise<void> {
  // With a face the account stays here, locked. Forgetting it is a choice of its own, and then it goes on as without a face.
  const stays = isPhone() && faceOn(); let forget = false;
  if (stays) {
    const key = me().face === 'bound' ? byCode() ? named('Only {code} or your password opens them again.', '淨係 {code} 或者你嘅密碼先開得返。') : named('Only {name}, {code} or your password opens them again.', '淨係 {name}、{code} 或者你嘅密碼先開得返。') : named('This device cannot tie the key to {name}. It asks before it opens them again, and your password works too.', '呢部機冇辦法將鎖匙綁住 {name}，佢會問過先再打開，用密碼都得。');
    const a = await dialog(tp('Sign out?', '登出？'), html`<p>${tp('Your files close. This device keeps your account, your files and their key, all locked.', '啲檔案會閂埋。呢部機會留低你個戶口、啲檔案同條鎖匙，全部鎖住。')} ${key}</p><p>${tp('What was not sent yet waits here and goes on after that.', '未送嘅會喺度等，開返之後先繼續送。')}</p>`, [{ label: tp('Cancel', '取消'), value: 'cancel' }, { label: tp('Sign out and forget this phone', '登出兼忘記呢部電話'), value: 'forget' }, { label: tp('Sign out', '登出'), value: 'ok', primary: true }], 'confirm');
    if (a === 'ok') { try { if (!(await signOutAfter(async () => 'sent'))) return; } catch (e) { toast(zh((e as Error).message) ?? String(e), { tone: 'error' }); return; } f.way = 'in'; redraw(); return; } if (a !== 'forget') return; forget = true;
  }
  const only = me().host?.kind === 'device', lost = (me().drives ?? []).filter((d) => d.waiting && !d.places.length && !d.leaving), left = me().drives ? !me().drives!.some((d) => d.places.length) : !me().places?.some((p) => !p.off && !p.away);
  const ok = (await dialog(forget ? tp('Sign out and forget this phone?', '登出兼忘記呢部電話？') : tp('Sign out?', '登出？'), me().locked && !only ? tp('It is locked, so nothing can be sent first. Anything not sent to your storage places yet would be lost. Open it first to keep it.', '鎖住咗，冇得先送出去。未送到儲存地方嘅嘢會冇咗。想留低就先打開佢。') : only ? tp('This account lives on this device. The files stay here, locked, and open again with your password.', '呢個戶口擺喺呢部機。啲檔案會鎖住留喺度，用密碼就開返。') : left ? tp('Your files are not at any storage place yet. Signing out removes them from this device for good.', '你啲檔案仲未去到任何儲存地方。登出會永久喺呢部機刪除。') : tp('The files leave this device and stay at your storage places. What was not sent yet is sent first.', '啲檔案會離開呢部機，留喺你嘅儲存地方。未送嘅會先送出去。'), [{ label: tp('Cancel', '取消'), value: 'cancel' }, { label: tp('Sign out', '登出'), value: 'ok', primary: true }], only || (!left && !me().locked) ? 'confirm' : 'danger')) === 'ok';
  if (!ok) return;
  try {
    const gone = await signOutAfter(async () => {
      if (only) return 'sent';
      // Nothing can be sent while locked, and there may be nowhere to send it.
      if (left || me().locked) return 'unsent';
      const r = await act<{ errors?: unknown[]; stopped?: boolean; left?: { name: string }[] }>('sync', { all: true }), names = r?.left?.length ? r.left.map((d) => d.name || tp('My drive', '我隻碟')) : lost.map((d) => d.name);
      if (r && !r.stopped && !r.errors?.length && !names.length) return 'sent';
      return (await dialog(tp('Not everything was sent', '仲未送晒'), names.length ? tp(`Sign out anyway? What is only here is lost. That is in: ${names.join(', ')}.`, `照登出？淨係喺度嘅嘢會冇咗，喺呢啲碟入面：${names.join('、')}。`) : tp('Sign out anyway? What is only here is lost.', '照登出？淨係喺度嘅嘢會冇咗。'), [{ label: tp('Stay', '留低'), value: 'cancel', primary: true }, { label: tp('Sign out', '登出'), value: 'ok' }], 'danger')) === 'ok' ? 'unsent' : 'stay';
    }, { forget });
    if (!gone) return;
  } catch (e) { toast(zh((e as Error).message) ?? String(e), { tone: 'error' }); return; }
  f.way = 'in'; redraw();
}
function form(title: string, view: (m: Modal, s: { busy: boolean; wrong: string; v: Record<string, string> }) => TemplateResult, run: (v: Record<string, string>) => Promise<unknown>, yes: string): void {
  const s = { busy: false, wrong: '', v: {} as Record<string, string> };
  openModal((m) => { const go = async () => { s.busy = true; s.wrong = ''; m.redraw(); try { await run(s.v); m.close(); } catch (e) { s.wrong = zh((e as Error).message) ?? ''; s.busy = false; m.redraw(); } }; return html`<div class="sheet-head"><h2>${title}</h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${() => m.close()}>×</button></div><form class="f-form" @submit=${(e: Event) => { e.preventDefault(); void go(); }}>${view(m, s)}${s.wrong ? html`<p class="f-wrong" role="alert">${s.wrong}</p>` : nothing}<div class="actions row">${btn(tp('Cancel', '取消'), () => m.close(), { kind: 'text' })}${btn(s.busy ? tp('Working', '做緊') : yes, () => void go(), { important: true, disabled: s.busy })}</div><button type="submit" hidden></button></form>`; },
  // What opens the account does not wait in the memory while the files are locked. The rest of the form does.
  { label: title, className: 'sheet f-small', forget: () => { for (const k of ['old', 'next', 'password']) delete s.v[k]; } });
}
export const changePassword = (): void => form(tp('Change the password', '改密碼'), (_m, s) => html`${input('old', tp('Password now', '而家嘅密碼'), s.v.old ?? '', (v) => { s.v.old = v; }, { type: 'password', auto: 'current-password' })}${input('next', tp('New password', '新密碼'), s.v.next ?? '', (v) => { s.v.next = v; }, { auto: 'new-password', help: tp('At least 12 characters. Your other devices ask for it once.', '最少 12 個字。其他機會問一次。') })}`, async (v) => { await call('changePassword', { old: v.old ?? '', password: v.next ?? '' }); toast(tp('Changed', '改好')); }, tp('Change', '改'));
/** For an account that only Google and the recovery key open so far. */
export const setPassword = (): void => form(tp('Set a password', '設定密碼'), (_m, s) => html`${input('next', tp('New password', '新密碼'), s.v.next ?? '', (v) => { s.v.next = v; }, { type: 'password', auto: 'new-password', help: tp('At least 12 characters. A few words work well.', '最少 12 個字，幾個英文字就好好。') })}`, async (v) => { await call('google.password', { password: v.next ?? '' }); toast(tp('Set', '設定好')); }, tp('Set it', '設定'));
export const moveHouse = (): void => form(tp('Move the account to a host', '將戶口搬去主機'), (m, s) => html`<p>${tp('Then your other devices can sign in too. Files and keys stay the same.', '之後其他機都登入到。檔案同鎖匙唔變。')}</p>${select(tp('Host', '主機'), s.v.kind ?? (me().ready.firebase ? 'firebase' : 'own'), [...(me().ready.firebase ? [['firebase', tp('Our shared host, at Firebase. Free.', '我哋嘅共用機，喺 Firebase，免費')] as [string, string]] : []), ['own', tp('A host I run myself', '我自己開嘅機')]], (v) => { s.v.kind = v; m.redraw(); })}${(s.v.kind ?? (me().ready.firebase ? 'firebase' : 'own')) === 'own' ? html`${input('mv-base', tp('Its address', '佢個地址'), s.v.base ?? '', (v) => { s.v.base = v; })}${input('mv-inv', tp('Invitation, if it asks for one', '如果要邀請碼'), s.v.invite ?? '', (v) => { s.v.invite = v; })}` : nothing}${input('mv-mail', tp('Email', '電郵'), s.v.email ?? me().email ?? '', (v) => { s.v.email = v; }, { type: 'email' })}${input('mv-pw', tp('Your password', '你嘅密碼'), s.v.password ?? '', (v) => { s.v.password = v; }, { type: 'password' })}`,
  async (v) => { const kind = v.kind ?? (me().ready.firebase ? 'firebase' : 'own'), r = await call('rehost', { ...(v.anyway ? { anyway: true } : {}), email: v.email || me().email, password: v.password ?? '', invite: v.invite || undefined, host: kind === 'own' ? { kind, base: v.base ?? '' } : { kind } }).catch((e: { code?: string; message: string }) => { if (e.code !== 'old-host') throw e; v.anyway = '1'; throw new Error(`${zh(e.message)} ${tp('Press Move again to go on without it.', '再撳「搬」就唔等佢。')}`); }); f.sheetToKeep = r.sheet; kept = false; redraw(); }, tp('Move', '搬'));
/** What covers the window instead of the pages, or null. */
export function cover(): TemplateResult | null { const s = me(); if (!s.signedIn) { const k = keptNow(); return k ? keptPage(k) : googlePage() ?? gate(); } if (s.locked || veil.on) return isPhone() ? phoneLock() : lockPage(); return keepSheet() ?? (isPhone() && offering() ? facePage() : null); }
