// A link that someone else sent: opened here, and kept if wanted.
import { nothing } from 'lit';
import { html } from '../words';
import { btn, icon, textField } from '../c';
import { tp } from '../i18n';
import { zh } from '../cantonese';
import { openModal } from '../modal';
import { download } from '../exports';
import { bytes } from '../kit/format';
import { call } from './client';
import { act, open } from './state';
import { iconFor, toneFor } from './kinds';

export function askLink(link = ''): void {
  let got: { name: string; type: string; size: number; bytes: Uint8Array } | null = null, wrong = '', busy = false; const title = tp('Open a shared link', '打開分享連結');
  const m = openModal((mm) => { const go = async () => { busy = true; wrong = ''; mm.redraw(); try { got = await call('openLink', { link }); } catch (e) { wrong = zh((e as Error).message) ?? ''; } busy = false; mm.redraw(); };
    return html`<div class="sheet-head"><h2>${title}</h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${() => mm.close()}>×</button></div>
    ${got ? html`<div class="f-shared"><span class="f-ic" data-tone=${toneFor({ kind: 'file', name: got.name })}>${icon(iconFor({ kind: 'file', name: got.name }))}</span><div><strong data-user-text>${got.name}</strong><small>${bytes(got.size)}</small></div></div><div class="actions row">${btn(tp('Save to this device', '儲存落呢部機'), () => download(got!.name, got!.bytes, 'application/octet-stream'), { icon: 'download' })}${open() ? btn(tp('Keep it in my files', '放入我的檔案'), async () => { if (await act('keepLink', { link }, tp('It is in your files', '放咗入你啲檔案'))) mm.close(); }, { kind: 'tonal', icon: 'add' }) : nothing}</div>`
      : html`${textField(tp('The whole link', '成條連結'), link, (v) => { link = v.trim(); }, { supporting: tp('With the part after the #, that is the key.', '連埋 # 後面嗰截，嗰截係鎖匙。') })}${wrong ? html`<p class="f-wrong" role="alert">${wrong}</p>` : nothing}<div class="actions row">${btn(tp('Cancel', '取消'), () => mm.close(), { kind: 'text' })}${btn(busy ? tp('Opening', '打開緊') : tp('Open', '打開'), go, { disabled: busy, important: true })}</div>`}`; }, { label: title, className: 'sheet f-small' }); void m;
}
