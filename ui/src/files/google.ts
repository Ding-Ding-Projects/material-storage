// Google as a way in. Google's own page opens in the normal browser; here it is only said what comes next: waiting,
// what is about to be saved in the person's Drive, or the password of an account that is there already.
// docs/GOOGLE-SIGN-IN.md says why it is done this way.
import { nothing, svg, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, plain, progress } from '../c';
import { tp } from '../i18n';
import { zh } from '../cantonese';
import { redraw } from '../load';
import { dialog, sound, toast } from '../ui';
import { logoSrc } from '../personal/logo';
import { call, GoogleNews, on } from './client';
import { act, me } from './state';
import { changePassword, input, setPassword, showSheet, usedShared } from './auth';

type What = 'in' | 'unlock' | 'connect';
const g = { step: '' as '' | 'wait' | 'make' | 'join', what: 'in' as What, page: '', email: '', password: '', wrong: '', busy: false };
let listening = false, turn = 0;

export const googleReady = (): boolean => !!me().ready.google;
const mark = (size = 20) => html`<svg class="f-gmark" width=${size} height=${size} viewBox="0 0 48 48" aria-hidden="true">${svg`<path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"></path><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"></path><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"></path><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"></path>`}</svg>`;
export const googleButton = (what: What = 'in', label = tp('Continue with Google', '用 Google 繼續')): TemplateResult => html`<button type="button" class="f-google" ?disabled=${g.busy} @click=${() => void start(what)}>${plain() ? nothing : mark()}<span>${label}</span></button>`;
/** Under the form of the first screen. */
export const googleOr = (): TemplateResult => html`<div class="f-or"><span>${tp('or', '或者')}</span></div>${googleButton()}${g.wrong && !g.step ? html`<p class="f-wrong" role="alert">${g.wrong}</p>` : nothing}`;
export const waiting = (what: What): boolean => g.step === 'wait' && g.what === what;

const show = () => window.open(g.page, '_blank', 'noopener');
function clear(): void { Object.assign(g, { step: '', page: '', email: '', password: '', wrong: '', busy: false }); }
async function start(what: What): Promise<void> {
  const mine = ++turn; clear(); Object.assign(g, { what, busy: true }); redraw();
  if (!listening) { listening = true; on('google', heard); }
  try { const r = await call<{ page: string }>('google.go', { what }); if (mine !== turn) return; Object.assign(g, { step: 'wait', page: r.page }); show(); } catch (e) { if (mine !== turn) return; fail(e as Error); }
  g.busy = false; redraw();
}
function fail(e: { message: string }): void { clear(); g.wrong = zh(e.message) ?? e.message; sound('error'); if (g.what === 'connect') toast(g.wrong, { tone: 'error' }); }
function heard(n: GoogleNews): void {
  // Somebody who pressed Cancel is not pulled back in by a late answer.
  if (g.step !== 'wait' && !g.busy) return;
  if (!n.ok) { fail(n.error ?? { message: 'Google could not be reached. Check the connection.' }); redraw(); return; }
  g.busy = false;
  if (n.next === 'new' || n.next === 'password') Object.assign(g, { step: n.next === 'new' ? 'make' : 'join', email: n.email ?? '' });
  else { clear(); sound('success'); if (n.next === 'connected') toast(tp('Google opens this account now', '而家 Google 都開到呢個戶口')); else usedShared(); }
  redraw();
}
export async function stopGoogle(): Promise<void> { turn++; clear(); redraw(); await call('google.stop').catch(() => { /* there was nothing to stop */ }); }
async function finish(op: string, o?: unknown): Promise<void> {
  g.busy = true; g.wrong = ''; redraw();
  try { const r = await call<{ sheet?: string }>(op, o); clear(); usedShared(); sound('success'); if (r?.sheet) showSheet(r.sheet); } catch (e) { g.busy = false; g.wrong = zh((e as Error).message) ?? String(e); sound('error'); }
  redraw();
}

