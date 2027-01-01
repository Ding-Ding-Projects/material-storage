// The Proxmox manager: the servers a person added, and the door to every page of one.
import { nothing, TemplateResult } from 'lit';
import { html } from '../../../words';
import { btn, icon } from '../../../c';
import { promptText } from '../../../ui';
import { tp } from '../../../i18n';
import { openModal } from '../../../modal';
import { toggle } from '../../../c';
import { note, panel } from '../parts';
import { add } from './add';
import { AREAS } from './areas';
import { backupsPage } from './backups';
import { drawing, forget, guests, nodes, PveError, pve, reload, resources, Server, serverOf, servers } from './client';
import { clusterPage, devicesPage, firewallPage, notifyPage, peoplePage, poolsPage, sdnPage, upPage } from './cluster';
import { commands } from './commands';
import { frame, gauge, lamp, many, more, percent, say, size, to, trouble } from './frame';
import { machine } from './machine';
import { create } from './new';
import { node } from './node';
import { overview } from './overview';
import { storagePage } from './storage';
import { tasksPage } from './tasks';
import css from './proxmox.css?inline';

// The look comes with these pages, so nobody who has no Proxmox carries it along.
if (typeof document !== 'undefined' && !document.getElementById('pv-look')) { const st = document.createElement('style'); st.id = 'pv-look'; st.textContent = css; document.head.append(st); }

