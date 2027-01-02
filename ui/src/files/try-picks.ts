// Only on a branch for trying: two buttons that ask for files, the way it was and the way it is, and a line with what arrived.
import { call } from './client';
import { pickHere } from './phone';
const out = { old: 0, now: 0, asked: 0 }; let line: HTMLElement;
const show = () => { line.textContent = `OLD ${out.old} NEW ${out.now} ASKED ${out.asked}`; console.log(`TRY ${line.textContent}`); };
async function took(which: 'old' | 'now', from: any): Promise<void> { const r = await call('bring', { clash: 'apart', from }); for (;;) { const w = (await call<any[]>('work')).find((x) => x.id === r.work); if (w?.ended) { if (w.state === 'done') out[which]++; break; } await new Promise((ok) => setTimeout(ok, 100)); } show(); }
function old(): void { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.onchange = () => void took('old', { files: [...(i.files ?? [])].map((f) => ({ file: f, path: `old-${Date.now()}-${f.name}` })) }); i.click(); }
export async function start(): Promise<void> {
  await new Promise((ok) => setTimeout(ok, 1500)); if (!(await call('state')).signedIn) await call('create', { email: 'check@example.org', password: 'a throwaway pass 5', host: { kind: 'device' } });
  const box = document.createElement('div'); box.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#fff;color:#000;display:grid;gap:40px;padding:120px 30px;align-content:start;font:24px sans-serif'; line = document.createElement('p');
  const b = (t: string, f: () => void) => { const x = document.createElement('button'); x.textContent = t; x.style.cssText = 'font:28px sans-serif;padding:20px'; x.onclick = () => { out.asked++; f(); show(); }; return x; };
  box.append(line, b('Pick old', old), b('Pick new', () => void pickHere('photos').then((l) => l?.length ? took('now', { picked: l }) : undefined))); document.body.append(box); show();
  // A page that is used makes things to clear away all the time.
  let keep: unknown[] = []; setInterval(() => { keep = Array.from({ length: 20 }, () => ({ a: new Array(5_000).fill(1), b: document.createElement('div') })); if (keep.length < 0) console.log(keep); }, 500);
}
