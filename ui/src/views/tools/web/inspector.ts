// Everything that can be set about the chosen element, beside the page: what it says, how it looks
// at each width, and what it is for people who cannot see it.
import { richField } from '../../../rich/box';
import { nothing, TemplateResult } from 'lit';
import { html } from '../../../words';
import { tp } from '../../../i18n';
import { btn, iconBtn, select, textField, toggle } from '../../../c';
import { newSearch, searchBox, filterBy } from '../../../regex/search-box';
import { redraw } from '../../../load';
import { toast } from '../../../ui';
import { note, seg, drop } from '../parts';
import { colourButton } from '../../../personal/picker';
import { El, State } from '../../../web/model';
import { Field, kindOf, Pair } from '../../../web/library';
import { change, setCss, setOn, w } from './state';

type Prop = { key: string; label: Pair; as?: 'colour' | 'choice'; choices?: [string, Pair][]; hint?: string; box?: boolean };
const p = (key: string, en: string, yue: string, hint?: string): Prop => ({ key, label: [en, yue], hint });
const c = (key: string, en: string, yue: string, ...o: [string, string, string][]): Prop => ({ key, label: [en, yue], as: 'choice', choices: [['', ['As it is', '唔改']], ...o.map(([v, a, b]): [string, Pair] => [v, [a, b]])] });
const k = (key: string, en: string, yue: string): Prop => ({ key, label: [en, yue], as: 'colour' });
const box = (x: Prop): Prop => ({ ...x, box: true });
export const LOOKS: [Pair, Prop[]][] = [
  [['Arrange', '排位'], [
    c('display', 'Shown as', '點樣顯示', ['block', 'Block', '方塊'], ['flex', 'Row or stack', '一行或者一疊'], ['grid', 'Grid', '格仔'], ['none', 'Not shown', '唔顯示']),
    box(c('flex-direction', 'Direction', '方向', ['row', 'Side by side', '並排'], ['column', 'One under another', '由上至下'], ['row-reverse', 'Side by side, turned round', '並排，倒轉'], ['column-reverse', 'Under another, turned round', '由下至上'])),
    box(c('justify-content', 'Along the line', '順住條線', ['flex-start', 'Start', '頭'], ['center', 'Middle', '中間'], ['flex-end', 'End', '尾'], ['space-between', 'Spread out', '攤開'])),
    box(c('align-items', 'Across the line', '橫過條線', ['stretch', 'Stretch', '拉長'], ['flex-start', 'Start', '頭'], ['center', 'Middle', '中間'], ['flex-end', 'End', '尾'])),
    box(p('grid-template-columns', 'Grid columns', '格仔欄', '1fr 2fr')), box(p('gap', 'Gap between', '中間隔幾遠', '24px')),
    box(c('flex-wrap', 'When a line is full', '一行擺滿咗', ['wrap', 'Go to the next', '去下一行'], ['nowrap', 'Squeeze', '迫埋'])),
    p('grid-column', 'Place in the grid', '喺格仔邊度', 'span 2'), p('order', 'Order', '次序', '1'), p('flex', 'Share of the space', '佔幾多位', '1 1 200px'),
    c('align-self', 'Its own place', '自己企邊', ['flex-start', 'Start', '頭'], ['center', 'Middle', '中間'], ['flex-end', 'End', '尾'], ['stretch', 'Stretch', '拉長'])]],
  [['Size and space', '大細同空位'], [
    p('width', 'Width', '闊', '50%'), p('max-width', 'Not wider than', '最闊', '640px'), p('min-width', 'Not narrower than', '最窄', '200px'), p('height', 'Height', '高', 'auto'), p('min-height', 'At least this high', '最少幾高', '320px'), p('max-height', 'At most this high', '最多幾高', '600px'),
    p('padding', 'Space inside', '入面留位', '24px'), p('padding-block', 'Space above and below, inside', '入面上下留位', '48px'), p('padding-inline', 'Space at the sides, inside', '入面左右留位', '24px'), p('margin', 'Space around', '外面留位', '0 auto'), p('margin-block', 'Space above and below', '外面上下留位', '24px'),
    c('overflow', 'What does not fit', '擺唔落嘅', ['hidden', 'Is cut', '剪走'], ['auto', 'Scrolls', '可以捲']), p('aspect-ratio', 'Shape', '比例', '16 / 9'), c('object-fit', 'Picture in its frame', '圖同框', ['cover', 'Fills it', '填滿'], ['contain', 'Fits in it', '放得晒'])]],
  [['Words', '文字'], [
    k('color', 'Colour', '顏色'), p('font-size', 'Size', '大細', '1.25rem'), c('font-weight', 'Weight', '粗幼', ['400', 'Normal', '普通'], ['500', 'Medium', '中'], ['600', 'Strong', '粗'], ['700', 'Bold', '好粗'], ['800', 'Heavy', '超粗']), p('font-family', 'Typeface', '字體', 'Georgia, serif'), p('line-height', 'Line height', '行高', '1.5'), p('letter-spacing', 'Between letters', '字距', '0.02em'),
    c('text-align', 'Lined up', '對齊', ['start', 'Start', '頭'], ['center', 'Middle', '中間'], ['end', 'End', '尾'], ['justify', 'Both sides', '兩邊']), c('text-transform', 'Letters', '大細楷', ['uppercase', 'CAPITALS', '全大楷'], ['lowercase', 'small', '全細楷'], ['capitalize', 'First Of Each', '字頭大楷']), c('font-style', 'Slant', '斜', ['italic', 'Slanted', '斜體'], ['normal', 'Upright', '企直']), c('text-decoration', 'Line', '間線', ['underline', 'Under', '底線'], ['line-through', 'Through', '刪除線'], ['none', 'None', '冇'])]],
  [['Surface', '表面'], [
    k('background', 'Background', '背景'), p('border', 'Border', '邊框', '1px solid var(--line)'), p('border-radius', 'Round corners', '圓角', '16px'), p('box-shadow', 'Shadow', '影', '0 8px 24px rgb(0 0 0 / .15)'), p('opacity', 'How solid', '幾實', '0.8'), p('transform', 'Turned or moved', '轉或者移', 'rotate(2deg)'), p('filter', 'Filter', '濾鏡', 'grayscale(1)'), p('backdrop-filter', 'Filter behind it', '後面嘅濾鏡', 'blur(12px)'), p('transition', 'Change slowly', '慢慢變', 'all .2s')]],
  [['Position', '位置'], [
    c('position', 'Stays', '點停', ['relative', 'In its place', '原位'], ['sticky', 'At the edge while scrolling', '捲嗰陣黐邊'], ['absolute', 'Free, in its box', '喺個盒入面自由放'], ['fixed', 'Free, in the window', '喺視窗入面自由放']), p('top', 'From the top', '離頂', '0'), p('right', 'From the right', '離右', '0'), p('bottom', 'From the bottom', '離底', '0'), p('left', 'From the left', '離左', '0'), p('z-index', 'In front of', '前後', '1')]],
];
const TOKENS: [string, Pair][] = [['var(--main)', ['Main colour', '主色']], ['var(--ink)', ['Ink', '字色']], ['var(--soft)', ['Soft ink', '淡字色']], ['var(--paper)', ['Paper', '底色']], ['var(--card)', ['Card', '卡片色']], ['var(--line)', ['Line', '線色']], ['transparent', ['None', '冇']]];
const find = newSearch();
export const words = (x: Pair): string => tp(x[0], x[1]);

