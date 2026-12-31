// Downloads from websites, straight into the locked files: what is on its way, what waits, what came, and the
// extension that lets a browser hand them over. The list is kept locked on this device.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, iconBtn, plain, textField } from '../c';
import { tp } from '../i18n';
import { zh } from '../cantonese';
import { openModal, Modal } from '../modal';
import { confirm, copy, formatTime, toast } from '../ui';
import { bytes, duration } from '../kit/format';
import { filterBy, newSearch, searchBox } from '../regex/search-box';
import { redraw } from '../load';
import { call, Job, on, WebItem } from './client';
import { act, jobsNow, me, open } from './state';

interface Links { ours: boolean; extension: string }
const door = (): { state(take?: boolean): Promise<Links>; open(what: string): Promise<unknown> } | undefined => (globalThis as any).materialStorage?.links;
let list: WebItem[] | undefined, asking = false, links: Links | undefined, address = ''; const find = newSearch();
export function forgetDownloads(): void { list = undefined; }
async function ask(): Promise<void> { if (asking || !open()) return; asking = true; try { list = await call<WebItem[]>('web.list'); } catch { list = []; } asking = false; links ??= await door()?.state().catch(() => undefined); redraw(); }
on('web', (r) => {
  if ('gone' in r) list = list?.filter((x) => !r.gone.includes(x.id)); else { const was = list?.find((x) => x.id === r.id); if (list) list = was ? list.map((x) => (x.id === r.id ? r : x)) : [r, ...list]; }
  redraw();
});
on('state', (s) => { if (!s.signedIn || s.locked) list = undefined; });
/** Programs start when they are opened, so they are only shown where they lie. */
const runs = (name: string) => /\.(exe|msi|msix|bat|cmd|com|scr|ps1|vbs|js|jse|wsf|hta|lnk|reg|jar|sh|run|appimage|deb|rpm|desktop|iso|vhdx?)$/i.test(name);
const jobOf = (r: WebItem): Job | undefined => jobsNow().find((w) => w.id === r.work && !w.ended);
const soon = (ms: number) => (ms < 60_000 ? `${Math.max(1, Math.ceil(ms / 1000))} s` : duration(ms)), left = (w: Job) => (w.speed && w.total ? soon(((w.total - w.done) / w.speed) * 1000) : '');
export const downloadsNow = (): WebItem[] => list ?? [];

