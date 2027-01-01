// The Shared page with pretend shares, beside its two designs.
import { expect, it } from 'vitest';
import { render } from 'lit';
import { useDoor } from '../src/files/client';
import { settings } from '../src/settings';
// @ts-expect-error a plain module that the scripts use as well
import { missing } from '../../scripts/parity.mjs';

const settle = (ms = 40) => new Promise((r) => { setTimeout(r, ms); }), asked: [string, any][] = [], H = 3_600_000;
const live = (id: string, name: string, on: string) => ({ id, name, size: 12e9, state: 'on', link: `https://a.test/#2.${id}`, live: { run: 'docker', where: on, until: Date.now() + 5 * H } });
const look: Record<string, any> = { a: { on: true, until: Date.now() + 5 * H, orders: [{ number: '0427', total: 100, done: 40 }, { number: '0419', total: 50, done: 50 }], asks: [{ number: '0427', hours: 6 }], saving: 1, lies: 2e9, used: 3e9, most: 76e9, ahead: { on: true, done: 12e9, total: 12e9, fits: true } }, b: { on: true, orders: [], asks: [] } };
const state = { signedIn: true, email: 'a@b.co', device: { id: 'd', name: 'PC', kind: 'windows' }, can: {}, ready: {}, places: [] };
useDoor({ call: async (op: string, o: any) => { asked.push([op, o]); return { value: op === 'state' ? state : op === 'shares' ? [live('a', 'Holidays <b>and</b> 2 more', 'pat@computer'), live('b', 'Budget 2027.xlsx', 'this computer')] : op === 'shareLook' ? look[o.id] : op === 'work' ? [] : {} }; }, on: () => () => {} } as any);
it('shows who orders and who needs more time, and answers', async () => {
  const { sharedPage } = await import('../src/files/pages'), share = await import('../src/files/share'); settings.set({ look: 'modern', language: 'en', onboarded: true } as any); location.hash = '#/shared';
  const el = document.createElement('div'); document.body.append(el); const draw = async () => { render(sharedPage(), el); await settle(); render(sharedPage(), el); }; await draw(); await (share as any).lookAll(true); await draw();
  const words = () => el.textContent!.replace(/\s+/g, ' '); expect(el.querySelector('.f-live b')).toBeNull(); expect(missing('ShareOn', words())).toEqual([]); expect(missing('ShareAsk', words())).toEqual([]); expect(missing('SharePacks', words())).toEqual([]); expect(words()).toMatch(/It takes [45][.\d]* GB there/);
  // Turning it off asks that computer, and a share that is still collecting shows how far it is.
  el.querySelector<HTMLInputElement>('.f-ready input')!.click(); await settle(); expect(asked.find(([op]) => op === 'shareAhead')?.[1]).toEqual({ id: 'a', on: false }); look.a.ahead.done = 6e9; await (share as any).lookAll(true); await draw(); expect(el.querySelector<HTMLProgressElement>('.f-ready progress')!.value).toBe(0.5); look.a.ahead = undefined;
  const press = async (t: string) => { const b = [...el.querySelectorAll<HTMLElement>('button, md-text-button, md-filled-tonal-button')].find((x) => x.textContent!.trim().endsWith(t))!; expect(b, t).toBeTruthy(); b.click(); await settle(); };
  await press('Give it'); await press('Say no'); await press('6 more hours'); expect(asked.filter(([op]) => op === 'shareMore').map(([, o]) => o)).toEqual([{ id: 'a', hours: 6, ask: '0427' }, { id: 'a', hours: 0, ask: '0427' }, { id: 'a', hours: 6, ask: undefined }]);
  await press('Stop all'); expect(asked.filter(([op]) => op === 'unshare').map(([, o]) => o.id)).toEqual(['a', 'b']);
});
