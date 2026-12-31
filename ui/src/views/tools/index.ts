// The Tools page: the list, with its own search, and the door into each tool.
import { TemplateResult, nothing } from 'lit';
import { html } from '../../words';
import { t, tp } from '../../i18n';
import { btn, icon, iconBtn } from '../../c';
import { allWork } from '../../workbar';
import { load, redraw } from '../../load';
import { newSearch, searchBox, filterBy } from '../../regex/search-box';
import { record } from '../../tools/record';
import { TOOLS } from './registry';
import { say } from './messages';

const search = newSearch();
const when = (at: number) => new Date(at).toLocaleString(undefined, { hour12: false, month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

// Every card: the tools behind this page, the parts of the machine tools, and the pages that are tools too.
interface Card { id: string; icon: string; name: string; about: string; words: string; href: string }
const cards = (): Card[] => [
  ...TOOLS.filter((x) => x.id !== 'machines').map((x) => ({ id: x.id, icon: x.icon, name: t(x.titleKey), about: tp(...x.about), words: x.words, href: `#/tools/${x.id}` })),
  { id: 'disks', icon: 'album', name: t('tools.disks'), about: tp('VHD, VHDX and ISO files, made and attached', 'VHD、VHDX 同 ISO 檔，整同掛上'), words: 'vhd vhdx iso disk mount attach', href: '#/tools/machines/disks' },
  { id: 'vms', icon: 'desktop_windows', name: t('tools.vms'), about: tp('A clean Windows to try things in', '一部乾淨嘅 Windows 俾你試嘢'), words: 'vmware virtual machine snapshot windows', href: '#/tools/machines/vms' },
  { id: 'pack', icon: 'inventory_2', name: t('tools.pack'), about: tp('A folder into one zip or program, on a borrowed machine', '用借嚟嘅機將成個資料夾變一個 zip 或者程式'), words: 'zip exe portable pack compress', href: '#/tools/machines/pack' },
  { id: 'installer', icon: 'deployed_code', name: t('tools.installer'), about: tp('A proper Windows setup for a folder of yours', '幫你個資料夾整個似樣嘅 Windows 安裝程式'), words: 'installer setup exe wizard', href: '#/tools/machines/installer' },
  { id: 'authenticator', icon: 'key', name: t('nav.authenticator'), about: tp('Sign-in codes for any account', '任何帳戶嘅登入碼'), words: 'otp 2fa totp code qr', href: '#/authenticator' },
  { id: 'draw', icon: 'draw', name: t('nav.draw'), about: tp('Pens, shapes and notes on any picture', '喺任何圖上面畫同寫嘢'), words: 'pen drawing annotate picture', href: '#/draw' },
];
const ORDER = 'material-storage.tools-order.v1';
const TONES = ['a', 'b', 'c', 'd'];
let arranging = false, held = '';
const saved = (): string[] => { try { const v = JSON.parse(localStorage.getItem(ORDER) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } };
/** The order a person chose; anything new comes after it. */
export function arranged<T extends { id: string }>(all: T[], order: string[]): T[] {
  const at = (x: T) => { const i = order.indexOf(x.id); return i < 0 ? order.length + all.indexOf(x) : i; };
  return [...all].sort((a, b) => at(a) - at(b));
}
function move(id: string, to: number): void {
  const ids = arranged(cards(), saved()).map((x) => x.id), from = ids.indexOf(id); if (from < 0 || to < 0 || to >= ids.length) return;
  ids.splice(to, 0, ids.splice(from, 1)[0]); localStorage.setItem(ORDER, JSON.stringify(ids)); redraw();
}

function home(): TemplateResult {
  const all = arranged(cards(), saved()), tone = new Map(cards().map((x, i) => [x.id, TONES[i % TONES.length]]));
  const { items, error } = filterBy(search, all, (x) => `${x.name} ${x.about} ${x.words}`, redraw);
  const s = record.read(), last = s.list.slice(s.cut, s.cut + 3), work = allWork();
  const card = (x: Card) => {
    const n = work.filter((w) => w.href === x.href || w.href?.startsWith(`${x.href}/`)).length, i = all.indexOf(x);
    const body = html`<span class="tool-top"><span class="tool-icon ${tone.get(x.id)}">${icon(x.icon)}</span>${n ? html`<span class="t-badge done">${tp(`Running ${n}`, `行緊 ${n} 個`)}</span>` : nothing}</span><strong>${x.name}</strong><span class="muted">${x.about}</span>`;
    return arranging ? html`<li draggable="true" class=${held === x.id ? 'held' : ''} @dragstart=${(e: DragEvent) => { held = x.id; e.dataTransfer?.setData('text/plain', x.name); redraw(); }} @dragend=${() => { held = ''; redraw(); }} @dragover=${(e: DragEvent) => { if (held) e.preventDefault(); }} @drop=${(e: DragEvent) => { e.preventDefault(); move(held, i); held = ''; }}><div class="tool-card">${body}<span class="row">${iconBtn('arrow_back', tp(`Move ${x.name} back`, `將 ${x.name} 移前`), () => move(x.id, i - 1))}${iconBtn('arrow_forward', tp(`Move ${x.name} on`, `將 ${x.name} 移後`), () => move(x.id, i + 1))}</span></div></li>`
      : html`<li><a class="tool-card" href=${x.href}>${body}</a></li>`;
  };
  return html`<div class="tools-page">
    <header class="page-header"><div class="titles"><h1>${t('nav.tools')}</h1><p class="subtitle">${tp('Small jobs you can do here instead of in another app.', '啲濕碎嘢喺度搞得掂，唔使開第二個程式。')}</p></div>
      <div class="actions">${arranging ? btn(tp('As they were', '還原次序'), () => { localStorage.removeItem(ORDER); redraw(); }, { kind: 'text' }) : nothing}${btn(arranging ? tp('Done', '搞掂') : tp('Arrange', '排位'), () => { arranging = !arranging; redraw(); }, { kind: 'tonal', icon: arranging ? 'check' : 'grid_view' })}</div></header>
    ${arranging ? html`<p class="muted" role="status">${tp('Drag a card to its place, or use its arrows.', '拖張卡去佢個位，或者撳箭嘴。')}</p>` : searchBox({ label: tp('Find a tool', '搵工具'), state: search, onChange: redraw, id: 'tools-search' })}
    ${!items.length && !error ? html`<div class="t-pad"><p>${tp('No tool matches that.', '冇工具啱呢個字。')}</p>${btn(tp('Clear the search', '清除搜尋'), () => { search.text = ''; redraw(); }, { kind: 'text' })}</div>` : nothing}
    <ul class="tool-grid">${(arranging ? all : items).map(card)}</ul>
    <section class="card"><h2>${icon('history')}${tp('Used lately', '最近用過')}</h2>
      ${last.length ? html`<ul class="tool-last">${last.map((e) => html`<li><span class="tool-icon small ${tone.get(e.tool)}">${icon(e.tool === 'base64' ? 'code' : e.tool === 'types' ? 'data_object' : 'sync_alt')}</span><span class="t-grow"><strong data-user-text>${e.name}</strong><span class="muted">${say(e.what)}, ${when(e.at)}</span></span><a class="h-pill" href="#/tools/${e.tool}">${tp('Again', '再嚟')}</a></li>`)}</ul>` : html`<p class="muted">${tp('Nothing yet. What you convert is listed here, on this device only.', '未有嘢。你轉過嘅嘢會列喺度，淨係喺呢部機。')}</p>`}
      <p class="muted">${tp('The tools on this device never send a file anywhere, and every one has a size limit. The API client and local models work through this app.', '喺呢部機做嘅工具唔會將檔案送去任何地方，每樣都有大小上限。API client 同本機模型就要用呢度其他程式。')}</p></section>
  </div>`;
}

export function toolsView(params: string[]): TemplateResult {
  const tool = TOOLS.find((x) => x.id === params[0]);
  if (!tool) return home();
  return load(`tool:${tool.id}`, tool.load, (m) => html`<div class="tools-page">${m.view(params.slice(1))}</div>`);
}
