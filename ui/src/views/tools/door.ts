// The approval door of one server: people who are not on the whitelist get a one-time code when
// they join, and put themselves on it with that code.
import { TemplateResult, nothing } from 'lit';
import { html } from '../../words';
import { tp } from '../../i18n';
import { btn, icon, textField } from '../../c';
import { load, redraw } from '../../load';
import { note, panel } from './parts';
import { formatTime } from '../../ui';

interface Door { on: boolean; open: boolean; problem?: string; problemZh?: string; port: number; pagePort: number; serverPort: number; near: string[]; codes: number; tunnel: boolean; address?: string; whitelist: boolean; verified: boolean; history: { at: string; what: string; name: string }[] }
type Act = (what: string, op: `mc-${string}`, more: object, done?: (v: unknown) => string | void) => Promise<boolean>;
let draft: { id: string; port: string; pagePort: string } | undefined;

const WHAT: Record<string, [string, string, string]> = {
  code: ['vpn_key', 'was given a code', '攞咗個碼'], approved: ['how_to_reg', 'is on the whitelist now', '入咗白名單'], refused: ['block', 'could not be approved', '批唔到'], failed: ['error', 'was not confirmed by the server', '伺服器冇確認'], slow: ['hourglass_top', 'asked too often', '問得太密'],
};

export function doorPanel(s: { id: string; state: string }, busy: boolean, ask: <T>(op: `mc-${string}`, more?: object) => Promise<T>, act: Act, copy: (text: string) => void): TemplateResult {
  return load<Door>(`mc:door:${s.id}`, () => ask('mc-door', { id: s.id }), (d) => {
    if (draft?.id !== s.id) draft = { id: s.id, port: String(d.port), pagePort: String(d.pagePort) };
    const p = draft;
    const set = (on: boolean) => void act(on ? tp('Opening the door', '開緊個門') : tp('Closing the door', '閂緊個門'), 'mc-door-set', { id: s.id, on, port: Number(p.port), pagePort: Number(p.pagePort) }, () => { draft = undefined; });
    const line = (label: string, value: string) => html`<li><div><span class="t-grow"><span class="muted">${label}</span><strong class="mc-path">${value}</strong></span>${btn(tp('Copy', '複製'), () => copy(value), { kind: 'text', icon: 'content_copy' })}</div></li>`;
    const here = d.near[0] ?? 'localhost';
    return html`${panel(tp('Whitelist', '白名單'), html`<div class="t-pad t-stack">
        ${d.whitelist ? note('ok', tp('On. Only people on the list get in.', '開咗。淨係名單上嘅人入到。')) : note('plain', tp('Off. Anyone who finds the server gets in.', '熄咗。搵到個伺服器嘅人都入到。'))}
        <div class="row">${btn(d.whitelist ? tp('Turn it off', '熄咗佢') : tp('Turn it on', '開佢'), () => void act(tp('Telling the server', '話緊畀伺服器知'), 'mc-whitelist', { id: s.id, on: !d.whitelist }), { kind: 'tonal', disabled: busy })}</div></div>`)}
      ${panel(tp('Let people add themselves with a code', '畀人用碼自己加入'), html`<div class="t-pad t-stack">
        <p>${tp('Someone who is not on the list joins through the door, proves their account to Mojang, and is turned away with a code. They type it on your page, and that account goes on the list.', '唔喺名單嘅人經個門入，同 Mojang 證明咗帳戶，就會收到一個碼再請走。佢喺你個網頁打咗個碼，嗰個帳戶就會入名單。')}</p>
        ${d.verified ? nothing : note('warn', tp('This server does not check accounts with Mojang, so a name proves nothing and codes stay off. Add players by hand instead.', '呢個伺服器唔同 Mojang 核對帳戶，個名證明唔到係邊個，所以用唔到碼。請自己加玩家。'))}
        ${d.problem ? note('bad', tp(d.problem, d.problemZh ?? d.problem)) : nothing}
        <div class="t-options">${textField(tp('Port of the door', '個門嘅埠號'), p.port, (v) => { p.port = v; redraw(); }, { type: 'number' })}${textField(tp('Port of the page', '網頁嘅埠號'), p.pagePort, (v) => { p.pagePort = v; redraw(); }, { type: 'number' })}</div>
        <div class="row">${d.open ? html`${btn(tp('Close the door', '閂門'), () => set(false), { kind: 'tonal', icon: 'door_front', disabled: busy })}
            ${btn(tp('Withdraw every code', '收返所有碼'), () => void act(tp('Withdrawing', '收緊'), 'mc-door-forget', { id: s.id }), { kind: 'text', disabled: busy || !d.codes })}`
          : btn(tp('Open the door', '開門'), () => set(true), { icon: 'door_open', disabled: busy || !d.verified || !d.whitelist })}</div>
        ${!d.open && d.verified && !d.whitelist ? html`<p class="muted">${tp('Turn the whitelist on first.', '開咗白名單先。')}</p>` : nothing}
        ${d.open ? html`<ul class="t-list mc-rows">${line(tp('Players join here', '玩家入呢度'), `${here}:${d.port}`)}${line(tp('They type the code here', '喺呢度打碼'), d.address ?? `http://${here}:${d.pagePort}`)}</ul>
          <p class="muted">${tp(`${d.codes} codes are waiting. A code works once and for ten minutes. These addresses work in your own network; from outside, your router has to send both ports here.`, `有 ${d.codes} 個碼等緊用。一個碼用得一次，十分鐘內有效。呢啲地址喺你自己個網絡用得；喺外面入，路由器就要將兩個埠轉過嚟。`)}</p>
          ${s.state === 'running' ? nothing : note('plain', tp('The server is off, so nobody can be added until it runs.', '伺服器熄咗，要行起嚟先加到人。'))}
          <div class="row">${d.tunnel ? btn(tp('Stop the Cloudflare tunnel', '停 Cloudflare 隧道'), () => void act(tp('Stopping', '停緊'), 'mc-door-tunnel', { id: s.id, on: false }), { kind: 'text', disabled: busy })
            : btn(tp('Give the page an address on the internet with Cloudflare', '用 Cloudflare 畀個網頁一個互聯網地址'), () => void act(tp('Asking Cloudflare for an address', '問緊 Cloudflare 攞地址'), 'mc-door-tunnel', { id: s.id, on: true }), { kind: 'outlined', icon: 'public', disabled: busy })}</div>
          <p class="muted">${tp('That uses Cloudflare’s program cloudflared, under its own terms. It is fetched the first time. Only the page is reachable that way, not the server or this app.', '會用 Cloudflare 嘅 cloudflared 程式，跟佢自己嘅條款，第一次會自己攞。咁樣淨係去到個網頁，去唔到伺服器或者呢個程式。')}</p>` : nothing}
        ${d.history.length ? html`<h3>${tp('What happened', '發生過咩')}</h3><ul class="t-list">${d.history.slice(0, 20).map((h) => { const [i, en, yue] = WHAT[h.what] ?? ['info', h.what, h.what]; return html`<li><div>${icon(i)}<span class="t-grow"><strong data-user-text>${h.name}</strong> <span class="muted">${tp(en, yue)}, ${formatTime(Date.parse(h.at))}</span></span></div></li>`; })}</ul>` : nothing}</div>`)}`;
  });
}