const PAGES: Record<string, (s: string, p: string[]) => TemplateResult> = { new: (s) => create(s), storage: storagePage, backups: (s) => backupsPage(s), firewall: firewallPage, sdn: sdnPage, people: peoplePage, up: (s) => upPage(s), pools: poolsPage, devices: (s) => devicesPage(s), notify: (s) => notifyPage(s), cluster: clusterPage, tasks: tasksPage, commands };
export const pagesThere = Object.keys(PAGES);
function away(s: Server): void {
  let key = s.sign === 'token' && s.rights !== 'own', busy = false; const m = openModal(() => html`<div class="pv-ask"><h2>${tp(`Take ${s.name} off the list?`, `將 ${s.name} 由清單攞走？`)}</h2><p>${tp('Nothing changes on the server itself. You can add it again any time.', '伺服器本身唔會變，幾時都可以加返。')}</p>${s.sign === 'token' ? toggle(tp('Also delete the app’s key there', '連 app 喺嗰度嘅鎖匙都刪'), key, (v) => { key = v; m.redraw(); }, `${s.user}!${s.token}`) : nothing}<div class="row end">${btn(tp('Cancel', '取消'), () => m.close(), { kind: 'text' })}${btn(tp('Take it off', '攞走'), () => { busy = true; m.redraw(); void pve<{ left?: string }>('remove', { id: s.id, key }).then(async (r) => { forget(s.id); m.close(); await reload(); if (r.left) say(new Error(tp(`The key could not be deleted there: ${r.left}`, `刪唔到嗰邊條鎖匙：${r.left}`))); }, (e) => { m.close(); say(e); }); }, { disabled: busy, id: 'pv-yes' })}</div></div>`, { label: tp('Take it off the list', '由清單攞走'), alert: true });
}
function card(s: Server): TemplateResult {
  const k = s.open ? resources(s.id) : undefined, all = s.open ? guests(s.id) : [], ns = s.open ? nodes(s.id) : [], e = k?.error as PveError | undefined, on = all.filter((g) => g.status === 'running').length, mem = ns.reduce((n, x) => n + (x.mem ?? 0), 0), most = ns.reduce((n, x) => n + (x.maxmem ?? 0), 0);
  return html`<article class="pv-card server"><header>${lamp(!s.open ? 'unknown' : e ? 'error' : k?.value ? 'running' : 'unknown')}<h2><a href=${to(s.id)} data-user-text>${s.name}</a></h2>${more(s.name, [{ label: tp('Rename', '改名'), icon: 'edit', run: () => void promptText(tp('Its name here', '喺呢度叫咩名'), s.name).then((name) => { if (name) void pve('edit', { id: s.id, name }).then(reload, say); }) }, { label: tp('Take it off the list', '由清單攞走'), icon: 'delete', run: () => away(s) }])}</header><p class="muted" data-user-text>${s.host}${s.port === 8006 ? '' : `:${s.port}`}, ${s.sign === 'token' ? tp('with a key of its own', '有自己嘅鎖匙') : tp('password each time', '每次打密碼')}</p>
    ${!s.open ? html`<a class="t-back" href=${to(s.id)}>${icon('key')}${tp('Sign in', '登入')}</a>` : e && !k?.value ? trouble(s.id, e) : k?.value ? html`<div class="pv-gauges">${gauge(tp('Machines on', '開咗嘅機'), `${on} / ${all.filter((g) => !g.template).length}`, many(ns.length, 'server', 'servers', '部伺服器'))}${gauge(tp('Memory', '記憶體'), size(mem), tp(`of ${size(most)}`, `共 ${size(most)}`), percent(mem, most))}</div><a class="t-back" href=${to(s.id)}>${icon('open_in_full')}${tp('Open', '打開')}</a>` : html`<div class="pv-wait" aria-busy="true"><i></i><i></i></div>`}</article>`;
}
function home(): TemplateResult {
  const l = servers.list; return html`<header class="page-header"><div class="titles"><h1>Proxmox</h1><p class="subtitle">${tp('Your servers, their machines and their storage, in one place.', '你啲伺服器、機同儲存，一個地方管晒。')}</p></div><div class="actions"><a class="t-back" href="#/tools">${icon('arrow_back')}${tp('All tools', '所有工具')}</a><a class="t-back pv-go" href="#/tools/proxmox/add">${icon('add')}${tp('Add a server', '加伺服器')}</a></div></header>
    ${servers.error ? note('bad', html`<span data-user-text>${servers.error.message}</span>`, btn(tp('Try again', '再試'), () => void reload(), { kind: 'outlined' })) : !servers.at ? html`<div class="pv-wait" aria-busy="true"><i></i><i></i><i></i></div>` : l.length ? html`<div class="pv-cards">${l.map(card)}</div>` : panel(tp('No server yet', '未有伺服器'), html`<p>${tp('Proxmox VE runs virtual machines and containers on a computer of your own. Add yours, and this app does what its own pages do, on every device.', 'Proxmox VE 喺你自己部電腦行虛擬機同容器。加咗你部，呢個 app 喺邊部機都做到佢自己網頁做嘅嘢。')}</p>`, html`<a class="t-back pv-go" href="#/tools/proxmox/add">${icon('add')}${tp('Add a server', '加伺服器')}</a>`)}
    <p class="muted pv-legal">${tp('Proxmox is a registered trademark of Proxmox Server Solutions GmbH. This app is not made or checked by them.', 'Proxmox 係 Proxmox Server Solutions GmbH 嘅註冊商標。呢個 app 唔係佢哋整，亦未經佢哋檢查。')}</p>`;
}
export function view(p: string[]): TemplateResult {
  drawing(); if (!p[0]) return home(); if (p[0] === 'add') return html`<div class="pv-alone">${add()}</div>`;
  const s = serverOf(p[0]); if (!s) return servers.at ? html`<div class="pv-alone">${note('warn', tp('That server is not on your list.', '嗰部伺服器唔喺你清單。'), html`<a class="t-back" href="#/tools/proxmox">${tp('All servers', '所有伺服器')}</a>`)}</div>` : html`<div class="pv-wait" aria-busy="true"><i></i><i></i></div>`;
  const [, area, ...rest] = p; if (!area) return frame(s, 'home', overview(s)); if (area === 'vm') return frame(s, `vm ${rest[0]}`, machine(s.id, rest)); if (area === 'node') return frame(s, `node ${rest[0]}`, node(s.id, rest)); if (area === 'storage' && rest[1]) return frame(s, `storage ${rest[0]} ${rest[1]}`, storagePage(s.id, rest));
  const page = PAGES[area]; return frame(s, area, AREAS.some((a) => a.id === area) ? page(s.id, rest) : overview(s));
}
