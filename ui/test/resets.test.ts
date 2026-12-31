import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { render } from 'lit';
import { resetsSmall, resetsView } from '../src/resets/view';
import { look, own, reading, setOwn, setPrefs } from '../src/resets/state';
import { momentOf, readWhen, said, span } from '../src/resets/time';
import { defaults, sanitize, settings } from '../src/settings';
import { notifications } from '../src/notifications';
import { setRerender } from '../src/load';

const MIN = 60_000, HOUR = 60 * MIN, T0 = Date.UTC(2026, 5, 3, 16), box = document.createElement('div'), small = document.createElement('div');
let asks: any[] = [], answer: any; const base = () => ({ source: 'https://codex-reset.com/', last: Date.now() - 31 * HOUR, chance: { in24: 24, in48: 41, made: Date.now() - 12 * MIN, sure: 'low' }, chanceRead: Date.now(), readAt: Date.now(), away: '', stale: false, fresh: [], events: [{ id: 'r', at: Date.now() - 31 * HOUR, kind: 'reset', words: 'Reset for everyone', url: 'https://example.com/r' }, { id: 'b', at: Date.now() - 52 * HOUR, kind: 'banked', words: 'One for later', url: '' }, { id: 'h', at: Date.now() - HOUR, kind: 'note', hinted: true, words: 'Maybe soon', url: '' }] });
const draw = () => { render(resetsView(), box); render(resetsSmall(), small); }, text = (e = box) => e.textContent!.replace(/\s+/g, ' ');
const press = (t: string, at: ParentNode = box) => { const e = [...at.querySelectorAll<HTMLElement>('button, md-filled-button, md-filled-tonal-button, md-text-button')].find((x) => x.textContent!.includes(t)); if (!e) throw new Error(`no ${t}`); e.click(); };
beforeAll(() => { vi.useFakeTimers({ now: T0, toFake: ['Date'] }); (globalThis as any).materialStorage = { bridge: { run: async (o: any) => { asks.push(o); return { ok: true, output: JSON.stringify(answer) }; } } }; setRerender(draw); });
beforeEach(() => { vi.setSystemTime(T0); asks = []; answer = base(); settings.set({ language: 'en', look: 'modern', timeZone: 'America/Toronto', resets: { ...defaults.resets } } as any); });
afterAll(() => { vi.useRealTimers(); settings.set({ language: 'en', look: 'modern', resets: defaults.resets } as any); delete (globalThis as any).materialStorage; });

