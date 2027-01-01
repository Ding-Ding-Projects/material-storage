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
const tell = (s: string): void => { say(s); void native('request', { url: 'http://127.0.0.1:8899/log?' + encodeURIComponent(s), method: 'GET', headers: {} }).catch(() => {}); };
const what = (e: unknown): string => { const x = e as HTMLElement | null; return x?.tagName ? x.tagName.toLowerCase() + (x.id ? '#' + x.id : '') + '.' + String(x.getAttribute('class') ?? '').slice(0, 40) + ' ' + (x.getAttribute('aria-label') ?? '').slice(0, 30) : String(x); };
async function touches(): Promise<void> {
  for (const k of ['touchstart', 'pointerdown', 'pointercancel', 'touchcancel', 'click', 'focusin', 'focusout']) addEventListener(k, (e) => { const p = (e as TouchEvent).touches?.[0] ?? (e as PointerEvent); tell(k + ' at ' + Math.round(p.clientX ?? -1) + ',' + Math.round(p.clientY ?? -1) + ' on ' + what(e.target) + ' stopped ' + e.defaultPrevented + ' active ' + what(document.activeElement) + ' view ' + Math.round(visualViewport!.offsetTop) + '/' + Math.round(visualViewport!.height) + ' scroll ' + scrollY); }, { capture: true, passive: true });
  addEventListener('hashchange', () => tell('page ' + location.hash));
  await until('The sign-in screen', () => cover() && document.querySelector('.f-once') && document.body.innerText.length > 100);
  await call('create', { email: 'check@example.org', password: 'a throwaway pass 5', host: { kind: 'device' } });
  const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const g = c.getContext('2d')!; for (let i = 0; i < 12; i++) { g.fillStyle = 'hsl(' + i * 30 + ' 80% 50%)'; g.fillRect((i % 4) * 300, Math.floor(i / 4) * 300, 300, 300); }
  const png = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'));
  const b = await call('bring', { from: { files: [{ file: new File([png], 'squares.png'), path: 'squares.png' }, { file: new File([png], 'other.png'), path: 'other.png' }] } }); await done(b.work);
  // The windows for a new person are closed, so that they do not lie over what is tried.
  for (let i = 0; i < 12; i++) { await wait(1500); const d = [...document.querySelectorAll<HTMLElement>('.scrim > div, md-dialog[open]')].pop(); if (!d) { if (i > 2) break; continue; } const b = [...d.querySelectorAll<HTMLElement>('button, md-text-button, md-filled-button')].filter((e) => e.checkVisibility() && /skip|close|not now|later|done|go to/i.test(e.innerText + (e.getAttribute('aria-label') ?? ''))).pop(); tell('closes ' + d.innerText.slice(0, 50).replace(/\n/g, ' ')); b?.click(); }
  (document.activeElement as HTMLElement | null)?.blur(); location.hash = '#/files'; await wait(3000);
  setInterval(() => { const at = (q: string) => { const e = [...document.querySelectorAll<HTMLElement>(q)].find((x) => x.offsetWidth); if (!e) return ''; const r = e.getBoundingClientRect(), m = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return q + ' ' + [r.left, r.top, r.width, r.height].map(Math.round).join(',') + ' hit ' + what(m) + ' | '; }; tell('WHERE ' + ['#find', '.bell', '.f-view > header', '.f-view > header > :first-child', '.f-canvas img'].map(at).join('') + ' inert ' + document.getElementById('app')?.hasAttribute('inert') + ' dialogs ' + document.querySelectorAll('[role=dialog],[role=alertdialog]').length + ' wide ' + document.documentElement.scrollWidth + '/' + innerWidth + 'x' + innerHeight + ' edge ' + getComputedStyle(document.documentElement).getPropertyValue('--edge-top')); }, 4000);
  tell('READY');
}
export function start(): void { void touches().catch((e) => tell('FAILED ' + (e as Error).message)); }
void first; void second;
