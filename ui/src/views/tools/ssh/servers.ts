// Every computer a person reaches over SSH: the list, adding one in a single field, and all that can be set for it.
import { onGone } from '../gone';
import { nothing, TemplateResult } from 'lit';
// @ts-expect-error The shared engine is plain JavaScript.
import { whereOf } from '../../../../../core/src/ssh/ops.js';
import { html } from '../../../words';
import { btn, icon, iconBtn, select, textField, toggle } from '../../../c';
import { redraw } from '../../../load';
import { tp } from '../../../i18n';
import { filterBy, newSearch, searchBox } from '../../../regex/search-box';
import { note, panel } from '../parts';
import { more, row, rows, say, tag, title, user } from '../proxmox/frame';
import { yesNo } from './shared';
import { All, fresh, Host, hostOf, ready, tell } from './client';
import { openTerminal, sessions } from './term';
import { doorRow } from './doors';

const where = whereOf as (t: string) => { user: string; host: string; port: number };
const st = newSearch(), G = '#/tools/ssh';
export const go = (...p: string[]): void => { location.hash = [G, ...p.map(encodeURIComponent)].join('/'); };
const fits = (t: string): boolean => { try { where(t); return /[@.:]/.test(t); } catch { return false; } };
export const about = (h: Host, all?: All): string => `${h.user}@${h.host}${h.port === 22 ? '' : `:${h.port}`}${h.jump ? tp(`, through ${all?.hosts.find((x) => x.id === h.jump)?.name ?? '?'}`, `，經 ${all?.hosts.find((x) => x.id === h.jump)?.name ?? '?'}`) : ''}`;
async function away(h: Host): Promise<void> { if (!(await yesNo(tp(`Take ${h.name} off the list?`, `將 ${h.name} 由清單攞走？`), tp('Nothing changes on the server. Its doors go from the list too.', '伺服器唔會變。佢啲門都會由清單攞走。'), tp('Take it off', '攞走')))) return; await tell('remove', { id: h.id }).then(fresh, say); }
function hostRow(h: Host, all: All, grouped: boolean): TemplateResult {
  const up = all.up.find((u) => u.host === h.id), menu = () => [{ label: tp('New terminal', '新終端機'), icon: 'terminal', run: () => void openTerminal(h) }, { label: tp('Files', '檔案'), icon: 'folder', run: () => go('files', h.id) }, { label: tp('New door', '新門'), icon: 'swap_horiz', run: () => go('doors', 'new', h.id) }, { label: tp('Change', '改'), icon: 'edit', run: () => go('edit', h.id) }, !!up && { label: tp('Disconnect', '斷開'), icon: 'link_off', run: () => void tell('leave', { host: h.id }) }, h.secret && { label: tp('Forget its password', '唔好記住密碼'), icon: 'key_off', run: () => void tell('save', { host: { id: h.id, host: h.host, name: h.name, port: h.port, password: null } }).then(fresh, say) }, { label: tp('Take off the list', '由清單攞走'), icon: 'delete', run: () => void away(h) }];
  return row({ lamp: up ? 'running' : '', title: h.name, sub: html`<span data-user-text>${about(h, all)}</span>${up?.delay ? `, ${Math.round(up.delay)} ms` : ''}`, end: html`${h.group && !grouped ? tag(h.group) : nothing}${iconBtn('folder', tp(`Files of ${h.name}`, `${h.name} 嘅檔案`), () => go('files', h.id))}${btn(tp('Open', '打開'), () => void openTerminal(h), { kind: 'tonal', icon: 'terminal' })}${more(h.name, menu())}`, menu });
}
export function servers(all: All): TemplateResult {
  const g = filterBy(st, all.hosts, (h) => `${h.name} ${h.user} ${h.host} ${h.group ?? ''} ${h.note ?? ''}`, redraw), typed = st.text.trim(), direct = !!typed && !st.regex && fits(typed) && !all.hosts.some((h) => h.name === typed), open = sessions(), groups = [...new Set(g.items.map((h) => h.group ?? ''))].sort((a, b) => (a && b ? a.localeCompare(b) : a ? -1 : 1));
  return html`${title('SSH', tp('Terminals, files and doors on computers of yours.', '你啲電腦嘅終端機、檔案同門。'), html`${btn(tp('Add a server', '加伺服器'), () => go('add'), { icon: 'add', id: 'ssh-add' })}`)}
    ${searchBox({ label: tp('Search servers, or type pat@192.168.1.20', '搵伺服器，或者打 pat@192.168.1.20'), state: st, onChange: redraw, id: 'ssh-find-server' })}
    ${direct ? html`<div class="row">${btn(tp(`Go to ${typed}`, `去 ${typed}`), () => { const w = where(typed); void openTerminal({ id: '', name: w.host, host: w.host, port: w.port, user: w.user || 'root', added: 0, agent: true }); }, { kind: 'tonal', icon: 'terminal', id: 'ssh-direct' })}</div>` : nothing}
    <div class="pv-two wide-left">${panel(tp('Servers', '伺服器'), all.hosts.length ? html`${groups.length > 1 ? groups.map((x) => html`<h3 class="ssh-group" ?data-user-text=${!!x}>${x || tp('Others', '其他')}</h3>${rows(g.items.filter((h) => (h.group ?? '') === x).map((h) => hostRow(h, all, true)), '')}`) : rows(g.items.map((h) => hostRow(h, all, false)), g.error ?? tp('Nothing fits. Try fewer letters.', '冇啱嘅，打少啲字試下。'))}` : html`<p class="muted">${tp('No server yet. Add one, or bring along what another program knows.', '未有伺服器。加一部，或者將其他程式識得嘅搬過嚟。')}</p>`)}
    <div class="pv-col">${open.length || all.doors.some((d) => d.state === 'open') ? panel(tp('Open now', '而家開住'), rows([...open.map((s) => row({ lamp: s.at === 'on' ? 'running' : s.at === 'ended' ? '' : 'paused', title: s.host.name, sub: s.name || tp('Terminal', '終端機'), href: `${G}/terminal`, end: icon('chevron_right') })), ...all.doors.filter((d) => d.state === 'open').map((d) => doorRow(d, all))], '')) : nothing}
      ${panel(tp('Bring yours along', '將你有嘅搬過嚟'), html`<p class="muted">${tp('Servers, keys and known fingerprints of a program you use already.', '你而家用緊嗰個程式嘅伺服器、鎖匙同指紋。')}</p><div>${btn(tp('Take them over', '搬過嚟'), () => go('bring'), { kind: 'outlined', icon: 'download' })}</div>`)}</div></div>`;
}

