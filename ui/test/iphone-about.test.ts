// What the iPhone draws itself says the same about a file as every other page: the engine decides, and the iPhone counts nothing.
import { beforeEach, expect, test, vi } from 'vitest';
const sent: { what: string; o: any }[] = [], did: { f?: (what: string, o: any) => void } = {};
vi.mock('../src/ios/native', async (real) => ({ ...(await real<typeof import('../src/ios/native')>()), say: (what: string, o: any = {}) => { sent.push({ what, o: o.json ? JSON.parse(o.json) : o }); }, hear: (f: any) => { did.f = f; } }));
import { useDoor } from '../src/files/client';
import { start as startState } from '../src/files/state';
import { about } from '../src/ios/about';
import { chips, dotOf, home } from '../src/ios/files';
import { filter, clearFilters, sieve } from '../src/files/view';
import { hear } from '../src/files/dot';
import * as actions from '../src/files/actions';
import { pressed } from '../src/ios/describe';
import { settings } from '../src/settings';

const NOW = Date.now(), G = { id: 'g', kind: 'github', owner: 'me', repo: 'r', away: false, off: false, bytes: 1, parts: 1 };
const calm = { files: 1, waiting: 0, short: 0, failed: 0, fails: [], unknown: 0, spread: 0, open: 0, least: 1, checked: true, places: ['g'], everywhere: ['g'], used: ['g'], spreadAt: [], since: NOW, batch: null, finished: null, mark: 1 };
const state = (o = {}): any => ({ signedIn: true, email: 'a@b.co', host: { kind: 'device' }, device: { id: 'd', name: 'iPhone', kind: 'ios' }, devices: [], copies: 1, can: {}, ready: {}, here: { bytes: 1, parts: 1 }, places: [G], sync: { state: 'idle', at: 0, done: 0, total: 0, errors: [], holes: 0 }, standing: calm, key: null, ...o });
const file = (id: string, stand: object | undefined): any => ({ id, kind: 'file', name: `${id}.txt`, parent: 'root', trash: false, star: false, color: '', note: '', tags: [], size: 10, mtime: NOW, versions: 1, version: 'v', stand, here: true, path: [] });
const AT = { parts: 2, of: 2, bytes: 10, size: 10, here: true, safe: false, known: true };
const SAFE = { s: 'safe', at: ['g'], done: true, size: 10, sent: 10, t: 1 }, LIST = { s: 'list', at: [], place: 'g', size: 10, sent: 10, t: 1 }, SEND = { s: 'send', at: [], place: 'g', share: 0.4, parts: 1, of: 2, size: 10, sent: 4, t: 1 }, WAIT = { s: 'wait', at: [], size: 10, sent: 0, t: 1 }, HURT = { s: 'fail', at: [], why: { place: 'g', reason: 'hurt' }, size: 10, sent: 0, t: 1 };
let now: any, one: any, where: any; const ears = new Map<string, (v: any) => void>(), settle = () => new Promise((r) => { setTimeout(r, 30); });
beforeEach(async () => {
  settings.set({ language: 'en' } as any); sent.length = 0; hear({ t: 0, all: true }); clearFilters(); now = state();
  useDoor({ call: async (op: string) => ({ value: op === 'state' ? now : op === 'item' ? { ...one, inside: { size: 1, files: 1, folders: 0 }, where } : op === 'work' || op === 'recent' ? [] : op === 'everything' ? { items: [] } : {} }), on: (n: string, f: any) => { ears.set(n, f); return () => {}; } } as any);
  startState(); await settle(); ears.get('state')!(now); ears.get('files')!({ stamp: Math.random() }); await settle();
});
const sheet = async (x: any, w: any) => { one = x; where = w; about(x); await settle(); about(x); await settle(); const s = sent.filter((y) => y.what === 'sheet').at(-1)!.o.sections, part = (id: string) => s.find((y: any) => y.id === id); return { card: part('safe').items[0], lines: part('where').items }; };

test('every part at a place is not enough: without the list that names it the iPhone must not be lost', async () => {
  const { card, lines } = await sheet(file('list', LIST), { packs: 2, here: 2, places: { g: 2 }, each: { g: AT } });
  expect(card.title).toBe('Not safe yet'); expect(card.sub).toContain('The file list is still missing'); expect(card.tone).not.toBe('green'); expect(lines.find((l: any) => l.id === 'place g').sub).toBe('All parts, file list still missing');
});
test('what the engine calls safe is said to be safe, and where', async () => {
  const { card } = await sheet(file('safe', SAFE), { packs: 2, here: 2, places: { g: 2 }, each: { g: { ...AT, safe: true } } }); expect(card.title).toBe('Yes, it is safe'); expect(card.tone).toBe('green'); expect(card.sub).toContain('GitHub');
});
test('a file that is damaged here is not called missing, and can be added again', async () => {
  const add = vi.spyOn(actions, 'choose').mockImplementation(() => {}), { card, lines } = await sheet(file('hurt', HURT), { packs: 1, here: 0, hurt: true, places: {}, each: { g: { ...AT, parts: 0, of: 1, here: false } } });
  expect(lines.find((l: any) => l.id === 'here').sub).toContain('Damaged here'); expect(card.title).toBe('Not safe yet'); expect(card.sub).toContain('Add it again'); expect(pressed('about', 'safe', 'safe')).toBe(true); expect(add).toHaveBeenCalledWith('root', 'files'); add.mockRestore();
});
test('the dots are the four of everywhere, with the share that the place accepted, and news moves them', () => {
  expect([SAFE, SEND, WAIT, HURT].map((s, i) => dotOf(file(`d${i}`, s)))).toEqual([{ dot: 'done', dotLabel: 'Uploaded', share: undefined }, { dot: 'go', dotLabel: 'On its way, 40%', share: 0.4 }, { dot: 'here', dotLabel: 'Not yet', share: undefined }, { dot: 'bad', dotLabel: 'Needs you', share: undefined }]);
  expect(dotOf(file('none', undefined))).toEqual({}); const x = file('d1', SEND); hear({ t: 2, items: [['d1', { ...SAFE, t: 2 } as any]] }); expect(dotOf(x).dot).toBe('done');
});
test('the filter goes by the same states', () => {
  const l = [file('a', SAFE), file('b', WAIT)], chip: any = chips(l).items.find((x: any) => x && x.id === 'state'); expect(chip.title).toBe('Upload'); filter.state = 'not'; expect(sieve(l).map((x) => x.id)).toEqual(['b']); expect((chips(l).items.find((x: any) => x && x.id === 'state') as any).title).toBe('Not yet');
});
test('the first page says what stands everywhere else', async () => {
  const card = () => (home().parts[0] as any).items[0]; expect(card().title).toMatch(/safe/); expect(card().tone).toBe('green');
  ears.get('state')!(state({ standing: { ...calm, failed: 1, open: 1, fails: [{ place: 'g', reason: 'hurt', n: 1 }] } })); await settle(); expect(card().title).toBe('1 file was not sent'); expect(card().tone).toBe('ec');
});
