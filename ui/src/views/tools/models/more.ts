// The rest of the Ollama page: a model of your own, how the server runs, its log, the names in
// its library, and coding agents that answer with a model on this computer.
import { nothing, TemplateResult } from 'lit';
import { html } from '../../../words';
import { tp } from '../../../i18n';
import { btn, icon, iconBtn, progress, select, slider, textField, toggle } from '../../../c';
import { askBridge } from '../../../bridge';
import { load, redraw, refresh as again } from '../../../load';
import { confirm, copy, record, toast } from '../../../ui';
import { pathField } from '../../../pathfield';
import { filterBy, newSearch, searchBox } from '../../../regex/search-box';
import { provide } from '../../../workbar';
import { cantonese, zh } from '../../../cantonese';
import { bytes } from '../../../kit/format';
import { computerLine, type Computer, fitPill, verdict } from './fit';

export async function ask<T>(op: { op: `ollama-${string}`; [k: string]: unknown }, loud = true): Promise<T | undefined> {
  try {
    const r = await askBridge(op);
    if (r.ok) return JSON.parse(r.output) as T;
    if (loud) toast(r.error ?? '', { tone: 'error' });
  } catch (e) { if (loud) toast(e instanceof Error ? e.message : String(e), { tone: 'error' }); }
  return undefined;
}

// How much of the page is shown.
export type Level = 'new' | 'usual' | 'expert';
const LEVEL = 'material-storage.ollama-level.v1';
export const level = (): Level => { const v = localStorage.getItem(LEVEL); return v === 'new' || v === 'expert' ? v : 'usual'; };
export const levels = (): TemplateResult => html`<div class="h-kinds slim" role="group" aria-label=${tp('How much to show', '顯示幾多')}>${([['new', tp('New to this', '啱啱開始')], ['usual', tp('Comfortable', '用開')], ['expert', tp('Expert', '高手')]] as const).map(([k, l]) => html`<button class=${level() === k ? 'on' : ''} aria-pressed=${String(level() === k)} @click=${() => { localStorage.setItem(LEVEL, k); redraw(); }}>${l}</button>`)}</div>`;

// A model of your own.
interface Own { name: string; from: string; file: string; system: string; temperature: number; context: number; repeat: number; stop: string; adapter: string }
interface Making { name: string; state: 'running' | 'done' | 'failed' | 'stopped'; step: string; done: number; total: number; error: string }
const OWN = 'material-storage.ollama-own.v1';
const usual: Own = { name: '', from: '', file: '', system: '', temperature: 0.8, context: 4096, repeat: 1.1, stop: '', adapter: '' };
let own: Own = (() => { try { return { ...usual, ...JSON.parse(localStorage.getItem(OWN) ?? '{}') }; } catch { return usual; } })();
const set = (x: Partial<Own>) => { own = { ...own, ...x }; localStorage.setItem(OWN, JSON.stringify(own)); redraw(); };
let making: Making | null = null, watching: ReturnType<typeof setTimeout> | undefined, showFile = false, fromFile = false, then: () => void = () => {};
const quote = (s: string) => (s.includes('\n') || s.includes('"') ? `"""${s}"""` : `"${s}"`);
const stops = (o: Own) => o.stop.split('\n').map((x) => x.trim()).filter(Boolean);
/** The same recipe as the file Ollama's own command reads. */
export function modelfile(o: Own): string {
  return [`FROM ${o.file || o.from || 'name:tag'}`, o.adapter ? `ADAPTER ${o.adapter}` : '', `PARAMETER temperature ${o.temperature}`, `PARAMETER num_ctx ${o.context}`, `PARAMETER repeat_penalty ${o.repeat}`, ...stops(o).map((s) => `PARAMETER stop ${quote(s)}`), o.system.trim() ? `SYSTEM ${quote(o.system.trim())}` : ''].filter(Boolean).join('\n');
}
async function watch(): Promise<void> {
  clearTimeout(watching);
  const before = making?.state; making = (await ask<Making | null>({ op: 'ollama-making' }, false)) ?? null;
  if (making?.state === 'running') watching = setTimeout(() => void watch(), 700);
  else if (before === 'running' && making) { if (making.state === 'done') { toast(tp(`${making.name} is ready.`, `${making.name} 整好咗。`)); record('models', `made ${making.name}`); then(); } else if (making.error) toast(making.error, { tone: 'error' }); }
  redraw();
}
provide('ollama-make', () => (making?.state === 'running' ? [{ id: 'ollama-make', icon: 'edit', title: making.name, detail: stepName(making.step), share: making.total ? making.done / making.total : undefined, href: '#/tools/models', stop: () => void ask({ op: 'ollama-make-stop' }).then(watch) }] : []));
const stepName = (s: string) => ({ Starting: tp('Starting', '開始緊'), 'Reading the file': tp('Reading the file', '讀緊個檔'), 'Copying the file': tp('Copying the file', '抄緊個檔'), success: tp('Done', '搞掂') })[s] ?? s;
const CONTEXTS = [2048, 4096, 8192, 16384, 32768, 65536, 131072];

