// @vitest-environment node
// Every way the words of a document could be lost between the editor and the storage, each against the real storage code.
import '../../core/test/locks.mjs';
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
import { open as openDoc, plainText, Paragraph } from '../src/docs/text';
import { emptyDocument } from '../src/docs/empty';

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
const newFile = async (name = 'n.docx'): Promise<string> => (await call<{ id: string }>('write', { parent: 'root', name, bytes: emptyDocument() })).id;
async function session(id: string, o: Partial<Hooks> = {}): Promise<Session> {
  const s = new Session(id, 'a@b.co', hooks(o)); made.push(s); await s.load(); expect(s.phase, s.why?.message).toBe('ready'); document.body.append(s.sheet); return s;
}
const page = (s: Session) => s.sheet.querySelector<HTMLElement>('.doc-text')!;
/** Types at the end of the first paragraph, as a person would. */
function type(s: Session, text: string): void {
  const p = page(s).querySelector('p, h1')!, span = p.querySelector('span[data-i]:last-of-type')?.firstChild, at = span ? [span, span.textContent!.length] as const : [p, 0] as const;
  getSelection()!.removeAllRanges(); getSelection()!.setBaseAndExtent(at[0], at[1], at[0], at[1]);
  page(s).dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: text, bubbles: true, cancelable: true }));
}
const textOf = (bytes: Uint8Array) => openDoc(new Uint8Array(bytes), 'n.docx').blocks.filter((b): b is Paragraph => b.type === 'paragraph').map(plainText).join('\n');
const inFile = async (id: string, version?: string) => textOf(await call<Uint8Array>('read', { id, version }));
const drafts = async () => call<any[]>('draft.list');
const draftText = async () => Promise.all((await drafts()).map(async (d) => textOf((await call<any>('draft.open', { key: d.key })).bytes)));
const versions = async (id: string) => (await call<any>('item', { id })).versions;

describe('a second window that was open already', () => {
  it('opens what the first one has saved, and a save there stays in the same file', async () => {
    const id = await newFile(), shared = nodePlatform({ dir, secret, name: 'Test' });
    const turns = { ...shared, parts: async (v: string) => Object.assign(await shared.parts(v), { alone: (f: () => unknown) => f() }) };
    const second = await createStorage(turns, { cost: { ops: 2, mem: 64 << 20 }, emit: () => {} });
    await vi.waitFor(async () => expect((await second.call('everything')).items).toHaveLength(1));
    const one = await session(id); type(one, 'from the first window'); expect(await one.save()).toBe(true);
    useDoor({ ...door, call: async (op: string, o?: any) => { try { return { value: await second.call(op, o) }; } catch (e) { return { failed: { message: (e as Error).message } }; } } });
    const two = await session(id);
    expect(page(two).textContent).toContain('from the first window');
    type(two, ', and more'); expect(await two.save()).toBe(true);
    expect([two.id, two.bothKept, await inFile(id)]).toEqual([id, undefined, 'from the first window, and more']);
    await second.close();
  });
});

