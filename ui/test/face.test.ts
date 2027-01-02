// Opening with a face, a finger or the code of the phone: that only a signed out account asks by itself, what the
// screens say, and that nothing of the files shows before somebody answered. The phone and the engine behind the door are stand-ins.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'lit';
// @ts-expect-error a plain module that the scripts use as well
import { missing, parity } from '../../scripts/parity.mjs';

const KEY = 'material-storage.face.v1', IDLE = 'material-storage.idle.v1';
const settle = (ms = 30) => new Promise((r) => { setTimeout(r, ms); });
let hidden = false, off: (() => void)[] = [];
Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
type Yes = { yes: boolean; why?: string; bound?: boolean };
interface Set { computer?: boolean; platform?: string; about?: any; state?: any; says?: Yes; work?: any[] }

const KEPT = { vault: 'v1', email: 'sam@example.com', host: { kind: 'own', base: 'https://host.example.com' }, face: 'bound' }, OUT = { state: { signedIn: false, kept: [KEPT] } };
/** The app on a phone, with everything of it fresh, as after a start. */
async function phone(o: Set = {}) {
  vi.resetModules(); document.body.innerHTML = '<div id="app"></div>'; hidden = false; location.hash = '#/files';
  const p: any = { says: { yes: true, bound: true }, native: [] as [string, any][], asked: [] as [string, any][], about: { biometric: true, way: 'face-id', ...o.about }, slow: undefined as Promise<void> | undefined, ears: new Map<string, ((v: any) => void)[]>(), work: o.work ?? [] };
  Object.assign(p, { says: o.says ?? p.says });
  p.state = { signedIn: true, locked: false, email: 'sam@example.com', host: { kind: 'device' }, device: { id: 'd', name: 'Phone', kind: 'ios' }, devices: [], copies: 2, can: {}, ready: {}, places: [], sync: { state: 'idle', at: 0, done: 0, total: 0, errors: [], holes: 0 }, ...o.state };
  const tell = (name: string, v: any) => { for (const f of p.ears.get(name) ?? []) f(v); };
  p.tell = (x: any) => { p.state = { ...p.state, ...x }; tell('state', p.state); }; p.jobs = (l: any[]) => { p.work = l; tell('work', l); };
  (globalThis as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => o.platform ?? 'ios', nativePromise: async (_: string, what: string, x: any) => { p.native.push([what, x]); return what === 'about' ? p.about : {}; } };
  if (o.computer) delete (globalThis as any).Capacitor;
  const answers: Record<string, (x: any) => any> = {
    formats: () => [{ id: 'zip', ext: 'zip', name: 'Zip' }], item: () => ({ inside: { size: 1, files: 1 } }),
    state: () => p.state, work: () => p.work, clashes: () => p.same ?? [],
    'face.on': async () => { await p.slow; if (p.says.yes) setTimeout(() => p.tell({ face: p.says.bound === false ? 'screen' : 'bound' }), 5); return p.says; },
    'face.off': () => { p.tell({ face: undefined }); return {}; },
    'face.open': async () => { await p.slow; if (p.says.yes && p.state.locked) setTimeout(() => p.tell({ locked: false }), 20); return p.says; },
    'face.password': (x) => { if (x.password !== 'right') throw { message: 'That is not the password.', code: 'wrong' }; return {}; },
    unlock: (x) => { if (x.password !== 'right') throw { message: 'That is not the password.', code: 'wrong' }; setTimeout(() => p.tell({ locked: false }), 5); return {}; },
    signOut: (x) => { p.tell({ signedIn: false, locked: false, kept: p.state.face && !x.forget ? [KEPT] : [] }); return {}; },
    'kept.open': async () => { await p.slow; if (p.says.yes) setTimeout(() => p.tell({ signedIn: true, kept: undefined, face: 'bound' }), 5); return p.says; },
    'kept.password': (x) => { if (x.password !== 'right') throw { message: 'That is not the password.', code: 'wrong' }; setTimeout(() => p.tell({ signedIn: true, kept: undefined, face: 'bound' }), 5); return {}; },
    'kept.forget': () => { p.tell({ kept: [] }); return {}; },
    lock: () => { setTimeout(() => p.tell({ locked: true }), 5); return {}; },
  };
  const client = await import('../src/files/client'); client.useDoor({ call: async (op, x) => { p.asked.push([op, x]); try { if (p.fail === op) throw { message: 'Sign in first.', code: 'signed-out' }; return { value: await (answers[op]?.(x) ?? {}) }; } catch (e) { return { failed: e }; } }, on: (n, f) => { p.ears.set(n, [...(p.ears.get(n) ?? []), f]); return () => {}; } });
  const [{ settings }, load, state, face, idle, auth, veil] = await Promise.all([import('../src/settings'), import('../src/load'), import('../src/files/state'), import('../src/files/face'), import('../src/files/idle'), import('../src/files/auth'), import('../src/files/veil')]);
  settings.set({ look: 'modern', language: 'en', onboarded: true } as any);
  const el = document.getElementById('app')!, draw = () => render((auth.cover() ?? '') as any, el); load.setRerender(draw);
  const adds: [EventTarget, string, any, any][] = [], was = document.addEventListener; document.addEventListener = ((t: string, f: any, x: any) => { adds.push([document, t, f, x]); was.call(document, t, f, x); }) as any;
  const timers = vi.spyOn(globalThis, 'setInterval'); (await import('../src/files/safety')).start(); state.start(); face.start(); idle.start(); document.addEventListener = was;
  const every = timers.mock.results.map((r) => r.value); timers.mockRestore(); off.push(() => { for (const t of every) clearInterval(t); for (const [e, t, f, x] of adds) e.removeEventListener(t, f, x); });
  await settle(); draw(); await settle();
  return Object.assign(p, {
    el, draw, face, idle, veil: veil.veil, settings, text: () => { draw(); return el.textContent!.replace(/\s+/g, ' ').trim(); }, count: (op: string) => p.asked.filter(([x]: [string]) => x === op).length,
    press: async (label: string) => { draw(); const b = [...el.querySelectorAll<HTMLElement>('md-filled-button, md-filled-tonal-button, md-text-button, button')].find((x) => x.textContent!.includes(label)); if (!b) throw new Error(`No button ${label} in: ${el.textContent}`); b.click(); await settle(); },
    type: (v: string) => { const i = el.querySelector<HTMLInputElement>('#unlock')!; i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); },
    leave: async (ms: number) => { hidden = true; document.dispatchEvent(new Event('visibilitychange')); const now = Date.now(); hidden = false; const t = vi.spyOn(Date, 'now').mockReturnValue(now + ms); document.dispatchEvent(new Event('visibilitychange')); t.mockRestore(); await settle(80); },
  });
}
beforeEach(() => { localStorage.clear(); });
afterEach(() => { for (const f of off) f(); off = []; delete (globalThis as any).Capacitor; hidden = false; });

