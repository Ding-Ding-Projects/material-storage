// Lets the pages behind the sign-in be drawn: a pretend helper process that says someone is in.
import { useDoor } from '../src/files/client';
import { start } from '../src/files/state';
const STATE = { signedIn: true, email: 'a@b.co', host: { kind: 'device' }, device: { id: 'd', name: 'PC', kind: 'windows' }, devices: [], copies: 2, can: {}, ready: {}, places: [], here: { bytes: 0, parts: 0 }, sync: { state: 'idle', at: 0, done: 0, total: 0, errors: [], holes: 0 } };
export async function inside(): Promise<void> { useDoor({ call: async (op) => ({ value: op === 'state' ? STATE : op === 'everything' ? { stamp: 1, items: [] } : [] }), on: () => () => {} }); start(); await new Promise((r) => { setTimeout(r, 20); }); }
