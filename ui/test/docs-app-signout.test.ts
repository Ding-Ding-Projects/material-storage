// @vitest-environment node
// Signing out of an account with a host: what was typed must have left this computer before the files do.
import { mkdtempSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-ignore the storage is plain JavaScript
import { createStorage } from '../../core/src/storage.js';
// @ts-ignore
import { nodePlatform } from '../../core/src/platform/node.js';
// @ts-ignore
import { createHost } from '../../host/src/server.js';
import { useDoor, call } from '../src/files/client';
import { start as startState, open as isOpen } from '../src/files/state';
import { signOut } from '../src/files/auth';
import { settings } from '../src/settings';
import { open as openDoc, plainText, Paragraph } from '../src/docs/text';
import { emptyDocument } from '../src/docs/empty';

await vi.hoisted(async () => {
  // @ts-ignore no types are installed for it
  const { JSDOM } = await import('jsdom'), w = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/', pretendToBeVisual: true }).window as any;
  for (const k of ['window', 'document', 'location', 'history', 'getSelection', 'Node', 'Element', 'HTMLElement', 'Event', 'InputEvent', 'KeyboardEvent', 'MutationObserver', 'DocumentFragment', 'getComputedStyle', 'matchMedia', 'requestAnimationFrame', 'cancelAnimationFrame', 'innerWidth', 'innerHeight', 'addEventListener', 'removeEventListener', 'dispatchEvent', 'customElements', 'localStorage']) if (w[k] !== undefined) Object.defineProperty(globalThis, k, { value: typeof w[k] === 'function' && /^[a-z]/.test(k) ? w[k].bind(w) : w[k], configurable: true, writable: true });
});
import { docPage, startDocuments } from '../src/docs/way-in';
import { ensureTab } from '../src/tabs';
import { render } from 'lit';

const PW = 'purple otters dance 41';
const secret = { put: async (t: string) => Buffer.from(t).toString('base64'), get: async (t: string) => Buffer.from(t, 'base64').toString() };
let storage: any, h: any, host: any, failSync = false, asked: string[] = [];
/** Holds back what is sent to the host, as a slow line would. */
let slow: Promise<void> | undefined, waiting = 0;
/** The tests have no network; this reaches the host started here and nothing else. */
const local = (url: string, o: any = {}) => new Promise<Response>((ok, bad) => {
  const u = new URL(url);
  if (u.hostname !== '127.0.0.1') return bad(new TypeError('Tests have no network.'));
  const go = () => { const r = request(u, { method: o.method ?? 'GET', headers: Object.fromEntries(new Headers(o.headers)), signal: o.signal }, (res) => {
    const parts: Buffer[] = [];
    res.on('data', (d) => parts.push(d)); res.on('error', bad);
    res.on('end', () => ok(new Response([204, 205, 304].includes(res.statusCode!) ? null : Buffer.concat(parts), { status: res.statusCode, headers: res.headers as any })));
  });
  r.on('error', bad); r.end(o.body); };
  if (slow && o.method && o.method !== 'GET') { waiting++; void slow.then(go); } else go();
});
const door = {
  call: async (op: string, o?: any) => {
    asked.push(op);
    try { if (op === 'sync' && failSync) throw new Error('No connection.'); return { value: await storage.call(op, o) }; }
    catch (e) { return { failed: { message: (e as Error).message } }; }
  },
  on: () => () => {},
};
beforeEach(async () => {
  settings.set({ look: 'plain' } as any); failSync = false; document.body.replaceChildren(); localStorage.setItem('material-storage.docs.autosave.v1', 'off');
  h = await createHost({ dir: mkdtempSync(join(tmpdir(), 'ms-docs-host-')) });
  const { port } = await h.listen(0, '127.0.0.1'); host = { kind: 'own', base: `http://127.0.0.1:${port}` };
  storage = await createStorage({ ...nodePlatform({ dir: mkdtempSync(join(tmpdir(), 'ms-docs-')), secret, name: 'Test' }), fetch: local }, { cost: { ops: 2, mem: 64 << 20 }, emit: () => {} });
  useDoor(door);
  await storage.call('create', { email: 'a@b.co', password: PW, host });
});
afterEach(async () => { await storage.close(); useDoor(undefined); await h.close?.(); settings.set({ openTabs: [], closedTabs: [] } as any); });

const textOf = (bytes: Uint8Array) => openDoc(new Uint8Array(bytes), 'n.docx').blocks.filter((b): b is Paragraph => b.type === 'paragraph').map(plainText).join('\n');
const button = (label: string) => [...document.querySelectorAll<HTMLElement>('button, md-filled-button, md-text-button')].find((b) => b.textContent!.trim() === label);
const drafts = async () => (await storage.call('draft.list')).length;
async function written(text: string): Promise<string> {
  const { id } = await call<{ id: string }>('write', { parent: 'root', name: 'n.docx', bytes: emptyDocument() });
  await call('sync');
  startState(); await vi.waitFor(() => expect(isOpen()).toBe(true));
  startDocuments(); ensureTab(`doc/${id}`);
  const el = document.createElement('div'); document.body.append(el); render(docPage(id), el);
  await vi.waitFor(() => expect(el.querySelector('.doc-text')).toBeTruthy(), { timeout: 8000 });
  const page = el.querySelector<HTMLElement>('.doc-text')!, p = page.querySelector('p')!;
  getSelection()!.removeAllRanges(); getSelection()!.setBaseAndExtent(p, 0, p, 0);
  page.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: text, bubbles: true, cancelable: true }));
  asked = [];
  return id;
}
async function comeBack(id: string): Promise<string> {
  await storage.call('signIn', { email: 'a@b.co', password: PW, host }); await storage.call('sync');
  return textOf(await storage.call('read', { id }));
}
async function sayYes(label: string) { await vi.waitFor(() => expect(button(label)).toBeTruthy(), { timeout: 8000 }); button(label)!.click(); }

