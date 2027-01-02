// The switch between drives on an iPhone: every drive that can be opened, a tick at the open one, and a tap goes there.
// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { useDoor } from '../src/files/client';
import { start } from '../src/files/state';
import { drivesPart } from '../src/ios/drives';
import { settings } from '../src/settings';
import type { Line } from '../src/ios/describe';

const ears = new Map<string, (v: any) => void>(), asked: [string, any][] = [];
const row = (id: string, name: string, o = {}) => ({ id, name, color: '', icon: '', open: true, waiting: 0, files: 3, size: 2048, at: 1, places: [], ...o });
const drives = [row('one', '', { first: true }), row('two', 'House papers', { color: 'teal', icon: 'home' }), row('old', 'Games', { aside: true }), row('gone', 'Off', { leaving: true })];
const state = { signedIn: true, email: 'sam@example.com', device: { id: 'd', name: 'Phone', kind: 'ios' }, devices: [], can: { drive: false }, ready: {}, places: [], drive: 'one', drives };
useDoor({ call: async (op, o: any) => { asked.push([op, o]); return { value: op === 'state' ? structuredClone(state) : undefined } as any; }, on: (n, f) => { ears.set(n, f); return () => {}; } });

it('offers the drives, and goes to the one that is tapped', async () => {
  settings.set({ language: 'en' } as any); start(); await new Promise((ok) => setTimeout(ok, 30));
  ears.get('state')!(state);
  const l = drivesPart()!.items as Line[]; expect(l.map((x) => x.title)).toEqual(['My drive', 'House papers', 'Add a drive']);
  expect(l.map((x) => !!x.picked)).toEqual([true, false, false]); expect(l[0].theirs).toBeUndefined(); expect(l[1]).toMatchObject({ theirs: true, tone: 'teal', icon: 'home' });
  l[1].run!(); await new Promise((ok) => setTimeout(ok, 30)); expect(asked).toContainEqual(['drives.show', { id: 'two' }]);
});