export function makeOwn(models: { name: string }[], done: () => void): TemplateResult {
  then = done;
  if (!fromFile && !own.from && models.length) own = { ...own, from: models[0].name };
  const busy = making?.state === 'running', name = own.name.trim(), here = models.some((m) => m.name === name || m.name === `${name}:latest`);
  const why = busy ? tp('A model is being made.', '整緊一個模型。') : !name ? tp('Give it a name.', '改返個名。') : !/^[a-z0-9][a-z0-9._-]*(\/[a-z0-9][a-z0-9._-]*)?(:[a-z0-9._-]+)?$/i.test(name) ? tp('A name has letters, digits, dots, dashes and one colon.', '個名用字母、數字、點、減號，同一個冒號。') : !(fromFile ? own.file : own.from) ? tp('Choose what it is made from.', '揀由邊個整出嚟。') : '';
  const start = async () => {
    if (here && !(await confirm(tp(`Replace ${name}?`, `取代 ${name}？`), tp('A model with that name is here already. The new one takes its place.', '已經有個同名模型，新嗰個會取代佢。')))) return;
    const r = await ask({ op: 'ollama-make', name, from: own.from, file: fromFile ? own.file : undefined, adapter: own.adapter || undefined, system: own.system, settings: { temperature: own.temperature, context: own.context, repeat: own.repeat, stop: stops(own) } });
    if (r) { making = { name, state: 'running', step: 'Starting', done: 0, total: 0, error: '' }; void watch(); }
  };
  return html`<section class="card h-form"><h2>${icon('edit')}${tp('Make your own', '整個自己嘅')}</h2>
    ${textField(tp('Name', '名'), own.name, (v) => set({ name: v }), { id: 'own-name' })}
    <div class="h-kinds slim" role="group" aria-label=${tp('Made from', '由邊度整')}><button class=${fromFile ? '' : 'on'} aria-pressed=${String(!fromFile)} @click=${() => { fromFile = false; redraw(); }}>${tp('A model here', '呢度嘅模型')}</button><button class=${fromFile ? 'on' : ''} aria-pressed=${String(fromFile)} @click=${() => { fromFile = true; redraw(); }}>${tp('A GGUF file', 'GGUF 檔')}</button></div>
    ${fromFile ? pathField({ id: 'own-file', label: tp('GGUF file', 'GGUF 檔'), value: own.file, kind: 'file', extensions: ['.gguf'], onChange: (v) => set({ file: v }), update: redraw }) : select(tp('From', '由'), own.from, models.length ? models.map((m): [string, string] => [m.name, m.name]) : [['', tp('No model yet', '仲未有模型')]], (v) => set({ from: v }), 'own-from')}
    ${textField(tp('What it should be like', '佢應該係點'), own.system, (v) => set({ system: v }), { id: 'own-system', multiline: true, rows: 3 })}
    ${level() === 'new' ? nothing : html`${slider(`${tp('Temperature', '溫度')}: ${own.temperature}`, own.temperature, 0, 2, 0.1, (v) => set({ temperature: v }), 'own-temperature')}
    ${select(tp('How much it can keep in mind', '記得幾多嘢'), String(own.context), CONTEXTS.map((n): [string, string] => [String(n), tp(`${n.toLocaleString('en')} tokens`, `${n.toLocaleString('en')} 個 token`)]), (v) => set({ context: Number(v) }), 'own-context')}
    ${slider(`${tp('Keep away from repeats', '唔好重複')}: ${own.repeat}`, own.repeat, 0.9, 1.6, 0.05, (v) => set({ repeat: v }), 'own-repeat')}`}
    ${level() === 'expert' ? html`${textField(tp('Stop at, one on each line', '去到呢啲字就停，一行一個'), own.stop, (v) => set({ stop: v }), { id: 'own-stop', multiline: true, rows: 2 })}
    ${pathField({ id: 'own-adapter', label: tp('Adapter file, if any', 'adapter 檔（有先填）'), value: own.adapter, kind: 'file', extensions: ['.gguf'], onChange: (v) => set({ adapter: v }), update: redraw })}` : nothing}
    ${busy ? html`<p role="status">${stepName(making!.step)}</p>${making!.total ? html`<progress max=${making!.total} value=${making!.done} aria-label=${making!.name}></progress>` : progress()}` : making?.state === 'failed' ? html`<p class="h-error" role="alert">${zh(making.error)}</p>` : nothing}
    ${showFile ? html`<pre class="h-log short" tabindex="0" aria-label="Modelfile" data-user-text>${modelfile({ ...own, file: fromFile ? own.file : '' })}</pre><div class="row">${btn(tp('Copy', '複製'), () => void copy(modelfile({ ...own, file: fromFile ? own.file : '' }), 'Modelfile'), { kind: 'text', icon: 'content_copy' })}</div>` : nothing}
    <div class="row wrap">${btn(showFile ? tp('Hide the Modelfile', '收埋 Modelfile') : tp('See the Modelfile', '睇 Modelfile'), () => { showFile = !showFile; redraw(); }, { kind: 'tonal', icon: 'code' })}
      ${busy ? btn(tp('Stop', '停手'), () => void ask({ op: 'ollama-make-stop' }).then(watch), { kind: 'tonal', icon: 'stop' }) : btn(tp('Make it', '整'), () => void start(), { icon: 'check', disabled: !!why, why })}</div></section>`;
}

