// More info, the dots, and the question whether the app can go: what they say in each case, with a pretend engine.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'lit';
// @ts-ignore plain JavaScript
import { missing } from '../../scripts/parity.mjs';
import { useDoor } from '../src/files/client';
import { start as startState } from '../src/files/state';
import { start as startSafety, wordFor } from '../src/files/safety';
import { folderPage, clearFilters } from '../src/files/view';
import { homePage, listPage, photosPage, searchPage, find } from '../src/files/pages';
import { detailsPanel, detailsSheet } from '../src/files/details';
import { menuFor } from '../src/files/actions';
import { openLeave } from '../src/files/leave';
import { keepSheet } from '../src/files/auth';
import { FILE_ITEMS } from '../src/files/settings-items';
import { placesPage } from '../src/files/places-page';
import { copiesView } from '../src/files/copies';
import { dot, dotPicture, hear, NAMES } from '../src/files/dot';
import * as pick from '../src/files/pick';
import { contextMenu } from '../src/ui';
import { settings } from '../src/settings';

const NOW = Date.UTC(2026, 5, 1, 18, 5), MB = 1e6, G = { id: 'g', kind: 'github', owner: 'me', repo: 'r', away: false, off: false, bytes: 1, parts: 1 } as any, D = { ...G, id: 'd', kind: 'dockerhub', user: 'me' } as any;
const calm = { files: 4, waiting: 0, short: 0, failed: 0, fails: [], unknown: 0, spread: 0, open: 0, least: 2, checked: true, places: ['g', 'd'], everywhere: ['g', 'd'], used: ['g', 'd'], spreadAt: [], since: NOW, batch: null, finished: null, mark: 1 }, IDLE = { state: 'idle', at: 0, done: 0, total: 0, errors: [], holes: 0 };
const state = (o: object = {}) => ({ signedIn: true, email: 'a@b.co', host: { kind: 'device' }, device: { id: 'd', name: 'PC', kind: 'ios' }, devices: [], copies: 2, can: {}, ready: {}, here: { bytes: 1, parts: 1 }, places: [G, D], sync: IDLE, standing: calm, key: null, ...o }) as any;
const item = (id: string, name: string, stand: object | undefined, o: object = {}) => ({ id, kind: 'file', name, parent: 'root', trash: false, star: false, color: '', note: '', tags: [], size: 612 * MB, mtime: NOW, versions: 1, version: `v${id}`, stand, here: true, path: [], ...o }) as any;
const SAFE = { s: 'safe', at: ['g', 'd'], done: true, size: 612 * MB, sent: 612 * MB, t: 1 }, SEND = { s: 'send', at: [], place: 'g', share: 0.31, parts: 3, of: 10, size: 612 * MB, sent: 190 * MB, t: 1 }, WAIT = { s: 'wait', at: [], size: 612 * MB, sent: 0, t: 1 }, FAIL = { s: 'fail', at: [], why: { place: 'g', reason: 'refused' }, size: 612 * MB, sent: 0, t: 1 };
const SUM = { files: 15, open: 3, unknown: 0, spread: 0, at: [], up: 12, go: 0, not: 3, bad: 0, sent: 80, size: 100, kept: { g: 15, d: 12 }, t: 1 };
const LIST = [item('f', 'Trip', { ...SUM, dot: 'not' }, { kind: 'folder', size: 0 }), item('a', 'Train window.mp4', SEND), item('b', 'Lake.jpg', SAFE), item('c', 'Plan.txt', WAIT), item('e', 'Odd.bin', FAIL), item('n', 'Small.txt', { ...SEND, share: undefined, sent: 0 })];
const AT = { parts: 3, of: 10, bytes: 310, size: 1000, here: false, safe: false, known: true }, full = (x: any) => ({ ...x, inside: { size: 9, files: 15, folders: 1 }, where: { packs: 10, here: 10, places: {}, each: { g: AT, d: { ...AT, parts: 0, bytes: 0 } } } });
let now: any, asked: [string, any][] = [], leave: any; const ears = new Map<string, (v: any) => void>();
const YES = { yes: true, why: [], files: 128, places: ['g'], key: { how: 'typed', at: NOW }, way: { by: 'key', sign: ['g'] }, gone: { chats: 2, downloads: 0, face: true } }, NO = { ...YES, yes: false, key: null, why: [{ code: 'waiting', n: 3, bytes: 12 * MB }, { code: 'key' }] };
const answers: Record<string, (o: any) => unknown> = {
  state: () => now, list: () => ({ folder: item('root', '', undefined, { kind: 'folder', parent: null }), path: [], items: LIST }), recent: () => LIST, starred: () => LIST, bin: () => [], everything: () => ({ items: LIST }), work: () => [], shares: () => [], folders: () => [], item: ({ id }) => full(LIST.find((x) => x.id === id)), read: () => new Uint8Array(1), leave: () => leave,
  about: () => ({ files: 15, folders: 1, size: 1224 * MB, versions: 17, kinds: { mp4: 12, '': 3 }, newest: NOW, oldest: NOW - 864e5, in: [{ id: 'root', name: '' }], stand: SUM }), 'sync.files': () => ({ sending: { count: 1, items: [LIST[1]] }, waiting: { count: 0, items: [] }, failed: { count: 0, items: [] }, finished: [] }),
  'key.check': ({ sheet }) => { if (sheet !== 'right') throw new Error('no'); now = state({ key: { how: 'typed', at: NOW } }); leave = YES; return {}; }, 'key.new': () => ({ sheet: 'NEWK EYNE' }), 'key.have': ({ yes }) => { now = state({ key: yes ? { how: 'said', at: NOW } : null }); return {}; },
};
const settle = (n = 40) => new Promise((r) => { setTimeout(r, n); }), show = (v: unknown, el = document.body.appendChild(document.createElement('div'))) => { render(v as any, el); return el; }, page = async (f: () => unknown) => { show(f()); await settle(); return show(f()); };
const marks = (el: ParentNode, id: string) => [...el.querySelectorAll<HTMLElement>(`[data-key="${id}"] .dot`)], press = (el: ParentNode, label: string) => { const b = [...el.querySelectorAll<HTMLElement>('button, md-filled-button, md-filled-tonal-button, md-outlined-button, md-text-button')].find((x) => x.textContent!.replace(/\s+/g, ' ').trim().endsWith(label)); if (!b) throw new Error(`no ${label}`); b.click(); };
let begun = false;
beforeEach(async () => {
  document.querySelectorAll('body > :not(.toast-host), .toast').forEach((x) => x.remove()); localStorage.clear(); settings.set({ look: 'modern', language: 'en', onboarded: true } as any); asked = []; pick.clear(); clearFilters(); now = state(); leave = NO; hear({ t: 0, all: true });
  ears.clear(); useDoor({ call: async (op, o) => { asked.push([op, o]); try { return { value: await answers[op]?.(o) ?? {} }; } catch (e) { return { failed: { message: (e as Error).message } } as any; } }, on: (n, f) => { ears.set(n, f); return () => {}; } });
  if (!begun) { startSafety(); begun = true; } startState(); await settle(); ears.get('state')!(now); ears.get('files')!({ stamp: 1 }); await settle();
});

