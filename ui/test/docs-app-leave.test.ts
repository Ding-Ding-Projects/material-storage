// @vitest-environment node
// Leaving a document by closing its tab, locking or signing out, each against the real storage code.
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
import { open as openDoc, plainText, Paragraph } from '../src/docs/text';
import { emptyDocument } from '../src/docs/empty';

// A page of our own beside the real Node: the test page of the runner brings byte arrays and blobs of its own, which the
// storage code does not take.
await vi.hoisted(async () => {
  // @ts-ignore no types are installed for it
  const { JSDOM } = await import('jsdom'), w = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/', pretendToBeVisual: true }).window as any;
  for (const k of ['window', 'document', 'location', 'history', 'getSelection', 'Node', 'Element', 'HTMLElement', 'Event', 'InputEvent', 'KeyboardEvent', 'MutationObserver', 'DocumentFragment', 'getComputedStyle', 'matchMedia', 'requestAnimationFrame', 'cancelAnimationFrame', 'innerWidth', 'innerHeight', 'addEventListener', 'removeEventListener', 'dispatchEvent', 'customElements']) if (w[k] !== undefined) Object.defineProperty(globalThis, k, { value: typeof w[k] === 'function' && /^[a-z]/.test(k) ? w[k].bind(w) : w[k], configurable: true, writable: true });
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

const newFile = async (): Promise<string> => (await call<{ id: string }>('write', { parent: 'root', name: 'n.docx', bytes: emptyDocument() })).id;
const textOf = (bytes: Uint8Array) => openDoc(new Uint8Array(bytes), 'n.docx').blocks.filter((b): b is Paragraph => b.type === 'paragraph').map(plainText).join('\n');
const inFile = async (id: string) => textOf(await call<Uint8Array>('read', { id }));
const draftCount = async () => (await call<any[]>('draft.list')).length;
const dialogButton = (label: string) => [...document.querySelectorAll<HTMLElement>('button, md-filled-button, md-text-button')].find((b) => b.textContent!.trim() === label);
const isTab = (id: string) => settings.get().openTabs.includes(`doc/${id}`);

/** Opens a document as its page does, and types into it. */
async function written(text: string): Promise<string> {
  const id = await newFile();
  startState(); await vi.waitFor(() => expect(isOpen()).toBe(true)); expect(me().email).toBe('a@b.co');
  startDocuments(); ensureTab(`doc/${id}`);
  const host = document.createElement('div'); document.body.append(host);
  const { render } = await import('lit'); render(docPage(id), host);
  await vi.waitFor(() => expect(host.querySelector('.doc-text')).toBeTruthy(), { timeout: 5000 });
  const page = host.querySelector<HTMLElement>('.doc-text')!, p = page.querySelector('p')!;
  getSelection()!.removeAllRanges(); getSelection()!.setBaseAndExtent(p, 0, p, 0);
  page.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: text, bubbles: true, cancelable: true }));
  return id;
}

describe('leaving', () => {
  it('closing the tab saves first', async () => {
    const id = await written('closed in a hurry');
    closeTab(`doc/${id}`); expect(isTab(id)).toBe(true);
    await vi.waitFor(() => expect(isTab(id)).toBe(false));
    expect([await inFile(id), await draftCount()]).toEqual(['closed in a hurry', 0]);
  });

  it('closing the tab asks when it cannot save, and stays when told to', async () => {
    const id = await written('cannot be saved'); fail.write = true;
    closeTab(`doc/${id}`);
    await vi.waitFor(() => expect(dialogButton('Cancel')).toBeTruthy(), { timeout: 5000 });
    expect(document.body.textContent).toContain('A locked safe copy stays on this computer.');
    dialogButton('Cancel')!.click(); expect(document.querySelector('dialog')).toBeNull(); expect([isTab(id), await draftCount()]).toEqual([true, 1]);
    fail.write = false; closeTab(`doc/${id}`); await vi.waitFor(() => expect(isTab(id)).toBe(false));
    expect(await inFile(id)).toBe('cannot be saved');
  });

  it('locking saves first', async () => {
    const id = await written('before the lock'); asked = [];
    await call('lock');
    expect(asked.indexOf('write')).toBeGreaterThan(-1); expect(asked.indexOf('write')).toBeLessThan(asked.indexOf('lock'));
    await call('unlock', { password: 'purple otters dance 41' }); expect(await inFile(id)).toBe('before the lock');
  });

  it('locking keeps the safe copy when saving fails, and still locks', async () => {
    const id = await written('locked away'); fail.write = true;
    await call('lock'); expect((await storage.call('state')).locked).toBe(true);
    await call('unlock', { password: 'purple otters dance 41' });
    const [d] = await call<any[]>('draft.list'); expect(d.id).toBe(id);
    expect(textOf((await call<any>('draft.open', { key: d.key })).bytes)).toBe('locked away');
  });

  it('signing out asks when it cannot save, and is called off when told to', async () => {
    await written('not signed out'); fail.write = true;
    const out = call('signOut'), failed = expect(out).rejects.toThrow('Nothing was signed out.');
    await vi.waitFor(() => expect(dialogButton('Cancel')).toBeTruthy(), { timeout: 5000 });
    dialogButton('Cancel')!.click(); await failed;
    expect(asked).not.toContain('signOut'); expect((await storage.call('state')).signedIn).toBe(true);
  });

  it('closing the tab says where the words went when the file had been changed elsewhere', async () => {
    const id = await written('mine');
    await storage.call('write', { id, bytes: emptyDocument() });
    closeTab(`doc/${id}`); await vi.waitFor(() => expect(isTab(id)).toBe(false));
    await vi.waitFor(() => expect(document.querySelector('.toast-host')!.textContent).toContain('n (my changes).docx'));
    expect(document.querySelector('.toast-host')!.textContent).toContain('changed elsewhere');
  });
});