describe('saving', () => {
  it('makes a new version, keeps the one before, and drops the safe copy only then', async () => {
    const id = await newFile(), s = await session(id);
    type(s, 'first words'); expect(s.dirty).toBe(true); expect(s.exposed).toBe(true);
    expect(await s.keep()).toBe(true); expect(await draftText()).toEqual(['first words']); expect(s.exposed).toBe(false);
    expect(await s.save()).toBe(true);
    expect([s.dirty, await inFile(id), await versions(id), await drafts()]).toEqual([false, 'first words', 2, []]);
    expect(await s.save()).toBe(true); expect(await versions(id)).toBe(2);
  });

  it('writes the safe copy by itself while a person types, and saves after a pause when asked to', async () => {
    const id = await newFile(), s = await session(id, { autosave: () => true });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try { type(s, 'unattended'); await vi.advanceTimersByTimeAsync(1100); await vi.waitFor(() => expect(s.exposed).toBe(false)); await vi.advanceTimersByTimeAsync(15_000); } finally { vi.useRealTimers(); }
    await vi.waitFor(() => expect(s.dirty).toBe(false));
    expect(await inFile(id)).toBe('unattended');
  });

  it('keeps words typed while a save is on its way', async () => {
    const id = await newFile(), s = await session(id);
    type(s, 'one'); let go!: () => void; gate = new Promise((ok) => { go = ok; });
    const saving = s.save(); await vi.waitFor(() => expect(asked.filter((a) => a === 'write').length).toBe(2));
    type(s, ' two'); go(); gate = undefined; await saving;
    expect([s.dirty, await inFile(id)]).toEqual([true, 'one']);
    await s.keep(); expect(await draftText()).toEqual(['one two']);
    await s.save(); expect([s.dirty, await inFile(id), await drafts()]).toEqual([false, 'one two', []]);
  });

  it('keeps both when the file was changed elsewhere, and goes on in the second one', async () => {
    moved.length = 0;
    const id = await newFile(), s = await session(id);
    type(s, 'mine');
    await call('write', { id, text: 'theirs' });
    await s.look(); expect(s.elsewhere).toBe(true);
    await s.save();
    expect(s.id).not.toBe(id); expect(moved).toEqual([[id, s.id]]); expect(s.bothKept).toEqual({ name: 'n.docx', id }); expect(s.name).toBe('n (my changes).docx');
    expect(new TextDecoder().decode(await call('read', { id }))).toBe('theirs'); expect(await inFile(s.id)).toBe('mine');
    type(s, ' and more'); await s.save(); expect(await inFile(s.id)).toBe('mine and more'); expect(await versions(id)).toBe(2);
  });

  it('keeps the words in a second file when the file was binned meanwhile', async () => {
    const id = await newFile(), s = await session(id);
    type(s, 'mine'); await call('trash', { ids: [id] }); await s.save();
    expect(s.id).not.toBe(id); expect(await inFile(s.id)).toBe('mine'); expect((await call<any>('item', { id: s.id })).trash).toBe(false);
  });

  it('says when it could not save, keeps the safe copy, and saves when it can', async () => {
    const id = await newFile(), s = await session(id);
    type(s, 'stubborn'); fail.write = true;
    expect(await s.save()).toBe(false);
    expect([s.dirty, s.saveError, s.exposed, await draftText()]).toEqual([true, 'No room left.', false, ['stubborn']]);
    fail.write = false; expect(await s.save()).toBe(true);
    expect([s.saveError, await inFile(id), await drafts()]).toEqual(['', 'stubborn', []]);
  });

  it('says when no safe copy could be written', async () => {
    const s = await session(await newFile());
    type(s, 'x'); fail['draft.keep'] = true;
    expect(await s.keep()).toBe(false); expect([s.keepError, s.exposed]).toEqual(['No room left.', true]);
    expect(await s.save()).toBe(true);
  });

  it('writes nothing while the files are locked or belong to another account', async () => {
    let mine = true;
    const id = await newFile(), s = await session(id, { open: () => mine });
    type(s, 'held'); mine = false; asked = [];
    expect([await s.keep(), await s.save()]).toEqual([false, false]);
    expect(asked).toEqual([]); expect(s.dirty).toBe(true);
    mine = true; expect(await s.save()).toBe(true); expect(await inFile(id)).toBe('held');
  });
});

describe('after a crash or a closed tab', () => {
  it('ends the old safe copy once its words are safe, also when there was no room for a new one at first', async () => {
    const reopened = async () => {
      const id = await newFile(), a = await session(id);
      type(a, 'survivor'); await a.keep(); a.destroy();
      fail['draft.keep'] = true;
      const b = await session(id);
      expect([b.dirty, page(b).textContent, await draftText()]).toEqual([true, 'survivor', ['survivor']]);
      fail['draft.keep'] = false;
      return b;
    };
    const kept = await reopened();
    type(kept, ' more'); expect(await kept.keep()).toBe(true);
    expect(await draftText()).toEqual(['survivor more']);
    expect(await kept.save()).toBe(true); expect(await drafts()).toEqual([]);
    const saved = await reopened();
    expect(await saved.save()).toBe(true); expect(await drafts()).toEqual([]);
  });

  it('puts the unsaved words back, and saving them ends the safe copy', async () => {
    const id = await newFile(), a = await session(id);
    type(a, 'survivor'); await a.keep(); a.destroy();
    await storage.close(); await boot();
    if ((await storage.call('state')).locked) await storage.call('unlock', { password: 'purple otters dance 41' });
    const b = await session(id);
    expect([b.dirty, b.recovered?.older, page(b).textContent, (await drafts()).length]).toEqual([true, false, 'survivor', 1]);
    await b.save(); expect([await inFile(id), await drafts()]).toEqual(['survivor', []]);
  });

  it('keeps both when the file changed since the copy was made', async () => {
    const id = await newFile(), a = await session(id);
    type(a, 'old but mine'); await a.keep(); a.destroy();
    await call('write', { id, text: 'newer' });
    const b = await session(id); expect(b.recovered?.older).toBe(true);
    await b.save(); expect(b.id).not.toBe(id); expect(await inFile(b.id)).toBe('old but mine');
    expect(new TextDecoder().decode(await call('read', { id }))).toBe('newer');
  });

  it('opens the copy even when the file is gone', async () => {
    const id = await newFile(), a = await session(id);
    type(a, 'orphan'); await a.keep(); a.destroy();
    await call('forget', { ids: [id] });
    const b = await session(id); expect(page(b).textContent).toBe('orphan');
    await b.save(); expect(await inFile(b.id)).toBe('orphan');
  });

  it('forgets a copy that says what the file already says', async () => {
    const id = await newFile();
    await call('draft.keep', { key: 'k', id, parent: 'root', name: 'n.docx', base: 'x', bytes: await call('read', { id }) });
    const s = await session(id); expect([s.dirty, await drafts()]).toEqual([false, []]);
  });

  /** Another window of the same browser: its own program, with the same storage and the same locks. */
  async function window2(): Promise<typeof Session> {
    vi.resetModules(); (await import('../src/files/client')).useDoor(door);
    return (await import('../src/docs/session')).Session;
  }
  it.each(['locks', 'no locks, over plain http'])('leaves the copy of a document that is open in another window alone: %s', async (how) => {
    if (how !== 'locks') vi.stubGlobal('navigator', {});
    try {
      const id = await newFile(), Other = await window2(), b = new Other(id, 'a@b.co', hooks());
      await b.load(); document.body.append(b.sheet); type(b as unknown as Session, 'still writing'); await b.keep();
      const a = await session(id);
      expect([page(a).textContent, a.recovered]).toEqual(['', undefined]);
      type(a, 'mine'); await a.keep(); await a.discard();
      expect([b.exposed, await draftText()]).toEqual([false, ['still writing']]); a.destroy();
      // Its window goes without a word, and then the words are for the next one.
      b.destroy();
      if (how === 'locks') await vi.waitFor(async () => expect((await navigator.locks.query()).held!.filter((l) => l.name!.includes('copy'))).toEqual([]));
      const c = await session(id); expect(page(c).textContent).toBe('still writing');
      await c.discard(); expect(await drafts()).toEqual([]);
    } finally { vi.unstubAllGlobals(); }
  });

  it('drops unsaved words only when told to', async () => {
    const id = await newFile(), s = await session(id);
    type(s, 'unwanted'); await s.keep(); await s.reload(); expect(page(s).textContent).toBe('unwanted');
    await s.discard(); expect([s.dirty, page(s).textContent, await drafts()]).toEqual([false, '', []]);
  });
});

