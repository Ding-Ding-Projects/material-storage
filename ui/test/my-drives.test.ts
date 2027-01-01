// The screens for drives: which one is open is always said, a new one takes a name and a press, and nothing goes without its name typed.
// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { render, TemplateResult } from 'lit';
import { useDoor, DriveRow } from '../src/files/client';
import { start, me } from '../src/files/state';
import { addDrive, drivesList, hereName, how, nameOf, openSwitcher, removeDrive, sideDrive } from '../src/files/my-drives';
import { drivesPage } from '../src/files/drives';
import { accountPage } from '../src/files/account';
import { placesPage } from '../src/files/places-page';
import { settings } from '../src/settings';

const ears = new Map<string, (v: any) => void>(), asked: [string, any][] = [], answers: Record<string, (o: any) => any> = {};
useDoor({ call: async (op, o: any) => { asked.push([op, o]); try { return { value: structuredClone(await answers[op]?.(o)) }; } catch (e) { return { failed: { message: (e as Error).message, code: (e as any).code } }; } }, on: (n, f) => { ears.set(n, f); return () => {}; } });
const GH = { id: 'github sam/files', kind: 'github' as const, owner: 'sam', repo: 'files', shared: true };
const row = (id: string, name: string, o: Partial<DriveRow> = {}): DriveRow => ({ id, name, color: '', icon: '', open: true, waiting: 0, files: 3, size: 2048, at: 1, places: [GH], ...o });
const DRIVES = [row('one', '', { first: true }), row('two', 'House papers', { color: 'teal', icon: 'home' }), row('three', 'Old games', { open: false, aside: true })];
const state = { signedIn: true, email: 'sam@example.com', host: { kind: 'own', base: 'https://files.example.com' }, device: { id: 'd', name: 'Desk', kind: 'linux' }, devices: [], can: { drive: true }, ready: {}, places: [], sync: { state: 'idle', at: 0, done: 0, total: 0, errors: [], holes: 0, told: true, open: 0 }, drive: 'one', drives: DRIVES };
const settle = () => new Promise((ok) => setTimeout(ok, 30)), box = document.body.appendChild(document.createElement('div')), show = (t: TemplateResult | symbol) => { render(t as TemplateResult, box); return box; };
const press = (root: ParentNode, words: string) => { const b = [...root.querySelectorAll<HTMLElement>('button, md-icon-button, md-filled-button, md-filled-tonal-button, md-text-button, md-outlined-button')].find((x) => (x.getAttribute('aria-label') ?? x.textContent ?? '').includes(words)); if (!b) throw new Error(`There is no ${words}`); b.click(); };
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"], [role="alertdialog"]')!;
Object.assign(answers, { state: () => state, work: () => [], 'drive.state': () => ({ on: false, auto: false, can: true, kind: 'linux' }), 'drives.look': () => ({ files: 3, size: 2048, bin: 1, only: 0, shares: 2, running: 0, places: [{ ...GH, away: false }] }), 'drives.add': () => ({ id: 'new', bad: [] }), 'drives.places': () => [{ ...GH, drives: ['two'] }, { id: 'docker sam/files', kind: 'dockerhub', user: 'sam', repo: 'files', drives: ['one'] }] });
start();
beforeEach(async () => { settings.set({ language: 'en', look: 'modern' }); document.querySelectorAll('.scrim').forEach((x) => x.parentElement!.remove()); ears.get('state')!(state); ears.get('drives')!(DRIVES); await settle(); asked.length = 0; location.hash = ''; });

