// The safety net: everything a server of this version can be asked, read from the server itself, as a form. So whatever
// has no page of its own, or is newer than this app, can still be done here.
import { nothing, TemplateResult } from 'lit';
import { html } from '../../../words';
import { btn, icon, iconBtn, plain, select } from '../../../c';
import { copy } from '../../../ui';
import { tp } from '../../../i18n';
import { redraw } from '../../../load';
import { filterBy, newSearch, searchBox } from '../../../regex/search-box';
import { note, panel } from '../parts';
import { Entry, fill, nodes, Params, PveError, schema } from './client';
import { askFirst, danger } from './guard';
import { fieldsOf, fieldView, Values, changes } from './form';
import { given, shown, title, to, go, user } from './frame';
import { run } from './work';

const st = newSearch(), f = { method: '', open: '', values: {} as Values, out: undefined as unknown, asked: false, wrong: {} as Record<string, string>, error: '', busy: false, most: 60 };
const VERB = (): Record<string, string> => ({ GET: tp('Look', '睇'), POST: tp('Do', '做'), PUT: tp('Change', '改'), DELETE: tp('Delete', '刪') });
const id = (e: Entry) => `${e.method} ${e.path}`;
const open = (s: string, e: Entry): void => { Object.assign(f, { open: id(e), values: { node: nodes(s)[0]?.node ?? '' }, out: undefined, asked: false, wrong: {}, error: '' }); go(s, 'commands', e.method, e.path); };
/** What goes along, with lists of numbered fields typed as their own names. */
async function send(s: string, e: Entry): Promise<void> {
  f.wrong = {}; f.error = ''; const names = [...e.path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]), must = [...names, ...fieldsOf(e, f.values, { all: true }).filter((x) => !x.optional && !x.n.endsWith('[n]')).map((x) => x.n)]; for (const n of must) if (!f.values[n]) f.wrong[n] = tp('This is needed.', '呢個一定要填。'); if (Object.keys(f.wrong).length) { redraw(); return; }
  f.busy = true; redraw();
  try {
    const all: Params = changes(e, f.values, {}); for (const n of names) delete all[n]; const order = { method: e.method, path: fill(e.path, f.values), params: all };
    if (e.method !== 'GET' && !danger(s, order) && !(await askFirst(s, { title: tp('Send this?', '送出？'), loses: tp('The server does it at once.', '伺服器會即刻做。'), yes: tp('Send it', '送出'), hits: [`${e.method} ${order.path}`, ...Object.entries(all).map(([k, v]) => `${k}: ${v}`)] }))) return;
    const r = await run(s, order, { name: `${e.method} ${e.path}`, quiet: true }); if (r) { f.out = r.value; f.asked = true; }
  } catch (x) { const e2 = x as PveError; f.error = e2.message; f.wrong = e2.errors ?? {}; } finally { f.busy = false; redraw(); }
}
function one(s: string, e: Entry): TemplateResult {
  const set = (n: string, v: string) => { f.values[n] = v; delete f.wrong[n]; redraw(); }, names = [...e.path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]), fields = fieldsOf(e, f.values, { all: true, path: names }), numbered = fields.filter((x) => x.n.endsWith('[n]')), plainOnes = fields.filter((x) => !x.n.endsWith('[n]')), ctx = { s, node: f.values.node, vmid: f.values.vmid };
  const extra = Object.keys(f.values).filter((k) => numbered.some((x) => new RegExp(`^${x.n.slice(0, -3)}\\d+$`).test(k)));
  return html`<a class="t-back" href=${to(s, 'commands')}>${icon('arrow_back')}${tp('Every command', '所有指令')}</a>${title(html`<span class="pv-verb ${e.method}">${e.method}</span> ${user(e.path)}`, '')}${panel(tp('What it does', '佢做啲乜'), html`<p data-user-text>${e.about}</p>${e.token ? nothing : note('plain', tp('Only after a full sign-in, not with a key.', '要完整登入，鎖匙唔得。'))}${e.who ? html`<details><summary>${tp('Who may do it', '邊個做得')}</summary><p data-user-text>${e.who}</p></details>` : nothing}`)}
    ${panel(tp('Fields', '欄位'), html`<div class="pv-form">${[...plainOnes.filter((x) => !x.optional), ...plainOnes.filter((x) => x.optional)].map((x) => fieldView(ctx, x, f.values, set, f.wrong[x.n]))}${extra.map((k) => fieldView(ctx, { ...numbered.find((x) => new RegExp(`^${x.n.slice(0, -3)}\\d+$`).test(k))!, n: k }, f.values, set, f.wrong[k]))}</div>${numbered.length ? select(tp('Add a numbered field', '加有編號嘅欄位'), '', [['', tp('Pick one', '揀一個')], ...numbered.map((x): [string, string] => [x.n, x.n])], (v) => { if (!v) return; let i = 0; while (`${v.slice(0, -3)}${i}` in f.values) i++; set(`${v.slice(0, -3)}${i}`, ''); }) : nothing}${fields.length ? nothing : html`<p class="muted">${tp('It needs nothing.', '乜都唔使填。')}</p>`}
      ${f.error ? note('bad', html`<strong data-user-text>${f.error}</strong>${Object.entries(f.wrong).map(([k, v]) => html`<div data-user-text>${k}: ${v}</div>`)}`) : nothing}<div class="row end">${btn(f.busy ? tp('Sending', '送緊') : e.method === 'GET' ? tp('Ask', '問') : tp('Send it', '送出'), () => void send(s, e), { id: 'pv-go', disabled: f.busy })}</div>`)}
    ${f.asked ? panel(tp('The answer', '回覆'), shown(f.out), iconBtn('content_copy', tp('Copy the answer', '複製回覆'), () => void copy(typeof f.out === 'string' ? f.out : JSON.stringify(f.out, null, 2), tp('The answer', '回覆')))) : nothing}`;
}
export function commands(s: string, p: string[]): TemplateResult {
  const k = schema(s); return given(s, k, (l) => {
    if (p[1]) { const e = l.find((x) => x.method === p[0] && x.path === p[1]); if (!e) return note('warn', tp('This server does not know that.', '呢部伺服器唔識呢個。')); if (f.open !== id(e)) Object.assign(f, { open: id(e), values: { node: nodes(s)[0]?.node ?? '' }, out: undefined, asked: false, wrong: {}, error: '' }); return one(s, e); }
    const some = l.filter((e) => !f.method || e.method === f.method), got = filterBy(st, some, (e) => `${e.method} ${e.path} ${e.about}`, () => { f.most = 60; redraw(); });
    return html`${title(tp('Every command', '所有指令'), tp(`All ${l.length} things this server can be asked. Most have a page of their own; here is everything.`, `呢部伺服器識做嘅全部 ${l.length} 樣嘢。大部分有自己嘅頁，呢度係齊晒。`))}${panel(tp('Commands', '指令'), html`${searchBox({ label: tp('Search by what it does', '用做乜嚟搵'), state: st, onChange: () => { f.most = 60; redraw(); }, id: 'pv-cmd' })}<ul class="pv-rows">${got.items.slice(0, f.most).map((e) => html`<li class="pv-row cmd"><button type="button" @click=${() => open(s, e)}><span class="pv-verb ${e.method}">${plain() ? e.method : VERB()[e.method]}</span><span class="pv-what"><strong data-user-text>${e.path}</strong><small data-user-text>${e.about.split('\n')[0].slice(0, 160)}</small></span></button></li>`)}</ul>${got.items.length > f.most ? btn(tp(`Show more (${got.items.length - f.most})`, `睇多啲（${got.items.length - f.most}）`), () => { f.most += 120; redraw(); }, { kind: 'text' }) : got.items.length ? nothing : html`<p class="muted pv-none">${tp('Nothing fits that search.', '搵唔到啱嘅。')}</p>`}`, select(tp('Show', '顯示'), f.method, [['', tp('All', '全部')], ...Object.entries(VERB()).map(([m, w]): [string, string] => [m, `${w} (${l.filter((e) => e.method === m).length})`])], (v) => { f.method = v; redraw(); }))}`;
  }) as TemplateResult;
}
