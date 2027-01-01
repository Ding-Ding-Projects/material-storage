// What Proxmox does only in its shell, as data: each job says what it is called, what it asks for, which command it
// sends, what it could lose and how its answer reads. The pages are made from that, so no job is without a form.
// @ts-expect-error The shared engine is plain JavaScript.
import { sh as made, quote, raw } from '../../../../../../core/src/ssh/quote.js';

export type W = [en: string, yue: string];
export type V = Record<string, string>;
/** One thing to fill in. */
export interface F {
  n: string; t: W; kind?: 'text' | 'number' | 'yes' | 'pick' | 'many' | 'secret' | 'area';
  /** Where the choices come from, such as `pools`. The list is asked from the server when the form opens. */
  from?: string; opts?: [string, string, string][];
  must?: boolean; d?: string; hint?: W; ph?: string; unit?: string; rx?: RegExp; when?: (v: V) => boolean;
  /** May start with a dash. Anything else that does is turned away, because a program would read it as an order. */
  free?: boolean;
  /** Something else may be typed too, and not only picked. */
  open?: boolean;
}
export interface Ask { title: W; loses: W; yes?: W; /** The field whose value has to be typed. */ type?: string; hits?: (v: V) => string[] }
export interface Job {
  id: string; area: string; t: W; s: W; f: F[]; cmd: (v: V, n: string) => string;
  /** Only looks. Nothing is asked and nothing changes. */
  look?: boolean;
  /** Offered in the menu of these rows. */
  on?: string[];
  ask?: Ask | ((v: V) => Ask | undefined); done?: W | ((out: string, v: V) => W | undefined);
  /** Runs on by itself at the server, also when the line is cut. */
  long?: boolean;
  /** Goes in by the side, never as a part of the command. */
  input?: (v: V) => string | undefined;
  /** Cuts the line for a moment, or for good when something is wrong. */
  cuts?: boolean;
  /** The command of Proxmox this stands for. */
  was?: string[];
  /** How the answer is shown. */
  show?: 'text' | 'table' | 'json';
  /** Packages that bring the program when it is missing. */
  needs?: string; restart?: boolean;
  /** May ask something back while it runs. */
  talks?: boolean;
}
export interface Row { /** What kind of thing it is, for its menu. */ k: string; t: string; s?: string; lamp?: string; tag?: string; tone?: string; deep?: number; with?: V; said?: boolean; icon?: string }
/** A picture of how something stands, read from the server. */
export interface Look { id: string; area: string; t: W; s?: W; cmd: string; read: (out: string) => Row[]; none: W; every?: number; add?: string[]; icon?: string; /** Not shown when its program is missing. */ quiet?: boolean }

export const sh = made as (fixed: TemplateStringsArray, ...v: unknown[]) => string;
export { quote, raw };
/** ` --name value`, or nothing when there is no value. Goes right behind the word before it. */
export const o = (name: string, v: unknown, glue = ' ') => raw(v === undefined || v === '' || v === null ? '' : ` ${name}${glue}${quote(String(v))}`);
/** ` --name` when it is switched on. */
export const on = (v: unknown, text: string, other = '') => raw(v === '1' || v === true ? ` ${text}` : other ? ` ${other}` : '');
export const list = (v: string | undefined): string[] => String(v ?? '').split(/[,\n]/).map((x) => x.trim()).filter(Boolean);