// How the server runs.
const past = (put: (x: Settings) => void) => load('ollama-settings-was', async () => (await ask<{ at: number; settings: Settings }[]>({ op: 'ollama-settings-was' }, false)) ?? [], (l) => (l.length ? select(tp('Settings of before', '之前嘅設定'), '', [['', tp('Choose to bring them back', '揀返之前嗰啲')], ...l.map((x): [string, string] => [String(x.at), day(x.at)])], (v) => { const x = l.find((y) => String(y.at) === v); if (x) put(x.settings); }, 'ollama-was') : html`${nothing}`), () => html`${nothing}`);
interface Settings { network: boolean; awake: number; loaded: number; together: number; context: number; flash: boolean; cache: string; models: string }
let edited: Settings | undefined, saving = false;
const AWAKE = [0, 5, 15, 30, 60, 240, -1];
export function server(s: { here?: boolean; mine?: boolean; running: boolean }, done: () => void): TemplateResult {
  const awakeName = (n: number) => (n < 0 ? tp('Always', '一直') : n === 0 ? tp('Not at all', '唔留') : n < 60 ? tp(`${n} minutes`, `${n} 分鐘`) : tp(n === 60 ? '1 hour' : `${n / 60} hours`, `${n / 60} 個鐘`));
  return html`<section class="card h-form"><h2>${icon('settings')}${tp('Server', '伺服器')}</h2>
    ${!s.here ? html`<p class="muted">${tp('Ollama runs on another computer, so its settings are made there.', 'Ollama 喺第部電腦行，喺嗰邊先改到設定。')}</p>` : load('ollama-settings', async () => (await ask<Settings>({ op: 'ollama-settings' }, false))!, (kept) => {
      const v = edited ?? kept, put = (x: Partial<Settings>) => { edited = { ...v, ...x }; redraw(); }, changed = !!edited && JSON.stringify(edited) !== JSON.stringify(kept);
      const save = async () => {
        if (v.network && !kept.network && !(await confirm(tp('Let your network in?', '俾屋企網絡入嚟？'), tp('Everyone on the same network can then use, download and remove these models. Ollama asks for no password.', '同一個網絡嘅人都用到、下載到、剷到呢啲模型。Ollama 唔會問密碼。')))) return;
        saving = true; redraw();
        if (await ask({ op: 'ollama-settings-save', settings: v })) { edited = undefined; if (s.mine) await ask({ op: 'ollama-restart' }); again('ollama-settings', true); again('ollama-settings-was', true); done(); }
        saving = false; redraw();
      };
      return html`${toggle(tp('Let my network in', '俾我個網絡入嚟'), v.network, (x) => put({ network: x }), undefined, 'ollama-network')}
        ${select(tp('Keep a model awake', '模型留喺記憶體'), String(v.awake), [...new Set([...AWAKE, v.awake])].map((n): [string, string] => [String(n), awakeName(n)]), (x) => put({ awake: Number(x) }), 'ollama-awake')}
        ${level() === 'expert' ? html`${slider(`${tp('Models loaded at once', '同時載入幾多個模型')}: ${v.loaded || tp('Ollama decides', 'Ollama 自己決定')}`, v.loaded, 0, 8, 1, (x) => put({ loaded: x }), 'ollama-loaded')}
        ${slider(`${tp('Answers at once', '同時答幾多個')}: ${v.together || tp('Ollama decides', 'Ollama 自己決定')}`, v.together, 0, 16, 1, (x) => put({ together: x }), 'ollama-together')}
        ${select(tp('How much a model keeps in mind', '模型記得幾多嘢'), String(v.context), [['0', tp('Ollama decides', 'Ollama 自己決定')], ...CONTEXTS.map((n): [string, string] => [String(n), tp(`${n.toLocaleString('en')} tokens`, `${n.toLocaleString('en')} 個 token`)])], (x) => put({ context: Number(x) }), 'ollama-context')}
        ${toggle(tp('Flash attention', 'Flash attention'), v.flash || v.cache !== 'f16', (x) => put({ flash: x, ...(x ? {} : { cache: 'f16' }) }), tp('Less memory for long talks', '長對話用少啲記憶體'), 'ollama-flash')}
        ${select(tp('Cache precision', 'cache 精細度'), v.cache, [['f16', tp('f16, the most exact', 'f16，最準')], ['q8_0', tp('q8_0, half the memory', 'q8_0，一半記憶體')], ['q4_0', tp('q4_0, a quarter of the memory', 'q4_0，四分一記憶體')]], (x) => put({ cache: x }), 'ollama-cache')}
        ${pathField({ id: 'ollama-folder', label: tp('Models folder', '放模型嘅資料夾'), value: v.models, kind: 'folder', placeholder: tp('Where Ollama keeps them', 'Ollama 平時放嗰度'), onChange: (x) => put({ models: x }), update: redraw })}` : nothing}
        ${past((x) => { edited = x; redraw(); })}
        ${s.running && !s.mine ? html`<p class="muted">${tp('The Ollama that runs now was not started here. These settings count once you start it here.', '而家行緊嗰個 Ollama 唔係喺度開。喺度開先會用呢啲設定。')}</p>` : nothing}
        <div class="row wrap">${btn(s.mine ? tp('Save and restart', '儲低再重開') : tp('Save', '儲低'), () => void save(), { icon: 'check', disabled: !changed || saving, why: tp('Nothing was changed.', '冇改過嘢。') })}${changed ? btn(tp('Put back', '還原'), () => { edited = undefined; redraw(); }, { kind: 'text' }) : nothing}</div>`;
    })}</section>`;
}
let whole = false, logTimer: ReturnType<typeof setTimeout> | undefined;
export function log(mine: boolean): TemplateResult | typeof nothing {
  if (!mine) return nothing;
  clearTimeout(logTimer); logTimer = setTimeout(() => { if (location.hash.startsWith('#/tools/models')) again('ollama-log', true); }, 3000);
  return html`<section class="card"><h2>${icon('terminal')}${tp('Log', '記錄')}</h2>${load('ollama-log', async () => (await ask<string[]>({ op: 'ollama-log' }, false)) ?? [], (l) => (l.length ? html`<pre class="h-log short" tabindex="0" aria-label=${tp('Log', '記錄')} data-user-text>${(whole ? l : l.slice(-6)).join('\n')}</pre><div class="row">${btn(whole ? tp('Last lines', '最後幾行') : tp('Whole log', '成份記錄'), () => { whole = !whole; redraw(); }, { kind: 'text', icon: 'terminal' })}</div>` : html`<p class="muted">${tp('Nothing said yet.', '未出過聲。')}</p>`))}</section>`;
}

