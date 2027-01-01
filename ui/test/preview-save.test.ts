// @vitest-environment jsdom
// Every way text gets written from the viewer: it reads the size the storage tells now, so a text that is cut
// off is never changed, and a save that ends late leaves what is on screen alone.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDoor } from '../src/files/client';
import { view } from '../src/files/viewer';
import { newText } from '../src/files/actions';
import { b, blobAddresses } from './preview-kit';

blobAddresses();

// A storage that behaves as the real one: versions, parts on request, and the size of each.
const files = new Map<string, { id: string; data: Uint8Array }[]>();
let made = 0, held: (() => void)[] | null = null, short = 0;
const writes: { id: string; text: string }[] = [];
const put = (id: string, data: Uint8Array) => { const all = files.get(id) ?? []; all.unshift({ id: `v${++made}`, data }); files.set(id, all); };
useDoor({ on: () => () => {}, call: async (op, o: any) => {
  const all = files.get(o?.id);
  // A write without a file makes a new one, and touches no other.
  if (op === 'write' && !o.id) { writes.push(o); put(o.name, b(o.text)); return { value: { id: o.name } }; }
  if (op === 'item') return { value: all ? { ...row(o.id), history: all.map((v, i) => ({ id: v.id, size: v.data.length, mtime: 0, at: 0, now: !i })) } : null };
  if (op === 'write') { if (held) await new Promise<void>((ok) => held!.push(ok)); writes.push(o); put(o.id, b(o.text)); return { value: { id: o.id } }; }
  if (op !== 'read') return { value: undefined };
  const d = (all!.find((v) => v.id === o.version) ?? all![0]).data, from = o.from ?? 0;
  return { value: d.slice(from, o.length === undefined ? d.length : from + o.length - short) };
} });
const row = (id: string) => ({ id, kind: 'file' as const, name: id, parent: 'root', trash: false, star: false, color: '', note: '', tags: [], size: files.get(id)![0].data.length, mtime: 0, version: files.get(id)![0].id, versions: files.get(id)!.length });
const item = (id: string, text: string) => { files.delete(id); put(id, b(text)); return row(id); };
const text = (id: string) => new TextDecoder().decode(files.get(id)![0].data);

const $ = <T extends Element = HTMLElement>(q: string) => document.querySelector<T & HTMLElement>(q)!;
const until = <T extends Element = HTMLElement>(q: string) => vi.waitFor(() => { const e = document.querySelector<T & HTMLElement>(q); if (!e) throw new Error(`no ${q}: ${document.querySelector('.f-stage')?.innerHTML}`); return e; }, { timeout: 5_000 });
const press = (key: string, ctrlKey = false, target: Element = document.body) => target.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey, bubbles: true, cancelable: true }));
const sleep = () => new Promise((ok) => setTimeout(ok, 30));
const answer = async (yes: boolean) => { const d = await until('md-dialog'); (d as any).returnValue = yes ? 'ok' : 'cancel'; d.dispatchEvent(new Event('closed')); await sleep(); };
const named = async (name: string) => { await vi.waitFor(() => expect($('.f-name').textContent).toBe(name)); await sleep(); };
const edit = async () => { (await until('[aria-label="Change the text"]')).click(); return until<HTMLTextAreaElement>('textarea.f-edit'); };
const type = (box: HTMLTextAreaElement, v: string) => { box.value = v; box.dispatchEvent(new Event('input')); };
const saved = async (n: number) => { await vi.waitFor(() => expect(writes.length).toBe(n)); await sleep(); };
const release = async () => { await vi.waitFor(() => expect(held!.length).toBeGreaterThan(0)); held!.shift()!(); };

afterEach(async () => {
  while (held?.length) held.shift()!();
  held = null; short = 0; await sleep();
  for (let i = 0; i < 4 && document.querySelector('.f-viewer'); i++) { if (document.querySelector('md-dialog')) await answer(true); else { press('Escape'); await sleep(); } }
  document.body.innerHTML = ''; writes.length = 0;
});

const FIRST = 'first line\r\nsecond line\r\n';

describe('the size that is read', () => {
  it('is the new one after a save, when stepping away and back', async () => {
    const list = [item('a.txt', FIRST), item('c.txt', 'CCCC')];
    view(list[0], list);
    const box = await edit();
    type(box, `ADDED AT THE TOP, forty characters long\n${box.value}`);
    press('s', true); await saved(1);
    const whole = `ADDED AT THE TOP, forty characters long\r\n${FIRST}`;
    expect(text('a.txt')).toBe(whole);
    press('ArrowRight', false); await named('c.txt');
    press('ArrowLeft', false); await named('a.txt');
    const again = await edit();
    expect(again.value).toBe(whole.replace(/\r\n/g, '\n'));
    type(again, `X${again.value}`); press('s', true); await saved(2);
    expect(text('a.txt')).toBe(`X${whole}`);
  });
  it('is the storage’s, not the list’s, when the file grew elsewhere', async () => {
    const old = item('a.txt', 'short');
    put('a.txt', b('short, and then much longer than the list knows'));
    view(old);
    expect((await edit()).value).toBe('short, and then much longer than the list knows');
    expect($('.f-view header small').textContent).toContain('47');
  });
  it('offers no change when the file grew past what is read whole', async () => {
    const old = item('a.txt', 'short');
    put('a.txt', new Uint8Array((5 << 20) + 1).fill(97));
    view(old);
    await until('.pv-note');
    expect($('.pv-note').textContent).toContain('Only its first');
    expect(document.querySelector('[aria-label="Change the text"]')).toBeNull();
  });
  it('is the version’s own for an older version, which is never changed', async () => {
    const OLD = 'the OLD version had much more text than this, END';
    const first = item('a.txt', OLD).version;
    put('a.txt', b('short now'));
    view(row('a.txt'), undefined, true, first);
    await vi.waitFor(() => expect($('.f-code')?.textContent).toContain('END'));
    expect(document.querySelector('textarea')).toBeNull();
    expect(document.querySelector('[aria-label="Change the text"]')).toBeNull();
    press('s', true); await sleep();
    expect(writes).toEqual([]);
  });
  it('offers no change when less arrives than the storage told', async () => {
    const a = item('a.txt', 'all of this text');
    short = 4;
    view(a);
    await until('.f-sound');
    expect(document.querySelector('textarea, [aria-label="Change the text"]')).toBeNull();
  });
});

