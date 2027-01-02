// The line that says whether the files are safe: what it says in each case, that it is on every page, and the sheet behind it.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'lit';
import { useDoor } from '../src/files/client';
import { start as startState } from '../src/files/state';
import { news, standing, start as startSafety, wordFor, type Around } from '../src/files/safety';
import { openCopies, openDetails } from '../src/files/copies';
import { folderPage } from '../src/files/view';
import { binPage, homePage, listPage, photosPage, searchPage, sharedPage } from '../src/files/pages';
import { placesPage } from '../src/files/places-page';
import { due, setIdle } from '../src/files/idle';
import { details } from '../src/files/actions';
import { FILES_COPY } from '../src/files/copy';
import { allWork, statusLine } from '../src/workbar';
import * as pick from '../src/files/pick';
import { settings } from '../src/settings';

const NOW = Date.UTC(2026, 5, 1, 18, 5), MB = 1e6;
const G = { id: 'g', kind: 'github', owner: 'me', repo: 'r', away: false, off: false, bytes: 1, parts: 1 } as any, D = { id: 'd', kind: 'dockerhub', user: 'me', repo: 'r', away: false, off: false, bytes: 1, parts: 1 } as any, F = { id: 'f', kind: 'folder', dir: 'E:\\Box', away: false, off: false, bytes: 1, parts: 1 } as any, R = { ...G, id: 'r', kind: 'radicle' };
const calm = { files: 128, waiting: 0, short: 0, failed: 0, fails: [], unknown: 0, spread: 0, open: 0, least: 2, checked: true, places: ['g', 'd'], everywhere: ['g', 'd'], used: ['g', 'd'], spreadAt: [], since: NOW, batch: null, finished: null, mark: 1 };
const batch = { files: 12, done: 5, bytes: 310 * MB, total: 740 * MB, parts: 5, of: 12, last: NOW - 1000 };
const SEND = { waiting: 7, open: 7, everywhere: [], batch }, PARTS = { state: 'working', at: 0, done: 5, total: 12, errors: [], holes: 0, stage: 'parts', now: { place: 'g', part: 'p1', size: 60 * MB, at: NOW - 1000 } }, IDLE = { state: 'idle', at: 0, done: 0, total: 0, errors: [], holes: 0 };
const SECOND = { short: 6, open: 6, least: 1, everywhere: ['g'], used: ['g'], held: ['d'], batch: { ...batch, files: 6, done: 0, bytes: 20 * MB, total: 30 * MB } };
const base = { signedIn: true, email: 'a@b.co', host: { kind: 'device' }, device: { id: 'd', name: 'PC', kind: 'windows' }, devices: [], copies: 2, can: { folder: true }, ready: {}, here: { bytes: 1, parts: 1 } };
const state = (c: object = {}, o: object = {}) => ({ ...base, places: [G, D], sync: IDLE, standing: { ...calm, ...c }, ...o }) as any;
const time = () => ['today 14:05', '今日 14:05'] as const;
const say = (s: any, o: Around = {}) => { const l = standing(s, { now: NOW, online: true, device: 'computer', time, ...o }); return { ...l, en: `${l.head[0]} / ${l.text[0]}${l.button ? ` / ${l.button.label[0]}` : ''}`, yue: `${l.head[1]} / ${l.text[1]}${l.button ? ` / ${l.button.label[1]}` : ''}` }; };
const bad = (p: any, trouble: object) => ({ ...p, trouble: { message: 'x', ...trouble } });