// ---- Fields that come back again and again ----
const f = (n: string, t: W, x: Partial<F> = {}): F => ({ n, t, ...x });
export const text = (n: string, t: W, x: Partial<F> = {}): F => f(n, t, x);
export const num = (n: string, t: W, x: Partial<F> = {}): F => f(n, t, { kind: 'number', rx: /^\d+$/, ...x });
export const yes = (n: string, t: W, d = false, x: Partial<F> = {}): F => f(n, t, { kind: 'yes', d: d ? '1' : '', ...x });
export const pick = (n: string, t: W, opts: [string, string, string][], x: Partial<F> = {}): F => f(n, t, { kind: 'pick', opts, d: opts[0][0], ...x });
export const path = (n: string, t: W, x: Partial<F> = {}): F => f(n, t, { rx: /^\/[^\0\n]*$/, hint: ['Starts with /', '由 / 開始'], must: true, ...x });
const of = (n: string, from: string, t: W) => (x: Partial<F> = {}): F => f(n, t, { kind: 'pick', from, must: true, ...x });
export const vm = of('vmid', 'vms', ['Virtual machine', '虛擬機']), ct = of('vmid', 'cts', ['Container', '容器']), guest = of('vmid', 'guests', ['Machine', '機']);
export const pool = of('pool', 'pools', ['Pool', '池']), dataset = of('ds', 'datasets', ['Folder or disk in the pool', '池入面嘅資料夾或者磁碟']), zsnap = of('snap', 'zsnaps', ['Snapshot', '快照']);
export const disk = of('disk', 'disks', ['Disk', '磁碟']), part = of('part', 'parts', ['Partition', '分割區']);
export const vg = of('vg', 'vgs', ['Volume group', '卷組']), lv = of('lv', 'lvs', ['Volume', '卷']);
export const store = (content = '') => of('storage', `storages${content ? ` ${content}` : ''}`, ['Storage', '儲存']);
export const unit = of('unit', 'units', ['Service', '服務']), pkg = of('pkg', 'packages', ['Package', '套件']), nic = of('nic', 'nics', ['Network card', '網絡卡']), kernel = of('kernel', 'kernels', ['Kernel', '核心']);
export const NAME = /^[A-Za-z0-9][\w.:+-]*$/, SIZE = /^\d+(\.\d+)?[KMGTP]?$/i, IP = /^[0-9a-fA-F.:]+$/, HOST = /^[A-Za-z0-9][\w.-]*$|^[0-9a-fA-F:.]+$/, CIDR = /^[0-9a-fA-F.:]+\/\d{1,3}$/;

export const JOBS: Job[] = [], LOOKS: Look[] = [];
/** Files of an area add what it can do. */
export const jobs = (area: string, l: Omit<Job, 'area'>[]): void => { for (const j of l) JOBS.push({ ...j, area }); };
export const looks = (area: string, l: Omit<Look, 'area'>[]): void => { for (const j of l) LOOKS.push({ ...j, area }); };
export const jobOf = (id: string): Job | undefined => JOBS.find((j) => j.id === id);
/** What is used when a field was left alone. */
export const start = (j: Job, v: V = {}): V => ({ ...Object.fromEntries(j.f.map((x) => [x.n, x.d ?? ''])), ...v });
/** What is wrong with what was filled in, by field. */
export function wrong(j: Job, v: V): Record<string, W> {
  const out: Record<string, W> = {};
  for (const x of j.f) {
    if (x.when && !x.when(v)) continue; const t = v[x.n] ?? '';
    if (!t) { if (x.must) out[x.n] = ['This is needed.', '呢個一定要填。']; continue; }
    if (x.kind !== 'area' && /[\n\r]/.test(t) && x.kind !== 'many') out[x.n] = ['One line only.', '淨係得一行。'];
    else if (!x.free && x.kind !== 'secret' && x.kind !== 'area' && /^-/.test(t)) out[x.n] = ['It may not start with a dash.', '開頭唔可以係減號。'];
    else if (x.rx && !(x.kind === 'many' ? list(t) : [t]).every((y) => x.rx!.test(y))) out[x.n] = x.kind === 'number' ? ['A whole number.', '要係整數。'] : x.hint ?? ['That does not look right.', '睇落唔啱。'];
  }
  return out;
}
/** Only the fields that are asked for now. */
export const asked = (j: Job, v: V): V => Object.fromEntries(Object.entries(v).filter(([n]) => { const x = j.f.find((y) => y.n === n); return !x?.when || x.when(v); }));

// ---- Reading what programs write ----
export const lines = (t: string): string[] => t.split('\n').map((x) => x.replace(/\s+$/, '')).filter(Boolean);
export const tabs = (t: string): string[][] => lines(t).map((x) => x.split('\t'));
export const json = <T = any>(t: string, or: T): T => { try { return JSON.parse(t) as T; } catch { return or; } };
export const room = (n: unknown): string => { let x = Number(n), i = 0; if (!Number.isFinite(x) || n === '' || n === null) return String(n ?? ''); for (; x >= 1000 && i < 5; i++) x /= 1000; return `${i && x < 10 ? x.toFixed(1) : Math.round(x)} ${['B', 'KB', 'MB', 'GB', 'TB', 'PB'][i]}`; };
