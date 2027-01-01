// @vitest-environment jsdom
// On a phone there is no room beside the files, so the details come as a sheet over the page.
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { useDoor } from '../src/files/client';
import { details, menuFor } from '../src/files/actions';
import * as pick from '../src/files/pick';

const item = (id: string, kind: 'file' | 'folder' = 'file') => ({ id, kind, name: `${id}.pdf`, parent: 'root', trash: false, star: false, color: '', note: '', tags: [], size: 2048, mtime: 0, versions: 1, path: [], inside: { files: 1, size: 2048 } }) as any;
useDoor({ on: () => () => {}, call: async (op: string, o: any) => (op === 'item' ? { value: item(o.id) } : op === 'list' ? { value: { folder: item('root', 'folder'), path: [], items: [item('Lease')] } } : { value: undefined }) } as any);
const sheet = () => document.querySelector<HTMLElement>('[role="dialog"] .f-info');
const shown = () => vi.waitFor(() => { const s = sheet(); if (!s) throw new Error('no details'); return s; }, { timeout: 10_000 });
const narrow = (yes: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: yes && /max-width/.test(q), addEventListener() {}, removeEventListener() {} }));

beforeAll(() => { document.body.innerHTML = '<div id="app"></div>'; });
afterEach(async () => { sheet()?.querySelector<HTMLElement>('header button, header md-icon-button')?.click(); await new Promise((r) => setTimeout(r, 30)); expect(sheet()).toBeNull(); vi.unstubAllGlobals(); });

it('opens every time the button is pressed on a phone, also when the panel counts as open', async () => {
  narrow(true); details(); await shown(); sheet()!.querySelector<HTMLElement>('header button, header md-icon-button')!.click();
  await vi.waitFor(() => expect(sheet()).toBeNull()); details(); await shown();
});
it('shows the file whose menu was used, with its size, without picking it first', async () => {
  narrow(true); pick.clear(); const x = item('Lease'); menuFor([x], 'list').find((m: any) => m.icon === 'info')!.run!();
  const s = await shown(); await vi.waitFor(() => { expect(s.textContent).toContain('Lease.pdf'); expect(s.textContent).toMatch(/2(\.0)? ?KB|2,?048/); }, { timeout: 5000 });
});
it('closes when the page changes', async () => {
  narrow(true); details(); await shown(); dispatchEvent(new Event('hashchange')); await vi.waitFor(() => expect(sheet()).toBeNull());
});
