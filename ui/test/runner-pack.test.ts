// The screen for packing on a runner: nothing starts before the sign-in and the two keys, and a break says where.
import { render } from 'lit';
import { beforeEach, describe, expect, it, vi } from 'vitest';

let box: HTMLElement, asked: any[], answers: Record<string, any>;
const LOOK = { folder: 'C:\\Work\\tea', target: 'C:\\Work\\tea.vhdx', count: 3, bytes: 2048, left: [], leftCount: 0, need: 2 ** 30, room: 14 * 2 ** 30, mine: 1, parts: 1, hours: 6 };
const ask = async <T,>(r: object) => { asked.push(r); const v = answers[(r as { op: string }).op]; if (v instanceof Error) throw v; return structuredClone(v) as T; };
async function open(setup?: object) {
  vi.resetModules(); const { setRerender } = await import('../src/load'), { runnerPack } = await import('../src/views/tools/runner-pack'), { settings } = await import('../src/settings');
  settings.set({ look: 'plain' }); const draw = () => render(runnerPack('C:\\Work\\tea', ask, setup as never), box); setRerender(draw); draw();
  for (let i = 0; i < 6; i++) { await new Promise((r) => setTimeout(r)); draw(); } return draw;
}
const button = (words: string) => [...box.querySelectorAll('button')].find((b) => b.textContent!.includes(words))!;
beforeEach(() => { box = document.createElement('div'); document.body.replaceChildren(box); asked = []; answers = { 'runner-list': [], 'runner-look': LOOK, 'runner-status': { installed: true, signedIn: true, login: 'ana', missing: [] } }; });

describe('packing on a runner', () => {
  it('says what becomes public, and sends nothing before the two keys were pressed', async () => {
    await open(); expect(box.textContent).toContain('a public repository in your account holds the locked parts'); expect(button('Send and pack').hasAttribute('disabled')).toBe(false);
    button('Send and pack').click(); await new Promise((r) => setTimeout(r, 20)); expect(document.querySelector('.super-confirm')).not.toBeNull(); expect(asked.some((r) => r.op === 'runner-start')).toBe(false);
  });
  it('waits for the sign-in with its rights, and for a folder that fits', async () => {
    answers['runner-status'] = { installed: true, signedIn: true, login: 'ana', missing: ['delete_repo'] }; await open(); expect(button('Send and pack').disabled || button('Send and pack').getAttribute('aria-disabled')).toBeTruthy(); expect(box.textContent).toContain('This sign-in lacks: delete_repo');
    answers['runner-status'] = { installed: false, signedIn: false }; await open(); expect(box.textContent).toContain('comes along with the same press');
    answers['runner-status'] = { installed: true, signedIn: true, login: 'ana', missing: [] }; answers['runner-look'] = { ...LOOK, why: 'The runner would need about 20 GB, and has about 14 GB.' }; await open(); expect(box.textContent).toContain('need about 20 GB'); expect(button('Send and pack').disabled || button('Send and pack').getAttribute('aria-disabled')).toBeTruthy();
  });
  it('shows the code of the sign-in, and where a job broke with the way on and the way out', async () => {
    answers['runner-status'] = { installed: true, signedIn: false }; answers['runner-sign-in'] = { code: 'ABCD-1234' }; const draw = await open(); button('Sign in to GitHub').click(); await new Promise((r) => setTimeout(r)); draw(); expect(box.querySelector('output')!.textContent).toBe('ABCD-1234');
    answers['runner-list'] = [{ id: 'j1', folder: 'C:\\Work\\tea', count: 3, at: '', step: 'pack', state: 'broken', error: 'The runner stopped at “Copy the files” (program).', repo: 'ana/work-0011223344556677', made: true }]; await open();
    expect(box.querySelectorAll('.m-steps li.done').length).toBe(3); expect(box.textContent).toContain('Copy the files'); button('Go on from here').click(); expect(asked.at(-1)).toEqual({ op: 'runner-resume', id: 'j1' }); button('Cancel and delete').click(); expect(asked.at(-1)).toEqual({ op: 'runner-cancel', id: 'j1' });
  });
  it('builds installers instead of a disk when it is given what to build, and names them', async () => {
    await open({ kinds: ['inno', 'msi'], request: {}, why: 'Give it a name and a version.' }); expect(button('Send and build').disabled || button('Send and build').getAttribute('aria-disabled')).toBeTruthy();
    answers['runner-list'] = [{ id: 'j2', folder: 'C:\\Work\\tea', count: 3, at: '', step: 'done', state: 'done', kinds: ['inno', 'msi'], target: 'C:\\Work\\tea-setup-1.0.0-inno.exe' }];
    await open({ kinds: ['inno', 'msi'], request: {} }); expect(box.textContent).toContain('inno, msi'); expect(box.textContent).toContain('None of them was run'); expect(box.textContent).not.toContain('tea.vhdx');
  });
});
