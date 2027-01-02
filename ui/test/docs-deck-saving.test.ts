// @vitest-environment node
// The words on slides between the editor and the storage: saving, versions, safe copies, conflicts, locking and a closed
// tab, each against the real storage code and through the same page as documents.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-ignore the storage is plain JavaScript
import { createStorage } from '../../core/src/storage.js';
// @ts-ignore
import { nodePlatform } from '../../core/src/platform/node.js';
import { useDoor, call } from '../src/files/client';
import { start as startState, me, open as isOpen } from '../src/files/state';
import { docPage, startDocuments } from '../src/docs/way-in';
import { closeTab, ensureTab } from '../src/tabs';
import { settings } from '../src/settings';
import { Session, type Hooks } from '../src/docs/session';
import { open as openSlides, plainText } from '../src/docs/slides';
import { emptySlides } from '../src/docs/deck/empty';

// A page of our own beside the real Node: the test page of the runner brings byte arrays and blobs of its own, which the
// storage code does not take.
await vi.hoisted(async () => {
  // @ts-ignore no types are installed for it
  const { JSDOM } = await import('jsdom'), w = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/', pretendToBeVisual: true }).window as any;
  for (const k of ['window', 'document', 'location', 'history', 'getSelection', 'Node', 'Element', 'HTMLElement', 'Event', 'InputEvent', 'KeyboardEvent', 'MouseEvent', 'CompositionEvent', 'DOMParser', 'XMLSerializer', 'AbortController', 'AbortSignal', 'MutationObserver', 'DocumentFragment', 'getComputedStyle', 'matchMedia', 'requestAnimationFrame', 'cancelAnimationFrame', 'innerWidth', 'innerHeight', 'addEventListener', 'removeEventListener', 'dispatchEvent', 'customElements']) if (w[k] !== undefined) Object.defineProperty(globalThis, k, { value: typeof w[k] === 'function' && /^[a-z]/.test(k) ? w[k].bind(w) : w[k], configurable: true, writable: true });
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
  dir = mkdtempSync(join(tmpdir(), 'ms-docs-')); fail = {}; asked = []; gate = undefined;
  // The messages keep their own place on the page from one test to the next.
  for (const c of [...document.body.children]) if (!c.classList.contains('toast-host')) c.remove();
  await boot(); useDoor(door); settings.set({ look: 'plain' } as any);
  await storage.call('create', { email: 'a@b.co', password: 'purple otters dance 41', host: { kind: 'device' } });
});
afterEach(async () => { await storage.close(); useDoor(undefined); settings.set({ openTabs: [], closedTabs: [] } as any); });

const made: Session[] = [];
afterEach(() => { for (const s of made.splice(0)) s.destroy(); });
const newFile = async (name = 'n.pptx'): Promise<string> => (await call<{ id: string }>('write', { parent: 'root', name, bytes: emptySlides() })).id;
const textOf = (bytes: Uint8Array) => { const d = openSlides(new Uint8Array(bytes), 'n.pptx'); return d.slides.flatMap((s) => [...s.items.map((i) => plainText(i.text)), s.notes]).filter(Boolean).join('|'); };
const inFile = async (id: string, version?: string) => textOf(await call<Uint8Array>('read', { id, version }));
const drafts = async () => Promise.all((await call<any[]>('draft.list')).map(async (d) => textOf((await call<any>('draft.open', { key: d.key })).bytes)));
const versions = async (id: string) => (await call<any>('item', { id })).versions;
const hooks = (o: Partial<Hooks> = {}): Hooks => ({ redraw: () => {}, moved: () => {}, ask: { text: async () => null, picture: async () => null, say: () => {} }, autosave: () => false, open: () => true, ...o });
async function session(id: string, o: Partial<Hooks> = {}): Promise<Session> { const s = new Session(id, 'a@b.co', hooks(o)); made.push(s); await s.load(); expect(s.phase, s.why?.message).toBe('ready'); document.body.append(s.sheet); return s; }
const press = (e: Element, key: string) => e.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
/** Writes at the end of the title, as a person would. */
function type(root: Element, text: string): void {
  if (!root.querySelector('.deck-words')) { const stage = root.querySelector<HTMLElement>('.deck-stage')!; stage.focus(); press(stage, 'Escape'); press(stage, 'Tab'); press(stage, 'Enter'); }
  root.querySelector('.deck-words')!.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: text, bubbles: true, cancelable: true }));
}
/** A word of an input method that has not ended. */
function composing(root: Element, text: string): { end: (t: string) => void } {
  type(root, '');
  const w = root.querySelector('.deck-words')!, line = w.querySelector('[data-p]')!, t = document.createTextNode(text);
  w.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })); line.append(t); w.dispatchEvent(new InputEvent('input', { bubbles: true }));
  return { end: (x) => { t.data = x; w.dispatchEvent(new CompositionEvent('compositionend', { data: x, bubbles: true })); } };
}