describe('the one true thing', () => {
  const cases: [string, any, Around, string, string][] = [
    ['here', state({ places: [] }, { places: [] }), {}, 'Only on this device / If you lose it, the files are gone. / Connect a place', '淨係喺呢部機 / 部機唔見咗，啲檔案就冇咗。 / 接駁地方'],
    ['here', state({}, { places: [R] }), {}, 'Only on this device / If you lose it, the files are gone. / Connect a place', '淨係喺呢部機 / 部機唔見咗，啲檔案就冇咗。 / 接駁地方'],
    ['empty', state({ files: 0 }, { places: [] }), {}, 'No storage place yet / Connect one to keep a second copy. / Connect a place', '仲未有儲存地方 / 接駁一個，就多一份副本。 / 接駁地方'],
    ['signin', state(SEND, { places: [bad(G, { signIn: true })] }), {}, 'GitHub needs you / 7 files wait. It does not accept the sign-in any more. / Connect again', 'GitHub 要你幫手 / 7 個檔案等緊。佢唔再收呢個登入。 / 再接駁'],
    ['places', state(SEND, { places: [bad(G, { signIn: true }), bad(D, { full: true })] }), {}, '2 places need you / 7 files wait. What is safe stays safe. / See', '2 個地方要你幫手 / 7 個檔案等緊。穩陣嘅照樣穩陣。 / 睇吓'],
    ['full', state(SEND, { places: [bad(F, { full: true })] }), {}, 'The folder Box is full / 7 files wait. / See places', '資料夾 Box 滿咗 / 7 個檔案等緊。 / 睇吓啲地方'],
    ['full', state({ short: 3, used: ['g'], everywhere: ['g'], least: 1 }, { places: [G, bad(D, { full: true })] }), {}, 'Docker Hub is full / Your files are safe at GitHub. 3 wait for a further copy. / See places', 'Docker Hub 滿咗 / 啲檔案喺 GitHub 穩陣，3 個等緊多一份。 / 睇吓啲地方'],
    ['failed', state({ ...SEND, failed: 2, fails: [{ place: 'g', reason: 'refused', n: 2 }] }), {}, '2 files were not sent / GitHub did not accept them. / Try again', '2 個檔案送唔到 / GitHub 唔收。 / 再試'],
    ['failed', state({ ...SEND, failed: 1, fails: [{ place: 'f', reason: 'rest', n: 1 }] }, { places: [G, { ...F, off: true }] }), {}, '1 file was not sent / What is missing is at the folder Box, which is resting. / Use again', '1 個檔案送唔到 / 爭嗰份喺 資料夾 Box，佢暫停緊。 / 再用返'],
    ['failed', state({ ...SEND, failed: 2, fails: [{ place: 'd', reason: 'maybe', n: 2 }] }, { places: [G, { ...D, off: true }] }), {}, '2 files were not sent / What is missing may be at Docker Hub, which is resting. / Use again', '2 個檔案送唔到 / 爭嗰份可能喺 Docker Hub，佢暫停緊。 / 再用返'],
    ['failed', state({ ...SEND, failed: 1, fails: [{ place: 'g', reason: 'gone', n: 1 }] }), {}, '1 file was not sent / A part is missing on this device and at the places. / Try again', '1 個檔案送唔到 / 有一份呢部機同啲地方都冇。 / 再試'],
    ['failed', state({ ...SEND, failed: 1, fails: [{ place: 'g', reason: 'hurt', n: 1 }] }, { places: [G], sync: PARTS }), {}, '1 file was not sent / What is damaged on this device has to be added again from the original. Still sending to GitHub, 41%. / See', '1 個檔案送唔到 / 喺呢部機壞咗嘅，要由原本嗰份再加過。仲送緊去 GitHub，41%。 / 睇吓'],
    ['odd', state({}, { places: [bad(G, { missing: true, message: 'GitHub has nothing there.' })] }), {}, 'GitHub has a problem / GitHub has nothing there. / Try again', 'GitHub 有啲問題 / GitHub 嗰度冇嘢。 / 再試'],
    ['odd', state({}, { places: [bad(G, { message: 'GitHub did not accept that.' }), D] }), {}, 'GitHub has a problem / Your files are safe at Docker Hub. GitHub did not accept that. / Try again', 'GitHub 有啲問題 / 啲檔案喺 Docker Hub 穩陣。GitHub 唔收。 / 再試'],
    ['odd', state({ ...SEND, failed: 7, fails: [{ place: 'g', reason: 'nowhere', n: 7 }] }, { places: [bad(G, { message: 'GitHub has nothing there.' })] }), {}, 'GitHub has a problem / 7 files wait. GitHub has nothing there. / Try again', 'GitHub 有啲問題 / 7 個檔案等緊。GitHub 嗰度冇嘢。 / 再試'],
    ['odd', state(SEND, { places: [G, bad(D, { message: 'Docker Hub did not accept that.' })], sync: PARTS }), {}, 'Docker Hub has a problem / 7 files wait. Docker Hub did not accept that. Still sending to GitHub, 41%. / Try again', 'Docker Hub 有啲問題 / 7 個檔案等緊。Docker Hub 唔接受。仲送緊去 GitHub，41%。 / 再試'],
    ['send', state({ ...SEND, batch: { ...batch, files: 1, done: 0 } }, { places: [bad(G, {}), D], sync: { ...PARTS, errors: [{ message: 'The disk is full.' }] } }), {}, 'Sending 1 file / 310 MB of 740 MB, to GitHub.', '送緊 1 個檔案 / 740 MB 送咗 310 MB，送去 GitHub。'],
    ['offline', state({ ...SEND, waiting: 1 }), { online: false }, 'Waiting for the internet / 1 file left, 430 MB. It goes on by itself.', '等緊網絡 / 仲有 1 個檔案，430 MB。有返網會自己繼續。'],
    ['offline', state(SEND, { places: [bad(G, { again: true, code: 'reach' }), bad(D, { again: true, code: 'reach' })] }), {}, 'Waiting for the internet / 7 files left, 430 MB. It goes on by itself.', '等緊網絡 / 仲有 7 個檔案，430 MB。有返網會自己繼續。'],
    ['offline', state({ unknown: 128, checked: false, everywhere: [], used: [] }), { online: false }, 'Waiting for the internet / It goes on by itself.', '等緊網絡 / 有返網會自己繼續。'],
    ['vpn', state(SEND, { places: [bad(G, { again: true, code: 'vpn' })] }), {}, 'Waiting for the VPN / 7 files left. Goes on when it is connected.', '等緊 VPN / 仲有 7 個檔案。接通咗就繼續。'],
    ['pause', state(SEND, { places: [{ ...bad(G, { again: true }), pausedUntil: NOW + 15 * 60_000 }] }), {}, 'GitHub asked for a break / 7 files left. Goes on at 14:20.', 'GitHub 叫停一停 / 仲有 7 個檔案。14:20 繼續。'],
    ['quiet', state(SEND, { places: [bad({ ...F, kind: 'host' }, { again: true, code: 'reach' })] }), {}, 'Your own host does not answer / 7 files left. Tries again by itself. / Try now', '你自己部機 冇回應 / 仲有 7 個檔案。會自己再試。 / 即刻試'],
    ['quiet', state(SEND, { places: [bad(G, { again: true })] }), {}, 'GitHub has a problem right now / 7 files left. Tries again by itself. / Try now', 'GitHub 而家有啲問題 / 仲有 7 個檔案。會自己再試。 / 即刻試'],
    ['pause', state(SECOND, { places: [G, bad(D, { again: true, until: NOW + 15 * 60_000 })] }), {}, 'Docker Hub asked for a break / Your files are safe at GitHub. 6 wait for a further copy. Goes on at 14:20.', 'Docker Hub 叫停一停 / 啲檔案喺 GitHub 穩陣，6 個等緊多一份。14:20 繼續。'],
    ['quiet', state(SECOND, { places: [G, bad(D, { again: true })] }), {}, 'Docker Hub has a problem right now / Your files are safe at GitHub. 6 wait for a further copy. Tries again by itself. / Try now', 'Docker Hub 而家有啲問題 / 啲檔案喺 GitHub 穩陣，6 個等緊多一份。會自己再試。 / 即刻試'],
    ['unplugged', state({ ...SECOND, held: ['f'] }, { places: [G, bad(F, { again: true, code: 'unplugged' })] }), {}, 'The folder Box is not connected / Your files are safe at GitHub. 6 wait for a further copy. Plug in its disk. Then it goes on by itself. / Try now', '資料夾 Box 未接駁 / 啲檔案喺 GitHub 穩陣，6 個等緊多一份。插返隻碟，就會自己繼續。 / 即刻試'],
    ['unplugged', state(SEND, { places: [bad(F, { again: true, code: 'unplugged' })] }), { online: false }, 'The folder Box is not connected / 7 files left. Plug in its disk. Then it goes on by itself. / Try now', '資料夾 Box 未接駁 / 仲有 7 個檔案。插返隻碟，就會自己繼續。 / 即刻試'],
    ['wait', state({ ...SECOND, held: [] }, { places: [G, bad(D, { again: true }), F] }), {}, '6 files wait to be sent / 10 MB. Starts in a moment.', '6 個檔案等緊送 / 10 MB，就快開始。'],
    ['list', state(SECOND, { places: [G, bad(D, { again: true })], sync: { ...PARTS, stage: 'list', place: 'd', now: undefined } }), {}, 'Almost done / Writing the file list at Docker Hub.', '就快搞掂 / 寫緊檔案清單去 Docker Hub。'],
    ['halt', state(SEND, { sync: { ...IDLE, state: 'trouble', errors: [{ message: 'The disk is full.' }] } }), {}, 'Sending stopped / 7 files wait. The disk is full. / Try again', '停咗送 / 7 個檔案等緊。隻碟滿咗。 / 再試'],
    ['off', state({}, { places: [{ ...G, off: true }] }), {}, 'Your places are resting / Nothing is sent until you use one again. / Use again', '啲地方暫停緊 / 再用返一個之前，唔會送嘢。 / 再用返'],
    ['away', state({}, { places: [{ ...F, away: true }] }), {}, 'Only on this device / Only another device reaches the folder Box. / Connect a place', '淨係喺呢部機 / 淨係另一部機先去到 資料夾 Box。 / 接駁地方'],
    ['check', state({ unknown: 128, checked: false, everywhere: [], used: [] }, { sync: { ...IDLE, state: 'working', stage: 'checking' } }), {}, 'Checking your places / Looking at what is already there.', '睇緊啲地方 / 睇吓嗰邊已經有啲乜。'],
    ['lock', state(SEND), { jobs: [{ kind: 'in', state: 'running', items: { done: 3, total: 12 } }] as any }, 'Locking 12 files, 3 done / On this device. Sending comes next.', '鎖緊 12 個檔案，3 個搞掂 / 喺呢部機度做，跟住先送。'],
    ['wait', state({ ...SEND, waiting: 12, batch: { ...batch, done: 0, bytes: 0 } }), {}, '12 files wait to be sent / 740 MB. Starts in a moment.', '12 個檔案等緊送 / 740 MB，就快開始。'],
    ['back', state(SEND, { sync: PARTS }), { device: 'ios', back: NOW }, 'Going on where it stopped / Sending stops when you leave the app.', '由停低嗰度繼續 / 離開個 app 就會停送。'],
    ['send', state({ ...SEND, batch: { ...batch, rate: 1.8 * MB } }, { sync: PARTS }), { device: 'ios' }, 'Sending 12 files, 5 done / 310 MB of 740 MB, about 4 min left. Keep the app open.', '送緊 12 個檔案，5 個搞掂 / 740 MB 送咗 310 MB，大約仲要 4 分鐘。唔好離開個 app。'],
    ['send', state({ ...SEND, batch: { ...batch, rate: 20 * MB } }, { sync: PARTS }), { device: 'android' }, 'Sending 12 files, 5 done / 310 MB of 740 MB, less than a minute left. Keep the app open if you can.', '送緊 12 個檔案，5 個搞掂 / 740 MB 送咗 310 MB，唔使一分鐘。可以嘅話唔好離開個 app。'],
    ['send', state({ ...SEND, batch: { ...batch, files: 1, done: 0 } }, { sync: PARTS }), {}, 'Sending 1 file / 310 MB of 740 MB, to GitHub.', '送緊 1 個檔案 / 740 MB 送咗 310 MB，送去 GitHub。'],
    ['list', state(SEND, { sync: { ...PARTS, stage: 'list', place: 'g', now: undefined } }), {}, 'Almost done / Writing the file list at GitHub. Not safe yet.', '就快搞掂 / 寫緊檔案清單去 GitHub，仲未算穩陣。'],
    ['spread', state({ spread: 2, spreadAt: ['g', 'd'], least: 1 }, { copies: 1 }), {}, 'Safe in parts / Spread over GitHub and Docker Hub. Both are needed.', '分開放，穩陣 / 分咗喺 GitHub 同 Docker Hub，兩個都要喺度。'],
    ['fewer', state({ least: 1, everywhere: ['g'], used: ['g'] }, { places: [G] }), {}, 'Safe, with one copy / At GitHub, today 14:05. You asked for 2 copies. / Connect a place', '穩陣，不過得一份 / 喺 GitHub，今日 14:05。你想要 2 份。 / 接駁地方'],
    ['safe', state(), {}, 'All 128 files are safe / At GitHub and Docker Hub, today 14:05', '128 個檔案全部穩陣 / 喺 GitHub 同 Docker Hub，今日 14:05'],
    ['safe', state({ files: 1 }), {}, 'Your file is safe / At GitHub and Docker Hub, today 14:05', '你個檔案穩陣 / 喺 GitHub 同 Docker Hub，今日 14:05'],
    ['ready', state({ files: 0, everywhere: [], used: [] }), {}, 'Ready for your files / Copies go to GitHub and Docker Hub.', '等你擺檔案 / 副本會送去 GitHub 同 Docker Hub。'],
  ];
  it.each(cases)('%s', (kind, s, o, en, yue) => { const l = say(s, o); expect(l.kind).toBe(kind); expect(l.en).toBe(en); expect(l.yue).toBe(yue); });

  it('never says safe while anything is missing, also when nothing runs', () => {
    for (const c of [{ waiting: 1, open: 1, batch }, { unknown: 1, checked: false }, { ...SEND, failed: 1, fails: [{ place: 'g', reason: 'refused', n: 1 }] }]) for (const y of [IDLE, PARTS, { ...PARTS, stage: 'list' }]) { const l = say(state(c, { sync: y })); expect(l.tone, l.en).not.toBe('ok'); expect(l.head[0]).not.toMatch(/safe/i); }
    expect(say({ ...state(), standing: undefined }).kind).toBe('check');
  });
  it('puts what the person must do before everything else, and still says what goes on', () => {
    const s = state({ ...SEND, failed: 1, fails: [{ place: 'd', reason: 'signin', n: 1 }] }, { places: [G, bad(D, { signIn: true })], sync: PARTS }), l = say(s, { online: false, jobs: [{ kind: 'in', state: 'running' }] as any });
    expect(l.kind).toBe('signin'); expect(l.text[0]).toContain('Still sending to GitHub, 41%.'); expect(l.text[1]).toContain('仲送緊去 GitHub，41%。');
  });
  it('keeps the old time when all is safe and only the next look fails', () => { const l = say(state({ since: NOW - 3 * 3600_000 }, { places: [bad(G, { again: true, code: 'reach' }), D] }), { time: undefined, online: false }); expect(l.kind).toBe('safe'); });
  it('gives a number only when it means something', () => {
    expect(say(state(SEND, { sync: PARTS })).share).toBeCloseTo(0.419, 2); expect(say(state({ ...SEND, batch: { ...batch, parts: 0, of: 1 } }, { sync: PARTS })).share).toBeNull(); expect(say(state(SEND, { sync: { ...PARTS, stage: 'list' } })).share).toBeNull(); expect(say(state()).share).toBeUndefined();
    const slow = { ...PARTS, now: { ...PARTS.now, at: NOW - 10 * 60_000 } }; expect(say(state({ ...SEND, batch: { ...batch, rate: 10 * MB } }, { sync: slow })).text[0]).not.toContain('left');
  });
});