describe('the dots', () => {
  it('stand beside every file and folder, one each, in every list, and each state has its own shape and name', async () => {
    find.text = 'a'; const pages: [string, () => unknown, string[]][] = [['folder', () => folderPage('root'), ['f', 'a', 'b', 'c', 'e']], ['recent', () => listPage('recent'), ['f', 'a', 'b', 'c', 'e']], ['starred', () => listPage('starred'), ['a', 'b']], ['home', homePage, ['a', 'b']], ['photos', photosPage, ['a', 'b']], ['search', searchPage, ['a', 'b']]];
    for (const [name, f, ids] of pages) { const el = await page(f); for (const id of ids) expect(marks(el, id), `${name} ${id}`).toHaveLength(1); }
    find.text = ''; const el = await page(() => folderPage('root')), of = (id: string) => marks(el, id)[0];
    expect(['f', 'a', 'b', 'c', 'e'].map((id) => of(id).getAttribute('aria-label'))).toEqual(['Not yet', 'On its way', 'Uploaded', 'Not yet', 'Needs you']); const shapes = ['a', 'b', 'c', 'e'].map((id) => of(id).querySelector('svg')!.innerHTML.replace(/<!--.*?-->/g, '')); expect(new Set(shapes).size).toBe(4); expect(of('b').title).toBe('Uploaded');
    expect(el.querySelector('.f-tile[data-key=a]')!.getAttribute('aria-label')).toContain('On its way');
  });
  it('a circle is a progress bar with the share the place accepted, and says nothing while nobody knows it', async () => {
    const el = await page(() => folderPage('root')), a = marks(el, 'a')[0], n = marks(el, 'n')[0]; expect([a.getAttribute('role'), a.getAttribute('aria-valuenow'), a.querySelector('.run')!.getAttribute('stroke-dasharray')]).toEqual(['progressbar', '31', '31.0 200']);
    expect(n.getAttribute('role')).toBe('progressbar'); expect(n.hasAttribute('aria-valuenow')).toBe(false); expect(n.querySelector<HTMLElement>('.run')!.style.display).toBe('none'); expect(el.querySelectorAll('.dot[aria-live], f-mark [role=status]')).toHaveLength(0);
  });
  it('only the dot that changed is drawn again, without asking for the list or drawing the page', async () => {
    const el = await page(() => folderPage('root')), before = asked.length, turn = marks(el, 'a')[0].querySelector('.turn'), changed: Node[] = [], w = new MutationObserver((l) => changed.push(...l.map((m) => m.target))); w.observe(el, { subtree: true, childList: true, attributes: true, characterData: true });
    ears.get('dots')!({ t: 2, items: [['a', { ...SEND, share: 0.62, sent: 380 * MB, t: 2 }]] }); await settle(); w.disconnect(); expect(marks(el, 'a')[0].getAttribute('aria-valuenow')).toBe('62'); expect(marks(el, 'a')[0].querySelector('.turn'), 'the arrow turns on').toBe(turn); expect(el.querySelector('[data-key=a] .f-st')!.textContent).toContain('Sending 62%');
    expect(changed.length).toBeGreaterThan(0); for (const n of changed) expect((n.nodeType === 1 ? (n as Element) : n.parentElement!).closest('[data-key]')!.getAttribute('data-key')).toBe('a'); expect(asked.length).toBe(before);
    ears.get('dots')!({ t: 3, items: [['a', { ...SAFE, dot: 'up', t: 3 }]] }); expect(marks(el, 'a')[0].getAttribute('aria-label')).toBe('Uploaded'); show(folderPage('root'), el); expect(marks(el, 'a')[0].getAttribute('aria-label'), 'an older list does not undo it').toBe('Uploaded');
    ears.get('dots')!({ t: 4, all: true }); show(folderPage('root'), el); await settle(); expect(asked.slice(before).some(([op]) => op === 'list'), 'so much changed that the list is asked for again').toBe(true);
  });
  it('full is not safe: the circle stays until the engine says so', () => { const el = show(dot(item('z', 'z', { s: 'list', at: [], place: 'g', share: 1, t: 1 }))); expect(el.querySelector('.dot')!.getAttribute('aria-label')).toBe('On its way'); expect(el.querySelector('.dot')!.getAttribute('aria-valuenow')).toBe('99'); });
  it('stay apart in the plain look, for people who see fewer colours and with less motion', () => {
    settings.set({ look: 'plain' } as any); const t = (['up', 'not', 'bad', 'check'] as const).map((d) => show(dotPicture(d)).textContent!.trim()); expect(new Set(t).size).toBe(4); expect(t.every(Boolean)).toBe(true); expect(show(dotPicture('go', 0.5)).querySelector('.run')).not.toBeNull();
    const css = readFileSync('src/styles/files.css', 'utf8'); expect(css).toMatch(/prefers-reduced-motion: reduce\) \{ \.dot \.turn \{ animation: none/); expect(css).toMatch(/data-motion=reduced\] \.dot \.turn/); expect(css, 'the circle still fills').not.toMatch(/\.dot \.run[^{}]*\{[^}]*(display|visibility)/);
    const own = readFileSync('public/plain.css', 'utf8'); expect(own, 'the plain look has a stylesheet of its own, and a picture without a size fills the page').toMatch(/\.dot \{[^}]*width: 18px/); expect(own).toMatch(/\.dot svg \{[^}]*width: 100%[^}]*fill: none/);
    settings.set({ look: 'modern', language: 'yue' } as any); expect([NAMES.up(), NAMES.go(), NAMES.not(), NAMES.bad()]).toEqual(['上載咗', '送緊', '未上載', '要你幫手']);
  });
  it('a list can be filtered by them, and a folder stays when one of its files fits', async () => {
    const el = await page(() => folderPage('root')), pickState = async (v: string) => { const s = [...el.querySelectorAll<any>('mr-select')].find((x) => /Upload/.test(x.label ?? x.getAttribute('label') ?? x.getAttribute('aria-label') ?? x.textContent))!; s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); await settle(); show(folderPage('root'), el); return [...el.querySelectorAll('.f-tile')].map((x) => (x as HTMLElement).dataset.key); };
    expect(await pickState('up')).toEqual(['f', 'b']); expect(await pickState('go')).toEqual(['n', 'a']); expect(await pickState('not')).toEqual(['f', 'c']); expect(await pickState('bad')).toEqual(['e']);
  });
  it('explains itself once where a person first meets it', async () => { const el = await page(() => folderPage('root')); expect(el.querySelector('.dot-first')!.textContent!.replace(/\s+/g, ' ')).toMatch(/Uploaded.*On its way.*Not yet.*Needs you/); press(el.querySelector('.dot-first')!, 'Got it'); show(folderPage('root'), el); expect(el.querySelector('.dot-first')).toBeNull(); expect(localStorage.getItem('material-storage.dots.v1')).toBe('yes'); });
  it('the sheet behind the line has them too', () => { const el = show(copiesView(() => {})); return settle().then(() => { show(copiesView(() => {}), el); expect(el.querySelector('li[data-key=a] .dot.is-go')).not.toBeNull(); }); });
});

