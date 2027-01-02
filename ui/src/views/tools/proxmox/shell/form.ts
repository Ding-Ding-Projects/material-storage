// A job as a form: what it asks for, the exact command it makes of that, and how it went.
import { onGone } from '../../gone';
import { nothing, TemplateResult } from 'lit';
import { html } from '../../../../words';
import { btn, icon, iconBtn, plain, select, textField, toggle } from '../../../../c';
import { redraw } from '../../../../load';
import { tp } from '../../../../i18n';
import { copy } from '../../../../ui';
import { note, panel } from '../../parts';
import { guestOf } from '../client';
import { askFirst } from '../guard';
import { title, to } from '../frame';
import { begin, choices, Did, doNow } from './reach';
import { Ask, asked, F, Job, jobOf, list, start, V, W, wrong } from './kit';

interface Open { at: string; v: V; wrong: Record<string, W>; own: Set<string>; busy: boolean; did?: Did; error?: string; tried?: boolean }
let now: Open | undefined;
/** What is filled in for this job. A link may bring some of it along. */
function opened(s: string, n: string, j: Job, q: string): Open {
  const at = `${s} ${n} ${j.id} ${q}`; if (now?.at !== at) { const v = start(j, Object.fromEntries(new URLSearchParams(q))); now = { at, v, wrong: {}, own: new Set(), busy: false }; if (j.look && !Object.keys(wrong(j, v)).length) void go(s, n, j, now); } return now;
}
export const forget = (): void => { now = undefined; };
onGone(forget);
export const jobLink = (s: string, n: string, id: string, v?: V): string => `${to(s, 'node', n, 'under', 'job', id)}${v && Object.keys(v).length ? `/${encodeURIComponent(new URLSearchParams(v).toString())}` : ''}`;