describe('the offer', () => {
  it('comes once on a phone that can, changes no lock after a yes, and is gone', async () => {
    localStorage.setItem(IDLE, '15'); const p = await phone(); expect(p.text()).toContain('Open with Face ID?'); expect(p.text()).toContain('Whoever knows the iPhone code can open them too.'); expect(document.activeElement?.tagName).toBe('H1');
    await p.press('Use Face ID'); expect(p.count('face.on')).toBe(1); expect(p.text()).toBe(''); expect(localStorage.getItem(KEY)).toBe('on'); expect(localStorage.getItem(IDLE)).toBe('15'); expect(p.native.filter(([x]: [string]) => x === 'cover')).toEqual([['cover', { on: false }]]); expect(p.state.locked).toBe(false);
    await p.face.turnOff(); await settle(); expect(localStorage.getItem(IDLE)).toBe('15'); expect(p.text()).toBe('');
  });
  it('says what it does not do: it asks only after signing out, and an unlocked phone opens the app', async () => {
    const t = (await phone()).text(); expect(t).toContain('While you are signed in it never asks, not when the app starts and not when you come back. After you sign out it asks each time the app opens.'); expect(t).not.toContain('never when the app starts'); expect(t).toContain('While you are signed in, anybody who can use this unlocked device can open the app.'); expect(t).toContain('Settings has one: Lock by itself.'); expect(t).not.toContain('10 seconds');
  });
  it('stays away after "Not now", also at the next start', async () => {
    const p = await phone(); await p.press('Not now'); expect(p.text()).toBe(''); expect(p.count('face.on')).toBe(0); expect((await phone()).text()).toBe('');
  });
  it('changes nothing without a yes, and says so', async () => {
    for (const why of ['no', 'cancel']) { const p = await phone({ says: { yes: false, why } }); await p.press('Use Face ID'); expect(p.text()).toContain('Not turned on, because this device did not say yes.'); expect(localStorage.getItem(KEY)).toBeNull(); expect(localStorage.getItem(IDLE)).toBeNull(); expect(p.text()).toContain('Not now'); }
  });
  it('does not come without a code on the phone, outside a phone, over a dialog or while work runs', async () => {
    expect((await phone({ about: { biometric: false } })).text()).toBe('');
    const p = await phone({ work: [{ id: 'w', kind: 'in', title: 'a', state: 'running', done: 1, total: 2, unit: 'bytes' }] }); expect(p.text()).toBe(''); p.jobs([]);
    const d = document.createElement('div'); d.setAttribute('role', 'dialog'); document.body.append(d); expect(p.text()).toBe(''); d.remove(); expect(p.text()).toContain('Open with Face ID?');
    delete (globalThis as any).Capacitor; const { cover } = await import('../src/files/auth'); expect(cover()).toBeNull();
  });
  it('is asked anew for the next account after signing out', async () => {
    localStorage.setItem(KEY, 'later'); const p = await phone(); expect(p.text()).toBe(''); p.tell({ signedIn: false }); expect(localStorage.getItem(KEY)).toBeNull(); p.tell({ signedIn: true }); await settle(); expect(p.text()).toContain('Open with Face ID?');
  });
});

describe('the names', () => {
  const at = async (o: Set, yue = false) => { const p = await phone(o); if (yue) p.settings.set({ language: 'yue' } as any); return p.text(); };
  it('follow what the phone has', async () => {
    for (const [o, name] of [[{ about: { way: 'touch-id' } }, 'Touch ID'], [{ about: { way: 'code' } }, 'the iPhone code'], [{ about: { way: 'code', pad: true } }, 'the iPad code'], [{ about: { way: 'something new' } }, 'the iPhone code'], [{ platform: 'android', about: { way: 'finger' } }, 'your fingerprint'], [{ platform: 'android', about: { way: 'face' } }, 'your face'], [{ platform: 'android', about: { way: 'both' } }, 'your face or fingerprint'], [{ platform: 'android', about: { way: 'code' } }, 'the screen lock']] as [Set, string][]) { const t = await at(o); expect(t, name).toContain(`Open with ${name}?`); expect(t).toContain(`Then ${name} opens them again`); }
    expect(await at({ about: { way: 'code' } })).not.toContain('Whoever knows');
  });
  it('have a space only between Chinese and Latin letters', async () => {
    expect(await at({}, true)).toContain('用 Face ID 打開？'); expect(await at({ platform: 'android', about: { way: 'finger' } }, true)).toContain('用指紋打開？'); expect(await at({ about: { way: 'code' } }, true)).toContain('用 iPhone 密碼打開？'); expect(await at({}, true)).toContain('知道 iPhone 密碼嘅人都開到。');
  });
  it('begin a sentence large', async () => { const p = await phone({ platform: 'android', about: { way: 'finger' } }); expect(p.face.named('Yes. {name} opens it.', '得。')).toBe('Yes. Your fingerprint opens it.'); });
});

const LOCKED = { state: { locked: true, face: 'bound' } };
describe('the lock screen', () => {
  it('offers the face only to somebody who turned it on: never asked for or turned off, it takes the password alone', async () => {
    let p = await phone({ state: { locked: true } }); await settle(80); expect(p.text()).toContain('Locked'); expect(p.text()).not.toContain('Open with Face ID'); expect(p.el.querySelector('#unlock')).not.toBeNull(); expect(p.count('face.open')).toBe(0);
    p = await phone({ state: { face: 'bound' } }); await p.face.turnOff(); await settle(); p.tell({ locked: true }); await settle(80); expect(p.text()).toContain('Locked'); expect(p.text()).not.toContain('Open with Face ID');
  });
  it('never asks by itself: not at a start, not after a lock by hand, and not when the app comes back', async () => {
    let p = await phone(LOCKED); await settle(80); for (let i = 0; i < 3; i++) { p.draw(); await settle(10); } await p.leave(3000); await p.leave(20_000); await settle(60); expect(p.count('face.open')).toBe(0); expect(p.text()).toContain('Open with Face ID');
    await p.press('Open with Face ID'); await settle(80); expect(p.count('face.open')).toBe(1); expect(p.text()).toBe(''); expect(p.count('unlock')).toBe(0);
    p = await phone({ state: { face: 'bound' } }); await p.face.lockNow(); await settle(60); expect(p.text()).toContain('Locked'); await p.leave(1000); await p.leave(20_000); await settle(60); expect(p.count('face.open')).toBe(0);
  });
  it('says so after a no, and can be asked again', async () => {
    for (const why of ['no', 'cancel']) {
      const p = await phone({ ...LOCKED, says: { yes: false, why } }); await p.press('Open with Face ID'); expect(p.text().includes('That did not work.')).toBe(why === 'no'); expect(p.text()).toContain('Open with Face ID'); expect(p.el.querySelector('#unlock')).toBeTruthy();
      p.says = { yes: true }; await p.press('Open with Face ID'); await settle(80); expect(p.count('face.open')).toBe(2); expect(p.text()).toBe('');
    }
  });
  it('says that it asks while the window of the phone is there', async () => {
    const p = await phone({ ...LOCKED, says: { yes: false, why: 'cancel' } }); let go = () => {}; p.slow = new Promise<void>((r) => { go = r; });
    await p.press('Open with Face ID'); expect(p.text()).toContain('Asking'); expect(p.el.querySelector('[aria-busy=true]')).toBeTruthy(); await p.leave(20_000); go(); await settle(60); await p.leave(500); expect(p.count('face.open')).toBe(1);
  });
  it('keeps the button and does not ask by itself after "Lock by itself", with the face on', async () => {
    const p = await phone(LOCKED); await settle(60); expect(p.count('face.open')).toBe(0); expect(p.text()).toContain('Open with Face ID'); await p.press('Open with Face ID'); expect(p.count('face.open')).toBe(1);
  });
  it('says why, and keeps the password', async () => {
    for (const [why, words, button] of [['many', 'Too many tries.', true], ['gone', 'This device no longer has the key for Face ID.', false], ['unkept', 'This device could not keep the key for Face ID. Type your password.', false], ['none', 'This device has no code any more', false], ['new', 'The faces or fingers of this device were changed.', false], ['changed', 'The password of this account was changed on another device.', false], ['signin', 'The password may have been changed on another device.', false], ['removed', 'This account is not at its host any more.', false]] as [string, string, boolean][]) {
      const p = await phone({ ...LOCKED, says: { yes: false, why } }); await p.press('Open with Face ID'); expect(p.text()).toContain(words); expect(p.text().includes('Open with Face ID')).toBe(button); p.type('wrong'); await p.press('Open'.padEnd(4)); p.type('right');
      p.el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); await settle(60); expect(p.asked.filter(([x]: [string]) => x === 'unlock').at(-1)).toEqual(['unlock', { password: 'right' }]); expect(p.text()).toBe('');
    }
  });
  it('has no way in but the password when the code of the phone is gone', async () => {
    const p = await phone({ ...LOCKED, about: { biometric: false } }); await settle(60); expect(p.count('face.open')).toBe(0); expect(p.text()).toContain('only your password opens the files'); expect(p.text()).not.toContain('Open with'); expect(document.activeElement?.id).toBe('unlock');
  });
  it('brings up no keyboard: the focus is on the button that asks', async () => { const p = await phone({ ...LOCKED, says: { yes: false, why: 'cancel' } }); await settle(1100); p.settings.set({ look: 'plain' } as any); p.draw(); p.tell({ locked: false }); p.tell({ locked: true }); await settle(80); p.draw(); await settle(); expect(document.activeElement?.closest('.f-main')).toBeTruthy(); expect(p.el.querySelector('#unlock')!.hasAttribute('autofocus')).toBe(false); });
});

