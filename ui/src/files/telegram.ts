// Connecting Telegram: first what it means, then a code to scan or a phone number. Everything typed here goes to Telegram
// and nowhere else.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, plain, textField } from '../c';
import { tp } from '../i18n';
import { zh } from '../cantonese';
import { openModal } from '../modal';
import { toast } from '../ui';
import { qrPath } from '../personal/qr';
import { call } from './client';
import { again } from './state';

type Flow = null | { step: 'open' | 'scan' | 'code' | 'password' | 'group' | 'failed'; url?: string; until?: number; by?: string; length?: number; wrong?: string };
const phone = (): boolean => matchMedia('(pointer: coarse) and (max-width: 900px)').matches;
export function connectTelegram(then?: () => void): void {
  let f: Flow = null, yes = false, way: 'scan' | 'phone' = phone() ? 'phone' : 'scan', number = '', typed = '', wrong = '', on = true, began = false; const title = tp('An extra copy at Telegram', '喺 Telegram 多放一份');
  const go = async (op: string, o?: unknown) => { wrong = ''; try { await call(op, o); typed = ''; } catch (e) { wrong = zh((e as Error).message) ?? String(e); } await look(); }, start = () => { began = true; void go(way === 'scan' ? 'telegram.scan' : 'telegram.phone', way === 'scan' ? undefined : { number }); };
  const m = openModal((mm) => {
    const q = f?.step === 'scan' && f.url ? qrPath(f.url) : undefined, ask = (label: string, o: { type?: string; supporting?: string }, send: () => void) => html`<form class="f-form" @submit=${(e: Event) => { e.preventDefault(); send(); }}>${textField(label, typed, (v) => { typed = v; }, o)}<button hidden></button></form>`, sendOf = { code: () => void go('telegram.code', { code: typed }), password: () => void go('telegram.password', { password: typed }) }, next = f?.step === 'code' || f?.step === 'password' ? sendOf[f.step] : undefined;
    const body: TemplateResult = f?.step === 'scan' ? html`<div class="f-link">${q ? html`<svg class="f-qr" role="img" aria-label=${tp('A code to scan with Telegram', '用 Telegram 掃嘅碼')} viewBox="0 0 ${q.size} ${q.size}"><path d=${q.d} fill="#000"></path></svg>` : nothing}<ol class="f-steps"><li>${tp('Open Telegram on your phone', '喺電話打開 Telegram')}</li><li>${tp('There, press Settings, Devices, Link a device', '喺嗰度撳 設定、裝置、連結裝置')}</li><li>${tp('Hold the phone at this code', '將電話對住呢個碼')}</li></ol></div>`
      : f?.step === 'code' ? ask(tp('The code from Telegram', 'Telegram 俾你嘅碼'), { supporting: f.by === 'app' ? tp('Telegram sent it to you as a message in Telegram itself.', 'Telegram 喺 Telegram 入面發咗俾你。') : tp('Telegram sent it to your phone.', 'Telegram 發咗去你電話。') }, sendOf.code)
      : f?.step === 'password' ? ask(tp('Your Telegram password', '你 Telegram 嘅密碼'), { type: 'password', supporting: tp('Your account has a second password. It goes to Telegram only, and this app does not keep it.', '你個戶口有第二個密碼。淨係會去 Telegram，呢個程式唔會留低。') }, sendOf.password)
      : began && f && f.step !== 'failed' ? html`<p role="status">${f.step === 'group' ? tp('Making your private group', '開緊你個私人群組') : tp('Asking Telegram', '問緊 Telegram')}</p><progress aria-label=${tp('Asking Telegram', '問緊 Telegram')}></progress>`
      : html`<p>${tp('The locked parts go into a private group that only you are in. It is free, and there is no limit on the total. This app is not made by Telegram, it uses the Telegram API.', '鎖住嘅部分會放入一個得你一個人嘅私人群組。免費，總量冇上限。呢個程式唔係 Telegram 整嘅，佢用 Telegram API。')}</p>
        <div class="f-public">${plain() ? nothing : icon('warning')}<div><strong>${tp('Before you sign in', '登入之前')}</strong><ul class="f-plain"><li>${tp('The sign-in opens your whole Telegram account, your chats too. This app only uses its own group and never looks at your other chats.', '呢個登入開到你成個 Telegram 戶口，連埋啲對話。呢個程式淨係用佢自己個群組，永遠唔會睇你其他對話。')}</li><li>${tp('Telegram watches accounts that are used with other apps. If it thinks something is wrong, it can close the account, chats and all.', 'Telegram 會留意用其他程式嘅戶口。如果佢覺得有問題，可以封咗個戶口，連埋啲對話。')}</li><li>${tp('An account that nobody uses for 18 months is deleted, with the files in it. So this never counts as one of your copies.', '18 個月冇人用嘅戶口會俾人刪除，連埋入面嘅檔案。所以呢度永遠唔當係你其中一份副本。')}</li></ul></div></div>
        <label class="f-agree"><input type="checkbox" .checked=${yes} @change=${(e: Event) => { yes = (e.target as HTMLInputElement).checked; mm.redraw(); }}><span>${tp('I understand, and it is my own account', '我明白，而且係我自己嘅戶口')}</span></label>
        <div class="f-ways" role="radiogroup" aria-label=${tp('How to sign in', '點樣登入')}>${([['scan', 'qr_code_2', tp('Scan a code', '掃個碼'), tp('With Telegram on your phone. Nothing to type.', '用電話嘅 Telegram，乜都唔使打。')], ['phone', 'call', tp('With a phone number', '用電話號碼'), tp('Telegram sends you a code.', 'Telegram 會發個碼俾你。')]] as const).map(([id, ic, t, s]) => html`<button class="f-way" role="radio" aria-checked=${String(way === id)} @click=${() => { way = id; mm.redraw(); }}>${plain() ? (way === id ? '(x) ' : '( ) ') : icon(ic)}<span><strong>${t}</strong><small>${s}</small></span></button>`)}</div>
        ${way === 'phone' ? textField(tp('Your number, with the country', '你個號碼，連國家號碼'), number, (v) => { number = v; }, { type: 'tel', placeholder: '+1 555 0100' }) : nothing}`;
    const bad = wrong || (f?.wrong ? zh(f.wrong) ?? f.wrong : ''), first = !began || !f || f.step === 'failed';
    return html`<div class="sheet-head"><h2>${title}</h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${() => mm.close()}>×</button></div><div class="f-form">${body}${bad ? html`<p class="f-wrong" role="alert">${bad}</p>` : nothing}<div class="actions row">${btn(tp('Cancel', '取消'), () => mm.close(), { kind: 'text' })}${first ? btn(tp('Sign in', '登入'), start, { important: true, disabled: !yes }) : next ? btn(tp('Go on', '繼續'), next, { important: true }) : nothing}</div></div>`;
  }, { label: title, className: 'sheet f-mid', onClose: () => { on = false; if (f) void call('telegram.stop').catch(() => {}); } });
  async function look(): Promise<void> { const was = f; f = (await call<{ flow: Flow }>('telegram').catch(() => ({ flow: f }))).flow; if (!on) return; if (began && was && was.step !== 'failed' && !f && !wrong) { again(); toast(tp('Telegram is connected', 'Telegram 接駁好')); m.close(); then?.(); return; } if (JSON.stringify(was) !== JSON.stringify(f) || wrong) { if (was?.step !== f?.step) typed = ''; m.redraw(); } }
  void (async () => { while (on) { await look(); await new Promise((ok) => setTimeout(ok, 700)); } })();
}
