// Only in a build made for a try (VITE_TRY=1), never in a release: the phone app goes through its own steps and
// says in the log how each went. `phone/scripts/try-*.sh` start it on a pretend phone and read that log.
import { call, Item } from './client';
import { hand, put } from './phone';
import { cover } from './auth';

// The pretend iPhones of GitHub are many times slower than a real one.
const SLOW = (globalThis as any).Capacitor?.getPlatform?.() === 'ios' ? 6 : 1;
const say = (s: string) => console.log(`TRY ${s}`), wait = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
async function until<T>(what: string, f: () => T | Promise<T>, ms = 60_000): Promise<NonNullable<T>> { for (const end = Date.now() + ms * SLOW; Date.now() < end; await wait(200)) { const v = await f(); if (v) return v as NonNullable<T>; } throw new Error(`${what} did not come.`); }
const done = async (id: string) => { let last = ''; try { await until('The end of the work', async () => { const w = (await call<any[]>('work')).find((x) => x.id === id); last = JSON.stringify(w); if (w?.error) throw new Error(w.error); return w?.state === 'done'; }); } catch (e) { throw new Error(`${(e as Error).message} ${last}`); } };
const native = (what: string, o: object) => (globalThis as any).Capacitor.nativePromise('Storage', what, o);
const BIG = Uint8Array.from({ length: 5_000_000 }, (_, i) => (Math.imul(i, 2654435761) >>> 24) & 255);
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

async function first(): Promise<void> {
  await until('The sign-in screen', () => cover() && document.querySelector('.f-once') && document.body.innerText.length > 100); say('the sign-in screen is there');
  await call('create', { email: 'check@example.org', password: 'a throwaway pass 5', host: { kind: 'device' } }); say('an account was made');
  const b = await call('bring', { from: { files: [{ file: new File([BIG], 'big.bin'), path: 'Folder/big.bin' }, { file: new File(['good morning'], '早晨.txt'), path: 'Folder/早晨.txt' }] } }); await done(b.work); say(`${b.count} files went in`);
  const r = await native('request', { url: 'https://registry-1.docker.io/v2/', method: 'GET', headers: {} }); if (r.status !== 401 || !r.headers['www-authenticate']) throw new Error(`Docker Hub answered ${r.status}.`); say('the phone reached a place that refuses pages');
  const id = await put(BIG), back = new Uint8Array(await (await fetch((globalThis as any).Capacitor.convertFileSrc(r.path.replace(r.id, id)))).arrayBuffer()); if (!same(back, BIG)) throw new Error('Bytes changed on the way to the phone.'); await native('drop', { id }); say('bytes stay the same between page and phone');
  // What the page itself keeps may be cleared by the phone at any time. Here it is, on purpose, before the next start.
  for (const d of (await indexedDB.databases?.()) ?? []) await new Promise((r) => { const q = indexedDB.deleteDatabase(d.name!); q.onsuccess = q.onerror = q.onblocked = () => r(0); });
  try { for await (const n of (await navigator.storage.getDirectory() as any).keys()) await (await navigator.storage.getDirectory()).removeEntry(n, { recursive: true }); } catch { /* no such store here */ }
  const l = (await native('keepList', { dir: 'app' })).files as [string, number][]; if (l.length < 3) throw new Error('The phone does not keep the account itself.'); say('the page was cleared, the files are with the app');
  localStorage.setItem('try', '1'); await wait(1500); say('FIRST DONE');
}
async function second(): Promise<void> {
  const s = await until('The files', async () => { const x = await call('state'); return x.signedIn && !x.opening && x; }); if (s.locked) throw new Error('The sign-in was not kept.'); say('the sign-in was kept');
  const top = (await call('list')).items.find((x: Item) => x.name === 'Folder'), l: Item[] = (await call('list', { id: top.id })).items; if (!same(await call<Uint8Array>('read', { id: l.find((x) => x.name === 'big.bin')!.id }), BIG)) throw new Error('The large file came back changed.'); say('the large file came back the same');
  say('SECOND DONE');
  if ((globalThis as any).Capacitor.getPlatform() === 'android') {
    // The script outside now shares a text with the app.
    const yes = await until('The question where to keep it', () => [...document.querySelectorAll<HTMLElement>('[role=dialog] .actions md-filled-button, [role=dialog] .actions button')].at(-1), 120_000); await wait(500); yes.click();
    await until('The shared text', async () => (await call('list')).items.some((x: Item) => x.name === 'Shared text.txt')); say('a shared text was kept');
  }
  await hand('Folder.zip', new Blob([BIG]), true).catch((e) => { throw e; }); say('SHARED DONE');
}
export function start(): void { void (localStorage.getItem('try') ? second() : first()).catch((e) => say(`FAILED ${(e as Error).message}`)); }