describe('signed out on this phone', () => {
  afterEach(() => { document.querySelectorAll('md-dialog').forEach((d) => d.dispatchEvent(new Event('closed'))); });
  const dialog = () => document.querySelector<HTMLElement>('md-dialog, dialog[open]'), answer = async (label: string) => { const d = dialog() as any, b = [...d.querySelectorAll('[value]')].find((x: any) => x.textContent.trim() === label) as HTMLElement; d.returnValue = b.getAttribute('value') ?? (b as any).value; d.dispatchEvent(new Event('closed')); await settle(80); }, NO: Yes = { yes: false, why: 'cancel' };
  const out = async (p: any) => { const { signOut } = await import('../src/files/auth'), done = signOut(); await settle(); return done; };
  it('asks once by itself after signing out, and at a later start, and opens', async () => {
    let p = await phone({ state: { face: 'bound' }, says: NO }); void out(p); await settle(60); await answer('Sign out'); p.draw(); await settle(80); expect(p.count('signOut')).toBe(1); expect(p.count('kept.open')).toBe(1); expect(p.text()).toContain('Signed out'); expect(p.text()).toContain('sam@example.com');
    for (let i = 0; i < 5; i++) { p.draw(); await settle(10); } p.tell({}); await p.leave(3000); await p.leave(20_000); p.draw(); await settle(60); expect(p.count('kept.open')).toBe(1); await settle(1100); p.says = { yes: true }; await p.press('Open with Face ID'); await settle(80); expect(p.count('kept.open')).toBe(2); expect(p.text()).toBe('');
    p = await phone(OUT); await settle(80); expect(p.count('kept.open')).toBe(1); expect(p.asked.find(([x]: [string]) => x === 'kept.open')[1].vault).toBe('v1'); expect(p.text()).toBe('');
    // Signed out again, it is a new screen and asks again.
    p.says = NO; await settle(1100); p.tell({ signedIn: false, kept: [KEPT] }); p.draw(); await settle(80); expect(p.count('kept.open')).toBe(2);
  });
  it('says what stays before it signs out, and forgetting the phone is a choice of its own', async () => {
    let p = await phone({ state: { face: 'bound', places: [{ id: 'g', kind: 'github' }], host: { kind: 'own', base: 'x' } } }); void out(p); await settle(60); const t = dialog()!.textContent!; for (const x of ['This device keeps your account, your files and their key, all locked.', 'Only Face ID, the iPhone code or your password opens them again.', 'What was not sent yet waits here', 'Sign out and forget this phone']) expect(t).toContain(x);
    await answer('Cancel'); expect(p.count('signOut')).toBe(0); void out(p); await settle(60); await answer('Sign out and forget this phone'); expect(dialog()!.textContent).toContain('What was not sent yet is sent first.'); await answer('Sign out'); await settle(60); expect(p.count('sync')).toBe(1); expect(p.asked.find(([x]: [string]) => x === 'signOut')[1]).toEqual({ forget: true }); p.draw(); await settle(60); expect(p.count('kept.open')).toBe(0); expect(p.text()).not.toContain('Signed out');
    p = await phone({ about: { way: 'code' }, state: { face: 'bound' } }); void out(p); await settle(60); expect(dialog()!.textContent).toContain('Only the iPhone code or your password opens them again.'); await answer('Cancel');
    expect(readFileSync('src/styles/files.css', 'utf8'), 'all three answers stay in the window').toContain('md-dialog > [slot=actions] { flex-wrap: wrap; }');
    p = await phone({ state: { face: 'screen' } }); void out(p); await settle(60); expect(dialog()!.textContent).toContain('This device cannot tie the key to Face ID.'); await answer('Cancel');
    localStorage.setItem(KEY, 'off'); p = await phone(); void out(p); await settle(60); expect(dialog()!.textContent).not.toContain('forget'); await answer('Sign out'); expect(p.asked.find(([x]: [string]) => x === 'signOut')[1]).toEqual({ forget: false });
  });
  it('opens with the password too, and leads to the recovery key and to another account', async () => {
    const p = await phone({ ...OUT, says: NO }); await settle(60); p.type('wrong'); const submit = async () => { p.el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); await settle(60); }; await submit(); expect(p.text()).toContain('That is not the password.');
    await p.press('I forgot the password'); expect(p.text()).toContain('Recovery key'); expect(p.el.querySelector('#gate-email').value).toBe('sam@example.com'); expect(p.el.querySelector('#gate-base').value).toBe('https://host.example.com');
    await p.press('Back to sam@example.com'); await p.press('Use another account'); expect(p.text()).toContain('Welcome back'); expect(p.el.querySelector('#gate-email').value).toBe(''); await p.press('Back to sam@example.com'); expect(p.count('kept.open')).toBe(1); p.type('right'); await submit(); expect(p.text()).toBe('');
  });
  it('says why only the password opens it, and then asks nobody', async () => {
    for (const [why, words] of [['changed', 'The password of this account was changed'], ['signin', 'The password may have been changed'], ['removed', 'This account is not at its host any more.'], ['gone', 'no longer has the key'], ['new', 'faces or fingers of this device were changed'], ['unkept', 'could not keep the key']]) {
      const p = await phone({ state: { signedIn: false, kept: [{ ...KEPT, why }] } }); await settle(60); expect(p.text()).toContain(words); expect(p.text()).not.toContain('Open with'); expect(p.count('kept.open')).toBe(0); expect(document.activeElement?.id).toBe('unlock');
    }
    const p = await phone({ ...OUT, about: { biometric: false } }); await settle(60); expect(p.count('kept.open')).toBe(0); expect(p.text()).toContain('This device has no code any more'); expect(p.text()).not.toContain('Open with');
  });
  it('shows several accounts, and forgets one only after a question', async () => {
    const p = await phone({ state: { signedIn: false, kept: [KEPT, { ...KEPT, vault: 'v2', email: 'kim@example.com' }] }, says: NO }); await settle(1100); await p.press('Open kim@example.com'); p.says = { yes: true }; expect(p.text()).toContain('Open sam@example.com'); void p.press('Forget it on this device'); await settle(60); expect(dialog()!.textContent).toContain('What was not sent yet is lost for good.'); await answer('Cancel'); expect(p.count('kept.forget')).toBe(0);
    void p.press('Forget it on this device'); await settle(60); await answer('Forget it'); expect(p.asked.find(([x]: [string]) => x === 'kept.forget')[1]).toEqual({ vault: 'v2' });
  });
});

describe('a start', () => {
  it('shows the files and asks nobody, with the face on', async () => { const p = await phone({ state: { face: 'bound' } }); await p.leave(3000); await p.leave(3_600_000); await settle(60); expect(p.text()).toBe(''); expect(p.count('lock')).toBe(0); expect(p.count('face.open')).toBe(0); expect(p.native.some(([x, o]: [string, any]) => x === 'cover' && o.on)).toBe(false); });
  it('gives back the time that the version before had changed, once', async () => {
    localStorage.setItem(IDLE, '-1'); localStorage.setItem('material-storage.face.idle', '15'); let p = await phone({ state: { face: 'bound' } }); expect(p.idle.idleAfter()).toBe(15); p.idle.setIdle(-1); p = await phone({ state: { face: 'bound' } }); expect(p.idle.idleAfter()).toBe(-1);
  });
  it('locks when a chosen time ran out after the phone ended the app, and only then', async () => {
    const LEFT = 'material-storage.idle.left', at = async (idle: string, ago: number) => { localStorage.setItem(IDLE, idle); localStorage.setItem(LEFT, String(Date.now() - ago)); const p = await phone({ state: { face: 'bound' } }), covered = p.veil.on; p.tell({}); await settle(80); expect(p.count('face.open')).toBe(0); return [covered, p.state.locked]; };
    expect(await at('-1', 20_000)).toEqual([true, true]); expect(await at('-1', 3000)).toEqual([false, false]); expect(await at('5', 200_000)).toEqual([false, false]); expect(await at('5', 400_000)).toEqual([true, true]); expect(await at('0', 9e9)).toEqual([false, false]);
    hidden = true; document.dispatchEvent(new Event('visibilitychange')); expect(Number(localStorage.getItem(LEFT))).toBeGreaterThan(0); hidden = false; document.dispatchEvent(new Event('visibilitychange')); expect(localStorage.getItem(LEFT)).toBeNull();
  });
});

