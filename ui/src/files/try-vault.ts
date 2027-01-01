// Only in a build made for a try (VITE_TRY=vault), never in a release: the private vault with a face or a finger of a
// pretend phone, and what is left to see once the app was left. `phone/scripts/try-vault.mjs` plays the person.
import { call } from './client';
import { vaultAsk } from './phone';
import { switchOn } from './nook';

const say = (s: string) => console.log(`TRY ${s}`), wait = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
const SLOW = (globalThis as any).Capacitor?.getPlatform?.() === 'ios' ? 6 : 1, SECRET = 'seen by nobody.txt', WORDS = 'nobody else reads this';
async function until<T>(what: string, f: () => T | Promise<T>, ms = 60_000): Promise<NonNullable<T>> { for (const end = Date.now() + ms * SLOW; Date.now() < end; await wait(200)) { const v = await f(); if (v) return v as NonNullable<T>; } throw new Error(`${what} did not come.`); }
const nook = async () => (await call('state')).nook;
/** Asks, and the script outside answers. A phone under load may say no by itself, so a person would press again. */
async function asked(n: string, f: () => Promise<{ yes: boolean; why?: string }>): Promise<void> {
  for (let i = 1; ; i++) { say(`ASKS ${n}.${i}`); const r = await f(); say(`ANSWER ${n}.${i} ${JSON.stringify(r)}`); if (r.yes) return; if (i === 4) throw new Error(`No yes for ${n}: ${r.why}`); await wait(4000); }
}
const open = () => call<{ yes: boolean; why?: string }>('nook.face', { why: 'Open your private vault' });
async function first(): Promise<void> {
  const about = await vaultAsk('about'); say(`this phone has: ${about.way || 'nothing'}`);
  await until('The engine', async () => await call('state')); if (!(await call('state')).signedIn) await call('create', { email: 'check@example.org', password: 'a throwaway pass 5', host: { kind: 'device' } }); switchOn(true);
  const { sheet } = await call('nook.plan', { kind: 'pin', code: '482915' }); await call('nook.make', { last: sheet.slice(-4) }); if (!(await nook()).open) await call('nook.open', { code: '482915' });
  const b = await call('bring', { parent: 'nook', from: { files: [{ file: new File([WORDS], SECRET), path: SECRET }] } }); await until('The file in the vault', async () => (await call('list', { id: 'nook' })).items.some((x: any) => x.name === SECRET)); say(`a file went in, ${b.count ?? 1}`);
  if (about.way) {
    await asked('on', () => call('nook.faceOn', { why: 'Open your private vault' })); if (!(await nook()).faceOn) throw new Error('It says that no face is kept.');
    await call('nook.shut'); if ((await nook()).open) throw new Error('It did not close.'); if (JSON.stringify(await call('recent', {}).catch(() => '')).includes(SECRET)) throw new Error('Its file is listed while it is closed.');
    await asked('open', open); const x = (await call('list', { id: 'nook' })).items.find((i: any) => i.name === SECRET); if (new TextDecoder().decode(await call<Uint8Array>('read', { id: x.id })) !== WORDS) throw new Error('The file came back changed.'); say('the phone opened it, and its file is right');
    await call('nook.shut'); await wait(SLOW > 1 ? 40_000 : 8000); say('NO PLEASE'); const no = await open(); say(`after a no: ${JSON.stringify(no)}`); if (no.yes || (await nook()).open) throw new Error('It opened after a no.'); await wait(3000); await call('nook.open', { code: '482915' }); say('the PIN opens it after a no');
  } else say('NO WAY HERE');
  for (let i = 0; i < 30 && document.querySelector('.ob-go'); i++) { [...document.querySelectorAll<HTMLElement>('.ob-go > *')].find((x) => /Skip setup/.test(x.textContent ?? ''))?.click(); await wait(1000); }
  location.hash = '#/vault'; await until('The open vault on the page', () => document.body.innerText.includes(SECRET)); await wait(3000); say('LEAVE NOW');
  await until('The app to be left', () => document.hidden, 120_000); await until('The way back', () => !document.hidden, 180_000);
  await until('The door', () => !document.body.innerText.includes(SECRET)); if ((await nook()).open) throw new Error('It is still open after the app was left.'); await wait(4000); say('BACK AGAIN'); await wait(6000);
  if (about.way) { say('ANOTHER FINGER'); await until('Another finger', () => (globalThis as any).__goOn || document.hidden, 60_000).catch(() => {}); await until('The way back', () => !document.hidden, 240_000); await wait(4000); say('ASKS new.1'); const r = await open(); say(`NEW FINGER ${JSON.stringify(r)} ${(await nook()).faceOn}`); }
  say('VAULT DONE');
}
export function start(): void { void first().catch((e) => say(`FAILED ${(e as Error).message}`)); }
