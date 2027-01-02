// Under the hood of one server: what Proxmox itself can only do in its shell, each with a form of its own.
import { onGone } from '../../gone';
import { nothing, TemplateResult } from 'lit';
import { html } from '../../../../words';
import { btn, icon, iconBtn, plain, select, textField, toggle } from '../../../../c';
import { redraw } from '../../../../load';
import { tp } from '../../../../i18n';
import { copy, MenuItem } from '../../../../ui';
import { filterBy, newSearch, searchBox } from '../../../../regex/search-box';
import { note, panel } from '../../parts';
import { guestOf, resources } from '../client';
import { askFirst } from '../guard';
import { given, more, row, rows, say, tag, title, to, user } from '../frame';
import { fresh, known, ssh } from '../../ssh/client';
import { FILES, JOBS, jobOf, LOOKS, PARTS } from './index';
import { Job, Look, Row, V } from './kit';
import { filePage } from './file';
import { backTo, jobLink, jobPage, outcome } from './form';
import { entryOf, letIn, lookAgain, lookAt, nodesOf, openWork, stopWork, takeBack, Work, workList, reason } from './reach';

const st = newSearch(), areaOf = { v: '' }; let asked = { at: '', most: 60 };
const under = (s: string, n: string, ...p: string[]): string => to(s, 'node', n, 'under', ...p);
const jobRow = (s: string, n: string, j: Job, sub = true): TemplateResult => row({ icon: j.look ? 'visibility' : j.ask ? 'build' : 'play_arrow', title: tp(...j.t), said: true, sub: sub ? html`${tp(...j.s)}${j.was?.length ? html` <code class="muted" data-user-text>${j.was[0]}</code>` : nothing}` : tp(...j.s), href: jobLink(s, n, j.id), end: icon('chevron_right') });
const fileRow = (s: string, n: string, f: (typeof FILES)[number]): TemplateResult => row({ icon: 'description', title: tp(...f.t), said: true, sub: html`${user(f.path)}. ${tp(...f.s)}`, href: under(s, n, 'file', f.id), end: icon('chevron_right') });

// ---- The first time ----
const way = { at: '', user: 'root', password: '', key: '', all: true, busy: '', error: '' };
onGone(() => { Object.assign(way, { at: '', password: '', key: '', busy: '', error: '' }); });
function wayIn(s: string, n: string): TemplateResult {
  if (way.at !== `${s} ${n}`) Object.assign(way, { at: `${s} ${n}`, user: 'root', password: '', key: known()?.hosts.find((h) => h.pve?.s === s)?.keys?.[0] ?? '', all: true, busy: '', error: '' });
  const all = nodesOf(s), others = all.filter((x) => x !== n && !entryOf(s, x)), l = [n, ...(way.all ? others : [])], keys = ssh.all?.keys ?? [];
  const send = async (): Promise<void> => { if (way.busy || (!way.key && !way.password)) return; way.busy = n; way.error = ''; redraw(); try { await letIn(s, l, { user: way.user.trim() || 'root', password: way.password, key: way.key || undefined, note: (x) => { way.busy = x; redraw(); } }); way.password = ''; lookAgain(s, n); } catch (e) { way.error = (e as Error).message; } way.busy = ''; redraw(); };
  return html`${title(tp(`Under the hood of ${n}`, `${n} 引擎蓋下面`), tp('What Proxmox has no page for. This part talks to the server over SSH.', 'Proxmox 冇頁嘅嘢。呢部分經 SSH 同伺服器講嘢。'))}
    <div class="pv-two wide-left"><form class="t-panel" @submit=${(e: Event) => { e.preventDefault(); void send(); }}><header><h2>${tp('Let the app in, once', '俾個 app 入去，一次就夠')}</h2></header>
      <div class="pv-form">${textField(tp('User name', '用戶名'), way.user, (x) => { way.user = x; }, { id: 'sh-user', supporting: way.user !== 'root' ? tp('Needs sudo without a password', '要免密碼用 sudo') : undefined })}${way.key ? nothing : textField(tp('Password of the server itself', '伺服器本身嘅密碼'), way.password, (x) => { way.password = x; redraw(); }, { type: 'password', id: 'sh-pass', supporting: tp('Used once and not kept', '用一次，唔會留低') })}${keys.length ? select(tp('With', '用'), way.key, [['', tp('My password', '我嘅密碼')], ...keys.map((k): [string, string] => [k.id, k.name])], (x) => { way.key = x; redraw(); }) : nothing}</div>
      ${others.length ? toggle(tp(`The other servers too: ${others.join(', ')}`, `其他伺服器都係：${others.join('、')}`), way.all, (x) => { way.all = x; redraw(); }) : nothing}
      ${way.error ? note('bad', html`<strong>${tp('The server did not let the app in', '伺服器唔俾個 app 入')}</strong><div data-user-text>${way.error}</div>`) : nothing}
      <div class="row end">${btn(way.busy ? tp(`Working at ${way.busy}`, `搞緊 ${way.busy}`) : tp('Let it in', '俾佢入'), () => void send(), { id: 'sh-in', disabled: !!way.busy || (!way.key && !way.password) })}</div></form>
    <div class="pv-col">${panel(tp('What happens', '會點'), html`<ol class="sh-steps"><li>${tp('You compare the fingerprint of the server.', '你核對伺服器嘅指紋。')}</li><li>${tp('The app signs in with your password.', '個 app 用你嘅密碼登入。')}</li><li>${tp('It makes a key of its own and puts it there.', '佢整條自己嘅鎖匙擺上去。')}</li><li>${tp('The password is forgotten.', '密碼即刻唔記得。')}</li></ol>`)}${note('plain', tp('The key lies locked with your files. You can take it back any time.', '條鎖匙同你啲檔案一齊鎖住，隨時可以收返。'))}</div></div>`;
}

