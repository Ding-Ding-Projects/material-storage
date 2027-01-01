// The one door to the part that keeps, locks and sends files. In the desktop app it is a helper process
// behind the preload script; in a browser or on a phone it is a worker beside this page. Both take the
// same requests and tell the same news.
import { zh } from '../cantonese';

export type Kind = 'file' | 'folder';
export interface Item { id: string; kind: Kind; name: string; parent: string | null; trash: boolean; star: boolean; color: string; note: string; tags: string[]; size: number; mtime: number; version?: string; versions: number; count?: number; safe?: number; here?: boolean; path?: Crumb[] }
export interface Crumb { id: string; name: string }
export interface Version { id: string; size: number; mtime: number; at: number; device?: string; now: boolean }
export interface Full extends Item { path: Crumb[]; where?: { packs: number; places: Record<string, number>; here: number }; inside: { size: number; files: number; folders: number }; history?: Version[] }
export interface PlaceError { message: string; code?: string; signIn?: boolean; again?: boolean; until?: number; full?: boolean; empty?: boolean }
export interface Place { id: string; kind: 'github' | 'dockerhub' | 'radicle' | 'host' | 'folder'; name?: string; repo?: string; owner?: string; user?: string; base?: string; dir?: string; web?: string; added?: number; away: boolean; off: boolean; pausedUntil?: number; trouble?: PlaceError; bytes: number; parts: number }
export type HostKind = { kind: 'firebase' } | { kind: 'device' } | { kind: 'own'; base: string };
export interface VpnFile { id: string; name: string; kind: 'wireguard' | 'openvpn'; proto: string; server: string; user: boolean; added: number }
export interface VpnNow { state: 'off' | 'connecting' | 'connected' | 'reconnecting' | 'failed' | 'stopped'; why: string; code: string; server: string; since: number; sent: number; got: number }
export interface Vpn { can: boolean; use: string | null; up: boolean; down: boolean; list: VpnFile[]; now: VpnNow }
export interface State {
  vpn?: Vpn;
  signedIn: boolean; locked?: boolean; opening?: boolean; email?: string; host?: HostKind; device: { id: string; name: string; kind: string }; devices?: { id: string; name: string; kind: string; seen: number }[]; copies?: number; settings?: any;
  can: { folder?: boolean; drive?: boolean; radicle?: boolean; disk?: boolean; share?: boolean; biometric?: boolean; web?: boolean }; ready: { firebase?: boolean; github?: boolean };
  places?: Place[]; here?: { bytes: number; parts: number }; code?: { code: string; page: string; minutes: number } | null;
  sync?: { state: 'idle' | 'working' | 'trouble'; at: number; done: number; total: number; errors: (PlaceError & { place?: string })[]; holes: number };
}
export interface Job { id: string; kind: 'in' | 'out' | 'check' | 'keep' | 'share' | 'web'; title: string; detail?: string; state: 'waiting' | 'running' | 'paused' | 'done' | 'failed' | 'stopped'; done: number; total: number; unit: string; items?: { done: number; total?: number }; item?: string; error?: string; code?: string; started?: number; ended?: number; speed?: number; more?: Record<string, any> }
export interface News { state: State; files: { stamp: number }; work: Job[]; settings: any; sent: any; place: { ok: boolean; id?: string; error?: PlaceError }; checked: { bad: number }; trouble: PlaceError; drive: any; vpn: VpnNow; web: WebItem | { gone: string[] } }
/** A download from a website, as the list of this device keeps it. */
export interface WebItem { id: string; name: string; host: string; open: boolean; parent: string; size: number | null; at: number; state: 'waiting' | 'going' | 'later' | 'cut' | 'done' | 'failed' | 'stopped'; error?: string; code?: string; item?: string; work?: string }

export class Refused extends Error { code?: string; signIn?: boolean; empty?: boolean; constructor(e: PlaceError) { super(zh(e.message) ?? e.message); Object.assign(this, { code: e.code, signIn: e.signIn, empty: e.empty }); } }
interface Door { call(op: string, o?: unknown): Promise<any>; on(name: string, fn: (v: any) => void): () => void }

const desktop = (): Door | undefined => (globalThis as any).materialStorage?.storage;
let beside: Promise<Door> | undefined;
/** The worker of a browser or a phone. It is only fetched there. */
function worker(): Promise<Door> {
  return (beside ??= import('./worker-door').then((m) => m.open()));
}
let test: Door | undefined;
export const useDoor = (d: Door | undefined): void => { test = d; };
const door = async (): Promise<Door> => test ?? desktop() ?? worker();
export const inApp = (): boolean => !!desktop();

/**
 * Work that must be done before the files are locked or the account signed out, such as saving a document that is
 * being written. Signing out is called off when one of these throws.
 */
const leaving = new Set<(op: 'lock' | 'signOut') => Promise<void>>();
export const beforeLeaving = (f: (op: 'lock' | 'signOut') => Promise<void>): void => { leaving.add(f); };

export async function call<T = any>(op: string, o?: unknown): Promise<T> {
  if (op === 'lock' || op === 'signOut') for (const f of leaving) await f(op);
  const r = await (await door()).call(op, o);
  if (r && r.failed) throw new Refused(r.failed);
  return r?.value as T;
}
export function on<K extends keyof News>(name: K, fn: (v: News[K]) => void): void { void door().then((d) => d.on(name, fn)).catch(() => { /* a request says why, where it can be read */ }); }
