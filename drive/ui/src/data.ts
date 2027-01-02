// What the drive says about itself, asked again when it says that something changed.
import { redraw } from '../../../ui/src/load';
import { redrawModals } from '../../../ui/src/modal';
import { toast } from '../../../ui/src/ui';
import { own } from './own';
import type { Vpn } from '../../../ui/src/files/client';
import { on, storage } from './door';

export type SendState = 'waiting' | 'going' | 'later' | 'paused' | 'part' | 'limit';
export interface Upload { path: string; size: number; state: SendState; got: number; upTo: number | null; first: boolean; since: number; backup?: string }
export interface Now {
  app?: { version: string; portable: boolean; menu: boolean; where?: '' | 'first' | 'more' | 'menu'; newer?: boolean };
  scanning?: boolean; scanned?: number; pendingParts?: number; combining?: boolean;
  signedIn: boolean; locked: boolean; email?: string; root?: string; looked: number; device: { id: string; name: string }; settings: any; sync: { state: string; at: number; done: number; total: number; errors: { place?: string; message: string }[]; holes: number };
  paused: { why: string; until: number } | null; questions: { id: string; kind: 'two' | 'vanished'; more: any }[]; issues: { path: string; message: string }[]; bringing: { left: number; total: number; bytes: number; name: string } | null; lately: { what: string; path: string; id: string; at: number }[]; work: any[];
  /** The drives of the account that are in use, and the one this is about. */
  drive?: string; drives?: { id: string; name: string; color: string; icon: string; first?: boolean; folder?: string; files?: number; waiting: number; busy?: boolean; trouble?: number; places?: any[] }[];
  vpn?: Vpn | null; facts: { battery?: boolean; metered?: boolean; encrypted?: 'yes' | 'no' | 'unknown'; drive?: string; free?: number; total?: number }; uploads?: Upload[]; limit?: { on: boolean; bytes: number; used: number; then: string; since: number };
  backups?: { name: string; path: string; on: boolean; at?: number; waiting?: number; trouble?: string; files?: number }[]; safety?: { files: number; safe: number; bytes: number; onlyHere: number; onlyHereBytes: number; only: { path: string; size: number; state: string; got?: number; backup?: boolean; id?: string }[]; online: boolean; account: 'device' | 'host' };
}
let now: Now | undefined, asking = false, again = false, listeners: (() => void)[] = [];
let unavailable = false;
export const driveUnavailable = () => unavailable;
export const drive = (): Now | undefined => {
  if (!now && !asking && !unavailable) void look();
  return now;
};
export const watch = (f: () => void): void => { listeners.push(f); };
export async function look(): Promise<void> {
  if (asking) { again = true; return; }
  asking = true;
  try {
    const r = await storage('drive.now');
    now = r?.value;
    unavailable = !now;
  } catch {
    // A redraw must not immediately submit another request after a failed read.
    now = undefined;
    unavailable = true;
  } finally {
    asking = false;
  }
  for (const f of listeners) f();
  if (again) { again = false; setTimeout(() => void look(), 250); }
}
export async function act(op: string, o?: any, done?: string): Promise<any> { const r = await storage(op, o); if (r?.failed) { toast(own(r.failed.message), { tone: 'error' }); return undefined; } if (done) toast(done); void look(); return r?.value ?? {}; }
let timer: ReturnType<typeof setTimeout> | undefined; const soon = () => { timer ??= setTimeout(() => { timer = undefined; void look(); }, 150); };
on('drive', soon); on('state', soon); on('files', soon); on('work', soon); setInterval(soon, 15_000);
// A scan can examine many entries before producing its first file event.
setInterval(() => { if (!asking && (now?.scanning || now?.combining || now?.sync?.state === 'working')) soon(); }, 1000);
export const paint = (): void => { redraw(); redrawModals(); };