export function colour(label: string, value: string, set: (v: string) => void, tokens = true): TemplateResult {
  const hex = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value) ? value : (w.site?.look[({ 'var(--main)': 'main', 'var(--ink)': 'ink', 'var(--soft)': 'soft', 'var(--paper)': 'paper', 'var(--card)': 'card', 'var(--line)': 'line' } as Record<string, string>)[value]] ?? '#ffffff').slice(0, 7);
  return html`<div class="wb-colour">${textField(label, value, set)}${colourButton({ title: label, text: '', value: value === 'transparent' ? '' : hex, alpha: tokens, onPick: set, onReset: tokens ? () => set('') : undefined })}
    ${tokens ? html`<div class="wb-swatches" role="group" aria-label=${tp('Colours of this site', '呢個網站嘅顏色')}>${TOKENS.map(([v, n]) => html`<button type="button" title=${words(n)} aria-label=${words(n)} aria-pressed=${String(value === v)} style="--c:${v === 'transparent' ? 'transparent' : w.site?.look[v.slice(6, -1)] ?? v}" @click=${() => set(v)}></button>`)}</div>` : nothing}</div>`;
}

function field(e: El, f: Field): TemplateResult {
  const label = words(f.label), v = e.set[f.key] ?? '', help = f.help && words(f.help), set = (x: string) => setOn(e, f.key, x);
  if (f.as === 'choice') return select(label, v, f.choices!.map(([a, b]): [string, string] => [a, words(b)]), set, `wb-${f.key}`);
  if (f.as === 'switch') return toggle(label, v === 'yes', (on) => set(on ? 'yes' : 'no'), help);
  if (f.as === 'data') return html`${select(label, v, [['', tp('None yet', '未揀')], ...Object.keys(w.site!.data).map((n): [string, string] => [n, n])], set, `wb-${f.key}`)}<p class="muted">${help}${v && w.site!.data[v]?.[0] ? ` ${Object.keys(w.site!.data[v][0]).map((n) => `{{${n}}}`).join(' ')}` : ''}</p>`;
  if (f.as === 'page') { const inside = v.startsWith('page:'); return html`${select(label, inside ? v : 'web', [...w.site!.pages.map((x): [string, string] => [`page:${x.id}`, x.name]), ['web', tp('A web address or #name', '網址或者 #名')]], (x) => set(x === 'web' ? '#' : x), `wb-${f.key}`)}${inside ? nothing : textField(tp('Address', '網址'), v, set)}`; }
  if (f.as === 'picture') return html`${textField(label, v.startsWith('data:') ? tp('A picture from this computer', '呢部電腦嘅圖') : v, (x) => set(x), { supporting: tp('A web address that starts with https, or drop a file', 'https 開頭嘅網址，或者放個檔案落嚟') })}${drop({ title: tp('Drop a picture', '放張圖落嚟'), sub: tp('It is kept in the site', '會收喺個網站度'), button: tp('Choose', '揀'), accept: 'image/*', files: ([x]) => void readPicture(x, set) })}`;
  if (f.as === 'formatted') return richField(label, v, set, { rows: 6, id: `wb-${f.key}`, supporting: help });
  return textField(label, v, set, { type: f.as === 'number' ? 'number' : 'text', multiline: f.as === 'long', rows: 5, supporting: help });
}
export async function readPicture(file: File, set: (v: string) => void): Promise<void> {
  if (!/^image\/(png|jpeg|gif|webp|svg\+xml)$/.test(file.type)) { toast(tp('That is not a picture a browser can show.', '呢個唔係瀏覽器顯示到嘅圖。'), { tone: 'error' }); return; }
  if (file.size > 8_000_000) { toast(tp('That picture is larger than 8 MB. Make it smaller first.', '張圖大過 8 MB，整細啲先。'), { tone: 'error' }); return; }
  const r = new FileReader(); r.onload = () => set(String(r.result)); r.readAsDataURL(file);
}

