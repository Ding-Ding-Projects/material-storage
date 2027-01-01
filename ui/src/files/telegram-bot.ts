import { nothing } from 'lit';
import { html } from '../words';
import { btn, textField } from '../c';
import { tp } from '../i18n';
import { openModal } from '../modal';
import { toast } from '../ui';
import { call } from './client';
import { again, botReady, copyPlaces } from './state';

interface Invitation { url: string; username: string; challenge: string }

function verified({ username, challenge, url }: Invitation): boolean {
  return typeof username === 'string' && /^[a-zA-Z0-9_]{1,32}$/.test(username)
    && typeof challenge === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(challenge)
    && url === `https://t.me/${username}?start=${challenge}`;
}

export function connectTelegramBot(then?: () => void): void {
  let token = '', invite: Invitation | undefined, busy = false, closed = false, wrong = '';
  const available = () => botReady() && copyPlaces().length > 0;
  let pairing = false;
  const clear = () => {
    token = ''; invite = undefined; wrong = '';
    if (pairing) void call('place.telegram.stop').catch(() => {});
    pairing = false;
  };
  const external = (url: string) => window.open(url, '_blank', 'noopener,noreferrer');
  const submit = async () => {
    if (busy || closed || !available()) return;
    token = token.trim();
    if (!token) { wrong = tp('Paste your bot token first.', '請先貼上機械人嘅 token。'); modal.redraw(); return; }
    busy = true;
    wrong = '';
    modal.redraw();
    let connected = false;
    try {
      if (!invite) {
        pairing = true;
        const next = await call<Invitation>('place.telegram.begin', { token });
        if (closed) return;
        if (!verified(next)) throw new Error();
        invite = next;
      } else {
        const result = await call<{ id: string }>('place.telegram', { token, challenge: invite.challenge });
        if (closed) return;
        if (typeof result?.id !== 'string' || !result.id.trim()) throw new Error();
        connected = true;
      }
    } catch (error) {
      // Native diagnostics can contain request data. Never echo them in the dialog.
      if (closed) return;
      const code = (error as { code?: string } | null)?.code;
      wrong = code === 'busy' ? tp('Use a dedicated bot without a webhook or another listener.', '請用冇 webhook 同其他接收程式嘅專用機械人。')
        : code === 'index' || code === 'damaged' ? tp('Check the pinned index. Use the original bot and backup account.', '請檢查置頂索引，用返原本嘅機械人同備份戶口。')
        : code === 'pause' ? tp('Telegram asked you to wait. Try again later.', 'Telegram 要求等一等，請稍後再試。')
        : invite
        ? tp('Connection unconfirmed. Press Start in Telegram and check again, or go back for a new link.', '未確認接駁。喺 Telegram 撳 Start 再檢查，或者返上一步攞新連結。')
        : tp('Could not verify the bot. Check the token and try again.', '驗證唔到機械人。請核對 token 再試。');
    }
    busy = false;
    if (!connected) { modal.redraw(); return; }
    pairing = false;
    modal.close();
    again();
    toast(tp('Telegram bot connected', '已接駁 Telegram 機械人'));
    then?.();
  };
  const title = tp('Connect a Telegram bot', '接駁 Telegram 機械人');
  const modal = openModal((m) => html`
    <div class="sheet-head"><h2>${title}</h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${m.close}>×</button></div>
    <div class="f-form">
      <p>${tp('This is an extra encrypted backup. Keep a regular storage place connected and leave the index message pinned in Telegram.', '呢份係額外加密備份。請保持接駁一般儲存地方，亦要保留 Telegram 置頂嘅索引訊息。')}</p>
      ${!available() ? html`<p role="alert">${tp('Use a bot-enabled version and connect a regular storage place first.', '請用支援機械人嘅版本，先接駁一般儲存地方。')}</p>`
        : invite ? html`<ol class="f-steps">
          <li>${tp(`Open @${invite.username} and press Start.`, `打開 @${invite.username}，再撳 Start。`)}
            <div>${btn(tp('Open Telegram', '打開 Telegram'), () => { if (invite) external(invite.url); }, { kind: 'tonal', icon: 'open_in_new' })}</div></li>
          <li>${tp('Come back and check the connection within 10 minutes. After that, go back for a new link.', '請喺 10 分鐘內返嚟檢查接駁。過咗時間就返上一步攞新連結。')}</li></ol>`
        : html`<ol class="f-steps">
          <li>${tp('Create a dedicated bot with @BotFather using /newbot. The token stays protected on this computer and is sent only to Telegram. Only this device should write to it. Do not share it with another app.', '喺 @BotFather 用 /newbot 開個專用機械人。權杖會喺呢部電腦加密保存，只會傳畀 Telegram。只限呢部機寫入，唔好同其他程式共用。')}
            <div>${btn(tp('Open @BotFather', '打開 @BotFather'), () => external('https://t.me/BotFather'), { kind: 'tonal', icon: 'open_in_new' })}</div></li>
          <li>${busy ? html`<span role="status">${tp('Verifying bot', '驗證緊機械人')}</span>`
            : textField(tp('Bot token', '機械人 token'), token, (v) => { token = v; }, { type: 'password' })}</li></ol>`}
      ${wrong ? html`<p class="f-wrong" role="alert">${wrong}</p>` : nothing}
      <div class="actions row">
        ${invite ? btn(tp('Back', '上一步'), () => { clear(); m.redraw(); }, { kind: 'text', disabled: busy }) : nothing}
        ${btn(tp('Cancel', '取消'), m.close, { kind: 'text' })}
        ${available() ? btn(busy ? tp('Checking', '檢查緊') : invite ? tp('Check connection', '檢查接駁') : tp('Verify bot', '驗證機械人'), submit, { important: true, disabled: busy }) : nothing}
      </div>
    </div>`, { label: title, className: 'sheet f-mid', onClose: () => { closed = true; clear(); } });
}