describe('leaving the app, with "Lock by itself" chosen', () => {
  const ON = { state: { face: 'bound' } }, JOB = { id: 'w', kind: 'in', title: 'secret plans.pdf', state: 'running', done: 64, total: 100, unit: 'bytes' };
  it('locks after 10 seconds, and not before', async () => {
    localStorage.setItem(IDLE, '-1'); const p = await phone({ ...ON, says: { yes: false, why: 'cancel' } }); await p.leave(4000); expect(p.count('lock')).toBe(0); await p.leave(11_000); expect(p.count('lock')).toBe(1); expect(p.state.locked).toBe(true); expect(p.text()).toContain('Locked'); expect(p.count('face.open')).toBe(0);
  });
  it('tells the phone to take its cover away only after the lock screen stands', async () => {
    localStorage.setItem(IDLE, '-1'); const p = await phone({ ...ON, says: { yes: false, why: 'cancel' } }); p.native.length = 0; const seen: boolean[] = [], was = (globalThis as any).Capacitor.nativePromise; (globalThis as any).Capacitor.nativePromise = (a: string, what: string, x: any) => { if (what === 'uncovered') seen.push(p.el.textContent!.includes('Locked')); return was(a, what, x); }; await p.leave(20_000); await settle(60); expect(seen).toEqual([true]);
  });
  it('covers the files while work runs, names none, and locks when it is done', async () => {
    localStorage.setItem(IDLE, '-1'); const p = await phone({ ...ON, work: [JOB], says: { yes: false, why: 'cancel' } }), bar = await import('../src/workbar'); bar.provide('files', () => p.work.filter((w: any) => !w.ended).map((w: any) => ({ id: w.id, icon: 'lock', title: w.title, share: w.done / w.total })));
    await p.leave(20_000); expect(p.count('lock')).toBe(0); expect(p.veil.on).toBe(true); expect(p.text()).toContain('Still working'); expect(p.text()).toContain('64%'); expect(p.el.innerHTML).not.toContain('secret plans'); (await import('../src/palette')).openPalette(); expect(document.querySelector('#palette-input')).toBeNull();
    p.jobs([{ ...JOB, state: 'done', ended: 1 }]); await settle(1200); p.idle.look(); await settle(60); expect(p.count('lock')).toBe(1); expect(p.state.locked).toBe(true); expect(document.body.textContent).not.toContain('secret plans'); expect(p.text()).not.toContain('Still working');
  });
  it('a wrong password never lifts the cover, and the right one or the face does', async () => {
    localStorage.setItem(IDLE, '-1'); const p = await phone({ ...ON, work: [JOB], says: { yes: false, why: 'cancel' } }); await p.leave(20_000); await settle(1100);
    p.type('wrong'); p.el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); await settle(); expect(p.text()).toContain('That is not the password.'); expect(p.veil.on).toBe(true);
    p.type('right'); p.el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); await settle(); expect(p.text()).toBe(''); expect(p.count('unlock')).toBe(0); expect(p.count('face.password')).toBe(2);
    p.says = { yes: true }; await p.leave(20_000); await p.press('Open with Face ID'); await settle(60); expect(p.text()).toBe(''); expect(p.count('lock')).toBe(0);
  });
  it('leaves nothing above the lock screen', async () => {
    localStorage.setItem(IDLE, '-1'); const p = await phone({ ...ON, says: { yes: false, why: 'cancel' } }), { openModal } = await import('../src/modal'), { contextMenu } = await import('../src/ui'), { html } = await import('lit');
    let asked = 0; openModal(() => html`<p>secret plans.pdf</p>`, { label: 'x', leave: async () => { asked++; return false; } }); contextMenu(0, 0, [{ label: 'secret plans.pdf', run: () => {} }]); await p.leave(20_000); expect(document.body.textContent).not.toContain('secret plans'); expect(asked).toBe(0); expect(document.getElementById('app')!.hasAttribute('inert')).toBe(false);
  });
  it('without the switch, work still holds off the lock and nothing is covered', async () => { localStorage.setItem(IDLE, '-1'); localStorage.setItem(KEY, 'off'); const p = await phone({ work: [JOB] }); await p.leave(20_000); expect(p.count('lock')).toBe(0); expect(p.text()).toBe(''); });
});

describe('what ends behind the lock screen', () => {
  const NO: Yes = { yes: false, why: 'cancel' }, job = (o: object = {}) => ({ id: 'w', kind: 'in', title: 'secret plans.pdf', state: 'running', done: 64, total: 100, unit: 'bytes', items: { done: 1, total: 1 }, ...o }), said = () => [...document.querySelectorAll('.toast span')].map((x) => x.textContent);
  const lost = (o: object = {}) => job({ state: 'failed', error: 'The disk is full.', ended: 1, ...o }), well = (o: object = {}) => job({ state: 'done', ended: 1, ...o });
  const password = async (p: any) => { p.draw(); p.type('right'); p.el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); await settle(200); };
  /** Covered while work runs, and then it ends this way and the files lock. */
  const ending = async (work: any[], l: any[]) => { localStorage.setItem(IDLE, '-1'); const p = await phone({ state: { face: 'bound' }, work, says: NO }); await p.leave(20_000); expect(p.veil.on).toBe(true); await settle(1100); p.jobs(l); await settle(200); expect(p.state.locked).toBe(true); expect(said()).toEqual([]); expect(document.body.textContent).not.toContain('secret plans'); return p; };
  it('a file that did not go in is named once the files are open, and once only', async () => {
    const p = await ending([job()], [lost()]); p.jobs([lost()]); await password(p); expect(said()).toEqual(['secret plans.pdf: The disk is full.']);
    document.querySelector('.toast')!.remove(); p.jobs([lost()]); p.tell({}); await settle(); expect(said()).toEqual([]);
  });
  it('a file that went in is told as well, and after the face too', async () => { const p = await ending([job()], [well()]); p.says = { yes: true }; await p.press('Open with Face ID'); await settle(150); expect(said()).toEqual(['secret plans.pdf is locked on this device.']); });
  it('when the cover is lifted before the last work is done', async () => {
    localStorage.setItem(IDLE, '-1'); const a = job(), b = job({ id: 'x', title: 'b.pdf' }), p = await phone({ state: { face: 'bound' }, work: [a, b], says: NO }); await p.leave(20_000); await settle(1100); p.jobs([lost(), b]); expect(said()).toEqual([]); await password(p); expect(p.count('lock')).toBe(0); expect(said()).toEqual(['secret plans.pdf: The disk is full.']);
  });
  it('several make one message that names what went wrong, since a phone shows only the last', async () => {
    const ids = ['a', 'b', 'c', 'd', 'e'], p = await ending(ids.map((id) => job({ id })), [...ids.slice(0, 4).map((id) => lost({ id, title: `${id}.pdf` })), well({ id: 'e' })]); await password(p); expect(said().at(-1)).toBe('4 things need a look: a.pdf, b.pdf, c.pdf and 1 more.');
  });
  it('what ends while the app is away is told on coming back, soon or late', async () => {
    for (const ms of [3000, 20_000]) {
      localStorage.setItem(IDLE, '-1'); const p = await phone({ state: { face: 'bound' }, work: [job()], says: NO }); hidden = true; document.dispatchEvent(new Event('visibilitychange')); p.jobs([lost()]); expect(said()).toEqual([]);
      const now = Date.now(), t = vi.spyOn(Date, 'now').mockReturnValue(now + ms); hidden = false; document.dispatchEvent(new Event('visibilitychange')); t.mockRestore(); await settle(150); if (ms > 10_000) { expect(p.state.locked).toBe(true); expect(said()).toEqual([]); await password(p); } expect(said()).toEqual(['secret plans.pdf: The disk is full.']);
    }
  });
  it('a download that was saved is told too, and nobody hears of it after signing out', async () => {
    localStorage.setItem(IDLE, '-1'); let p = await phone({ state: { face: 'bound' }, work: [job()], says: NO }); const sent = () => { for (const f of p.ears.get('sent')) f({ path: '/x/secret plans.pdf' }); };
    await p.leave(20_000); await settle(1100); sent(); expect(said()).toEqual([]); await password(p); expect(said()).toEqual(['Saved: secret plans.pdf']);
    p = await phone({ state: { face: 'bound' }, work: [job()], says: NO }); await p.leave(20_000); sent(); p.tell({ signedIn: false, face: undefined }); await settle(); p.tell({ signedIn: true }); await settle(100); expect(said()).toEqual([]);
  });
  it('paused work keeps nothing open: it locks, never says that it works, and tells what the lock stopped', async () => {
    const held = job({ state: 'paused' }), stopped = job({ state: 'stopped', ended: 1 });
    for (const face of ['bound', undefined]) {
      localStorage.setItem(IDLE, '-1'); localStorage.setItem(KEY, 'off'); const p = await phone({ state: { face }, work: [held], says: NO }); p.ears.get('state').unshift((s: any) => { if (s.locked) p.jobs([stopped]); });
      await p.leave(20_000); expect(p.count('lock')).toBe(1); expect(p.state.locked).toBe(true); expect(p.text()).not.toContain('Still working'); expect(said()).toEqual([]); await password(p); expect(said()).toEqual(['secret plans.pdf was paused, and locking stopped it. Please start it again.']);
    }
    // The person who presses Stop needs no message. Next to running work it still waits behind the cover.
    localStorage.setItem(IDLE, '-1'); const p = await phone({ state: { face: 'bound' }, work: [held], says: NO }); p.jobs([stopped]); expect(said()).toEqual([]);
    p.jobs([held, job({ id: 'x' })]); await p.leave(20_000); expect(p.count('lock')).toBe(0); expect(p.text()).toContain('Still working'); p.jobs([held]); await settle(1200); p.idle.look(); await settle(60); expect(p.count('lock')).toBe(1);
  });
});