// ---- The start ----
const workRow = (s: string, n: string, w: Work): TemplateResult => row({ lamp: w.code === undefined ? 'paused' : w.code === 0 ? 'running' : 'error', title: w.title, said: true, sub: html`${w.code === undefined ? tp('Running', '行緊') : w.code === 0 ? tp('Done', '搞掂') : w.code === -1 ? tp('Stopped', '停咗') : tp('Did not work', '唔得')}, ${new Date(w.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short', hour12: false })}`, href: under(s, n, 'run', w.id), end: icon('chevron_right') });
type Hit = { text: string; view: () => TemplateResult };
const everything = (s: string, n: string, area = ''): Hit[] => [...JOBS.filter((j) => !area || j.area === area).map((j): Hit => ({ text: [...j.t, ...j.s, ...(j.was ?? []), j.needs ?? ''].join(' '), view: () => jobRow(s, n, j) })), ...(!area || area === 'files' ? FILES.map((f): Hit => ({ text: [...f.t, ...f.s, f.path].join(' '), view: () => fileRow(s, n, f) })) : []), ...LOOKS.filter((l) => !area || l.area === area).map((l): Hit => ({ text: [...l.t, ...(l.s ?? [])].join(' '), view: () => row({ icon: l.icon ?? 'visibility', title: tp(...l.t), said: true, sub: tp(...PARTS.find((p) => p.id === l.area)!.t), href: under(s, n, l.area), end: icon('chevron_right') }) }))];
const search = (id: string): TemplateResult => searchBox({ label: tp('What do you want to do?', '想做乜？'), state: st, onChange: () => { asked.most = 60; redraw(); }, id });
function found(l: Hit[]): TemplateResult { const g = filterBy(st, l, (x) => x.text, redraw); return html`${rows(g.items.slice(0, asked.most).map((x) => x.view()), g.error ?? (g.pending ? tp('Looking', '搵緊') : tp('Nothing fits. Try fewer letters.', '冇啱嘅，打少啲字試下。')))}${g.items.length > asked.most ? btn(tp(`Show ${g.items.length - asked.most} more`, `再睇 ${g.items.length - asked.most} 個`), () => { asked.most += 200; redraw(); }, { kind: 'text' }) : nothing}`; }
const countOf = (id: string): number => (id === 'files' ? FILES.length : JOBS.filter((j) => j.area === id).length);
function start(s: string, n: string): TemplateResult {
  const off = async (): Promise<void> => { if (await askFirst(s, { title: tp('Take the app’s key back?', '收返個 app 條鎖匙？'), loses: tp('The key is taken off all servers of this cluster. You can let the app in again any time.', '條鎖匙會由叢集所有伺服器攞走。隨時可以再俾個 app 入。'), yes: tp('Take it back', '收返') })) await takeBack(s).catch(say); };
  return html`${title(tp(`Under the hood of ${n}`, `${n} 引擎蓋下面`), tp('What Proxmox has no page for. Here it has, and nothing has to be typed as a command.', 'Proxmox 冇頁嘅嘢，呢度有，唔使打指令。'))}${search('sh-find')}
    ${st.text ? panel(tp('Found', '搵到'), found(everything(s, n))) : html`<div class="pv-areas sh-areas">${PARTS.map((p) => html`<a href=${under(s, n, p.id)}>${plain() ? nothing : icon(p.icon)}<span class="pv-what"><strong>${tp(...p.t)}</strong><small class="muted">${tp(...p.s)}</small></span>${tag(countOf(p.id))}</a>`)}</div>
    <div class="pv-two">${panel(tp('Ran lately', '最近行過'), given(s, workList(s, n), (l) => rows(l.slice(0, 8).map((w) => workRow(s, n, w)), tp('Nothing yet. Longer work is listed here and goes on when the app is closed.', '未有。做得耐嘅嘢會列喺度，app 關咗都會繼續。'))))}
    <div class="pv-col">${panel(tp('Everything as one list', '一個清單睇晒'), html`<p class="muted">${tp(`${JOBS.length} things to do and ${FILES.length} settings files.`, `${JOBS.length} 樣嘢同 ${FILES.length} 個設定檔案。`)}</p><a class="t-back" href=${under(s, n, 'all')}>${icon('list')}${tp('Open the list', '打開清單')}</a>`)}${note('plain', html`<strong>${tp('The app has its own key here', '個 app 喺度有自己條鎖匙')}</strong><div>${tp('Take it back any time.', '隨時可以收返。')}</div>`, btn(tp('Take it back', '收返'), () => void off(), { kind: 'text' }))}</div></div>`}`;
}
function all(s: string, n: string): TemplateResult {
  return html`${backTo(under(s, n), tp('Back', '返回'), n)}${title(tp('Everything from the shell', '指令視窗嘅所有嘢'), tp('Each of them has its form. The search also finds the old command names.', '每樣都有表格，用舊指令名都搵到。'))}
    <section class="t-panel">${select(tp('Area', '範圍'), areaOf.v, [['', tp('All areas', '所有範圍')], ...PARTS.map((p): [string, string] => [p.id, tp(...p.t)])], (x) => { areaOf.v = x; redraw(); })}${search('sh-all')}${found(everything(s, n, areaOf.v))}</section>`;
}

