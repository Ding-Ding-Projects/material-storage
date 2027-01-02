// "Any colour" in the menus of the editors: words name a colour without its sign, cells with it, and each gets it back so.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { View } from '../src/docs/frame';

const asked = vi.hoisted(() => [] as { value: string; onPick(hex: string): void }[]);
vi.mock('../src/personal/picker', () => ({ openPicker: (o: { value: string; onPick(hex: string): void }) => { asked.push(o); } }));
beforeEach(() => { asked.length = 0; });

/** The entries of the menu that one action opens. */
const picks = (a: object) => (View.prototype as unknown as { picks(a: object): { label: string; icon: string; run(): void }[] }).picks.call({ redraw: () => {} }, { label: 'Colour', run: () => {}, ...a });
describe('any colour', () => {
  it.each(['colour', 'fill'])('gives a cell its %s with the sign', (id) => {
    const got: string[] = [];
    const list = picks({ id, value: '#123ABC', choices: [['', 'None'], ['#B3261E', 'Red']], run: (v: string) => got.push(v) });
    expect([list.length, list[2].label, list[2].icon]).toEqual([3, 'Any colour, now #123ABC', 'check']);
    list[2].run(); expect(asked[0].value).toBe('#123ABC'); asked[0].onPick('#00aa7f'); expect(got).toEqual(['#00AA7F']);
  });
  it('gives words theirs without it', () => {
    const got: string[] = [], list = picks({ id: 'colour', value: '123ABC', choices: [['', 'None'], ['B3261E', 'Red']], run: (v: string) => got.push(v) });
    expect(list[2].label).toBe('Any colour, now #123ABC'); list[2].run(); expect(asked[0].value).toBe('#123ABC'); asked[0].onPick('#00aa7f'); expect(got).toEqual(['00AA7F']);
  });
  it('is not offered where there is no colour to choose', () => { expect(picks({ id: 'size', value: '11', choices: [['11', '11']] })).toHaveLength(1); });
});