describe('sending and the lock screen', () => {
  const NO: Yes = { yes: false, why: 'cancel' }, said = () => [...document.querySelectorAll('.toast span')].map((x) => x.textContent), G = { id: 'g', kind: 'github', owner: 'me', repo: 'r', away: false, off: false, bytes: 1, parts: 1 };
  const calm = { files: 3, waiting: 0, short: 0, failed: 0, fails: [], unknown: 0, spread: 0, open: 0, least: 1, checked: true, places: ['g'], everywhere: ['g'], used: ['g'], spreadAt: [], since: 1, batch: null, finished: null, mark: 1 }, PARTS = { state: 'working', at: 0, done: 1, total: 9, errors: [], holes: 0, stage: 'parts', now: { place: 'g', part: 'p', size: 1, at: 1 } };
  const SENDING = { places: [G], sync: PARTS, standing: { ...calm, waiting: 3, open: 3, everywhere: [], batch: { files: 3, done: 0, bytes: 1, total: 9, parts: 1, of: 9, last: 1 } } }, IDLES = { ...PARTS, state: 'idle', stage: undefined, now: undefined, total: 0 };
  const done = (no = 1, o: object = {}) => ({ sync: IDLES, standing: { ...calm, finished: { no, files: 1, name: 'secret plans.pdf', places: ['g'], each: false, at: 1, ...o } } }), failed = { sync: IDLES, standing: { ...calm, waiting: 1, open: 1, failed: 1, fails: [{ place: 'g', reason: 'refused', n: 1 }] } };
  const password = async (p: any) => { p.draw(); p.type('right'); p.el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); await settle(200); };
  const start = async (o: Set = {}) => { localStorage.setItem(IDLE, '-1'); const p = await phone({ state: { face: 'bound', ...SENDING }, says: NO, ...o }); p.tell({}); return p; };
  const away = async (p: any, ms: number, meanwhile: () => void) => { hidden = true; document.dispatchEvent(new Event('visibilitychange')); meanwhile(); const now = Date.now(), t = vi.spyOn(Date, 'now').mockReturnValue(now + ms); hidden = false; document.dispatchEvent(new Event('visibilitychange')); t.mockRestore(); await settle(150); };
  it('never holds the files open: they lock in the middle of it, and the screen does not say that it works', async () => {
    const p = await start(); await p.leave(20_000); expect(p.count('lock')).toBe(1); expect(p.state.locked).toBe(true); expect(p.text()).not.toContain('Still working');
  });
  it('that ended while the app was away is told once the files are open, and once only', async () => {
    for (const ms of [3000, 20_000]) {
      const p = await start(); await away(p, ms, () => { p.tell(done()); expect(said()).toEqual([]); });
      if (ms > 10_000) { expect(p.state.locked).toBe(true); expect(said()).toEqual([]); expect(document.body.textContent).not.toContain('secret plans'); await password(p); }
      expect(said()).toEqual(['secret plans.pdf is safe at GitHub.']); p.tell({}); await settle(); expect(said()).toHaveLength(1);
    }
  });
  it('that failed while the app was away is told too, unless it went through before anybody looked', async () => {
    let p = await start(); await away(p, 3000, () => { p.tell(failed); expect(said()).toEqual([]); }); expect(said()).toEqual(['1 file was not sent.']); p.tell({}); await settle(); expect(said()).toHaveLength(1);
    p = await start(); await away(p, 20_000, () => p.tell(failed)); expect(said()).toEqual([]); await password(p); expect(said()).toEqual(['1 file was not sent.']);
    p = await start(); await away(p, 3000, () => { p.tell(failed); p.tell(done()); }); expect(said()).toEqual(['secret plans.pdf is safe at GitHub.']);
  });
  it('a file that went in and was sent makes one message, and among others it is still said that it is safe', async () => {
    const job = (o: object = {}) => ({ id: 'w', kind: 'in', title: 'secret plans.pdf', state: 'running', done: 1, total: 2, unit: 'bytes', items: { done: 1, total: 1 }, ...o });
    let p = await start({ work: [job()] }); await away(p, 3000, () => { p.jobs([job({ state: 'done', ended: 1 })]); p.tell(done()); }); expect(said()).toEqual(['secret plans.pdf is safe at GitHub.']);
    p = await start({ work: [] }); await away(p, 3000, () => { p.tell(done()); for (const f of p.ears.get('sent')) f({ path: '/x/a.zip' }); }); expect(said()).toEqual(['2 things were finished meanwhile. The files that were sent are safe.']);
    p = await start(); await away(p, 3000, () => { p.tell(done()); p.tell(failed); }); expect(said().at(-1)).toBe('1 file was not sent.'); expect(said()[0]).toBe('secret plans.pdf is safe at GitHub.');
  });
});

