// Everything that is running or waiting, on every page: a bar at the foot that names each piece with its progress,
// and a panel with all of it. Work goes on while a person does something else, so it must be seen from anywhere.
import { nothing, TemplateResult } from 'lit';
import { html } from './words';
import { icon, iconBtn, plain } from './c';
import { curious, type Facts } from './curious';
import { tp } from './i18n';
import { redraw } from './load';
import { workChanged } from './work-news';
import { jobs } from './jobs';
import { bytes } from './kit/format';
import { copyPlaces, copyState, me, open as inside } from './files/state';
import { theBuild } from './build';
import { formatTime } from './ui';

export interface Work { id: string; icon: string; title: string; detail?: string; share?: number; waiting?: boolean; held?: boolean; href?: string; pause?: () => void; resume?: () => void; stop?: () => void; /** The title is the app's own wording and no name of something. */ own?: boolean; facts?: () => Facts | undefined }
type Source = () => Work[];
const sources = new Map<string, Source>();
/** A part of the app says here what it has going. It is asked on every redraw. */
export const provide = (name: string, source: Source): void => { sources.set(name, source); };
export const allWork = (): Work[] => [...sources.values()].flatMap((s) => s());
/** What a record may say about any piece of work: which kind it is and how far, never what it is about. */
export function factsOf(id: string): Facts | undefined {
  for (const [kind, s] of sources) for (const w of s()) if (w.id === id) return w.facts?.() ?? { work: kind, state: w.waiting ? 'waiting' : w.held ? 'paused' : 'running', stage: w.waiting ? 'waiting' : w.held ? 'paused' : 'working', counts: w.share === undefined ? [] : [{ name: 'progress', done: w.share * 100, total: 100, unit: 'percent' }] };
  return undefined;
}


// Everything else that takes longer than a moment. Short ones would only flicker.
const MOMENT = 700;
provide('jobs', () => jobs.all().filter((j) => !j.more?.listed && (j.state === 'queued' || (j.state === 'running' && Date.now() - j.started >= MOMENT))).map((j): Work => ({
  id: `j:${j.id}`, icon: j.more?.icon ?? 'settings', title: j.more?.name ?? j.title, waiting: j.state === 'queued', share: j.more?.share, detail: j.more?.detail, href: j.more?.href, stop: j.more?.stop,
})));
jobs.subscribe(() => { workChanged(); if (jobs.running().some((j) => !j.more?.listed && Date.now() - j.started < MOMENT)) setTimeout(workChanged, MOMENT + 20); });

let open = false;
export const meter = (w: Work): TemplateResult => html`<span class="work-meter ${w.share === undefined ? 'unsure' : ''}" role="progressbar" aria-label=${w.title} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${w.share === undefined ? nothing : Math.round(w.share * 100)} style=${w.share === undefined ? nothing : `--share:${Math.round(Math.min(1, w.share) * 100)}%`}><i style=${w.share === undefined ? '' : `width:${Math.max(2, Math.min(100, w.share * 100))}%`}></i></span>`;
export const percent = (w: Work) => (w.share === undefined ? '' : `${Math.round(w.share * 100)}%`);
const buttons = (w: Work): TemplateResult => html`${w.pause ? iconBtn('pause', `${tp('Pause', '暫停')}: ${w.title}`, w.pause) : nothing}${w.resume ? iconBtn('play_arrow', `${tp('Go on', '繼續')}: ${w.title}`, w.resume) : nothing}${w.stop ? iconBtn('stop', `${tp('Stop', '停')}: ${w.title}`, w.stop) : nothing}`;
const name = (w: Work): TemplateResult => (w.href ? html`<a href=${w.href} ?data-user-text=${!w.own}>${w.title}</a>` : html`<span ?data-user-text=${!w.own}>${w.title}</span>`);
const row = (w: Work): TemplateResult => html`<li data-key=${w.id}>${plain() ? nothing : icon(w.icon)}<div class="work-text">${name(w)}<small>${w.waiting ? tp('Waits for its turn', '等緊輪到佢') : w.detail ?? tp('Working', '做緊')}</small>${w.waiting ? nothing : meter(w)}${curious(w.id, () => factsOf(w.id))}</div><b>${percent(w)}</b>${buttons(w)}</li>`;