function moving(r: WebItem, first: boolean): TemplateResult {
  const w = jobOf(r), held = w?.state === 'paused', waits = !w || w.state === 'waiting', share = w?.total ? w.done / w.total : 0;
  const line = held ? tp(`Paused at ${bytes(w!.done)}${w!.total ? ` of ${bytes(w!.total)}` : ''}`, `暫停咗，${bytes(w!.done)}${w!.total ? ` / ${bytes(w!.total)}` : ''}`) : waits ? tp(`Waits for its turn${r.size ? `, ${bytes(r.size)}` : ''}`, `等緊${r.size ? `，${bytes(r.size)}` : ''}`) : [w!.total ? tp(`${bytes(w!.done)} of ${bytes(w!.total)}`, `${bytes(w!.done)} / ${bytes(w!.total)}`) : bytes(w!.done), w!.speed ? tp(`${bytes(w!.speed)} a second`, `每秒 ${bytes(w!.speed)}`) : '', left(w!) ? tp(`${left(w!)} left`, `仲有 ${left(w!)}`) : ''].filter(Boolean).join(', ');
  return html`<li><span class="f-ic" data-tone="blue">${icon(held ? 'pause' : 'download')}</span><div class="f-dl"><strong data-user-text>${r.name}</strong><small>${line}${tp(`, from ${r.host}`, `，來自 ${r.host}`)}</small>${waits && !held ? nothing : html`<span class="work-meter ${w!.total ? '' : 'unsure'}" role="progressbar" aria-label=${r.name} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${w!.total ? Math.round(share * 100) : nothing}><i style=${`width:${w!.total ? Math.max(2, share * 100) : 40}%`}></i></span>`}</div>
    ${waits && !held && !first ? iconBtn('vertical_align_top', tp(`${r.name} goes first`, `${r.name} 行先`), () => void act('web.first', { id: r.id })) : nothing}${w && !waits && !held ? iconBtn('pause', tp(`Pause ${r.name}`, `暫停 ${r.name}`), () => void act('work.pause', { id: w.id })) : held ? iconBtn('play_arrow', tp(`Go on with ${r.name}`, `繼續 ${r.name}`), () => void act('work.resume', { id: w!.id })) : nothing}${iconBtn('close', tp(`Stop ${r.name}`, `停低 ${r.name}`), () => void act('work.stop', { id: r.work }))}</li>`;
}
function resting(r: WebItem): TemplateResult {
  const why = r.state === 'later' ? tp('Kept for later', '留返遲啲') : r.state === 'cut' ? tp('The app was closed or locked in the middle, so it starts anew', '中途閂咗或者鎖咗程式，會由頭嚟過') : r.state === 'stopped' ? tp('You stopped it', '你停咗佢') : zh(r.error ?? '');
  return html`<li class="wide"><span class="f-ic" data-tone=${r.state === 'failed' ? 'red' : 'grey'}>${icon(r.state === 'failed' ? 'warning' : 'schedule')}</span><div class="f-dl"><strong data-user-text>${r.name}</strong><small>${why}${/[.。]$/.test(why) ? ' ' : ', '}${r.host}</small></div>${btn(r.state === 'later' ? tp('Start', '開始') : tp('Start again', '再開始'), () => void act('web.go', { id: r.id }), { kind: 'tonal' })}${iconBtn('close', tp(`Take ${r.name} off the list`, `將 ${r.name} 由名單拎走`), () => void act('web.forget', { ids: [r.id] }))}</li>`;
}
function came(r: WebItem): TemplateResult {
  const at = r.parent && r.parent !== 'root' ? `#/files/${r.parent}` : '#/files';
  return html`<li class="wide"><span class="f-ic" data-tone="green">${icon('check')}</span><div class="f-dl"><strong data-user-text>${r.name}</strong><small>${[r.size ? bytes(r.size) : '', formatTime(r.at), r.host].filter(Boolean).join(', ')}</small></div>${runs(r.name) ? nothing : btn(tp('Open', '打開'), () => void act('outside', { id: r.item }), { kind: 'text' })}${iconBtn('folder_open', tp(`Show ${r.name} in its folder`, `喺資料夾顯示 ${r.name}`), () => { location.hash = at; })}</li>`;
}

