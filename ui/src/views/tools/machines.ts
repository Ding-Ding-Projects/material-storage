// Machine tools: what this computer has, its virtual disk files and its VMware machines. Every
// action runs in the desktop app; a browser explains that and does nothing.
import { inBrowser } from '../../where';
import { TemplateResult, nothing } from 'lit';
import { html } from '../../words';
import { tp } from '../../i18n';
import { btn, icon, iconBtn, textField } from '../../c';
import { confirm } from '../../ui';
import { jobs } from '../../jobs';
import { load, redraw, refresh, NotHere } from '../../load';
import { newSearch, searchBox, filterBy } from '../../regex/search-box';
import { disks } from './disks';
import { installerBuilder } from './installer-builder';
import { newTestMachine } from './new-test-machine';
import { quickPack } from './quick-pack';
import { head, note, panel, seg, tabs } from './parts';

interface Answer<T> { ok: boolean; value?: T; error?: string; errorZh?: string; notHere?: boolean }
const why = (r: { error?: string; errorZh?: string }) => tp(r.error!, r.errorZh ?? r.error!);
interface Host { supported: boolean; windows?: string; vmware?: boolean; virtualbox?: boolean; docker?: 'running' | 'stopped' | 'missing' }
export interface Machine { path: string; name: string; system: string; cores: number; memoryMb: number; running: boolean }

export const api = () => (globalThis as any).materialStorage?.machines as { run(request: object): Promise<Answer<unknown>> } | undefined;

export async function ask<T>(request: object): Promise<T> {
  const r = await api()!.run(request) as Answer<T>;
  if (!r.ok) throw r.notHere ? new NotHere(why(r)) : new Error(why(r));
  return r.value as T;
}

export let busy = '';
let said: { tone: 'ok' | 'bad'; text: string } | undefined;
let lastTab = '';

const inLine: string[] = [];
let before: Promise<unknown> = Promise.resolve();
/** Runs one action after the ones before it, and says how it went. The same one asked twice runs once. */
export async function act<T>(what: string, request: object, done: (value: T) => string | { bad: string }): Promise<void> {
  if (inLine.includes(what)) return;
  inLine.push(what);
  const wait = inLine.length > 1, more = { icon: 'desktop_windows', again: () => act(what, request, done) };
  let gone = false;
  const leave = () => { gone = true; inLine.splice(inLine.indexOf(what), 1); jobs.finish(job); jobs.forget(job); redraw(); };
  const job: number = wait ? jobs.queue('Machine', what, inLine.at(-2)!, { ...more, stop: leave }) : jobs.start('Machine', what, ['Asked this computer'], more);
  const turn = before.then(async () => { if (!gone) await run(what, job, request, done); });
  before = turn;
  redraw();
  await turn;
}
async function run<T>(what: string, job: number, request: object, done: (value: T) => string | { bad: string }): Promise<void> {
  jobs.step(job, 'Asked this computer'); jobs.tell(job, { stop: undefined });
  busy = what; said = undefined; redraw();
  try {
    const r = done(await ask<T>(request));
    said = typeof r === 'string' ? { tone: 'ok', text: r } : { tone: 'bad', text: r.bad };
    if (said.tone === 'bad') jobs.fail(job, said.text); else jobs.finish(job);
  } catch (e) { said = { tone: 'bad', text: (e as Error).message }; jobs.fail(job, said.text); }
  busy = ''; inLine.splice(inLine.indexOf(what), 1);
  refresh('machines:', true);
}

/** Disk sizes count in 1024s, the way the size was chosen and Windows shows it. */
export const size = (n: number) => n >= 1024 ** 3 ? `${+(n / 1024 ** 3).toFixed(1)} GB` : n >= 1024 ** 2 ? `${Math.round(n / 1024 ** 2)} MB` : `${Math.ceil(n / 1024)} KB`;
export const fileName = (p: string) => p.split(/[\\/]/).pop()!;
export const state = () => html`<div class="m-said">${busy ? html`<p class="m-busy" role="status" aria-busy="true">${busy}${inLine.length > 1 ? html` <a href="#/activity">${tp(`${inLine.length - 1} more in line`, `仲有 ${inLine.length - 1} 樣排緊隊`)}</a>` : nothing}</p>` : nothing}${said ? note(said.tone, said.text) : nothing}</div>`;