describe('a file changed elsewhere while it is being written in', () => {
  /** What the app around a document does: each tab has a panel of its own, and going to another page takes the focus. */
  async function around(): Promise<{ panel: () => HTMLElement; visits: string[]; stop: () => void }> {
    const { render } = await import('lit'), main = document.createElement('main'); main.tabIndex = -1; document.body.append(main);
    let panel: HTMLElement | undefined, key = '';
    const visits: string[] = [], content = () => {
      const now = settings.get().openTabs.find((k) => k.startsWith('doc/')); if (!now || now === key) return;
      key = now; const next = document.createElement('section'), had = panel; main.append(next);
      render(docPage(now.slice(4)), next); had?.remove(); panel = next;
    };
    const visit = () => { visits.push(location.hash); main.focus(); };
    window.addEventListener('hashchange', visit);
    const deaf = settings.subscribe(content); content();
    return { panel: () => panel!, visits, stop: () => { window.removeEventListener('hashchange', visit); deaf(); } };
  }
  const type = (data: string) => document.activeElement?.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data, bubbles: true, cancelable: true }));
  const save = () => document.querySelector('.dx')!.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }));
  const second = async (id: string) => { let to = ''; await vi.waitFor(() => { to = settings.get().openTabs.find((k) => k.startsWith('doc/') && k !== `doc/${id}`)!; expect(to).toBeTruthy(); }, { timeout: 5000 }); return to.slice(4); };
  /** Time for an address to be announced. */
  const later = () => new Promise((ok) => setTimeout(ok, 60));
  let app: Awaited<ReturnType<typeof around>>;
  /** Words not saved yet, in a file that another window has saved since. */
  async function writing(text: string): Promise<string> {
    const id = await written(''); location.hash = `#/doc/${id}`; await later();
    app = await around(); document.querySelector<HTMLElement>('.doc-text')!.focus();
    const p = document.querySelector('.doc-text p')!; getSelection()!.setBaseAndExtent(p, 0, p, 0); type(text);
    await storage.call('write', { id, bytes: emptyDocument() }); return id;
  }
  afterEach(() => app.stop());

  it('goes on being written in: every letter typed after the move is in the second file', async () => {
    const id = await writing('mine ');
    save(); const to = await second(id); await later();
    expect([location.hash, app.visits]).toEqual([`#/doc/${to}`, []]);
    expect(document.activeElement).toBe(app.panel().querySelector('.doc-text'));
    for (const c of 'and more') type(c);
    save(); await vi.waitFor(async () => expect(await inFile(to)).toBe('mine and more'), { timeout: 5000 });
  });

  it('leaves the focus in the Find box when that is where it was', async () => {
    const id = await writing('mine ');
    document.querySelector('.dx')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }));
    const field = document.querySelector<HTMLInputElement>('.dx-find input')!; expect(document.activeElement).toBe(field);
    save(); await second(id); await later();
    expect(document.activeElement).toBe(field);
  });

  it('waits for the word being composed, and then moves with all of it', async () => {
    const id = await writing('said ');
    const page = document.querySelector<HTMLElement>('.doc-text')!, text = page.querySelector('p span')!.firstChild as Text;
    getSelection()!.setBaseAndExtent(text, 5, text, 5);
    page.dispatchEvent(new Event('compositionstart', { bubbles: true })); text.insertData(5, 'tw'); getSelection()!.setBaseAndExtent(text, 7, text, 7);
    save(); await vi.waitFor(() => expect(document.querySelector('.dx-name')!.textContent).toContain('my changes'), { timeout: 5000 }); await later();
    expect([isTab(id), text.isConnected]).toEqual([true, true]);
    text.insertData(7, 'o'); getSelection()!.setBaseAndExtent(text, 8, text, 8); page.dispatchEvent(new Event('compositionend', { bubbles: true }));
    const to = await second(id); await later(); type(' three');
    save(); await vi.waitFor(async () => expect(await inFile(to)).toBe('said two three'), { timeout: 5000 });
  });

  it('closes for good when the tab is closed before that word has ended', async () => {
    const id = await writing('said ');
    const page = document.querySelector<HTMLElement>('.doc-text')!; page.dispatchEvent(new Event('compositionstart', { bubbles: true }));
    save(); await vi.waitFor(() => expect(document.querySelector('.dx-name')!.textContent).toContain('my changes'), { timeout: 5000 });
    const left = () => settings.get().openTabs.filter((k) => k.startsWith('doc/'));
    app.stop(); closeTab(`doc/${id}`); await vi.waitFor(() => expect(left()).toEqual([]), { timeout: 5000 }); await later();
    expect(left()).toEqual([]);
  });
});

