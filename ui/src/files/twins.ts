// The same contents under more than one name. They take room only once in the vault, so this is about
// order, not about room, and the app says so.
import { nothing } from 'lit';
import { html } from '../words';
import { btn, icon } from '../c';
import { tp } from '../i18n';
import { openModal } from '../modal';
import { bytes } from '../kit/format';
import type { Item } from './client';
import { act, list } from './state';

export function openTwins(): void {
  const out = new Set<string>(), title = tp('Twins', '重複嘅檔案');
  openModal((m) => { const l = list('twins').value as Item[][] | undefined;
    return html`<div class="sheet-head"><h2>${title}</h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${() => m.close()}>×</button></div><p class="muted">${tp('Equal files are stored once, so twins take no extra room. This is only for tidying.', '一樣嘅檔案淨係儲存一次，重複唔會佔多位。呢度淨係俾你執靚啲。')}</p>
      ${!l ? html`<p aria-busy="true">${tp('Looking', '搵緊')}</p>` : !l.length ? html`<p>${tp('No twins. Very tidy.', '冇重複，好整齊。')}</p>` : html`<div class="f-twins">${l.slice(0, 100).map((g) => html`<section><h3 data-user-text>${g[0].name} <small>${bytes(g[0].size)}</small></h3><ul>${g.map((x) => html`<li><label><input type="checkbox" .checked=${out.has(x.id)} @change=${() => { if (out.has(x.id)) out.delete(x.id); else out.add(x.id); m.redraw(); }}> <span data-user-text>${[tp('My files', '我的檔案'), ...(x.path ?? []).map((c) => c.name)].join(' / ')} / ${x.name}</span></label></li>`)}</ul>${g.every((x) => out.has(x.id)) ? html`<p class="f-wrong">${icon('warning')}${tp('That would leave none of these.', '咁樣一個都唔剩。')}</p>` : nothing}</section>`)}</div>`}
      <div class="actions row">${btn(tp('Close', '閂'), () => m.close(), { kind: 'text' })}${btn(tp(`Bin ${out.size}`, `掉走 ${out.size} 個`), async () => { await act('trash', { ids: [...out] }, tp('They are in the bin', '掉咗入垃圾桶')); m.close(); }, { disabled: !out.size, icon: 'delete' })}</div>`; }, { label: title, className: 'sheet f-mid' });
}
