// What the server was told to do. Long work is a task there; it shows in the bar at the foot like any other work of the
// app, so the next thing can be started at once.
import { jobs } from '../../../jobs';
import { tp } from '../../../i18n';
import { toast } from '../../../ui';
import { ask, Order, PveError, serverOf, stale } from './client';
import { askFirst, danger } from './guard';

export const isTask = (v: unknown): v is string => typeof v === 'string' && /^UPID:[^:]+:/.test(v);
export const nodeOfTask = (upid: string): string => upid.split(':')[1];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const pace = { ms: 1200 };
/** Follows a task to its end. Losing the connection for a moment does not end the watching. */
export async function follow(s: string, upid: string, name: string): Promise<boolean> {
  const at = `/nodes/${encodeURIComponent(nodeOfTask(upid))}/tasks/${encodeURIComponent(upid)}`, job = jobs.start('Proxmox', name, [], { name, icon: 'dns', href: `#/tools/proxmox/${s}/tasks/${encodeURIComponent(upid)}`, detail: serverOf(s)?.name, stop: () => void ask(s, { method: 'DELETE', path: at }).catch((e: Error) => toast(e.message, { tone: 'error' })) });
  for (let lost = 0; ; ) {
    try {
      const t = await ask(s, { path: `${at}/status` }); lost = 0;
      if (t.status === 'stopped') { stale(s); const fine = t.exitstatus === 'OK' || /^WARNINGS/.test(t.exitstatus ?? ''); if (fine) jobs.finish(job); else { jobs.fail(job, t.exitstatus ?? ''); toast(`${name}: ${t.exitstatus}`, { tone: 'error', timeout: 9000 }); } return fine; }
      const last = (await ask(s, { path: `${at}/log`, params: { start: 0, limit: 500 } }).catch(() => [])) as { t: string }[], words = last.at(-1)?.t ?? '', part = /(\d{1,3}(?:\.\d+)?)\s?%/.exec(words)?.[1]; jobs.tell(job, { detail: words.slice(0, 120) || serverOf(s)?.name, ...(part ? { share: Math.min(1, Number(part) / 100) } : {}) });
    } catch (e) { if (++lost > 20 || (e as PveError).status === 403) { jobs.fail(job, (e as Error).message); return false; } }
    await wait(pace.ms);
  }
}
export interface Told { /** What a person calls it. */ name: string; /** Said when it is done at once. */ done?: string; /** Already asked in words of its own. */ asked?: boolean; quiet?: boolean; then?: () => void }
/** Tells the server to do something, after asking the person where something could be lost. Undefined when they said no. */
export async function run(s: string, o: Order, t: Told): Promise<{ value: any; end?: Promise<boolean> } | undefined> {
  const d = t.asked ? undefined : danger(s, o); if (d && !(await askFirst(s, d))) return undefined;
  const value = await ask(s, o); let end: Promise<boolean> | undefined;
  if (isTask(value)) { end = follow(s, value, t.name); void end.then((ok) => { if (ok) t.then?.(); }); } else { stale(s); if (!t.quiet) toast(t.done ?? tp(`Done: ${t.name}`, `搞掂：${t.name}`)); t.then?.(); }
  return { value, end };
}
/** The same for a button: what goes wrong is said at the foot of the page. */
export const press = (s: string, o: Order, t: Told) => (): void => { void run(s, o, t).catch((e: PveError) => toast([e.message, ...Object.entries(e.errors ?? {}).map(([k, v]) => `${k}: ${v}`)].join('\n'), { tone: 'error', timeout: 9000 })); };
