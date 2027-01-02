// @vitest-environment node
// A sheet on its way to the storage and back, against the real storage code: what is typed is never lost.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-ignore the storage is plain JavaScript
import { createStorage } from '../../core/src/storage.js';
// @ts-ignore
import { nodePlatform } from '../../core/src/platform/node.js';
import { useDoor, call } from '../src/files/client';
import { Session, Hooks } from '../src/docs/session';
import { emptyWorkbook } from '../src/docs/sheet-engine';
import { keyOf, open as openBook } from '../src/docs/sheets';

// A page of our own beside the real Node: the test page of the runner brings byte arrays and blobs of its own, which the
// storage code does not take.
await vi.hoisted(async () => {
  // @ts-ignore no types are installed for it
  const { JSDOM } = await import('jsdom'), w = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/', pretendToBeVisual: true }).window as any;
  for (const k of ['window', 'document', 'location', 'history', 'getSelection', 'Node', 'Element', 'HTMLElement', 'Event', 'InputEvent', 'KeyboardEvent', 'MutationObserver', 'DocumentFragment', 'getComputedStyle', 'matchMedia', 'requestAnimationFrame', 'cancelAnimationFrame', 'addEventListener', 'removeEventListener', 'dispatchEvent', 'customElements']) if (w[k] !== undefined) Object.defineProperty(globalThis, k, { value: typeof w[k] === 'function' && /^[a-z]/.test(k) ? w[k].bind(w) : w[k], configurable: true, writable: true });
});

const secret = { put: async (t: string) => Buffer.from(t).toString('base64'), get: async (t: string) => Buffer.from(t, 'base64').toString() };
let storage: any, dir: string, fail: Record<string, boolean>, asked: string[], gate: Promise<void> | undefined;
const boot = async () => { storage = await createStorage(nodePlatform({ dir, secret, name: 'Test' }), { cost: { ops: 2, mem: 64 << 20 }, emit: () => {} }); };
const door = {
  call: async (op: string, o?: any) => {
    asked.push(op);
    try { if (fail[op]) throw new Error('No room left.'); if (op === 'write' && gate) await gate; return { value: await storage.call(op, o) }; }
    catch (e) { return { failed: { message: (e as Error).message } }; }
  },
  on: () => () => {},
};
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ms-docs-')); fail = {}; asked = []; gate = undefined; document.body.replaceChildren();
  await boot(); useDoor(door);
  await storage.call('create', { email: 'a@b.co', password: 'purple otters dance 41', host: { kind: 'device' } });
});
afterEach(async () => { for (const s of made.splice(0)) s.destroy(); await storage.close(); useDoor(undefined); });

const made: Session[] = [], moved: [string, string][] = [];
const hooks = (o: Partial<Hooks> = {}): Hooks => ({ redraw: () => {}, moved: (a, b) => { moved.push([a, b]); }, ask: { text: async () => null, picture: async () => null, say: () => {} }, autosave: () => false, open: () => true, ...o });
const newFile = async (name = 'n.xlsx', bytes = emptyWorkbook()): Promise<string> => (await call<{ id: string }>('write', { parent: 'root', name, bytes })).id;
async function session(id: string, o: Partial<Hooks> = {}): Promise<Session> {
  const s = new Session(id, 'a@b.co', hooks(o)); made.push(s); await s.load(); expect(s.phase, s.why?.message).toBe('ready'); document.body.append(s.sheet); return s;
}
const pen = (s: Session) => s.sheet.querySelector<HTMLTextAreaElement>('.sx-pen')!;
/** Types in the chosen cell; only Enter ends it. */
function type(s: Session, text: string, enter = true): void {
  const p = pen(s); p.focus(); p.value += text; p.setSelectionRange(p.value.length, p.value.length); p.dispatchEvent(new InputEvent('input', { bubbles: true }));
  if (enter) p.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
}
const first = (bytes: Uint8Array, name = 'n.xlsx') => [0, 1].map((r) => openBook(new Uint8Array(bytes), name).sheets[0].cells.get(keyOf(r, 0))?.v ?? null);
const inFile = async (id: string, name?: string) => first(await call<Uint8Array>('read', { id }), name);
const drafts = async () => call<any[]>('draft.list');
const draft = async () => first((await call<any>('draft.open', { key: (await drafts())[0].key })).bytes);

describe('a sheet in the storage', () => {
  it('is saved as a new version, and the safe copy goes only then', async () => {
    const id = await newFile(), s = await session(id);
    expect(s.dirty).toBe(false);
    type(s, '5'); type(s, '=A1*2'); expect(s.dirty).toBe(true);
    await s.keep(); expect(await draft()).toEqual([5, 10]);
    expect(await s.save()).toBe(true);
    expect([s.dirty, await inFile(id), (await call<any>('item', { id })).versions, await drafts()]).toEqual([false, [5, 10], 2, []]);
  });
  it('has the words of a cell that is still being typed in its safe copy, and brings them back after a crash', async () => {
    const id = await newFile(), s = await session(id);
    type(s, 'half a wo', false); expect(s.dirty).toBe(true); await s.keep(); s.destroy(); made.pop();
    const again = await session(id);
    expect([again.dirty, !!again.recovered]).toEqual([true, true]);
    await again.save(); expect(await inFile(id)).toEqual(['half a wo', null]);
  });
  it('goes on being typed in while it is saved', async () => {
    const id = await newFile(), s = await session(id);
    type(s, 'one', false); expect(await s.save()).toBe(true); expect(await inFile(id)).toEqual(['one', null]);
    expect(pen(s).value).toBe('one'); type(s, ' two'); expect(s.dirty).toBe(true);
    await s.save(); expect(await inFile(id)).toEqual(['one two', null]);
  });
  it('is kept twice when it was changed elsewhere, and keeps what could not be saved', async () => {
    const id = await newFile(), s = await session(id);
    type(s, 'mine'); await call('write', { id, text: 'theirs' }); await s.look(); await s.save();
    expect([s.id === id, s.name, await inFile(s.id)]).toEqual([false, 'n (my changes).xlsx', ['mine', null]]);
    type(s, 'more'); fail.write = true; expect(await s.save()).toBe(false);
    expect([s.saveError, await draft()]).toEqual(['No room left.', ['mine', 'more']]);
    fail.write = false; expect(await s.save()).toBe(true); expect(await inFile(s.id)).toEqual(['mine', 'more']);
  });
  it('saves a csv in the same way', async () => {
    const id = await newFile('n.csv', new TextEncoder().encode('1,2\n')), s = await session(id);
    type(s, '8'); await s.save(); expect(new TextDecoder().decode(await call('read', { id })).replace(/\r/g, '')).toBe('8,2\n');
  });
});