describe('what goes on while the app is away', () => {
  const NO: Yes = { yes: false, why: 'cancel' }, CODE = { code: 'WDJB-MJHT', page: 'https://github.com/login/device', minutes: 15 }, dialog = () => document.querySelector('[role=dialog]')?.textContent ?? '', ops = (p: any) => p.asked.map(([x]: [string]) => x).filter((x: string) => ['clashes', 'bring', 'lock', 'face.open', 'unlock', 'place.stop'].includes(x));
  const password = async (p: any) => { p.draw(); p.type('right'); p.el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); await settle(200); };
  /** Hidden while something of the phone is open, then back after this long. */
  const away = async (ms: number, meanwhile: () => unknown) => { hidden = true; document.dispatchEvent(new Event('visibilitychange')); meanwhile(); await settle(); const now = Date.now(); hidden = false; const t = vi.spyOn(Date, 'now').mockReturnValue(now + ms); document.dispatchEvent(new Event('visibilitychange')); t.mockRestore(); await settle(80); };
  const connecting = async (kind: 'github' | 'dockerhub', o: Set) => { localStorage.setItem(IDLE, '-1'); const p = await phone(o), { connect } = await import('../src/files/places-page'); connect(kind); await settle(); return p; };

  it('a sign-in with a code goes on behind the lock screen, and its steps come back', async () => {
    for (const face of ['bound', undefined]) {
      localStorage.setItem(KEY, 'off'); const p = await connecting('github', { state: { face, ready: { github: true }, code: CODE }, says: NO }); expect(dialog()).toContain('WDJB-MJHT');
      await p.leave(20_000); expect(p.state.locked).toBe(true); expect(document.querySelector('[role=dialog]')).toBeNull(); expect(document.body.textContent).not.toContain('WDJB-MJHT'); expect(document.getElementById('app')!.hasAttribute('inert')).toBe(false);
      await password(p); expect(p.count('place.stop')).toBe(0); expect(document.querySelectorAll('[role=dialog]')).toHaveLength(1); expect(dialog()).toContain('WDJB-MJHT'); expect(document.getElementById('app')!.hasAttribute('inert')).toBe(true); expect(document.querySelector('[role=dialog]')!.contains(document.activeElement)).toBe(true);
      await p.leave(20_000); expect(document.querySelector('[role=dialog]')).toBeNull(); await password(p); expect(document.querySelectorAll('[role=dialog]')).toHaveLength(1);
      p.tell({ code: undefined, places: [{ id: 'github sam/x', kind: 'github', owner: 'sam', repo: 'x' }] }); await settle(); expect(document.querySelector('[role=dialog]')).toBeNull(); expect(document.getElementById('app')!.hasAttribute('inert')).toBe(false);
    }
  });
  it('keeps what was typed in a form that sends the person to a website', async () => {
    const p = await connecting('dockerhub', { state: { face: 'bound' } }); const f = document.querySelector<any>('[role=dialog] md-outlined-text-field, [role=dialog] input')!; f.value = 'sam'; f.dispatchEvent(new Event('input', { bubbles: true })); await p.leave(20_000); await p.press('Open with Face ID'); await settle(150);
    expect(p.count('lock')).toBe(1); expect(p.state.locked).toBe(false); [...document.querySelectorAll<HTMLElement>('[role=dialog] .actions > *')].at(-1)!.click(); await settle(); expect(p.asked.find(([x]: [string]) => x === 'place.docker')?.[1].user).toBe('sam');
  });
  it('Docker signs in on its own page, with the code of its own program', async () => {
    const P = { code: 'WDJB-MJHT', page: 'https://login.docker.com/activate?user_code=WDJB-MJHT', minutes: 15, at: 'dockerhub' }, press = async (x: string) => { [...document.querySelectorAll<HTMLElement>('[role=dialog] button, [role=dialog] .actions > *, [role=dialog] md-filled-button')].filter((b) => b.textContent!.includes(x)).at(-1)!.click(); await settle(); }, went = vi.spyOn(window, 'open').mockReturnValue(null);
    const p = await connecting('dockerhub', { state: { can: { dockerCli: true } } }); expect(dialog()).toContain('never sees your password'); expect(dialog()).not.toContain('Generate'); await press('Connect'); expect(p.count('place.dockerCode')).toBe(1); expect(p.count('place.docker')).toBe(0);
    p.tell({ code: { ...P, code: '', step: 'fetch' } }); await settle(); expect(dialog()).toContain('54 MB'); p.tell({ code: P }); await settle(); expect(dialog()).toContain('WDJB-MJHT'); await press('Open Docker’s page'); expect(went.mock.calls[0][0]).toBe(P.page);
    p.tell({ code: undefined, places: [{ id: 'docker sam/x', kind: 'dockerhub', user: 'sam', repo: 'x' }] }); await settle(); expect(document.querySelector('[role=dialog]')).toBeNull();
  });
  it('a code of Docker is never shown as one of GitHub, and a token still works', async () => {
    const p = await connecting('github', { state: { ready: { github: true }, code: { ...CODE, at: 'dockerhub' } } }); expect(dialog()).not.toContain('WDJB-MJHT'); void p;
    const q = await connecting('dockerhub', { state: { can: { dockerCli: true } } }); [...document.querySelectorAll<HTMLElement>('[role=dialog] .actions > *')].find((b) => b.textContent!.includes('Use a token'))!.click(); await settle(); expect(dialog()).toContain('Read, Write, Delete'); void q;
  });
  it('brings nothing back after signing out', async () => {
    const p = await connecting('github', { state: { face: 'bound', ready: { github: true }, code: CODE }, says: NO }); await p.leave(20_000); p.tell({ signedIn: false, locked: false }); await settle(); p.tell({ signedIn: true, face: undefined }); await settle(); expect(document.querySelector('[role=dialog]')).toBeNull();
  });
  it('files that were picked while the app was away wait until it is open', async () => {
    localStorage.setItem(IDLE, '-1'); const p = await phone({ state: { face: 'bound' }, says: NO }), { bringFiles } = await import('../src/files/actions'), file = new File(['x'], 'a.txt');
    await away(20_000, () => void bringFiles('root', [file])); await settle(150); expect(ops(p)).toEqual(['lock']); await password(p); await settle(150); expect(ops(p)).toEqual(['lock', 'unlock', 'clashes', 'bring']); expect(p.asked.find(([x]: [string]) => x === 'bring')[1].from.files[0].file).toBe(file);
    // Back soon enough: nothing locks, and they go in at once. Signed out instead: they go nowhere.
    await away(3000, () => void bringFiles('root', [file])); await settle(150); expect(p.count('bring')).toBe(2); expect(p.count('lock')).toBe(1);
    await away(20_000, () => void bringFiles('root', [file])); p.tell({ signedIn: false, locked: false }); await settle(150); p.tell({ signedIn: true, face: undefined }); await settle(150); expect(p.count('bring')).toBe(2);
  });
  it('the question about a name that is there already comes back too', async () => {
    localStorage.setItem(IDLE, '-1'); const p = await phone({ state: { face: 'bound' }, says: NO }), { bringFiles } = await import('../src/files/actions'); p.same = ['a.txt']; void bringFiles('root', [new File(['x'], 'a.txt')]); await settle(); expect(dialog()).toContain('a.txt is here already');
    await p.leave(20_000); expect(document.body.textContent).not.toContain('a.txt'); await password(p); expect(dialog()).toContain('a.txt is here already'); [...document.querySelectorAll<HTMLElement>('.f-ways button')][1].click(); await settle(150); expect(p.asked.find(([x]: [string]) => x === 'bring')[1].clash).toBe('both');
  });
  it('a lost key is forgotten after the password, also when the app began locked', async () => {
    localStorage.setItem(IDLE, '-1'); const p = await phone({ ...LOCKED, says: { yes: false, why: 'gone' } }); await p.press('Open with Face ID'); await settle(1100); expect(p.text()).toContain('no longer has the key'); await password(p); expect(p.text()).toBe(''); p.says = NO; await p.leave(20_000); expect(p.count('face.open')).toBe(1); expect(p.text()).not.toContain('no longer has the key'); expect(p.text()).toContain('Open with Face ID');
  });
  it('locks when it was left right after the face opened it and the phone stopped its clock', async () => {
    localStorage.setItem(IDLE, '-1'); const p = await phone(LOCKED); await p.press('Open with Face ID'); await settle(80); expect(p.text()).toBe(''); p.says = NO; await p.leave(3_600_000); expect(p.count('lock')).toBe(1); expect(p.text()).toContain('Locked');
  });
});

