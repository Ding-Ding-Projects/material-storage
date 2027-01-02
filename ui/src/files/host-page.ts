// For the person who owns the host: who has an account there, how much room each may take, and invitations.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, select, toggle } from '../c';
import { tp } from '../i18n';
import { load, refresh } from '../load';
import { bytes } from '../kit/format';
import { copy, formatTime, promptText, toast } from '../ui';
import { call } from './client';
import { act, me } from './state';

let code = '';
const LINES = ['services:', '  storage:', '    image: ghcr.io/ding-ding-projects/material-storage', '    ports: ["8787:8787"]', '    volumes: ["storage:/data"]', '    restart: unless-stopped', 'volumes:', '  storage:'].join('\n');
export function hostPage(): TemplateResult {
  const h = me().host;
  if (h?.kind !== 'own') return html`<div class="f-page"><section class="f-sheet"><header class="f-head"><div><h1>${tp('A host of your own', '你自己部主機')}</h1><p class="muted">${tp('The web version runs on any computer with Docker. It keeps accounts and locked files, and opens this app in a browser.', '網頁版喺任何有 Docker 嘅電腦都行到。佢會留住戶口同上咗鎖嘅檔案，仲可以喺瀏覽器開呢個程式。')}</p></div></header>
    <ol class="f-steps"><li>${tp('Save this as compose.yaml on that computer', '喺嗰部電腦存做 compose.yaml')}<pre class="f-code">${LINES}</pre>${btn(tp('Copy', '複製'), () => void copy(LINES, 'compose.yaml'), { kind: 'tonal', icon: 'content_copy' })}</li><li>${tp('Start it there', '喺嗰度啟動')}<pre class="f-code">docker compose up -d</pre></li><li>${tp('Open its address in a browser. The first account made there owns the host.', '用瀏覽器打開佢個地址。第一個開嘅戶口就係主人。')}</li></ol>
    <p class="muted">${tp('Use HTTPS outside your home network. See the guide for setup and first-account protection.', '喺屋企網絡以外請用 HTTPS。指南有設定同保護第一個戶口嘅方法。')} <a href="https://github.com/Ding-Ding-Projects/material-storage/blob/main/docs/OWN-HOST.md" target="_blank" rel="noopener">${tp('Read it', '睇下')}</a></p></section></div>`;
  return load('host', () => call<any>('host.look'), (o) => html`<div class="f-page"><section class="f-sheet"><header class="f-head"><div><h1>${tp('Your host', '你部主機')}</h1><p class="muted">${h.base}</p></div></header>${!o ? html`<div class="f-none"><p>${tp('Another account owns this host. Its owner sees the people and the room here.', '呢部機屬於另一個戶口。佢嘅主人先睇到呢度。')}</p></div>` : html`
    ${typeof o.title === 'string' ? html`<div class="row wrap"><span data-user-text>${o.title || h.base}</span>
      ${btn(tp('Rename host', '改主機名'), async () => {
        const value = await promptText(tp('Public host name (up to 40 characters)', '公開主機名（最多 40 個字）'), o.title);
        const current = me().host;
        if (value === null || value.trim() === o.title || current?.kind !== 'own' || current.base !== h.base) return;
        if ([...value.trim()].length > 40) { toast(tp('Use at most 40 characters.', '最多可以用 40 個字。'), { tone: 'error' }); return; }
        await act('host.set', { title: value.trim() });
        refresh('host', true);
      }, { kind: 'tonal', icon: 'edit' })}</div>` : nothing}
    <div class="f-cards"><div class="f-card">${icon('group')}<strong>${tp(`${o.accounts.length} accounts`, `${o.accounts.length} 個戶口`)}</strong></div><div class="f-card">${icon('hard_drive')}<strong>${tp(`${bytes(o.free)} free`, `仲有 ${bytes(o.free)}`)}</strong></div><div class="f-card">${icon('timer')}<strong>${tp('Running since', '由')} ${formatTime(o.started)}</strong><small>${o.version}</small></div></div>
    ${toggle(tp('Anyone may make an account', '任何人都開到戶口'), !!o.open, async (v) => { await act('host.set', { open: v }); refresh('host', true); }, tp('Off means that a new person needs an invitation.', '熄咗嘅話，新人要有邀請碼。'))}
    <div class="row wrap">${btn(tp('Invite someone', '邀請人'), async () => { const r = await act('host.invite'); if (r) { code = r.code ?? r.invite ?? ''; refresh('host', true); } }, { icon: 'person_add' })}${code ? html`<code class="f-inv">${code}</code>${btn(tp('Copy', '複製'), () => void copy(code, tp('The invitation', '邀請碼')), { kind: 'text', icon: 'content_copy' })}` : nothing}</div>
    <h2>${tp('People', '人')}</h2><ul class="f-links">${o.accounts.map((a: any) => html`<li><span class="f-ic" data-tone="blue">${icon('person')}</span><div><strong data-user-text>${a.email}</strong><small>${bytes(a.used)}${a.owner ? `, ${tp('owner', '主人')}` : ''}</small></div>${select(tp('Most room', '最多用'), String(a.limit ?? 0), [['0', tp('No limit', '冇上限')], ...[10, 50, 100, 500, 1000].map((g): [string, string] => [String(g * 1e9), `${g} GB`])], async (v) => { await act('host.limit', { id: a.id, limit: Number(v) }); refresh('host', true); })}</li>`)}</ul>`}</section></div>`);
}
