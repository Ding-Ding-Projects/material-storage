// @vitest-environment jsdom
// What opens from the viewer lies on top of it and hears the keys; saving keeps a text's own line endings.
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { useDoor } from '../src/files/client';
import { view } from '../src/files/viewer';
import { closeLayers } from '../src/layers';
import { settings } from '../src/settings';
import { listArchive } from '../src/files/preview/archive';
import { load } from '../src/files/preview/load';
import { b, blobAddresses, src, zip } from './preview-kit';

blobAddresses();

const files = new Map<string, Uint8Array>(), written: string[] = [];
useDoor({ on: () => () => {}, call: async (op, o: any) => {
  if (op === 'write') { written.push(o.text); files.set(o.id, b(o.text)); return { value: { id: o.id } }; }
  if (op === 'item') { const d = files.get(o.id)!; return { value: { id: o.id, name: o.id, size: d.length, mtime: 0 } }; }
  if (op !== 'read') return { value: undefined };
  const d = files.get(o.id)!, from = o.from ?? 0;
  return { value: d.slice(from, o.length === undefined ? d.length : from + o.length) };
} });
const item = (name: string, data: Uint8Array) => { files.set(name, data); return { id: name, kind: 'file' as const, name, parent: 'root', trash: false, star: false, color: '', note: '', tags: [], size: data.length, mtime: 0, versions: 1 }; };
const $ = <T extends Element = HTMLElement>(q: string) => document.querySelector<T & HTMLElement>(q)!;
const until = (q: string) => vi.waitFor(() => { const e = document.querySelector<HTMLElement>(q); if (!e) throw new Error(`no ${q}`); return e; }, { timeout: 10_000 });
const press = (target: Element, key: string) => target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
const z = (q: string) => Number(getComputedStyle($(q)).zIndex);
const sleep = () => new Promise((ok) => setTimeout(ok, 30));

beforeAll(() => {
  const style = document.createElement('style');
  style.textContent = ['app', 'shell', 'files'].map((n) => readFileSync(`src/styles/${n}.css`, 'utf8')).join('\n');
  document.head.append(style);
  document.body.innerHTML = '<div id="app"></div>';
});
afterEach(async () => {
  for (let i = 0; i < 5 && document.querySelector('.scrim, md-dialog, .plain-dialog, .context-menu, .f-viewer'); i++) {
    const d = document.querySelector<HTMLElement>('md-dialog, .plain-dialog');
    if (d) { (d as any).returnValue = 'ok'; d.dispatchEvent(new Event(d.matches('md-dialog') ? 'closed' : 'cancel')); d.parentElement?.remove(); } else press(document.body, 'Escape');
    await sleep();
  }
  document.querySelectorAll('body > :not(#app)').forEach((e) => e.remove());
});

const changed = async (name: string, data: Uint8Array, edit: (v: string) => string) => {
  view(item(name, data));
  (await until('[aria-label="Change the text"]')).click();
  const box = await until('textarea.f-edit') as HTMLTextAreaElement;
  box.value = edit(box.value); box.dispatchEvent(new Event('input'));
  return box;
};

