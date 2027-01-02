// The account: who it is, where it lives, the devices, and the ways to lock it, move it or leave it.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, iconBtn, plain } from '../c';
import { tp } from '../i18n';
import { formatTime } from '../ui';
import { act, me } from './state';
import { changePassword, moveHouse, signOut } from './auth';
import { askName } from './dialogs';
import { isPhone, lockNow } from './face';
import { faceRow } from './face-pages';
import { openModal } from '../modal';
import { qrPath } from '../personal/qr';
import { inviteLink } from './invite';
import { accountDrives } from './my-drives';
import { waysIn } from './google';

/** A code that brings the camera of a phone to the web version of this host, with the email filled in. The password is never in it. */
export function addDevice(): void {
  const h = me().host!, link = h.kind === 'own' ? inviteLink(h.base, me().email ?? '') : '', q = link ? qrPath(link) : undefined;
  openModal((m) => html`<div class="sheet-head"><h2>${tp('Add a phone or computer', '加部電話或者電腦')}</h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${() => m.close()}>×</button></div>
    ${q ? html`<svg class="f-qr" role="img" aria-label=${tp('A code for the camera of a phone', '俾手機鏡頭掃嘅碼')} viewBox="0 0 ${q.size} ${q.size}"><path d=${q.d} fill="#000"></path></svg><p>${tp('Point the camera of the phone at it. The page of your host opens with your email filled in. Type your password there.', '用手機鏡頭對住佢。你部主機嘅頁面會打開，電郵已經填好，喺嗰度打密碼就得。')}</p><p class="muted" data-user-text>${link.split('/#')[0]}</p>` : html`<p>${h.kind === 'own' ? tp('Your host is known here only as this computer, and a phone cannot go there. Open the app by the address of the computer in your network, then this page shows a code.', '呢度淨係知道你部主機係「呢部電腦」，手機去唔到。用部電腦喺網絡嘅地址打開程式，呢版就會有個碼。') : tp('Get the app there and sign in with the same email and password. Everything comes with you.', '喺嗰邊裝個程式，用同一個電郵同密碼登入，所有嘢都會跟住你。')}</p>`}
    <div class="actions row">${btn(tp('Done', '搞掂'), () => m.close())}</div>`, { label: tp('Add a phone or computer', '加部電話或者電腦'), className: 'sheet f-small' });
}
const DEV: Record<string, string> = { windows: 'desktop_windows', linux: 'laptop', android: 'phone_android', ios: 'phone_iphone', web: 'language' };
export function accountPage(): TemplateResult {
  const s = me(), h = s.host, where = h?.kind === 'own' ? h.base : h?.kind === 'device' ? tp('Only on this device', '淨係喺呢部機') : tp('Our shared host, at Firebase', '我哋嘅共用機，喺 Firebase');
  return html`<div class="f-page"><section class="f-sheet"><header class="f-head"><div class="f-me">${plain() ? nothing : html`<span class="f-face">${(s.email ?? '?')[0].toUpperCase()}</span>`}<div><h1 data-user-text>${s.email}</h1><p class="muted">${where}</p></div></div><div class="f-tools">${btn(tp('Lock now', '即刻鎖'), () => void lockNow(), { kind: 'tonal', icon: 'lock' })}</div></header>
    ${h?.kind === 'device' ? html`<div class="f-tip">${plain() ? nothing : icon('devices')}<div><strong>${tp('Want your files on your phone too?', '想手機都有你啲檔案？')}</strong><p>${tp('Move the account to a host. It takes one form.', '將戶口搬去主機，填一張表就得。')}</p></div>${btn(tp('Move it', '搬'), moveHouse)}</div>` : nothing}
    ${accountDrives()}<h2>${tp('Devices', '裝置')}</h2><ul class="f-links">${(s.devices ?? []).map((d) => html`<li><span class="f-ic" data-tone="blue">${icon(DEV[d.kind] ?? 'devices')}</span><div><strong data-user-text>${d.name}</strong><small>${d.id === s.device.id ? tp('This one', '呢部') : tp(`Signed in ${formatTime(d.seen)}`, `${formatTime(d.seen)} 登入`)}</small></div>${d.id === s.device.id ? iconBtn('edit', tp('Rename this device', '改呢部機個名'), async () => { const n = await askName(tp('Name of this device', '呢部機嘅名'), d.name); if (n) await act('renameDevice', { name: n }); }) : iconBtn('close', `${tp('Take off the list', '喺列表移除')}: ${d.name}`, () => void act('dropDevice', { id: d.id }))}</li>`)}</ul>
    ${h && h.kind !== 'device' ? html`<div class="row wrap">${btn(tp('Add a phone or computer', '加部電話或者電腦'), addDevice, { kind: 'tonal', icon: 'qr_code_2' })}</div>` : nothing}
    ${waysIn()}<h2>${tp('Safety', '安全')}</h2>${isPhone() ? faceRow() : nothing}<div class="row wrap">${s.ways?.password === false ? nothing : btn(tp('Change the password', '改密碼'), changePassword, { kind: 'outlined', icon: 'password' })}${h?.kind === 'device' || s.ways?.password === false ? nothing : btn(tp('Move to another host', '搬去另一部主機'), moveHouse, { kind: 'outlined', icon: 'move_up' })}${btn(tp('Sign out', '登出'), () => void signOut(), { kind: 'text', icon: 'logout' })}</div>
    <p class="muted">${tp('A new password locks out devices that are signed in with the old one. It does not lock out someone who already copied your files and knows the old key.', '改咗密碼，用舊密碼登入嘅機會要再登入。但已經抄走你啲檔案又知道舊鎖匙嘅人，就擋唔到。')}</p></section></div>`;
}
