// Google as a way in, with a stand-in for the engine: what shows at every step, and that nothing is saved before a yes.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'lit';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const settle = (ms = 25) => new Promise((r) => { setTimeout(r, ms); });
const OUT = { signedIn: false, kept: [], device: { id: 'd', name: 'PC', kind: 'windows' }, can: {}, ready: { firebase: true, google: true } };
const IN = { ...OUT, signedIn: true, email: 'sam@example.com', host: { kind: 'firebase' }, devices: [], places: [], copies: 2, ways: { password: true, google: false, linked: false } };

async function app(state: any, answers: Record<string, (x: any) => any> = {}) {
  vi.resetModules(); document.body.innerHTML = '<div id="app"></div>'; localStorage.clear();
  const asked: [string, any][] = [], ears = new Map<string, ((v: any) => void)[]>(), opened: string[] = [];
  vi.spyOn(window, 'open').mockImplementation(((u: string) => { opened.push(u); return null; }) as any);
  let now = state; const tell = (n: string, v: any) => { for (const f of ears.get(n) ?? []) f(v); };
  const client = await import('../src/files/client');
  client.useDoor({ call: async (op: string, x: any) => { asked.push([op, x]); try { return { value: await (answers[op]?.(x) ?? (op === 'state' ? now : op === 'google.go' ? { page: 'https://accounts.google.com/o/oauth2/v2/auth?x=1' } : op === 'work' ? [] : {})) }; } catch (e) { return { failed: e }; } }, on: (n: string, f: any) => { ears.set(n, [...(ears.get(n) ?? []), f]); return () => { /* stays */ }; } } as any);
  const [{ settings }, load, files, auth, account] = await Promise.all([import('../src/settings'), import('../src/load'), import('../src/files/state'), import('../src/files/auth'), import('../src/files/account')]);
  settings.set({ look: 'modern', language: 'en', onboarded: true } as any);
  const el = document.getElementById('app')!, draw = () => render((auth.cover() ?? account.accountPage()) as any, el); load.setRerender(draw); files.start(); await settle(); draw(); await settle();
  const press = async (name: string) => { const b = [...el.querySelectorAll<HTMLElement>('button, md-filled-button, md-outlined-button, md-text-button, md-filled-tonal-button')].find((x) => x.textContent!.includes(name)); if (!b) throw new Error(`No button ${name} in ${el.textContent}`); b.click(); await settle(); };
  return { el, asked, opened, press, text: () => el.textContent!.replace(/\s+/g, ' '), ops: () => asked.map(([o]) => o).filter((o) => o.startsWith('google')), type: (id: string, v: string) => { const i = el.querySelector<HTMLInputElement>(`#${id}`)!; i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); }, google: async (v: any) => { tell('google', v); await settle(); }, to: async (x: any) => { now = { ...now, ...x }; tell('state', now); await settle(); } };
}
beforeEach(() => { vi.restoreAllMocks(); });

