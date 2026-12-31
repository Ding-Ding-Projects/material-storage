// Models on this computer, with Ollama: finding them and how each would run here, a bag that fetches several in one
// go, what is here already, a chat that is kept, programs that answer with one of them, and how the server runs.
import { nothing, TemplateResult } from 'lit';
import { zh } from '../../../cantonese';
import { html, say } from '../../../words';
import { t, tf, tp } from '../../../i18n';
import { btn, icon, iconBtn, plain, textField } from '../../../c';
import { empty, pageHeader } from '../../parts';
import { filterBy, newSearch, searchBox } from '../../../regex/search-box';
import { confirm, record } from '../../../ui';
import { askBridge } from '../../../bridge';
import { go } from '../../../router';
import { bytes as size } from '../../../kit/format';
import { hasHost } from '../api/send';
import { meter } from '../../../workbar';
import { type Computer, computerLine, fitPill } from './fit';
import { ask, coders, level, levels, library, log, makeOwn, server } from './more';
import { active, clearPull, onPulled, pausePull, pull, type Pull, pulls, watchPulls } from './pulls';
import { chat, chatWith } from './chat';

const PARTS = [['find', 'search'], ['here', 'memory'], ['chat', 'chat'], ['programs', 'terminal'], ['settings', 'tune']] as const;
interface Model { name: string; size: number; params: string }
interface Status { here?: boolean; own?: boolean; ownVersion?: string; mine?: boolean; job?: { state: string; step: string; done: number; total: number; error?: string }; running: boolean; installed: boolean; url: string; version?: string; error?: string; computer: Computer; models: Model[]; loaded: { name: string; size: number; graphics?: number; until?: string }[] }
let status: Status | null = null, failed = '', asked = false, looking = 0, draw: () => void = () => {}; const search = newSearch();

async function refresh(): Promise<void> {
  asked = true;
  try { const r = await askBridge({ op: 'ollama-status' }); if (r.ok) { status = JSON.parse(r.output); failed = ''; } else failed = r.error ?? ''; } catch (e) { failed = String(e); }
  draw();
}
onPulled(() => void refresh());
const fit = (m: { size?: number; name: string }, here = false) => fitPill(m.size ?? 0, status?.computer, { here, name: m.name });
async function remove(name: string): Promise<void> { if (await confirm(tf('models.remove.title', { name }), t('models.remove.body'), t('api.delete')) && await ask({ op: 'ollama-delete', name })) { record('models', `removed ${name}`); await refresh(); } }