describe('which drive is open', () => {
  it('is said at the side, in titles and in every request', async () => {
    expect(show(sideDrive()).textContent).toContain('My drive'); expect(hereName()).toBe('My drive'); ears.get('state')!({ ...state, drive: 'two' }); expect(hereName()).toBe('House papers'); expect(show(placesPage()).textContent).toContain('Storage places of House papers');
    const { call } = await import('../src/files/client'); await call('list', { id: 'root' }); expect(asked.at(-1)).toEqual(['list', { id: 'root', in: 'two' }]); await call('list', { id: 'root', in: 'one' }); expect(asked.at(-1)![1].in).toBe('one'); await call('drives.show', { id: 'one' }); expect(asked.at(-1)![1]).toEqual({ id: 'one' });
  });
  it('says nothing about drives to somebody who has one', async () => { const one = [DRIVES[0]]; ears.get('state')!({ ...state, drives: one }); ears.get('drives')!(one); expect(hereName()).toBe('My files'); const { call } = await import('../src/files/client'); await call('list', { id: 'root' }); expect(asked.at(-1)![1]).toEqual({ id: 'root' }); expect(show(placesPage()).textContent).not.toContain('Storage places of'); });
  it('keeps the list when news about the rest comes, and forgets it after a lock', () => { const { drives: _, ...rest } = state; ears.get('state')!(rest); expect(me().drives).toHaveLength(3); ears.get('state')!({ ...rest, locked: true }); expect(me().drives).toBeUndefined(); });
});
describe('going to another one', () => {
  it('takes one press from the round picture', async () => { openSwitcher(); const d = dialog(); expect(d.textContent).toContain('sam@example.com'); expect(d.textContent).toContain('2 drives'); expect(d.textContent).not.toContain('Old games'); expect(d.querySelector('[aria-current="true"]')!.textContent).toContain('My drive'); press(d, 'House papers'); await settle(); expect(asked.filter(([op]) => op === 'drives.show')).toEqual([['drives.show', { id: 'two' }]]); expect(document.querySelector('.f-switch')).toBeNull(); });
});
describe('a new drive', () => {
  it('takes a name and a press, and is kept with the others unless the person says otherwise', async () => {
    addDrive(); let d = dialog(); const name = d.querySelector('input')!; name.value = 'Photos'; name.dispatchEvent(new Event('input')); expect(d.querySelector('.f-ways [aria-checked="true"]')!.textContent).toContain('With your other drives'); press(d, 'Add the drive'); await settle(); expect(asked.find(([op]) => op === 'drives.add')![1]).toMatchObject({ name: 'Photos', use: 'share' }); expect(location.hash).toBe('#/files');
    addDrive(); d = dialog(); press(d, 'In a place of its own'); expect(d.querySelector('.f-ways [aria-checked="true"]')!.textContent).toContain('In a place of its own'); press(d, 'Add the drive'); await settle(); expect(asked.filter(([op]) => op === 'drives.add').at(-1)![1].use).toBe('own');
  });
  it('names the devices whose app would erase the drives of others, as long as there are any', async () => {
    const old = { id: 'p', name: 'Sam phone', kind: 'iPhone', seen: 1 }, here = { id: 'd', name: 'Desk', kind: 'linux', seen: 1 }; ears.get('state')!({ ...state, devices: [here, old] }); addDrive(); const d = dialog(), tip = () => d.querySelector('.f-tip')?.textContent ?? ''; expect(tip()).toContain('Sam phone'); expect(tip()).not.toContain('Desk');
    press(d, 'In a place of its own'); expect(tip()).toBe(''); press(d, 'With your other drives'); expect(tip()).toContain('Sam phone'); press(d, 'Cancel'); ears.get('state')!({ ...state, devices: [here, { ...old, drives: 1 }] }); addDrive(); expect(dialog().querySelector('.f-tip')).toBeNull();
  });
  it('says what is wrong with a name and stays', async () => { answers['drives.add'] = () => { throw new Error('There is a drive with that name already.'); }; addDrive(); press(dialog(), 'Add the drive'); await settle(); expect(dialog().querySelector('[role="alert"]')!.textContent).toContain('already'); answers['drives.add'] = () => ({ id: 'new', bad: [] }); });
});
describe('removing one', () => {
  it('lists what goes and waits for the name', async () => {
    answers['drives.remove'] = () => ({ stuck: [], own: [] }); removeDrive(DRIVES[1]); await settle(); const d = dialog(), t = d.textContent!; for (const x of ['3 files', '1 in its bin', '2 shared links stop', 'GitHub', 'Your other drives there stay', 'recovery key', 'Set aside']) expect(t).toContain(x);
    press(d, 'Remove for good'); await settle(); expect(asked.some(([op]) => op === 'drives.remove')).toBe(false); const f = d.querySelector<any>('md-outlined-text-field'); f.value = ' house PAPERS'; f.dispatchEvent(new Event('input')); press(d, 'Remove for good'); await settle(); expect(asked.filter(([op]) => op === 'drives.remove').map(([, o]) => o.id)).toEqual(['two']);
  });
  it('offers to go on when a place does not answer', async () => { let n = 0; answers['drives.remove'] = ({ anyway }: any) => { n++; if (!anyway) throw Object.assign(new Error('Not every storage place could be reached.'), { code: 'left' }); return { stuck: [], own: [] }; }; removeDrive({ ...DRIVES[1], leaving: true }); press(dialog(), 'Remove for good'); await settle(); press(dialog(), 'Remove it all the same'); await settle(); expect(n).toBe(2); });
});
describe('the pages', () => {
  it('show all drives but those set aside, which are one press away', () => { const t = show(drivesList()).textContent!; expect(t).toContain('My drive'); expect(t).toContain('House papers'); expect(t).not.toContain('Old games'); press(box, '1 set aside'); expect(show(drivesList()).textContent).toContain('Old games'); press(box, 'More: Old games'); document.querySelectorAll('.context-menu').forEach((x) => x.remove()); });
  it('tell everything about one of them', async () => { show(drivesPage('two')); await settle(); const t = show(drivesPage('two')).textContent!; for (const x of ['House papers', 'GitHub', 'sam / files', 'Together with other drives', 'On this computer']) expect(t).toContain(x); expect(asked.find(([op]) => op === 'drive.state')![1]).toEqual({ in: 'two' }); expect(show(drivesPage('nobody')).textContent).toContain('That drive is not here'); });
  it('add a drive from the account, and a place from another drive', async () => { expect(show(accountPage()).textContent).toContain('Add a drive'); show(placesPage()); await settle(); show(placesPage()); press(box, 'GitHub'); await settle(); expect(asked.some(([op]) => op === 'drives.use' || op === 'place.code')).toBe(true); });
  it('say first what needs the person', () => { expect(how(row('x', 'X', { trouble: 1, waiting: 4 })).tone).toBe('bad'); expect(how(row('x', 'X', { waiting: 4 })).text).toContain('4 parts'); expect(how(row('x', 'X', { places: [] })).text).toContain('No storage place'); expect(how(row('x', 'X', { leaving: true, trouble: 1 })).text).toContain('removed'); expect(nameOf({ name: '' })).toBe('My drive'); });
  it('speak Cantonese too', () => { settings.set({ language: 'yue' }); const t = show(drivesList()).textContent!; expect(t).toContain('磁碟'); expect(t).not.toContain('Everything is copied'); });
});
