// Sharing: which way, for how long, and what a running share is doing. A link from a storage place stays while every
// computer is off. Straight from a computer has no limit in size and ends by itself.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, plain, select } from '../c';
import { tp } from '../i18n';
import { zh } from '../cantonese';
import { openModal, Modal } from '../modal';
import { copy, sound, toast } from '../ui';
import { bytes } from '../kit/format';
import { qrPath } from '../personal/qr';
import { notifications } from '../notifications';
import { call, Item } from './client';
import { act, again, me, shares } from './state';

type Ways = { most: number; live: null | { app: boolean; docker: { version?: string; trouble?: string }; hosts: string[]; last: { run: string; where?: string }; agreed: boolean; part: number; speed: number; cores: number } };
type Look = { on?: boolean | null; until?: number; trouble?: string; orders?: { number: number; done: number; total: number }[]; asks?: { number: number; hours: number }[]; saving?: number; hot?: number; held?: { mark: string; level: number; rests: number; orders: number; until?: number }[]; visitors?: number };
const BIG = 60 << 20, SOON = 30 * 60_000, TERMS = 'https://www.cloudflare.com/website-terms/';
const head = (m: Modal, title: string) => html`<div class="sheet-head"><h2>${title}</h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${() => m.close()}>×</button></div>`;
export const left = (t: number): string => { const m = Math.max(0, Math.round((t - Date.now()) / 60_000)); return m < 60 ? tp(`${m} min`, `${m} 分鐘`) : tp(`${Math.floor(m / 60)} h ${m % 60} min`, `${Math.floor(m / 60)} 小時 ${m % 60} 分鐘`); };
const hoursList = (): [string, string][] => [1, 6, 12, 24, 72, 168].map((h) => [String(h), h < 48 ? tp(`${h} ${h === 1 ? 'hour' : 'hours'}`, `${h} 個鐘`) : tp(`${h / 24} days`, `${h / 24} 日`)]);
const openIt = (link: string) => { window.open(link, '_blank', 'noopener'); };

/** The code for a camera, the link, and what can be done with it. */
export function linkCard(link: string, name: string): TemplateResult {
  const q = link.length <= 230 ? qrPath(link) : undefined;
  return html`<div class="f-link">${q ? html`<svg class="f-qr" role="img" aria-label=${tp('The link as a code for a camera', '條連結做成俾鏡頭掃嘅碼')} viewBox="0 0 ${q.size} ${q.size}"><path d=${q.d} fill="#000"></path></svg>` : nothing}<div>
    <label class="plain-field"><span>${tp('The link', '條連結')}</span><input readonly .value=${link} @focus=${(e: Event) => (e.target as HTMLInputElement).select()}></label>
    <div class="row wrap">${btn(tp('Copy', '複製'), () => void copy(link, tp('The link', '條連結')), { icon: 'content_copy', important: true })}${btn(tp('Open in browser', '喺瀏覽器打開'), () => openIt(link), { kind: 'tonal', icon: 'open_in_new' })}${typeof navigator !== 'undefined' && 'share' in navigator ? btn(tp('Send', '送出'), () => void navigator.share({ title: name, url: link }).catch(() => {}), { kind: 'text', icon: 'share' }) : nothing}</div></div></div>
    <p class="muted">${tp('Everyone who gets the whole link can open it at once, without signing in, until you stop sharing. The key is the part after the #, and no website ever gets it.', '邊個有成條連結都即刻開到，唔使登入，直到你停止分享。鎖匙喺 # 後面，冇網站會收到。')}</p>`;
}