describe('what was typed in a dialog', () => {
  const box = () => document.querySelector<HTMLElement>('[role=dialog], [role=alertdialog], md-dialog, dialog[open]'), fields = () => [...box()!.querySelectorAll<HTMLInputElement>('md-outlined-text-field, input, textarea')];
  const write = (i: number, v: string) => { const f = fields()[i]; f.value = v; f.dispatchEvent(new Event('input', { bubbles: true })); }, last = async () => { [...box()!.querySelectorAll<HTMLElement>('.actions > *')].at(-1)!.click(); await settle(60); };
  const ON = { state: { face: 'bound' } }, ITEM: any = { id: 'i1', kind: 'file', name: 'a.txt', size: 1, note: '', tags: [], path: [] };
  /** Away long enough to lock. Afterwards the face opens the files. */
  const round = async (p: any) => { await p.leave(11_000); await p.press('Open with Face ID'); await settle(200); expect(p.count('lock')).toBeGreaterThan(0); expect(p.state.locked).toBe(false); };
  beforeEach(() => { localStorage.setItem(IDLE, '-1'); });

  it('a long note is still there after the face opened the files, and can be saved', async () => {
    const p = await phone({ ...ON, says: { yes: false, why: 'cancel' } }), { askNote } = await import('../src/files/dialogs'); askNote(ITEM); write(0, 'boat'); write(1, 'a long note I was typing');
    await p.leave(11_000); await settle(1100); expect(p.state.locked).toBe(true); expect(box()).toBeNull(); expect(document.body.textContent).not.toContain('a.txt'); p.says = { yes: true }; await p.press('Open with Face ID'); await settle(200);
    expect(document.querySelectorAll('[role=dialog]')).toHaveLength(1); expect(fields().map((f) => f.value)).toEqual(['boat', 'a long note I was typing']); expect(box()!.contains(document.activeElement)).toBe(true); await last();
    expect(p.asked.filter(([x]: [string]) => x === 'mark').map(([, x]: any) => x.value)).toEqual([['boat'], 'a long note I was typing']); expect(box()).toBeNull();
  });
  it('on a computer and in the browser too, where only "Lock by itself" locks', async () => {
    localStorage.setItem(IDLE, '1'); const p = await phone({ computer: true }); const { askNote } = await import('../src/files/dialogs'); askNote(ITEM); write(1, 'a long note I was typing');
    p.idle.look(Date.now() + 61_000); await settle(150); expect(p.count('lock')).toBe(1); expect(box()).toBeNull(); p.tell({ locked: false }); await settle(150); expect(fields()[1].value).toBe('a long note I was typing');
  });
  it('a name, an export, a link and the address of a host come back as well', async () => {
    const p = await phone(ON), { askName, askExport } = await import('../src/files/dialogs'), { askLink } = await import('../src/files/link'), { connect } = await import('../src/files/places-page');
    const name = askName('Rename', 'a.txt', true); write(0, 'plans.txt'); await round(p); expect(fields()[0].value).toBe('plans.txt'); await last(); expect(await name).toBe('plans.txt');
    askExport([ITEM]); await settle(); write(0, 'for Sam'); await round(p); expect(fields()[0].value).toBe('for Sam'); box()!.querySelector<HTMLElement>('.sheet-close')!.click();
    askLink(); write(0, 'https://example.com/#key'); await round(p); expect(fields()[0].value).toBe('https://example.com/#key'); box()!.querySelector<HTMLElement>('.sheet-close')!.click();
    connect('host'); write(0, 'https://storage.example.com'); await round(p); expect(fields()[0].value).toBe('https://storage.example.com');
  });
  it('a question for a piece of text keeps it in both looks, and ends after signing out', async () => {
    for (const look of ['modern', 'plain']) {
      const p = await phone(ON), { promptText } = await import('../src/ui'); p.settings.set({ look } as any); const said = promptText('What changed?', 'old'); write(0, 'new words'); await round(p); expect(fields()).toHaveLength(1); expect(fields()[0].value).toBe('new words');
      if (look === 'plain') { await last(); expect(await said).toBe('new words'); continue; }
      const m = box() as any; m.returnValue = 'ok'; m.dispatchEvent(new Event('closed')); expect(await said).toBe('new words'); expect(box()).toBeNull();
      const other = promptText('What changed?'); write(0, 'x'); await settle(1100); p.says = { yes: false, why: 'cancel' }; await p.leave(11_000); p.tell({ signedIn: false, locked: false }); await settle(); expect(await other).toBeNull(); expect(box()).toBeNull();
    }
  });
  it('the password of the account does not wait behind the lock, the rest of its form does', async () => {
    const p = await phone(ON), { moveHouse } = await import('../src/files/auth'); moveHouse(); await settle(); const at = (id: string) => fields().find((f) => f.id === id)!, put = (id: string, v: string) => write(fields().indexOf(at(id)), v);
    put('mv-base', 'https://storage.example.com'); put('mv-pw', 'three small boats'); await round(p); expect(at('mv-base').value).toBe('https://storage.example.com'); expect(at('mv-pw').value).toBe('');
    await last(); expect(p.asked.find(([x]: [string]) => x === 'rehost')![1].password).toBe('');
  });
  it('a search and a question without typing do not come back', async () => {
    const p = await phone(ON), { superConfirm, confirm } = await import('../src/ui'), { openPalette } = await import('../src/palette'); const sure = superConfirm('a.txt', '', 'Delete'); await round(p); expect(await sure).toBe(false); expect(box()).toBeNull();
    const yes = confirm('Remove it?', 'For good.'); await round(p); expect(await yes).toBe(false); expect(box()).toBeNull(); openPalette(); expect(box()).toBeTruthy(); await round(p); expect(box()).toBeNull(); openPalette(); expect(box()).toBeTruthy(); box()!.querySelector<HTMLElement>('.sheet-close')!.click();
    // The lock screen has a button for this one, so it must be free to open there.
    const { openAccess } = await import('../src/a11y'); openAccess(); await settle(1100); p.says = { yes: false, why: 'cancel' }; await p.leave(11_000); expect(box()).toBeNull(); openAccess(); expect(box()).toBeTruthy();
  });
  it('a note that could not be saved stays in its dialog', async () => {
    const p = await phone(ON), { askNote } = await import('../src/files/dialogs'); p.fail = 'mark'; askNote(ITEM); write(1, 'a long note'); await last(); expect(fields()[1].value).toBe('a long note'); p.fail = ''; await last(); expect(box()).toBeNull();
  });
});

describe('"Lock by itself"', () => {
  it('belongs to the person: the face never changes it', async () => {
    for (const was of ['0', '5', '-1']) { localStorage.clear(); localStorage.setItem(IDLE, was); const p = await phone(); await p.face.turnOn(); await settle(); expect(p.idle.idleAfter()).toBe(Number(was)); await p.face.turnOff(); await settle(); expect(p.idle.idleAfter()).toBe(Number(was)); p.tell({ signedIn: false, face: undefined }); expect(p.idle.idleAfter()).toBe(Number(was)); }
  });
});