/* Overview */

function line(good: boolean | undefined, title: string, detail: string | TemplateResult): TemplateResult {
  return html`<li class="m-line">${icon(good ? 'check_circle' : good === false ? 'warning' : 'remove_circle')}<span class="t-grow"><strong>${title}</strong><span class="muted">${detail}</span></span></li>`;
}

function overview(): TemplateResult {
  return html`<div class="t-split">
    ${panel(tp('Tools', '工具'), html`<ul class="t-list">
      <li><a href="#/tools/machines/disks">${icon('hard_drive')}<span class="t-grow"><strong>${tp('Virtual disks', '虛擬磁碟')}</strong><span class="muted">${tp('See VHD, VHDX and ISO files, make a new VHD, attach and detach', '睇 VHD、VHDX 同 ISO 檔，整個新 VHD，掛載同卸載')}</span></span>${icon('chevron_right')}</a></li>
      <li><a href="#/tools/machines/vms">${icon('desktop_windows')}<span class="t-grow"><strong>${tp('Test machines', '測試機')}</strong><span class="muted">${tp('Make a new Windows one, and start, stop and snapshot the VMware machines on this computer', '整部新嘅 Windows 機，同埋開、熄、影快照：呢部機嘅 VMware 虛擬機')}</span></span>${icon('chevron_right')}</a></li>
      <li><a href="#/tools/machines/pack">${icon('inventory_2')}<span class="t-grow"><strong>${tp('Quick pack', '快速打包')}</strong><span class="muted">${tp('Turn a folder into one zip or exe, with secrets left out', '將一個資料夾變做一個 zip 或者 exe，秘密唔放入去')}</span></span>${icon('chevron_right')}</a></li>
      <li><a href="#/tools/machines/installer">${icon('deployed_code')}<span class="t-grow"><strong>${tp('Installer builder', '安裝程式製作')}</strong><span class="muted">${tp('Turn a folder with a program into one setup exe', '將放程式嘅資料夾變做一個安裝 exe')}</span></span>${icon('chevron_right')}</a></li>
    </ul>`)}
    ${load<Host>('machines:check', () => ask({ op: 'check' }), (h) => panel(tp('This computer', '呢部機'), !h.supported ? html`<p class="t-pad">${tp('Virtual disks and test machines work on Windows only. Quick pack and the installer builder work here too: what needs Windows is made on a runner of GitHub.', '虛擬磁碟同測試機淨係 Windows 用得。快速打包同安裝程式製作喺度都用得：要 Windows 先整到嘅，會喺 GitHub 嘅 runner 整。')}</p>` : html`<ul class="t-list">
      ${line(true, 'Windows', h.windows!)}
      ${line(h.vmware, 'VMware Workstation', h.vmware ? tp('Found', '搵到') : html`${tp('Not installed. Test machines need it. Its maker, Broadcom, gives it only after you sign in there, so this one is yours to get.', '未裝。測試機要靠佢。開發商 Broadcom 要你登入先畀，所以要你自己攞。')} <a href="https://www.vmware.com/products/desktop-hypervisor/workstation-and-fusion" target="_blank" rel="noreferrer">${tp('Its page', '佢個網頁')}</a>`)}
      ${line(h.virtualbox || undefined, 'VirtualBox', h.virtualbox ? tp('Found. It is not driven from here yet.', '搵到。呢度暫時未識指揮佢。') : tp('Not installed. Not needed.', '未裝，唔使裝住。'))}
      ${line(h.docker === 'running', 'Docker', h.docker === 'running' ? tp('Running', '行緊') : h.docker === 'stopped' ? tp('Installed, not running', '裝咗，但未開') : tp('Not installed', '未裝'))}
    </ul>`, btn(tp('Check again', '再查一次'), () => refresh('machines:check'), { kind: 'text', icon: 'refresh' })))}
  </div>`;
}

/* Test machines */