/** `l`: what is shared, files and folders together. */
export function askShare(l: Item[]): void {
  let ways: Ways | null = null, way = '', where = '', hours = '6', link = '', busy = false, wrong = '', adding = '', agree = false, total = l.reduce((n, x) => n + (x.kind === 'file' ? x.size : 0), 0); const title = tp('Share', '分享'), ids = l.map((x) => x.id), name = l.length === 1 ? l[0].name : tp(`${l.length} things`, `${l.length} 樣嘢`);
  const load = async (m: Modal) => {
    try { ways = await call<Ways>('shareWays'); const s = await Promise.all(l.filter((x) => x.kind === 'folder').map((x) => call<any>('item', { id: x.id }))); total += s.reduce((n, x) => n + (x?.inside?.bytes ?? x?.inside?.size ?? x?.inside ?? 0), 0); agree = !!ways.live?.agreed;
      const v = ways.live; way = ways.most && total <= Math.min(ways.most, BIG) ? 'place' : v ? 'live' : ways.most ? 'place' : ''; where = v ? (v.last.run === 'ssh' ? v.last.where! : v.last.run === 'docker' && v.docker.version ? 'docker' : 'app') : ''; } catch (e) { wrong = zh((e as Error).message) ?? ''; } m.redraw();
  };
  const make = async (m: Modal) => {
    busy = true; wrong = ''; m.redraw();
    try { if (way === 'place') link = (await call<any>('share', { ids })).link; else { if (!ways!.live!.agreed) { await call('liveHost', { agree: true }); ways!.live!.agreed = true; } link = (await call<any>('shareLive', { ids, hours: Number(hours), run: ['app', 'docker'].includes(where) ? where : 'ssh', where: ['app', 'docker'].includes(where) ? undefined : where })).link; } sound('success'); again(); }
    catch (e) { wrong = zh((e as Error).message) ?? ''; } busy = false; m.redraw();
  };
  const add = async (m: Modal) => { busy = true; wrong = ''; m.redraw(); try { await call('liveHost', { add: adding.trim() }); ways!.live!.hosts.push(adding.trim()); where = adding.trim(); adding = ''; } catch (e) { wrong = zh((e as Error).message) ?? ''; } busy = false; m.redraw(); };
  const pick = (id: string, ic: string, t: string, text: string, off: string, m: Modal) => html`<button class="f-way" role="radio" aria-checked=${String(way === id)} ?disabled=${!!off} @click=${() => { way = id; m.redraw(); }}>${plain() ? (way === id ? '(x) ' : '( ) ') : icon(ic)}<span><strong>${t}</strong><small>${off || text}</small></span></button>`;
  const m = openModal((mm) => {
    const v = ways?.live, large = ways ? Math.min(ways.most, BIG) : 0, can = way === 'place' ? !!ways?.most && total <= ways.most : way === 'live' && !!v && (agree || v.agreed) && where !== 'add';
    return html`${head(mm, link ? tp('It is shared', '分享咗') : title)}<div class="f-shared"><span class="f-ic">${icon('lock')}</span><div><strong data-user-text>${name}</strong><small>${ways ? bytes(total) : tp('Counting', '計緊')}</small></div></div>
    ${link ? html`${linkCard(link, name)}${way === 'live' ? html`<p class="muted">${where === 'app' ? tp(`Open for ${left(Date.now() + Number(hours) * 3_600_000)}, while this app stays open. The page Shared shows who orders and lets you give more time.`, `開放 ${left(Date.now() + Number(hours) * 3_600_000)}，程式要一直開住。「分享」頁會見到訂單，亦可以加時間。`) : tp(`Open for ${left(Date.now() + Number(hours) * 3_600_000)}, also when this app is closed. The page Shared shows who orders and lets you give more time.`, `開放 ${left(Date.now() + Number(hours) * 3_600_000)}，閂咗程式都得。「分享」頁會見到訂單，亦可以加時間。`)}</p>` : nothing}<div class="actions row">${btn(tp('Done', '搞掂'), () => mm.close(), { kind: 'text' })}</div>`
    : html`<div class="f-ways" role="radiogroup" aria-label=${tp('Which way', '點樣分享')}>
      ${pick('place', 'cloud', tp('From your storage place', '由你嘅儲存地方'), tp(`Up to ${bytes(large || BIG)}. It stays until you stop it, also while every computer is off.`, `最多 ${bytes(large || BIG)}。直到你停止都開到，所有電腦熄咗都得。`), ways && !ways.most ? tp('Connect GitHub or your own host first.', '先接駁 GitHub 或者你自己部主機。') : ways && total > ways.most ? tp(`Up to ${bytes(ways.most)}. This is larger.`, `最多 ${bytes(ways.most)}，呢啲大過。`) : '', mm)}
      ${v ? pick('live', 'computer', tp('Straight from a computer', '直接由電腦'), tp('Any size, and it ends by itself. That computer has to stay on.', '幾大都得，到時會自己完。嗰部電腦要一直開住。'), '', mm) : nothing}</div>
      ${ways && !v && total > BIG ? html`<p class="muted">${tp('Larger things are shared from the app for Windows or Linux.', '大過嘅就用 Windows 或者 Linux 程式分享。')}</p>` : nothing}
      ${way === 'live' && v ? html`<div class="f-two">${select(tp('Which computer', '邊部電腦'), where, [['app', tp('This app', '呢個程式')], ['docker', v.docker.version ? tp('This computer, in Docker', '呢部電腦，用 Docker') : tp('This computer, in Docker (not running)', '呢部電腦，用 Docker（未開）')], ...v.hosts.map((h) => [h, h] as [string, string]), ['add', tp('Another computer…', '第二部電腦…')]], (x) => { where = x === 'docker' && !v.docker.version ? where : x; if (x === 'docker' && !v.docker.version) toast(zh(v.docker.trouble) ?? '', { tone: 'error' }); mm.redraw(); })}${select(tp('Open for', '開幾耐'), hours, hoursList(), (x) => { hours = x; mm.redraw(); })}</div>
        ${where === 'add' ? html`<form class="f-two" @submit=${(e: Event) => { e.preventDefault(); void add(mm); }}><label class="plain-field"><span>${tp('User and computer', '用戶同電腦')}</span><input autofocus data-no-draft placeholder="user@computer" autocapitalize="off" spellcheck="false" .value=${adding} @input=${(e: Event) => { adding = (e.target as HTMLInputElement).value; }}></label>${btn(busy ? tp('Asking it', '問緊') : tp('Use it', '用佢'), () => void add(mm), { kind: 'tonal', disabled: busy })}</form><p class="muted">${tp('Docker has to run there, and your own SSH keys are used. A password is never asked for.', '嗰度要開住 Docker，用你自己嘅 SSH 鎖匙，唔會問密碼。')}</p>`
        : where === 'app' ? html`<p class="muted">${tp('It ends when you close or lock this app. In Docker it goes on without the app.', '閂咗或者鎖咗程式就會完。用 Docker 就唔使開住程式。')}</p>` : html`<p class="muted">${tp('A small container of its own gets the locked files, never the key. All shares together use at most a quarter of that computer. It is gone when the time is over.', '會有個獨立嘅細容器收住鎖好嘅檔案，鎖匙永遠唔會去。所有分享加埋最多用嗰部電腦四分一，時間到就會消失。')}</p>`}
        ${v.agreed ? nothing : html`<label class="f-agree"><input type="checkbox" .checked=${agree} @change=${(e: Event) => { agree = (e.target as HTMLInputElement).checked; mm.redraw(); }}><span>${tp('The address comes from Cloudflare’s free tunnel, and ', '個網址嚟自 Cloudflare 嘅免費隧道，')}<a href=${TERMS} target="_blank" rel="noopener">${tp('Cloudflare’s terms', 'Cloudflare 嘅條款')}</a>${tp(' apply to it. I agree to them.', '適用，我同意。')}</span></label>`}` : nothing}
      <p class="muted">${tp('What you share gets a lock of its own. Everyone with the link can open it until you stop. A copy that someone already took stays with them.', '分享嘅嘢會有把獨立嘅鎖。有連結嘅人都開到，直到你停止。人哋已經攞咗嘅副本就收唔返。')}</p>${wrong ? html`<p class="f-wrong" role="alert">${wrong}</p>` : nothing}
      <div class="actions row">${btn(tp('Cancel', '取消'), () => mm.close(), { kind: 'text' })}${ways && !ways.most && !v ? btn(tp('Connect a storage place first', '先接駁個儲存地方'), () => { mm.close(); location.hash = '#/places'; }, { icon: 'add_link' }) : btn(busy ? tp('Making it', '整緊') : tp('Make the link', '整條連結'), () => void make(mm), { important: true, icon: 'link', disabled: busy || !can })}</div>`}`;
  }, { label: title, className: 'sheet f-mid' }); void load(m);
}