// ---- Ollama itself ----
async function fetchIt(): Promise<void> {
  const p = await ask<{ version: string; size: number }>({ op: 'ollama-get-plan' });
  if (!p || !(await confirm(tp(`Fetch Ollama ${p.version}?`, `下載 Ollama ${p.version}？`), tp(`It is ${size(p.size)}, from the Ollama project on GitHub. It is checked and kept in this app’s own folder, and runs only while this app is open.`, `有 ${size(p.size)}，喺 GitHub 嘅 Ollama 項目攞。會核對過先放入呢個程式自己嘅資料夾，淨係程式開住先行。`)))) return;
  if (await ask({ op: 'ollama-get' })) await refresh();
}
function fetching(s: Status): TemplateResult | typeof nothing {
  const j = s.job; clearTimeout(looking); if (!j || j.state === 'done' || j.state === 'stopped') return nothing;
  if (j.state === 'failed') return html`<p role="alert">${zh(j.error)}</p>`;
  if (location.hash.startsWith('#/tools/models')) looking = window.setTimeout(() => void refresh(), 1000);
  const words: Record<string, string> = { Starting: tp('Starting', '開始緊'), Downloading: tp('Downloading', '下載緊'), Unpacking: tp('Unpacking', '解壓緊'), 'Starting it': tp('Starting it', '開緊') };
  return html`<p role="status">${words[j.step] ?? j.step}${j.total ? ` ${size(j.done)} / ${size(j.total)}` : ''}</p>${meter({ id: 'ollama', icon: '', title: 'Ollama', share: j.total ? j.done / j.total : undefined })}<div>${btn(t('models.stop'), () => void ask({ op: 'ollama-get-stop' }).then(refresh), { kind: 'text', icon: 'stop' })}</div>`;
}
function itself(s: Status): TemplateResult {
  const kind = s.running ? 'running' : s.installed ? 'stopped' : 'missing';
  return html`<section class="card model-state" data-state=${kind}><h2>${icon(s.running ? 'check_circle' : 'error')} ${t(`models.${kind}`)}</h2><p class="muted">${s.running ? tf('models.version', { version: s.version ?? '', url: s.url }) : t(`models.${kind}.how`)}</p>
    ${fetching(s)}<div class="row wrap">${!s.running && !s.installed && s.here && s.job?.state !== 'running' ? btn(tp('Fetch Ollama', '下載 Ollama'), () => void fetchIt(), { icon: 'download' }) : nothing}
    ${!s.running && s.installed && s.here ? btn(tp('Start Ollama', '開 Ollama'), () => void ask({ op: 'ollama-start' }).then(refresh), { icon: 'play_arrow' }) : nothing}
    ${s.mine ? html`${btn(tp('Restart', '重開'), () => void ask({ op: 'ollama-restart' }).then(refresh), { kind: 'tonal', icon: 'refresh' })}${btn(tp('Stop Ollama', '停 Ollama'), () => void ask({ op: 'ollama-stop' }).then(refresh), { kind: 'tonal', icon: 'stop' })}` : nothing}
    ${s.own ? btn(tp('Remove this copy', '移除呢份'), () => void confirm(tp('Remove Ollama from this app?', '喺呢個程式移除 Ollama？'), tp('The program goes. The models you downloaded stay where Ollama keeps them.', '程式會冇咗，下載咗嘅模型仲喺 Ollama 放嗰度。')).then((y) => { if (y) void ask({ op: 'ollama-remove' }).then(refresh); }), { kind: 'text', icon: 'delete' }) : nothing}
    ${btn(t('models.again'), () => void refresh(), { kind: 'text', icon: 'refresh' })}</div></section>`;
}
/** The word at the end of the row of parts, on every part. */
const badge = (s: Status) => html`<button class="o-badge" data-state=${s.running ? 'running' : 'off'} @click=${() => go('tools', 'models', 'here')}>${plain() ? nothing : icon(s.running ? 'check_circle' : 'error')}${s.running ? tp(`Ollama ${s.version ?? ''} is running`, `Ollama ${s.version ?? ''} 行緊`) : s.installed ? tp('Ollama is not running', 'Ollama 冇開') : tp('Ollama is not here yet', '仲未有 Ollama')}</button>`;

// ---- The bag ----
interface Pick { name: string; size?: number; error?: string }
let bag: Pick[] = [], wanted = '';
async function add(name: string, known?: number): Promise<void> {
  if (!name) return; if (bag.some((p) => p.name === name)) { bag = bag.filter((p) => p.name !== name); draw(); return; } if (pulls().some((p) => p.name === name && active(p))) return;
  const p: Pick = { name, size: known }; bag = [...bag, p]; draw(); if (known) return;
  const r = await askBridge({ op: 'ollama-size', name }).catch((e) => ({ ok: false, output: '', error: String(e) })); if (r.ok) p.size = JSON.parse(r.output).size; else p.error = r.error; draw();
}
const underWay = (d: Pull) => html`<li><div class="row"><strong data-user-text>${d.name}</strong><small>${d.total ? `${size(d.done)} / ${size(d.total)}` : t(`models.state.${d.state}`)}</small></div>${active(d) || d.state === 'stopped' ? meter({ id: d.name, icon: '', title: d.name, share: d.total ? d.done / d.total : d.state === 'waiting' ? 0 : undefined }) : nothing}
  <div class="row"><small class=${d.state === 'failed' ? 'bad' : ''} role=${d.state === 'failed' ? 'alert' : nothing}>${d.state === 'failed' ? zh(d.error) : t(`models.state.${d.state}`)}</small>${active(d) ? iconBtn('pause', tp(`Pause ${d.name}`, `暫停 ${d.name}`), () => void pausePull(d.name)) : html`<span>${d.state === 'done' ? nothing : iconBtn('play_arrow', tp(`Go on with ${d.name}`, `繼續 ${d.name}`), () => void pull(d.name))}${iconBtn('close', t('models.dismiss'), () => void clearPull(d.name))}</span>`}</div></li>`;