export function workBar(narrow: boolean): TemplateResult | typeof nothing {
  const all = allWork(), on = all.filter((w) => !w.waiting && !w.held), held = all.filter((w) => w.held), next = all.filter((w) => w.waiting);
  if (!all.length) { open = false; return nothing; }
  const words = [on.length ? tp(`${on.length} running`, `${on.length} 個做緊`) : '', next.length ? tp(`${next.length} waiting`, `${next.length} 個等緊`) : '', held.length ? tp(`${held.length} paused`, `${held.length} 個暫停咗`) : ''].filter(Boolean).join(tp(', ', '，'));
  // What is paused keeps its place here, so the way to go on with it is never lost.
  const few = [...on, ...held].slice(0, narrow ? 1 : 4);
  return html`<section class="work" aria-label=${tp('Work going on', '做緊嘅嘢')}>
    ${open ? html`<div class="work-panel"><div><h2>${tp('Running now, you can keep working', '做緊，你可以繼續做其他嘢')}</h2>${on.length ? html`<ul>${on.map(row)}</ul>` : html`<p class="muted">${tp('Nothing runs right now.', '而家冇嘢行緊。')}</p>`}</div>
      <div><h2>${tp('Next in line', '排緊隊')}</h2>${next.length ? html`<ul>${next.map(row)}</ul>` : html`<p class="muted">${tp('Nothing waits. Start the next thing whenever you like.', '冇嘢等緊，隨時可以開始下一樣。')}</p>`}${held.length ? html`<h2>${tp('Paused', '暫停咗')}</h2><ul>${held.map(row)}</ul>` : nothing}<p><a href="#/activity">${tp('Open the whole page', '打開成頁')}</a></p></div></div>` : nothing}
    <div class="work-row"><button class="work-more" aria-expanded=${String(open)} @click=${() => { open = !open; workChanged(); }}>${plain() ? nothing : icon('swap_horiz')}<span>${words}</span>${plain() ? nothing : icon(open ? 'keyboard_arrow_down' : 'keyboard_arrow_up')}</button>
      ${few.map((w) => html`<div class="work-one ${w.held ? 'held' : ''}" data-key=${w.id}>${plain() ? nothing : icon(w.icon)}<div class="work-text"><span class="work-name">${name(w)}<b>${percent(w)}</b></span>${meter(w)}</div>${buttons(w)}</div>`)}</div></section>`;
}

const build = () => { const b = theBuild(); return b ? tp(`Version ${b.version}${b.changed ? `, updated ${formatTime(Date.parse(b.changed), { seconds: true })}` : ''}`, `版本 ${b.version}${b.changed ? `，${formatTime(Date.parse(b.changed), { seconds: true })} 更新` : ''}`) : tp('Version', '版本'); };
let more: () => unknown = () => nothing;
/** Another part of the app may put one thing of its own on the line. */
export const alsoOnLine = (f: typeof more): void => { more = f; };
/** The thin line under everything: who is signed in, what goes on, and which version this is. */
export function statusLine(): TemplateResult {
  const s = me(), y = s.sync, on = copyPlaces();
  if (!inside()) return html`<footer class="status-line"><span>${tp('Locked on this device', '喺呢部機上鎖')}</span><i></i><a href="#/updates">${build()}</a></footer>`;
  return html`<footer class="status-line"><span class="on" data-user-text>${s.email}</span>
    <a href="#/places">${!on.length ? tp('Only on this device', '淨係喺呢部機') : y?.state === 'working' ? (y.total ? tp(`Sending ${y.done} of ${y.total}`, `送緊 ${y.done} / ${y.total}`) : tp('Looking for changes', '睇緊有冇改動')) : copyState() === 'trouble' ? tp('A place needs a look', '有個地方要睇下') : copyState() === 'check' ? tp('Checking your places', '睇緊啲地方') : copyState() === 'open' ? tp('Not everything is copied yet', '仲未抄晒') : tp(`Copied to ${on.length} ${on.length === 1 ? 'place' : 'places'}`, `抄咗去 ${on.length} 個地方`)}</a>
    ${s.vpn?.use && (s.vpn.up || s.vpn.down) ? html`<a href="#/vpn" data-vpn=${s.vpn.now.state}>${s.vpn.now.state === 'connected' ? tp('Through a VPN', '經 VPN') : s.vpn.now.state === 'failed' ? tp('VPN not connected', 'VPN 接唔通') : tp('Waiting for the VPN', '等緊 VPN')}</a>` : nothing}${more()}<i></i><span>${tp(`${bytes(s.here?.bytes ?? 0)} on this device`, `呢部機有 ${bytes(s.here?.bytes ?? 0)}`)}</span><a href="#/updates">${build()}</a></footer>`;
}