/** How the browser gets the extension. It comes with the app, so nothing has to be fetched. */
export function askExtension(): void {
  const step = (n: number, what: unknown) => html`<li><span class="f-num" aria-hidden="true">${n}</span><div>${what}</div></li>`; let m: Modal;
  m = openModal((x) => { m = x; return html`<div class="sheet-head"><h2>${tp('The extension for your browser', '瀏覽器擴充功能')}</h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${() => m.close()}>×</button></div><div class="f-form"><p>${tp('Chrome, Edge, Brave, Vivaldi and other browsers of that family. It takes three steps, once.', 'Chrome、Edge、Brave、Vivaldi 同類瀏覽器都得。做一次，三步。')}</p>
    <ol class="f-steps">${step(1, html`<strong>${tp('Open the page of your extensions', '打開擴充功能嗰頁')}</strong><p>${tp('Paste this into the address line, then turn on Developer mode there.', '將呢句貼入網址列，然後開咗「開發人員模式」。')}</p><div class="row wrap"><code>chrome://extensions</code>${btn(tp('Copy', '複製'), () => void copy('chrome://extensions', tp('The address', '個網址')), { kind: 'text', icon: 'content_copy' })}</div>`)}
      ${step(2, html`<strong>${tp('Press Load unpacked and choose this folder', '撳「載入未封裝項目」，揀呢個資料夾')}</strong><div class="row wrap"><code data-user-text>${links?.extension ?? ''}</code>${btn(tp('Copy', '複製'), () => void copy(links?.extension ?? '', tp('The folder', '個資料夾')), { kind: 'text', icon: 'content_copy' })}${btn(tp('Show the folder', '顯示資料夾'), () => void door()?.open('folder'), { kind: 'text', icon: 'folder_open' })}</div>`)}
      ${step(3, html`<strong>${tp('Press its picture beside the address line', '撳網址列旁邊嘅圖示')}</strong><p>${tp('Turn on Send downloads to the app. The browser asks once whether it may open Material Storage.', '開咗「將下載交俾程式」。瀏覽器會問一次可唔可以打開 Material Storage。')}</p>`)}</ol>
    <p class="muted">${tp('Only the address, the name and the size of a download reach the app. A site that wants your sign-in keeps working in the browser, and the extension gives such a download back to it.', '程式淨係收到下載嘅網址、名同大細。要登入嘅網站照舊喺瀏覽器用，擴充功能可以將嗰啲下載交返俾瀏覽器。')}</p><div class="actions row">${btn(tp('Done', '搞掂'), () => m.close())}</div></div>`; }, { label: tp('The extension for your browser', '瀏覽器擴充功能'), className: 'sheet' });
}

export function downloadsPage(): TemplateResult {
  if (list === undefined) void ask(); const can = !!me().can?.web, all = list ?? [], going = all.filter((r) => r.state === 'going' || r.state === 'waiting').sort((a, b) => Number(jobOf(b)?.started ?? 0) - Number(jobOf(a)?.started ?? 0)), rest = all.filter((r) => ['later', 'cut', 'failed', 'stopped'].includes(r.state)), done = filterBy(find, all.filter((r) => r.state === 'done'), (r) => `${r.name} ${r.host}`, redraw), jobs = going.map(jobOf).filter((w): w is Job => !!w);
  const live = jobs.filter((w) => w.state === 'running'), speed = live.reduce((n, w) => n + (w.speed ?? 0), 0), have = jobs.reduce((n, w) => n + w.done, 0), sure = jobs.every((w) => w.total || w.state === 'waiting'), total = jobs.reduce((n, w) => n + w.total, 0), running = live.length > 0, time = speed && total && sure ? soon(((total - have) / speed) * 1000) : '';
  const start = async () => { const a = address.trim(); if (!a) return; if (door()) { if (!(await door()!.open(a))) toast(tp('That is not an address of a download.', '呢個唔係下載嘅網址。'), { tone: 'error' }); else { address = ''; const i = document.querySelector<HTMLInputElement>('#web-address'); if (i) i.value = ''; } } };
  return html`<div class="f-page"><section class="f-sheet"><header class="f-head"><div><h1>${tp('Downloads', '下載')}</h1><p class="muted">${tp('Downloads from your browser land here, locked. They never lie open on the disk first.', '瀏覽器嘅下載會嚟呢度，一路上鎖，唔會打開咁擺喺磁碟。')}</p></div></header>
    ${can ? nothing : html`<p class="f-note" role="note">${tp('This works in the Windows and Linux apps. A web page may not read files of other sites.', '要 Windows 同 Linux 版先用到。網頁讀唔到其他網站嘅檔案。')}</p>`}
    ${going.length ? html`<section class="f-vpn" data-tone="on"><header><div role="status">${plain() ? nothing : icon('download')}<div><h2>${running ? tp(`${going.length} ${going.length === 1 ? 'download' : 'downloads'}${speed ? `, ${bytes(speed)} a second` : ''}`, `${going.length} 個下載${speed ? `，每秒 ${bytes(speed)}` : ''}`) : tp('Everything is paused', '全部暫停緊')}</h2><p>${[total ? tp(`${bytes(have)} of ${bytes(total)}.`, `${bytes(have)} / ${bytes(total)}。`) : '', time ? tp(`About ${time} left.`, `大約仲有 ${time}。`) : ''].filter(Boolean).join(' ')}</p></div></div><div class="f-tools">${running ? btn(tp('Pause all', '全部暫停'), () => { for (const w of jobs) void act('work.pause', { id: w.id }); }, { kind: 'outlined', icon: 'pause' }) : btn(tp('Go on with all', '全部繼續'), () => { for (const w of jobs) void act('work.resume', { id: w.id }); }, { kind: 'outlined', icon: 'play_arrow' })}</div></header>
      ${total ? html`<span class="work-meter" role="progressbar" aria-label=${tp('All downloads', '全部下載')} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round((have / total) * 100)}><i style=${`width:${Math.max(2, (have / total) * 100)}%`}></i></span>` : nothing}</section><ul class="f-dls">${going.map((r, i) => moving(r, i === 0))}</ul>` : nothing}
    ${rest.length ? html`<h2>${tp('Not running', '冇行緊')}</h2><ul class="f-dls">${rest.map(resting)}</ul>` : nothing}
    ${can && door() ? html`<form class="f-paste" @submit=${(e: Event) => { e.preventDefault(); void start(); }}>${textField(tp('Address of a download', '下載嘅網址'), address, (v) => { address = v; }, { id: 'web-address', supporting: tp('Paste one here, and the same question comes as from the browser.', '喺度貼一個，會同瀏覽器一樣咁問你。') })}${btn(tp('Download', '下載'), () => void start(), { icon: 'download', kind: 'tonal' })}</form>` : nothing}
    ${all.some((r) => r.state === 'done') ? html`<div class="f-head"><h2>${tp('Done', '搞掂')}</h2><div class="f-tools">${all.filter((r) => r.state === 'done').length > 6 ? searchBox({ label: tp('Search the downloads', '搵下載'), state: find, onChange: redraw, small: true }) : nothing}${btn(tp('Clear the list', '清空名單'), async () => { if (await confirm(tp('Clear the list?', '清空名單？'), tp('The files stay where they are. Only this list is emptied.', '檔案留喺原位，淨係清空呢個名單。'), tp('Clear', '清空'))) await act('web.forget', { ids: all.filter((r) => r.state === 'done').map((r) => r.id) }); }, { kind: 'text' })}</div></div><ul class="f-dls">${done.items.map(came)}</ul>` : !going.length && !rest.length && can ? html`<div class="f-first"><span class="f-ic big" data-tone="blue">${icon('download')}</span><h2>${tp('No downloads yet', '仲未有下載')}</h2><p>${tp('Set up the extension, and your browser hands its downloads over. Or paste an address above.', '裝咗擴充功能，瀏覽器就會將下載交過嚟。或者喺上面貼個網址。')}</p></div>` : nothing}
    ${can && door() ? html`<ul class="f-vpn-facts"><li>${plain() ? nothing : icon('extension')}<div><strong>${tp('The extension for your browser', '瀏覽器擴充功能')}</strong><small>${tp('Chrome, Edge, Brave and others.', 'Chrome、Edge、Brave 等等。')} ${links ? (links.ours ? tp('This app answers it.', '呢個程式會應佢。') : tp('This copy of the app does not answer it yet.', '呢份程式仲未應佢。')) : ''}</small></div><span class="f-tools">${links && !links.ours ? btn(tp('Answer it here', '喺度應佢'), async () => { links = await door()!.state(true); redraw(); if (!links.ours) toast(tp('The system did not allow it. The installed app does this by itself.', '系統唔准。安裝版會自己做好。'), { tone: 'error' }); }, { kind: 'text' }) : nothing}${btn(tp('Set it up', '設定'), askExtension, { kind: 'tonal' })}</span></li>
      <li>${plain() ? nothing : icon('vpn_lock')}<div><strong>${tp('Through your VPN, if you want', '想嘅話可以經 VPN')}</strong><small>${tp('Downloads follow the switch for downloads on the VPN page, and wait when it drops.', '下載會跟 VPN 嗰頁嘅下載掣，斷咗就等。')}</small></div><span class="f-tools">${btn(tp('Open', '打開'), () => { location.hash = '#/vpn'; }, { kind: 'text' })}</span></li></ul>` : nothing}</section></div>`;
}