function theBag(s: Status): TemplateResult {
  const total = bag.reduce((n, p) => n + (p.size ?? 0), 0), disk = s.computer.disk, unknown = bag.some((p) => !p.size), full = disk !== undefined && total > disk, going = pulls();
  const start = async () => { for (const p of bag) if (await ask({ op: 'ollama-pull', name: p.name })) record('models', `download ${p.name}`); bag = []; await watchPulls(); draw(); };
  return html`<aside class="card o-bag" aria-label=${tp('Your bag', '你個袋')}><h2>${plain() ? nothing : icon('shopping_bag')}${tp('Your bag', '你個袋')}</h2>
    ${bag.length ? html`<ul>${bag.map((p) => html`<li><div class="row"><strong data-user-text>${p.name}</strong>${iconBtn('close', tp(`Take ${p.name} out`, `拎走 ${p.name}`), () => void add(p.name))}</div><div class="row"><small>${p.size ? size(p.size) : p.error ? html`<span role="alert">${zh(p.error)}</span>` : tp('Asking', '問緊')}</small>${fit(p)}</div></li>`)}</ul>
      <p class=${full ? 'bad' : ''} role=${full ? 'alert' : nothing}><strong>${total ? size(total) : tp('Unknown size', '未知大細')}</strong> ${tp(`together${unknown && total ? ', and some of unknown size' : ''}.${disk === undefined ? '' : ` ${size(disk)} is free.`}`, `一共${unknown && total ? '，有啲未知大細' : ''}。${disk === undefined ? '' : `仲有 ${size(disk)} 位。`}`)}</p>
      ${btn(bag.length > 1 ? tp('Fetch them all', '全部下載') : tp('Fetch it', '下載'), () => void start(), { icon: 'download', disabled: !s.running || full, why: !s.running ? t(s.installed ? 'models.stopped' : 'models.missing') : tp('There is not enough room on the disk.', '磁碟唔夠位。') })}` : going.length ? nothing : html`<p class="muted">${tp('Put models in with +. They are fetched one after the other, and go on where they stopped.', '撳 + 放模型入嚟。會逐個下載，停咗都可以接住落。')}</p>`}
    ${going.length ? html`<h3>${tp('On their way', '嚟緊')}</h3><ul>${going.map(underWay)}</ul>` : nothing}
    <p class="muted">${tp('Free. The models come from Ollama’s own library, and each has its own licence there.', '免費。模型喺 Ollama 自己嘅 library 攞，每個都有自己嘅授權條款。')}</p></aside>`;
}
function finding(s: Status): TemplateResult {
  const put = () => { const n = wanted.split(/[\s,]+/).filter(Boolean); wanted = ''; const i = document.querySelector<HTMLInputElement>('#model-name'); if (i) i.value = ''; n.forEach((x) => { if (!bag.some((p) => p.name === x)) void add(x); }); };
  return html`<div class="o-find"><div class="t-col">${s.running ? nothing : itself(s)}<p class="o-computer">${plain() ? nothing : icon('memory')}<span>${computerLine(s.computer)}</span></p>${library(s.models, s.computer, (n, z) => void add(n, z), (n) => bag.some((p) => p.name === n))}
    <section class="card"><h2>${icon('edit')}${tp('By name', '打名攞')}</h2><form class="api-add" @submit=${(e: Event) => { e.preventDefault(); put(); }}>${textField(t('models.get.name'), wanted, (v) => { wanted = v; }, { id: 'model-name', supporting: tp('Such as name:tag, or hf.co/owner/name:Q4_K_M for one of Hugging Face. Several with spaces between them.', '例如 name:tag，Hugging Face 嘅就 hf.co/owner/name:Q4_K_M。幾個就用空格隔開。') })}${btn(tp('Put in the bag', '放入袋'), put, { icon: 'add', kind: 'tonal' })}</form></section></div>${theBag(s)}</div>`;
}

