// The page's side of a Proxmox server. The part that keeps the files also keeps the keys and asks the server; this file
// remembers what came back, asks again while somebody looks at it, and says plainly what went wrong.
import { call, on } from '../../../files/client';
import { deafGone, hearGone, onGone } from '../gone';
import { redraw } from '../../../load';
import { redrawModals } from '../../../modal';
import { keepNames } from '../../../vocab';

export interface Server { id: string; name: string; host: string; port: number; pin?: string; trusted?: boolean; sign: 'token' | 'password'; user: string; token?: string; rights: string; added: number; open: boolean; full?: string }
export interface Seen { pin: string; name: string; by: string; from: number; to: number; names: string[]; trusted: boolean; why?: string }
export interface Field { n: string; type?: string; title?: string; description?: string; default?: unknown; enum?: string[]; minimum?: number; maximum?: number; optional?: boolean; format?: string | Field[]; typetext?: string; requires?: string; default_key?: number; alias?: string; keyAlias?: string; items?: { enum: string[] }; format_description?: string }
export interface Entry { method: string; path: string; name?: string; about: string; token: boolean; fields: Field[]; split?: { by: string; kinds: Record<string, Field[]> }; more?: boolean; gives: string; who?: string }
export type Params = Record<string, string | number | boolean | string[] | undefined>;
export type Row = Record<string, any>;
export class PveError extends Error { code?: string; status?: number; errors?: Record<string, string>; constructor(m: string, o: { code?: string; status?: number; errors?: Record<string, string> } = {}) { super(m); Object.assign(this, o); } }

export const servers: { list: Server[]; can?: boolean; find?: boolean; way?: Row; error?: Error; busy?: boolean; at: number } = { list: [], at: 0 };
const drawn = (): void => { redraw(); redrawModals(); };
export const drawnAgain = drawn;
export const pve = <T = any>(op: string, o?: unknown): Promise<T> => { hearGone(); return call<T>(`pve.${op}`, o); };
export async function reload(): Promise<void> { servers.busy = true; try { Object.assign(servers, { ...rename(await pve('list')), error: undefined }); } catch (e) { servers.error = e as Error; } servers.busy = false; servers.at = Date.now(); drawn(); }
const rename = (r: Row) => ({ list: r.servers as Server[], can: r.can as boolean, find: !!r.find, way: r.way as Row });
export const serverOf = (id: string): Server | undefined => servers.list.find((s) => s.id === id);

/** Servers where the person signed in with the password too, for what a key may not do. */
const fuller = new Set<string>();
export const goFull = (id: string, yes: boolean): void => { if (yes) fuller.add(id); else fuller.delete(id); };
export const isFull = (id: string): boolean => fuller.has(id);
export interface Order { method?: string; path: string; params?: Params; full?: boolean }
/** One question. Words of the server come back as an error that also knows which field was wrong. */
export async function ask<T = any>(s: string, o: Order): Promise<T> {
  const params = o.params && Object.fromEntries(Object.entries(o.params).filter(([, v]) => v !== undefined));
  let r: Row; try { r = await pve('ask', { id: s, ...o, params, full: o.full ?? fuller.has(s) }); } catch (e) { throw new PveError((e as Error).message, { code: (e as { code?: string }).code }); }
  if (r.message) throw new PveError(r.message, { status: r.status, errors: r.errors, code: r.status === 401 ? (serverOf(s)?.sign === 'password' ? 'pve-password' : 'pve-key') : r.status === 403 ? 'pve-rights' : undefined });
  if (r.changes !== undefined && r.data && typeof r.data === 'object') Object.defineProperty(r.data, 'changes', { value: r.changes });
  return r.data as T;
}

/** What the server's people wrote or named stays as it is, also where a person uses words of their own for things. */
const NAMED = ['name', 'vmname', 'node', 'storage', 'pool', 'poolid', 'iface', 'sdn', 'zone', 'vnet', 'snapname', 'id', 'userid', 'groupid', 'roleid', 'realm', 'group', 'comment', 'comments', 'description', 'notes', 'alias', 'volid', 'filename', 'tags', 'Title', 'Description', 'Package'];
function names(v: unknown): void {
  const l = (Array.isArray(v) ? v.slice(0, 3000) : v && typeof v === 'object' ? [v] : []) as Row[];
  for (const r of l) if (r && typeof r === 'object') { keepNames(NAMED.map((n) => r[n]).filter((x): x is string => typeof x === 'string' && x.length < 400)); if (r.vmid && r.name) keepNames([`${r.vmid} ${r.name}`]); }
}

