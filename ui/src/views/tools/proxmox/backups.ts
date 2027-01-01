// Backups: what is saved and when, what is in no job, and bringing back a machine.
import { nothing, TemplateResult } from 'lit';
import { html } from '../../../words';
import { btn } from '../../../c';
import { tp } from '../../../i18n';
import { note, panel } from '../parts';
import { api, ask, Guest, guestOf, guests, nodes, Params, Row, storages } from './client';
import { sheet } from './form';
import { given, many, rows, title, when } from './frame';
import { S, section } from './sections';
import { content, storesFor } from './storage';
import { backUp } from './machine';

/** Backups at every storage of a server, newest first. */
const all = (s: string, node: string, vmid?: number): { list: Row[]; busy: boolean } => { let busy = false; const list = storages(s, node).filter((x) => String(x.content).includes('backup')).flatMap((x) => { const k = api<Row[]>(s, `/nodes/${node}/storage/${x.storage}/content`, { content: 'backup', ...(vmid ? { vmid } : {}) }, 60_000); busy ||= !k.value && !k.error; return (k.value ?? []).map((y): Row => ({ ...y, storage: x.storage })); }); return { list: list.sort((a, b) => b.ctime - a.ctime), busy }; };
/** Puts a backup back: over the machine it came from, or as a new one beside it. */
export function bringBack(s: string, node: string, x: Row): void {
  const lxc = x.subtype === 'lxc' || /vzdump-lxc|\/ct\//.test(x.volid), had = guestOf(s, x.vmid), kind = lxc ? 'lxc' : 'qemu', st = storesFor(s, node, lxc ? 'rootdir' : 'images');
  void ask<string>(s, { path: '/cluster/nextid' }).catch(() => '').then((next) => sheet({ s, node, type: kind }, { title: tp(`Bring back ${had?.name ?? x.notes ?? x.vmid}`, `還原 ${had?.name ?? x.notes ?? x.vmid}`), about: had ? tp(`The backup is from ${when(x.ctime)}. With another number it becomes a second machine beside ${had.name}. With ${x.vmid} it takes its place.`, `備份係 ${when(x.ctime)} 嘅。用第二個號碼，會喺 ${had.name} 隔籬多一部；用 ${x.vmid}，就會取代佢。`) : tp(`The backup is from ${when(x.ctime)}.`, `備份係 ${when(x.ctime)} 嘅。`), method: 'POST', path: `/nodes/{node}/${kind}`, values: { vmid: had ? next : x.vmid, storage: st[0]?.storage, ...(had ? { unique: 1 } : {}) }, fixed: lxc ? { ostemplate: x.volid, restore: 1 } : { archive: x.volid }, main: ['vmid', 'storage', 'unique', 'start', 'bwlimit'], go: tp('Bring it back', '還原'), told: tp(`Bring back ${had?.name ?? x.vmid}`, `還原 ${had?.name ?? x.vmid}`),
    change: (p: Params) => (had && String(p.vmid) === String(x.vmid) ? { ...p, force: 1, unique: undefined } : p), top: (v) => (had && v.vmid === String(x.vmid) ? note('warn', html`<strong>${tp(`This overwrites ${had.name}`, `會蓋過 ${had.name}`)}</strong><div>${had.status === 'running' ? tp('It is running. Shut it down first.', '佢行緊，請先關機。') : tp('What is on it now is gone for good.', '佢而家入面嘅嘢會永遠冇晒。')}</div>`) : nothing) }));
}
export function backupsOf(s: string, g: Guest): TemplateResult {
  const { list, busy } = all(s, g.node, g.vmid); return html`${panel(tp('Backups of this machine', '呢部機嘅備份'), busy && !list.length ? html`<p class="muted" aria-busy="true">${tp('Looking', '睇緊')}</p>` : rows(list.map((x) => content(s, g.node, x.storage, x)), tp('None yet.', '未有。')), btn(tp('Back up now', '即刻備份'), () => backUp(s, g), { kind: 'tonal', icon: 'inventory_2' }))}`;
}
export function backupsPage(s: string): TemplateResult {
  const bare = api<Row[]>(s, '/cluster/backup-info/not-backed-up', undefined, 60_000), list = nodes(s).flatMap((n) => all(s, n.node).list).filter((x, i, l) => l.findIndex((y) => y.volid === x.volid) === i).slice(0, 60);
  return html`${title(tp('Backups', '備份'), tp('What is saved, when, and for how long.', '備份啲乜、幾時、留幾耐。'))}${Array.isArray(bare.value) && bare.value.length ? note('warn', html`<strong>${many(bare.value.length, 'machine is in no backup job', 'machines are in no backup job', '部機唔喺任何備份工作入面')}</strong><div data-user-text>${bare.value.map((x) => `${x.vmid} ${x.name ?? ''}`).join(', ')}</div>`) : nothing}${section({ s }, S.jobs)}
    ${panel(tp('Newest backups', '最新備份'), given(s, api<Row[]>(s, '/cluster/resources', undefined, 5000), () => rows(list.map((x) => { const node = nodes(s).find((n) => storages(s, n.node).some((y) => y.storage === x.storage))?.node ?? ''; return content(s, node, x.storage, x); }), guests(s).length ? tp('None yet.', '未有。') : tp('No machines yet.', '未有機。'))))}`;
}
