// Joins the files to the rest of the window: the work bar, the tabs, a first visit, and coming back.
import { start as startHold } from './hold';
import { provide } from '../workbar';
import { tp } from '../i18n';
import { settings } from '../settings';
import { refresh } from '../load';
import { startOnboarding } from '../onboarding';
import { nameFolders } from '../tabs';
import { bytes } from '../kit/format';
import { cover } from './auth';
import { call } from './client';
import { askLink } from './link';
import { start as startIdle } from './idle';
import { isOpen as vaultOpen, start as startNook } from './nook';
import { startDocuments } from '../docs/way-in';
import { everything, jobsNow, me, open, start as startState } from './state';
import { drivesNow, nameOf } from './my-drives';

const ICON: Record<string, string> = { nook: 'encrypted', in: 'lock', out: 'ios_share', check: 'verified', keep: 'offline_pin', share: 'link', web: 'download', clear: 'delete_forever', move: 'move_up' };
const WAY: Record<string, [string, string]> = { nook: ['Locking again', '重新上鎖緊'], in: ['Locking', '上緊鎖'], out: ['Taking out', '攞緊出嚟'], check: ['Checking', '檢查緊'], keep: ['Fetching', '攞緊'], share: ['Sharing', '分享緊'], web: ['Downloading', '下載緊'], clear: ['Removing', '移除緊'], move: ['Moving', '搬緊'] };
/** The engine counts in English; a name of a file stays as it is. */
const titleOf = (s = ''): string => { const m = /^(\d+) files$/.exec(s); return m ? tp(s, `${m[1]} 個檔案`) : s === 'Files' ? tp('Files', '檔案') : s === 'Private vault' ? tp('Private vault', '私人夾萬') : s; };
export function start(): void {
  provide('files', () => jobsNow().filter((w) => !w.ended).map((w) => ({
    id: `f:${w.id}`, icon: ICON[w.kind], title: titleOf(w.title), own: titleOf(w.title) !== w.title || /^\d+ files$|^Files$|^Private vault$/.test(w.title), waiting: w.state === 'waiting', held: w.state === 'paused', share: w.total ? w.done / w.total : w.items?.total ? w.items.done / w.items.total : undefined, href: w.kind === 'web' ? '#/downloads' : w.more?.way ? (vaultOpen() ? '#/vault' : undefined) : w.kind === 'in' ? (w.more?.parent && w.more.parent !== 'root' ? `#/files/${w.more.parent}` : '#/files') : undefined,
    detail: [w.detail === 'look' ? tp('Looking at what you picked', '睇緊你揀咗啲乜') : tp(...(WAY[w.kind] ?? ['Working', '做緊'])), w.items?.total && w.items.total > 1 ? tp(`${w.items.done} of ${w.items.total}`, `${w.items.done} / ${w.items.total}`) : '', w.unit === 'bytes' && w.total ? `${bytes(w.done)} / ${bytes(w.total)}` : '', w.speed ? tp(`${bytes(w.speed)} a second`, `每秒 ${bytes(w.speed)}`) : ''].filter(Boolean).join(', '),
    pause: w.state === 'paused' ? undefined : () => void call('work.pause', { id: w.id }), resume: w.state === 'paused' ? () => void call('work.resume', { id: w.id }) : undefined, stop: () => void call('work.stop', { id: w.id }),
  })));
  provide('sync', () => { const y = me().sync; return y?.state === 'working' && y.total ? [{ id: 'f:sync', own: true, icon: 'cloud_upload', title: tp('Copies for your storage places', '抄緊去你啲儲存地方'), share: y.done / y.total, href: '#/places', detail: tp(`Part ${Math.min(y.done + 1, y.total)} of ${y.total}`, `第 ${Math.min(y.done + 1, y.total)} 份，總共 ${y.total}`) }] : []; });
  // Another drive goes on sending while this one is open.
  provide('drives', () => drivesNow().filter((d) => d.sending && d.id !== me().drive).map((d) => ({ id: `f:sync ${d.id}`, icon: 'cloud_upload', title: nameOf(d), share: d.sending![0] / d.sending![1], href: `#/drives/${d.id}`, detail: tp(`Part ${Math.min(d.sending![0] + 1, d.sending![1])} of ${d.sending![1]}`, `第 ${Math.min(d.sending![0] + 1, d.sending![1])} 份，總共 ${d.sending![1]}`) })));
  nameFolders((id) => everything().value?.items.find((x) => x.id === id)?.name);
  startState(); startHold(); startNook(); startIdle(); startDocuments(); if ((globalThis as any).Capacitor?.isNativePlatform?.()) void import('./phone').then((p) => p.start());
  // What the desktop app says: where a pressed message leads, and a program it is fetching for itself.
  const told = (globalThis as any).materialStorage?.told; let coming: { id: string; name: string; step: string; done: number; total: number }[] = [];
  told?.go((href: string) => { location.hash = href; }); told?.bringing((l: typeof coming) => { coming = l; refresh(); });
  provide('bringing', () => coming.map((b) => ({ id: `b:${b.id}`, own: true, icon: 'download', title: tp(`Getting ${b.name}`, `攞緊 ${b.name}`), detail: b.total ? `${bytes(b.done)} / ${bytes(b.total)}` : '', share: b.total ? b.done / b.total : undefined })));
  // The setup begins once the recovery key has been kept.
  const first = setInterval(() => { if (!open() || cover()) return; clearInterval(first); if (!settings.get().onboarded) startOnboarding(); }, 400);
  const shared = () => { const m = /^#1\./.test(location.hash) ? location.href : ''; if (m) { history.replaceState(null, '', '#/home'); askLink(m); } }; shared(); addEventListener('hashchange', shared);
}
