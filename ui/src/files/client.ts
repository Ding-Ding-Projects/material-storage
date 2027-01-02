// The one door to the part that keeps, locks and sends files. In the desktop app it is a helper process
// behind the preload script; in a browser or on a phone it is a worker beside this page. Both take the
// same requests and tell the same news.
import { zh } from '../cantonese';

export type Kind = 'file' | 'folder';
export interface Item { /** Set for what is in the private vault. */ in?: 'nook'; id: string; kind: Kind; name: string; parent: string | null; trash: boolean; star: boolean; color: string; note: string; tags: string[]; size: number; mtime: number; version?: string; versions: number; count?: number; safe?: number; here?: boolean; path?: Crumb[] }
export interface Crumb { id: string; name: string }
export interface Version { id: string; size: number; mtime: number; at: number; device?: string; now: boolean }
export interface Full extends Item { path: Crumb[]; where?: { packs: number; places: Record<string, number>; here: number }; inside: { size: number; files: number; folders: number }; history?: Version[] }
export interface PlaceError { message: string; code?: string; signIn?: boolean; again?: boolean; until?: number; full?: boolean; empty?: boolean; repo?: string; n?: number }
/** What a place at a container registry is made of. `open` is whether anyone can read it, and unknown until that was tried. */
export interface Repos { limit?: number; from?: number; next?: string; waits: string[]; list: { name: string; web: string; tags: number; parts: number; open?: boolean; settings?: string }[] }
export interface Place { id: string; kind: 'github' | 'dockerhub' | 'quay' | 'huggingface' | 'telegram' | 'radicle' | 'host' | 'folder'; name?: string; repo?: string; owner?: string; user?: string; base?: string; dir?: string; web?: string; added?: number; away: boolean; off: boolean; pausedUntil?: number; trouble?: PlaceError; bytes: number; parts: number; repos?: Repos }
export type HostKind = { kind: 'firebase' } | { kind: 'device' } | { kind: 'own'; base: string };
export interface VpnFile { id: string; name: string; kind: 'wireguard' | 'openvpn'; proto: string; server: string; user: boolean; added: number }
export interface VpnNow { state: 'off' | 'connecting' | 'connected' | 'reconnecting' | 'failed' | 'stopped'; why: string; code: string; server: string; since: number; sent: number; got: number }
export interface Vpn { can: boolean; use: string | null; up: boolean; down: boolean; list: VpnFile[]; now: VpnNow }
/** One drive of the account. What is not known on this device yet is left out. */
export interface DriveRow { id: string; name: string; color: string; icon: string; first?: boolean; open: boolean; aside?: boolean; leaving?: boolean; at?: number; last?: number; files?: number; size?: number; waiting: number; trouble?: number; busy?: boolean; /** Parts sent, and how many there are. */ sending?: [number, number]; places: { id: string; kind: Place['kind']; name?: string; repo?: string; owner?: string; user?: string; shared: boolean }[] }
/** The private vault, as far as the engine tells: a hidden one that nobody asked for says only that it is hidden. */
export interface Nook {
  made: boolean; hidden?: boolean; face: boolean; open?: boolean; busy?: boolean; kind?: 'password' | 'pin'; /** Whether the password or PIN opens it on this device. */ here?: boolean; faceOn?: boolean; word?: boolean;
  left?: number; until?: number; minutes?: number; leave?: boolean; closes?: number; moving?: string[]; sending?: number; cut?: number; files?: number; bytes?: number;
}
export interface State {
  /** The open drive, and all of them. */
  drive?: string; drives?: DriveRow[];
  nook?: Nook;
  vpn?: Vpn;
  signedIn: boolean; locked?: boolean; opening?: boolean; email?: string; host?: HostKind; device: { id: string; name: string; kind: string }; devices?: { id: string; name: string; kind: string; seen: number; /** Its app knows of drives. */ drives?: number }[]; copies?: number; settings?: any;
  can: { folder?: boolean; drive?: boolean; radicle?: boolean; disk?: boolean; share?: boolean; biometric?: boolean; web?: boolean; githubCli?: boolean }; ready: { firebase?: boolean; github?: boolean; telegram?: boolean };
  places?: Place[]; here?: { bytes: number; parts: number }; code?: { code: string; page: string; minutes: number } | null;
  sync?: { state: 'idle' | 'working' | 'trouble'; at: number; done: number; total: number; errors: (PlaceError & { place?: string })[]; holes: number; /** Whether a place has said what it holds since the app was opened. */ told?: boolean; /** Parts that are at no place yet. */ open?: number };
  /** What was being added when the app was closed, and can only be picked again. */
  cut?: { title: string; files: number; done: number }[];
}
export interface Job { id: string; kind: 'nook' | 'in' | 'out' | 'check' | 'keep' | 'share' | 'web' | 'clear' | 'move'; drive?: string; title: string; detail?: string; state: 'waiting' | 'running' | 'paused' | 'done' | 'failed' | 'stopped'; done: number; total: number; unit: string; items?: { done: number; total?: number }; item?: string; error?: string; code?: string; started?: number; ended?: number; speed?: number; more?: Record<string, any> }
export interface News { nook: { open: boolean; soon?: boolean }; state: State; drives: DriveRow[]; files: { stamp: number }; work: Job[]; settings: any; sent: any; place: { ok: boolean; id?: string; error?: PlaceError }; checked: { bad: number }; trouble: PlaceError; drive: any; vpn: VpnNow; web: WebItem | { gone: string[] } }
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
 * being written. Signing out is called off when one of these throws. A hook that saved something hands back what is to
 * be done once that has left this device, such as letting go of its safe copy. `agreed` holds what the person already
 * agreed to leave unsaved, so a second round does not ask again.
 */