/** The way back, and on a phone also which server this is. */
export const backTo = (href: string, words: unknown, n: string): TemplateResult => html`<div class="sh-back"><a class="t-back" href=${href}>${icon('arrow_back')}${words}</a><span class="pv-tag" data-user-text>${n}</span></div>`;
const PICK = (): [string, string] => ['', tp('Pick one', '揀一個')];
export function field(s: string, n: string, j: Job, o: Pick<Open, 'v' | 'wrong' | 'own' | 'did'>, x: F): TemplateResult {
  const v = o.v[x.n] ?? '', bad = o.wrong[x.n], set = (t: string) => { o.v[x.n] = t; delete o.wrong[x.n]; if (j.look ? false : o.did) { o.did = undefined; } redraw(); }, name = `${tp(...x.t)}${x.unit ? ` (${x.unit})` : ''}${x.must ? ' *' : ''}`, id = `sh-${x.n}`;
  const wrap = (body: unknown): TemplateResult => html`<div class="pv-field ${bad ? 'bad' : ''}">${body}${bad ? html`<p class="pv-wrong" role="alert">${tp(...bad)}</p>` : x.hint && x.hint[0] !== 'Starts with /' ? html`<small class="muted">${tp(...x.hint)}</small>` : nothing}</div>`;
  const typed = (): TemplateResult => textField(name, v, set, { id, placeholder: x.ph, type: x.kind === 'secret' ? 'password' : 'text', ...(x.kind === 'area' ? { multiline: true, rows: 8 } : {}) });
  if (x.kind === 'yes') return wrap(toggle(name, v === '1', (y) => set(y ? '1' : ''), undefined, id));
  const c = x.from ? choices(s, n, x.from) : undefined, l = x.opts ? x.opts.map(([a, b, d]): [string, string] => [a, tp(b, d)]) : c?.list?.map((y): [string, string] => [y.v, y.t]);
  if (!x.opts && !x.from) return wrap(typed());
  if (c?.error) return wrap(html`${typed()}<small class="muted" data-user-text>${c.error.message}</small>`);
  if (!l) return wrap(html`<div aria-busy="true">${select(name, v, [[v, v || tp('Asking the server', '問緊伺服器')]], () => {}, id)}</div>`);
  if (x.kind === 'many') { const has = new Set(list(v)), more = [...has].filter((y) => !l.some(([a]) => a === y)); return wrap(html`<div class="pv-many" role="group" aria-label=${name}><span class="pv-lab">${name}</span>${l.length ? html`<div class="pv-chips" data-user-text>${l.map(([a, b]) => html`<button type="button" class="pv-chip" aria-pressed=${String(has.has(a))} @click=${() => { if (has.has(a)) has.delete(a); else has.add(a); set([...has].join(',')); }}>${b}</button>`)}</div>` : x.open ? nothing : html`<p class="muted">${tp('The server has none that fits.', '伺服器冇啱嘅。')}</p>`}${x.open ? textField(tp('Others, with commas', '其他，用逗號分開'), more.join(', '), (t) => set([...[...has].filter((y) => l.some(([a]) => a === y)), ...list(t)].join(',')), { id }) : nothing}</div>`); }
  if (x.open && (o.own.has(x.n) || (v && !l.some(([a]) => a === v)))) return wrap(html`${typed()}<div>${btn(tp('Pick from the list', '喺清單揀'), () => { o.own.delete(x.n); set(x.d ?? ''); }, { kind: 'text' })}</div>`);
  if (!l.length && x.from) return wrap(html`${select(name, '', [['', tp('The server has none that fits', '伺服器冇啱嘅')]], () => {}, id)}`);
  return wrap(select(name, v, [...(l.some(([a]) => a === '') || (v && x.must) ? [] : [x.must ? PICK() : ['', tp('As usual', '照常')] as [string, string]]), ...(v && !l.some(([a]) => a === v) ? [[v, v] as [string, string]] : []), ...l, ...(x.open ? [['\0', tp('Something else', '其他')] as [string, string]] : [])], (t) => { if (t === '\0') { o.own.add(x.n); set(''); } else set(t); }, id));
}
/** The command, always in sight. What is still missing stands there by its name. */
export function commandBox(c: string, extra: unknown = nothing): TemplateResult {
  return html`<div class="sh-cmd"><div><span class="pv-lab">${tp('What is sent', '會送出嘅指令')}</span>${iconBtn('content_copy', tp('Copy the command', '複製指令'), () => void copy(c, tp('The command', '指令')))}</div><pre class="t-pre" data-user-text>${c}</pre>${extra}</div>`;
}
const shownCommand = (j: Job, v: V, n: string): string => { const all = { ...v }; for (const x of j.f) if (x.must && !all[x.n] && (!x.when || x.when(v))) all[x.n] = x.kind === 'number' ? '0' : tp(...x.t).toUpperCase().replace(/\s+/g, '-'); try { return j.cmd(asked(j, all), n); } catch { return ''; } };
const askOf = (j: Job, v: V): Ask | undefined => (typeof j.ask === 'function' ? j.ask(v) : j.ask);
/** What the question before it says: everything that was filled in, by the names people see. */
function hits(j: Job, v: V, a: Ask): string[] { return a.hits?.(v) ?? j.f.filter((x) => v[x.n] && x.kind !== 'area').map((x) => `${tp(...x.t)}: ${x.kind === 'secret' ? '•••' : x.kind === 'yes' ? tp('yes', '係') : x.opts ? tp(...(x.opts.find(([y]) => y === v[x.n])?.slice(1) as W | undefined ?? [v[x.n], v[x.n]])) : v[x.n]}`).slice(0, 12); }
export async function go(s: string, n: string, j: Job, o: Open): Promise<void> {
  if (o.busy) return; const v = asked(j, o.v); o.tried = true; o.wrong = wrong(j, o.v); if (Object.keys(o.wrong).length) { redraw(); setTimeout(() => document.querySelector('.pv-field.bad')?.scrollIntoView({ block: 'center' }), 30); return; }
  const a = askOf(j, v), typed = a?.type ? (v[a.type] ?? '').replace(/^(vm|ct)(?=\d+$)/, '') : undefined, g = typed && /^\d+$/.test(typed) ? guestOf(s, typed) : undefined;
  if (a && !(await askFirst(s, { title: tp(...a.title), loses: tp(...a.loses), yes: a.yes ? tp(...a.yes) : tp('Go on', '繼續'), type: typed || undefined, hits: [...(g ? [`${g.vmid} ${g.name}`] : []), ...hits(j, v, a)] }))) return;
  o.busy = true; o.error = undefined; o.did = undefined; redraw();
  try { if (j.long) { const w = await begin(s, n, j, v); forget(); location.hash = to(s, 'node', n, 'under', 'run', w.id); return; } o.did = await doNow(s, n, j, v); for (const x of j.f) if (x.kind === 'secret') o.v[x.n] = ''; }
  catch (e) { o.error = (e as Error).message; } finally { o.busy = false; redraw(); }
}
/** Columns where a program wrote a table, and otherwise its own words. */
function answer(j: Job, d: Did): TemplateResult {
  const t = d.out.replace(/\s+$/, ''), l = t.split('\n');
  if (j.show === 'table' && l.length > 1 && l.every((x) => x.includes('\t'))) return html`<div class="t-scroll"><table class="pv-table" data-user-text><tbody>${l.map((x) => html`<tr>${x.split('\t').map((y) => html`<td>${y}</td>`)}</tr>`)}</tbody></table></div>`;
  return html`<pre class="t-pre sh-out" data-user-text tabindex="0">${t || tp('It said nothing.', '佢冇講嘢。')}</pre>`;
}
export function outcome(s: string, n: string, j: Job | undefined, d: Did, v: V = {}): TemplateResult {
  const w = d.ok && j ? (typeof j.done === 'function' ? j.done(d.out, v) : j.done) : undefined, mend = d.missing && j?.needs ? j.needs : '', copyIt = iconBtn('content_copy', tp('Copy what it said', '複製佢講嘅嘢'), () => void copy(d.out, tp('The answer', '回覆')));
  if (d.ok && j?.look) return panel(tp('The answer', '回覆'), html`${w ? html`<p><strong>${tp(...w)}</strong></p>` : nothing}${answer(j, d)}`, copyIt);
  const all = d.out.trim() ? html`<details class="pv-more"><summary>${tp('Everything it said', '佢講嘅所有嘢')}</summary>${j ? answer(j, d) : html`<pre class="t-pre sh-out" data-user-text>${d.out}</pre>`}<div>${copyIt}</div></details>` : nothing;
  return html`<div id="sh-done" tabindex="-1">${d.ok ? note('ok', html`<strong>${w ? tp(...w) : tp('It is done.', '搞掂。')}</strong>${d.cut ? html`<div>${tp('The line was cut, as expected. Give the server a moment.', '條線斷咗，係預咗嘅。等伺服器一陣。')}</div>` : nothing}${j?.restart ? html`<div>${tp('It counts after the server was restarted.', '伺服器重新開機之後先生效。')}</div>` : nothing}`) : note('bad', html`<strong>${tp('That did not work', '唔得')}</strong><div data-user-text>${d.why}</div>`, mend ? html`<a class="t-back" href=${jobLink(s, n, 'a-install', { pkgs: mend })}>${tp(`Install ${mend}`, `安裝 ${mend}`)}</a>` : nothing)}${all}</div>`;
}
export function jobPage(s: string, n: string, id: string, q = ''): TemplateResult {
  const j = jobOf(id); if (!j) return note('warn', tp('There is no such thing here.', '呢度冇呢樣。')); const o = opened(s, n, j, q), fields = j.f.filter((x) => !x.when || x.when(o.v)), a = askOf(j, asked(j, o.v)), c = shownCommand(j, o.v, n), danger = !!a;
  return html`${backTo(to(s, 'node', n, 'under', j.area), tp('Back', '返回'), n)}${title(tp(...j.t), tp(...j.s))}
    <form class="sh-job" @submit=${(e: Event) => { e.preventDefault(); void go(s, n, j, o); }}>${fields.length ? html`<section class="t-panel"><div class="pv-form">${fields.map((x) => field(s, n, j, o, x))}</div></section>` : nothing}
    ${c ? commandBox(c, fields.some((x) => x.kind === 'secret') ? html`<small class="muted">${tp('The password goes in by the side and is never part of it.', '密碼喺旁邊送入去，唔會喺指令入面。')}</small>` : nothing) : nothing}
    <div class="row end">${a ? html`<span class="muted sh-warn">${plain() ? nothing : icon('warning')}${tp('It asks once more before it starts.', '開始之前會再問一次。')}</span>` : nothing}<span class=${danger ? 'pv-danger' : ''}>${btn(o.busy ? tp('Working', '做緊') : j.look ? (o.did ? tp('Look again', '再睇') : tp('Look', '睇')) : tp('Do it', '做'), () => void go(s, n, j, o), { id: 'sh-go', disabled: o.busy })}</span></div></form>
    ${o.busy ? html`<div class="pv-wait" aria-busy="true"><i></i></div>` : nothing}${o.error ? note('bad', html`<strong>${tp('That did not work', '唔得')}</strong><div data-user-text>${o.error}</div>`) : nothing}${o.did ? outcome(s, n, j, o.did, asked(j, o.v)) : nothing}`;
}