describe('a word on each file', () => {
  const on = [G, D], w = (stand: any, all: any[] = on, kind = 'file') => wordFor({ kind, stand } as any, all)?.text;
  it('says only here, how far, or where it is safe', () => {
    expect(w({ s: 'here', at: [] }, [])).toEqual(['Only on this device', '淨係喺呢部機']); expect(w({ s: 'wait', at: [] })).toEqual(['Only on this device, waiting', '淨係喺呢部機，等緊送']);
    expect(w({ s: 'send', at: [], share: 0.319 })).toEqual(['Sending 31%', '送緊 31%']); expect(w({ s: 'send', at: [] })![0]).toBe('Sending'); expect(w({ s: 'part', at: [], share: 0.31 })).toEqual(['Waiting, 31% is there', '等緊，31% 已經到咗']);
    expect(w({ s: 'list', at: [] })![0]).toBe('Almost done, not safe yet'); expect(w({ s: 'safe', at: ['g', 'd'] })).toEqual(['Safe at GitHub and Docker Hub', '穩陣，喺 GitHub 同 Docker Hub']);
    expect(w({ s: 'safe', at: ['g'], next: { place: 'd', share: 0.31 } })).toEqual(['Safe at GitHub, second copy 31%', '喺 GitHub 穩陣，第二份 31%']); expect(w({ s: 'check', at: [] })![0]).toBe('Checking');
    expect(w({ s: 'fail', at: [], why: { place: 'g', reason: 'signin' } })![0]).toBe('Not sent: sign in at GitHub'); expect(w({ s: 'fail', at: [], why: { place: 'g', reason: 'full' } })![1]).toBe('未送到：GitHub 滿咗'); expect(w({ s: 'fail', at: [], why: { place: 'g', reason: 'nowhere' } })).toEqual(['Not safe now: GitHub was not found', '而家唔穩陣：搵唔到 GitHub']);
  });
  it('counts for a folder', () => { expect(w({ files: 8, open: 3, unknown: 0, spread: 0, at: [] }, on, 'folder')).toEqual(['3 of 8 not safe yet', '8 個有 3 個未穩陣']); expect(w({ files: 8, open: 0, unknown: 0, spread: 0, at: ['g'] }, on, 'folder')![0]).toBe('Safe at GitHub'); expect(w({ files: 0, open: 0, unknown: 0, spread: 0, at: [] }, on, 'folder')).toBeUndefined(); });
});