type Op = 'lock' | 'signOut';
type Sent = (() => Promise<void>) | void;
const leaving = new Set<(op: Op, agreed: Set<string>) => Promise<Sent>>();
export const beforeLeaving = (f: (op: Op, agreed: Set<string>) => Promise<Sent>): void => { leaving.add(f); };
async function leave(op: Op, agreed = new Set<string>()): Promise<(() => Promise<void>)[]> {
  const out: (() => Promise<void>)[] = [];
  for (const f of leaving) { const then = await f(op, agreed); if (then) out.push(then); }
  return out;
}

/** The drive this page shows. Every request names it, so an answer never comes from a drive that was opened in the meantime. */
let here = '';
export const speakTo = (drive: string): void => { here = drive; };
async function ask<T>(op: string, o?: unknown): Promise<T> {
  if (here && !op.startsWith('drives') && (o === undefined || (o as any)?.in === undefined)) o = { ...(o as object), in: here };
  const r = await (await door()).call(op, o);
  if (r && r.failed) throw new Refused(r.failed);
  return r?.value as T;
}
export async function call<T = any>(op: string, o?: unknown): Promise<T> {
  if (op === 'lock' || op === 'signOut') await leave(op);
  return ask<T>(op, o);
}
/**
 * Signs out in the order that loses nothing: first what is being written is saved, then `send` takes it to the storage,
 * and only then do the files leave. What is written while sending is saved and sent too. `send` answers 'unsent' when
 * the person signs out all the same, and the safe copies then stay. False when they chose to stay.
 */
export async function signOutAfter(send: () => Promise<'sent' | 'unsent' | 'stay'>): Promise<boolean> {
  const agreed = new Set<string>(), saved: (() => Promise<void>)[] = [];
  let more = await leave('signOut', agreed), how: 'sent' | 'unsent' | 'stay';
  do { saved.push(...more); how = await send(); more = how === 'stay' ? [] : await leave('signOut', agreed); } while (more.length);
  // Staying keeps the words in the files here, so the safe copies are no longer needed either.
  if (how !== 'unsent') for (const done of saved) await done().catch(() => {});
  if (how === 'stay') return false;
  await ask('signOut');
  return true;
}
export function on<K extends keyof News>(name: K, fn: (v: News[K]) => void): void { void door().then((d) => d.on(name, fn)).catch(() => { /* a request says why, where it can be read */ }); }