describe('More info', () => {
  const text = (e: Element) => e.textContent!.replace(/\s+/g, ' ');
  it('is high up in the first level of every menu, and the menu says what it is about', () => {
    for (const l of [[LIST[1]], [LIST[0]], LIST]) { const m = menuFor(l, 'files'), i = m.findIndex((x) => x.label === 'More info'); expect(i).toBeGreaterThanOrEqual(0); expect(i).toBeLessThan(2); expect(m[i].group).toBeUndefined(); expect(m.filter((x) => x.icon === 'info')).toHaveLength(1); }
  });
  it('the head of a menu has the dot', async () => { const el = await page(() => folderPage('root')); el.querySelector('[data-key=a] .f-dots')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); const m = document.querySelector('.context-menu')!; expect(m.querySelector('.menu-about')!.textContent).toContain('Train window.mp4'); expect(m.querySelector('.menu-about .is-go')).not.toBeNull(); contextMenu(0, 0, []); });
  it('shows one file: a large circle with the amounts, whether it is safe, the facts, each place and what the dots mean', async () => {
    detailsSheet(LIST[1]); await settle(); await settle(); const s = document.querySelector('.f-details')!, t = text(s), big = s.querySelector('.dot-big')!; expect(big.textContent).toContain('31% uploaded'); expect(big.textContent).toMatch(/190(\.0)? MB of 612(\.0)? MB accepted|181\.\d MB of 58\d\.\d MB accepted/); expect(big.querySelector('[role=progressbar]')!.getAttribute('aria-valuenow')).toBe('31');
    for (const x of ['Is this file safe?', 'Not safe yet', 'Kind', 'Video, MP4', 'Size', 'Changed', 'In', 'Versions', 'Where it is', '3 of 10 parts, 31%', 'What the dots mean', 'Can I delete the app from this phone?']) expect(t, x).toContain(x); expect([...s.querySelectorAll('.f-fact .dot')].map((d) => d.getAttribute('aria-label'))).toEqual(['On its way', 'Not yet']);
    expect(missing('PhoneMoreInfo', t)).toEqual([]);
  });
  it('shows a folder with its counts, and how many are complete at each place', async () => { detailsSheet(LIST[0]); await settle(); await settle(); const t = text(document.querySelector('.f-details')!); for (const x of ['12 uploaded, 3 not yet', 'Are these files safe?', 'Not yet', 'All complete', '12 of 15 complete']) expect(t, x).toContain(x); expect([...document.querySelectorAll('.f-details .f-fact .dot')].map((d) => d.getAttribute('aria-label'))).toEqual(['Uploaded', 'Not yet']); });
  it('shows many together', async () => {
    pick.show(LIST, 'x'); pick.set(['a', 'b', 'f']); show(detailsPanel(LIST)); await settle(); const t = text(show(detailsPanel(LIST))); for (const x of ['3 picked', '12 uploaded, 3 not yet', '15 files, 1 folder', 'MP4 12, no ending 3', '12 of 15 complete', '17', 'My files']) expect(t, x).toContain(x); expect(asked.find(([op]) => op === 'about')![1]).toEqual({ ids: expect.arrayContaining(['a', 'b', 'f']) });
  });
});

