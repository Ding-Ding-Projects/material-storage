// The Downloads page, with a pretend helper behind the door.
import { beforeEach, expect, it } from 'vitest';
import { render } from 'lit';
import { useDoor } from '../src/files/client';
import { start } from '../src/files/state';
import { settings } from '../src/settings';

const ears = new Map<string, Set<(v: any) => void>>(), say = (n: string, v: any) => ears.get(n)?.forEach((f) => f(v)), settle = (ms = 30) => new Promise((r) => { setTimeout(r, ms); });
const web = (id: string, o: any) => ({ id, name: `${id}.zip`, host: 'files.example.org', open: false, parent: 'f1', size: 1000, at: 1, state: 'done', ...o });
const listen = (n: string, f: (v: any) => void) => { if (!ears.has(n)) ears.set(n, new Set()); ears.get(n)!.add(f); return () => {}; };
useDoor({ call: async () => ({ value: {} }), on: listen }); const { downloadsPage } = await import('../src/files/downloads');
let list: any[], asked: [string, any][], opened: string[]; const el = document.createElement('div'), draw = () => render(downloadsPage(), el);
const press = (t: string) => { const b = [...el.querySelectorAll<HTMLElement>('button, md-text-button, md-filled-button, md-outlined-button, md-filled-tonal-button, md-icon-button')].find((x) => (x.getAttribute('aria-label') ?? '') === t || x.textContent!.trim().endsWith(t)); if (!b) throw new Error(`${t} not in ${el.textContent}`); b.click(); };
beforeEach(async () => {
  settings.set({ look: 'modern', language: 'en', onboarded: true } as any); document.body.replaceChildren(el); asked = []; opened = []; location.hash = '#/downloads';
  list = [web('film', { state: 'going', work: 'w1', name: 'Lecture <b>4</b>.mp4' }), web('set', { state: 'waiting', work: 'w2' }), web('book', { state: 'failed', error: 'The file is not at that address any more.' }), web('old', { state: 'later' }), web('pic', { name: 'Poster.png', item: 'i1' }), web('prog', { name: 'Setup.exe', item: 'i2' })];
  (globalThis as any).materialStorage = { links: { state: async () => ({ ours: false, extension: 'C:\\x\\browser-extension' }), open: async (a: string) => { opened.push(a); return true; } } };
  const state = { signedIn: true, email: 'a@b.co', device: { id: 'd', name: 'PC', kind: 'windows' }, can: { web: true }, ready: {}, places: [] };
  useDoor({ call: async (op, o) => { asked.push([op, o]); return { value: op === 'state' ? state : op === 'web.list' ? list : op === 'work' ? [] : {} }; }, on: listen });
  start(); await settle(); say('state', { ...state, locked: true }); say('state', state); say('work', [{ id: 'w1', kind: 'web', title: 'x', state: 'running', done: 500, total: 2000, speed: 100, unit: 'bytes', started: 1 }, { id: 'w2', kind: 'web', title: 'y', state: 'waiting', done: 0, total: 0, unit: 'bytes' }]); await settle(); draw(); await settle(); draw();
});
it('shows real progress, speed and time, and pauses, stops and starts again', async () => {
  const t = () => el.textContent!.replace(/\s+/g, ' '); expect(el.querySelector('.f-dls b')).toBeNull(); expect(t()).toContain('Lecture <b>4</b>.mp4'); expect(t()).toMatch(/500 B of 2\.0 KB, 100 B a second, 15 s left/); expect(t()).toContain('Waits for its turn'); expect(t()).toContain('The file is not at that address any more.');
  press('Pause Lecture <b>4</b>.mp4'); press('Stop set.zip'); press('Start'); press('Start again'); await settle(); expect(asked.slice(-4)).toEqual([['work.pause', { id: 'w1' }], ['work.stop', { id: 'w2' }], ['web.go', { id: 'old' }], ['web.go', { id: 'book' }]].sort((a: any, b: any) => asked.slice(-4).findIndex((x) => JSON.stringify(x) === JSON.stringify(a)) - asked.slice(-4).findIndex((x) => JSON.stringify(x) === JSON.stringify(b))));
  say('web', web('film', { name: 'Lecture 4.mp4', item: 'i9' })); draw(); await settle(80); draw(); expect(t()).toContain('Lecture 4.mp4'); expect(t()).not.toContain('Pause all');
});
it('opens a picture, never starts a program, and asks for an address the same way as the browser', async () => {
  const rows = [...el.querySelectorAll('.f-dls li')], row = (n: string) => rows.find((r) => r.textContent!.includes(n))!; expect(row('Poster.png').textContent).toContain('Open'); expect([...row('Setup.exe').querySelectorAll('button, md-text-button')].some((b) => b.textContent!.trim() === 'Open')).toBe(false);
  const i = el.querySelector<HTMLInputElement>('#web-address')!; i.value = 'https://a.test/x.zip'; i.dispatchEvent(new Event('input')); press('Download'); await settle(); expect(opened).toEqual(['https://a.test/x.zip']); expect(asked.some(([op]) => op === 'web.start')).toBe(false);
  press('Set it up'); await settle(); expect(document.body.textContent).toContain('C:\\x\\browser-extension'); expect(document.body.textContent).toContain('chrome://extensions');
});