const foot = (yes: TemplateResult) => html`${g.wrong ? html`<p class="f-wrong" role="alert">${g.wrong}</p>` : nothing}<div class="f-go">${btn(tp('Cancel', '取消'), () => void stopGoogle(), { kind: 'text' })}${yes}</div>`;
export const googleWaiting = (): TemplateResult => html`<div class="f-gwait" role="status">${plain() ? nothing : mark(44)}<strong>${tp('Waiting for Google', '等緊 Google')}</strong>${progress()}<span>${tp('This page goes on by itself. Leave the box for Google Drive ticked there.', '呢版會自己繼續。Google 嗰邊 Google Drive 個格，記住留返個剔。')}</span></div>${foot(btn(tp('Open the page again', '再打開個頁面'), show, { kind: 'outlined', icon: 'open_in_new' }))}`;
const warning = (x: string) => html`<p class="f-gnote">${plain() ? nothing : icon('warning')}<span>${x}</span></p>`;
const who = () => html`<p class="f-gwho">${plain() ? nothing : icon('account_circle')}<span data-user-text>${g.email}</span></p>`;
/** What stands in place of the first form while Google is asked, or null. */
export function googlePage(): TemplateResult | null {
  if (!g.step || g.what !== 'in') return null;
  const [title, lead] = g.step === 'wait' ? [tp('Say yes at Google', '喺 Google 撳同意'), tp("Google's page is open in your browser. This app never sees your Google password.", 'Google 個頁面喺你瀏覽器打開咗。呢個程式睇唔到你 Google 密碼。')]
    : g.step === 'make' ? [tp('One file goes into your Drive', '有一個檔案會擺入你個 Drive'), tp('Google says who you are. The key that opens your files lies in your own Google Drive, where you can see it.', 'Google 話俾我哋知你係邊個。開你啲檔案嘅鎖匙，就擺喺你自己個 Google Drive，你睇得到。')]
      : [tp('You have an account already', '你已經有戶口'), tp('Type its password once. After that Google opens it too, and the password still works.', '打一次佢個密碼。之後 Google 都開到，密碼照用得。')];
  const body = g.step === 'wait' ? googleWaiting()
    : g.step === 'make' ? html`${who()}<ul class="f-gfiles"><li>${plain() ? nothing : icon('folder')}<div><strong>Material Storage</strong><small>${tp('A new folder in your Google Drive', '你 Google Drive 入面一個新資料夾')}</small></div></li><li>${plain() ? nothing : icon('key')}<div><strong>Material Storage key (keep this)</strong><small>${tp('Do not delete it and do not share it.', '唔好刪，亦唔好分享。')}</small></div></li></ul>${warning(tp('Anyone who gets into your Google account can open your files with it.', '邊個入到你 Google 戶口，就可以用佢開你啲檔案。'))}${foot(btn(g.busy ? tp('Making the keys', '整緊鎖匙') : tp('Save it and start', '存好佢，開始'), () => void finish('google.make'), { important: true, disabled: g.busy }))}`
      : html`${who()}${input('google-password', tp('Password', '密碼'), g.password, (v) => { g.password = v; g.wrong = ''; }, { type: 'password', auto: 'current-password', focus: true })}${warning(tp('One file with a key goes into your Google Drive. Anyone who gets into your Google account can open your files with it.', '會有一個裝住鎖匙嘅檔案擺入你個 Google Drive。邊個入到你 Google 戶口，就可以用佢開你啲檔案。'))}${foot(btn(g.busy ? tp('Opening', '打開緊') : tp('Connect Google', '接駁 Google'), () => void finish('google.join', { password: g.password }), { important: true, disabled: g.busy }))}`;
  return html`<div class="f-gate"><div class="f-once"><section>${plain() ? nothing : html`<img src=${logoSrc()} width="56" height="56" alt="">`}<h1>${title}</h1><p>${lead}</p></section><form @submit=${(e: Event) => { e.preventDefault(); if (g.step === 'join' && !g.busy) void finish('google.join', { password: g.password }); }}>${body}<button type="submit" hidden></button></form></div></div>`;
}

/** On the page of the account: its password and Google, side by side. */
export function waysIn(): TemplateResult | typeof nothing {
  const s = me(), w = s.ways; if (!w || s.host?.kind !== 'firebase' || !(w.google || googleReady())) return nothing;
  const off = async () => { if ((await dialog(tp('Take Google off?', '拆走 Google？'), tp('The key leaves your Google Drive, and only your password and your recovery key open the account.', '鎖匙會喺你個 Google Drive 拎走，之後淨係密碼同救命鎖匙開到個戶口。'), [{ label: tp('Cancel', '取消'), value: 'cancel' }, { label: tp('Take it off', '拆走'), value: 'ok', primary: true }], 'danger')) === 'ok') await act('google.off', {}, tp('Google is off', 'Google 已經拆走')); };
  const look = async () => { const r = await act<{ there: boolean }>('google.check'); if (r) toast(r.there ? tp('The key is there and it fits.', '鎖匙喺度，而且啱用。') : tp('The key was gone. A new one is there now.', '條鎖匙唔見咗，而家擺返條新嘅。')); };
  return html`<h2>${tp('Ways to sign in', '登入方法')}</h2><ul class="f-links"><li><span class="f-ic" data-tone="blue">${icon('password')}</span><div><strong>${tp('Password', '密碼')}</strong><small>${w.password ? tp('Works on every device', '每部機都用得') : tp('Not set. Some devices cannot use Google.', '未設定。有啲機用唔到 Google。')}</small></div>${w.password ? btn(tp('Change the password', '改密碼'), changePassword, { kind: 'text' }) : btn(tp('Set a password', '設定密碼'), setPassword, { kind: 'tonal' })}</li>
    <li><span class="f-ic">${mark(22)}</span><div><strong>Google</strong><small>${w.google ? tp('The key is in your Google Drive', '鎖匙喺你個 Google Drive') : tp('Opens the account without a password', '唔使密碼都開到個戶口')}</small></div><div class="row wrap">${w.google ? html`${w.folder ? btn(tp('Open the folder', '打開資料夾'), () => { window.open(w.folder, '_blank', 'noopener'); }, { kind: 'text', icon: 'folder_open' }) : nothing}${w.linked && googleReady() ? btn(tp('Is it still there?', '仲喺唔喺度？'), () => void look(), { kind: 'text' }) : nothing}${btn(tp('Take Google off', '拆走 Google'), () => void off(), { kind: 'text', disabled: !w.password, why: tp('Set a password first.', '設定咗密碼先。') })}` : waiting('connect') ? nothing : googleButton('connect')}</div></li></ul>${waiting('connect') ? html`<div class="f-gbox">${googleWaiting()}</div>` : nothing}`;
}