// The names in Ollama's library, and every tag of the one that is open.
interface Entry { name: string; about: string; sizes: string[]; can: string[]; pulls: string; updated: string }
interface Tag { tag: string; size: number; context: string; input: string; id: string; updated: string }
interface Read<T> { at: number; list: T[]; old?: string }
const find = newSearch(), findTag = newSearch(); let can = '', more = 12, open = '', tags = 20, order: 'given' | 'small' | 'large' = 'given', onlyFits = false;
const readOf = async <T>(op: { op: `ollama-${string}`; [k: string]: unknown }): Promise<Read<T> | string> => { const r = await askBridge(op); return r.ok ? JSON.parse(r.output) as Read<T> : r.error ?? ''; };
const day = (at: number) => new Date(at).toLocaleString(cantonese() ? 'zh-HK' : undefined, { hour12: false, dateStyle: 'medium', timeStyle: 'short' });
/** When the list was read, with a button that reads it again. */
const dated = (r: Read<unknown>, renew: () => void) => html`<div class="row wrap o-dated"><small class="muted" role="status">${r.old ? html`${icon('cloud_off')}${tp(`This is the list of ${day(r.at)}. ${r.old}`, `呢個係 ${day(r.at)} 嘅名單。${zh(r.old)}`)}` : tp(`Read from ollama.com, ${day(r.at)}.`, `${day(r.at)} 喺 ollama.com 讀嘅。`)}</small>${btn(tp('Read again', '再讀'), renew, { kind: 'text', icon: 'refresh' })}</div>`;
let anew = '';
const failedPart = (why: string, key: string) => html`<p class="muted" role="alert">${why}</p><div class="row">${btn(tp('Try again', '再試'), () => again(key), { kind: 'tonal', icon: 'refresh' })}</div>`;

