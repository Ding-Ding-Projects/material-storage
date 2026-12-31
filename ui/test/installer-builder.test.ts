// The form of the installer builder: what it asks the computer for.
import { render } from 'lit';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const PLAN = { folder: 'C:\\Work\\tea', count: 3, bytes: 2048, programs: ['tea.exe'], left: [], leftCount: 0 };
let box: HTMLElement, asked: Record<string, unknown>[], done: string[];
const answers: Record<string, unknown> = { 'setup-preview': PLAN, 'setup-certs': [{ id: 'AB'.repeat(20), name: 'Tea house', until: '2030-01-01' }], 'setup-build': { target: 'C:\\Work\\tea-setup.exe', signed: 'untrusted' }, 'setup-open': { folder: 'C:\\Work\\old-files', name: 'Old & tea', version: '2.1.0', publisher: 'Us', main: 'tea.exe', path: true, types: [{ ext: '.tea', name: 'Tea leaves' }], missed: ['service', 'registry'] } };
const ask = async <T,>(r: object) => { asked.push(r as Record<string, unknown>); return structuredClone(answers[(r as { op: string }).op]) as T; };
const act = async <T,>(_w: string, r: object, end: (v: T) => string) => { done.push(end(await ask<T>(r))); };
async function open(saved: object) {
  localStorage.setItem('material-storage.installer.v1', JSON.stringify(saved)); vi.resetModules();
  const { setRerender } = await import('../src/load'), { installerBuilder } = await import('../src/views/tools/installer-builder');
  const draw = () => render(installerBuilder(ask, act), box); setRerender(draw); draw(); return draw;
}
const settle = async (draw: () => void) => { for (let i = 0; i < 6; i++) { await new Promise((r) => setTimeout(r)); draw(); } };
const press = (words: string) => { const b = [...box.querySelectorAll<HTMLElement>('md-filled-button,md-filled-tonal-button,md-outlined-button,md-text-button,button')].find((x) => x.textContent!.includes(words)); if (!b) throw new Error(`no ${words}`); b.click(); };
beforeEach(() => { box = document.createElement('div'); document.body.replaceChildren(box); asked = []; done = []; });

describe('the installer builder', () => {
  const filled = { folder: 'C:\\Work\\tea', name: 'Tea', version: '1.0.0', main: 'tea.exe', kinds: ['exe', 'inno', 'zip'], path: true, types: [{ ext: '.tea', name: 'Tea leaves' }], values: [{ key: 'Software\\Tea', name: 'Level', data: '3', number: true }], sign: 'AB'.repeat(20), stamp: false };
  it('sends each kind what that kind can do, and says when a signature is not trusted', async () => {
    const draw = await open(filled); press('See what goes in'); await settle(draw); press('Build 3 kinds'); await settle(draw);
    const [exe, inno, zip] = asked.filter((r) => r.op === 'setup-build');
    expect(inno).toMatchObject({ kind: 'inno', path: true, types: filled.types, values: filled.values, sign: { id: filled.sign, stamp: false } });
    expect(exe).toMatchObject({ kind: 'exe', sign: { id: filled.sign } }); expect(exe.types).toBeUndefined(); expect(zip.sign).toBeUndefined();
    expect(done[0]).toContain('does not trust the certificate');
  });
  it('takes services, steps and variables, and a page that is pressed is left out', async () => {
    const draw = await open({ ...filled, kinds: ['inno', 'msi'], steps: [{ program: 'tea.exe', args: 'in', leaving: false }], sign: '' }); press('See what goes in'); await settle(draw);
    press('Add a Windows service'); await settle(draw); expect(box.textContent).toContain('runs for the whole computer');
    press('Add a variable'); await settle(draw); const pages = [...box.querySelectorAll('.i-flow')]; expect(pages).toHaveLength(2); expect(pages[1].querySelectorAll('.i-page')).toHaveLength(1);
    [...pages[0].querySelectorAll<HTMLElement>('button.i-page')].find((b) => b.textContent!.includes('Folder'))!.click(); await settle(draw); press('Build 2 kinds'); await settle(draw);
    const [inno] = asked.filter((r) => r.op === 'setup-build'); expect(inno).toMatchObject({ pages: { welcome: false, folder: false, finish: true }, steps: [{ program: 'tea.exe', args: 'in', leaving: false }], services: [{ program: 'tea.exe', auto: true }], vars: [{ name: '' }] });
  });
  it('an MSIX gets what it can do and the names of the Store', async () => {
    const draw = await open({ ...filled, kinds: ['msix'], sign: '', storeName: 'Tea.House', storePublisher: 'CN=1' }); press('See what goes in'); await settle(draw); expect(box.textContent).not.toContain('Add a registry value'); press('Build the installer'); await settle(draw);
    const r = asked.find((x) => x.op === 'setup-build')!; expect(r).toMatchObject({ kind: 'msix', path: true, types: filled.types, storeName: 'Tea.House', storePublisher: 'CN=1' }); expect(r.values).toBeUndefined();
  });
  it('starts a project from an installer and says what was not taken along', async () => {
    const draw = await open({}); const field = box.querySelector<HTMLInputElement>('#setup-from, [id^="setup-from"]')!; field.value = 'C:\\Work\\old.msi'; field.dispatchEvent(new Event('input', { bubbles: true })); await settle(draw);
    press('Open it as a project'); await settle(draw);
    expect(asked[0]).toEqual({ op: 'setup-open', file: 'C:\\Work\\old.msi' }); expect(done[0]).toContain('Not taken along: its Windows services, its registry values.');
    expect(JSON.parse(localStorage.getItem('material-storage.installer.v1')!)).toMatchObject({ folder: 'C:\\Work\\old-files', name: 'Old  tea', version: '2.1.0', path: true, types: [{ ext: '.tea', name: 'Tea leaves' }], values: [] });
  });
});
