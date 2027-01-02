// The Proxmox pages on top of the real way to a server: the same requests, the same checked connection, and a pretend
// server at the other end. With PVE_APIDATA (Proxmox's own list of commands, api-viewer/apidata.js of its documentation)
// that server refuses whatever a real one would not understand.
import { existsSync, readFileSync } from 'node:fs';
import { render } from 'lit';
// @ts-ignore plain JavaScript
import { proxmoxOps } from '../../core/src/proxmox/ops.js';
// @ts-ignore plain JavaScript
import { cutSchema, flatten } from '../../core/src/proxmox/schema.js';
// @ts-ignore plain JavaScript
import { pinnedNode } from '../../core/src/platform/pinned-node.js';
// @ts-ignore plain JavaScript
import { startStandIn } from '../../core/test/proxmox/stand-in.mjs';
import { useDoor } from '../src/files/client';
import { setRerender } from '../src/load';
import { reset } from '../src/views/tools/proxmox/client';
import { forgetAll } from '../src/views/tools/ssh/client';
import { view } from '../src/views/tools/proxmox';
import { pace } from '../src/views/tools/proxmox/work';

const file = process.env.PVE_APIDATA ?? '';
export const real = existsSync(file); export const listing = real ? readFileSync(file, 'utf8') : undefined;
export const schema = listing ? flatten(cutSchema(listing)) : undefined;
export const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
export async function until<T>(f: () => T | undefined | false | null, what = String(f).slice(0, 90), ms = 6000): Promise<T> { for (const end = Date.now() + ms; Date.now() < end; await wait(8)) { const v = f(); if (v) return v; } throw new Error(`Waited for ${what}, but it never came.`); }
export async function open(o: { rights?: string; /** More that the app can be asked, such as a played shell. */ more?: Record<string, (x: any) => unknown>; say?: (f: (name: string, v: unknown) => void) => void } = {}) {
  reset(); pace.ms = 15; const s = await startStandIn({ schema, listing, slow: 15 }); let data: any = {}; const ears = new Set<(v: unknown) => void>(), named = new Map<string, Set<(v: unknown) => void>>(); o.say?.((n, v) => { for (const f of named.get(n) ?? []) f(v); });
  const p = proxmoxOps({ platform: { pinned: pinnedNode() }, now: () => Date.now(), need: () => ({ data }), change: async (f: any) => { data = f(data); }, emit: (_n: string, v: unknown) => { for (const f of ears) f(v); }, vault: () => ({}) });
  useDoor({ async call(op, x) { try { return { value: await (o.more?.[op] ?? p.ops[op])?.(x ?? {}) }; } catch (e) { const x2 = e as Error & { code?: string }; return { failed: { message: x2.message, code: x2.code } }; } }, on: (n, f) => { if (n !== 'pve') { named.set(n, (named.get(n) ?? new Set()).add(f as never)); return () => {}; } ears.add(f); return () => ears.delete(f); } });
  // Something the test before left behind may have listened at no door while this one was being made.
  reset(); forgetAll();
  let id = ''; if (o.rights) { const c = await p.ops['pve.look']({ address: `127.0.0.1:${s.port}` }), to = { host: c.host, port: c.port, pin: c.pin }, { session } = await p.ops['pve.sign']({ ...to, user: 'root@pam', password: 'correct horse' }); id = (await p.ops['pve.add']({ session, name: 'Home', rights: o.rights })).id; }
  const box = document.createElement('div'); document.body.append(box); const draw = () => { const l = location.hash.replace(/^#\/tools\/proxmox\/?/, '').split('/').filter(Boolean).map(decodeURIComponent); render(view(l), box); }; setRerender(draw); window.addEventListener('hashchange', draw);
  const go = async (...l: (string | number)[]) => { location.hash = `#/tools/proxmox${l.map((x) => `/${encodeURIComponent(String(x))}`).join('')}`; draw(); await wait(5); };
  /** Waits until nothing is asked any more. */
  const still = async () => { await until(() => !box.querySelector('[aria-busy="true"]') && !document.querySelector('[role=dialog] [aria-busy="true"]'), 'the page to be ready'); await wait(20); await until(() => !box.querySelector('[aria-busy="true"]'), 'the page to be ready'); };
  const button = (w: string | RegExp, at: ParentNode = document) => [...at.querySelectorAll<HTMLElement>('button, a, md-filled-button, md-filled-tonal-button, md-outlined-button, md-text-button, md-icon-button')].find((b) => { const t = `${[...b.childNodes].filter((n) => n.nodeType !== 8 && (n as Element).tagName !== 'MD-ICON').map((n) => n.textContent).join('')}|${b.getAttribute('aria-label') ?? ''}`.replace(/\s+/g, ' '); return typeof w === 'string' ? t.split('|').some((x) => x.trim() === w) : w.test(t); });
  const click = async (w: string | RegExp, at?: ParentNode) => { const b = await until(() => button(w, at), `the button ${w}`); b.click(); await wait(5); return b; };
  const type = async (sel: string, v: string) => { const f = await until(() => document.querySelector<HTMLInputElement>(sel), sel); f.value = v; f.dispatchEvent(new Event('input', { bubbles: true })); await wait(2); };
  return { s, id, box, go, still, click, button, type, get data() { return data; }, ops: p.ops, text: () => box.textContent!.replace(/\s+/g, ' '), sheet: () => document.querySelector<HTMLElement>('[role=dialog], [role=alertdialog]'), async close() { window.removeEventListener('hashchange', draw); setRerender(() => {}); render('', box); box.remove(); for (const d of document.querySelectorAll('.scrim')) d.parentElement?.remove(); p.stop(); reset(); useDoor(undefined); await s.close(); location.hash = ''; } };
}