function tagList(x: Entry, here: { name: string }[], c: Computer | undefined, pick: (name: string, size?: number) => void, picked: (name: string) => boolean = () => false): TemplateResult {
  const key = `ollama-tags:${x.name}`;
  return load(key, async () => { const fresh = anew === key; anew = ''; return readOf<Tag>({ op: 'ollama-tags', name: x.name, again: fresh }); }, (r) => {
    if (typeof r === 'string') return failedPart(r, key);
    const fits = r.list.filter((g) => !onlyFits || ['well', 'limits'].includes(verdict(g.size, c, { name: `${x.name}:${g.tag}` }).is)), found = filterBy(findTag, fits, (g) => `${x.name}:${g.tag} ${g.input} ${g.context}`, redraw).items;
    const l = order === 'given' ? found : [...found].sort((a, b) => (order === 'small' ? 1 : -1) * ((a.size || (order === 'small' ? Infinity : 0)) - (b.size || (order === 'small' ? Infinity : 0))));
    return html`<div class="o-tags">${searchBox({ label: tp(`Search the tags of ${x.name}`, `搵 ${x.name} 嘅標籤`), state: findTag, onChange: () => { tags = 20; redraw(); }, id: 'ollama-tags' })}
      <div class="row wrap">${select(tp('Order', '排序'), order, [['given', tp('As published', '照官方次序')], ['small', tp('Smallest first', '細嘅先')], ['large', tp('Largest first', '大嘅先')]], (v) => { order = v as typeof order; redraw(); })}${toggle(tp('Only what runs here', '淨係睇呢度行到嘅'), onlyFits, (v) => { onlyFits = v; tags = 20; redraw(); })}</div>
      <p class="muted" role="status">${tp(`${l.length} of ${r.list.length} tags`, `${r.list.length} 個標籤入面有 ${l.length} 個`)}</p>
      <ul class="size-list">${l.slice(0, tags).map((g) => { const n = `${x.name}:${g.tag}`, on = here.some((m) => m.name === n), inBag = picked(n), remote = !g.size && /cloud/.test(g.tag); return html`<li><span class="o-tag" data-user-text><strong>${g.tag}</strong><small class="muted">${[g.context && tp(`${g.context} context`, `上下文 ${g.context}`), g.input, g.updated].filter(Boolean).join(' · ')}</small></span><span>${g.size ? bytes(g.size) : ''}</span>${remote ? html`<span class="status-pill" title=${tp('It runs at Ollama, not on this computer.', '佢喺 Ollama 嗰邊行，唔係呢部電腦。')}>${tp('Not on this computer', '唔喺呢部電腦')}</span>` : fitPill(g.size, c, { name: n })}${iconBtn(on ? 'check' : inBag ? 'shopping_bag' : 'add', on ? tp(`${g.tag} is here already`, `已經有 ${g.tag}`) : remote ? tp('There is nothing to download.', '冇嘢可以下載。') : tp(`Pick ${g.tag}`, `揀 ${g.tag}`), () => pick(n, g.size || undefined), remote)}</li>`; })}</ul>
      ${l.length > tags ? html`<div class="row">${btn(tp('Show more', '顯示多啲'), () => { tags += 40; redraw(); }, { kind: 'text', icon: 'keyboard_arrow_down' })}</div>` : nothing}${dated(r, () => { anew = key; again(key, true); })}</div>`;
  });
}

