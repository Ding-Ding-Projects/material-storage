// Models on their way to this computer: one list that the page and the bar of running work share.
import { askBridge, canAct } from '../../../bridge';
import { tp } from '../../../i18n';
import { redraw } from '../../../load';
import { bytes } from '../../../kit/format';
import { toast } from '../../../ui';
import { provide, type Work } from '../../../workbar';

export interface Pull { name: string; state: 'running' | 'waiting' | 'done' | 'failed' | 'stopped'; step: string; done: number; total: number; error: string }
let list: Pull[] = [], timer: ReturnType<typeof setTimeout> | undefined; const ears = new Set<() => void>();
export const pulls = (): Pull[] => list;
/** Called whenever one is finished. */
export const onPulled = (f: () => void): void => { ears.add(f); };
export const active = (p: Pull): boolean => p.state === 'running' || p.state === 'waiting';
export async function watchPulls(): Promise<void> {
  clearTimeout(timer); if (!canAct()) return;
  const r = await askBridge({ op: 'ollama-downloads' }).catch(() => undefined); if (!r?.ok) return;
  const next = JSON.parse(r.output) as Pull[], finished = list.some((d) => active(d) && next.find((n) => n.name === d.name)?.state === 'done'), changed = JSON.stringify(next) !== JSON.stringify(list);
  list = next; if (finished) for (const f of ears) f(); if (changed) redraw();
  if (next.some(active)) timer = setTimeout(() => void watchPulls(), location.hash.startsWith('#/tools/models') ? 1000 : 2500);
}
async function tell(op: 'ollama-pull' | 'ollama-cancel' | 'ollama-clear', name: string): Promise<boolean> {
  const r = await askBridge({ op, name }).catch((e) => ({ ok: false, output: '', error: String(e) })); if (!r.ok) toast(r.error ?? '', { tone: 'error' });
  await watchPulls(); setTimeout(() => void watchPulls(), 300); return r.ok; // a stop takes a moment to get through
}
export const pull = (name: string) => tell('ollama-pull', name), pausePull = (name: string) => tell('ollama-cancel', name), clearPull = (name: string) => tell('ollama-clear', name);
provide('ollama', () => list.filter((d) => d.state !== 'done').map((d): Work => {
  const held = d.state === 'stopped' || d.state === 'failed';
  return { id: `o:${d.name}`, icon: 'neurology', title: d.name, waiting: d.state === 'waiting', held, share: d.total ? Math.min(1, d.done / d.total) : undefined, href: '#/tools/models',
    detail: [held ? (d.state === 'failed' ? tp('Stopped by a problem', '出咗問題停咗') : tp('Paused', '暫停咗')) : '', d.total ? `${bytes(d.done)} / ${bytes(d.total)}` : ''].filter(Boolean).join(', ') || undefined,
    ...(held ? { resume: () => void pull(d.name) } : { pause: () => void pausePull(d.name) }) };
}));
