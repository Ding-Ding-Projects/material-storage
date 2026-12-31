import { afterEach, describe, expect, it } from 'vitest';
import { html } from 'lit';
import { contextMenu } from '../src/ui';
import { openModal } from '../src/modal';
import '../src/c';

// Like the real field: nothing inside it can take the focus until it has drawn itself.
customElements.define('md-outlined-text-field', class extends HTMLElement {
  drawn = false; value = '';
  updateComplete = new Promise<void>((r) => setTimeout(() => { this.drawn = true; this.tabIndex = 0; r(); }, 5));
  focus() { if (this.drawn) super.focus(); }
});
const escape = (at: EventTarget = document.activeElement ?? document.body) => { const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true }); at.dispatchEvent(e); return e; };
const lists = () => [...document.body.children].filter((n) => n.shadowRoot?.querySelector('.pop'));
const choice = () => { const el = document.createElement('mr-select') as any; document.body.append(el); el.options = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]; el.value = 'a'; return el; };
afterEach(() => { for (let i = 0; i < 4; i++) escape(document.body); document.body.innerHTML = ''; });

describe('Escape closes what is on top, wherever the focus is', () => {
  it('closes a menu while the focus is still on the button that was pressed', () => {
    const b = document.createElement('button'); document.body.append(b); b.focus();
    contextMenu(0, 0, [{ label: 'One', run: () => {} }]);
    b.focus();
    expect(document.querySelectorAll('.context-menu')).toHaveLength(1);
    escape(b);
    expect(document.querySelector('.context-menu')).toBeNull();
    expect(document.activeElement).toBe(b);
  });
  it('gives the filter of a menu the focus once it has drawn itself', async () => {
    const b = document.createElement('button'); document.body.append(b); b.focus();
    contextMenu(0, 0, [{ label: 'One', run: () => {} }]);
    await new Promise((r) => setTimeout(r, 30));
    expect(document.querySelector('.context-menu')!.contains(document.activeElement)).toBe(true);
  });
  it('closes a dropdown list after a press on its edge or on the regex button', () => {
    const el = choice();
    el.open(); escape(document.body); expect(lists()).toHaveLength(0);
    el.open(); escape(lists()[0].shadowRoot!.querySelector('.rx')!); expect(lists()).toHaveLength(0);
  });
  it('closes one thing at a time, the top one first', () => {
    openModal(() => html`<p>Something</p>`, { label: 'Something' });
    const el = choice(); el.open();
    escape(document.body); expect(lists()).toHaveLength(0); expect(document.querySelector('[role=dialog]')).not.toBeNull();
    escape(document.body); expect(document.querySelector('[role=dialog]')).toBeNull();
    expect(escape(document.body).defaultPrevented).toBe(false);
  });
});
