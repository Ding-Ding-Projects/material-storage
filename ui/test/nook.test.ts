// @vitest-environment-options { "url": "http://localhost/" }
// The private vault in the whole app, with the real engine behind it: what a person presses, and that nothing of it is
// anywhere on the page, in what the page keeps, or in what it may ask for, once it is closed.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Worker } from 'node:worker_threads';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { render } from 'lit';
import { useDoor } from '../src/files/client';
import { start as startFiles } from '../src/files/start';
import { startShell, viewFor, PAGES } from '../src/shell';
import { buildCommands } from '../src/commands';
import { switchOn, close, knock, HELD } from '../src/files/nook';
import { menuFor } from '../src/files/actions';
import { find } from '../src/files/pages';
import { me } from '../src/files/state';
import * as pick from '../src/files/pick';
import { settings } from '../src/settings';
import { withoutPages } from '../src/workspace-prefs';
import { parse } from '../src/router';

const PW = 'purple otters dance 41', PIN = '482915', NAME = 'Zanzibar', wait = (ms = 30) => new Promise((ok) => { setTimeout(ok, ms); });
const until = async <T>(f: () => T | Promise<T>, what: string): Promise<NonNullable<T>> => { for (const end = Date.now() + 12_000; ;) { const v = await f(); if (v) return v as NonNullable<T>; if (Date.now() > end) throw new Error(`Never happened: ${what}. The page says: ${document.body.textContent!.replace(/\s+/g, ' ').slice(0, 900)}`); await wait(); } };
let engine: Worker, app: HTMLElement, sheet = '';
let n = 0; const waiting = new Map<number, (m: any) => void>(), ears = new Map<string, Set<(v: any) => void>>();
const raw = (op: string, o?: unknown) => new Promise<any>((ok) => { const id = ++n; waiting.set(id, ok); engine.postMessage({ id, op, o }); });
const ask = async (op: string, o?: unknown) => { const m = await raw(op, o); if (m.failed) throw new Error(m.failed.message); return m.value; };
const go = async (hash: string) => { location.hash = hash; dispatchEvent(new HashChangeEvent('hashchange')); await wait(60); };
const all = () => [...document.querySelectorAll<HTMLElement>('button, md-text-button, md-filled-button, md-filled-tonal-button, md-outlined-button, md-icon-button')];
const button = (t: string) => all().filter((b) => (b.textContent!.trim().replace(/\s+/g, ' ').endsWith(t) || b.getAttribute('aria-label') === t) && !b.hasAttribute('disabled')).at(-1);
const press = async (t: string) => { (await until(() => button(t), `a button “${t}”`)).click(); await wait(60); };
const type = async (id: string, v: string) => { const i = await until(() => [...document.querySelectorAll<HTMLInputElement>(`#${id}`)].at(-1), `the field ${id}`); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
/** Everything the page holds: what is drawn, hidden text, values of fields, titles, and what stays after it. */
const held = () => [document.documentElement.outerHTML, document.title, ...[...document.querySelectorAll('input, textarea')].map((i) => (i as HTMLInputElement).value), JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }), JSON.stringify(settings.get()), location.href, JSON.stringify(pick.around()), JSON.stringify(pick.clip)].join('\n');
/** Where a word still is, with what stands around it. Empty when it is nowhere. */
const where = (re: RegExp, text = held()) => [...text.matchAll(new RegExp(re.source, `g${re.flags}`))].slice(0, 5).map((m) => text.slice(Math.max(0, m.index - 60), m.index + 60));
const door = () => me().nook!;
const openIt = async () => { await go('#/vault'); if (!door().open) { await type('v-code', PIN); await press('Open'); } await until(() => door().open, 'the vault opens'); await wait(80); };