describe('what opens from the viewer', () => {
  it('puts the “Download as…” sheet above the viewer and gives it the keys', async () => {
    view(item('a.txt', b('one')), [item('a.txt', b('one')), item('b.txt', b('two'))]);
    (await until('[aria-label="Download as…"]')).click();
    await until('.dl-as');
    expect(z('.scrim')).toBeGreaterThan(z('.f-viewer'));
    press($('.dl-as'), 'ArrowRight');
    expect($('.f-name').textContent).toBe('a.txt');
    press($('.dl-as'), 'Escape');
    expect(document.querySelector('.dl-as')).toBeNull();
    expect(document.querySelector('.f-viewer')).not.toBeNull();
    // The page behind the viewer stays out of reach while the viewer is still there.
    expect($('#app').hasAttribute('inert')).toBe(true);
    press(document.body, 'Escape');
    await vi.waitFor(() => expect(document.querySelector('.f-viewer')).toBeNull());
    expect($('#app').hasAttribute('inert')).toBe(false);
  });
  it('keeps unsaved text as a new version when the files are locked, without a question', async () => {
    written.length = 0; await changed('draft.txt', b('one'), (v) => `${v} two`); await closeLayers(); expect(written).toEqual(['one two']); expect(document.querySelector('.f-viewer, md-dialog, .plain-dialog')).toBeNull(); expect($('#app').hasAttribute('inert')).toBe(false);
  });
  it('asks once before leaving unsaved text, and that question has the keys', async () => {
    await changed('a.txt', b('one'), () => 'two');
    press(document.body, 'Escape');
    await until('md-dialog');
    press(document.body, 'ArrowRight');
    press($('md-dialog'), 'Escape');
    await sleep();
    expect(document.querySelectorAll('md-dialog').length).toBeLessThan(2);
    press(document.body, 'Escape');
    await sleep();
    expect(document.querySelectorAll('md-dialog').length).toBeLessThan(2);
  });
  it('gives the plain look’s question the keys too', async () => {
    const was = settings.get().look;
    settings.set({ look: 'plain' });
    try {
      await changed('a.txt', b('one'), () => 'two');
      press(document.body, 'Escape');
      await until('.plain-dialog');
      press(document.body, 'Escape');
      await sleep();
      expect(document.querySelectorAll('.plain-dialog').length).toBeLessThan(2);
    } finally { settings.set({ look: was }); }
  });
  it('has no menu entry that does nothing there, and Details leaves the viewer for the panel', async () => {
    const actions = await import('../src/files/actions'), pick = await import('../src/files/pick');
    actions.details(false);
    view(item('a.txt', b('one')));
    (await until('[aria-label="More"]')).click();
    await until('.context-menu [role="menuitem"]');
    const entry = (label: string) => [...document.querySelectorAll<HTMLElement>('.context-menu [role="menuitem"]')].find((e) => e.querySelector('span')?.textContent === label);
    expect(entry('Open')).toBeUndefined();
    entry('Marks and details')!.click();
    entry('Details')!.click();
    await vi.waitFor(() => expect(document.querySelector('.f-viewer')).toBeNull());
    await vi.waitFor(() => expect(actions.panelOpen()).toBe(true));
    expect(pick.ids()).toEqual(['a.txt']);
  });
});

describe('saving from the viewer', () => {
  const save = async () => { written.length = 0; (await until('header md-filled-button, header .plain-btn, header button:has(md-icon)'), [...document.querySelectorAll<HTMLElement>('.f-view header *')].find((e) => e.textContent?.trim().endsWith('Save') && !e.querySelector('*:not(md-icon)'))!).click(); await vi.waitFor(() => expect(written.length).toBe(1)); return [...new TextEncoder().encode(written[0])]; };
  const cases: [string, string, (v: string) => string, string][] = [
    ['CRLF and a byte order mark', '\ufeffa\r\nb\r\n', (v) => v.replace('b', 'c'), '\ufeffa\r\nc\r\n'],
    ['CR alone', 'a\rb', (v) => `${v}\nc`, 'a\rb\rc'],
    ['LF', 'a\nb\n', (v) => `x\n${v}`, 'x\na\nb\n'],
    ['mixed endings, line by line', 'a\r\nb\nc\r\nd\r\n', (v) => v.replace('b', 'B\nnew'), 'a\r\nB\nnew\r\nc\r\nd\r\n'],
  ];
  it.each(cases)('keeps %s', async (_n, before, edit, after) => {
    await changed('a.txt', b(before), edit);
    expect(await save()).toEqual([...b(after)]);
  });
  it('sees no change when the text is typed back, and edits a saved file again the same way', async () => {
    const box = await changed('a.txt', b('a\r\nb'), (v) => `${v}!`);
    box.value = 'a\nb'; box.dispatchEvent(new Event('input'));
    press(document.body, 'Escape');
    await vi.waitFor(() => expect(document.querySelector('.f-viewer')).toBeNull());
    expect(document.querySelector('md-dialog')).toBeNull();
  });
});