// ---- One area ----
/** What can be done with a row: every job that knows this kind of thing, with its name filled in. */
export const rowMenu = (s: string, n: string, r: Row): MenuItem[] => (r.k ? JOBS.filter((j) => j.on?.includes(r.k)).map((j) => ({ label: tp(...j.t), icon: j.look ? 'visibility' : 'build', run: () => { location.hash = jobLink(s, n, j.id, r.with); } })) : []);
const lookSearch = new Map<string, ReturnType<typeof newSearch>>();
function look(s: string, n: string, l: Look): TemplateResult | typeof nothing {
  const k = lookAt(s, n, l.id); if (l.quiet && (k.error || (k.value && !k.value.length)) && !l.add?.length) return nothing;
  const q = lookSearch.get(l.id) ?? newSearch(); lookSearch.set(l.id, q); const add = (l.add ?? []).map(jobOf).filter((j): j is Job => !!j);
  return panel(tp(...l.t), html`${l.s ? html`<p class="muted">${tp(...l.s)}</p>` : nothing}${given(s, k, (list) => { const g = filterBy(q, list, (r) => `${r.t} ${r.s ?? ''} ${r.tag ?? ''}`, redraw); return html`${list.length > 12 ? searchBox({ label: tp(`Search ${list.length}`, `喺 ${list.length} 個入面搵`), state: q, onChange: redraw, id: `sh-${l.id}` }) : nothing}${rows(g.items.slice(0, 200).map((r) => { const m = () => rowMenu(s, n, r); return row({ lamp: r.lamp, icon: r.lamp === undefined ? r.icon ?? l.icon : undefined, title: r.deep ? html`<span style=${`padding-left:${Math.min(r.deep, 6) * 18}px`}>${r.said ? r.t : user(r.t)}</span>` : r.t, said: r.said || !!r.deep, sub: r.s ? (r.deep ? html`<span style=${`padding-left:${Math.min(r.deep, 6) * 18}px`}>${user(r.s)}</span>` : user(r.s)) : undefined, end: html`${r.tag ? tag(r.tag, r.tone) : nothing}${more(r.t, m())}`, menu: m }); }), tp(...l.none))}${g.items.length > 200 ? html`<p class="muted">${tp('Search to see the others.', '用搜尋睇其他。')}</p>` : nothing}`; })}`, add.map((j) => html`<a class="t-back" href=${jobLink(s, n, j.id)}>${icon('add')}${tp(...j.t)}</a>`));
}
function area(s: string, n: string, id: string): TemplateResult {
  const p = PARTS.find((x) => x.id === id); if (!p) return note('warn', tp('There is no such thing here.', '呢度冇呢樣。'));
  return html`${backTo(under(s, n), tp('Back', '返回'), n)}${title(tp(...p.t), tp(...p.s), iconBtn('refresh', tp('Look again', '再睇'), () => lookAgain(s, n)))}${LOOKS.filter((l) => l.area === id).map((l) => look(s, n, l))}
    ${id === 'files' ? panel(tp(...p.t), rows(FILES.map((f) => fileRow(s, n, f)), '')) : panel(tp('What can be done', '可以做乜'), html`${search(`sh-in-${id}`)}${found(JOBS.filter((j) => j.area === id).map((j) => ({ text: [...j.t, ...j.s, ...(j.was ?? [])].join(' '), view: () => jobRow(s, n, j) })))}`)}`;
}
/** Everything that can be done for one machine, with its number filled in. */
function machine(s: string, n: string, id: string): TemplateResult {
  const g = guestOf(s, id); if (!g && !resources(s).value) return given(s, resources(s), () => nothing) as TemplateResult; if (!g) return note('warn', tp('That machine is not here.', '嗰部機唔喺度。')); const kind = g.type === 'lxc' ? 'ct' : 'vm', l = JOBS.filter((j) => j.f.some((f) => f.n === 'vmid' && (f.from === `${kind}s` || f.from === 'guests')));
  const v = (j: Job): V => ({ vmid: j.f.find((f) => f.n === 'vmid')!.from === 'guests' ? `${kind}${id}` : id });
  return html`${backTo(to(s, 'vm', id), user(`${g.vmid} ${g.name}`), n)}${title(tp('More for this machine', '呢部機嘅其他嘢'), tp('What Proxmox only does in its shell.', 'Proxmox 淨係喺指令視窗先有。'))}<section class="t-panel">${search('sh-for')}${found([...l.map((j): Hit => ({ text: [...j.t, ...j.s, ...(j.was ?? [])].join(' '), view: () => row({ icon: j.look ? 'visibility' : 'build', title: tp(...j.t), said: true, sub: tp(...j.s), href: jobLink(s, n, j.id, v(j)), end: icon('chevron_right') }) })), { text: 'settings file text config 設定 檔案', view: () => row({ icon: 'description', title: tp('Its settings file, as text', '設定檔案（文字）'), said: true, sub: tp('For lines that have no field.', '俾冇欄位嘅行。'), href: under(s, n, 'file', `${kind}-${id}`), end: icon('chevron_right') }) }])}</section>`;
}

