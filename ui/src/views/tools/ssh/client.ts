// The page's side of SSH. The part that keeps the files keeps the keys and passwords too and talks to the servers; here
// is what is known about them, and what a server asks the person on the way in.
import { call, on, Refused } from '../../../files/client';
import { deafGone, hearGone, onGone } from '../gone';
import { redraw } from '../../../load';
import { redrawModals } from '../../../modal';
import { keepNames } from '../../../vocab';

export interface Host { id: string; name: string; host: string; port: number; user: string; keys?: string[]; agent?: boolean; forwardAgent?: boolean | 'ask'; jump?: string; old?: boolean; keepalive?: number; start?: string; x11?: boolean; proxy?: { kind: 'socks' | 'http'; host: string; port: number; user?: string }; proxySecret?: boolean; env?: string[]; group?: string; note?: string; added: number; secret?: boolean; open?: boolean; again?: boolean; record?: boolean; /** Made by the Proxmox pages for this server. */ pve?: { s: string; node: string } }
export interface Key { id: string; name: string; type: string; bits?: number; print: string; public: string; added: number; locked?: boolean; kept?: boolean; certificate?: string }
export interface Known { host: string; port: number; type: string; key: string; print: string; added: number; authority?: boolean }
export interface Door { id: string; name?: string; host: string; kind: 'here' | 'there' | 'socks' | 'socks-there'; from: { host?: string; port: number; path?: string }; to: { host?: string; port: number; path?: string }; auto?: boolean; state: string; port?: number; uses?: number; now?: number; why?: string }
export interface Snippet { id: string; name: string; text: string; note?: string }
export interface Up { host: string; server: string; kex: string; cipher: string; delay?: number }
export interface All { can: boolean; doorsHere: boolean; agentHere: boolean; windowsHere?: boolean; hosts: Host[]; keys: Key[]; known: Known[]; doors: Door[]; snippets: Snippet[]; up: Up[] }
export interface Ran { code: number; signal?: string; why?: string; cut?: boolean; out: string; err: string }
export interface Question { ask: number; job?: string; kind: 'new' | 'changed' | 'password' | 'questions' | 'passphrase' | 'use-key'; host?: string; port?: number; name?: string; user?: string; type?: string; print?: string; was?: string; since?: number; round?: number; key?: string; title?: string; about?: string; questions?: { text: string; shown: boolean }[]; certificate?: { by: string; true?: boolean; names?: string[] } }

export const ssh: { all?: All; error?: Error; busy: boolean; at: number } = { busy: false, at: 0 };
export const drawn = (): void => { redraw(); redrawModals(); };
let letting: Promise<boolean> | undefined, letter: ((to: { host: string; port: number; owner: boolean }) => Promise<boolean>) | undefined;
/** How a person is asked whether their own host may reach a server. */
export const onBlocked = (f: typeof letter): void => { letter = f; };
/** In the web version a host of one's own carries the lines. Its owner lets it reach a new server with one press, and what was asked for goes on. */
export const tell = async <T = any>(op: string, o?: unknown): Promise<T> => {
  listen(); try { return await call<T>(`ssh.${op}`, o); } catch (e) {
    if ((e as Refused)?.code !== 'ssh-blocked' || !letter) throw e;
    const yes = await (letting ??= (async () => { const to = await call<{ host: string; port: number; owner: boolean }>('ssh.blocked'); if (!await letter!(to)) return false; await call('ssh.allow', to); return true; })().finally(() => { letting = undefined; })); if (!yes) throw e;
    return tell<T>(op, o);
  }
};
let turn = 0;
export async function fresh(): Promise<All | undefined> { const mine = turn; ssh.busy = true; try { const all = await tell<All>('list'); /* Somebody signed out meanwhile. */ if (mine !== turn) return undefined; ssh.all = all; ssh.error = undefined; keepNames(ssh.all.hosts.flatMap((h) => [h.name, h.host, h.user, h.group ?? '']).concat(ssh.all.keys.map((k) => k.name), ssh.all.snippets.map((x) => x.name)).filter(Boolean)); } catch (e) { if (mine !== turn) return undefined; ssh.error = e as Error; } ssh.busy = false; ssh.at = Date.now(); drawn(); return ssh.all; }
/** Asks for the list once, and hands out what is known. */
export function known(): All | undefined { if (!ssh.at && !ssh.busy) { ssh.busy = true; void Promise.resolve().then(fresh); } return ssh.all; }
/** A phone puts an app to sleep once it is left, and its lines with it. */
export const onPhone = (): boolean => !!(globalThis as any).Capacitor?.isNativePlatform?.();
export const hostOf = (id: string): Host | undefined => ssh.all?.hosts.find((h) => h.id === id);
export const codeOf = (e: unknown): string => (e as Refused)?.code ?? '';

// ---- News from the servers ----
type Ear = (v: any) => void;
const ears = new Set<Ear>(); let heard = false, woken = false, asker: ((q: Question) => Promise<unknown>) | undefined, line: Promise<unknown> = Promise.resolve(), later: ReturnType<typeof setTimeout> | undefined;
/** A password typed on a page of ours a moment ago, for the one sign-in it was typed for. Never saved. */
export const ready = new Map<string, string>();
const quick = (q: Question): unknown => { const p = q.job ? ready.get(q.job) : undefined; if (p === undefined || (q.round ?? 1) > 1) return undefined; return q.kind === 'password' ? { value: p, keep: false } : q.kind === 'questions' && q.questions?.length === 1 && !q.questions[0].shown && /password/i.test(q.questions[0].text) ? [p] : undefined; };
/** What is shown when a server asks something. One question at a time. */
export const onQuestion = (f: (q: Question) => Promise<unknown>): void => { asker = f; };
export const hear = (f: Ear): (() => void) => { listen(); ears.add(f); return () => ears.delete(f); };
function listen(): void {
  hearGone(); if (heard) return; heard = true; if (!woken) { woken = true; document.addEventListener('visibilitychange', () => { if (!document.hidden && heard && ssh.all?.up.length) void call('ssh.awake').catch(() => {}); }); }
  on('ssh' as never, (v: any) => {
    if (v.ask) { line = line.then(async () => { const value = quick(v as Question) ?? await asker?.(v as Question); await call('ssh.answer', { ask: v.ask, value }); }).catch(() => {}); return; }
    for (const f of [...ears]) f(v); if (v.up || v.gone || v.door) { clearTimeout(later); later = setTimeout(() => void fresh(), 80); }
  });
}
const clear = (): void => { clearTimeout(later); turn++; ready.clear(); Object.assign(ssh, { all: undefined, error: undefined, busy: false, at: 0 }); line = Promise.resolve(); };
onGone(clear);
/** For tests. */
export const forgetAll = (): void => { clear(); deafGone(); heard = false; ears.clear(); };