describe('a save that takes a while', () => {
  it('does not put its text under the file gone to meanwhile', async () => {
    const list = [item('a.txt', 'AAAA'), item('c.txt', 'CCCC')];
    view(list[0], list);
    type(await edit(), 'AAAA edited');
    held = [];
    press('s', true);
    press('ArrowRight'); await answer(true); await named('c.txt');
    await release(); await saved(1);
    expect($('.f-name').textContent).toBe('c.txt');
    expect((await edit()).value).toBe('CCCC');
    press('s', true); await sleep();
    expect(writes.map((w) => w.id)).toEqual(['a.txt']);
    expect([text('a.txt'), text('c.txt')]).toEqual(['AAAA edited', 'CCCC']);
  });
  it('is waited for before the same file is read again', async () => {
    const list = [item('a.txt', 'AAAA'), item('c.txt', 'CCCC')];
    view(list[0], list);
    type(await edit(), 'AAAA edited');
    held = [];
    press('s', true);
    press('ArrowRight'); await answer(true); await named('c.txt');
    press('ArrowLeft'); await named('a.txt');
    expect(document.querySelector('[aria-label="Change the text"]')).toBeNull();
    await release(); await saved(1);
    expect((await edit()).value).toBe('AAAA edited');
  });
  it('is waited for when the viewer is closed and opened again', async () => {
    const a = item('a.txt', 'AAAA');
    view(a);
    type(await edit(), 'AAAA edited');
    held = [];
    press('s', true);
    press('Escape'); await answer(true);
    view(a); await sleep();
    expect(document.querySelector('[aria-label="Change the text"]')).toBeNull();
    await release(); await saved(1);
    expect((await edit()).value).toBe('AAAA edited');
  });
  it('keeps what was typed while it ran, and saves that in turn', async () => {
    view(item('a.txt', 'one\r\n'));
    const box = await edit();
    type(box, 'two\n');
    held = [];
    press('s', true); await sleep();
    type(box, 'three\n');
    press('s', true); await sleep();
    await release(); await saved(1);
    expect($<HTMLTextAreaElement>('textarea.f-edit').value).toBe('three\n');
    await release(); await saved(2);
    expect(writes.map((w) => w.text)).toEqual(['two\r\n', 'three\r\n']);
    expect(document.querySelector('md-dialog')).toBeNull();
    press('Escape'); await vi.waitFor(() => expect(document.querySelector('.f-viewer')).toBeNull());
    expect(document.querySelector('md-dialog')).toBeNull();
  });
});

describe('a file changed somewhere else while it was open', () => {
  it('is only written over when the person says so', async () => {
    view(item('a.txt', 'mine'));
    const box = await edit();
    put('a.txt', b('theirs'));
    type(box, 'mine, edited'); press('s', true);
    await answer(false);
    expect(writes).toEqual([]);
    expect($<HTMLTextAreaElement>('textarea.f-edit').value).toBe('mine, edited');
    press('s', true); await answer(true); await saved(1);
    expect(text('a.txt')).toBe('mine, edited');
  });
  it('is not written when it is gone', async () => {
    view(item('a.txt', 'mine'));
    type(await edit(), 'edited');
    files.delete('a.txt');
    press('s', true); await sleep();
    expect(writes).toEqual([]);
    expect($<HTMLTextAreaElement>('textarea.f-edit').value).toBe('edited');
  });
});

describe('Save with nothing changed', () => {
  it('writes nothing, so what was changed elsewhere stays', async () => {
    view(item('a.txt', 'mine'));
    const box = await edit();
    put('a.txt', b('theirs'));
    type(box, 'mine!'); type(box, 'mine');
    press('s', true); await sleep();
    expect(document.querySelector('md-dialog')).toBeNull();
    expect(writes).toEqual([]);
  });
  it('still puts the old text back when that is typed while a save runs', async () => {
    view(item('a.txt', 'one'));
    const box = await edit();
    type(box, 'two');
    held = [];
    press('s', true); await sleep();
    type(box, 'one');
    press('s', true); await sleep();
    await release(); await saved(1);
    await release(); await saved(2);
    expect(text('a.txt')).toBe('one');
  });
});

describe('a new text file', () => {
  it('is made empty as a file of its own, and only it is changed afterwards', async () => {
    item('Untitled.md.keep', 'kept');
    const made_ = newText('root');
    (await until<HTMLFormElement>('.f-small form')).requestSubmit(); await made_;
    await saved(1);
    expect(writes[0]).toMatchObject({ parent: 'root', name: 'Untitled.md', text: '' });
    expect(writes[0].id).toBeUndefined();
    const box = await until<HTMLTextAreaElement>('textarea.f-edit');
    type(box, 'hello'); press('s', true); await saved(2);
    expect(writes[1]).toMatchObject({ id: 'Untitled.md', text: 'hello' });
    expect(text('Untitled.md.keep')).toBe('kept');
  });
});