// ---- On the screens ----
const item = (id: string, name: string, o = {}) => ({ id, kind: 'file', name, parent: 'root', trash: false, star: false, color: '', note: '', tags: [], size: 1000, mtime: NOW, versions: 1, version: `v${id}`, stand: { s: 'safe', at: ['g', 'd'] }, safe: 2, here: true, path: [], ...o });
const LIST = [item('a', 'Rent.pdf', { stand: { s: 'send', at: [], place: 'g', share: 0.31, parts: 3, of: 10 } }), item('b', 'Lake.jpg')];
let now: any, asked: [string, any][] = []; const ears = new Map<string, (v: any) => void>();
const FULL = { ...LIST[0], path: [], inside: { size: 1, files: 1, folders: 0 }, where: { packs: 10, here: 10, places: { g: 3, d: 0 }, each: { g: { parts: 3, of: 10, bytes: 310, size: 1000, here: false, safe: false, known: true }, d: { parts: 0, of: 10, bytes: 0, size: 1000, here: false, safe: false, known: true } } } };
const answers: Record<string, (o: any) => unknown> = {
  state: () => now, list: () => ({ folder: item('root', '', { kind: 'folder', parent: null }), path: [], items: LIST }), recent: () => LIST, starred: () => LIST, bin: () => LIST, everything: () => ({ items: LIST }), work: () => [], shares: () => [], folders: () => [], item: () => FULL, read: () => new Uint8Array(1),
  'sync.files': () => ({ sending: { count: 1, items: [LIST[0]] }, waiting: { count: 54, items: [item('w', 'Plan.txt', { stand: { s: 'wait', at: [] } })] }, failed: { count: 1, items: [item('x', 'Odd.bin', { stand: { s: 'fail', at: [], why: { place: 'g', reason: 'refused' } } })] }, finished: [{ ...LIST[1], at: NOW }] }),
};
const settle = (n = 40) => new Promise((r) => { setTimeout(r, n); }), show = (v: unknown) => { const el = document.createElement('div'); document.body.append(el); render(v as any, el); return el; }, tell = (s: any) => { now = s; ears.get('state')!(s); };
let begun = false;
beforeEach(async () => {
  document.querySelectorAll('body > :not(.toast-host), .toast').forEach((x) => x.remove()); settings.set({ look: 'modern', language: 'en', onboarded: true } as any); asked = []; pick.clear(); now = state(SEND, { sync: PARTS });
  ears.clear(); useDoor({ call: async (op, o) => { asked.push([op, o]); return { value: answers[op]?.(o) ?? {} }; }, on: (n, f) => { const before = ears.get(n); ears.set(n, before ? (v) => { before(v); f(v); } : f); return () => {}; } });
  if (!begun) { startSafety(); begun = true; } startState(); await settle(); tell(now); ears.get('files')!({ stamp: 1 }); await settle();
});