function look(e: El): TemplateResult {
  const states: [State, string][] = [['base', tp('Every size', '所有大細')], ['tablet', tp('Tablet', '平板')], ['phone', tp('Phone', '手機')], ['hover', tp('Pointer over it', '滑鼠喺上面')]];
  const css = e.css[w.at] ?? {}, base = e.css.base ?? {}, isBox = !!kindOf(e.kind)?.box;
  const row = (x: Prop) => {
    const label = words(x.label), v = css[x.key] ?? '', set = (n: string) => setCss(e, x.key, n);
    const under = w.at !== 'base' && base[x.key] ? tp(`Every size has ${base[x.key]}`, `所有大細用 ${base[x.key]}`) : '';
    const body = x.as === 'choice' ? select(label, v, [...x.choices!.map(([a, b]): [string, string] => [a, words(b)]), ...(v && !x.choices!.some(([a]) => a === v) ? [[v, v] as [string, string]] : [])], set, `wb-css-${x.key}`) : x.as === 'colour' ? colour(label, v, set) : textField(label, v, set, { placeholder: x.hint, supporting: under || undefined });
    return html`<div class="wb-prop ${v ? 'is-set' : ''}">${body}${v ? iconBtn('undo', tp(`Reset ${label}`, `還原${label}`), () => set('')) : nothing}</div>`;
  };
  const all = LOOKS.flatMap(([, list]) => list), got = filterBy(find, all, (x) => `${x.label.join(' ')} ${x.key}`, redraw).items;
  return html`${seg(tp('For', '用喺'), w.at, states.map(([s, n]) => [s, `${n}${Object.keys(e.css[s] ?? {}).length ? ' •' : ''}`]), (v) => { w.at = v as State; if (v !== 'hover') w.width = v as typeof w.width; redraw(); })}
    ${searchBox({ label: tp('Find a setting', '搵設定'), state: find, onChange: redraw, id: 'wb-find' })}
    ${LOOKS.map(([title, list], i) => { const here = list.filter((x) => got.includes(x) && (!x.box || isBox)); const set = here.filter((x) => css[x.key]).length; return here.length ? html`<details class="wb-group" ?open=${i < 2 && !find.text || !!find.text || set > 0}><summary>${words(title)}${set ? html`<span class="t-badge">${set}</span>` : nothing}</summary><div>${here.map(row)}</div></details>` : nothing; })}`;
}

