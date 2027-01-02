// Only in a build made for a try (VITE_TRY=1), never in a release: the phone app goes through its own steps and
// says in the log how each went. `phone/scripts/try-*.sh` start it on a pretend phone and read that log.
import { call, Item } from './client';
import { hand, put } from './phone';
import { cover, signOut } from './auth';
import { open } from './state';
import { settings } from '../settings';
import { busyNow, keptNow, lockNow, look, openKept, openWithFace, phoneNow, turnOn } from './face';

// The pretend iPhones of GitHub are many times slower than a real one.
const SLOW = (globalThis as any).Capacitor?.getPlatform?.() === 'ios' ? 6 : 1;
const say = (s: string) => console.log(`TRY ${s}`), wait = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
async function until<T>(what: string, f: () => T | Promise<T>, ms = 60_000): Promise<NonNullable<T>> { for (const end = Date.now() + ms * SLOW; Date.now() < end; await wait(200)) { const v = await f(); if (v) return v as NonNullable<T>; } throw new Error(`${what} did not come.`); }
const done = async (id: string) => { let last = ''; try { await until('The end of the work', async () => { const w = (await call<any[]>('work')).find((x) => x.id === id); last = JSON.stringify(w); if (w?.error) throw new Error(w.error); return w?.state === 'done'; }); } catch (e) { throw new Error(`${(e as Error).message} ${last}`); } };
const native = (what: string, o: object) => (globalThis as any).Capacitor.nativePromise('Storage', what, o);
const BIG = Uint8Array.from({ length: 5_000_000 }, (_, i) => (Math.imul(i, 2654435761) >>> 24) & 255);
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