export interface Kept<T = any> { value?: T; error?: PveError; at: number; busy: boolean }
interface Held extends Kept { every: number; stale: boolean; seen: number; fetch: () => Promise<unknown> }
const store = new Map<string, Held>(); let beat: ReturnType<typeof setInterval> | undefined, turn = 0;
const here = () => /^#\/tools\/proxmox/.test(location.hash) && !document.hidden;
async function bring(k: Held): Promise<void> { k.busy = true; k.stale = false; try { k.value = await k.fetch(); names(k.value); k.error = undefined; } catch (e) { k.error = e as PveError; } k.busy = false; k.at = Date.now(); drawn(); }
function pulse(): void {
  if (!here()) return; const now = Date.now();
  // What was not on the page the last few times it was drawn is let go of after a while.
  for (const [n, k] of store) { if (k.seen < turn - 60 && now - k.at > 300_000) store.delete(n); else if (k.every && k.seen >= turn - 1 && !k.busy && now - k.at > (k.error ? Math.max(k.every, 15_000) : k.every)) void bring(k); }
}
/** Called once for each time the page is drawn. */
export const drawing = (): void => { turn++; beat ??= setInterval(pulse, 1000); if (!servers.at && !servers.busy) void Promise.resolve().then(reload); };
/** What is known under a name, asking for it when it is not, and again after `every` milliseconds. */
export function keep<T>(name: string, fetch: () => Promise<T>, every = 0): Kept<T> {
  let k = store.get(name); if (!k) { k = { at: 0, busy: false, every, stale: true, seen: turn, fetch }; store.set(name, k); } k.seen = turn; k.every = every; k.fetch = fetch;
  if (k.stale && !k.busy) { k.busy = true; k.stale = false; const it = k; void Promise.resolve().then(() => bring(it)); } return k as Kept<T>;
}
const key = (s: string, path: string, params?: Params) => `${s} ${path} ${params ? JSON.stringify(params) : ''}`;
export const api = <T = any>(s: string, path: string, params?: Params, every = 0): Kept<T> => keep<T>(key(s, path, params), () => ask<T>(s, { path, params }), every);
/** After something changed there, everything on the page is asked for again. The old words stay until the new ones are there. */
export function stale(s?: string, part = ''): void { for (const [n, k] of store) if ((!s || n.startsWith(`${s} `)) && n.includes(part) && !n.endsWith(' schema')) k.stale = true; drawn(); }
export const forget = (s: string): void => { for (const n of [...store.keys()]) if (n.startsWith(`${s} `)) store.delete(n); goFull(s, false); };
const clear = (): void => { store.clear(); fuller.clear(); Object.assign(servers, { list: [], at: 0, can: undefined, error: undefined, busy: false }); clearInterval(beat); beat = undefined; };
onGone(clear);
/** For tests. */
export const reset = (): void => { clear(); deafGone(); hearing = false; ears.clear(); early.clear(); };

// What the server of this version can be asked.
export const schema = (s: string): Kept<Entry[]> => keep<Entry[]>(`${s} schema`, () => pve<Entry[]>('schema', { id: s }));
const found = new WeakMap<Entry[], Map<string, Entry>>();
export function entry(s: string, method: string, path: string): Entry | undefined { const l = schema(s).value; if (!l) return undefined; let m = found.get(l); if (!m) { m = new Map(l.map((e) => [`${e.method} ${e.path}`, e])); found.set(l, m); } return m.get(`${method} ${path}`); }
/** Puts names into a path: `/nodes/{node}/qemu/{vmid}`. */
export const fill = (path: string, o: Row): string => path.replace(/\{([^}]+)\}/g, (_m, n: string) => { const v = o[n]; if (v === undefined || v === '') throw new Error(`${n}?`); return encodeURIComponent(String(v)); });

export interface Guest { vmid: number; type: 'qemu' | 'lxc'; name: string; node: string; status: string; cpu: number; maxcpu: number; mem: number; maxmem: number; disk: number; maxdisk: number; uptime: number; template?: number; tags?: string; pool?: string; lock?: string; hastate?: string; netin: number; netout: number; diskread: number; diskwrite: number }
export const resources = (s: string): Kept<Row[]> => api<Row[]>(s, '/cluster/resources', undefined, 5000);
export const guests = (s: string): Guest[] => ((resources(s).value ?? []).filter((r) => r.type === 'qemu' || r.type === 'lxc') as Guest[]).sort((a, b) => a.vmid - b.vmid);
export const nodes = (s: string): Row[] => (resources(s).value ?? []).filter((r) => r.type === 'node').sort((a, b) => String(a.node).localeCompare(b.node));
export const storages = (s: string, node?: string): Row[] => (resources(s).value ?? []).filter((r) => r.type === 'storage' && (!node || r.node === node)).sort((a, b) => String(a.storage).localeCompare(b.storage));
export const guestOf = (s: string, vmid: string | number): Guest | undefined => guests(s).find((g) => String(g.vmid) === String(vmid));

const ears = new Map<string, (v: Row) => void>(); let hearing = false;
/** News of one console or one file on its way. */
/** A screen speaks first, sometimes before the page knows the name of its line. What it said waits here while one is being opened. */
const early = new Map<string, Row[]>(); let opening = 0;
function listen(): void { if (hearing) return; hearing = true; on('pve' as never, ((v: Row) => { const k = v.line ?? v.job, f = ears.get(k); if (f) f(v); else if (v.line && opening) (early.get(k) ?? early.set(k, []).get(k)!).push(v); }) as never); }
export function hear(id: string, f: ((v: Row) => void) | undefined): void { listen(); if (f) ears.set(id, f); else ears.delete(id); }
/** Opens a line to a screen. `ear` gets its name and gives back what hears it, from the first word on. */
export async function openLine(o: Row, ear: (line: string) => (v: Row) => void): Promise<void> { listen(); opening++; try { const { line } = await pve<Row>('open', o), f = ear(line), l = early.get(line) ?? []; hear(line, f); for (const v of l) f(v); } finally { if (!--opening) early.clear(); } }