describe('on the page', () => {
  const pages: [string, () => unknown][] = [['a folder', () => folderPage('root')], ['home', homePage], ['recent', () => listPage('recent')], ['starred', () => listPage('starred')], ['the bin', binPage], ['search', searchPage], ['photos', photosPage], ['shared', sharedPage], ['storage places', placesPage]];
  it.each(pages)('stands on %s, while something is sent and when nothing is', async (_, page) => {
    show(page()); await settle(); const a = show(page()).querySelectorAll('.up'); expect(a).toHaveLength(1); expect(a[0].textContent).toContain('Sending 12 files, 5 done');
    tell(state()); await settle(); const b = show(page()).querySelector('.up')!; expect(b.textContent).toContain('All 128 files are safe'); expect(b.textContent).toContain('At GitHub and Docker Hub');
  });
  it('is a button with the whole sentence, and an action beside it, never inside it', async () => {
    show(folderPage('root')); await settle(); let el = show(folderPage('root')).querySelector('.up')!; const go = el.querySelector('button.up-go')!; expect(go.getAttribute('aria-label')).toMatch(/^Sending 12 files, 5 done\. .* 41%\. Show every file$/);
    const bar = el.querySelector('[role=progressbar]')!; expect(bar.getAttribute('aria-valuenow')).toBe('41'); expect(el.querySelector('[role=status]')!.textContent).toBe('Sending 12 files, 5 done');
    tell(state({ ...SEND, batch: { ...batch, done: 6, bytes: 400 * MB } }, { sync: PARTS })); el = show(folderPage('root')).querySelector('.up')!; expect(el.textContent).toContain('6 done'); expect(el.querySelector('[role=status]')!.textContent, 'quiet while only the numbers move').toBe('Sending 12 files, 5 done');
    tell(state({}, { places: [] })); el = show(folderPage('root')).querySelector('.up')!; const b = [...el.children].find((x) => x.tagName.startsWith('MD-'))!; expect(b.textContent).toContain('Connect a place'); expect(el.querySelector('.up-go')!.contains(b)).toBe(false); expect(el.querySelector('[role=status]')!.textContent).toBe('Only on this device');
    tell(state(SEND, { sync: { ...PARTS, stage: 'list' } })); expect(show(folderPage('root')).querySelector('[role=progressbar]')!.hasAttribute('aria-valuenow')).toBe(false);
  });
  it('names the copies on each file, in both looks', async () => {
    show(folderPage('root')); await settle();
    for (const look of ['modern', 'plain']) { settings.set({ look } as any); const t = show(folderPage('root')).textContent!; expect(t).toContain('Sending 31%'); expect(t).toContain('Safe at GitHub and Docker Hub'); }
    settings.set({ look: 'modern', language: 'yue' } as any); expect(show(folderPage('root')).textContent).toContain('穩陣，喺 GitHub 同 Docker Hub');
  });
  it('asks the lists again when a part has arrived', async () => { show(folderPage('root')); await settle(); const n = () => asked.filter(([op]) => op === 'list').length, was = n(); tell(state({ mark: 99 })); await settle(250); show(folderPage('root')); await settle(); expect(n()).toBeGreaterThan(was); });
  it('is not said a second time by the bar at the foot, and the last line says the same', () => { expect(allWork().filter((w) => w.id === 'f:sync')).toHaveLength(0); expect(show(statusLine()).textContent).toContain('Sending 12 files, 5 done, 41%'); });
  it('fits a narrow screen: the words wrap and the button never pushes them out', () => { const css = readFileSync('src/styles/files.css', 'utf8'); expect(css).toMatch(/\.up-text \{ flex: 1; min-width: 0; \}/); expect(css).not.toMatch(/\.up[^{]*\{[^}]*(text-overflow|white-space: nowrap)/); expect(css).toMatch(/@media \(max-width: 700px\) \{ \.up:not\(\.sheet \.up\) \{ position: sticky/); });
  it('stays at the top of a long list, and its button has room for two languages', () => {
    const css = readFileSync('src/styles/files.css', 'utf8'), rule = (s: string) => css.split('\n').find((l) => l.startsWith(s))!;
    expect(rule('.f-page {'), 'as tall as its list, or the line leaves with it').toMatch(/^\.f-page \{ flex: none;/); expect(rule('.up { position')).toMatch(/flex-wrap: wrap/); expect(rule('.up > :is(md-outlined-button')).toMatch(/max-width: calc\(100% - 14px\)/); expect(rule('.up-go {')).toMatch(/flex: 1 1 190px/);
  });
});

describe('the sheet', () => {
  const sheet = async () => { openCopies(); await settle(); await settle(); return document.querySelector<HTMLElement>('.up-sheet')!; };
  it('lists every file by how it stands', async () => {
    const el = await sheet(), t = el.textContent!; for (const x of ['Not sent', 'Sending now', 'Waiting', 'Finished lately', 'Sending 31%, to GitHub', 'Waiting to be sent', 'Not sent: GitHub did not accept it', 'and 53 more', 'Try all again', 'Storage places']) expect(t).toContain(x); expect(t).toMatch(/Safe at GitHub and Docker Hub, \d\d:\d\d/);
    expect(el.querySelector('li[data-key=a] [role=progressbar]')!.getAttribute('aria-valuenow')).toBe('31'); expect(t).not.toContain('Keep the app open');
    const again = [...el.querySelectorAll<HTMLElement>('li[data-key=x] md-text-button')][0]; again.click(); await settle(); expect(asked.some(([op]) => op === 'sync')).toBe(true);
  });
  it('says of a file that is safe what its next copy waits for', async () => {
    const was = answers['sync.files'], none = { count: 0, items: [] }; answers['sync.files'] = () => ({ sending: none, failed: none, finished: [], waiting: { count: 1, items: [item('s', 'Odd.bin', { stand: { s: 'safe', at: ['g'], short: true, done: false } })] } });
    try { tell(state(SECOND, { places: [G, bad(D, { again: true })] })); ears.get('files')!({ stamp: 3 }); await settle(); expect((await sheet()).querySelector('li[data-key=s]')!.textContent).toContain('Safe at GitHub. A further copy waits for Docker Hub'); } finally { answers['sync.files'] = was; }
  });
  it('offers the resting place beside a file whose missing part is there, and not to try again', async () => {
    const was = answers['sync.files'], all = state({ ...SEND, failed: 1, fails: [{ place: 'f', reason: 'rest', n: 1 }] }, { places: [G, { ...F, off: true }] }), none = { count: 0, items: [] }; answers['sync.files'] = () => ({ sending: none, waiting: none, finished: [], failed: { count: 1, items: [item('x', 'Odd.bin', { stand: { s: 'fail', at: [], why: { place: 'f', reason: 'rest' } } })] } });
    try { tell(all); ears.get('files')!({ stamp: 2 }); await settle(); const el = await sheet(), li = el.querySelector('li[data-key=x]')!; expect(li.textContent).toContain('Not sent: what is missing is at the folder Box, which is resting'); expect(el.textContent).not.toMatch(/Try (all )?again/); const use = li.querySelector<HTMLElement>('md-text-button')!; expect(use.textContent).toContain('Use again'); use.click(); await settle(); expect(asked.find(([op]) => op === 'place.off')?.[1]).toEqual({ id: 'f', off: false }); } finally { answers['sync.files'] = was; }
  });
  it('offers to add a damaged file again, and not to try again what cannot help', async () => {
    const was = answers['sync.files'], none = { count: 0, items: [] }; answers['sync.files'] = () => ({ sending: none, waiting: none, finished: [], failed: { count: 1, items: [item('x', 'Odd.bin', { stand: { s: 'fail', at: [], place: 'g', why: { place: 'g', reason: 'hurt' } } })] } });
    const picks: string[] = [], press = HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { picks.push(this.type); };
    try { tell(state({ ...SEND, failed: 1, fails: [{ place: 'g', reason: 'hurt', n: 1 }] })); ears.get('files')!({ stamp: 41 }); await settle(); const el = await sheet(); expect(el.textContent).not.toMatch(/Try (all )?again/); const b = el.querySelector<HTMLElement>('li[data-key=x] md-text-button')!; expect(b.textContent).toContain('Add it again'); b.click(); await settle(); expect(picks).toEqual(['file']); } finally { HTMLInputElement.prototype.click = press; answers['sync.files'] = was; }
  });
  it('says on an iPhone that sending stops with the app', async () => { tell({ ...now, device: { id: 'd', name: 'iPhone', kind: 'ios' } }); const el = await sheet(); expect(el.textContent).toContain('Keep the app open. Sending stops when you leave it and goes on when you come back.'); });
  it('names a place that needs the person', async () => { tell(state(SEND, { places: [bad(G, { signIn: true }), D] })); const el = await sheet(); expect(el.textContent).toContain('Needs you'); expect(el.textContent).toContain('Does not accept the sign-in any more'); });
  it('closes with Escape and gives the focus back', async () => {
    const host = show(folderPage('root')); await settle(); render(folderPage('root') as any, host); const go = host.querySelector<HTMLElement>('.up-go')!; go.focus(); const el = await sheet(); el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await settle(); expect(document.querySelector('.up-sheet')).toBeNull(); expect(document.activeElement).toBe(go);
  });
  it('opens the details of one file with what is at each place', async () => {
    openDetails('a'); await settle(); await settle(); const t = document.querySelector('.f-details')!.textContent!; for (const x of ['Not safe yet', '3 of 10 parts are at GitHub. The file list follows last.', '3 of 10 parts, 31%', 'Waiting, comes after GitHub', 'All of it, locked', 'A file is safe at a place once all its parts']) expect(t).toContain(x);
  });
  it('opens as a sheet where the panel has no room', async () => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), addEventListener() {}, removeEventListener() {} })); try { show(folderPage('root')); await settle(); show(folderPage('root')); pick.set(['a']); details(); await settle(); await settle(); await settle(); expect(document.querySelector('.f-details .f-info')!.textContent).toContain('3 of 10 parts are at GitHub. The file list follows last.'); } finally { vi.unstubAllGlobals(); } });
});