beforeAll(async () => {
  settings.set({ look: 'modern', language: 'en', onboarded: true } as any);
  engine = new Worker(resolve(__dirname, 'engine-worker.mjs'), { workerData: { dir: mkdtempSync(join(tmpdir(), 'ms-nook-ui-')) } });
  await new Promise<void>((ok, no) => { engine.on('error', no); engine.on('message', (m: any) => { if (m.up) ok(); else if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); } else for (const f of ears.get(m.name) ?? []) f(m.value); }); });
  useDoor({ call: raw, on: (name, f) => { if (!ears.has(name)) ears.set(name, new Set()); ears.get(name)!.add(f); return () => {}; } });
  await ask('create', { email: 'a@b.co', password: PW, host: { kind: 'device' } }); await ask('write', { name: 'plain.txt', text: 'for everybody' });
  app = document.createElement('div'); app.id = 'app'; document.body.append(app); startShell(app); startFiles(); await until(() => me().signedIn, 'signed in');
}, 30_000);
afterAll(async () => { await engine?.terminate(); });

describe('the private vault', () => {
  it('is nowhere while it is switched off', async () => {
    switchOn(false); await wait(60); await go('#/files'); expect(PAGES.some((p) => p.id === 'vault')).toBe(false); expect(document.body.textContent).not.toMatch(/vault/i); expect(buildCommands().some((c) => /vault/i.test(c.label))).toBe(false); await go('#/vault'); expect(document.body.textContent).not.toMatch(/how do you want to open it/i); await go('#/files'); switchOn(true); await wait(60); expect(app.querySelector('.rail a[href="#/vault"]')).toBeTruthy();
  }, 20_000);
  it('is made with a PIN typed twice and the last group of its recovery code', async () => {
    await go('#/vault'); await type('v-one', '123456'); await type('v-two', '123456'); await press('Next: your way back in'); await until(() => /guessed first/.test(document.body.textContent!), 'a weak PIN is refused');
    await type('v-one', PIN); await type('v-two', '482916'); await press('Next: your way back in'); await until(() => /not the same/.test(document.body.textContent!), 'two that differ are refused');
    await type('v-two', PIN); await press('Next: your way back in'); sheet = (await until(() => document.querySelector('.f-words'), 'the code')).getAttribute('aria-label')!; expect(sheet).toMatch(/^(\w{4} ){7}\w{4}$/);
    await type('v-last', 'AAAA'); await press('Open my vault'); await until(() => /not the last group/.test(document.body.textContent!), 'the wrong group is refused'); expect(door().made).toBe(false);
    await type('v-last', sheet.slice(-4)); await press('Open my vault'); await until(() => door().open, 'it opens'); await wait(80); expect(held()).not.toContain(sheet); expect(held()).not.toContain(PIN); expect(app.querySelector('.v-open')).toBeTruthy();
  }, 20_000);
  it('shows its files with a menu that shares nothing, and names them in no message', async () => {
    const f = await ask('folder', { parent: 'nook', name: `${NAME} box` }); await ask('write', { parent: 'nook', name: `${NAME} letter.txt`, text: `${NAME} words` }); await ask('write', { parent: f.id, name: `${NAME} deep.md`, text: '# x' });
    await go('#/vault'); await until(() => document.body.textContent!.includes(`${NAME} letter.txt`), 'the file is listed'); const items = (await ask('list', { id: 'nook' })).items, file = items.find((x: any) => x.kind === 'file'), labels = menuFor([file]).map((m) => m.label);
    expect(labels).toContain('Move out of the vault'); for (const no of ['Share a locked link', 'Open in another program', 'Move to the private vault']) expect(labels).not.toContain(no); expect(menuFor([(await ask('list', {})).items[0]]).map((m) => m.label)).toContain('Move to the private vault');
    await go(`#/vault/${f.id}`); await until(() => document.body.textContent!.includes(`${NAME} deep.md`), 'its folder opens'); pick.set([]); await (await import('../src/files/actions')).star([file]); await (await import('../src/files/actions')).bin([file]); expect(document.querySelector('.toast-host')!.textContent).not.toContain(NAME); await ask('trash', { ids: [file.id], on: false });
  }, 20_000);
  it('leaves nothing on the page, in what the page keeps, or on any other screen once it is closed', async () => {
    await openIt(); const file = (await until(async () => (await ask('list', { id: 'nook' })).items.find((x: any) => x.kind === 'file'), 'the file')) as any;
    // As much as a person can have open at once: picked, cut, details, search, the viewer with unsaved words, and a window over it.
    pick.set([file.id]); const act = await import('../src/files/actions'); act.cut([file], true); act.details(true, file); await wait(80); await type('vault-search', NAME); await wait(80);
    const { view } = await import('../src/files/viewer'); view(file, undefined, true); const area = await until(() => document.querySelector<HTMLTextAreaElement>('.f-viewer textarea'), 'the text can be changed'); area.value = `${NAME} changed`; area.dispatchEvent(new Event('input')); void import('../src/files/dialogs').then((d) => d.askNote(file)); await until(() => document.querySelector('.sheet.f-small textarea, .sheet.f-small md-outlined-text-field'), 'the note'); for (const f of document.querySelectorAll<any>('.sheet.f-small md-outlined-text-field, .sheet.f-small textarea, .sheet.f-small input')) { f.value = `${NAME} note`; f.dispatchEvent(new Event('input', { bubbles: true })); } await wait(700); expect(held()).toContain(NAME);
    await close(); await until(() => !door().open && !door().busy, 'it closes'); await wait(300); expect(where(/Zanzibar/)).toEqual([]);
    for (const p of PAGES.map((x) => x.id)) { const el = document.createElement('div'); render(viewFor(parse(`#/${p}`)), el); await wait(25); render(viewFor(parse(`#/${p}`)), el); expect(el.textContent, p).not.toContain(NAME); expect(el.innerHTML, p).not.toContain(NAME); }
    find.text = NAME; await go('#/search'); await wait(120); expect(app.querySelector('.f-sheet')!.textContent).toContain('Nothing found'); find.text = ''; await go('#/home'); await wait(60); expect(where(/Zanzibar/)).toEqual([]); expect(JSON.stringify(buildCommands().map((c) => c.label + c.words))).not.toContain(NAME);
    // The words that were being typed were kept before the door closed.
    await openIt(); expect(Buffer.from(await ask('read', { id: file.id })).toString()).toBe(`${NAME} changed`);
  }, 20_000);
  it('a document that is being written in it is saved, and its tab and its page are gone', async () => {
    await openIt(); const { emptyDocument } = await import('../src/docs/empty'), { id } = await ask('write', { parent: 'nook', name: `${NAME} will.docx`, bytes: emptyDocument() }); await go('#/vault'); await until(() => document.body.textContent!.includes(`${NAME} will.docx`), 'it is listed'); await go(`#/doc/${id}`);
    await until(() => [...document.querySelectorAll('.mr-tab-title')].some((t) => t.textContent!.includes(`${NAME} will`)), 'its tab has its name'); await wait(200); expect(settings.get().openTabs).toContain(`doc/${id}`); await close(); await until(() => !door().open, 'closed'); await wait(1400);
    expect(where(/Zanzibar/)).toEqual([]); expect(JSON.stringify(settings.get())).not.toContain(id); expect(location.hash).toBe('#/vault');
  }, 20_000);
  it('moves a file in after one question, and out again', async () => {
    await close(); await until(() => !door().open, 'closed'); const { id } = await ask('write', { name: 'Lease.txt', text: 'rent' }), act = await import('../src/files/actions'); await go('#/files'); await until(() => app.textContent!.includes('Lease.txt'), 'it is in My files');
    void act.intoVault([(await ask('list', {})).items.find((x: any) => x.id === id)]); await type('v-code', PIN); await press('Open'); await press('Move it'); await until(async () => !(await ask('list', {})).items.some((x: any) => x.id === id), 'it left My files'); const mine = (await ask('list', { id: 'nook' })).items.find((x: any) => x.name === 'Lease.txt'); expect(mine).toBeTruthy();
    await go('#/vault'); await until(() => document.body.textContent!.includes('Lease.txt'), 'it is in the vault'); await act.moveTo([mine.id], 'root'); await until(async () => (await ask('list', {})).items.some((x: any) => x.name === 'Lease.txt'), 'it is back');
  }, 20_000);
  it('a wrong PIN says how many tries are left, and the recovery code opens it', async () => {
    await close(); await until(() => !door().open, 'closed'); await go('#/vault'); await type('v-code', '739105'); await press('Open'); await until(() => /9 tries left/.test(document.body.textContent!), 'the tries'); await press('I forgot the PIN'); await type('v-words', sheet); await type('v-one', '739105'); await type('v-two', '739105'); await press('Open'); await until(() => door().open, 'the code opens it');
    await ask('nook.code', { old: '739105', kind: 'pin', code: PIN });
  }, 20_000);
  it('a kept arrangement of windows forgets one page and keeps the rest', () => {
    const leaf = (id: string, ...views: string[]) => ({ type: 'leaf', size: 500, data: { id, views, activeView: views[0] } }), of = (...data: any[]) => ({ grid: { root: { type: 'branch', size: 900, data }, width: 1000, height: 900, orientation: 'HORIZONTAL' }, panels: Object.fromEntries(data.flatMap((d) => d.data.views).map((k: string) => [k, { id: k }])), activeGroup: '1' });
    const gone = (k: string) => k === 'vault'; expect(withoutPages(of(leaf('1', 'vault'), leaf('2', 'files', 'vault')), gone)).toEqual({ ...of(leaf('2', 'files')), activeGroup: undefined }); expect(withoutPages(of(leaf('1', 'vault')), gone)).toBeNull(); const same = of(leaf('1', 'files')); expect(withoutPages(same, gone)).toBe(same);
  });
  it('hidden, it is named nowhere, and a word or holding the name opens the way', async () => {
    { const w = settings.get().workspace, both = { grid: { root: { type: 'branch', size: 900, data: [{ type: 'leaf', size: 1000, data: { id: '1', views: ['files', 'vault'], activeView: 'vault' } }] }, width: 1000, height: 900, orientation: 'HORIZONTAL' }, panels: { files: { id: 'files' }, vault: { id: 'vault' } } }; settings.set({ workspace: { ...w, saved: [{ name: 'Mine', layout: both, at: 1 }] } }); }
    await go('#/vault/settings'); const sw = await until(() => [...document.querySelectorAll<any>('md-switch')].find((x) => x.getAttribute('aria-label') === 'Hide the vault'), 'the switch'); sw.selected = true; sw.dispatchEvent(new Event('change')); await type('v-word', 'grandmother'); await press('Hide it'); await until(() => door().hidden, 'hidden'); await close(); await until(() => !door().open, 'closed'); await go('#/files'); await wait(400);
    expect(JSON.stringify(settings.get())).not.toMatch(/vault/i); expect(settings.get().workspace.saved.map((x) => x.name)).toEqual(['Mine']); expect(where(/vault/i, held().replace(/<style[\s\S]*?<\/style>/g, ''))).toEqual([]); expect(PAGES.some((p) => p.id === 'vault')).toBe(false); expect(buildCommands().some((c) => /vault/i.test(c.label + c.words))).toBe(false); expect(menuFor([(await ask('list', {})).items[0]]).map((m) => m.label).join()).not.toMatch(/vault/i);
    await go('#/vault'); expect(app.textContent).not.toMatch(/closed\. what is in it/i); await go('#/files'); expect(await knock({ word: 'grandma' })).toBe(false);
    const field = app.querySelector<HTMLInputElement>('#find')!; field.value = 'grandmother'; field.dispatchEvent(new Event('input')); field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); await until(() => document.querySelector('#v-code'), 'the door'); await go('#/files'); await until(() => !door().made, 'nobody asks for it any more');
    app.querySelector('.brand')!.dispatchEvent(new Event('pointerdown', { bubbles: true })); await wait(HELD + 200); await until(() => document.querySelector('#v-code'), 'the door after holding the name'); await openIt(); await ask('nook.hide', { on: false });
  }, 20_000);
  it('closes with the files of the account', async () => { await openIt(); await go('#/vault'); await (await import('../src/files/client')).call('lock'); await wait(200); expect(where(/Zanzibar/)).toEqual([]); expect(app.querySelector('.v-open')).toBeNull(); });
});