describe('saving slides', () => {
  it('makes a new version, keeps the one before, and drops the safe copy only then', async () => {
    const id = await newFile(), s = await session(id);
    type(s.sheet, 'first'); expect(s.dirty).toBe(true); expect(await s.keep()).toBe(true); expect(await drafts()).toEqual(['first']);
    expect(await s.save()).toBe(true); expect([s.dirty, await inFile(id), await versions(id), await drafts()]).toEqual([false, 'first', 2, []]);
    type(s.sheet, ' and more'); expect(await s.save()).toBe(true); expect(await inFile(id)).toBe('first and more');
  });
  it('keeps what is typed while a save is on its way', async () => {
    const id = await newFile(), s = await session(id); type(s.sheet, 'one');
    let go!: () => void; gate = new Promise((ok) => { go = ok; }); const saving = s.save(); await vi.waitFor(() => expect(asked.filter((a) => a === 'write').length).toBe(2));
    type(s.sheet, ' two'); go(); gate = undefined; await saving; expect([s.dirty, await inFile(id)]).toEqual([true, 'one']); await s.save(); expect(await inFile(id)).toBe('one two');
  });
  it('keeps the words, the safe copy and the truth when a save fails', async () => {
    const id = await newFile(), s = await session(id); type(s.sheet, 'kept'); fail.write = true; expect(await s.save()).toBe(false); expect(s.dirty).toBe(true); await s.keep(); expect(await drafts()).toEqual(['kept']);
    fail.write = false; expect(await s.save()).toBe(true); expect([await inFile(id), await drafts()]).toEqual(['kept', []]);
  });
  it('keeps both when the file was changed elsewhere, and goes on in the second one', async () => {
    const id = await newFile(), s = await session(id), other = openSlides(emptySlides(), 'n.pptx'); other.run({ type: 'text', slide: 0, id: other.slide(0).items[0].id, text: 'theirs' });
    type(s.sheet, 'mine'); await call('write', { id, bytes: other.save() }); await s.look(); expect(s.elsewhere).toBe(true);
    await s.save(); expect(s.bothKept).toBeTruthy(); expect(s.id).not.toBe(id); expect([await inFile(id), await inFile(s.id)]).toEqual(['theirs', 'mine']);
    type(s.sheet, ' too'); await s.save(); expect(await inFile(s.id)).toBe('mine too');
  });
  it('puts unsaved words back after a crash, and a word that an input method had not ended with them', async () => {
    const id = await newFile(), s = await session(id); composing(s.sheet, 'halfway'); expect(s.dirty).toBe(true); await s.keep(); s.destroy(); made.splice(0); await storage.close(); await boot(); await call('unlock', { password: 'purple otters dance 41' });
    const again = await session(id); expect(again.sheet.querySelector('.deck-draw')!.textContent).toContain('halfway'); await again.save(); expect([await inFile(id), await drafts()]).toEqual(['halfway', []]);
  });
  it('refuses a damaged file with a plain reason, and leaves it alone', async () => {
    const { id } = await call<{ id: string }>('write', { parent: 'root', name: 'bad.pptx', text: 'this is no presentation' }), s = new Session(id, 'a@b.co', hooks()); made.push(s); await s.load();
    expect([s.phase, s.why?.message]).toEqual(['failed', expect.stringMatching(/damaged|not a presentation/)]); expect(await versions(id)).toBe(1);
  });
});

/** Opens slides as their page does. */
async function page(): Promise<{ id: string; host: HTMLElement }> {
  const id = await newFile(); startState(); await vi.waitFor(() => expect(isOpen()).toBe(true)); startDocuments(); ensureTab(`doc/${id}`);
  const host = document.createElement('div'); document.body.append(host); const { render } = await import('lit'); render(docPage(id), host);
  await vi.waitFor(() => expect(host.querySelector('.deck-stage')).toBeTruthy(), { timeout: 5000 });
  return { id, host };
}
const isTab = (id: string) => settings.get().openTabs.includes(`doc/${id}`);
describe('leaving slides', () => {
  it('closing the tab saves first, also a word still being put together', async () => { const { id, host } = await page(); composing(host, 'in a hurry'); closeTab(`doc/${id}`); await vi.waitFor(() => expect(isTab(id)).toBe(false)); expect(await inFile(id)).toBe('in a hurry'); });
  it('locking saves first, with a show running', async () => {
    const { id, host } = await page(); type(host, 'before the lock'); [...host.querySelectorAll<HTMLElement>('[data-act=show], .dx-main-act button')][0].click(); expect(document.querySelector('.deck-show')).toBeTruthy();
    await call('lock'); await call('unlock', { password: 'purple otters dance 41' }); expect(await inFile(id)).toBe('before the lock');
  });
  it('locking keeps a locked safe copy when saving fails', async () => { const { host } = await page(); type(host, 'no room'); fail.write = true; await call('lock'); fail.write = false; await call('unlock', { password: 'purple otters dance 41' }); expect(await drafts()).toEqual(['no room']); });
  it('the frame gives slides their own tools and leaves out what belongs to a page', async () => {
    const { host } = await page(), text = host.textContent!; for (const t of ['Arrange', 'Design', 'Start the show', 'Slide 1 of 1', 'Notes for the speaker']) expect(text).toContain(t);
    expect(host.querySelector('.dx.own .dx-outline')).toBeNull(); expect(text).not.toContain('White paper'); expect([...host.querySelectorAll('h1')].map((h) => h.textContent)).toEqual(['n']);
  });
});