const control = (id: string) => document.querySelector<HTMLElement>(`.dx-head [data-action=${id}]`)!;
const page = () => document.querySelector<HTMLElement>('.dx-sheet:not([hidden]) .doc-text')!;

describe('while an earlier version is shown', () => {
  it('names the saved version without rewriting the document', async () => {
    const id = await written('a named draft');
    await vi.waitFor(() => expect(control('save').getAttribute('aria-disabled')).toBeNull());
    control('save').click();
    await vi.waitFor(async () => expect(await inFile(id)).toBe('a named draft'));
    control('history').click();
    await vi.waitFor(() => expect(dialogButton('Name version')).toBeTruthy());
    dialogButton('Name version')!.click();
    const box = document.querySelector<HTMLTextAreaElement>('.prompt-field textarea')!;
    box.value = 'Before review';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    dialogButton('Save')!.click();
    await vi.waitFor(() => expect(document.querySelector('.dx-side')?.textContent).toContain('Before review'));
    expect(await inFile(id)).toBe('a named draft');
  });
  it('nothing reaches the words behind it', async () => {
    const id = await written('first. ');
    await vi.waitFor(() => expect(control('save').getAttribute('aria-disabled')).toBeNull()); control('save').click();
    await vi.waitFor(async () => expect(await inFile(id)).toBe('first. '));
    control('history').click();
    await vi.waitFor(() => expect(document.querySelectorAll('.dx-side button[data-open-version]').length).toBeGreaterThan(1));
    [...document.querySelectorAll<HTMLElement>('.dx-side button[data-open-version]')][1].click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('You are looking at an earlier version'));
    const compare = document.querySelector<HTMLElement>('.dx-compare button, .dx-compare md-filled-tonal-button')!;
    compare.click();
    expect(document.querySelector('.dx-compare')?.textContent).toContain('first.');
    expect([control('undo').getAttribute('aria-disabled'), control('redo').getAttribute('aria-disabled')]).toEqual(['true', 'true']);
    control('undo').click();
    document.querySelector('.dx')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(document.querySelector('.scrim')).toBeNull();
    const behind = document.querySelector<HTMLElement>('.dx-sheet[hidden] .doc-text')!;
    expect(behind.textContent).toContain('first. ');
  });
});

describe('leaving while an input method is still composing', () => {
  /** A word the browser has written into the page, of which the model has not heard. */
  const compose = (word: string) => {
    const page = document.querySelector<HTMLElement>('.doc-text')!;
    page.dispatchEvent(new Event('compositionstart', { bubbles: true }));
    const r = getSelection()!.getRangeAt(0);
    let node = r.startContainer, offset = r.startOffset;
    if (node.nodeType !== 3) { const text = document.createTextNode(''); node.insertBefore(text, node.childNodes[offset] ?? null); node = text; offset = 0; }
    (node as Text).insertData(offset, word);
    getSelection()!.setBaseAndExtent(node, offset + word.length, node, offset + word.length);
  };

  it('closing the tab keeps the word', async () => {
    const id = await written('said ');
    compose('last');
    closeTab(`doc/${id}`);
    await vi.waitFor(() => expect(isTab(id)).toBe(false), { timeout: 5000 });
    expect(await inFile(id)).toBe('said last');
  });

  it('locking keeps the word, though nothing else was unsaved', async () => {
    const id = await written('said ');
    await call('lock'); await call('unlock', { password: 'purple otters dance 41' });
    const host = document.createElement('div'); document.body.append(host);
    const { render } = await import('lit'); render(docPage(id), host);
    await vi.waitFor(() => expect(host.querySelector('.doc-text')?.textContent).toContain('said'), { timeout: 5000 });
    const p = host.querySelector('.doc-text p span')!.firstChild!;
    getSelection()!.setBaseAndExtent(p, 5, p, 5);
    compose('last');
    await call('lock'); await call('unlock', { password: 'purple otters dance 41' });
    expect(await inFile(id)).toBe('said last');
  });
});