it('reads times the way people write them, in the zone the app shows', () => {
  const at = (h: number, mi = 0, d = 3) => momentOf({ y: 2026, m: 6, d }, h, mi); // it is 12:00 there
  expect(readWhen('18:40')).toBe(at(18, 40)); expect(readWhen('9:00')).toBe(at(9, 0, 4)); expect(readWhen('tomorrow 9am')).toBe(at(9, 0, 4)); expect(readWhen('聽日 09:00')).toBe(at(9, 0, 4)); expect(readWhen('Fri 12:30pm')).toBe(at(12, 30, 5)); expect(readWhen('wed 09:00')).toBe(at(9, 0, 10)); expect(readWhen('2026-06-09 14:05')).toBe(at(14, 5, 9)); expect(readWhen('2026-06-09T14:05')).toBe(at(14, 5, 9)); expect(readWhen('in 3 h 20 min')).toBe(T0 + 200 * MIN); expect(readWhen('2 days')).toBe(T0 + 48 * HOUR);
  for (const x of ['', 'soon', '25:00', '2026-02-30 10:00', '13pm', '9', 'h', 'in']) expect(readWhen(x), x).toBeUndefined();
  expect(momentOf({ y: 2026, m: 1, d: 10 }, 9, 0)).toBe(Date.UTC(2026, 0, 10, 14)); expect(span(26 * HOUR)).toBe('1 d 2 h'); expect(span(65_000)).toBe('1 min 5 s'); expect(said(at(18, 40))).toBe('today 18:40');
});
it('shows the last reset, the estimate as an estimate, and the source beside every number', async () => {
  await look(); draw(); expect(asks[0]).toEqual({ op: 'resets-now', read: true, again: false }); expect(box.querySelector('#rs-last')!.textContent).toBe('1 d 7 h'); expect(box.querySelector('#rs-24')!.textContent).toBe('24%'); expect(text()).toContain("A guess by the community, not OpenAI's word"); expect(text()).toContain('Confidence: low'); expect(text()).toContain('not tied to OpenAI');
  for (const e of [...box.querySelectorAll('.rs-last, .rs-odds, .rs-list')]) expect(e.closest('.card')!.querySelector('a[href="https://codex-reset.com/"]')?.textContent).toContain('codex-reset.com');
  expect(small.querySelector('a[href="https://codex-reset.com/"]')).toBeTruthy(); expect(small.querySelector('a[href="#/resets"]')).toBeTruthy(); expect(small.textContent).toContain('Estimate: 24%');
  expect([...box.querySelectorAll('.rs-list li')].map((x) => x.className)).toEqual(['rs-k-reset', 'rs-k-banked', 'rs-k-note']); expect(text()).toContain('It counts once it is announced');
});
it('counts the own times, says when they passed or may be out of date, and sends them nowhere', async () => {
  await look(); press('My 5 hours start now'); expect(own('five')).toEqual({ at: T0 + 5 * HOUR, share: 0, full: false, check: false }); vi.setSystemTime(T0 + 3 * HOUR); draw(); expect(own('five')!.share).toBeCloseTo(0.6); expect(box.querySelector('[data-own=five] [role=meter]')!.getAttribute('aria-valuenow')).toBe('60');
  setOwn('week', T0 + 50 * HOUR); vi.setSystemTime(T0 + 4 * HOUR); answer = { ...base(), last: T0 + 3.5 * HOUR }; await look(); draw(); expect(box.querySelector('[data-own=week]')!.textContent).toContain('Please check the time in Codex'); expect(own('week')!.at).toBe(T0 + 50 * HOUR); press('It is still right', box.querySelector('[data-own=week]')!); expect(own('week')!.check).toBe(false);
  vi.setSystemTime(T0 + 51 * HOUR); draw(); expect(box.querySelector('[data-own=week]')!.textContent).toContain('Should be full again'); press('Perhaps', box.querySelector('[data-own=week]')!); expect(own('week')!.at).toBe(T0 + 50 * HOUR + 168 * HOUR);
  const sent = JSON.stringify(asks) + location.href + JSON.stringify(notifications.all()); expect(sent).not.toContain(String(T0 + 50 * HOUR)); expect(sent).not.toContain(String(T0 + 5 * HOUR)); press('Clear', box.querySelector('[data-own=week]')!); expect(own('week')).toBeUndefined();
});
it('takes a typed time in its window and refuses one that cannot be', async () => {
  press('Type the time', (draw(), box.querySelector('[data-own=five]')!)); const field = () => document.querySelector<any>('#rs-text'), type = (v: string) => { field().value = v; field().dispatchEvent(new Event('input', { bubbles: true, composed: true })); }, told = () => document.querySelector('#rs-said')!.textContent!;
  type('soon'); expect(told()).toContain('does not read as a time'); type('in 7 h'); expect(told()).toContain('more than 5 hours'); type('in 2 h 30 min'); expect(told()).toContain('in 2 h 30 min'); press('Keep it', document); expect(own('five')!.at).toBe(T0 + 150 * MIN);
});
it('tells of the kinds that were chosen, and calls away what is away', async () => {
  const add = vi.spyOn(notifications, 'add'); answer.fresh = [answer.events[0]]; await look(); expect(add).not.toHaveBeenCalled(); setPrefs({ notify: true }); await look(); expect(add).toHaveBeenCalledTimes(1); expect(add.mock.calls[0][0]).toMatchObject({ title: 'Codex: Reset', href: '#/resets' }); expect(add.mock.calls[0][0].detail).toContain('Data: codex-reset.com'); expect(box.querySelector('.rs-new')).toBeTruthy(); setPrefs({ kinds: ['banked'] }); await look(); expect(add).toHaveBeenCalledTimes(1); add.mockRestore();
  answer = { ...base(), away: 'The source could not be reached.', stale: true, chance: undefined }; await look(); draw(); expect(box.querySelector('#rs-away')!.textContent).toContain('This is what was known'); expect(box.querySelector('#rs-known')).toBeTruthy(); expect(box.querySelector('#rs-24')).toBeNull(); expect(text()).not.toMatch(/\b0%/);
});
it('asks nobody when it is switched off, and stands in Cantonese and the plain look', async () => {
  answer = { ...base(), last: undefined, readAt: undefined, chance: undefined, events: [] }; setPrefs({ read: false }); await look(); expect(asks.at(-1).read).toBe(false); draw(); expect(text()).toContain('Reading is switched off'); expect(reading()!.events).toEqual([]);
  answer = base(); setPrefs({ read: true }); await look(); settings.set({ language: 'yue', look: 'plain' } as any); draw(); expect(text()).toContain('上次全部人重設'); expect(text()).not.toMatch(/Updates|Confidence|My weekly/);
});
it('keeps only sound settings', () => { expect(sanitize({ resets: { read: 'x', kinds: ['reset', 'evil'], five: -4, week: 'x' } }).resets).toEqual({ ...defaults.resets, kinds: ['reset'] }); });