const vmSearch = newSearch();
let snaps = '';
let snapName = '';

/** Both changes are final, so each one names the machine and the snapshot before anything runs. */
async function changeSnapshot(m: Machine, name: string, what: 'restore' | 'delete'): Promise<void> {
  const restore = what === 'restore';
  const yes = await confirm(
    restore ? tp(`Go ${m.name} back to "${name}"?`, `將 ${m.name} 還原去「${name}」？`) : tp(`Delete "${name}" from ${m.name}?`, `由 ${m.name} 刪走「${name}」？`),
    restore
      ? tp(`Everything changed inside ${m.name} since the snapshot "${name}" is lost, and a running machine stops. Take a snapshot first to keep it. This PC and other machines do not change.`,
        `${m.name} 入面由快照「${name}」之後改過嘅嘢全部會冇，行緊嘅話會停。想留就先影多張快照。呢部電腦同其他虛擬機唔受影響。`)
      : tp(`The snapshot "${name}" of ${m.name} is removed for good. ${m.name} can no longer go back to it. The machine itself stays as it is now.`,
        `${m.name} 嘅快照「${name}」會永久移除，之後返唔到去嗰刻。部機而家嘅狀態唔變。`),
    restore ? tp('Go back', '還原') : tp('Delete snapshot', '刪除快照'));
  if (!yes) return;
  await act(restore ? tp(`Going back to ${name}`, `還原緊去 ${name}`) : tp(`Deleting ${name}`, `刪緊 ${name}`),
    { op: restore ? 'vm-restore' : 'vm-delete-snapshot', path: m.path, name },
    () => restore ? tp(`${m.name} is back at "${name}".`, `${m.name} 返咗去「${name}」。`) : tp(`"${name}" is deleted from ${m.name}.`, `${m.name} 嘅「${name}」刪咗。`));
}

function machineRow(m: Machine): TemplateResult {
  const go = (op: 'vm-start' | 'vm-stop') => void act(op === 'vm-start' ? tp(`Starting ${m.name}`, `開緊 ${m.name}`) : tp(`Shutting down ${m.name}`, `熄緊 ${m.name}`), { op, path: m.path },
    () => op === 'vm-start' ? tp(`${m.name} is started, without a window.`, `${m.name} 開咗，冇彈窗。`) : tp(`${m.name} is shut down.`, `${m.name} 熄咗。`));
  return html`<li class="m-machine">
    <div class="m-head">${icon('desktop_windows')}<span class="t-grow"><strong>${m.name}</strong><span class="muted">${m.system || tp('System not stated', '冇講係咩系統')}, ${m.cores} ${tp('cores', '核')}, ${+(m.memoryMb / 1024).toFixed(1)} GB</span></span>
      <span class="m-badge ${m.running ? 'on' : ''}">${m.running ? tp('Running', '行緊') : tp('Off', '熄咗')}</span></div>
    <div class="row">
      ${m.running ? btn(tp('Shut down', '熄機'), () => go('vm-stop'), { kind: 'outlined', icon: 'power_settings_new' }) : btn(tp('Start', '開機'), () => go('vm-start'), { kind: 'tonal', icon: 'play_arrow' })}
      ${m.running ? nothing : btn(tp('Open its screen', '開機睇畫面'), () => void act(tp(`Opening ${m.name}`, `開緊 ${m.name}`), { op: 'vm-open', path: m.path }, () => tp(`${m.name} is started in a VMware window.`, `${m.name} 喺 VMware 視窗開咗。`)), { kind: 'text', icon: 'desktop_windows' })}
      ${btn(tp('Snapshots', '快照'), () => { snaps = snaps === m.path ? '' : m.path; snapName = ''; redraw(); }, { kind: 'text', icon: 'photo_camera' })}
    </div>
    ${snaps === m.path ? html`<div class="m-snaps">
      ${load<string[]>(`machines:snaps:${m.path}`, () => ask({ op: 'vm-snapshots', path: m.path }), (names) => names.length ? html`<ul>${names.map((n) => html`<li>${icon('photo_camera')}<span class="t-grow">${n}</span>
        ${btn(tp('Go back to it', '還原去呢度'), () => void changeSnapshot(m, n, 'restore'), { kind: 'text', icon: 'history' })}
        ${iconBtn('delete', tp(`Delete ${n} from ${m.name}`, `由 ${m.name} 刪走 ${n}`), () => void changeSnapshot(m, n, 'delete'))}</li>`)}</ul>` : html`<p class="muted">${tp('No snapshots yet.', '未影過快照。')}</p>`)}
      <div class="row">${textField(tp('New snapshot name', '新快照個名'), snapName, (v) => { snapName = v; redraw(); })}
        ${btn(tp('Take snapshot', '影快照'), () => void act(tp('Taking the snapshot', '影緊快照'), { op: 'vm-snapshot', path: m.path, name: snapName.trim() }, () => { snapName = ''; return tp('Snapshot taken.', '快照影好喇。'); }), { kind: 'tonal', disabled: !snapName.trim() })}</div></div>` : nothing}
  </li>`;
}