describe('the check of every part', () => {
  it('says what is copied again, what has no good copy, and what could not be checked', async () => {
    const said = async (r: object) => { document.querySelectorAll('.toast').forEach((x) => x.remove()); ears.get('checked')!(r); await settle(); return [...document.querySelectorAll('.toast')].map((x) => x.textContent).join(' '); };
    expect(await said({ bad: 0, lost: 0, unread: 0 })).toContain('Every part is there and opens.'); let t = await said({ bad: 2, lost: 0, unread: 0 }); expect(t).toContain('2 parts did not open. They are being copied again.'); expect(t).not.toContain('no good copy');
    t = await said({ bad: 1, lost: 1, unread: 0 }); expect(t).toContain('One part did not open, and no good copy of it was found.'); expect(t).not.toContain('copied again'); t = await said({ bad: 0, lost: 0, unread: 3 }); expect(t).toContain('3 parts could not be checked, because a place did not answer.'); expect(t).not.toContain('Every part is there');
    settings.set({ language: 'yue' } as any); expect(await said({ bad: 3, lost: 1, unread: 1 })).toMatch(/有 2 份打唔開，而家重新抄緊。 有 1 份打唔開，亦搵唔到好嘅副本。 有 1 份檢查唔到/);
  });
});

describe('Can I delete the app?', () => {
  const sheet = async () => { openLeave(); await settle(); await settle(); return document.querySelector<HTMLElement>('.leave-sheet')!; }, text = (e: Element) => e.textContent!.replace(/\s+/g, ' ');
  it('says in which drive something is missing, and leads to that drive', async () => {
    const d = (id: string, name: string, places: any[]) => ({ id, name, color: '', icon: '', open: true, waiting: 0, places });
    now = state({ drive: 'one', drives: [d('one', '', [{ ...G, shared: false }]), d('two', 'Photos <1>', [{ ...D, shared: false }])] }); ears.get('state')!(now); leave = { ...NO, why: [{ code: 'waiting', n: 3, drive: 'two' }, { code: 'answer', places: ['d'], drive: 'two' }, { code: 'waiting', n: 1, drive: 'one' }, { code: 'key', drive: 'one' }] };
    const el = await sheet(), l = [...el.querySelectorAll('.leave-list')][0].querySelectorAll('li'), names = [...l].map((x) => [...x.querySelectorAll('[data-user-text]')].map((y) => y.textContent));
    expect(names).toEqual([['Photos <1>'], ['Photos <1>'], ['My drive'], []]); expect(text(l[1])).toContain('Docker Hub did not answer'); expect(text(l[2])).toContain('See them'); expect(text(l[2])).not.toContain('Open this drive');
    asked = []; press(l[0], 'Open this drive'); await settle(); expect(asked).toContainEqual(['drives.show', { id: 'two' }]); expect(location.hash).toBe('#/places'); expect(document.querySelector('.leave-sheet')).toBeNull();
  });
  it('says No with exactly what is missing, and the key can be checked by typing it', async () => {
    const s = await sheet(); let t = text(s); const no = t; for (const x of ['No, not yet', '2 things are missing.', '3 files are not uploaded yet', 'Your recovery key', 'Do you still have your recovery key?', 'It is not stored or sent.']) expect(t, x).toContain(x); expect(t).not.toContain('Yes, you can');
    const i = s.querySelector<HTMLInputElement>('#leave-key')!; i.value = 'wrong'; i.dispatchEvent(new Event('input')); press(s, 'Check it'); await settle(); expect(s.querySelector('[role=alert]')).not.toBeNull(); i.value = 'right'; i.dispatchEvent(new Event('input')); press(s, 'Check it'); await settle(); ears.get('state')!(now); await settle();
    t = text(s); for (const x of ['Yes, you can', 'All 128 files are at GitHub', 'To get in again you need', 'The sign-in of GitHub', 'You typed it', 'Face ID', '2 chats with models', 'Offload App']) expect(t, x).toContain(x); expect(JSON.stringify(localStorage)).not.toContain('right'); expect(missing('PhoneLeave', `${no} ${t}`)).toEqual([]);
  });
  it('asks the engine when it opens and when it is told to look, never in a circle', async () => { const s = await sheet(), n = () => asked.filter(([op]) => op === 'leave').length; expect(n()).toBe(1); ears.get('state')!(state({ sync: { ...IDLE, state: 'working' }, standing: { ...calm, mark: 5 } })); ears.get('files')!({ stamp: 9 }); await settle(); expect(n()).toBe(1); ears.get('state')!(state({ standing: { ...calm, mark: 6 } })); await settle(200); expect(n(), 'once more when the sending came to rest').toBe(2); ears.get('files')!({ stamp: 10 }); await settle(); expect(n()).toBe(2); press(s, 'Look again'); await settle(); expect(n()).toBe(3); });
  it('a lost key: an account of this device gets a new one, which is shown once', async () => { const s = await sheet(); press(s, 'No'); await settle(); expect(text(s)).toContain('The old one stops working.'); press(s, 'Make a new one'); await settle(); expect(document.querySelector('.leave-sheet')).toBeNull(); expect(show(keepSheet()).textContent).toContain('NEWK'); });
  it('has words in both languages for everything that can be missing', async () => {
    const codes = ['place', 'inside', 'resting', 'failed', 'waiting', 'work', 'answer', 'checking', 'rest', 'damaged', 'record', 'taken', 'door', 'host', 'key', 'draft', 'kept', 'own'], src = readFileSync('../core/src/leave.js', 'utf8'); for (const c of [...src.matchAll(/code: (?:firm.length \? )?'(\w+)'/g)].map((m) => m[1])) expect(codes, c).toContain(c);
    for (const language of ['en', 'yue']) { settings.set({ language } as any); leave = { ...NO, why: codes.map((code) => ({ code, n: 2, bytes: 5, places: ['g'] })) }; const s = await sheet(), heads = [...s.querySelectorAll('.leave-list b')].slice(0, codes.length).map((b) => b.textContent); expect(new Set(heads).size).toBe(codes.length); if (language === 'yue') expect(heads.every((h) => /[\u4e00-\u9fff]/.test(h!))).toBe(true); document.querySelector<HTMLElement>('.leave-sheet .sheet-close')!.click(); await settle(); }
  });
  it('when looking again fails, the yes from before goes and the reason stands there', async () => {
    leave = YES; const s = await sheet(), was = answers.leave; expect(text(s)).toContain('Yes, you can'); let go!: (e?: Error) => void; answers.leave = () => new Promise((_, no) => { go = no as any; });
    try { press(s, 'Look again'); await settle(); expect(text(s)).toContain('Looking once more. This answer is from before.'); go(new Error('The app did not answer.')); await settle(); const t = text(s); expect(t).toContain('The app did not answer.'); expect(t).not.toContain('Yes, you can'); expect(t).not.toContain('looked at just now'); } finally { answers.leave = was; }
    press(s, 'Try again'); await settle(); expect(text(s)).toContain('Yes, you can'); expect(text(s)).not.toContain('The app did not answer.');
  });
  it('a yes does not stand there while something is on its way, and the next answer comes when it is done', async () => {
    leave = { ...YES, stamp: 5 }; const at = (c: object, o: object = {}) => { now = state({ standing: { ...calm, stamp: 5, ...c }, ...o }); ears.get('state')!(now); ears.get('files')!({ stamp: Math.random() * 100 }); }, n = () => asked.filter(([op]) => op === 'leave').length; at({}); const s = await sheet(); expect(text(s)).toContain('Yes, you can');
    at({ open: 1, waiting: 1, stamp: 6, mark: 8 }, { sync: { ...IDLE, state: 'working' } }); await settle(); let t = text(s); for (const x of ['Not now, something is still on its way', '1 file is not uploaded yet.']) expect(t).toContain(x); for (const x of ['Yes, you can', 'looked at just now']) expect(t).not.toContain(x); expect(s.querySelector('.up-verdict.ok')).toBeNull(); expect(n()).toBe(1);
    leave = { ...YES, stamp: 6, files: 129 }; at({ stamp: 6, mark: 9 }); await settle(200); expect(n()).toBe(2); expect(text(s)).toContain('All 129 files are at GitHub'); expect(text(s)).not.toContain('Not now');
  });
  it('a change that is not being sent is looked at once, and the answer says what it waits for', async () => {
    leave = { ...YES, stamp: 5 }; now = state({ standing: { ...calm, stamp: 5 } }); ears.get('state')!(now); const s = await sheet(), n = () => asked.filter(([op]) => op === 'leave').length; expect(text(s)).toContain('Yes, you can');
    leave = { ...NO, stamp: 6, why: [{ code: 'waiting', n: 1, bytes: MB }] }; now = state({ standing: { ...calm, stamp: 6, open: 1, waiting: 1 } }); ears.get('state')!(now); ears.get('files')!({ stamp: 77 }); await settle(200); expect(text(s)).toContain('1 file is not uploaded yet'); expect(text(s)).toContain('No, not yet'); expect(n()).toBe(2); ears.get('files')!({ stamp: 78 }); await settle(200); expect(n(), 'never in a circle').toBe(2);
  });
  it('names the other accounts on this device, those that were safe elsewhere too, and documents that are not saved', async () => {
    leave = { ...YES, yes: false, why: [{ code: 'draft', n: 1, drafts: [{ id: 'c', name: 'Plan.txt' }] }, { code: 'kept', n: 1, accounts: ['first@b.co'] }], others: [{ email: 'third@b.co', at: NOW }] }; const s = await sheet(), t = text(s);
    for (const x of ['No, not yet', '2 things are missing.', 'A document holds words that are not saved', 'Plan.txt', 'Another account is on this device too', 'first@b.co', 'Sign out here, open that account', 'Safe elsewhere when it signed out', 'third@b.co']) expect(t, x).toContain(x);
    expect([...s.querySelectorAll('[data-user-text]')].map((e) => e.textContent)).toEqual(['Plan.txt', 'first@b.co', 'third@b.co']); press(s, 'Sign out'); await settle(); expect(document.querySelector('.leave-sheet')).toBeNull(); expect(document.body.textContent).toContain('Sign out?'); expect(asked.some(([op]) => op === 'signOut')).toBe(false);
  });
  it('names what the other accounts here lose, and never says "Nothing else" while they do', async () => {
    const none = { chats: 0, downloads: 0, face: false }, close = async () => { document.querySelector<HTMLElement>('.leave-sheet .sheet-close')!.click(); await settle(); };
    leave = { ...YES, gone: { ...none, others: [{ email: 'first@b.co', chats: 2, downloads: 1 }, { email: 'third@b.co' }, { email: 'empty@b.co', chats: 0, downloads: 0 }] }, others: [{ email: 'first@b.co', at: NOW }] }; let s = await sheet(), t = text(s.querySelector('.leave-gone')!);
    for (const x of ['first@b.co: 2 chats with models, 1 download that is not finished', 'third@b.co: Its chats and unfinished downloads go as well, if it has any.']) expect(t, x).toContain(x); expect(t).not.toContain('empty@b.co'); expect(text(s)).not.toContain('Nothing else.'); await close();
    leave = { ...YES, gone: { ...none, others: [], pin: true } }; s = await sheet(); expect(text(s)).toContain('The PIN of the private vault. The next device asks once for its recovery code.'); await close();
    leave = { ...YES, gone: { ...none, others: [], spoiled: [{ id: 'x', name: 'Old.txt' }] } }; s = await sheet(); expect(text(s)).toContain('Old.txt: An older version, or the one in the bin, is damaged on this device'); await close();
    leave = { ...YES, gone: none }; expect(text(await sheet())).toContain('Nothing else.');
  });
  it('More info of a file that is damaged here never says that it can be fetched, and offers to add it again', async () => {
    const was = answers.item, x = item('e', 'Odd.bin', { s: 'fail', at: [], size: MB, sent: 0, t: 1, place: 'g', why: { place: 'g', reason: 'hurt' } }); answers.item = () => ({ ...full(x), where: { packs: 1, here: 0, hurt: 1, places: {}, each: {} } });
    try { ears.get('files')!({ stamp: 31 }); detailsSheet(x); await settle(); await settle(); const s = document.querySelector('.f-details')!, t = text(s); expect(t).toContain('Damaged here, and no good copy is anywhere. Add it again from the original.'); expect(t).not.toContain('Fetched when you open it'); expect([...s.querySelectorAll('md-filled-tonal-button')].map((b) => b.textContent!.trim()).join()).toContain('Add it again'); } finally { answers.item = was; }
  });
  it('a file that is damaged on this device says so, and what to do', () => {
    const x = item('s', 'One.txt', { s: 'fail', at: [], size: MB, sent: 0, t: 1, place: 'g', why: { place: 'g', reason: 'hurt' } } as any); expect(wordFor(x, [G, D])).toMatchObject({ tone: 'no', text: ['Not sent: damaged on this device, add it again', '未送到：喺呢部機壞咗，要再加過'] });
  });
  it('one copy of the two that were asked for is amber and says so, also when the second place is full', () => {
    const x = item('s', 'One.txt', { s: 'safe', at: ['g'], done: true, short: true, copies: 1, size: MB, sent: MB, t: 1 }), el = show(dot(x)); expect(el.querySelector('.dot')!.getAttribute('aria-label')).toBe('Not yet'); expect(wordFor(x, [G, D])).toMatchObject({ tone: 'wt', text: ['Safe at GitHub, with one copy', '喺 GitHub 穩陣，不過得一份'] });
  });
  it('with an account at a host the key is not asked for', async () => { leave = { ...YES, key: null, way: { by: 'host', email: 'a@b.co', password: true, google: true, sign: [] } }; const t = text(await sheet()); expect(t).toContain('a@b.co, with your password or with Google'); expect(t).not.toContain('Do you still have'); });
  it('can be opened from the settings and from the storage places', async () => { expect(FILE_ITEMS.find((x) => x.id === 'files-leave')!.section).toBe('data'); press(await page(placesPage), 'Can I delete the app from this phone?'); await settle(); expect(document.querySelector('.leave-sheet')).not.toBeNull(); });
});
