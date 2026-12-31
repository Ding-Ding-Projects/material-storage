// Machine tools page: listed under Tools, honest in a browser, and driven by the desktop requests.
import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'lit';
import { TOOLS } from '../src/views/tools/registry';
import { act, view } from '../src/views/tools/machines';

import { allWork } from '../src/workbar';
import { activityView } from '../src/views/activity';

const draw = (params: string[] = []) => { const box = document.createElement('div'); render(view(params), box); return box; };
const tick = () => new Promise((r) => setTimeout(r, 0));
afterEach(() => { delete (globalThis as any).materialStorage; });

describe('machine tools', () => {
  it('is on the Tools page', () => { expect(TOOLS.map((t) => t.id)).toContain('machines'); });

  it('says it needs the desktop app in a browser', () => {
    const page = draw(['vms']);
    expect(page.textContent).toContain('desktop app');
    expect(page.querySelector('.sub-tabs')).toBeNull();
  });

  it('asks this computer for its machines and shows them', async () => {
    const asked: string[] = [];
    (globalThis as any).materialStorage = { machines: { run: async (r: { op: string }) => { asked.push(r.op); return { ok: true, value: [{ path: 'C:\\m\\a.vmx', name: 'demo-one', system: 'debian12-64', cores: 2, memoryMb: 4096, running: false }] }; } } };
    draw(['vms']);
    await tick(); await tick();
    const page = draw(['vms']);
    expect(asked).toEqual(['vm-list']);
    expect(page.textContent).toContain('demo-one');
    expect(page.textContent).toContain('4 GB');
  });

  it('takes the next action while one runs, once each, and lets a waiting one go', async () => {
    const asked: string[] = [], ends: (() => void)[] = [];
    (globalThis as any).materialStorage = { machines: { run: (r: { op: string }) => { asked.push(r.op); return new Promise((ok) => ends.push(() => ok(r.op === 'three' ? { ok: false, error: 'No room' } : { ok: true, value: 1 }))); } } };
    const all = [act('First', { op: 'one' }, () => 'Done one'), act('Second', { op: 'two' }, () => 'Done two'), act('Second', { op: 'two' }, () => 'Twice'), act('Third', { op: 'three' }, () => '')];
    await tick();
    expect(asked).toEqual(['one']);
    expect(allWork().filter((w) => w.waiting).map((w) => w.title).sort()).toEqual(['Second', 'Third']);
    allWork().find((w) => w.title === 'Second')!.stop!();
    ends.shift()!(); await tick(); await tick();
    expect(asked).toEqual(['one', 'three']);
    ends.shift()!(); await Promise.all(all);
    const page = document.createElement('div'); render(activityView(), page);
    expect(page.querySelector('.h-broke')?.textContent).toContain('No room');
    page.querySelector<HTMLElement>('.h-broke .btn-tonal, .h-broke md-filled-tonal-button, .h-broke button')!.click(); await tick(); await tick();
    expect(asked).toEqual(['one', 'three', 'three']);
    ends.shift()!(); await tick();
  });

  it('shows the disks of a folder, checks a new size, and makes a disk ready in one go', async () => {
    const GB = 1024 ** 3, asked: Record<string, unknown>[] = [], path = 'D:\\d\\dev.vhdx';
    const answers: Record<string, unknown> = {
      'disk-attached': [{ path: 'D:\\d\\on.vhdx', number: 3, size: 9 * GB, letters: ['M'] }], 'disk-list': [{ path, kind: 'VHDX', onDisk: 2 * GB, size: 20 * GB, grows: true }, { path: 'D:\\d\\on.vhdx', kind: 'VHDX', onDisk: GB, size: 9 * GB, grows: true }],
      'disk-state': { attached: false, parts: [] }, 'disk-details': { size: 20 * GB, tracking: false, fragments: 3 }, 'disk-chain': [{ path, used: 2 * GB }], 'disk-sign-in': { on: false },
      'disk-make': { path: 'D:\\d\\fresh.vhdx', kind: 'VHDX', onDisk: 1, size: 64 * GB }, 'disk-prepare': { letter: 'K' },
    };
    (globalThis as any).materialStorage = { machines: { run: async (r: { op: string }) => { asked.push(r); return { ok: true, value: answers[r.op] }; } } };
    const settle = async () => { for (let i = 0; i < 6; i++) await tick(); return draw(['disks']); };
    const type = (page: HTMLElement, id: string, v: string) => { const f = page.querySelector<HTMLInputElement>(`#${id}`)!; f.value = v; f.dispatchEvent(new Event('input', { bubbles: true })); };
    const press = (page: HTMLElement, words: RegExp) => [...page.querySelectorAll<HTMLElement>('md-filled-button, md-filled-tonal-button, md-text-button, button')].find((b) => words.test(b.textContent!))!;
    let page = draw(['disks']);
    type(page, 'disk-folder', 'D:\\d'); page = draw(['disks']); press(page, /Look in this folder/).click();
    draw(['disks']); page = await settle();
    expect(page.querySelector('.m-disks')!.textContent).toMatch(/dev\.vhdx.*2 GB of 20 GB.*Off.*on\.vhdx.*On M:/s);
    press(page, /dev\.vhdx/).click(); draw(['disks']); page = await settle();
    press(page, /^\s*(add)?\s*Grow/).click(); page = draw(['disks']);
    type(page, 'disk-gb', '10'); page = draw(['disks']);
    expect(page.querySelector('.m-change')!.innerHTML).toContain('Choose more than 20 GB');
    type(page, 'disk-name', 'fresh'); page = draw(['disks']); press(page, /Make the disk/).click();
    page = await settle();
    expect(asked.find((r) => r.op === 'disk-make')).toMatchObject({ folder: 'D:\\d', name: 'fresh', kind: 'vhdx', gigabytes: 64, fixed: false });
    expect(asked.find((r) => r.op === 'disk-prepare')).toMatchObject({ path: 'D:\\d\\fresh.vhdx', system: 'ntfs' });
    expect(page.querySelector('.m-said')!.textContent).toContain('fresh.vhdx is ready as K:');
  });
});