describe('news', () => {
  const toasts = () => [...document.querySelectorAll('.toast')].map((x) => x.textContent), end = (no: number, files = 12, o = {}) => state({ finished: { no, files, places: ['g', 'd'], each: false, at: NOW, ...o } });
  it('tells once that a batch is done, and not what was done before it began to listen', () => {
    news({ signedIn: false } as any); const a = end(4); news(a); expect(toasts().join()).not.toContain('safe at'); const b = end(5); news(b); news(b); news(b); expect(toasts().filter((t) => t!.includes('12 files are safe at GitHub and Docker Hub.'))).toHaveLength(1); expect(toasts().at(-1)).toContain('See');
    news(end(6, 1, { name: 'Rent.pdf' })); expect(toasts().at(-1)).toContain('Rent.pdf is safe at GitHub and Docker Hub.');
  });
  it('tells after a lock what ended just before it, and a cause that is known already not again', () => {
    const shut = { signedIn: true, locked: true } as any, fail = state({ ...SEND, failed: 1, fails: [{ place: 'g', reason: 'refused', n: 1 }] }), n = (x: string) => toasts().filter((t) => t!.includes(x)).length;
    news({ signedIn: false } as any); news(end(4)); news(shut); news(end(5, 7)); expect(n('7 files are safe')).toBe(1);
    news(fail); news(shut); news(state({ unknown: 128, checked: false })); news(fail); expect(n('1 file was not sent.')).toBe(1); news(state()); news(fail); expect(n('1 file was not sent.')).toBe(2);
  });
  it('tells once for each cause that files were not sent', () => {
    news({ signedIn: false } as any); const s = (place: string) => state({ ...SEND, failed: 3, fails: [{ place, reason: 'refused', n: 3 }] }), n = () => toasts().filter((t) => t!.includes('3 files were not sent.')).length;
    news(state()); news(s('g')); news(state(SEND)); news(s('g')); expect(n()).toBe(1); news(s('d')); expect(n()).toBe(2);
    news(state({ ...SEND, failed: 3, fails: [{ place: 'g', reason: 'nowhere', n: 3 }] })); expect(n(), 'the line says it when a whole place is gone').toBe(2);
  });
});

