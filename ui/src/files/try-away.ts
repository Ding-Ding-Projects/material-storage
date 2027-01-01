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
  const block = crypto.getRandomValues(new Uint8Array(65536)), N = 400, one = new Blob(Array.from({ length: 16 }, () => block)), files = Array.from({ length: N }, (_, i) => ({ file: new File([one, String(i)], `p${i}.bin`), path: `p${i}.bin` }));
  let round = 0; say('GOING'); void (async () => { for (let n = 0; ; n++) { const r = await call<any>('bring', { from: { files: files.map((f) => ({ file: f.file, path: `${n}-${f.path}` })) } }); if (n < 3) say(`BROUGHT ${JSON.stringify(r)}`); for (;;) { const w = (await call<any[]>('work')).find((x) => x.id === r.work); if (!w || w.ended) { if (w?.state !== 'done') say(`ENDED ${JSON.stringify(w).slice(0, 400)}`); break; } await wait(300); } round = n + 1; } })();
  let net = 'not asked'; const ask = async () => { for (;;) { try { const r = await (globalThis as any).Capacitor.nativePromise('Storage', 'request', { url: 'https://registry-1.docker.io/v2/', method: 'GET', headers: {} }); net = `${r.status} at ${clock()}`; } catch (e) { net = `${(e as Error).message} at ${clock()}`; } await wait(5000); } }; void ask();
  document.addEventListener('visibilitychange', () => say(`AWAY ${clock()} ${document.hidden ? 'HIDDEN' : 'SHOWN'}`));
  for (;;) { const s = standing(); say(`AWAY ${clock()} ${s.state} in ${s.in} left ${s.left} round ${round} hidden ${document.hidden} net ${net}`);  await wait(1000); }
}