async function first(): Promise<void> {
  localStorage.setItem('material-storage.face.v1', 'later'); // The offer of a face lock is tried on its own, further down.
  await until('The sign-in screen', () => cover() && document.querySelector('.f-once') && document.body.innerText.length > 100); say('the sign-in screen is there');
  await call('create', { email: 'check@example.org', password: 'a throwaway pass 5', host: { kind: 'device' } }); say('an account was made');
  const b = await call('bring', { from: { files: [{ file: new File([BIG], 'big.bin'), path: 'Folder/big.bin' }, { file: new File(['good morning'], '早晨.txt'), path: 'Folder/早晨.txt' }] } }); await done(b.work); say(`${b.count} files went in`);
  // Docker Hub itself has a bad moment now and then, and that says nothing about the phone.
  const ask = () => native('request', { url: 'https://registry-1.docker.io/v2/', method: 'GET', headers: {} }); let r = await ask(); for (let i = 0; i < 5 && r.status >= 500; i++) { await new Promise((ok) => setTimeout(ok, 5000)); r = await ask(); } if (r.status !== 401 || !r.headers['www-authenticate']) throw new Error(`Docker Hub answered ${r.status}.`); say('the phone reached a place that refuses pages');
  // The response path is in the network staging folder on iOS. Write the
  // synthetic round-trip bytes to that same folder, not the private file area.
  const id = await put(BIG, true);
  try {
    const response = await fetch((globalThis as any).Capacitor.convertFileSrc(r.path.replace(r.id, id)));
    if (!response.ok || !same(new Uint8Array(await response.arrayBuffer()), BIG))
      throw new Error('Bytes changed on the way to the phone.');
  } finally {
    await native('drop', { id });
    await native('drop', { id: r.id });
  }
  say('bytes stay the same between page and phone');
  // What the page itself keeps may be cleared by the phone at any time. Here it is, on purpose, before the next start.
  for (const d of (await indexedDB.databases?.()) ?? []) await new Promise((r) => { const q = indexedDB.deleteDatabase(d.name!); q.onsuccess = q.onerror = q.onblocked = () => r(0); });
  try { for await (const n of (await navigator.storage.getDirectory() as any).keys()) await (await navigator.storage.getDirectory()).removeEntry(n, { recursive: true }); } catch { /* no such store here */ }
  const l = (await native('keepList', { dir: 'app' })).files as [string, number][]; if (l.length < 3) throw new Error('The phone does not keep the account itself.'); say('the page was cleared, the files are with the app');
  localStorage.setItem('try', '1'); await wait(1500); say('FIRST DONE');
}
async function second(): Promise<void> {
  const s = await until('The files', async () => { const x = await call('state'); return x.signedIn && !x.opening && x; }); if (s.locked) throw new Error('The sign-in was not kept.'); say('the sign-in was kept');
  const top = (await call('list')).items.find((x: Item) => x.name === 'Folder'), l: Item[] = (await call('list', { id: top.id })).items; if (!same(await call<Uint8Array>('read', { id: l.find((x) => x.name === 'big.bin')!.id }), BIG)) throw new Error('The large file came back changed.'); say('the large file came back the same');
  localStorage.setItem('try', '2'); say('SECOND DONE');
  if ((globalThis as any).Capacitor.getPlatform() === 'android') {
    // The script outside now shares a text with the app.
    const yes = await until('The question where to keep it', () => [...document.querySelectorAll<HTMLElement>('[role=dialog] .actions md-filled-button, [role=dialog] .actions button')].at(-1), 120_000); await wait(500); yes.click();
    await until('The shared text', async () => (await call('list')).items.some((x: Item) => x.name === 'Shared text.txt')); say('a shared text was kept');
  }
  await hand('Folder.zip', new Blob([BIG]), true).catch((e) => { throw e; }); say('SHARED DONE');
}
/** Turning on the lock with a face or the code of the phone. The script outside answers the window of the phone. */
async function third(): Promise<void> {
  await until('The files', async () => { const x = await call('state'); return x.signedIn && !x.opening; }); 
  // A picture of the files with the line that says where they are. It comes before the phone is asked.
  const skip = await until('The first steps', () => [...document.querySelectorAll<HTMLElement>('.ob-go > *')].find((x) => /Skip setup/.test(x.textContent ?? ''))); await wait(1000); skip.click(); await wait(1000); location.hash = '#/files';
  await until('The line above the files', () => document.querySelector('.f-page .f-path') && document.querySelector('.f-page .up') && !document.querySelector('.scrim')); await wait(5000); say('FILES SHOWN'); await wait(8000);
  // More info from the menu of the folder, and the question whether the app can go. Nothing is connected, so the answer has to be No.
  (await until('The menu button', () => document.querySelector<HTMLElement>('.f-page .f-dots'))).click(); const more = await until('More info in the menu', () => [...document.querySelectorAll<HTMLElement>('.context-menu [role=menuitem]')].find((x) => /More info/.test(x.textContent ?? '')));
  more.click(); await until('More info', () => { const s = document.querySelector('.f-details'); return s?.querySelector('.dot-big .is-not') && /Are these files safe\?/.test(s.textContent ?? ''); }); await wait(2000); say('INFO SHOWN'); await wait(12_000);
  (await until('The button about deleting the app', () => [...document.querySelectorAll<HTMLElement>('.f-details *')].reverse().find((x) => x.matches('button, md-filled-tonal-button, md-outlined-button, md-text-button') && /Can I delete the app/.test(x.textContent ?? '')))).click();
  await until('The answer No', () => /No, not yet/.test(document.querySelector('.leave-sheet')?.textContent ?? '')); await wait(2000); say('LEAVE SHOWN'); await wait(12_000);
  document.querySelector<HTMLElement>('.leave-sheet .sheet-close')!.click(); await wait(1500); document.querySelector<HTMLElement>('.f-details [aria-label="Close details"]')?.click(); await wait(1500);
  await look(); if (!phoneNow()?.ready) { say('FACE NOT HERE'); return; }
  // A pretend phone under load sometimes says no before anybody answered. A person would press again too.
  for (let i = 1; ; i++) { say(`FACE ASKS 1 ${phoneNow()!.way}`); if (await turnOn()) break; if (i === 3) throw new Error('This phone did not say yes.'); say(`a no, number ${i}`); await wait(5000); } localStorage.setItem('try', '3'); await wait(1500); say(`FACE ON ${(await call('state')).face}`);
}
/** The script outside takes a picture of what is there now. */
const picture = async () => { say('FACE SHOWN'); await wait(SLOW > 1 ? 1000 : 9000); };
const shown = () => until('The open files', () => open() && !busyNow());
/** The sign-in screen asks without a press. A pretend phone under load may say no too early, and then a person presses. */
async function back(n: number, no = false): Promise<void> {
  await until('The question of the phone', () => busyNow() || open(), 20_000); say('signed out it asks by itself');
  if (no) {
    say('FACE NO'); await until('The answer', () => !busyNow()); await wait(4000); if (open()) throw new Error('It opened after a no.'); if (busyNow()) throw new Error('It asked again by itself after a no.'); say('after a no it stays closed and does not ask again'); await picture(); void openKept(); await wait(500);
  }
  for (let i = 1; ; i++) { say(`FACE ASKS ${n}.${i}`); await until('The answer', () => !busyNow()); if (open()) break; if (i === 3) throw new Error('This phone did not say yes.'); say(`a no, number ${i}`); await wait(5000); void openKept(); await wait(500); }
  await sameFiles(); say('the phone opened what was signed out');
}
/** The app was ended while its files were open. It has to begin with open files and ask nobody. Only signing out makes it ask by itself. */
async function fourth(): Promise<void> {
  await until('The state', async () => (await call('state')).signedIn); await shown(); await wait(3000); if ((await call('state')).locked || busyNow()) throw new Error('The start was not as without a face.'); say('the files were open at the start and nobody was asked');
  await lockNow(); await wait(3000); if (!(await call('state')).locked) throw new Error('The lock by hand did not hold.'); if (busyNow()) throw new Error('It asked by itself after a lock by hand.'); say('locked by hand it does not ask by itself'); await picture();
  await call('unlock', { password: 'a throwaway pass 5' }); await shown(); say('the password opened them too');
  await lockNow(); await wait(1000); for (let i = 1; !open(); i++) { if (i > 3) throw new Error('This phone did not say yes.'); say(`FACE ASKS 2.${i}`); await openWithFace(); await until('The answer', () => !busyNow()); if (!open()) await wait(5000); } await shown(); say('a press opened them');
  void signOut(); const go = await until('The question before signing out', () => [...document.querySelectorAll<HTMLElement>('md-dialog md-filled-button, dialog .actions button')].at(-1)); await wait(1500); await picture(); go.click(); await until('The account that waits', () => (keptNow() && document.querySelector('.f-phone #unlock')) || open()); await back(3);
  // Signed out again, and this time the phone is asked at the next start.
  say('FACE QUIET'); localStorage.setItem('try', '4'); settings.set({ language: 'yue' } as any); await wait(6000); await call('signOut', {}); await until('The question of the phone', busyNow, 20_000); say('FACE OUT');
}
/** Every file of before is there again. */
const sameFiles = async () => { const top = (await call('list')).items.find((x: Item) => x.name === 'Folder'), l: Item[] = (await call('list', { id: top.id })).items; if (!same(await call<Uint8Array>('read', { id: l.find((x) => x.name === 'big.bin')!.id }), BIG)) throw new Error('The large file came back changed.'); };
/** The app was ended while it was signed out. */
async function fifth(): Promise<void> {
  const s = await until('The state', async () => { const x = await call('state'); return !x.opening && x; }); if (s.signedIn || !s.kept?.length) throw new Error('The app did not begin signed out.');
  say('the app began signed out'); await back(4, SLOW === 1); await shown(); await call('face.off'); await call('signOut', {}); if ((await call('state')).kept?.length) throw new Error('Without a face something stayed.'); if (busyNow()) throw new Error('It asked without an account.');
  say('FACE DONE');
}
export function start(): void { const at = localStorage.getItem('try'); if (at && at > '1') { void (at === '2' ? third() : at === '3' ? fourth() : fifth()).catch((e) => say(`FACE FAILED ${(e as Error).message}`)); return; } void (at ? second() : first()).catch((e) => say(`FAILED ${(e as Error).message}`)); }
