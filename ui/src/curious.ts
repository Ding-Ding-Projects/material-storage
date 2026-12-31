// "For the curious": a small, optional place under the progress of anything that runs, to save what
// is known about it right now. A record is only for looking at. Saving one never starts, stops or
// changes the work, and it holds nothing but the fields listed here: no names a person gave, no
// folders, no addresses, no sign-in.
import { nothing, TemplateResult } from 'lit';
import { html } from './words';
import { btn, icon, plain } from './c';
import { zh } from './cantonese';
import { download } from './exports';
import { tp } from './i18n';
import { toast } from './ui';

export interface Count { name: string; done?: number; total?: number; unit: string }
/** What a record may hold. `reference` names something that can no longer change, and only once it was checked. */
export interface Facts { work: string; state: 'waiting' | 'running' | 'paused' | 'failed' | 'done'; stage?: string; counts: Count[]; reference?: string; image?: { repository: string; tag: string } }
export interface Snapshot { work: string; state: string; stage: string; recorded: string; counts: { name: string; done: number | null; total: number | null; unit: string }[]; reference: string | null; image: string | null }

const word = (s: unknown) => String(s ?? '').replace(/[^A-Za-z0-9 ._-]/g, '').slice(0, 60);
const number = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.round(n * 1000) / 1000 : null);
const REFERENCE = /^(sha256:[0-9a-f]{64}|[0-9a-f]{40})$/, IMAGE = /^[a-z0-9]+(?:[._-][a-z0-9]+)*\/[a-z0-9]+(?:[._-][a-z0-9]+)*$/, TAG = /^[\w][\w.-]{0,127}$/;
/** One moment of the work, taken field by field, so that nothing else can come along. */
export function snapshot(f: Facts, now = new Date()): Snapshot {
  return {
    work: word(f.work), state: word(f.state), stage: word(f.stage) || 'unavailable', recorded: now.toISOString(),
    counts: f.counts.map((c) => ({ name: word(c.name), done: number(c.done), total: number(c.total) || null, unit: word(c.unit) })),
    reference: REFERENCE.test(f.reference ?? '') ? f.reference! : null, image: f.image && IMAGE.test(f.image.repository) && TAG.test(f.image.tag) ? `${f.image.repository}:${f.image.tag}` : null,
  };
}
const show = (n: number | null) => (n === null ? 'unavailable' : String(n));
const lines = (s: Snapshot) => [`Work: ${s.work}`, `State: ${s.state}`, `Stage: ${s.stage}`, `Recorded: ${s.recorded}`, ...s.counts.map((c) => `${c.name}: ${show(c.done)} of ${show(c.total)} ${c.unit}`), `This attempt goes to: ${s.image ?? 'unavailable'}`, `Last checked reference: ${s.reference ?? 'unavailable'}`];
const NOTE = 'For looking at only. This is a record of progress. It runs nothing.';
export interface Form { id: string; label: string; ext: string; type: string; about: () => string; make: (s: Snapshot) => string }
export const FORMS: Form[] = [
  { id: 'json', label: 'JSON', ext: 'json', type: 'application/json', about: () => tp('All fields, for a program', '所有欄位，俾程式用'), make: (s) => `${JSON.stringify({ note: NOTE, ...s, image: s.image ?? undefined }, null, 2)}\n` },
  { id: 'csv', label: 'CSV', ext: 'csv', type: 'text/csv', about: () => tp('The counts, for a spreadsheet', '數字，俾試算表用'), make: (s) => ['recorded,work,state,stage,count,done,total,unit,reference', ...(s.counts.length ? s.counts : [{ name: 'unavailable', done: null, total: null, unit: '' }]).map((c) => [s.recorded, s.work, s.state, s.stage, c.name, show(c.done), show(c.total), c.unit, s.reference ?? 'unavailable'].join(','))].join('\r\n') + '\r\n' },
];
/** Work at Docker Hub is told in Docker's own two ways as well. Neither of them builds or starts anything. */
export const DOCKER: Form[] = [
  { id: 'dockerfile', label: 'Dockerfile', ext: 'Dockerfile', type: 'text/plain', about: () => tp('A record in the form of build instructions. It builds nothing', '用建置指示嘅樣記低，唔會建置任何嘢'), make: (s) => `${[NOTE, ...lines(s)].map((l) => `# ${l}`).join('\n')}\nFROM scratch\nLABEL record.purpose="inspection only" record.stage="${s.stage}" record.recorded="${s.recorded}" record.reference="${s.reference ?? 'unavailable'}"\n` },
  { id: 'compose', label: 'Compose', ext: 'compose.yaml', type: 'application/yaml', about: () => tp('A record in the form of a Compose file. It has no service to start', '用 Compose 檔嘅樣記低，冇服務可以啟動'), make: (s) => `# ${NOTE}\nx-record:\n  purpose: "inspection only"\n  work: "${s.work}"\n  state: "${s.state}"\n  stage: "${s.stage}"\n  recorded: "${s.recorded}"\n  image: "${s.image ?? 'unavailable'}"\n  reference: "${s.reference ?? 'unavailable'}"\n  counts:${s.counts.length ? s.counts.map((c) => `\n    - { name: "${c.name}", done: "${show(c.done)}", total: "${show(c.total)}", unit: "${c.unit}" }`).join('') : ' []'}\nservices: {}\n` },
];

/** Saves through the window of the system where there is one, which asks before it writes over a file. */
async function save(form: Form, read: () => Facts | undefined): Promise<void> {
  const f = read(); if (!f) { toast(tp('This work has just ended, so there is nothing to record.', '呢樣嘢啱啱做完，冇嘢可以記低。'), { tone: 'error' }); return; }
  const s = snapshot(f), name = `${s.work.replace(/ /g, '-') || 'work'}-${s.recorded.slice(0, 19).replace(/[:T]/g, '-')}.${form.ext}`, text = form.make(s);
  const ask = (globalThis as any).materialStorage?.save as undefined | ((name: string, text: string) => Promise<{ ok: boolean; cancelled?: boolean; error?: string }>);
  if (!ask) { download(name, text, form.type); toast(tp(`${name} was handed to your browser.`, `${name} 交咗俾你個瀏覽器。`)); return; }
  try {
    const r = await ask(name, text);
    toast(r.ok ? tp(`Saved: ${name}`, `儲存咗：${name}`) : r.cancelled ? tp('Not saved. The work goes on.', '冇儲存，工作照繼續。') : zh(r.error ?? 'The file could not be saved.'), r.ok || r.cancelled ? {} : { tone: 'error' });
  } catch { toast(zh('The file could not be saved.'), { tone: 'error' }); }
}
/** Goes right under the progress of a piece of work. `read` is asked again at the moment of saving. */
export function curious(id: string, read: () => Facts | undefined): TemplateResult | typeof nothing {
  const f = read(); if (!f) return nothing;
  return html`<details class="curious" data-curious=${id}><summary>${plain() ? nothing : icon('science')}<span>${tp('For the curious', '俾好奇嘅你')}</span></summary>
    <p class="muted">${tp('Save what is known at this moment. It is a record to look at; the work is not touched.', '儲存而家知道嘅嘢。只係俾人睇嘅紀錄，唔會郁到份工作。')}</p>
    <ul>${[...(f.image ? DOCKER : []), ...FORMS].map((x) => html`<li><span>${x.about()}</span>${btn(tp(`Save ${x.label}`, `儲存 ${x.label}`), () => void save(x, read), { kind: 'text', icon: 'save' })}</li>`)}</ul></details>`;
}
