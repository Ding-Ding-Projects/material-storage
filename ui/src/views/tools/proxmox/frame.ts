// What every page of the Proxmox manager shares: the way around, what is said when a server cannot be reached, small
// gauges, rows, and menus.
import { onGone } from '../gone';
import { nothing, TemplateResult } from 'lit';
import { html } from '../../../words';
import { btn, icon, iconBtn, plain, select, textField } from '../../../c';
import { bytes } from '../../../kit/format';
import { contextMenu, MenuItem, toast } from '../../../ui';
import { redraw } from '../../../load';
import { tp } from '../../../i18n';
import { note } from '../parts';
import { ask, forget, goFull, guests, isFull, Kept, nodes, pve, PveError, reload, resources, Row, Seen, Server, serverOf, stale, storages } from './client';
import { AREAS } from './areas';

export const to = (s: string, ...p: (string | number)[]): string => `#/tools/proxmox/${[s, ...p].map((x) => encodeURIComponent(String(x))).join('/')}`;
export const go = (s: string, ...p: (string | number)[]): void => { location.hash = to(s, ...p); };
export const size = (n: unknown): string => (Number.isFinite(Number(n)) && n !== undefined && n !== null && n !== '' ? bytes(Number(n)) : '');
export const percent = (a: number, b: number): number => (b ? Math.round((a / b) * 100) : 0);
export const when = (s: unknown): string => (Number(s) ? new Date(Number(s) * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short', hour12: false }) : '');
export const long = (s: number): string => { const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return d ? tp(`${d} days ${h} h`, `${d} 日 ${h} 個鐘`) : h ? tp(`${h} h ${m} min`, `${h} 個鐘 ${m} 分`) : tp(`${m} min`, `${m} 分`); };
export const user = (x: unknown): TemplateResult => html`<span data-user-text>${x}</span>`;

/** A number with the right word after it. */
export const many = (n: number, one: string, more: string, yue: string): string => tp(`${n} ${n === 1 ? one : more}`, `${n} ${yue}`);

// ---- When something stands in the way ----
const word = { s: '', password: '', code: '', challenge: '', ways: [] as string[], kind: 'totp', busy: false, wrong: '' };
onGone(() => { Object.assign(word, { s: '', password: '', code: '', challenge: '', busy: false, wrong: '' }); });
/** Signs in with the password, for what a key may not do, or because this server keeps no key. */
export function passwordForm(s: Server, why: string, then?: () => void): TemplateResult {
  if (word.s !== s.id) Object.assign(word, { s: s.id, password: '', code: '', challenge: '', wrong: '', busy: false });
  const send = async () => { word.busy = true; word.wrong = ''; redraw(); try { const r = await pve('sign', { id: s.id, user: s.user, password: word.password, ...(word.challenge ? { challenge: word.challenge, code: word.code.trim(), kind: word.kind } : {}) }); if (r.challenge) Object.assign(word, { challenge: r.challenge, ways: r.ways, kind: r.ways[0] ?? 'totp' }); else { Object.assign(word, { s: '', password: '', code: '', challenge: '' }); goFull(s.id, true); await reload(); stale(s.id); then?.(); } } catch (e) { word.wrong = (e as Error).message; word.code = ''; } word.busy = false; redraw(); };
  return html`<form class="t-panel pv-pass" @submit=${(e: Event) => { e.preventDefault(); void send(); }}><header><h2>${icon('key')}${tp('Your password, please', '請輸入密碼')}</h2></header><p>${why}</p>
    ${word.challenge ? codeField(word, () => redraw()) : textField(tp(`Password of ${s.user}`, `${s.user} 嘅密碼`), word.password, (x) => { word.password = x; }, { type: 'password', id: 'pv-password' })}
    ${word.wrong ? note('bad', user(word.wrong)) : nothing}<div class="row end">${btn(word.busy ? tp('Signing in', '登入緊') : tp('Sign in', '登入'), () => void send(), { id: 'pv-sign', disabled: word.busy })}</div><p class="muted">${tp('It is used once and not kept. The sign-in ends when the app is closed or locked.', '淨係用一次，唔會留低。app 關咗或者鎖咗，登入就完。')}</p></form>`;
}
export function codeField(w: { code: string; kind: string; ways: string[] }, changed: () => void): TemplateResult {
  const names: Record<string, string> = { totp: tp('Code from your authenticator', '驗證器嘅碼'), recovery: tp('One of your recovery codes', '其中一個復原碼'), yubico: tp('Yubico key', 'Yubico 鎖匙') }, can = w.ways.filter((x) => names[x]);
  return html`${can.length > 1 ? select(tp('Second step', '第二步'), w.kind, can.map((x) => [x, names[x]]), (x) => { w.kind = x; changed(); }) : nothing}${can.length ? textField(names[w.kind] ?? names.totp, w.code, (x) => { w.code = x; }, { id: 'pv-code' }) : note('warn', tp('This account only takes a passkey or a hardware key as its second step. Those work on Proxmox’s own page only. Use a key made there instead.', '呢個戶口第二步淨係收通行密鑰或者硬件鎖匙，只可以喺 Proxmox 自己嘅網頁用。請改用喺嗰度整嘅鎖匙。'))}`;
}
export const certificate = (c: Seen): TemplateResult => html`<div class="pv-print" aria-label=${tp('Fingerprint', '指紋')} data-user-text>${c.pin.split(':').reduce<string[]>((l, x, i) => { const n = Math.floor(i / 16); l[n] = l[n] ? `${l[n]}:${x}` : x; return l; }, []).map((l) => html`<span>${l}</span>`)}</div><dl class="pv-kv"><dt>${tp('Name', '名')}</dt><dd data-user-text>${[...new Set([c.name, ...c.names])].filter(Boolean).join(', ')}</dd><dt>${tp('Made by', '由邊個發')}</dt><dd data-user-text>${c.by}</dd><dt>${tp('Good until', '有效至')}</dt><dd>${new Date(c.to).toLocaleDateString(undefined, { dateStyle: 'long' })}</dd></dl>`;
let other: { s: string; seen?: Seen; wrong?: string } = { s: '' };
function otherCertificate(s: Server): TemplateResult {
  if (other.s !== s.id) { other = { s: s.id }; void pve<Seen>('look', { address: `${s.host.includes(':') ? `[${s.host}]` : s.host}:${s.port}` }).then((seen) => { other = { s: s.id, seen }; redraw(); }, (e) => { other = { s: s.id, wrong: e.message }; redraw(); }); }
  return html`<section class="t-panel pv-pass"><header><h2>${icon('gpp_maybe')}${tp('This server shows another certificate', '呢部伺服器換咗證書')}</h2></header><p>${tp('Nothing was sent. This is fine when somebody renewed the certificate. It is not fine when nobody did: then something may stand between you and your server.', '乜都冇送出去。如果有人更新過證書就正常；如果冇，可能有嘢擋喺你同部伺服器中間。')}</p>
    <dl class="pv-kv"><dt>${tp('You agreed to', '你之前同意嘅')}</dt><dd><code data-user-text>${s.pin ?? tp('one the system trusts', '系統信得過嘅證書')}</code></dd></dl>${other.seen ? certificate(other.seen) : other.wrong ? note('bad', user(other.wrong)) : html`<p class="muted" aria-busy="true">${tp('Reading it', '讀緊')}</p>`}
    <div class="row end">${btn(tp('Yes, this is my server', '係，呢部係我嘅伺服器'), () => void pve('edit', { id: s.id, pin: other.seen!.trusted ? '' : other.seen!.pin }).then(() => { other = { s: '' }; forget(s.id); return reload(); }), { disabled: !other.seen, kind: 'tonal' })}</div></section>`;
}
/** What is shown in place of something that could not be fetched. */
export function trouble(s: string, e: PveError, again: () => void = () => stale(s)): TemplateResult {
  const it = serverOf(s); if (it && e.code === 'pve-cert') return otherCertificate(it); if (it && e.code === 'pve-password') return passwordForm(it, tp('This server asks for your password each time the app is opened.', '呢部伺服器每次開 app 都要密碼。'), again);
  if (e.code === 'pve-key') return note('bad', html`<strong>${tp('The key no longer works', '條鎖匙用唔到')}</strong><div>${tp('It was taken back or has ended. Sign in again to make a new one.', '佢俾人收返或者過咗期。重新登入再整過一條。')}</div>`, html`<a class="t-back" href="#/tools/proxmox/add">${tp('Sign in again', '重新登入')}</a>`);
  if (it && e.code === 'pve-rights') return html`${note('warn', html`<strong>${tp('This is not allowed', '冇權做')}</strong><div data-user-text>${e.message}</div>`)}${it.sign === 'token' && !isFull(s) ? passwordForm(it, tp('The app’s key may not do this. With your password it can, until the app is closed.', 'app 條鎖匙唔准做。有你嘅密碼就得，直到關 app。'), again) : nothing}`;
  return note('bad', html`<strong>${e.code === 'pve-away' ? tp('It does not answer', '冇回應') : tp('That did not work', '唔得')}</strong><div data-user-text>${e.message}</div>`, btn(tp('Try again', '再試'), again, { kind: 'outlined', icon: 'refresh' }));
}
/** Draws what came back; before that, that it is on its way; and after a failure, why. */
export function given<T>(s: string, k: Kept<T>, view: (v: T) => TemplateResult | typeof nothing): TemplateResult | typeof nothing {
  if (k.value !== undefined && k.value !== null) return html`${k.error ? note('warn', html`${tp('Shown as it was a moment ago.', '呢啲係頭先嘅樣。')} <span data-user-text>${k.error.message}</span>`) : nothing}${view(k.value)}`;
  if (k.error) return trouble(s, k.error); return html`<div class="pv-wait" aria-busy="true"><i></i><i></i><i></i><span class="sr-only">${tp('Asking the server', '問緊伺服器')}</span></div>`;
}

// ---- Small things ----
export const lamp = (status: string): TemplateResult => html`<i class="pv-led ${/^(running|online|available|active|OK|started)$/.test(status) ? 'on' : /^(paused|suspended|prelaunch|unknown)$/.test(status) ? 'mid' : /^(error|failed|offline)$/.test(status) ? 'bad' : ''}" aria-hidden="true"></i>`;
export const STATE = (g: Row): string => (g.template ? tp('Template', '範本') : ({ running: tp('Running', '行緊'), stopped: tp('Off', '熄咗'), paused: tp('Paused', '暫停'), suspended: tp('Asleep', '瞓咗'), online: tp('Running', '行緊'), offline: tp('Away', '冇回應') } as Record<string, string>)[g.status] ?? String(g.status ?? ''));
export const tag = (w: unknown, tone = ''): TemplateResult => html`<span class="pv-tag ${tone}" data-user-text>${w}</span>`;
export const gauge = (name: string, big: string, small: string, part?: number, tone = ''): TemplateResult => html`<div class="pv-gauge ${tone}"><span>${name}</span><b>${big}</b>${part === undefined ? nothing : html`<span class="pv-bar ${part > 90 ? 'bad' : part > 78 ? 'mid' : ''}" role="img" aria-label=${`${part}%`}><i style=${`width:${Math.min(100, Math.max(0, part))}%`}></i></span>`}<small>${small}</small></div>`;
export function more(name: string, items: (MenuItem | false | undefined)[]): TemplateResult { const all = items.filter((x): x is MenuItem => !!x); return all.length ? iconBtn('more_vert', tp(`More for ${name}`, `${name} 嘅其他選項`), (e) => { const b = (e.currentTarget as HTMLElement).getBoundingClientRect(); contextMenu(b.right, b.bottom, all); }) : html``; }
export const row = (o: { icon?: string; lamp?: string; title: unknown; sub?: unknown; /** The title is the app's own wording, and not a name. */ said?: boolean; href?: string; end?: unknown; menu?: () => (MenuItem | false | undefined)[] }): TemplateResult => html`<li class="pv-row" @contextmenu=${(e: MouseEvent) => { const l = o.menu?.().filter((x): x is MenuItem => !!x); if (l?.length) { e.preventDefault(); e.stopPropagation(); contextMenu(e.clientX, e.clientY, l); } }}>${o.lamp === undefined ? nothing : lamp(o.lamp)}${o.icon && !plain() ? icon(o.icon) : nothing}<div class="pv-what">${o.href ? html`<a href=${o.href} ?data-user-text=${!o.said}>${o.title}</a>` : html`<strong ?data-user-text=${!o.said}>${o.title}</strong>`}${o.sub ? html`<small>${o.sub}</small>` : nothing}</div><div class="pv-end">${o.end ?? nothing}</div></li>`;
export const rows = (list: TemplateResult[], none: string): TemplateResult => (list.length ? html`<ul class="pv-rows">${list}</ul>` : html`<p class="muted pv-none">${none}</p>`);
export const tabs = (label: string, now: string, items: [string, string, string][]): TemplateResult => html`<nav class="sub-tabs pv-tabs" aria-label=${label}>${items.map(([id, href, name]) => html`<a href=${href} class=${now === id ? 'active' : ''} aria-current=${now === id ? 'page' : 'false'}>${name}</a>`)}</nav>`;
export const facts = (list: [string, unknown][]): TemplateResult => html`<dl class="pv-kv">${list.filter(([, v]) => v !== undefined && v !== '' && v !== null).map(([k, v]) => html`<dt>${k}</dt><dd data-user-text>${v}</dd>`)}</dl>`;
export const title = (name: unknown, about: unknown, actions?: unknown): TemplateResult => html`<header class="pv-head"><div><h1>${name}</h1><p class="muted">${about}</p></div><div class="row">${actions ?? nothing}</div></header>`;
/** Anything a server answered, for which there is no page of its own. */
export function shown(v: unknown): TemplateResult {
  if (Array.isArray(v) && v.length && v.every((x) => x && typeof x === 'object' && !Array.isArray(x))) { const keys = [...new Set(v.flatMap((x) => Object.keys(x)))].slice(0, 14); return html`<div class="t-scroll"><table class="pv-table"><thead><tr>${keys.map((k) => html`<th scope="col"><code data-user-text>${k}</code></th>`)}</tr></thead><tbody>${v.slice(0, 500).map((x) => html`<tr>${keys.map((k) => html`<td data-user-text>${typeof x[k] === 'object' && x[k] ? JSON.stringify(x[k]) : x[k] ?? ''}</td>`)}</tr>`)}</tbody></table></div>`; }
  if (v && typeof v === 'object' && !Array.isArray(v)) return facts(Object.entries(v).map(([k, x]) => [k, typeof x === 'object' && x ? html`<pre class="t-pre">${JSON.stringify(x, null, 2)}</pre>` : String(x ?? '')]));
  return html`<pre class="t-pre" data-user-text>${v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) ? tp('Nothing came back, which means it worked.', '冇嘢返嚟，即係得咗。') : typeof v === 'string' ? v : JSON.stringify(v, null, 2)}</pre>`;
}
export const say = (e: unknown): void => toast((e as Error).message, { tone: 'error', timeout: 9000 });

// ---- The page around a page ----
const closed = new Set<string>();
/** The way around one server: its nodes with their machines, and everything that belongs to all of them. */
export function frame(s: Server, now: string, body: unknown): TemplateResult {
  const all = guests(s.id), k = resources(s.id), link = (id: string, href: string, ic: string, name: unknown, deep = 0, st?: string, end: unknown = nothing) => html`<a href=${href} class=${`in${deep} ${now === id ? 'on' : ''}`} aria-current=${now === id ? 'page' : 'false'}>${st === undefined ? nothing : lamp(st)}${plain() ? nothing : icon(ic)}<span>${name}</span>${end}</a>`;
  return html`<div class="pv"><nav class="pv-tree" aria-label=${s.name}><a href="#/tools/proxmox" class="in0">${plain() ? nothing : icon('arrow_back')}<span>${tp('All servers', '所有伺服器')}</span></a>${link('home', to(s.id), 'hub', user(s.name))}
      ${nodes(s.id).map((n) => { const shut = closed.has(`${s.id} ${n.node}`), mine = all.filter((g) => g.node === n.node); return html`<div class="pv-node">${link(`node ${n.node}`, to(s.id, 'node', n.node), 'dns', user(n.node), 0, n.status)}<button type="button" class="pv-fold" aria-expanded=${String(!shut)} aria-label=${tp(`Machines of ${n.node}`, `${n.node} 嘅機`)} @click=${() => { const x = `${s.id} ${n.node}`; if (shut) closed.delete(x); else closed.add(x); redraw(); }}>${plain() ? (shut ? '+' : '-') : icon(shut ? 'chevron_right' : 'expand_more')}</button></div>${shut ? nothing : html`${mine.map((g) => link(`vm ${g.vmid}`, to(s.id, 'vm', g.vmid), g.template ? 'content_copy' : g.type === 'qemu' ? 'monitor' : 'deployed_code', user(`${g.vmid} ${g.name}`), 1, g.status))}${storages(s.id, n.node).map((x) => link(`storage ${n.node} ${x.storage}`, to(s.id, 'storage', n.node, x.storage), 'hard_drive', user(x.storage), 1))}`}`; })}
      ${k.value ? nothing : html`<p class="muted in0">${k.error ? tp('No answer yet', '未有回應') : tp('Looking', '睇緊')}</p>`}<span class="pv-tag2">${tp('Everything', '全部')}</span>${AREAS.map((a) => link(a.id, to(s.id, a.id), a.icon, tp(...a.title)))}</nav>
    <main class="pv-main"><nav class="pv-crumb" aria-label=${tp('Where you are', '你喺邊')}><a href="#/tools/proxmox">${tp('Servers', '伺服器')}</a>${icon('chevron_right')}<a href=${to(s.id)} data-user-text>${s.name}</a></nav>${s.open ? body : passwordForm(s, tp('This server asks for your password each time the app is opened.', '呢部伺服器每次開 app 都要密碼。'))}</main></div>`;
}
export { ask };
export const guestTitle = (s: string, id: string | number): string => { const g = guests(s).find((x) => String(x.vmid) === String(id)); return g ? `${g.vmid} ${g.name}` : String(id); };
