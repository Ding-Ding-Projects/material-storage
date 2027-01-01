// @vitest-environment jsdom
// On a phone a tap on the search field at the top opens the search, and the cursor stays in the field: losing it closes the keyboard.
import { beforeAll, expect, it, vi } from 'vitest';
import { inside } from './inside';

beforeAll(async () => {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: /max-width: 700px/.test(q), media: q, addEventListener() {}, removeEventListener() {} }));
  await inside(); const root = document.createElement('div'); root.id = 'app'; document.body.append(root); location.hash = '#/files'; (await import('../src/shell')).startShell(root);
});
it('opens the search page and keeps the cursor in the field', async () => {
  const field = await vi.waitFor(() => { const e = document.querySelector<HTMLInputElement>('#find'); if (!e) throw new Error('no field'); return e; }, { timeout: 15_000 });
  field.focus(); field.click();
  await vi.waitFor(() => expect(location.hash).toBe('#/search')); await new Promise((r) => setTimeout(r, 900));
  expect(document.activeElement?.id).toBe('find');
});
