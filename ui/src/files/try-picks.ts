// Only on a branch for trying: two buttons that ask for files, the way it was and the way it is, and a line with what arrived.
import { call } from './client';
import { askFiles } from './picker';
import { choose } from './actions';
import { on } from './client';
const out = { old: 0, now: 0, asked: 0 }; let line: HTMLElement;
const show = () => { line.textContent = `OLD ${out.old} NEW ${out.now} ASKED ${out.asked}`; console.log(`TRY ${line.textContent}`); };
async function took(which: 'old' | 'now', l: File[]): Promise<void> { if (!l.length) return; const r = await call('bring', { from: { files: l.map((f) => ({ file: f, path: `${which}-${Date.now()}-${f.name}` })) } }); for (;;) { const w = (await call<any[]>('work')).find((x) => x.id === r.work); if (w?.ended) { if (w.state === 'done') out[which]++; break; } await new Promise((ok) => setTimeout(ok, 100)); } show(); }
function old(): void { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.onchange = () => void took('old', [...(i.files ?? [])]); i.click(); }
export async function start(): Promise<void> {
  await new Promise((ok) => setTimeout(ok, 1500)); if (!(await call('state')).signedIn) await call('create', { email: 'check@example.org', password: 'a throwaway pass 5', host: { kind: 'device' } });
  const box = document.createElement('div'); box.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#fff;color:#000;display:grid;gap:40px;padding:120px 30px;align-content:start;font:24px sans-serif'; line = document.createElement('p');
  const b = (t: string, f: () => void) => { const x = document.createElement('button'); x.textContent = t; x.style.cssText = 'font:28px sans-serif;padding:20px'; x.onclick = () => { out.asked++; f(); }; return x; };
  let asked = 0; on('work', (l: any[]) => { const w = l.filter((x) => x.kind === 'in').at(-1); if (w) { line.textContent = `WORK ${w.state} ${w.items?.done ?? 0} of ${w.items?.total ?? 0} bad ${w.more?.bad ?? 0} same ${w.more?.same ?? 0} after ${Date.now() - asked} ${w.error ?? ''} ${JSON.stringify(w.more?.names ?? [])}`; console.log(`TRY ${line.textContent}`); } });
  box.append(line, b('Pick app', () => { asked = Date.now(); choose('root', 'files'); })); void old; void askFiles; void took; document.body.append(box); void show;
  // A page that is used makes things to clear away all the time.
  let keep: unknown[] = []; setInterval(() => { keep = Array.from({ length: 60 }, () => ({ a: new Array(20_000).fill({}), b: document.createElement('div') })); if (keep.length < 0) console.log(keep); }, 120);
}