// ---- Adding and changing ----
type Form = { at: string; where: string; password: string; keep: boolean; busy: boolean; error: string; more: boolean; h: Partial<Host> & { envs?: string; tmux?: boolean; way?: '' | 'socks' | 'http'; via?: string; viaWord?: string } };
let f: Form | undefined; const TMUX = 'tmux new-session -A -s material-storage || exec "$SHELL" -l';
export const forgetForm = (): void => { f = undefined; };
onGone(forgetForm);
export function form(all: All, id?: string): TemplateResult {
  const was = id ? hostOf(id) : undefined; if (id && !was) return note('warn', tp('That server is not on your list.', '嗰部伺服器唔喺你清單。'));
  if (f?.at !== (id ?? 'new')) f = { at: id ?? 'new', where: was ? `${was.user ? `${was.user}@` : ''}${was.host.includes(':') ? `[${was.host}]` : was.host}${was.port === 22 ? '' : `:${was.port}`}` : '', password: '', keep: false, busy: false, error: '', more: !!was, h: was ? { ...was, envs: (was.env ?? []).map((e) => (e as unknown as string[]).join('=')).join('\n'), tmux: was.start === TMUX, way: was.proxy?.kind ?? '', via: was.proxy ? `${was.proxy.user ? `${was.proxy.user}@` : ''}${was.proxy.host}:${was.proxy.port}` : '' } : { again: true } };
  const o = f, h = o.h, set = (x: Partial<Form['h']>) => { Object.assign(h, x); redraw(); }, own = h.keys?.[0] ?? '';
  const save = async (): Promise<void> => {
    if (o.busy) return; let w; try { w = where(o.where); } catch (e) { o.error = (e as Error).message; redraw(); return; } o.busy = true; o.error = ''; redraw(); const job = `add ${Date.now()}`; let made = '', hid = '';
    try {
      let proxy: Host['proxy']; if (h.way && !h.jump) { const p = where(h.via ?? ''); proxy = { kind: h.way, host: p.host, port: /:\d+\s*$/.test(h.via ?? '') ? p.port : h.way === 'http' ? 8080 : 1080, user: p.user || undefined }; }
      const env = (h.envs ?? '').split('\n').map((x) => /^\s*([A-Za-z_]\w*)=(.*)$/.exec(x)).filter((m): m is RegExpExecArray => !!m).map((m) => [m[1], m[2]]);
      ({ id: hid } = await tell<{ id: string }>('save', { host: { ...(was ? { id: was.id } : {}), ...w, user: w.user || was?.user || 'root', name: h.name?.trim() || w.host, group: h.group?.trim() || undefined, note: h.note, keys: h.keys ?? [], agent: !!h.agent, forwardAgent: h.forwardAgent || undefined, jump: h.jump || undefined, old: h.old || undefined, keepalive: h.keepalive || undefined, start: h.tmux ? TMUX : h.start || undefined, again: h.again, record: h.record || undefined, x11: h.x11 || undefined, proxy, ...(!proxy ? { proxyPassword: null } : h.viaWord ? { proxyPassword: h.viaWord } : {}), env, ...(o.keep && o.password ? { password: o.password } : {}) } }));
      if (o.password && !o.keep) { ready.set(job, o.password); await tell('join', { host: hid, job }); let k = own; if (!k) { k = made = (await tell<{ id: string }>('key.make', { name: h.name?.trim() || w.host, type: 'ed25519' })).id; } await tell('key.give', { id: k, host: hid, job }); await tell('leave', { host: hid }); }
      await fresh(); f = undefined; if (was) go(); else { const now = hostOf(hid); if (now) openTerminal(now); }
    } catch (e) { o.error = (e as Error).message; if (made) await tell('key.remove', { id: made }).catch(() => {}); if (!was && hid) await tell('remove', { id: hid }).catch(() => {}); await fresh(); } finally { ready.delete(job); o.busy = false; redraw(); }
  };
  return html`<a class="t-back" href=${G}>${icon('arrow_back')}${tp('All servers', '所有伺服器')}</a>${title(was ? user(was.name) : tp('Add a server', '加伺服器'), was ? tp('How the app reaches it.', '個 app 點搵佢。') : tp('Type it the way you would say it.', '點講就點打。'))}
    <div class="pv-two wide-left"><form class="t-panel" @submit=${(e: Event) => { e.preventDefault(); void save(); }}><div class="pv-form">${textField(tp('Address', '地址'), o.where, (x) => { o.where = x; redraw(); }, { id: 'ssh-where', placeholder: 'pat@garden.example.com', supporting: tp('Name or number. Add :2222 for another port.', '名或者號碼。其他埠就加 :2222。') })}${textField(was ? tp('Password, to put a key there', '密碼，用嚟擺鎖匙上去') : tp('Password', '密碼'), o.password, (x) => { o.password = x; redraw(); }, { type: 'password', id: 'ssh-word', supporting: o.keep ? tp('Kept, locked with your files', '記住，同你啲檔案一齊鎖住') : tp('Used once to put a key there, then forgotten', '用一次擺鎖匙上去，之後唔記得') })}</div>
      ${toggle(tp('Keep the password instead', '改為記住密碼'), o.keep, (x) => { o.keep = x; redraw(); }, tp('For servers that take no keys', '俾唔收鎖匙嘅伺服器'))}
      <details class="pv-more" ?open=${o.more} @toggle=${(e: Event) => { o.more = (e.target as HTMLDetailsElement).open; }}><summary>${tp('More', '更多')}</summary><div class="pv-form">${textField(tp('Its name here', '喺度嘅名'), h.name ?? '', (x) => { h.name = x; })}${textField(tp('Group', '組'), h.group ?? '', (x) => { h.group = x; }, { placeholder: tp('Home', '屋企') })}
        ${select(tp('Through another server', '經另一部伺服器'), h.jump ?? '', [['', tp('Directly', '直接')], ...all.hosts.filter((x) => x.id !== was?.id).map((x): [string, string] => [x.id, x.name])], (x) => set({ jump: x || undefined }))}
        ${h.jump ? nothing : html`${select(tp('Through a proxy', '經代理'), h.way ?? '', [['', tp('No', '唔使')], ['socks', 'SOCKS 5'], ['http', 'HTTP']], (x) => set({ way: x as '' }))}${h.way ? html`${textField(tp('Address of the proxy', '代理嘅地址'), h.via ?? '', (x) => { h.via = x; }, { id: 'ssh-proxy', placeholder: h.way === 'http' ? 'proxy.example.com:8080' : 'proxy.example.com:1080', supporting: tp('With a name in front if it wants one, like pat@', '佢要名就擺喺前面，例如 pat@') })}${textField(tp('Its password', '佢嘅密碼'), h.viaWord ?? '', (x) => { h.viaWord = x; }, { type: 'password', supporting: h.proxySecret ? tp('One is kept. Type only to change it.', '有記住一個，想改先打。') : tp('Only if it wants one', '佢要先填') })}` : nothing}`}
        ${select(tp('Key', '鎖匙'), own, [['', o.password && !o.keep ? tp('Make one for me', '幫我整一條') : tp('None', '冇')], ...all.keys.map((k): [string, string] => [k.id, k.name])], (x) => set({ keys: x ? [x, ...(h.keys ?? []).slice(1).filter((y) => y !== x)] : [] }))}
        ${textField(tp('Run this after signing in', '登入後行呢句'), h.tmux ? '' : h.start ?? '', (x) => { h.start = x; h.tmux = false; }, { placeholder: 'cd /srv && exec bash' })}${textField(tp('Ask whether it is still there, every … seconds', '每幾多秒問下仲喺唔喺度'), String(h.keepalive ?? ''), (x) => { h.keepalive = Number(x) || undefined; }, { type: 'number', placeholder: '20' })}</div>
        ${toggle(tp('Connect again by itself', '自己再連'), h.again !== false, (x) => set({ again: x }), tp('When the line was cut', '斷線嗰陣'))}${toggle(tp('Keep going at the server', '喺伺服器繼續行'), !!h.tmux, (x) => set({ tmux: x }), tp('What runs there goes on when the line is cut or the app is closed. Needs tmux there.', '斷線或者閂 app 都會繼續行。嗰邊要有 tmux。'))}
        ${toggle(tp('Record what it says', '錄低佢講嘅嘢'), !!h.record, (x) => set({ record: x }), tp('Each terminal is kept as a text among your locked files. Passwords you type are not shown there, but what the server prints is.', '每個終端機會變一個文字檔，同你啲檔案一齊鎖住。你打嘅密碼唔會見到，但伺服器寫嘅嘢會。'))}
        ${all.agentHere ? toggle(tp('Use the keys of this computer’s SSH agent', '用呢部電腦 SSH agent 嘅鎖匙'), !!h.agent, (x) => set({ agent: x }), tp('They stay there', '佢哋留喺嗰度')) : nothing}
        ${all.windowsHere ? toggle(tp('Show windows of its programs', '顯示佢啲程式嘅視窗'), !!h.x11, (x) => set({ x11: x }), tp('Programs with windows that you start there open on this screen. Needs an X server here. Such a program could also see what you type in other windows of that X server.', '喺嗰邊開有視窗嘅程式，會喺呢度顯示。呢度要有 X server。嗰個程式可能亦睇到你喺同一個 X server 其他視窗打嘅字。')) : nothing}
        ${toggle(tp('It may use my keys', '佢可以用我啲鎖匙'), !!h.forwardAgent, (x) => set({ forwardAgent: x ? 'ask' : undefined }), tp('To go on from there to others. Each use is asked.', '由嗰度再去其他伺服器。每次都會問。'))}${h.forwardAgent ? toggle(tp('Without asking each time', '唔使次次問'), h.forwardAgent === true, (x) => set({ forwardAgent: x ? true : 'ask' }), tp('Whoever runs that server could then use your keys while you are connected.', '你連住嗰陣，管嗰部伺服器嘅人就可以用你啲鎖匙。')) : nothing}
        ${toggle(tp('Old ways of locking', '舊式加密'), !!h.old, (x) => set({ old: x }), tp('For a very old device. Less safe.', '俾好舊嘅裝置，冇咁安全。'))}${textField(tp('Settings it gets', '俾佢嘅設定'), h.envs ?? '', (x) => { h.envs = x; }, { multiline: true, rows: 2, placeholder: 'LANG=en_US.UTF-8' })}${textField(tp('Notes', '筆記'), h.note ?? '', (x) => { h.note = x; }, { multiline: true, rows: 2 })}</details>
      ${o.error ? note('bad', html`<span data-user-text>${o.error}</span>`) : nothing}<div class="row end">${btn(tp('Cancel', '取消'), () => { f = undefined; go(); }, { kind: 'text' })}${btn(o.busy ? tp('Working', '做緊') : was ? tp('Save', '儲存') : tp('Go on', '繼續'), () => void save(), { id: 'ssh-save', disabled: o.busy || !o.where.trim() })}</div></form>
    ${note('plain', tp('You see its fingerprint before anything secret is sent. The app knows it from then on, and stops when it changes.', '送出任何秘密之前你會見到佢嘅指紋。之後個 app 識得佢，變咗就會停。'))}</div>`;
}
