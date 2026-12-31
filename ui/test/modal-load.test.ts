import { expect, it } from 'vitest';
import { html } from 'lit';
import { load, setRerender } from '../src/load';
import { openModal } from '../src/modal';

it('a dialog shows what it asked for once it arrives, though the page below knows nothing of it', async () => {
  setRerender(() => {}); let give = (_: string) => {}; const asked = new Promise<string>((ok) => { give = ok; });
  const m = openModal(() => html`${load('only-in-a-dialog', () => asked, (v) => html`<p>${v}</p>`)}`, { label: 'Something' });
  expect(document.querySelector('[role=dialog]')!.textContent).not.toContain('here it is'); give('here it is'); await new Promise((r) => setTimeout(r, 20));
  expect(document.querySelector('[role=dialog]')!.textContent).toContain('here it is'); m.close();
});
