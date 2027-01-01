// Only on a branch for trying: adds many made-up files, and says every second how far it is and whether the network answers.
import { call } from './client';
import { cover } from './auth';
import { standing } from './away';
import { toasts } from './try-toasts';
const say = (s: string) => console.log(`TRY ${s}`), wait = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
const clock = () => new Date().toISOString().slice(11, 19);
export async function start(): Promise<void> {
  toasts(say);
  while (!cover()) await wait(300);
  await call('create', { email: 'check@example.org', password: 'a throwaway pass 5', host: { kind: 'device' } });
  for (let i = 0; i < 100 && (await call('state')).opening; i++) await wait(200);
  const block = crypto.getRandomValues(new Uint8Array(65536)), N = 1500, one = new Blob(Array.from({ length: 16 }, () => block)), files = Array.from({ length: N }, (_, i) => ({ file: new File([one, String(i)], `p${i}.bin`), path: `p${i}.bin` }));
  say('GOING'); void call('bring', { from: { files } }).then((r) => say(`BROUGHT ${JSON.stringify(r)}`), (e) => say(`FAILED ${(e as Error).message}`));
  let net = 'not asked'; const ask = async () => { for (;;) { try { const r = await (globalThis as any).Capacitor.nativePromise('Storage', 'request', { url: 'https://registry-1.docker.io/v2/', method: 'GET', headers: {} }); net = `${r.status} at ${clock()}`; } catch (e) { net = `${(e as Error).message} at ${clock()}`; } await wait(5000); } }; void ask();
  document.addEventListener('visibilitychange', () => say(`AWAY ${clock()} ${document.hidden ? 'HIDDEN' : 'SHOWN'}`));
  for (;;) { const s = standing(); say(`AWAY ${clock()} ${s.state} in ${s.in} left ${s.left} hidden ${document.hidden} net ${net}`); if (s.state === 'done' || s.state === 'trouble') say(`WORK ${JSON.stringify(await call('work')).slice(0, 600)} ${JSON.stringify((await call('state')).sync)}`); await wait(1000); }
}