// ---- What is here ----
const until = (x: Status['loaded'][number]) => { const m = x.until ? Math.round((new Date(x.until).getTime() - Date.now()) / 60_000) : NaN; return !Number.isFinite(m) ? '' : m > 100_000 ? tp('stays awake', '一直留喺度') : tp(`sleeps in ${Math.max(1, m)} minutes`, `${Math.max(1, m)} 分鐘後瞓`); };
async function updateAll(s: Status): Promise<void> { for (const m of s.models) await ask({ op: 'ollama-pull', name: m.name }); await watchPulls(); go('tools', 'models', 'find'); }
function here(s: Status): TemplateResult {
  const awake = new Set(s.loaded.map((x) => x.name)), mem = html`<p class="muted">${tf('models.memory', { free: size(s.computer.free), total: size(s.computer.memory), threads: s.computer.threads })}</p>`;
  return html`<div class="o-board two"><div class="t-col">${itself(s)}
    ${s.running ? html`<section class="card"><h2>${icon('deployed_code')}${t('models.here')}</h2>${s.models.length ? html`${s.models.length > 6 ? searchBox({ label: t('models.pick'), state: search, onChange: draw, id: 'ollama-search' }) : nothing}<ul class="model-list">${filterBy(search, s.models, (x) => x.name, draw).items.map((x) => html`<li><span class="model-name" data-user-text><strong>${x.name}</strong> <small>${x.params}</small></span><span class="o-size">${size(x.size)}</span>${awake.has(x.name) ? html`<span class="status-pill ok">${tp('Loaded', '載入咗')}</span>` : fit(x, true)}<span class="row">${iconBtn('chat', tf('models.chat', { name: x.name }), () => { chatWith(x.name); go('tools', 'models', 'chat'); })}${iconBtn('delete', tf('models.remove', { name: x.name }), () => void remove(x.name))}</span></li>`)}</ul>` : empty(t('models.none'), 'download', btn(t('models.tab.find'), () => go('tools', 'models', 'find'), { kind: 'tonal' }))}
      ${s.models.length ? html`<div class="row wrap">${btn(tp('Update all', '全部更新'), () => void updateAll(s), { kind: 'tonal', icon: 'refresh' })}</div>` : nothing}</section>` : nothing}</div>
    <div class="t-col"><section class="card"><h2>${icon('memory')}${s.running ? t('models.loaded') : t('models.computer')}</h2>${s.running ? (s.loaded.length ? html`<ul class="plain-list">${s.loaded.map((x) => html`<li><span data-user-text>${x.name}</span><span>${size(x.size)}<small class="muted">${x.graphics ? tp(`, ${Math.round((x.graphics / x.size) * 100)}% on the graphics card`, `，${Math.round((x.graphics / x.size) * 100)}% 喺顯示卡`) : ''}${until(x) ? `, ${until(x)}` : ''}</small></span>${btn(t('models.free'), () => void ask({ op: 'ollama-unload', name: x.name }).then(refresh), { kind: 'text' })}</li>`)}</ul>` : html`<p class="muted">${t('models.loaded.none')}</p>`) : nothing}${mem}</section>${s.running ? makeOwn(s.models, () => void refresh()) : nothing}</div></div>`;
}

export function view(params: string[], redraw: () => void): TemplateResult {
  draw = redraw; const part = PARTS.find((s) => s[0] === params[0])?.[0] ?? 'find';
  const head = html`${pageHeader(t('models.title'), t('models.subtitle'), part === 'here' || part === 'settings' ? levels() : undefined)}<div class="o-parts"><nav class="sub-tabs" aria-label=${t('models.sections')}>${PARTS.map(([id, ic]) => html`<a href="#/tools/models/${id}" class=${part === id ? 'active' : ''} aria-current=${part === id ? 'page' : 'false'}>${icon(ic)}${t(`models.tab.${id}`)}</a>`)}</nav>${status ? badge(status) : nothing}</div>`;
  if (!asked) void refresh().then(() => void watchPulls());
  if (!hasHost() && !status) return html`${head}<section class="card">${empty(failed ? say(failed) : t('api.needHost'), 'lan')}</section>`;
  if (!status) return html`${head}<section class="card">${failed ? html`<p role="alert">${failed}</p>${btn(t('models.again'), () => void refresh(), { kind: 'tonal' })}` : html`<p aria-busy="true">${t('loading')}…</p>`}</section>`;
  return html`${head}${part === 'find' ? finding(status) : part === 'here' ? here(status) : part === 'chat' ? chat(status, redraw) : part === 'programs' ? coders(status) : html`<div class="o-board two"><div class="t-col">${server(status, () => void refresh())}</div><div class="t-col">${itself(status)}${level() === 'new' ? nothing : log(!!status.mine)}</div></div>`}`;
}