// ---- While it runs, and how it went ----
function running(s: string, n: string, id: string): TemplateResult {
  const w = openWork(s, n, id), list = workList(s, n); if (!w) return list.value ? note('warn', tp('That is no longer listed at the server.', '伺服器已經冇列住呢個。')) : given(s, list, () => nothing) as TemplateResult;
  const j = jobOf(w.what), on = w.code === undefined, last = w.log.trimEnd().split('\n').pop() ?? '', part = /(\d{1,3}(?:[.,]\d+)?)\s?%/.exec(last)?.[1];
  return html`${backTo(under(s, n), tp('Something else', '做其他嘢'), n)}${title(j ? tp(...j.t) : w.title, html`${user(n)}, ${new Date(w.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short', hour12: false })}`, on ? btn(tp('Stop it', '停咗佢'), () => void askFirst(s, { title: tp('Stop this?', '停咗佢？'), loses: tp('What it has done so far stays half done.', '做咗嗰半會留喺度。'), yes: tp('Stop it', '停') }).then((y) => (y ? stopWork(s, n, id) : undefined)).catch(say), { kind: 'outlined', icon: 'stop' }) : nothing)}
    ${on ? html`${panel(tp('How far it is', '做到邊'), html`${part ? html`<span class="pv-bar" role="img" aria-label=${`${part}%`}><i style=${`width:${Math.min(100, Number(part.replace(',', '.')))}%`}></i></span>` : html`<div class="pv-wait sh-thin"><i></i></div>`}<p data-user-text>${last || tp('It started.', '開始咗。')}</p>`)}${w.lost && w.lost.trim() ? note('warn', html`<strong>${tp('The line is gone for the moment', '條線暫時斷咗')}</strong><div>${tp('It goes on at the server. The app asks again by itself.', '伺服器嗰邊會繼續，個 app 會自己再問。')}</div>`) : note('plain', html`<strong>${tp('You can close the app', '你可以關咗個 app')}</strong><div>${tp('It runs on the server by itself.', '佢自己喺伺服器行。')}</div>`)}`
      : w.code === -1 ? note('warn', tp('It was stopped.', '佢俾人停咗。')) : outcome(s, n, j, { ok: w.code === 0, out: '', why: reason({ code: w.code!, out: w.log.slice(-4000), err: '' }), missing: w.code === 127 })}
    ${panel(tp('What it says', '佢講嘅嘢'), html`<pre class="t-pre sh-out" data-user-text tabindex="0">${w.log || (w.lost ? '' : tp('Nothing yet.', '未有。'))}</pre>`, iconBtn('content_copy', tp('Copy what it said', '複製佢講嘅嘢'), () => void copy(w.log, tp('The answer', '回覆'))))}`;
}

/** The page under `under` of a server. */
export function underPage(s: string, n: string, p: string[]): TemplateResult {
  const l = known(); if (!l) return ssh.error ? note('bad', user(ssh.error.message), btn(tp('Try again', '再試'), () => void fresh(), { kind: 'outlined' })) : html`<div class="pv-wait" aria-busy="true"><i></i><i></i></div>`;
  if (!l.can) return note('plain', html`<strong>${tp('Not from here', '呢度唔得')}</strong><div>${tp('A page in a browser cannot open a line of this kind by itself. It works in the app for Windows, Linux, iPhone and Android, and in the web version on a host of your own, signed in with an account there.', '瀏覽器入面嘅網頁自己開唔到呢種線。Windows、Linux、iPhone 同 Android 嘅 app 就得，或者用自己主機嘅網頁版，用嗰度嘅戶口登入。')}</div>`);
  const key = `${s} ${n} ${p.join('/')}`; if (asked.at !== key) { asked = { at: key, most: 60 }; if (!(p[0] === undefined)) { st.text = ''; } }
  if (!entryOf(s, n)) return wayIn(s, n);
  return !p[0] ? start(s, n) : p[0] === 'all' ? all(s, n) : p[0] === 'job' ? jobPage(s, n, p[1], p[2]) : p[0] === 'file' ? filePage(s, n, p[1]) : p[0] === 'run' ? running(s, n, p[1]) : p[0] === 'for' ? machine(s, n, p[1]) : area(s, n, p[0]);
}