describe('versions', () => {
  it('saves what is being written before showing or bringing back an earlier one, and can undo that', async () => {
    const id = await newFile(), s = await session(id);
    type(s, 'one'); await s.save(); type(s, ' two');
    const list = await s.versions(); await s.show(list[list.length - 1]);
    expect([s.dirty, await inFile(id)]).toEqual([false, 'one two']);
    const one = (await s.versions())[1];
    expect(await s.bringBack(one.id)).toBe(true); expect(page(s).textContent).toBe('one');
    expect(await s.bringBack(s.broughtBack!)).toBe(true); expect(page(s).textContent).toBe('one two');
  });

  it('shows, copies and brings back a version of the first file after the words went to a second one', async () => {
    const id = await newFile(), s = await session(id);
    type(s, 'one'); await s.save(); const [, oldest] = await s.versions(), one = (await s.versions())[0];
    await call('write', { id, bytes: emptyDocument() });
    type(s, ' and mine'); await s.show(one);
    expect([s.id === id, s.peek?.sheet.textContent, await inFile(s.id)]).toEqual([false, 'one', 'one and mine']);
    expect(await inFile(await s.copyVersion(one, 'copy.docx'))).toBe('one');
    expect(await s.bringBack(one.id, one.file)).toBe(true);
    expect([page(s).textContent, await inFile(s.id), await inFile(id)]).toEqual(['one', 'one', '']);
    expect(await s.bringBack(s.broughtBack!)).toBe(true); expect(page(s).textContent).toBe('one and mine');
    // Also when it is the bringing back itself that moves the words.
    const first = s.id; await call('write', { id: first, bytes: emptyDocument() });
    type(s, ' again'); expect(await s.bringBack(oldest.id, oldest.file)).toBe(true);
    expect([s.id === first, page(s).textContent]).toEqual([false, '']);
  });

  it('brings nothing back over words that cannot be saved', async () => {
    const id = await newFile(), s = await session(id);
    const first = (await s.versions())[0]; type(s, 'unsaved'); fail.write = true;
    expect(await s.bringBack(first.id)).toBe(false); expect(asked).not.toContain('bringBack'); expect(page(s).textContent).toBe('unsaved');
  });
});

describe('a file that cannot be edited', () => {
  it('says why and is left as it is', async () => {
    const id = (await call<{ id: string }>('write', { parent: 'root', name: 'broken.docx', text: 'not a package' })).id;
    const s = new Session(id, 'a@b.co', hooks()); made.push(s); await s.load();
    expect(s.phase).toBe('failed'); expect(s.why).toMatchObject({ got: true, message: 'This is not a Word, OpenDocument or rich text file.' });
    expect([await s.save(), await versions(id), await drafts()]).toEqual([true, 1, []]);
  });

  it('never writes while reading only', async () => {
    const id = await newFile(), s = new Session(id, 'a@b.co', hooks()); made.push(s); await s.load(true); document.body.append(s.sheet);
    expect(page(s).getAttribute('contenteditable')).toBeNull(); type(s, 'no'); await s.save(); await s.keep();
    expect([s.dirty, await versions(id)]).toEqual([false, 1]);
  });
});