export function library(here: { name: string }[], c: Computer | undefined, pick: (name: string, size?: number) => void, picked: (name: string) => boolean = () => false): TemplateResult {
  const key = 'ollama-library';
  return html`<section class="card"><h2>${icon('menu_book')}${tp('The Ollama library', 'Ollama library')}</h2>${load(key, async () => { const fresh = anew === key; anew = ''; return readOf<Entry>({ op: 'ollama-library', again: fresh }); }, (r) => {
    if (typeof r === 'string') return failedPart(r, key);
    const all = r.list, uses = [...new Set(all.flatMap((x) => x.can))].sort(), l = filterBy(find, all.filter((x) => !can || x.can.includes(can)), (x) => `${x.name} ${x.about}`, redraw).items;
    return html`${searchBox({ label: tp('Search the library', '搵 library'), state: find, onChange: () => { more = 12; redraw(); }, id: 'ollama-library' })}
      ${uses.length ? html`<div class="chips o-uses" role="group" aria-label=${tp('What it can do', '識做乜')}>${['', ...uses].map((u) => html`<button class="h-pill ${can === u ? 'on' : ''}" aria-pressed=${String(can === u)} @click=${() => { can = u; more = 12; redraw(); }}>${u || tp('All', '全部')}</button>`)}</div>` : nothing}
      <p class="muted" role="status">${tp(`${l.length} of ${all.length} models`, `${all.length} 個模型入面有 ${l.length} 個`)}</p>
      <ul class="o-library">${l.slice(0, more).map((x) => html`<li class=${open === x.name ? 'wide' : ''}><div><a href="https://ollama.com/library/${x.name}" target="_blank" rel="noreferrer" data-user-text><strong>${x.name}</strong></a>${x.pulls ? html`<small class="muted">${tp(`${x.pulls} downloads`, `${x.pulls} 次下載`)}</small>` : nothing}</div><p data-user-text>${x.about}</p>
        <div class="row wrap">${(x.sizes.length ? x.sizes : ['latest']).map((z) => { const n = `${x.name}:${z}`, on = here.some((m) => m.name === n), inBag = picked(n); return html`<button class="h-pill ${on || inBag ? 'on' : ''}" aria-pressed=${String(inBag)} title=${on ? tp('Here already', '已經有') : tp(`Pick ${n}`, `揀 ${n}`)} @click=${() => pick(n)}>${icon(on ? 'check' : inBag ? 'shopping_bag' : 'add')}${z}</button>`; })}<button class="h-pill o-every" aria-expanded=${String(open === x.name)} title=${tp(`Every tag of ${x.name}`, `${x.name} 所有標籤`)} @click=${() => { open = open === x.name ? '' : x.name; findTag.text = ''; tags = 20; redraw(); }}>${icon(open === x.name ? 'expand_less' : 'expand_more')}${tp('Every tag', '所有標籤')}</button></div>
        ${open === x.name ? tagList(x, here, c, pick, picked) : nothing}</li>`)}</ul>
      ${l.length > more ? html`<div class="row">${btn(tp('Show more', '顯示多啲'), () => { more += 24; redraw(); }, { kind: 'text', icon: 'keyboard_arrow_down' })}</div>` : nothing}${dated(r, () => { anew = key; again(key, true); })}`;
  })}</section>`;
}

