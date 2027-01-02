// What a person sees of it: the one offer, the sign-in screen of an account that was signed out here, the lock screen of a
// phone, and the switch in Settings and on the account page.
import { nothing, TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { html } from '../words';
import { btn, icon, plain } from '../c';
import { tp } from '../i18n';
import { zh } from '../cantonese';
import { redraw } from '../load';
import { dialog } from '../ui';
import { logoSrc } from '../personal/logo';
import { allWork } from '../workbar';
import { input, lostAt, otherAccount, signOut } from './auth';
import { call, Kept } from './client';
import { askByItself, busyNow, byCode, canAsk, faceIcon, faceOn, hides, keptNow, lifted, named, notNow, openKept, openWith, openWithFace, phoneNow, pick, setHides, turnOff, turnOn, wasRefused, whyNot, working } from './face';
import { touched } from './idle';
import { act, me } from './state';
import { veil } from './veil';

const wrong = (text: string) => html`<p class="f-wrong f-said" role="alert">${plain() ? nothing : icon('error')}<span>${text}</span></p>`;
/** The button that asks. While the phone asks it waits, and says so. */
const asks = (label: string, run: () => void, o: { icon?: string } = {}) => html`<div class="f-main" aria-busy=${String(busyNow())}>${btn(busyNow() ? tp('Asking', '問緊') : label, run, { important: true, disabled: busyNow(), icon: o.icon })}</div>`;
/** Puts the focus where a screen begins, once for each time it appears. */
let at = '';
function begin(screen: string, where: string): void { if (at === screen && document.querySelector('.f-phone')) return; at = screen; setTimeout(() => { const a = document.activeElement; if (!a || a === document.body || !a.isConnected || !a.matches('.f-phone input')) document.querySelector<HTMLElement>(where)?.focus(); }, 0); }

/** Offered once, after a sign-in or for somebody who is signed in already. */
export function facePage(): TemplateResult {
  if (busyNow()) at = ''; else begin('offer', wasRefused() ? '.f-phone .f-main > *' : '.f-phone h1');
  const why: [string, string][] = [['logout', tp('While you are signed in it never asks, not when the app starts and not when you come back. After you sign out it asks each time the app opens.', '你登入咗嗰陣唔會問，打開個程式或者返嚟都唔會。登出之後，每次打開個程式都會問。')], ['lock_open', tp('While you are signed in, anybody who can use this unlocked device can open the app. If you want a lock for that, Settings has one: Lock by itself.', '你登入咗嗰陣，邊個用到呢部開咗鎖嘅機，就打開到個程式。想要鎖，設定有「自己鎖」。')], ['password', tp('Your password always works too.', '用密碼一樣開到。')]];
  return html`<div class="f-gate"><div class="f-once one small f-phone"><section>${plain() ? nothing : html`<span class="f-big">${icon(faceIcon())}</span>`}<h1 tabindex="-1">${named('Open with {name}?', '用 {name} 打開？')}</h1><p>${named('When you sign out on this device, your files close. Then {name} opens them again, without typing.', '你喺呢部機登出，啲檔案就會閂埋。之後用 {name} 就開返，唔使打字。')}</p>
    <ul class="f-why">${why.map(([i, x]) => html`<li>${plain() ? nothing : icon(i)}<span>${x}</span></li>`)}</ul></section>
    ${wasRefused() ? wrong(tp('Not turned on, because this device did not say yes. Try again, or leave it for now.', '未開到，因為呢部機冇話得。再試過，或者遲啲先。')) : nothing}
    ${asks(named('Use {name}', '用 {name}'), () => void turnOn())}${btn(tp('Not now', '而家唔使'), notNow, { kind: 'text', disabled: busyNow() })}
    <p class="muted">${byCode() ? tp('You can change this in Settings.', '之後可以喺設定改。') : named('Whoever knows {code} can open them too. You can change this in Settings.', '知道 {code} 嘅人都開到。之後可以喺設定改。')}</p></div></div>`;
}

let typed = '', bad = '', opening = false;
async function open(): Promise<void> {
  if (opening) return; opening = true; bad = ''; redraw();
  // While work runs behind the cover the files are open, so the password is looked at and not used.
  try { await call(me().locked ? 'unlock' : 'face.password', { password: typed }); typed = ''; touched(); if (!me().locked) lifted(); } catch (e) { bad = zh((e as Error).message) ?? ''; }
  opening = false; redraw();
}
/** How far everything is together, and nothing when one of them cannot tell. */
function far(): number | undefined { const l = allWork().filter((w) => !w.held); return l.length && l.every((w) => w.share !== undefined) ? Math.round((l.reduce((n, w) => n + Math.min(1, w.share!), 0) / l.length) * 100) : undefined; }
/** Nothing here names a file: whoever holds the phone may not be its owner. */
function still(): TemplateResult {
  const n = far(), name = tp('Still working', '仲做緊嘢');
  return html`<div class="f-still"><div><strong role="status">${name}</strong>${n === undefined ? nothing : html`<span>${n}%</span>`}</div><span class="work-meter ${n === undefined ? 'unsure' : ''}" role="progressbar" aria-label=${name} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${n ?? nothing} style=${n === undefined ? nothing : `--share:${n}%`}><i style=${n === undefined ? '' : `width:${Math.max(2, n)}%`}></i></span><small>${tp('It goes on while this screen is open.', '呢個畫面開住就會繼續做。')}</small></div>`;
}
const SAID: Record<string, () => string> = {
  no: () => tp('That did not work. Try again, or type your password.', '唔得。再試過，或者打密碼。'),
  many: () => tp('Too many tries. Lock this device and open it once, or type your password.', '試得太多次。鎖一次呢部機再開返，或者打密碼。'),
  gone: () => named('This device no longer has the key for {name}. Type your password once, then it works again.', '呢部機冇咗 {name} 用嘅鎖匙。打一次密碼，之後又用得返。'),
  unkept: () => named('This device could not keep the key for {name}. Type your password.', '呢部機留唔住 {name} 用嘅鎖匙。請打密碼。'),
  new: () => named('The faces or fingers of this device were changed. Type your password once, then {name} works again.', '呢部機嘅面容或者指紋改過。打一次密碼，之後 {name} 又用得返。'),
  changed: () => tp('The password of this account was changed on another device. Type the new one.', '呢個戶口喺第二部機改咗密碼。請打新嗰個。'),
  signin: () => tp('The account host does not accept this device any more. The password may have been changed on another device. Type the password of today.', '戶口主機唔再認呢部機，可能喺第二部機改咗密碼。請打而家嘅密碼。'),
  removed: () => tp('This account is not at its host any more. Your password or your recovery key still opens the files that are here.', '主機度已經冇咗呢個戶口。用你嘅密碼或者救命鎖匙，照樣開到喺度嘅檔案。'),
  none: () => tp('This device has no code any more, so only your password opens the files.', '呢部機冇咗開機密碼，所以淨係用你嘅密碼先開到。'),
};
/** The account that was signed out here. It asks once by itself, and the password always works. */
export function keptPage(k: Kept): TemplateResult {
  const main = canAsk(), no = k.why ?? (phoneNow() && !phoneNow()!.ready ? 'none' : whyNot()), said = SAID[no]?.(), more = (me().kept ?? []).filter((x) => x.vault !== k.vault); askByItself();
  if (busyNow()) at = ''; else begin(`kept ${k.vault} ${main}`, main ? '.f-phone .f-main > *' : '#unlock');
  const go = async () => { if (opening) return; opening = true; bad = ''; redraw(); try { await call('kept.password', { vault: k.vault, password: typed }); typed = ''; touched(); } catch (e) { bad = zh((e as Error).message) ?? ''; } opening = false; redraw(); };
  const forget = async () => { if ((await dialog(tp('Forget this account on this device?', '喺呢部機忘記呢個戶口？'), k.host.kind === 'device' ? named('{name} opens it no more. The files stay here, locked, and open again with your password.', '{name} 就開唔到佢。啲檔案會鎖住留喺度，用密碼就開返。') : tp('Its files leave this device. What was not sent yet is lost for good. What is at your storage places stays there.', '佢啲檔案會離開呢部機，未送嘅會永久冇咗。喺你啲儲存地方嘅就會留喺嗰度。'), [{ label: tp('Cancel', '取消'), value: 'cancel', primary: true }, { label: tp('Forget it', '忘記佢'), value: 'ok' }], 'danger')) === 'ok') await act('kept.forget', { vault: k.vault }); };
  return html`<div class="f-gate"><div class="f-once one small f-phone"><form @submit=${(e: Event) => { e.preventDefault(); void go(); }}>${plain() ? nothing : html`<img src=${logoSrc()} width="56" height="56" alt="">`}<div><h1>${tp('Signed out', '登出咗')}</h1><p class="muted" data-user-text>${k.email}</p></div>
    ${said ? wrong(said) : nothing}
    ${main ? html`${asks(openWith(), () => void openKept(), { icon: faceIcon() })}<div class="f-or" aria-hidden="true"><span>${tp('or', '或者')}</span></div>` : nothing}
    ${input('unlock', tp('Password', '密碼'), typed, (v) => { typed = v; bad = ''; }, { type: 'password', auto: 'current-password' })}${bad ? wrong(bad) : nothing}
    ${btn(opening ? tp('Opening', '打開緊') : tp('Open', '打開'), () => void go(), { kind: main ? 'tonal' : 'filled', important: !main, disabled: opening })}<button type="submit" hidden></button>
    ${btn(tp('I forgot the password', '唔記得密碼'), () => lostAt(k), { kind: 'text' })}${more.map((x) => btn(tp(`Open ${x.email}`, `打開 ${x.email}`), () => { typed = bad = ''; pick(x.vault); }, { kind: 'text' }))}${btn(tp('Use another account', '用第二個戶口'), () => { typed = bad = ''; otherAccount(k); }, { kind: 'text' })}${btn(tp('Forget it on this device', '喺呢部機忘記佢'), () => void forget(), { kind: 'text' })}</form></div></div>`;
}
/** A screen that the person locked. It never asks by itself. */
export function phoneLock(): TemplateResult {
  const main = canAsk(), why = faceOn() && phoneNow() && !phoneNow()!.ready ? 'none' : whyNot(), said = SAID[why]?.();
  // A button that waits cannot take the focus, so this comes after the answer of the phone.
  if (busyNow()) at = ''; else begin(main ? 'lock' : 'lock, password', main ? '.f-phone .f-main > *' : '#unlock');
  return html`<div class="f-gate"><div class="f-once one small f-phone"><form @submit=${(e: Event) => { e.preventDefault(); void open(); }}>${plain() ? nothing : html`<img src=${logoSrc()} width="56" height="56" alt="">`}<div><h1>${tp('Locked', '鎖住咗')}</h1><p class="muted" data-user-text>${me().email}</p></div>
    ${veil.on && working() ? still() : nothing}${said ? wrong(said) : nothing}
    ${main ? html`${asks(openWith(), () => void openWithFace(), { icon: faceIcon() })}<div class="f-or" aria-hidden="true"><span>${tp('or', '或者')}</span></div>` : nothing}
    ${input('unlock', tp('Password', '密碼'), typed, (v) => { typed = v; bad = ''; }, { type: 'password', auto: 'current-password' })}${bad ? wrong(bad) : nothing}
    ${btn(opening ? tp('Opening', '打開緊') : tp('Open', '打開'), () => void open(), { kind: main ? 'tonal' : 'filled', important: !main, disabled: opening })}<button type="submit" hidden></button>${btn(tp('Sign out', '登出'), () => void signOut(), { kind: 'text' })}</form></div></div>`;
}

// ---- The switch ----
/** On without a code of the phone can only be turned off, and off without one cannot be turned on. */
const stuck = () => busyNow() || (!faceOn() && !phoneNow()?.ready);
export function faceSwitch(): TemplateResult {
  const change = (e: Event) => { const on = Boolean((e.target as any).selected ?? (e.target as HTMLInputElement).checked); void (on ? turnOn() : turnOff()); redraw(); };
  return plain() ? html`<input type="checkbox" role="switch" aria-label=${openWith()} .checked=${live(faceOn())} ?disabled=${stuck()} @change=${change}>` : html`<md-switch aria-label=${openWith()} .selected=${live(faceOn())} ?disabled=${stuck()} @change=${change}></md-switch>`;
}
const notice = (): TemplateResult | typeof nothing => {
  const p = phoneNow(); if (!p) return nothing;
  return html`${wasRefused() ? wrong(tp('Not turned on, because this device did not say yes.', '未開到，因為呢部機冇話得。')) : nothing}${!p.ready ? html`<p class="muted">${tp('Set a code for this device in its own settings first.', '先喺呢部機嘅設定度設個開機密碼。')}</p>` : nothing}
    ${p.denied && p.ready ? html`<p class="muted">${named('Face ID is off for this app. Until you allow it, {code} is used.', '呢個程式未准用 Face ID。你准咗之前，會用 {code}。')}</p><div class="row">${btn(tp('Open the iPhone settings', '打開 iPhone 設定'), () => void (globalThis as any).Capacitor.nativePromise('Storage', 'settings', {}), { kind: 'tonal' })}</div>` : nothing}`;
};
const openToAll = (): string => tp('While you are signed in, anybody who can use this unlocked device can open the app. For that, choose a time at "Lock by itself", just below.', '你登入咗嗰陣，邊個用到呢部開咗鎖嘅機，就打開到個程式。想擋住，就喺下面「自己鎖」度揀個時間。');
/** Under the row in Settings: whether it is on, and what it is worth on this very device. */
export function faceAbout(): TemplateResult {
  const how = me().face;
  return html`<div class="f-face-about"><p class="muted">${how === 'bound' ? tp('On, this device only', '開咗，淨係呢部機') : how ? tp('On, guards the screen only', '開咗，淨係守住個畫面') : tp('Off', '熄咗')}</p>${notice()}
    <p class="muted">${openToAll()}</p>
    ${how ? html`<div class="f-strong"><strong>${tp('How strong is it?', '有幾穩陣？')}</strong><p>${how === 'screen' ? named('This device cannot tie the key to {name}, so this guards the screen and not the key. Your files stay locked where they lie, and a copy of them still needs your password or your recovery key.', '呢部機冇辦法將鎖匙綁住 {name}，所以淨係守住個畫面，守唔到條鎖匙。你啲檔案照樣鎖住，抄走咗都要你嘅密碼或者救命鎖匙先開到。')
      : byCode() ? named('The key that opens your files lies in the safe of this device once you sign out. Only {code} gets it out then. Whoever knows {code} can open your files here.', '登出之後，開你啲檔案嘅鎖匙擺喺呢部機嘅保險箱，淨係 {code} 先攞到出嚟。知道 {code} 嘅人，喺呢部機開到你啲檔案。')
        : named('The key that opens your files lies in the safe of this device once you sign out. Only {name} or {code} gets it out then. Whoever knows {code} can open your files here.', '登出之後，開你啲檔案嘅鎖匙擺喺呢部機嘅保險箱，淨係 {name} 或者 {code} 先攞到出嚟。知道 {code} 嘅人，喺呢部機開到你啲檔案。')}</p></div>` : nothing}</div>`;
}
/** The same switch on the account page. */
export const faceRow = (): TemplateResult => html`<div class="f-face-row">${plain() ? nothing : icon(faceIcon())}<div><strong>${openWith()}</strong><small>${tp('Asks only after you sign out. Until then, anybody who can use this unlocked device can open the app.', '淨係登出之後先會問。未登出之前，邊個用到呢部開咗鎖嘅機，就打開到個程式。')}</small></div>${faceSwitch()}</div>${notice()}`;
/** The list of open apps: a choice of its own. */
export function hideSwitch(): TemplateResult {
  const name = tp('Hide it in the list of open apps', '喺開緊嘅程式嗰度遮住'), change = (e: Event) => setHides(Boolean((e.target as any).selected ?? (e.target as HTMLInputElement).checked));
  return plain() ? html`<input type="checkbox" role="switch" aria-label=${name} .checked=${live(hides())} @change=${change}>` : html`<md-switch aria-label=${name} .selected=${live(hides())} @change=${change}></md-switch>`;
}
