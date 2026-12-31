// The web app builder: sites on this computer, and the studio where one is put together by dragging.
import { nothing, TemplateResult } from 'lit';
import { html } from '../../../words';
import { tp } from '../../../i18n';
import { btn, icon, iconBtn, select, textField, toggle } from '../../../c';
import { load, redraw, refresh } from '../../../load';
import { askBridge, canAct } from '../../../bridge';
import { confirm, contextMenu, MenuItem, promptText, relTime, superConfirm, toast } from '../../../ui';
import { newSearch, searchBox, filterBy } from '../../../regex/search-box';
import { head, note, panel, seg, drop, area } from '../parts';
import { parseCsv } from '../../../tools/convert/data';
import { El, Place, Site, copyOf, find, pathOf, readSite } from '../../../web/model';
import { GROUPS, isBox, KINDS, kindOf, READY } from '../../../web/library';
import { buildSite, slug } from '../../../web/build';
import { bringHtml, starter } from '../../../web/bring';
import './canvas';
import { DRAG, landed, spot, startDrag } from './canvas';
import { colour, inspector, words } from './inspector';
import { hostPage } from './host';
import { add, addKind, addPage, change, chosen, copyEls, diff, duplicate, flush, goTo, lists, nameOf, openSite, page, paste, pick, redo, remove, setOn, step, undo, unwrap, w, wrap } from './state';

const search = newSearch(), siteSearch = newSearch(), layerSearch = newSearch();
const fresh = { name: '', kind: 'landing' as 'blank' | 'landing' | 'model' | 'docs' };
const ask = async <T>(o: object): Promise<T> => { const r = await askBridge(o as never); if (!r.ok) throw new Error(r.error); return JSON.parse(r.output) as T; };
const read = (raw: unknown): Site => readSite(raw, (k) => !!kindOf(k), isBox);
const oops = (e: unknown) => toast(e instanceof Error ? e.message : String(e), { tone: 'error' });
let loose = 0;