describe('Google as a way in', () => {
  it('is offered only where it can work: a build that has it, and the shared host', async () => {
    expect((await app(OUT)).text()).toContain('Continue with Google');
    expect((await app({ ...OUT, ready: { firebase: true } })).text()).not.toContain('Google');
    expect((await app({ ...OUT, ready: { google: true } })).text()).not.toContain('Continue with Google');
  });
  it('a new account: the browser opens, what is saved is said, and only then it is saved', async () => {
    const a = await app(OUT, { 'google.make': () => ({ sheet: 'AAAA BBBB CCCC DDDD', folder: 'https://drive.google.com/x' }) });
    await a.press('Continue with Google'); expect(a.opened).toEqual(['https://accounts.google.com/o/oauth2/v2/auth?x=1']); expect(a.text()).toContain('Waiting for Google'); expect(a.text()).toContain('never sees your Google password');
    await a.press('Open the page again'); expect(a.opened.length).toBe(2);
    await a.google({ ok: true, next: 'new', email: 'sam@example.com' });
    expect(a.text()).toContain('sam@example.com'); expect(a.text()).toContain('Material Storage key (keep this)'); expect(a.text()).toContain('Anyone who gets into your Google account'); expect(a.ops()).toEqual(['google.go']);
    await a.press('Save it and start'); await a.to(IN); expect(a.ops()).toEqual(['google.go', 'google.make']); expect(a.text()).toContain('Keep this key'); expect(a.text()).toContain('BBBB');
  });
  it('an account with a password is joined; a wrong password stays on the page', async () => {
    const a = await app(OUT, { 'google.join': ({ password }) => { if (password !== 'right') throw { message: 'That is not the password of this account.', code: 'wrong' }; return {}; } });
    await a.press('Continue with Google'); await a.google({ ok: true, next: 'password', email: 'sam@example.com' }); expect(a.text()).toContain('You have an account already');
    a.type('google-password', 'nope'); await a.press('Connect Google'); expect(a.text()).toContain('That is not the password of this account.');
    a.type('google-password', 'right'); await a.press('Connect Google'); await a.to(IN); expect(a.text()).toContain('Ways to sign in'); expect(JSON.stringify(localStorage)).not.toContain('right');
  });
  it('Cancel stops it, and a late answer pulls nobody back', async () => {
    const a = await app(OUT); await a.press('Continue with Google'); await a.press('Cancel'); expect(a.ops()).toEqual(['google.go', 'google.stop']);
    await a.google({ ok: true, next: 'new', email: 'x@y.z' }); expect(a.text()).not.toContain('One file goes'); expect(a.text()).toContain('Continue with Google');
  });
  it('says what Google said when it did not work', async () => {
    const a = await app(OUT); await a.press('Continue with Google'); await a.google({ ok: false, error: { message: 'Google said no, or the page was closed. Nothing was changed.', code: 'google-no' } });
    expect(a.text()).toContain('Nothing was changed.'); expect(a.text()).toContain('Email');
  });
  it('the account page adds it, and never takes off the only way in', async () => {
    const a = await app(IN); expect(a.text()).toContain('Works on every device'); await a.press('Continue with Google'); expect(a.asked.find(([o]) => o === 'google.go')![1]).toEqual({ what: 'connect' }); expect(a.text()).toContain('Waiting for Google');
    await a.google({ ok: true, next: 'connected' }); await a.to({ ways: { password: false, google: true, linked: true, folder: 'https://drive.google.com/x' } });
    expect(a.text()).toContain('Set a password'); expect(a.text()).not.toContain('Change the password'); const off = [...a.el.querySelectorAll('md-text-button')].find((b) => b.textContent!.includes('Take Google off'))!; expect(off.hasAttribute('disabled') || (off as any).disabled).toBe(true);
    await a.press('Open the folder'); expect(a.opened.at(-1)).toBe('https://drive.google.com/x');
  });
  it('a locked account opens with Google, and asks no password it does not have', async () => {
    const a = await app({ ...IN, locked: true, ways: { password: false, google: true, linked: true } }); expect(a.el.querySelector('#unlock')).toBeNull();
    await a.press('Continue with Google'); expect(a.asked.find(([o]) => o === 'google.go')![1]).toEqual({ what: 'unlock' }); expect(a.text()).toContain('Waiting for Google');
  });
  it('every error of the engine has its Cantonese', () => {
    const yue = JSON.parse(readFileSync(resolve(__dirname, '../src/yue.json'), 'utf8')), src = readFileSync(resolve(__dirname, '../../core/src/accounts/google.js'), 'utf8') + readFileSync(resolve(__dirname, '../../core/src/accounts/google-ops.js'), 'utf8');
    const said = [...src.matchAll(/(?:AccountError\('[\w-]+', |^ {2}[\w-]+: |new AccountError\('wrong', )(?:'((?:[^'\\]|\\.)+)')/gm)].map((m) => m[1]).filter((x) => / /.test(x)); expect(said.length).toBeGreaterThan(8);
    expect(said.filter((x) => !(x in yue))).toEqual([]);
  });
});