describe('what a sync answers for', () => {
  it('includes what was saved while an earlier run was going', async () => {
    const write = (name: string, text: string) => storage.call('write', { parent: 'root', name, bytes: new TextEncoder().encode(text) });
    await write('first.txt', 'first');
    let open!: () => void; slow = new Promise<void>((ok) => { open = ok; }); waiting = 0;
    const earlier = storage.call('sync');
    await vi.waitFor(() => expect(waiting).toBeGreaterThan(0));
    const { id } = await write('second.txt', 'saved during the run');
    const after = storage.call('sync');
    slow = undefined; open(); await earlier; await after;
    // Another computer sees only what reached the host.
    const other = await createStorage({ ...nodePlatform({ dir: mkdtempSync(join(tmpdir(), 'ms-docs-b-')), secret, name: 'Other' }), fetch: local }, { cost: { ops: 2, mem: 64 << 20 }, emit: () => {} });
    await other.call('signIn', { email: 'a@b.co', password: PW, host }); await other.call('sync');
    expect(new TextDecoder().decode(await other.call('read', { id }))).toBe('saved during the run');
    await other.close();
  }, 60_000);
});

describe('signing out with words that are not saved', () => {
  it('saves them before they are sent, so they are at the host', async () => {
    const id = await written('typed just before signing out');
    const out = signOut(); await sayYes('Sign out'); await out;
    expect(asked.indexOf('write')).toBeLessThan(asked.indexOf('sync'));
    expect((await storage.call('state')).signedIn).toBe(false);
    expect([await comeBack(id), await drafts()]).toEqual(['typed just before signing out', 0]);
  }, 60_000);

  it('keeps the safe copy when they could not be sent and the person signs out anyway', async () => {
    const id = await written('never left this computer'); failSync = true;
    const out = signOut(); await sayYes('Sign out');
    await vi.waitFor(() => expect(document.body.textContent).toContain('Not everything was sent'), { timeout: 8000 });
    await sayYes('Sign out'); await out;
    failSync = false;
    await comeBack(id);
    const [d] = await storage.call('draft.list'); expect(d.id).toBe(id);
    expect(textOf((await storage.call('draft.open', { key: d.key })).bytes)).toBe('never left this computer');
  }, 60_000);

  it('stays signed in when the person says so, with the words in the file', async () => {
    const id = await written('stayed'); failSync = true;
    const out = signOut(); await sayYes('Sign out'); await sayYes('Stay'); await out;
    expect((await storage.call('state')).signedIn).toBe(true);
    expect([textOf(await storage.call('read', { id })), await drafts()]).toEqual(['stayed', 0]);
  }, 60_000);
});