// Coding agents.
interface Coder { id: string; name: string; site: string; here: boolean; own?: boolean; program?: string; args?: string[]; env?: Record<string, string> }
interface Run { program: string; args: string[]; env: Record<string, string> }
const WORK = 'material-storage.ollama-coder.v1';
let work: { model: string; folder: string } = (() => { try { return { model: '', folder: '', ...JSON.parse(localStorage.getItem(WORK) ?? '{}') }; } catch { return { model: '', folder: '' }; } })();
const setWork = (x: Partial<typeof work>) => { work = { ...work, ...x }; localStorage.setItem(WORK, JSON.stringify(work)); redraw(); };
let draft: { id: string; name: string; program: string; args: string; env: string } | undefined, looked: { id: string; run?: Run } = { id: '' };
const pairs = (t: string) => Object.fromEntries(t.split('\n').map((l) => l.trim()).filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1)]));
const lined = (l: string[]) => l.join('\n');
/** A program of your own that takes a model: its path, its arguments one on each line, and what it is told. */
function ownProgram(): TemplateResult {
  const d = draft; if (!d) return html`<div class="row">${btn(tp('Add a program of your own', '加你自己嘅程式'), () => { draft = { id: '', name: '', program: '', args: '', env: '' }; redraw(); }, { kind: 'tonal', icon: 'add' })}</div>`;
  const put = (x: Partial<typeof d>) => { draft = { ...d, ...x }; redraw(); }, why = !d.name.trim() ? tp('Give it a name.', '改個名。') : !d.program ? tp('Choose the program.', '揀個程式。') : '';
  return html`<section class="card h-form"><h2>${icon('add_circle')}${tp('A program of your own', '你自己嘅程式')}</h2>
      <div class="h-half">${textField(tp('Name', '名'), d.name, (v) => put({ name: v }), { id: 'own-program-name' })}${pathField({ id: 'own-program', label: tp('Program', '程式'), value: d.program, kind: 'file', onChange: (v) => put({ program: v }), update: redraw })}</div>
      <div class="h-half">${textField(tp('Arguments, one on each line', '參數，一行一個'), d.args, (v) => put({ args: v }), { id: 'own-program-args', multiline: true, supporting: tp('{model} and {address} are filled in when it starts.', '{model} 同 {address} 會喺開始嗰陣填返。') })}${textField(tp('Variables, NAME=value on each line', '變數，一行一個 NAME=value'), d.env, (v) => put({ env: v }), { id: 'own-program-env', multiline: true, supporting: tp('Kept as plain text on this computer, so no passwords here.', '會用普通文字儲存喺呢部電腦，所以唔好放密碼。') })}</div>
      <div class="row wrap">${btn(tp('Keep', '留低'), () => void ask({ op: 'ollama-program-save', program: { id: d.id, name: d.name, program: d.program, args: d.args.split('\n'), env: pairs(d.env) } }).then((r) => { if (r) { draft = undefined; looked = { id: '' }; again('ollama-coders', true); } }), { icon: 'save', disabled: !!why, why })}${btn(tp('Cancel', '取消'), () => { draft = undefined; redraw(); }, { kind: 'text' })}</div></section>`;
}
const runOf = (r: Run) => html`<pre class="h-log short" tabindex="0" data-user-text>${[...Object.entries(r.env).map(([k, v]) => `${k}=${v}`), [r.program, ...r.args].join(' ')].join('\n')}</pre>`;
export function coders(s: { running: boolean; models: { name: string }[] }): TemplateResult {
  const model = s.models.some((m) => m.name === work.model) ? work.model : s.models[0]?.name ?? '';
  const why = !s.running ? tp('Start Ollama first.', '開咗 Ollama 先。') : !model ? tp('Get a model first.', '攞個模型先。') : !work.folder ? tp('Choose the folder it works in.', '揀佢喺邊個資料夾做嘢。') : '';
  return html`<section class="card h-form"><h2>${icon('terminal')}${tp('Let a coding agent use a model here', '俾寫碼 agent 用呢度嘅模型')}</h2>
      <p class="muted">${tp('It opens in a window of its own and answers with the model you choose. Nothing is sent to a paid service. Models that can use tools and keep a lot in mind work best.', '佢會開一個自己嘅視窗，用你揀嘅模型答嘢，唔會送去收費服務。識用工具、記得多嘢嘅模型最好使。')}</p>
      <div class="h-half">${s.models.length ? select(tp('Model', '模型'), model, s.models.map((m): [string, string] => [m.name, m.name]), (v) => setWork({ model: v }), 'coder-model') : html`<p>${tp('No model yet.', '仲未有模型。')}</p>`}
      ${pathField({ id: 'coder-folder', label: tp('Folder it works in', '佢做嘢嘅資料夾'), value: work.folder, kind: 'folder', onChange: (v) => setWork({ folder: v }), update: redraw })}</div></section>
    ${load('ollama-coders', async () => (await ask<Coder[]>({ op: 'ollama-coders' }, false)) ?? [], (l) => html`<div class="h-half three">${l.map((c) => html`<section class="card"><h2>${icon('smart_toy')}<span data-user-text>${c.name}</span></h2><p><span class="status-pill ${c.here ? 'ok' : ''}">${c.here ? tp('On this computer', '呢部電腦有') : tp('Not found here', '呢度搵唔到')}</span></p>
      <div class="row wrap">${c.here || !c.own ? btn(c.here ? tp('Start', '開始') : tp('Get it and start', '攞嚟開始'), () => void ask({ op: 'ollama-code', id: c.id, model, folder: work.folder }).then((r) => { if (r) { toast(tp(`${c.name} opened in its own window.`, `${c.name} 開咗自己嘅視窗。`)); record('models', `opened ${c.name}`); if (!c.here) again('ollama-coders', true); } }), { icon: 'play_arrow', disabled: !!why, why }) : btn(tp('Look again', '再搵'), () => again('ollama-coders', true), { kind: 'tonal', icon: 'refresh' })}${btn(looked.id === c.id ? tp('Hide', '收起') : tp('What is run', '會行乜'), () => { if (looked.id === c.id) { looked = { id: '' }; redraw(); return; } void ask<Run>({ op: 'ollama-code-look', id: c.id, model }).then((run) => { looked = { id: c.id, run }; redraw(); }); }, { kind: 'text', icon: 'visibility', disabled: !model, why: tp('Get a model first.', '攞個模型先。') })}${c.own ? html`${iconBtn('edit', tp(`Change ${c.name}`, `改 ${c.name}`), () => { draft = { id: c.id, name: c.name, program: c.program ?? '', args: lined(c.args ?? []), env: lined(Object.entries(c.env ?? {}).map(([k, v]) => `${k}=${v}`)) }; redraw(); })}${iconBtn('delete', tp(`Take ${c.name} off the list`, `喺名單攞走 ${c.name}`), () => void confirm(tp(`Take ${c.name} off the list?`, `喺名單攞走 ${c.name}？`), tp('The program itself stays on this computer.', '程式本身會留喺呢部電腦。'), tp('Take off', '攞走')).then((y) => { if (y) void ask({ op: 'ollama-program-remove', id: c.id }).then(() => again('ollama-coders', true)); }))}` : html`<a class="h-link" href=${c.site} target="_blank" rel="noreferrer">${tp('How it works', '點樣用')}</a>`}</div>${looked.id === c.id && looked.run ? runOf(looked.run) : nothing}</section>`)}</div>`)}${ownProgram()}`;
}