function access(e: El): TemplateResult {
  const ROLES: [string, string][] = [['', tp('By itself', '自動')], ...['banner', 'navigation', 'main', 'complementary', 'contentinfo', 'region', 'search', 'form', 'group', 'list', 'note', 'img', 'presentation'].map((r): [string, string] => [r, r])];
  return html`${textField(tp('Name in the layers', '圖層入面嘅名'), e.name ?? '', (v) => change('Changed name', () => { e.name = v || undefined; }), { supporting: tp('Buttons that show or hide an element use this name', '顯示或者收埋嘅按鈕用呢個名') })}
    ${select(tp('What it is', '佢係咩'), e.set.role ?? '', ROLES, (v) => setOn(e, 'role', v), 'wb-role')}
    ${textField(tp('Said by screen readers', '讀屏會讀'), e.set.aria ?? '', (v) => setOn(e, 'aria', v))}
    ${textField(tp('Name for links (#name)', '連結用嘅名（#name）'), e.set.id ?? '', (v) => setOn(e, 'id', v.replace(/[^\w-]/g, '')))}
    ${textField(tp('Classes for your own style', '自己樣式用嘅 class'), e.set.cls ?? '', (v) => setOn(e, 'cls', v))}
    ${textField(tp('More style, one a line', '更多樣式，一行一個'), Object.entries(e.css[w.at] ?? {}).map(([a, b]) => `${a}: ${b}`).join('\n'), () => {}, { multiline: true, rows: 5, id: 'wb-raw' })}
    ${btn(tp('Use these lines', '用呢啲行'), () => { const t = (document.getElementById('wb-raw') as HTMLInputElement).value; const css: Record<string, string> = {}; const bad: string[] = []; for (const l of t.split('\n').map((x) => x.trim().replace(/;$/, '')).filter(Boolean)) { const m = /^((?:--)?[a-z][a-z-]*)\s*:\s*([^{};<>]+)$/.exec(l); if (m) css[m[1]] = m[2].trim(); else bad.push(l); } if (bad.length) { toast(tp(`This line could not be read: ${bad[0]}`, `讀唔到呢行：${bad[0]}`), { tone: 'error' }); return; } change('Changed style', () => { if (Object.keys(css).length) e.css[w.at] = css; else delete e.css[w.at]; }); }, { kind: 'outlined' })}
    ${toggle(tp('Locked in place', '鎖死位置'), !!e.locked, (v) => change('Changed lock', () => { e.locked = v || undefined; }))}
    ${toggle(tp('Left out of the site', '唔放入網站'), !!e.hidden, (v) => change('Changed showing', () => { e.hidden = v || undefined; }))}`;
}

export function inspector(e: El | undefined): TemplateResult {
  if (!e) return note('plain', tp('Choose an element on the page to change it. Double-click words to write on the page.', '喺頁面揀樣嘢就改得。雙擊文字可以直接喺頁面打。'));
  const kind = kindOf(e.kind)!;
  return html`<h2 class="wb-what">${words(kind.name)}</h2>
    ${seg(tp('Settings', '設定'), w.right, [['content', tp('Content', '內容')], ['look', tp('Look', '樣')], ['more', tp('More', '更多')]], (v) => { w.right = v; redraw(); })}
    <div class="wb-fields" data-key=${`${e.id}-${w.right}-${w.at}`}>${w.right === 'look' ? look(e) : w.right === 'more' ? access(e) : kind.fields.length ? kind.fields.map((f) => field(e, f)) : note('plain', tp('This holds other elements. Drop some in it.', '呢個係用嚟裝其他嘢，放啲入去啦。'))}</div>`;
}
