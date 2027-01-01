// What a person sees of it: the one offer, the lock screen of a phone, and the switch in Settings and on the account page.
import { nothing, TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { html } from '../words';
import { btn, icon, plain } from '../c';
import { tp } from '../i18n';
import { zh } from '../cantonese';
import { redraw } from '../load';
import { logoSrc } from '../personal/logo';
import { allWork } from '../workbar';
import { input, signOut } from './auth';
import { call } from './client';
import { askByItself, busyNow, byCode, canAsk, faceIcon, faceOn, lifted, named, notNow, openWith, openWithFace, phoneNow, turnOff, turnOn, wasRefused, whyNot, working } from './face';
import { touched } from './idle';
import { me } from './state';
import { veil } from './veil';

const wrong = (text: string) => html`<p class="f-wrong f-said" role="alert">${plain() ? nothing : icon('error')}<span>${text}</span></p>`;
/** The button that asks. While the phone asks it waits, and says so. */
const asks = (label: string, run: () => void, o: { icon?: string } = {}) => html`<div class="f-main" aria-busy=${String(busyNow())}>${btn(busyNow() ? tp('Asking', '問緊') : label, run, { important: true, disabled: busyNow(), icon: o.icon })}</div>`;
/** Puts the focus where a screen begins, once for each time it appears. */
let at = '';
function begin(screen: string, where: string): void { if (at === screen && document.querySelector('.f-phone')) return; at = screen; setTimeout(() => { const a = document.activeElement; if (!a || a === document.body || !a.isConnected || !a.matches('.f-phone input')) document.querySelector<HTMLElement>(where)?.focus(); }, 0); }

/** Offered once, after a sign-in or for somebody who is signed in already. */
export function facePage(): TemplateResult {
  if (busyNow()) at = ''; else begin('offer', wasRefused() ? '.f-phone .f-main > *' : '.f-phone h1'); const p = phoneNow();
  const why: [string, string][] = [['lock', tp('It locks 10 seconds after you leave, and when the app is closed.', '離開 10 秒之後會鎖，閂咗個程式都會鎖。')], ['visibility_off', tp('The list of open apps does not show your files.', '睇開緊嘅程式嗰陣，見唔到你啲檔案。')], ['password', tp('Your password always works too.', '用密碼一樣開到。')]];
  return html`<div class="f-gate"><div class="f-once one small f-phone"><section>${plain() ? nothing : html`<span class="f-big">${icon(faceIcon())}</span>`}<h1 tabindex="-1">${named('Open with {name}?', '用 {name} 打開？')}</h1><p>${named('Your files lock when you leave the app. Then {name} opens them, without typing.', '離開個程式就會鎖住你啲檔案。之後用 {name} 就開到，唔使打字。')}</p>
    <ul class="f-why">${why.map(([i, x]) => html`<li>${plain() ? nothing : icon(i)}<span>${x}</span></li>`)}</ul></section>
    ${wasRefused() ? wrong(tp('Not turned on, because this device did not say yes. Try again, or leave it for now.', '未開到，因為呢部機冇話得。再試過，或者遲啲先。')) : nothing}
    ${asks(named('Use {name}', '用 {name}'), () => void turnOn())}${btn(tp('Not now', '而家唔使'), notNow, { kind: 'text', disabled: busyNow() })}
    <p class="muted">${byCode() ? tp('You can change this in Settings.', '之後可以喺設定改。') : named('Whoever knows {code} can open them too. You can change this in Settings.', '知道 {code} 嘅人都開到。之後可以喺設定改。')}${p?.shots ? html` ${tp('While this is on, this device makes no screenshots of the app.', '開咗之後，呢部機影唔到個程式嘅畫面。')}` : nothing}</p></div></div>`;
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
  none: () => tp('This device has no code any more, so only your password opens the files.', '呢部機冇咗開機密碼，所以淨係用你嘅密碼先開到。'),
};
export function phoneLock(): TemplateResult {
  const main = canAsk(), why = faceOn() && phoneNow() && !phoneNow()!.ready ? 'none' : whyNot(), said = SAID[why]?.(); askByItself();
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
/** Under the row in Settings: whether it is on, and what it is worth on this very device. */
export function faceAbout(): TemplateResult {
  const how = me().face;
  return html`<div class="f-face-about"><p class="muted">${how === 'bound' ? tp('On, this device only', '開咗，淨係呢部機') : how ? tp('On, guards the screen only', '開咗，淨係守住個畫面') : tp('Off', '熄咗')}</p>${notice()}
    ${how ? html`<div class="f-strong"><strong>${tp('How strong is it?', '有幾穩陣？')}</strong><p>${how === 'screen' ? named('This device cannot tie the key to {name}, so this guards the screen and not the key. Your files stay locked where they lie, and a copy of them still needs your password or your recovery key.', '呢部機冇辦法將鎖匙綁住 {name}，所以淨係守住個畫面，守唔到條鎖匙。你啲檔案照樣鎖住，抄走咗都要你嘅密碼或者救命鎖匙先開到。')
      : byCode() ? named('The key that opens your files lies in the safe of this device. Only {code} gets it out. Whoever knows {code} can open your files here.', '開你啲檔案嘅鎖匙擺喺呢部機嘅保險箱，淨係 {code} 先攞到出嚟。知道 {code} 嘅人，喺呢部機開到你啲檔案。')
        : named('The key that opens your files lies in the safe of this device. Only {name} or {code} gets it out. Whoever knows {code} can open your files here.', '開你啲檔案嘅鎖匙擺喺呢部機嘅保險箱，淨係 {name} 或者 {code} 先攞到出嚟。知道 {code} 嘅人，喺呢部機開到你啲檔案。')}</p></div>` : nothing}</div>`;
}
/** The same switch on the account page. */
export const faceRow = (): TemplateResult => html`<div class="f-face-row">${plain() ? nothing : icon(faceIcon())}<div><strong>${openWith()}</strong><small>${tp('Asks when the app opens and when you come back.', '打開個程式同返嚟嗰陣會問。')}</small></div>${faceSwitch()}</div>${notice()}`;
