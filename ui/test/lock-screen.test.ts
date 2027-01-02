import { expect, it } from 'vitest';
import { about, choice, endCard, type Facts, filesCard, leftOf } from '../src/ios/live';
import { settings } from '../src/settings';

settings.set({ language: 'en' } as any);
const job = (o: object = {}) => ({ id: 'j', kind: 'in', title: 'Holidays at the lake.zip', state: 'running', done: 0, total: 0, unit: 'files', items: { done: 118, total: 340 }, ...o }) as any;
const facts = (o: Partial<Facts> = {}): Facts => ({ jobs: [], copies: 'none', places: 0, online: true, names: false, added: 0, ...o });

it('tells how far files are in numbers, and never their names', () => {
  const c = filesCard(facts({ jobs: [job()] }))!; expect(c.title).toBe('Adding 340 files'); expect(c.sub).toBe('118 are locked'); expect(c.figure).toBe('34%'); expect(c.press?.id).toBe('hold');
  const one = job({ items: undefined, unit: 'bytes', done: 50, total: 100 }); expect(JSON.stringify(filesCard(facts({ jobs: [one] })))).not.toContain('lake'); expect(filesCard(facts({ jobs: [one] }))!.title).toBe('Adding 1 file');
  expect(filesCard(facts({ jobs: [one], names: true }))!.title).toBe('Holidays at the lake.zip');
});
it('shows a pause, a missing network and a place that does not answer as what they are', () => {
  const p = filesCard(facts({ jobs: [job({ state: 'paused' })] }))!; expect(p.mood).toBe('paused'); expect(p.sub).toBe('222 files wait for you'); expect(p.press?.id).toBe('go');
  const y = { state: 'working', at: 0, done: 11, total: 40, errors: [], holes: 0 } as any;
  const c = filesCard(facts({ copies: 'busy', places: 2, sync: y, left: 125_000 }))!; expect(c.title).toBe('Copying to 2 places'); expect(c.sub).toBe('Part 12 of 40, About 2 minutes');
  expect(filesCard(facts({ copies: 'busy', places: 2, sync: y, online: false }))!.title).toBe('Waiting for the network'); expect(filesCard(facts({ copies: 'trouble', places: 1 }))!.mood).toBe('trouble');
  expect(filesCard(facts({ copies: 'open', places: 1 }))).toBeUndefined();
});
it('says "copied" only once a place has said so', () => {
  expect(endCard(facts({ added: 40, copies: 'done', places: 2 }))).toMatchObject({ title: 'All 40 are copied', sub: 'Checked at 2 places', mood: 'done' });
  for (const copies of ['open', 'check', 'busy', 'trouble', 'none'] as const) { const c = endCard(facts({ added: 40, copies, places: 1 })); expect(c.title).toBe('40 files are locked'); expect(c.icon).toBe('lock'); expect(`${c.title} ${c.sub}`).not.toMatch(/copied/); }
});
it('guesses the time left only after it has seen some of the work', () => {
  expect(leftOf('a', 0, 0)).toBeUndefined(); expect(leftOf('a', 0.1, 5_000)).toBeUndefined(); expect(leftOf('a', 0.25, 10_000)).toBe(30_000); expect(leftOf('b', 0.5, 11_000)).toBeUndefined();
  expect(about(20_000)).toBe('Less than a minute'); expect(about(60_000)).toBe('About a minute'); expect(about(3 * 3_600_000)).toBe('About 3 hours');
});
it('begins with no names and without the estimate', () => { localStorage.removeItem('material-storage.lock-screen.v1'); expect(choice()).toEqual({ files: true, shares: true, codex: false, names: false }); });