// ---- What a running share is doing ----
const looks = new Map<string, Look & { at: number }>(); let watching = false; const told = new Set<string>();
async function lookAll(all = false): Promise<void> {
  const l = (shares().value ?? []).filter((s: any) => s.live && s.state === 'on'); let changed = false;
  for (const s of l) { if (!all && document.hidden) break; const v = await call<Look>('shareLook', { id: s.id }).catch((e) => ({ on: null, trouble: (e as Error).message }) as Look); looks.set(s.id, { ...v, at: Date.now() }); changed = true;
    const end = v.until ?? s.live.until; if (v.on && end - Date.now() < SOON && !told.has(`${s.id} ${end}`)) { told.add(`${s.id} ${end}`); const t = tp(`${s.name} is shared for ${left(end)} more`, `${s.name} 仲會分享 ${left(end)}`); notifications.add({ source: 'reminder', tone: 'info', title: t, detail: tp('You can give it more time on the page Shared.', '可以喺「分享」頁加時間。'), href: '#/shared' } as any); toast(t, { action: tp('6 more hours', '加 6 個鐘'), onAction: () => void more(s.id, 6), timeout: 20_000 }); }
    for (const q of v.asks ?? []) if (!told.has(`${s.id} q ${q.number}`)) { told.add(`${s.id} q ${q.number}`); const t = tp(`Order ${q.number} asks for ${q.hours} more hours`, `單號 ${q.number} 問可唔可以加 ${q.hours} 個鐘`); notifications.add({ source: 'reminder', tone: 'info', title: t, detail: s.name, href: '#/shared' } as any); toast(t); }
    if (v.hot && !told.has(`${s.id} hot ${Math.floor(v.hot / 600_000)}`)) { told.add(`${s.id} hot ${Math.floor(v.hot / 600_000)}`); notifications.add({ source: 'reminder', tone: 'error', title: tp(`${s.name} gets more visits than this computer can take`, `${s.name} 太多人嚟，部電腦頂唔順`), detail: tp('New orders wait until it cools down. You can stop it on the page Shared.', '新單要等佢涼返。可以喺「分享」頁停止。'), href: '#/shared' } as any); } }
  if (changed) again();
}
export function watchShares(): void { if (watching) return; watching = true; let n = 0; setInterval(() => { const here = location.hash.startsWith('#/shared'); if (here || n++ % 12 === 0) void lookAll(true); }, 5000); }
const more = async (id: string, hours: number, ask?: number) => { const r = await act('shareMore', { id, hours, ask }, hours ? tp('It stays open longer', '會開耐啲') : tp('You said no', '你話唔得')); if (r) { void lookAll(true); again(); } };
export function liveRow(s: any): TemplateResult {
  const v = looks.get(s.id), until = v?.until ?? s.live.until, where = s.live.run === 'app' ? (s.live.on ?? '') : s.live.where ?? tp('Docker on this computer', '呢部電腦嘅 Docker'), over = s.state === 'ended' || v?.on === false; if (!v && s.state === 'on') watchShares();
  return html`<li class="f-live ${over ? 'over' : ''}"><div class="f-livehead"><span class="f-ic" data-tone=${over ? 'grey' : 'green'}>${icon(over ? 'link_off' : 'wifi_tethering')}</span><div><strong data-user-text>${s.name}</strong><small>${bytes(s.size)}, ${where}. ${over ? tp('Over. Its link is dead and nothing of it is left there.', '完咗。條連結冇用，嗰度乜都冇留低。') : s.state === 'elsewhere' ? tp('It runs in the app there.', '喺嗰邊嘅程式度開緊。') : v?.on === null ? tp('That computer cannot be reached right now, so this may be old.', '而家搵唔到嗰部電腦，資料可能係舊嘅。') : tp(`Open for ${left(until)} more`, `仲開 ${left(until)}`)}${v?.trouble && v.on ? html` <span class="f-wrong">${zh(v.trouble)}</span>` : nothing}</small></div>
      ${over ? nothing : btn(tp('Copy the link', '複製連結'), () => void copy(s.link, tp('The link', '條連結')), { kind: 'text', icon: 'content_copy' })}${btn(over ? tp('Take it off the list', '喺清單攞走') : tp('Stop sharing', '停止分享'), async () => { const r = await act('unshare', { id: s.id, forget: over }, over ? undefined : tp('The link no longer works, and its container is gone', '條連結冇用喇，個容器都冇埋')); if (r) again(); }, { kind: 'text', icon: over ? 'close' : 'link_off' })}</div>
    ${over ? nothing : html`<div class="row wrap f-livefacts"><span>${tp(`${v?.orders?.length ?? 0} ${v?.orders?.length === 1 ? 'order' : 'orders'}`, `${v?.orders?.length ?? 0} 張單`)}</span><span>${tp(`${v?.saving ?? 0} at the door now`, `而家 ${v?.saving ?? 0} 個喺門口`)}</span>${[1, 6, 24].map((h) => btn(h === 1 ? tp('1 more hour', '加 1 個鐘') : tp(`${h} more hours`, `加 ${h} 個鐘`), () => void more(s.id, h), { kind: 'text' }))}${btn(tp('Show the code', '睇個碼'), () => openModal((m) => html`${head(m, tp('The link', '條連結'))}${linkCard(s.link, s.name)}`, { label: tp('The link', '條連結'), className: 'sheet f-mid' }), { kind: 'text', icon: 'qr_code_2' })}</div>
      ${(v?.orders ?? []).slice(0, 6).map((o) => html`<div class="f-order"><span>${tp(`Order ${o.number}`, `單號 ${o.number}`)}, ${bytes(o.total)}</span><progress max="1" value=${o.total ? o.done / o.total : 1} aria-label=${tp(`Order ${o.number}`, `單號 ${o.number}`)}></progress><small>${o.done >= o.total ? tp('Ready', '好咗') : `${Math.floor((o.done / o.total) * 100)}%`}</small></div>`)}
      ${(v?.asks ?? []).map((q) => html`<div class="f-ask" role="group"><span>${icon('schedule')} ${tp(`Order ${q.number} asks for ${q.hours} more hours`, `單號 ${q.number} 問可唔可以加 ${q.hours} 個鐘`)}</span>${btn(tp('Give it', '俾'), () => void more(s.id, q.hours, q.number), { kind: 'tonal' })}${btn(tp('Say no', '唔得'), () => void more(s.id, 0, q.number), { kind: 'text' })}</div>`)}
      ${v?.hot ? html`<p class="f-wrong" role="alert">${tp('Too many visits at once. New orders wait until it cools down.', '太多人一齊嚟，新單要等佢涼返。')}</p>` : nothing}
      ${v?.held?.length ? html`<details><summary>${tp(`Held back by Grandma: ${v.held.length}`, `俾婆婆擋住：${v.held.length}`)}</summary>${v.held.map((h) => html`<div class="f-order"><span><code>${h.mark}</code> ${[ '', tp('stands behind the others', '排喺後面'), tp('solves a puzzle before each order', '每次落單前要解謎題'), tp('has to rest', '要休息')][h.level]}, ${tp(`${h.orders} ${h.orders === 1 ? 'order' : 'orders'}`, `${h.orders} 張單`)}</span>${btn(tp('Let in', '放行'), async () => { await act('shareAllow', { id: s.id, mark: h.mark }, tp('Let in', '放行咗')); void lookAll(true); }, { kind: 'text' })}</div>`)}<p class="muted">${tp('Only a mixed-up mark is shown. Nobody’s address is kept.', '淨係顯示打亂咗嘅記號，冇留低任何人嘅位址。')}</p></details>` : nothing}`}</li>`;
}
export async function stopAll(): Promise<void> { let bad = 0; for (const s of (shares().value ?? []).filter((x: any) => x.live && x.state === 'on')) if (!(await act('unshare', { id: s.id }))) bad++; if (!bad) toast(tp('Every running share was stopped', '所有開緊嘅分享都停咗')); again(); }