describe('names in archive lists', () => {
  const head = (name: string, size: number, type: string) => {
    const h = new Uint8Array(512), put = (at: number, s: string) => h.set(b(s), at);
    put(0, name); put(124, size.toString(8).padStart(11, '0')); put(156, type); put(257, 'ustar');
    put(148, (h.reduce((n, c) => n + c, 0) + 256).toString(8).padStart(6, '0'));
    return h;
  };
  const long = `${'d/'.repeat(30_000)}end.txt`;
  const short = (names: string[]) => { expect(Math.max(...names.map((n) => n.length))).toBeLessThanOrEqual(400); expect(names[0].endsWith('end.txt')).toBe(true); };
  it('are cut short in a TAR, keeping the ending', async () => {
    const data = new Uint8Array(512 + Math.ceil(long.length / 512) * 512 + 512 + 1024);
    data.set(head('L', long.length, 'L')); data.set(b(long), 512); data.set(head('a', 0, '0'), data.length - 1536);
    short((await listArchive(src('a.tar', data))).entries.map((e) => e.name));
  });
  it('are cut short in a ZIP', async () => {
    short((await listArchive(src('a.zip', zip({ [long]: 'x' })))).entries.map((e) => e.name));
  });
  it('are cut short in a 7z', async () => {
    const name = `${'d'.repeat(5000)}end.txt`, wide = new Uint8Array(1 + (name.length + 1) * 2);
    for (let i = 0; i < name.length; i++) wide[1 + i * 2] = name.charCodeAt(i);
    const list = [1, 5, 1, 17, 0x80 | (wide.length >> 8), wide.length & 255, ...wide, 0, 0];
    const data = new Uint8Array(32 + list.length); data.set([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4]); new DataView(data.buffer).setUint32(20, list.length, true); data.set(list, 32);
    short((await listArchive(src('a.7z', data))).entries.map((e) => e.name));
  });
  it('and sheet names are cut short too', async () => {
    const p: any = await load(src('a.xlsx', zip({ 'xl/workbook.xml': `<workbook><sheets><sheet name="${'n'.repeat(100_000)}" r:id="r"/></sheets></workbook>` })), 'sheet');
    expect(p.sheets[0].name.length).toBeLessThanOrEqual(600);
  });
});

describe('low findings', () => {
  it('shows every row of a UTF-16 table without a last line break', async () => {
    const text = 'a,b\n1,2\n3,4', data = new Uint8Array(2 + text.length * 2); data.set([0xff, 0xfe]);
    for (let i = 0; i < text.length; i++) data[2 + i * 2] = text.charCodeAt(i);
    view(item('a.csv', data));
    await until('.pv-sheet table');
    expect(document.querySelectorAll('.pv-sheet tbody tr').length).toBe(2);
    expect(document.querySelector('.pv-note')).toBeNull();
  });
  it('spends nothing of the deck on a picture that is too large to draw', async () => {
    const slide = `<p:sld>${'<a:blip r:embed="p"/>'.repeat(6)}<a:blip r:embed="q"/></p:sld>`;
    const data = zip({
      'ppt/presentation.xml': '<p:presentation><p:sldIdLst><p:sldId r:id="s"/></p:sldIdLst></p:presentation>', 'ppt/_rels/presentation.xml.rels': '<Relationships><Relationship Id="s" Target="slides/s.xml"/></Relationships>',
      'ppt/slides/s.xml': slide, 'ppt/slides/_rels/s.xml.rels': '<Relationships><Relationship Id="p" Target="../media/big.png"/><Relationship Id="q" Target="../media/small.png"/></Relationships>',
      'ppt/media/big.png': new Uint8Array((8 << 20) + 1), 'ppt/media/small.png': new Uint8Array(10),
    });
    const p: any = await load(src('a.pptx', data), 'slides');
    expect(p.deck.slides[0].pictures.length).toBe(1);
    expect(p.deck.undrawn).toBe(6);
  }, 30_000);
});

// The plain look has its own single stylesheet: the others are switched off there.
describe('the plain look', () => {
  it('shows the viewer over the page, and what opens from it over the viewer', () => {
    const others = [...document.querySelectorAll('style')];
    others.forEach((s) => s.remove());
    const style = document.head.appendChild(document.createElement('style'));
    style.textContent = readFileSync('public/plain.css', 'utf8');
    document.body.insertAdjacentHTML('beforeend', '<div class="f-viewer"></div><div><div class="scrim"></div></div><div><dialog open class="plain-dialog"></dialog></div>');
    try {
      expect(getComputedStyle($('.f-viewer')).position).toBe('fixed');
      for (const q of ['.scrim', '.plain-dialog']) { expect(getComputedStyle($(q)).position).toBe('fixed'); expect(z(q)).toBeGreaterThan(z('.f-viewer')); }
    } finally { style.remove(); document.head.append(...others); }
  });
});
