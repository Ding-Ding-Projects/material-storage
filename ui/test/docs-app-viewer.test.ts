// @vitest-environment jsdom
// The editor beside the previews: which of them a document opens in, and how one leads to the other.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyDocument } from '../src/docs/empty';
import { setDocOpen } from '../src/docs/opening';
import { lookAt, menuFor, openItem } from '../src/files/actions';
import { useDoor } from '../src/files/client';
import { view } from '../src/files/viewer';
import { openModal } from '../src/modal';
import { html } from '../src/words';

const bytes = emptyDocument();
const item = (name: string, more = {}) => ({ id: name, kind: 'file' as const, name, parent: 'root', trash: false, star: false, color: '', note: '', tags: [], size: bytes.length, mtime: 0, versions: 1, ...more });
useDoor({ on: () => () => {}, call: async (op, o: any) => ({ value: op === 'item' ? item(o.id) : op === 'read' ? bytes.slice(o.from ?? 0, o.length === undefined ? undefined : (o.from ?? 0) + o.length) : undefined }) });

const shown = () => document.querySelector<HTMLElement>('.f-viewer');
const toEditor = () => shown()!.querySelector<HTMLElement>('[aria-label="Open in Material Docs"]');
const gone = () => vi.waitFor(() => expect(shown()).toBeNull());
const escape = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
afterEach(async () => { if (shown()) { escape(); await gone(); } setDocOpen('here'); location.hash = ''; document.body.innerHTML = ''; });

describe('a document opens in the editor, and every other file in the viewer', () => {
  it('a double click: documents to the editor, sheets to theirs, and other and binned files to the preview', async () => {
    openItem(item('a.docx'));
    expect([location.hash, shown()]).toEqual(['#/doc/a.docx', null]);
    location.hash = '';
    for (const name of ['a.xlsx', 'a.ods', 'a.csv']) { openItem(item(name)); expect([location.hash, shown()]).toEqual([`#/doc/${name}`, null]); location.hash = ''; }
    openItem(item('a.zip'));
    expect([location.hash, !!shown(), toEditor()]).toEqual(['', true, null]);
    escape(); await gone();
    for (const name of ['a.pptx', 'a.odp']) { openItem(item(name)); expect([location.hash, shown()]).toEqual([`#/doc/${name}`, null]); location.hash = ''; }
    openItem(item('b.docx', { trash: true }));
    expect([location.hash, !!shown(), toEditor()]).toEqual(['', true, null]);
  });
  it('the menu offers the preview of a document, and only where a double click does something else', () => {
    const labels = (name: string) => menuFor([item(name)]).map((i) => i.label);
    expect(labels('a.docx')).toContain('Preview');
    expect(labels('a.xlsx')).toContain('Preview');
    expect(labels('a.zip')).not.toContain('Preview');
    setDocOpen('show');
    expect(labels('a.docx')).not.toContain('Preview');
    expect(labels('a.docx')).toContain('Open in Material Docs');
  });
});

describe('from the preview to the editor', () => {
  it('the preview makes way, and the page behind can be used again', async () => {
    document.body.innerHTML = '<div id="app"></div>';
    lookAt(item('a.docx'));
    expect(document.getElementById('app')!.hasAttribute('inert')).toBe(true);
    toEditor()!.click();
    await gone();
    await vi.waitFor(() => expect(location.hash).toBe('#/doc/a.docx'));
    expect(document.getElementById('app')!.hasAttribute('inert')).toBe(false);
  });
  it('an earlier version is only looked at', () => {
    view(item('a.docx'), undefined, false, 'v1');
    expect(toEditor()).toBeNull();
  });
});

describe('a window over the editor or the viewer', () => {
  it('hands the page back with its selection, and leaves it out of reach while the viewer is there', () => {
    document.body.innerHTML = '<div id="app"><div contenteditable="true" tabindex="0">some words</div></div>';
    const app = document.getElementById('app')!, page = app.firstElementChild as HTMLElement, words = page.firstChild!;
    page.focus(); getSelection()!.setBaseAndExtent(words, 5, words, 10);
    const first = openModal(() => html`x`, { label: 'x' });
    getSelection()!.removeAllRanges();
    first.close();
    expect([document.activeElement, String(getSelection()), app.hasAttribute('inert')]).toEqual([page, 'words', false]);
    lookAt(item('a.docx'));
    openModal(() => html`x`, { label: 'y' }).close();
    expect(app.hasAttribute('inert')).toBe(true);
  });
});