async function begin(site: Site): Promise<void> {
  try {
    const id = canAct() ? (await ask<{ id: string }>({ op: 'site-new', id: slug(site.name), files: buildSite(site) })).id : `here-${++loose}`;
    openSite(id, site); refresh('web:list'); location.hash = `#/tools/web/${id}`;
  } catch (e) { oops(e); }
}
async function bringIn(f: File): Promise<void> {
  try {
    if (f.size > 60_000_000) throw new Error(tp('That file is too large.', '個檔案太大。'));
    const text = await f.text();
    if (/^\s*\{/.test(text)) { await begin(read(JSON.parse(text))); return; }
    const got = bringHtml(text), name = got.title || f.name.replace(/\.[^.]+$/, '');
    if (!got.body.length) throw new Error(tp('No page was found in that file.', '個檔案入面搵唔到頁面。'));
    const site = starter(name, 'blank', () => ({}) as El); site.pages[0].body = got.body; site.pages[0].title = got.title; site.pages[0].about = got.about;
    await begin(site);
    toast(got.kept.length ? tp(`${got.kept.length} parts have no element here and stay as HTML: ${got.kept.slice(0, 3).join(', ')}`, `有 ${got.kept.length} 樣冇對應元素，照留 HTML：${got.kept.slice(0, 3).join('、')}`) : tp('Every part became an element.', '全部都變咗元素。'), { timeout: 9000 });
  } catch (e) { oops(e); }
}

function home(): TemplateResult {
  const make = () => void begin(starter(fresh.name.trim() || tp('My site', '我嘅網站'), fresh.kind, (id) => READY.find((r) => r.id === id)!.make()));
  return html`${head(tp('Web app builder', '網站整作台'), tp('Drag a site together, then run it in Docker or put it on Hugging Face.', '拖拖拉拉砌個網站，再用 Docker 行，或者放上 Hugging Face。'))}
    <div class="t-split"><div class="t-col">
      ${canAct() ? panel(tp('Your sites', '你啲網站'), load('web:list', () => ask<{ id: string; name: string; at: number }[]>({ op: 'site-list' }), (l) => {
        if (!l.length) return html`<p class="t-pad">${tp('No site yet. Start one beside this.', '未有網站，喺隔離開一個。')}</p>`;
        const { items } = filterBy(siteSearch, l, (s) => s.name, redraw);
        return html`<div class="t-pad">${searchBox({ label: tp('Find a site', '搵網站'), state: siteSearch, onChange: redraw, id: 'web-search' })}</div><ul class="t-list">${items.map((s) => html`<li><a href="#/tools/web/${s.id}">${icon('web')}<span class="t-grow"><strong>${s.name}</strong><span class="muted">${relTime(s.at / 1000)}</span></span></a>${iconBtn('delete', tp(`Delete ${s.name}`, `刪除${s.name}`), () => void superConfirm(tp('This deletes the site, its versions and its running container from this computer. What people sent stays in its Docker volume.', '會刪走呢部電腦上面嘅網站、版本同行緊嘅容器。人哋送嚟嘅嘢仍然留喺 Docker volume。'), s.name, tp('Delete', '刪除')).then((y) => { if (y) void ask({ op: 'site-delete', id: s.id }).then(() => { if (w.id === s.id) w.site = undefined; refresh('web:'); }).catch(oops); }))}</li>`)}</ul>`;
      })) : note('warn', tp('In a browser the site is kept only until this page closes. Save the project file to keep it.', '喺瀏覽器度，閂咗呢頁個網站就冇，要留就儲存項目檔。'))}
    </div><div class="t-col">
      ${panel(tp('A new site', '新網站'), html`<div class="t-pad t-stack">${textField(tp('Name', '名'), fresh.name, (v) => { fresh.name = v; redraw(); })}
        ${select(tp('Start with', '由咩開始'), fresh.kind, [['landing', tp('A page about something', '介紹頁')], ['model', tp('A page that asks a model', '問模型嘅頁')], ['docs', tp('Instructions', '說明書')], ['blank', tp('An empty page', '空白頁')]], (v) => { fresh.kind = v as typeof fresh.kind; redraw(); }, 'web-kind')}
        <div class="row">${btn(tp('Start', '開始'), make, { kind: 'filled', icon: 'add' })}</div></div>`)}
      ${drop({ title: tp('Bring one in', '帶一個入嚟'), sub: tp('An HTML page, or a project file from here', 'HTML 頁，或者呢度出嘅項目檔'), button: tp('Choose a file', '揀檔案'), accept: '.html,.htm,.json', files: ([f]) => void bringIn(f) })}
    </div></div>`;
}

/* The left side */
const tile = (what: string, name: string, ic: string, use: () => void) => html`<button type="button" class="wb-tile" draggable="true" @dragstart=${(e: DragEvent) => startDrag(e, what)} @click=${use}>${icon(ic)}<span>${name}</span></button>`;
function blocks(): TemplateResult {
  const got = filterBy(search, [...KINDS], (k) => `${k.name.join(' ')} ${k.id}`, redraw).items, ready = filterBy(search, READY, (r) => r.name.join(' '), redraw).items;
  const all = w.site!.parts, parts = filterBy(search, all, (p) => p.name ?? '', redraw).items;
  return html`${searchBox({ label: tp('Find an element', '搵元素'), state: search, onChange: redraw, id: 'wb-blocks' })}
    ${parts.length ? html`<h3>${tp('Your own', '你自己嘅')}</h3><div class="wb-tiles">${parts.map((p) => tile(`part:${p.id}`, p.name ?? '', 'widgets', () => add(copyOf(p))))}</div>` : nothing}
    ${GROUPS.map(([g, name]) => { const l = got.filter((k) => k.group === g); return g === 'ready' ? (ready.length ? html`<h3>${words(name)}</h3><div class="wb-tiles">${ready.map((r) => tile(`ready:${r.id}`, words(r.name), 'view_agenda', () => add(r.make())))}</div>` : nothing) : l.length ? html`<h3>${words(name)}</h3><div class="wb-tiles">${l.map((k) => tile(`new:${k.id}`, words(k.name), k.icon, () => addKind(k.id)))}</div>` : nothing; })}
    ${!got.length && !ready.length && !parts.length ? html`<p>${tp('No element matches that.', '冇元素啱。')}</p>` : nothing}`;
}
function layers(): TemplateResult {
  const names = [tp('Top of every page', '每頁最頂'), page().name, tp('Bottom of every page', '每頁最底')];
  const over = (e: DragEvent, id: string, box: boolean) => { if (!e.dataTransfer?.types.includes(DRAG)) return; e.preventDefault(); const el = e.currentTarget as HTMLElement; el.dataset.drop = id.startsWith('root:') ? 'inside' : spot(el, e.clientX, e.clientY, box, false); };
  const off = (e: DragEvent) => { delete (e.currentTarget as HTMLElement).dataset.drop; };
  const drop_ = (e: DragEvent, id: string) => { const el = e.currentTarget as HTMLElement, place = (el.dataset.drop ?? 'inside') as Place; delete el.dataset.drop; e.preventDefault(); landed(e.dataTransfer!.getData(DRAG), id, place); };
  const hit = new Set(filterBy(layerSearch, all(lists()), (e) => nameOf(e, words), redraw).items.map((e) => e.id));
  const row = (e: El, depth: number): TemplateResult | typeof nothing => {
    const inside = (e.kids ?? []).map((x) => row(x, depth + 1)), here = hit.has(e.id);
    if (!here && inside.every((x) => x === nothing)) return nothing;
    return html`<li role="treeitem" aria-selected=${String(w.picked.includes(e.id))} aria-expanded=${e.kids?.length ? 'true' : nothing}><div class="wb-layer ${w.picked.includes(e.id) ? 'on' : ''} ${e.hidden ? 'gone' : ''}" style="--d:${depth}" draggable=${String(!e.locked)} @dragstart=${(d: DragEvent) => startDrag(d, `move:${w.picked.includes(e.id) ? w.picked.join(',') : e.id}`)} @dragover=${(d: DragEvent) => over(d, e.id, !!e.kids)} @dragleave=${off} @drop=${(d: DragEvent) => drop_(d, e.id)}>
      <button type="button" @click=${(m: MouseEvent) => pick(e.id, m.shiftKey || m.ctrlKey || m.metaKey)} @contextmenu=${(m: MouseEvent) => { m.preventDefault(); m.stopPropagation(); if (!w.picked.includes(e.id)) pick(e.id); menu(m.clientX, m.clientY); }}>${icon(kindOf(e.kind)!.icon)}<span>${nameOf(e, words)}</span></button>
      ${iconBtn(e.hidden ? 'visibility_off' : 'visibility', e.hidden ? tp('Put it in the site', '放返入網站') : tp('Leave it out', '唔放入去'), () => change('Changed showing', () => { e.hidden = !e.hidden || undefined; }))}</div>${e.kids?.length ? html`<ul role="group">${inside}</ul>` : nothing}</li>`;
  };
  return html`${searchBox({ label: tp('Find a layer', '搵圖層'), state: layerSearch, onChange: redraw, id: 'wb-layers' })}
    ${lists().map((l, i) => html`<h3 class="wb-root" @dragover=${(d: DragEvent) => over(d, `root:${i}`, true)} @dragleave=${off} @drop=${(d: DragEvent) => drop_(d, `root:${i}`)}>${names[i]}</h3><ul class="wb-tree" role="tree" aria-label=${names[i]}>${l.length ? l.map((e) => row(e, 0)) : html`<li class="muted">${tp('Empty. Drop something here.', '空嘅，放啲嘢落嚟。')}</li>`}</ul>`)}`;
}
const all = (l: El[][]): El[] => l.flatMap((x) => x.flatMap((e) => [e, ...(e.kids ? all([e.kids]) : [])]));

function pages(): TemplateResult {
  const s = w.site!, p = page(), at = s.pages.indexOf(p);
  const newPage = async () => { const name = await promptText(tp('What is the page called?', '呢頁叫咩名？')); if (!name?.trim()) return; const base = pathOf(name) || `page-${s.pages.length + 1}`; let path = base; for (let i = 2; s.pages.some((x) => x.path === path); i++) path = `${base}-${i}`; addPage(name.trim(), path); };
  return html`<ul class="t-list">${s.pages.map((x) => html`<li class=${x === p ? 'on' : ''}><button type="button" aria-pressed=${String(x === p)} @click=${() => { w.page = x.id; w.picked = []; redraw(); }}>${icon(x.path ? 'description' : 'home')}<span class="t-grow"><strong>${x.name}</strong><span class="muted">/${x.path}</span></span></button></li>`)}</ul>
    <div class="row">${btn(tp('New page', '新一頁'), () => void newPage(), { kind: 'filled', icon: 'add' })}${btn(tp('Copy it', '複製呢頁'), () => change('Copied a page', () => { let path = `${p.path || 'home'}-copy`; while (s.pages.some((x) => x.path === path)) path += '-2'; const n = { ...p, id: `p${Date.now().toString(36)}`, name: `${p.name} 2`, path, body: p.body.map(copyOf) }; s.pages.push(n); w.page = n.id; w.picked = []; }), { kind: 'outlined' })}</div>
    <h3>${tp('This page', '呢頁')}</h3>
    ${textField(tp('Name', '名'), p.name, (v) => change('Changed page name', () => { p.name = v; }))}
    ${at ? textField(tp('Address', '地址'), p.path, (v) => { const path = pathOf(v); if (!path || s.pages.some((x) => x !== p && x.path === path)) return; change('Changed page address', () => { p.path = path; }); }) : nothing}
    ${textField(tp('Title in the browser', '瀏覽器標題'), p.title, (v) => change('Changed page title', () => { p.title = v; }))}
    ${textField(tp('In one sentence, for search engines', '一句講晒，畀搜尋器睇'), p.about, (v) => change('Changed page words', () => { p.about = v; }), { multiline: true, rows: 3 })}
    ${toggle(tp('Only for people who sign in', '要登入先睇到'), !!p.closed, (v) => change(v ? 'Closed a page' : 'Opened a page', () => { if (v) p.closed = true; else delete p.closed; }), tp('You say who, once the site runs. Pictures on the page can still be opened by who knows their address.', '網站行咗之後，由你話邊個得。頁面嘅圖片，知道網址嘅人仲係開到。'))}
    ${at ? html`<div class="row">${btn(tp('Move up', '移上'), () => change('Moved a page', () => { if (at < 2) return false; s.pages.splice(at, 1); s.pages.splice(at - 1, 0, p); return true; }), { kind: 'text', disabled: at < 2 })}${btn(tp('Delete this page', '刪除呢頁'), () => change('Deleted a page', () => { s.pages.splice(at, 1); w.page = s.pages[0].id; w.picked = []; }), { kind: 'text', icon: 'delete' })}</div>` : nothing}`;
}

const data = { name: '', text: '' };
function dataPanel(): TemplateResult {
  const s = w.site!;
  const take = (name: string, text: string) => {
    try {
      let rows: unknown[];
      if (/^\s*[[{]/.test(text)) { const j = JSON.parse(text); rows = Array.isArray(j) ? j : Array.isArray(Object.values(j)[0]) ? Object.values(j)[0] as unknown[] : [j]; }
      else { const [h, ...r] = parseCsv(text.trim(), text.split('\n')[0].includes('\t') ? '\t' : ','); rows = r.map((x) => Object.fromEntries(h.map((k, i) => [k.trim(), x[i] ?? '']))); }
      const key = name.replace(/[^\w -]/g, '').trim().slice(0, 60) || `List ${Object.keys(s.data).length + 1}`;
      const clean = read({ v: 1, pages: [{}], data: { [key]: rows } }).data[key];
      if (!clean?.length || !Object.keys(clean[0]).length) throw new Error(tp('No rows were found.', '搵唔到任何一行。'));
      change('Changed data', () => { s.data[key] = clean; }); data.text = ''; data.name = ''; redraw();
    } catch (e) { oops(e); }
  };
  return html`<p>${tp('A list fills “One for each row of data”. Its columns are used as {{column}}.', '清單會填入「每行資料整一個」，欄名用 {{欄名}} 嚟叫。')}</p>
    ${Object.entries(s.data).map(([n, rows]) => html`<details class="wb-group"><summary>${n}<span class="t-badge">${rows.length}</span></summary><div><div class="wb-scroll"><table><thead><tr>${Object.keys(rows[0] ?? {}).map((k) => html`<th>${k}</th>`)}</tr></thead><tbody>${rows.slice(0, 50).map((r, i) => html`<tr>${Object.keys(rows[0]).map((k) => html`<td><input class="field" data-no-draft aria-label=${`${k} ${i + 1}`} .value=${r[k] ?? ''} @change=${(e: Event) => change('Changed data', () => { r[k] = (e.target as HTMLInputElement).value; })}></td>`)}</tr>`)}</tbody></table></div>
      <div class="row">${btn(tp('Add a row', '加一行'), () => change('Added a row', () => { rows.push(Object.fromEntries(Object.keys(rows[0] ?? {}).map((k) => [k, '']))); }), { kind: 'text', icon: 'add' })}${btn(tp('Delete the list', '刪除清單'), () => change('Deleted data', () => { delete s.data[n]; }), { kind: 'text', icon: 'delete' })}</div></div></details>`)}
    <h3>${tp('Add a list', '加清單')}</h3>${textField(tp('Name', '名'), data.name, (v) => { data.name = v; redraw(); })}
    ${area(tp('Rows as CSV or JSON', 'CSV 或者 JSON'), data.text, (v) => { data.text = v; redraw(); }, { rows: 5 })}
    <div class="row">${btn(tp('Add', '加'), () => take(data.name, data.text), { kind: 'filled', disabled: !data.text.trim() })}</div>
    ${drop({ title: tp('Or drop a file', '或者放個檔案'), sub: 'CSV, TSV, JSON', button: tp('Choose', '揀'), accept: '.csv,.tsv,.json', files: ([f]) => void f.text().then((t) => take(f.name.replace(/\.[^.]+$/, ''), t)) })}`;
}
const FONTS: [string, string][] = [["system-ui, 'Segoe UI', Roboto, sans-serif", 'System'], ['Georgia, "Times New Roman", serif', 'Georgia'], ["'Trebuchet MS', 'Segoe UI', sans-serif", 'Trebuchet'], ["ui-monospace, 'Cascadia Mono', Consolas, monospace", 'Monospace'], ["'Iowan Old Style', 'Palatino Linotype', Palatino, serif", 'Palatino'], ["'Arial Rounded MT Bold', 'Hiragino Maru Gothic ProN', ui-rounded, sans-serif", 'Rounded']];
function lookPanel(): TemplateResult {
  const s = w.site!, set = (k: string) => (v: string) => change(`Changed site ${k}`, () => { s.look[k] = v; });
  const col = (k: string, en: string, yue: string) => colour(tp(en, yue), s.look[k], set(k), false);
  return html`${textField(tp('Name of the site', '網站名'), s.name, (v) => change('Changed site name', () => { s.name = v; }))}
    ${select(tp('Language', '語言'), s.look.lang || 'en', [['en', 'English'], ['zh-HK', '廣東話'], ['zh-CN', '简体中文'], ['ja', '日本語'], ['ko', '한국어'], ['fr', 'Français'], ['de', 'Deutsch'], ['es', 'Español'], ['pt', 'Português'], ['ar', 'العربية']], set('lang'), 'wb-lang')}
    ${col('main', 'Main colour', '主色')}${col('onMain', 'Words on the main colour', '主色上面嘅字')}${col('paper', 'Page', '頁面')}${col('card', 'Cards', '卡片')}${col('ink', 'Words', '文字')}${col('soft', 'Softer words', '淡啲嘅字')}${col('line', 'Lines', '線')}
    ${toggle(tp('Dark where the visitor uses dark', '訪客用深色就變深色'), s.look.dark === 'yes', (v) => { w.dark = v; set('dark')(v ? 'yes' : 'no'); })}
    ${s.look.dark === 'yes' ? colour(tp('Main colour in the dark', '深色嗰陣嘅主色'), s.look.mainDark ?? s.look.main, set('mainDark'), false) : nothing}
    ${select(tp('Typeface', '字體'), s.look.font, FONTS, set('font'), 'wb-font')}${select(tp('Typeface of headings', '標題字體'), s.look.headings, FONTS, set('headings'), 'wb-headings')}
    ${textField(tp('Round corners', '圓角'), s.look.radius, set('radius'))}${textField(tp('Gap', '間隔'), s.look.gap, set('gap'))}${textField(tp('Widest content', '內容最闊'), s.look.wide, set('wide'))}
    ${textField(tp('Your own CSS, added at the end', '自己嘅 CSS，加喺最尾'), s.css, (v) => change('Changed site css', () => { s.css = v; }), { multiline: true, rows: 6, supporting: tp('It is used in the finished site, not on this drawing', '淨係用喺整好嘅網站，呢度睇唔到') })}`;
}

const past = { a: '', b: 'now', sites: {} as Record<string, Site> };
const LABEL: Record<string, string> = { Opened: '打開', Moved: '移動', Deleted: '刪除', Duplicated: '複製', Pasted: '貼上', Grouped: '組合', Ungrouped: '拆開' };
function historyPanel(): TemplateResult {
  const keep = async () => { const n = await promptText(tp('What changed?', '改咗咩？')); if (n === null) return; try { if (!(await flush())) return; const r = await ask<{ made: boolean }>({ op: 'site-version', id: w.id, note: n.trim() || 'Saved' }); toast(r.made ? tp('This version is kept', '留低咗呢個版本') : tp('Nothing changed since the last version', '同上個版本冇分別')); refresh('web:versions'); } catch (e) { oops(e); } };
  return html`${canAct() ? html`<div class="row">${btn(tp('Keep this version', '留低呢個版本'), () => void keep(), { kind: 'filled', icon: 'bookmark_add' })}<a class="t-back" href="#/tools/web/${w.id}/versions">${icon('compare')}${tp('Compare versions', '比較版本')}</a></div>` : nothing}
    <h3>${tp('Steps since it was opened', '開咗之後嘅步驟')}</h3><ol class="wb-steps">${w.steps.map((s, i) => ({ s, i })).slice(-100).reverse().map(({ s, i }) => html`<li><button type="button" class=${i === w.now ? 'on' : i > w.now ? 'undone' : ''} aria-current=${i === w.now ? 'step' : nothing} @click=${() => goTo(i)}>${tp(s.label, LABEL[s.label] ?? s.label.replace(/^Changed/, '改咗').replace(/^Added/, '加咗').replace(/^Copied/, '複製咗'))}</button></li>`)}</ol>`;
}
interface Version { hash: string; at: number; note: string }
function versions(): TemplateResult {
  const id = w.id;
  return load(`web:versions:${id}`, () => ask<Version[]>({ op: 'site-versions', id }), (list) => {
    if (!list.length) return note('plain', tp('No version is kept yet. Use “Keep this version” under History.', '未留低過版本，喺「紀錄」撳「留低呢個版本」。'));
    if (!list.some((v) => v.hash === past.a)) past.a = list[0].hash;
    const get = (h: string): Site | undefined => { if (h === 'now') return w.site; const k = `${id}:${h}`; if (!past.sites[k]) void ask<unknown>({ op: 'site-version-read', id, hash: h }).then((s) => { past.sites[k] = read(s); redraw(); }).catch(oops); return past.sites[k]; };
    const options: [string, string][] = [['now', tp('As it is now', '而家')], ...list.map((v): [string, string] => [v.hash, `${v.note} (${new Date(v.at).toLocaleString(undefined, { hour12: false })})`])];
    const a = get(past.a), b = get(past.b), d = a && b ? diff(a, b) : [];
    const DONE = { added: tp('Added', '加咗'), removed: tp('Removed', '刪咗'), moved: tp('Moved', '搬咗'), content: tp('Content', '內容'), look: tp('Look', '樣') };
    const back = async (s: Site) => { if (await confirm(tp('Go back to this version?', '返去呢個版本？'), tp('The site changes to it. You can undo this.', '個網站會變返嗰陣咁，可以還原。'))) { change('Went back to a version', () => { w.site = structuredClone(s); w.page = s.pages[0].id; w.picked = []; }); location.hash = `#/tools/web/${id}`; } };
    const side = (label: string, value: string, s: Site | undefined, set: (v: string) => void) => html`<section class="t-panel"><div class="t-pad t-stack">${select(label, value, options, (v) => { set(v); redraw(); }, `web-side-${label}`)}${s && value !== 'now' ? html`<div class="row">${btn(tp('Go back to this one', '返去呢個'), () => void back(s), { kind: 'outlined', icon: 'history' })}</div>` : nothing}</div>
      <div class="wb-side" @scroll=${(e: Event) => { const el = e.target as HTMLElement; el.closest('.t-two')!.querySelectorAll('.wb-side').forEach((o) => { if (o !== el && Math.abs(o.scrollTop - el.scrollTop) > 1) o.scrollTop = el.scrollTop; }); }}>${s ? html`<site-canvas .site=${s} .page=${s.pages.find((p) => p.path === page().path) ?? s.pages[0]} .editing=${false} .width=${w.width === 'phone' ? 390 : w.width === 'tablet' ? 768 : 0} data-redraw=${draw()}></site-canvas>` : nothing}</div></section>`;
    return html`<div class="wb-bar">${widths()}</div><div class="t-two">${side(tp('Before', '之前'), past.a, a, (v) => { past.a = v; })}${side(tp('After', '之後'), past.b, b, (v) => { past.b = v; })}</div>
      ${panel(tp(`${d.length} differences`, `${d.length} 個分別`), d.length ? html`<ul class="t-list">${d.map((x) => html`<li><div><span class="t-badge">${DONE[x.kind]}</span><span class="t-grow">${x.name}<span class="muted">${[x.page, x.what].filter(Boolean).join(': ')}</span></span></div></li>`)}</ul>` : html`<p class="t-pad">${tp('They are the same.', '一模一樣。')}</p>`)}`;
  });
}

/** Canvases read their site when the page around them has been drawn. */
let due = false;
function draw(): string {
  if (!due) { due = true; queueMicrotask(() => { due = false; document.querySelectorAll('site-canvas').forEach((c) => (c as unknown as { draw(): void }).draw()); }); }
  return '';
}
const widths = () => seg(tp('Width', '闊度'), w.width, [['base', tp('Desktop', '桌面')], ['tablet', tp('Tablet', '平板')], ['phone', tp('Phone', '手機')]], (v) => { w.width = v as typeof w.width; if (w.at !== 'hover') w.at = w.width; redraw(); });

/** What can be done with the chosen elements. The builder's own actions come first. */
export function menu(x: number, y: number): void {
  const c = chosen(), up = c ? find(lists(), c.id)!.path.at(-1) : undefined;
  const items: MenuItem[] = c ? [
    ...(c.set.text !== undefined ? [{ label: tp('Change the words', '改文字'), run: () => { w.right = 'content'; redraw(); setTimeout(() => (document.querySelector('.wb-right textarea, .wb-right md-outlined-text-field') as HTMLElement | null)?.focus(), 60); } }] : []),
    ...(c.kind === 'heading' ? ['1', '2', '3'].map((l) => ({ label: tp(`Heading level ${l}`, `${l} 級標題`), run: () => setOn(c, 'level', l) })) : []),
    { label: tp('Its look', '佢個樣'), run: () => { w.right = 'look'; redraw(); } },
    { label: tp('Copy', '複製'), shortcut: 'Ctrl+C', run: copyEls }, { label: tp('Cut', '剪下'), shortcut: 'Ctrl+X', run: () => { copyEls(); remove(); } },
    ...(w.clip.length ? [{ label: tp('Paste', '貼上'), shortcut: 'Ctrl+V', run: paste }] : []),
    { label: tp('Duplicate', '整多個'), shortcut: 'Ctrl+D', run: duplicate },
    { label: tp('Move up', '移上'), shortcut: 'Alt+ArrowUp', run: () => step(-1) }, { label: tp('Move down', '移落'), shortcut: 'Alt+ArrowDown', run: () => step(1) },
    ...(up ? [{ label: tp('Choose what holds it', '揀外面嗰個'), shortcut: 'Escape', run: () => pick(up.id) }] : []),
    { label: tp('Put in a row', '放入一行'), run: () => wrap('row') }, { label: tp('Put in a stack', '放入一疊'), run: () => wrap('stack') }, { label: tp('Put in a card', '放入卡片'), run: () => wrap('card') },
    ...(c.kids?.length ? [{ label: tp('Take the box away, keep what is in it', '拆走個盒，留低入面嘅嘢'), run: unwrap }] : []),
    { label: tp('Keep as my own element', '收做自己嘅元素'), run: () => void promptText(tp('What is it called?', '叫咩名？'), nameOf(c, words)).then((n) => { if (n?.trim()) change('Kept an element', () => { w.site!.parts.push({ ...copyOf(c), name: n.trim() }); }); }) },
    { label: c.hidden ? tp('Put it in the site', '放返入網站') : tp('Leave it out', '唔放入網站'), run: () => change('Changed showing', () => { c.hidden = !c.hidden || undefined; }) },
    { label: tp('Delete', '刪除'), shortcut: 'Delete', run: remove },
  ] : [
    ...(w.clip.length ? [{ label: tp('Paste', '貼上'), shortcut: 'Ctrl+V', run: paste }] : []),
    { label: tp('Add a section', '加一段'), run: () => addKind('section') }, { label: tp('Undo', '還原'), shortcut: 'Ctrl+Z', run: undo }, { label: tp('Redo', '重做'), shortcut: 'Ctrl+Y', run: redo },
  ];
  contextMenu(x, y, items);
}

function keys(e: KeyboardEvent): void {
  const t = e.composedPath()[0] as HTMLElement;
  if (t.isContentEditable || t.closest?.('input, textarea, md-outlined-text-field, mr-select, [role=menu]')) return;
  const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), c = chosen();
  const run = ctrl && k === 'z' ? (e.shiftKey ? redo : undo) : ctrl && k === 'y' ? redo : ctrl && k === 's' ? () => void flush() : !c && !(ctrl && k === 'v') ? undefined
    : ctrl && k === 'c' ? copyEls : ctrl && k === 'x' ? () => { copyEls(); remove(); } : ctrl && k === 'v' ? paste : ctrl && k === 'd' ? duplicate
    : k === 'delete' || k === 'backspace' ? remove : e.altKey && k === 'arrowup' ? () => step(-1) : e.altKey && k === 'arrowdown' ? () => step(1)
    : k === 'escape' ? () => pick(find(lists(), c!.id)?.path.at(-1)?.id ?? '')
    : !e.altKey && !ctrl && (k === 'arrowdown' || k === 'arrowup') && !t.closest?.('button') ? () => { const l = all(lists()), i = l.findIndex((x) => x.id === c!.id) + (k === 'arrowdown' ? 1 : -1); if (l[i]) pick(l[i].id); } : undefined;
  if (run) { e.preventDefault(); e.stopPropagation(); run(); }
}

function studio(id: string, sub: string): TemplateResult {
  const s = w.site!;
  const base = `#/tools/web/${id}`;
  const bar = html`<header class="wb-top"><a class="t-back" href="#/tools/web" aria-label=${tp('All sites', '所有網站')}>${icon('arrow_back')}</a><h1>${s.name}</h1>
    <span class="muted" role="status">${!canAct() ? tp('Kept until this page closes', '閂頁就冇') : w.error ? w.error : w.saved ? tp('Saved', '儲存咗') : tp('Saving', '儲存緊')}</span>
    <nav class="sub-tabs" aria-label=${tp('The site', '網站')}>${([['', tp('Build', '砌')], ['versions', tp('Versions', '版本')], ['host', tp('Host it', '放上去')]] as const).filter(([x]) => x !== 'versions' || canAct()).map(([x, n]) => html`<a href=${x ? `${base}/${x}` : base} class=${sub === x ? 'active' : ''} aria-current=${sub === x ? 'page' : 'false'}>${n}</a>`)}</nav></header>`;
  if (sub === 'host') return html`<div class="wb" data-no-draft>${bar}${hostPage()}</div>`;
  if (sub === 'versions') return html`<div class="wb" data-no-draft>${bar}${versions()}</div>`;
  const LEFT: [string, string, () => TemplateResult][] = [['blocks', tp('Elements', '元素'), blocks], ['layers', tp('Layers', '圖層'), layers], ['pages', tp('Pages', '頁'), pages], ['look', tp('Theme', '主題'), lookPanel], ['data', tp('Data', '資料'), dataPanel], ['history', tp('History', '紀錄'), historyPanel]];
  return html`<div class="wb" data-no-draft @keydown=${keys}>${bar}
    <div class="wb-bar">${widths()}${iconBtn('undo', tp('Undo', '還原'), undo, w.now < 1)}${iconBtn('redo', tp('Redo', '重做'), redo, w.now >= w.steps.length - 1)}
      ${s.pages.length > 1 ? select(tp('Page', '頁'), page().id, s.pages.map((p): [string, string] => [p.id, p.name]), (v) => { w.page = v; w.picked = []; redraw(); }, 'wb-page') : nothing}
      ${s.look.dark === 'yes' ? iconBtn(w.dark ? 'light_mode' : 'dark_mode', w.dark ? tp('Show it light', '睇淺色') : tp('Show it dark', '睇深色'), () => { w.dark = !w.dark; redraw(); }) : nothing}
      ${btn(w.preview ? tp('Back to building', '返去砌') : tp('Try it', '試吓'), () => { w.preview = !w.preview; redraw(); }, { kind: w.preview ? 'filled' : 'outlined', icon: w.preview ? 'edit' : 'play_arrow' })}</div>
    <div class="wb-main ${w.preview ? 'trying' : ''}">
      ${w.preview ? nothing : html`<aside class="wb-left"><div class="wb-tabs" role="tablist">${LEFT.map(([k, n]) => html`<button type="button" role="tab" aria-selected=${String(w.left === k)} @click=${() => { w.left = k; redraw(); }}>${n}</button>`)}</div><div class="wb-body" data-key=${w.left}>${(LEFT.find(([k]) => k === w.left) ?? LEFT[0])[2]()}</div></aside>`}
      <div class="wb-stage"><site-canvas tabindex="0" aria-label=${tp('The page', '頁面')} .site=${s} .page=${page()} .editing=${!w.preview} .dark=${w.dark} .width=${w.width === 'phone' ? 390 : w.width === 'tablet' ? 768 : 0} .picked=${[...w.picked]} .onMenu=${menu} data-redraw=${draw()}
        @go=${(e: CustomEvent<string>) => { const p = s.pages.find((x) => x.path === e.detail); if (p) { w.page = p.id; redraw(); } }}></site-canvas></div>
      ${w.preview ? nothing : html`<aside class="wb-right"><div class="wb-body">${inspector(chosen())}</div></aside>`}
    </div></div>`;
}

export function view(params: string[]): TemplateResult {
  const id = params[0];
  if (!id) { void flush(); return home(); }
  if (w.site && w.id === id) return studio(id, params[1] ?? '');
  if (!canAct()) return html`${head(tp('Web app builder', '網站整作台'), '')}${note('warn', tp('That site is no longer here.', '呢個網站唔喺度喇。'))}`;
  return load(`web:open:${id}`, async () => { await flush(); openSite(id, read(await ask({ op: 'site-read', id }))); return true; }, () => (w.site && w.id === id ? studio(id, params[1] ?? '') : (queueMicrotask(() => refresh(`web:open:${id}`)), html``)));
}
