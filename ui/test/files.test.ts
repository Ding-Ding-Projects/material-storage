// The file screens, with a pretend helper process behind the door.
import { readFileSync, readdirSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'lit';
import { useDoor } from '../src/files/client';
import { start as startState, me, open } from '../src/files/state';
import { start } from '../src/files/start';
import { folderPage } from '../src/files/view';
import { homePage, listPage, binPage, searchPage, find } from '../src/files/pages';
import { placesPage } from '../src/files/places-page';
import { drivesPage } from '../src/files/drives';
import { cover } from '../src/files/auth';
import { addDevice } from '../src/files/account';
import { inviteLink, readInvite } from '../src/files/invite';
import { menuFor } from '../src/files/actions';
import * as pick from '../src/files/pick';
import { settings } from '../src/settings';
import { allWork, statusLine, workBar } from '../src/workbar';
import { activityView } from '../src/views/activity';
import { makePassword } from '../src/files/auth';
import { addVpn, vpnPage } from '../src/files/vpn';

const item = (id: string, name: string, o = {}) => ({ id, kind: 'file', name, parent: 'root', trash: false, star: false, color: '', note: '', tags: [], size: 1000, mtime: Date.now(), versions: 1, version: `v${id}`, ...o });
const LIST = [item('f', 'Trip', { kind: 'folder', size: 0, count: 2 }), item('a', 'Rent.pdf'), item('b', '早晨.txt', { note: 'greeting' }), item('c', '<b>odd</b>.jpg', { star: true })];
const PLACE = { id: 'g', kind: 'github', owner: 'me', repo: 'r', away: false, off: false, bytes: 5e6, parts: 9 };
let state: any, work: any[], asked: [string, any][]; const ears = new Map<string, (v: any) => void>();
const answers: Record<string, (o: any) => unknown> = {
  state: () => state, list: () => ({ folder: item('root', '', { kind: 'folder', parent: null }), path: [{ id: 'root', name: '' }], items: LIST }), recent: () => LIST.slice(1), starred: () => [LIST[3]], bin: () => [item('z', 'gone.txt', { trash: true })], everything: () => ({ stamp: 1, items: LIST }), folders: () => [LIST[0]], work: () => work, formats: () => [], shares: () => [], read: () => new TextEncoder().encode('早晨'),
  'drive.state': () => ({ on: true, at: 'S:', letter: 'S:', letters: ['T:'], auto: false, can: true, kind: 'windows', limit: 50e6 }),
};
const show = (v: unknown) => { const el = document.createElement('div'); document.body.append(el); render(v as any, el); return el; };
const settle = () => new Promise((r) => { setTimeout(r, 30); });
beforeEach(async () => {
  document.body.replaceChildren(); location.hash = '#/files'; settings.set({ look: 'modern', language: 'en', onboarded: true } as any); asked = []; work = [];
  state = { signedIn: true, email: 'a@b.co', host: { kind: 'device' }, device: { id: 'd', name: 'PC', kind: 'windows' }, devices: [], copies: 2, can: { folder: true, drive: true, disk: true }, ready: {}, places: [], here: { bytes: 1, parts: 1 }, sync: { state: 'idle', at: 0, done: 0, total: 0, errors: [], holes: 0 } };
  useDoor({ call: async (op, o) => { asked.push([op, o]); const f = answers[op]; return f ? { value: f(o) } : { value: {} }; }, on: (n, f) => { ears.set(n, f); return () => {}; } });
  startState(); await settle(); ears.get('state')?.(state); ears.get('files')?.({ stamp: Math.random() }); await settle();
});

describe('settings that travel with the account', () => {
  const back = (o: any) => { ears.get('state')?.({ ...state, locked: true }); ears.get('state')?.({ ...state, ...o }); };
  it('keeps a choice made just before the app was closed, and takes the rest from the account', async () => {
    back({ settings: { theme: 'light', language: 'en' } }); expect(settings.get().theme).toBe('light');
    settings.set({ theme: 'dark' } as any); back({ settings: { theme: 'light', language: 'yue' } });
    expect(settings.get()).toMatchObject({ theme: 'dark', language: 'yue' });
    await new Promise((r) => { setTimeout(r, 2700); }); expect(asked.filter(([op]) => op === 'settings').at(-1)![1]).toMatchObject({ theme: 'dark', language: 'yue' });
    back({ settings: { theme: 'light', language: 'en' } }); expect(settings.get().theme).toBe('light'); // It arrived, so a later change elsewhere counts.
  });
  it('does not carry a waiting choice into another account', () => {
    back({ settings: { theme: 'light' } }); settings.set({ theme: 'dark' } as any);
    back({ email: 'other@b.co', settings: { theme: 'light' } }); expect(settings.get().theme).toBe('light');
  });
});

describe('the explorer', () => {
  it('shows folders and files, and never reads a name as page code', async () => {
    show(folderPage('root')); await settle(); const el = show(folderPage('root')), text = el.textContent!;
    for (const n of ['Trip', 'Rent.pdf', '早晨.txt', '<b>odd</b>.jpg']) expect(text).toContain(n); expect([...el.querySelectorAll('b')].map((b) => b.textContent)).not.toContain('odd'); expect(el.querySelector('.f-name b')).toBeNull();
    expect(el.querySelectorAll('.f-tile')).toHaveLength(4);
  });
  it('keeps every action in the plain look', async () => {
    const names = () => menuFor([LIST[1] as any], 'files', 'root').map((m: any) => m.label ?? '').filter(Boolean); const modern = names(); settings.set({ look: 'plain' } as any); expect(names()).toEqual(modern); expect(modern.length).toBeGreaterThan(10);
    show(folderPage('root')); await settle(); expect(show(folderPage('root')).querySelector('.f-tools')).toBeTruthy();
  });
  it('lets go of a pick when another folder is opened', async () => {
    show(folderPage('root')); await settle(); show(folderPage('root')); pick.set(['a']); expect(show(folderPage('root')).querySelector('.f-picked')).toBeTruthy();
    show(folderPage('f')); await settle(); expect(show(folderPage('f')).querySelector('.f-picked')).toBeNull();
  });
  it('finds by words and notes', async () => {
    location.hash = '#/search'; const names = async () => { show(searchPage()); for (let i = 0; i < 8; i++) await settle(); return show(searchPage()).textContent!; };
    find.regex = false; find.text = 'greeting'; expect(await names()).toContain('早晨.txt'); expect(await names()).not.toContain('Rent.pdf');
find.text = '';
  });
  it('draws the other lists', async () => { for (const [v, n] of [[homePage, 'Rent.pdf'], [() => listPage('starred'), 'odd'], [binPage, 'gone.txt']] as [() => unknown, string][]) { show(v()); await settle(); expect(show(v()).textContent).toContain(n); } });
});
describe('getting in', () => {
  it('brings another device to the host with the email and without the password', () => {
    expect(inviteLink('http://192.168.1.5:8787', 'a+b@c.co')).toBe('http://192.168.1.5:8787/#in=a%2Bb%40c.co'); expect(readInvite('#in=a%2Bb%40c.co')).toBe('a+b@c.co');
    for (const b of ['http://localhost:8787', 'http://127.0.0.1', 'nonsense']) expect(inviteLink(b, 'a@b.co')).toBe(''); for (const h of ['#in=<b>@x', '#in=%', '#/home', '#in=ab']) expect(readInvite(h)).toBe('');
    ears.get('state')!({ ...state, host: { kind: 'own', base: 'http://192.168.1.5:8787' } }); addDevice(); expect(document.querySelector('.f-qr path')!.getAttribute('d')!.length).toBeGreaterThan(200); expect(document.body.textContent).toContain('192.168.1.5');
  });
  it('keeps the room of the filters while something is picked, so the second press of a double click lands', async () => {
    show(folderPage('root')); await settle(); pick.set(['a', 'c']); const el = show(folderPage('root')), b = el.querySelector('.f-bars')!; expect(b.classList.contains('picked')).toBe(true); expect(b.querySelector('.f-filters')).toBeTruthy(); expect(b.querySelector('.f-picked')).toBeTruthy(); pick.clear();
  });
  it('covers everything until someone is signed in, and while it is locked', () => {
    expect(open()).toBe(true); expect(cover()).toBeNull(); ears.get('state')!({ ...state, signedIn: false }); expect(show(cover()).querySelector('input[type=password]')).toBeTruthy();
    ears.get('state')!({ ...state, locked: true }); expect(show(cover()).textContent).toContain('a@b.co'); expect(open()).toBe(false);
  });
  it('opens the files from a storage place when the host is gone', async () => {
    ears.get('state')!({ ...state, signedIn: false }); let el = show(cover()); const press = (t: string) => { const b = [...el.querySelectorAll('button, md-text-button, md-filled-button, md-filled-tonal-button')].find((x) => x.textContent!.includes(t)); if (!b) throw new Error(t + ' not in: ' + el.textContent); (b as HTMLElement).click(); el = show(cover()); };
    press('I have an account'); press('I forgot it'); press('The host is gone'); expect(el.querySelector('#gate-token')).toBeTruthy();
    for (const [id, v] of [['gate-email', 'a@b.co'], ['gate-token', 'gho_x'], ['gate-sheet', 'AAAA'], ['gate-password', 'purple otters dance 41']]) { const i = el.querySelector<HTMLInputElement>(`#${id}`)!; i.value = v; i.dispatchEvent(new Event('input')); }
    press('Open my files'); await settle(); expect(asked.find(([op]) => op === 'fromPlace')![1]).toMatchObject({ email: 'a@b.co', sheet: 'AAAA', host: { kind: 'device' }, place: { kind: 'github', token: 'gho_x' } });
  });
  it('says every refusal of the storage in Cantonese too', () => {
    const table = JSON.parse(readFileSync('src/yue.json', 'utf8')), plain = (t: string) => t.replace(/\$?\{[^{}]*\}/g, '{}'), have = new Set(Object.keys(table).map(plain)), missing: string[] = [];
    for (const at of readdirSync('../core/src', { recursive: true, encoding: 'utf8' })) if (at.endsWith('.js')) for (const m of readFileSync(`../core/src/${at}`, 'utf8').matchAll(/(?:PlaceError|AccountError|WrongPassword|Error|\bno)\((?:'[a-z-]+', )?(?:'([A-Z][^'\n]+[.?!])'|`([A-Z][^`\n]+[.?!])`)/g)) { const t = plain((m[1] ?? m[2]).replace(/\\\\/g, '\\')); if (!have.has(t)) missing.push(`${at}: ${t}`); }
    expect(missing).toEqual([]);
  });
  it('makes passwords that are long and never the same', () => { const l = new Set(Array.from({ length: 50 }, makePassword)); expect(l.size).toBe(50); for (const p of l) expect(p.length).toBeGreaterThan(20); });
});
describe('how many copies there are', () => {
  it('tells how many repositories a place at Docker Hub has, what each holds, and what comes next', async () => {
    const repo = (name: string, tags: number, open?: boolean) => ({ name, web: `https://hub.docker.com/r/${name}`, tags, parts: tags, open, settings: `https://hub.docker.com/repository/docker/${name}/settings` }), one = 'sam/material-storage-files', base = { id: 'h', kind: 'dockerhub', user: 'sam', repo: 'material-storage-files', away: false, off: false, bytes: 1, parts: 1 };
    const said = async (p: any) => { ears.get('state')!({ ...state, places: [{ ...base, ...p }] }); const d = show(placesPage()); await settle(); return d; }, more = { limit: 1000, from: 800, waits: [], next: `${one}_more-3` };
    let d = await said({ repos: { ...more, list: [repo(one, 801, true), repo(`${one}_more-2`, 1, true)] } }), t = d.querySelector('.f-repos')!.textContent!; expect(t).toContain('2 repositories'); expect(t).toContain('801 tags'); expect(t).toContain('1 tag'); expect(t).toContain('From 800 tags on'); expect(t).toContain(`${one}_more-3`); expect([...d.querySelectorAll<HTMLAnchorElement>('.f-repos a')].map((a) => a.href)).toEqual([`https://hub.docker.com/r/${one}`, `https://hub.docker.com/r/${one}_more-2`]); expect(d.querySelector<HTMLDetailsElement>('.f-repos')!.open).toBe(false);
    d = await said({ repos: { ...more, list: [repo(one, 801, true), repo(`${one}_more-2`, 1, false)] } }); t = d.querySelector('.f-repos')!.textContent!; expect(t).toContain('1 tag, private'); expect(t).toContain('Make public'); expect(t).toContain('Settings of material-storage-files_more-2');
    d = await said({ repos: { ...more, waits: ['Old phone'], list: [repo(one, 1200, true)] } }); t = d.querySelector('.f-repos')!.textContent!; expect(t).toContain('Old phone'); expect(t).toContain('first one for now'); expect(t).not.toContain('From 800');
    d = await said({ kind: 'quay', repos: { waits: [], list: [repo(one, 1200)] } }); expect(d.querySelector('.f-repos')!.textContent!).toContain('Quay.io makes every new repository private');
    d = await said({ trouble: { message: `The repository ${one}_more-2 is missing at Docker Hub. The parts that lay there cannot be read.`, code: 'repo-missing', repo: `${one}_more-2`, n: 2 } }); expect(d.textContent).toContain('is missing at Docker Hub'); expect(d.querySelector('.f-repos')).toBeNull();
  });
  it('counts only places that this device reaches and that take every file', async () => {
    const safe = (at: string[]) => ({ files: 3, waiting: 0, short: 0, failed: 0, fails: [], unknown: 0, spread: 0, open: 0, least: at.length, checked: true, places: at, everywhere: at, used: at, spreadAt: [], since: Date.now(), batch: null, finished: null, mark: 1 });
    const said = async (...l: any[]) => { ears.get('state')!({ ...state, copies: 1, places: l, standing: { ...safe(l.filter((p) => !p.away && p.kind !== 'radicle').map((p) => p.id)) } }); show(homePage()); await settle(); return [show(statusLine()).textContent!, show(homePage()).textContent!]; };
    const folder = { ...PLACE, id: 'f', kind: 'folder', dir: 'E:\\Box' }, elsewhere = { ...folder, id: 'e', away: true }, stars = { ...PLACE, id: 'r', kind: 'radicle' };
    let [line, home] = await said(folder, elsewhere, stars); expect(line).toContain('All 3 files are safe'); expect(home).toContain('At the folder Box, today'); expect(home).not.toContain('Radicle');
    [line, home] = await said(elsewhere, stars); expect(line).toContain('Only on this device'); expect(home).not.toContain('safe');
    expect((await said(folder, PLACE))[1]).toContain('At the folder Box and GitHub, today');
  });
});
describe('places and the drive', () => {
  it('says so when there is only one copy, and names what is wrong', () => {
    expect(show(placesPage()).textContent).toContain('only on this device'); ears.get('state')!({ ...state, places: [{ ...PLACE, trouble: { message: 'Sign in again.', signIn: true } }] }); expect(show(placesPage()).textContent).toMatch(/GitHub/); expect(me().places).toHaveLength(1);
  });
  it('tells where the drive is and what Windows allows', async () => { show(drivesPage()); await settle(); const t = show(drivesPage()).textContent!; expect(t).toContain('S:'); expect(t).toContain('50 MB'); });
});
describe('transfers through a VPN', () => {
  const F = { id: 'v', name: 'Zurich', kind: 'wireguard', proto: 'UDP', server: '198.51.100.24:51820', user: false, added: 1 }, O = { ...F, id: 'o', name: 'Toronto', kind: 'openvpn', user: true }, now = { state: 'off', why: '', code: '', server: '', since: 0, sent: 0, got: 0 };
  const tell = (v: any) => ears.get('state')!({ ...state, vpn: { can: true, use: 'v', up: true, down: true, list: [F, O], now, ...v } });
  it('says in words how it goes, and that nothing goes out beside it', () => {
    tell({ now: { ...now, state: 'connected', since: Date.now() - 65_000 } }); let t = show(vpnPage()).textContent!; expect(t).toContain('Connected'); expect(t).toContain('0:01:05'); expect(t).toContain('Zurich');
    tell({ now: { ...now, state: 'reconnecting' } }); expect(show(vpnPage()).textContent).toContain('Transfers wait'); tell({ now: { ...now, state: 'failed', why: 'Wrong.' } }); t = show(vpnPage()).textContent!; expect(t).toContain('Wrong.'); expect(t).toContain('Nothing goes out beside it');
    tell({ use: null }); expect(show(vpnPage()).textContent).toContain('Not in use');
  });
  it('chooses a file with one press, and lets go of it with another', async () => { tell({}); const r = [...show(vpnPage()).querySelectorAll<HTMLElement>('[role="radio"]')]; expect(r.map((x) => x.getAttribute('aria-checked'))).toEqual(['true', 'false']); r[1].click(); r[0].click(); await settle(); expect(asked.filter(([op]) => op === 'vpn.use')).toEqual([['vpn.use', { id: 'o' }], ['vpn.use', { id: null }]]); });
  it('reads files before they are kept, asks for a password only where one is needed, and says what cannot work', async () => {
    answers['vpn.read'] = ({ files }: any) => files.map((f: any) => f.name.endsWith('.der') ? { file: f.name, name: 'x', ok: false, why: 'This is not a connection file.' } : { file: f.name, name: 'Toronto', ok: true, kind: 'openvpn', proto: 'UDP', server: 's:1', user: true, left: ['up'] });
    addVpn(['t.ovpn', 'n.der'].map((name) => ({ name, size: 1, arrayBuffer: async () => new ArrayBuffer(1) }) as any)); await vi.waitFor(() => expect(document.querySelectorAll('.f-vpn-new')).toHaveLength(2)); const m = document.querySelector('.sheet')!; expect(m.textContent).toContain('1 line was left out'); expect(m.textContent).toContain('not a connection file'); expect(m.querySelectorAll('.f-vpn-new')).toHaveLength(2);
    [...m.querySelectorAll<HTMLElement>('.btn, md-filled-button, button')].find((b) => b.textContent!.trim() === 'Add the file')!.click(); await settle(); expect(document.querySelector('.sheet')!.textContent).toContain('needs its user name and password'); expect(asked.some(([op]) => op === 'vpn.add')).toBe(false);
  });
});
describe('the bar of running work', () => {
  it('names what runs, counts what waits, and pauses it', async () => {
    start(); const w = { kind: 'in', unit: 'bytes', total: 100, title: 'Trip' };
    ears.get('work')!(work = [{ ...w, id: '1', state: 'running', done: 25 }, { ...w, id: '2', state: 'waiting', done: 0, title: 'Second' }, { ...w, id: '3', state: 'done', done: 100, ended: 5 }]);
    expect(allWork()).toHaveLength(2); const el = show(workBar(false)); expect(el.querySelector('.work-more')?.textContent).toContain('1 running, 1 waiting'); expect(el.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')).toBe('25');
    el.querySelector<HTMLElement>('[aria-label="Pause: Trip"], [label="Pause: Trip"]')!.click(); await settle(); expect(asked.some(([op, o]) => op === 'work.pause' && o.id === '1')).toBe(true);
    expect(show(activityView()).textContent).toContain('Trip'); expect(show(statusLine()).textContent).toContain('a@b.co'); ears.get('work')!([]);
  });
});