it('locks after the chosen time also in the middle of sending, and the setting says so', () => { setIdle(1); tell(state(SEND, { sync: PARTS })); expect(due(Date.now() + 30_000)).toBe(false); expect(due(Date.now() + 61_000)).toBe(true); setIdle(0); expect(FILES_COPY['files.set.idle.help'][0]).toContain('Sending is not waited for'); expect(FILES_COPY['files.set.idle.help'][1]).toContain('送緊嘅唔會等'); });

it('counts the time away also when the app was left in the middle of sending, for every choice', async () => {
  const { start } = await import('../src/files/idle'); start(); const real = Date.now, hide = (v: boolean) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')); }, locks = () => asked.filter(([op]) => op === 'lock').length; let t = real(); Date.now = () => t;
  try {
    for (const m of [1, 5, 15, 60, -1]) { asked = []; setIdle(m); t += 1000; hide(true); t += m < 0 ? 5000 : m * 30_000; hide(false); await settle(5); expect(locks(), `${m}: back soon`).toBe(0); dispatchEvent(new Event('pointerdown')); hide(true); t += 8 * 3600_000; hide(false); await settle(5); expect(locks(), `${m}: back after hours`).toBe(1); tell({ signedIn: true, locked: true }); await settle(80); tell(state(SEND, { sync: PARTS })); await settle(5); dispatchEvent(new Event('pointerdown')); }
  } finally { Date.now = real; setIdle(0); delete (document as any).hidden; }
});