describe('the switch', () => {
  const view = async (p: any) => { const { ITEMS, shownHere, labelOf } = await import('../src/views/settings-items'), i = ITEMS.find((x) => x.id === 'files-face')!, el = document.createElement('div'); document.body.append(el); const draw = () => { render([i.control(p.settings.get(), () => {}), i.wide!(p.settings.get(), () => {})] as any, el); return el.textContent!.replace(/\s+/g, ' '); }; draw(); return { el, draw, i, shown: shownHere(i), label: labelOf(i), order: ITEMS.findIndex((x) => x.id === 'files-idle') - ITEMS.indexOf(i), flip: async (on: boolean) => { const s = el.querySelector('md-switch') as any; s.selected = on; s.dispatchEvent(new Event('change')); await settle(); return draw(); } }; };
  it('is in Settings just above "Lock by itself", on a phone only, and is found by any name', async () => {
    localStorage.setItem(KEY, 'later'); const p = await phone(), v = await view(p), { searchText } = await import('../src/views/settings'); expect([v.shown, v.label, v.order]).toEqual([true, 'Open with Face ID', 1]);
    for (const w of ['face', 'finger', 'fingerprint', 'Face ID', 'Touch ID', 'lock', 'code', 'biometric', '樣', '面容', '指紋', '手指', '鎖', '密碼']) expect(searchText(v.i), w).toContain(w);
    delete (globalThis as any).Capacitor; const { shownHere } = await import('../src/views/settings-items'); expect(shownHere(v.i)).toBe(false);
  });
  it('asks the face first, goes back without a yes, and says what it is worth', async () => {
    localStorage.setItem(KEY, 'later'); const p = await phone({ says: { yes: false, why: 'no' } }), v = await view(p); let t = await v.flip(true); expect(t).toContain('Not turned on'); expect((v.el.querySelector('md-switch') as any).selected).toBe(false); expect(p.count('face.on')).toBe(1);
    await settle(1100); p.says = { yes: true, bound: true }; t = await v.flip(true); expect(t).toContain('On, this device only'); expect(t).toContain('anybody who can use this unlocked device can open the app'); expect(t).toContain('Only Face ID or the iPhone code gets it out then. Whoever knows the iPhone code can open your files here.'); t = await v.flip(false); expect(t).toContain('Off'); expect(t).not.toContain('How strong'); expect(localStorage.getItem(KEY)).toBe('off');
  });
  it('tells the truth where the key is not tied to the face', async () => { const p = await phone({ state: { face: 'screen' } }), t = (await view(p)).draw(); expect(t).toContain('On, guards the screen only'); expect(t).toContain('this guards the screen and not the key'); expect(t).not.toContain('safe of this device'); });
  it('cannot be turned on without a code, and can always be turned off', async () => {
    const p = await phone({ about: { biometric: false } }), v = await view(p); expect(v.draw()).toContain('Set a code for this device'); expect(v.el.querySelector('md-switch')!.hasAttribute('disabled')).toBe(true); p.tell({ face: 'bound' }); v.draw(); expect(v.el.querySelector('md-switch')!.hasAttribute('disabled')).toBe(false);
  });
  it('leads to the settings of the iPhone when Face ID is not allowed', async () => { localStorage.setItem(KEY, 'later'); const p = await phone({ about: { way: 'code', denied: true } }), v = await view(p); expect(v.label).toBe('Open with the iPhone code'); expect(v.draw()).toContain('Face ID is off for this app. Until you allow it, the iPhone code is used.'); [...v.el.querySelectorAll<HTMLElement>('md-filled-tonal-button')][0].click(); expect(p.native.at(-1)[0]).toBe('settings'); });
  it('is on the account page too, and "Lock by itself" can still be never', async () => {
    const p = await phone({ state: { face: 'bound' } }), { accountPage } = await import('../src/files/account'), { ITEMS } = await import('../src/views/settings-items'), el = document.createElement('div'); render(accountPage() as any, el); expect(el.querySelector('.f-face-row md-switch')!.getAttribute('aria-label')).toBe('Open with Face ID');
    render(ITEMS.find((x) => x.id === 'files-idle')!.control(p.settings.get(), () => {}) as any, el); expect((el.querySelector('mr-select') as any).options[0].label).toBe('Never'); expect(ITEMS.find((x) => x.id === 'files-idle')!.explain!()).toContain('the button for Face ID opens them');
  });
  it('has a switch of its own for the list of open apps, off unless it is chosen', async () => {
    const p = await phone({ state: { face: 'bound' }, about: { shots: true } }), { ITEMS, shownHere } = await import('../src/views/settings-items'), i = ITEMS.find((x) => x.id === 'files-cover')!, el = document.createElement('div'), draw = () => { render(i.control(p.settings.get(), () => {}) as any, el); return el.querySelector('md-switch') as any; }; expect(shownHere(i)).toBe(true); expect(i.explain!()).toContain('no screenshots'); expect(draw().selected).toBe(false);
    const s = draw(); s.selected = true; s.dispatchEvent(new Event('change')); await settle(); expect(p.native.at(-1)).toEqual(['cover', { on: true }]); expect(p.count('lock')).toBe(0); const q = await phone(); expect(q.native).toContainEqual(['cover', { on: true }]); q.face.setHides(false); expect(q.native.at(-1)).toEqual(['cover', { on: false }]);
  });
  it('keeps the files out of the list of open apps on a newer Android until somebody turns that off', async () => {
    const on = { platform: 'android', about: { way: 'finger' } }, covers = (p: any) => p.native.filter(([x]: [string]) => x === 'cover').map(([, x]: [string, any]) => x.on);
    let p = await phone(on); expect(p.face.hides()).toBe(true); expect(covers(p), 'the phone goes by its own version').toEqual([]); p.face.setHides(false); expect(covers(p)).toEqual([false]);
    p = await phone(on); expect(p.face.hides(), 'the choice outlives a start').toBe(false); expect(covers(p)).toEqual([false]); p.face.setHides(true); expect((await phone(on)).face.hides()).toBe(true);
    localStorage.clear(); for (const o of [{ platform: 'android', about: { way: 'finger', shots: true } }, {}]) expect((await phone(o)).face.hides()).toBe(false);
    const java = readFileSync(resolve(__dirname, '../../phone/android/app/src/main/java/dev/dingding/materialstorage/MainActivity.java'), 'utf8'); expect(java).toContain('COVERED = Build.VERSION.SDK_INT >= 33;'); expect(java).toContain('show(!getPreferences(MODE_PRIVATE).getBoolean("cover", COVERED));');
  });
  it('works in the plain look', async () => { localStorage.setItem(KEY, 'later'); const p = await phone(); p.settings.set({ look: 'plain' } as any); const v = await view(p), c = v.el.querySelector<HTMLInputElement>('input[role=switch]')!; c.checked = true; c.dispatchEvent(new Event('change')); await settle(); expect(v.draw()).toContain('On, this device only'); });
});

it('every screen shows what its design shows', async () => {
  const shows = (board: string, text: string) => expect(missing(board, text), board).toEqual([]), no = (why: string): Yes => ({ yes: false, why }), finger = { platform: 'android', about: { way: 'finger' } };
  shows('PhoneFace', (await phone()).text()); shows('PhoneFaceFinger', (await phone(finger)).text());
  let p = await phone(); p.settings.set({ language: 'yue' } as any); shows('PhoneFaceYue', p.text()); p = await phone({ says: no('no') }); await p.press('Use Face ID'); shows('PhoneFaceNo', p.text());
  p = await phone({ ...LOCKED, says: no('cancel') }); p.slow = new Promise(() => {}); await settle(1100); await p.press('Open with Face ID'); shows('PhoneLockAsk', p.text());
  for (const [board, o] of [['PhoneLock', { says: no('no') }], ['PhoneLockGone', { says: no('gone') }], ['PhoneLockMany', { ...finger, says: no('many') }]] as [string, Set][]) { p = await phone({ ...LOCKED, ...o }); await p.press('Open with'); shows(board, p.text()); }
  p = await phone({ ...OUT, says: no('cancel') }); await settle(60); shows('PhoneSignedOut', p.text()); p = await phone({ state: { signedIn: false, kept: [{ ...KEPT, why: 'signin' }] } }); shows('PhoneSignedOutChanged', p.text());
  p = await phone({ state: { face: 'bound' } }); void (await import('../src/files/auth')).signOut(); await settle(60); shows('PhoneSignOut', document.body.textContent!.replace(/\s+/g, ' ')); document.body.innerHTML = '';
  p = await phone({ ...LOCKED, about: { way: 'code' }, says: no('cancel') }); p.settings.set({ look: 'plain' } as any); shows('PhoneLockPlain', p.text()); expect(p.el.querySelector('img, .f-big')).toBeNull();
  localStorage.setItem(IDLE, '-1'); p = await phone({ state: { face: 'bound' }, work: [{ id: 'w', kind: 'in', title: 'a', state: 'running', done: 1, total: 2, unit: 'bytes' }], says: no('cancel') }); await p.leave(20_000); shows('PhoneLockWork', p.text()); localStorage.clear();
  for (const [board, o] of [['PhoneFaceSet', { state: { face: 'bound' } }], ['PhoneFaceScreen', { platform: 'android', about: { way: 'both' }, state: { face: 'screen' } }], ['PhoneFaceCannot', { about: { way: 'code', denied: true } }]] as [string, Set][]) { await phone(o); const { settingsView } = await import('../src/views/settings'), el = document.createElement('div'); render(settingsView([], () => {}) as any, el); const t = el.textContent!.replace(/\s+/g, ' '); shows(board, t); }
  expect(Object.keys(parity()).filter((b) => /^Phone(Face|Lock|Cover|Sign(edOut|Out))/.test(b))).toHaveLength(17);
});

it('the phones answer what the page asks them', () => {
  const read = (f: string) => readFileSync(resolve(__dirname, '../../phone', f), 'utf8'), swift = read('ios/App/App/StoragePlugin.swift'), java = read('android/app/src/main/java/dev/dingding/materialstorage/StoragePlugin.java');
  for (const op of ['about', 'ask', 'guardOn', 'guardSeal', 'guardOpen', 'guardDrop', 'cover', 'uncovered', 'settings']) { expect(swift, op).toMatch(new RegExp(`"${op}"`)); expect(swift, op).toContain(`@objc func ${op}(`); expect(java, op).toMatch(new RegExp(`@PluginMethod\\s+public void ${op}\\(`)); }
});