function machines(): TemplateResult {
  return html`${state()}<div class="t-col">
    ${load<Machine[]>('machines:vms', () => ask({ op: 'vm-list' }), (list) => {
      const { items } = filterBy(vmSearch, list, (m) => `${m.name} ${m.system}`, redraw);
      return panel(tp('Test machines', '測試機'), !list.length ? html`<p class="t-pad">${tp('VMware Workstation has no machines on this computer yet. Make one there and it shows here.', 'VMware Workstation 喺呢部機未有虛擬機。喺嗰邊整一部，呢度就會見到。')}</p>` : html`
        <div class="t-pad">${searchBox({ label: tp('Search names and systems', '搵名同系統'), state: vmSearch, onChange: redraw, id: 'vm-search' })}</div>
        <ul class="t-list m-machines">${items.map(machineRow)}</ul>
        ${!items.length ? html`<p class="t-pad muted">${tp('No machine matches that.', '冇機啱呢個字。')}</p>` : nothing}`,
        btn(tp('Refresh', '重新整理'), () => refresh('machines:vms', true), { kind: 'text', icon: 'refresh' }));
    })}
    ${newTestMachine(act)}</div>`;
}

export function view(params: string[]): TemplateResult {
  const at = ['disks', 'vms', 'pack', 'installer'].includes(params[0]) ? params[0] : '';
  const top = html`${head(tp('Machine tools', '機器工具'), tp('Virtual disks and test virtual machines, on this computer.', '虛擬磁碟同測試虛擬機，全部喺呢部機。'))}`;
  // What the last action said belongs to the tab it happened on.
  if (at !== lastTab) { lastTab = at; if (!busy) said = undefined; }
  if (!api()) return html`${top}${note('plain', inBrowser() ? tp('This page needs the Windows desktop app. A browser cannot reach disks or virtual machines on a computer.', '呢頁要用 Windows 桌面版。瀏覽器掂唔到電腦入面嘅磁碟同虛擬機。') : tp('This page works in Material Storage, the main app. The drive does not manage other disks or virtual machines.', '呢頁要用主程式 Material Storage。磁碟程式唔會管其他磁碟同虛擬機。'))}`;
  return html`${top}
    ${tabs(tp('Machine tools', '機器工具'), at || 'overview', [['overview', '#/tools/machines', tp('Overview', '總覽')], ['disks', '#/tools/machines/disks', tp('Virtual disks', '虛擬磁碟')], ['vms', '#/tools/machines/vms', tp('Test machines', '測試機')], ['pack', '#/tools/machines/pack', tp('Quick pack', '快速打包')], ['installer', '#/tools/machines/installer', tp('Installer builder', '安裝程式製作')]])}
    ${at === 'disks' ? disks() : at === 'vms' ? machines() : at === 'pack' ? html`${state()}${load<Host>('machines:check', () => ask({ op: 'check' }), (h) => quickPack(ask, act, h.supported))}` : at === 'installer' ? html`${state()}${load<Host>('machines:check', () => ask({ op: 'check' }), (h) => installerBuilder(ask, act, h.supported))}` : overview()}`;
}
