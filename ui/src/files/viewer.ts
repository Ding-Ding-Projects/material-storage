// Looking at a file without taking it out: pictures, video, sound, PDF, text that can be changed, and
// documents. It covers the window, and the arrows go to the next one.
import { nothing, render, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, iconBtn, plain, progress } from '../c';
import { tp } from '../i18n';
import { zh } from '../cantonese';
import { confirm, contextMenu, toast } from '../ui';
import { bytes } from '../kit/format';
import { onTop } from '../layers';
import { call, Item } from './client';
import { blobOf } from './thumb';
import { extOf, iconFor, mimeOf, shows, toneFor } from './kinds';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { unsafeSVG } from 'lit/directives/unsafe-svg.js';
import { HIGHLIGHT_LIMIT, highlightLines } from '../highlight';

const TEXT_MOST = 5 << 20, BLOB_MOST = 900 << 20;
void unsafeSVG;
type Shown = { url?: string; text?: string; lines?: string[]; page?: TemplateResult; wrong?: string };
let host: HTMLElement | null = null;
// A drawing could hold a script, so its address is not served; as the source of a picture it stays harmless.
const direct = (x: Item, version?: string): string | undefined => (/svg/.test(mimeOf(x.name)) ? undefined : (globalThis as any).materialStorage?.storage?.url?.(x.id, version, mimeOf(x.name)));

export function view(first: Item, others?: Item[], writing = false, version?: string): void {
  if (host) return; const near = others?.filter((x) => x.kind === 'file') ?? [], list = near.some((x) => x.id === first.id) ? near : [first]; let x = first, shown: Shown | null = null, edit = writing, draft: string | null = null, zoom = 1, turned = 0, playing = false, timer: ReturnType<typeof setInterval> | undefined;
  const box = (host = document.createElement('div')); box.className = 'f-viewer'; document.body.append(box); const app = document.getElementById('app'), before = document.activeElement as HTMLElement | null; app?.setAttribute('inert', '');
  const dirty = () => draft !== null && draft !== shown?.text;
  const free = () => { if (shown?.url?.startsWith('blob:')) URL.revokeObjectURL(shown.url); };
  const close = async () => { if (dirty() && !(await confirm(tp('Leave without saving?', '唔儲存就走？'), tp('What you changed in this file is lost.', '你改過嘅嘢會冇咗。'), tp('Leave', '走')))) return; clearInterval(timer); free(); down(); box.remove(); host = null; app?.removeAttribute('inert'); removeEventListener('keydown', key, true); if (before?.isConnected) before.focus(); };
  const down = onTop(box, () => void close());
  async function load(): Promise<void> {
    const mine = x, how = shows(x.name); free(); shown = null; draft = null; zoom = 1; turned = 0; draw();
    let s: Shown = {};
    try {
      if (how === 'text' && x.size <= TEXT_MOST) { s.text = new TextDecoder().decode(await call<Uint8Array>('read', { id: x.id, version })); if (s.text.length < HIGHLIGHT_LIMIT && !['txt', 'log', ''].includes(extOf(x.name))) s.lines = await highlightLines(s.text, x.name).catch(() => undefined); }
      else if (how === 'office') s.page = await office(x, version);
      else if (how && how !== 'text') { const u = direct(x, version); if (u) s.url = u; else if (x.size <= BLOB_MOST) s.url = URL.createObjectURL(await blobOf(x, version)); }
    } catch (e) { s = { wrong: zh((e as Error).message) ?? String(e) }; }
    if (mine !== x || !host) { if (s.url?.startsWith('blob:')) URL.revokeObjectURL(s.url); return; } shown = s; draw();
  }
  const step = async (by: number) => { const i = list.findIndex((y) => y.id === x.id), n = list[(i + by + list.length) % list.length]; if (!n || n.id === x.id) return; if (dirty() && !(await confirm(tp('Leave without saving?', '唔儲存就走？'), tp('What you changed in this file is lost.', '你改過嘅嘢會冇咗。'), tp('Leave', '走')))) return; edit = false; x = n; void load(); };
  const save = async () => { if (draft === null) return; const text = draft; try { await call('write', { id: x.id, text }); shown = { text }; draft = null; toast(tp('Saved as a new version', '儲存做新版本')); draw(); } catch (e) { toast(zh((e as Error).message) ?? '', { tone: 'error' }); } };
  function body(): TemplateResult {
    const how = shows(x.name);
    if (!shown) return html`<div class="f-wait">${progress()}<p>${tp('Opening the lock', '開緊鎖')}</p></div>`;
    if (shown.wrong) return none(shown.wrong);
    if (how === 'picture' && shown.url) return html`<div class="f-canvas" @wheel=${(e: WheelEvent) => { if (!e.ctrlKey && zoom === 1) return; e.preventDefault(); zoom = Math.max(0.2, Math.min(12, zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15))); draw(); }} @dblclick=${() => { zoom = zoom === 1 ? 2.5 : 1; draw(); }}><img alt=${x.name} src=${shown.url} style=${`transform:rotate(${turned}deg) scale(${zoom})`} @error=${() => { shown = { wrong: tp('This kind of picture cannot be shown here.', '呢種圖呢度開唔到。') }; draw(); }}></div>`;
    if (how === 'video' && shown.url) return html`<video controls autoplay src=${shown.url} @error=${() => { shown = { wrong: tp('This kind of video cannot be played here.', '呢種影片呢度播唔到。') }; draw(); }}></video>`;
    if (how === 'audio' && shown.url) return html`<div class="f-sound"><span class="f-ic big" data-tone=${toneFor(x)}>${icon('headphones')}</span><strong data-user-text>${x.name}</strong><audio controls autoplay src=${shown.url}></audio></div>`;
    if (how === 'pdf' && shown.url) return html`<iframe title=${x.name} src=${shown.url}></iframe>`;
    if (shown.page) return html`<div class="f-paper">${shown.page}</div>`;
    if (shown.text !== undefined) return edit ? html`<textarea class="f-edit" spellcheck="true" aria-label=${x.name} .value=${draft ?? shown.text} @input=${(e: Event) => { const was = dirty(); draft = (e.target as HTMLTextAreaElement).value; if (was !== dirty()) draw(); }}></textarea>`
      : /^(md|markdown)$/.test(extOf(x.name)) ? html`<div class="f-paper">${rich(shown.text)}</div>` : html`<pre class="f-code" data-user-text>${shown.lines ? shown.lines.map((l) => html`<span>${unsafeHTML(l)}\n</span>`) : shown.text}</pre>`;
    return none(how === 'text' ? tp('This text is too long to show here.', '呢篇文太長，呢度顯示唔到。') : tp('This kind of file has no preview here.', '呢種檔案冇得預覽。'));
  }
  const none = (why: string) => html`<div class="f-sound"><span class="f-ic big" data-tone=${toneFor(x)}>${icon(iconFor(x))}</span><strong data-user-text>${x.name}</strong><p>${why}</p>${btn(tp('Download', '下載'), async () => (await import('./actions')).download([x]), { icon: 'download' })}</div>`;
  const slides = () => { playing = !playing; clearInterval(timer); if (playing) timer = setInterval(() => void step(1), 5000); draw(); };
  function draw(): void {
    const how = shows(x.name), i = list.findIndex((y) => y.id === x.id), text = shown?.text !== undefined && !version;
    render(html`<div class="f-view" role="dialog" aria-modal="true" aria-label=${x.name} tabindex="-1">
      <header>${iconBtn('arrow_back', tp('Close', '閂'), () => void close())}<span class="f-ic" data-tone=${toneFor(x)}>${icon(iconFor(x))}</span><strong class="f-name" data-user-text>${x.name}</strong><small>${bytes(x.size)}${list.length > 1 ? `, ${i + 1} / ${list.length}` : ''}</small><span class="f-gap"></span>
        ${how === 'picture' ? html`${iconBtn('zoom_out', tp('Smaller', '縮細'), () => { zoom = Math.max(0.2, zoom / 1.4); draw(); })}${iconBtn('zoom_in', tp('Larger', '放大'), () => { zoom = Math.min(12, zoom * 1.4); draw(); })}${iconBtn('rotate_right', tp('Turn', '轉'), () => { turned += 90; draw(); })}` : nothing}
        ${how === 'picture' && list.length > 1 ? iconBtn(playing ? 'pause' : 'slideshow', playing ? tp('Stop the slides', '停止播放') : tp('Play as slides', '幻燈片播放'), slides) : nothing}
        ${text ? (edit ? html`${dirty() ? btn(tp('Save', '儲存'), () => void save(), { icon: 'save' }) : nothing}${iconBtn('visibility', tp('Read', '閱讀'), () => { edit = false; if (draft !== null && shown) shown = { ...shown, text: shown.text, lines: undefined }; draw(); })}` : iconBtn('edit', tp('Change the text', '改文字'), () => { edit = true; draw(); })) : nothing}
        ${iconBtn('download', tp('Download', '下載'), async () => (await import('./actions')).download([x]))}${iconBtn('more_vert', tp('More', '更多'), async (e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(), { menuFor } = await import('./actions'); contextMenu(r.left, r.bottom, menuFor([x], 'list')); })}</header>
      <div class="f-stage">${list.length > 1 && !edit ? html`<button class="f-turn left" aria-label=${tp('The one before', '上一個')} @click=${() => void step(-1)}>${plain() ? '<' : icon('chevron_left')}</button>` : nothing}${body()}${list.length > 1 && !edit ? html`<button class="f-turn right" aria-label=${tp('The next one', '下一個')} @click=${() => void step(1)}>${plain() ? '>' : icon('chevron_right')}</button>` : nothing}</div></div>`, box);
  }
  const key = (e: KeyboardEvent) => { if (document.querySelector('.scrim, .context-menu')) return; const typing = (e.target as HTMLElement).matches?.('textarea, input'); if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); void close(); } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void save(); } else if (!typing && e.key === 'ArrowRight') void step(1); else if (!typing && e.key === 'ArrowLeft') void step(-1); else if (!typing && e.key === ' ' && list.length > 1 && shows(x.name) === 'picture') { e.preventDefault(); slides(); } };
  addEventListener('keydown', key, true); void load(); box.querySelector<HTMLElement>('.f-view')?.focus();
}
let toHtml: ((md: string) => string) | undefined;
function rich(md: string): TemplateResult { if (!toHtml) { void import('../rich/convert').then((m) => { toHtml = m.toHtml; host?.querySelector('.f-paper')?.replaceChildren(Object.assign(document.createElement('div'), { innerHTML: toHtml(md) })); }); return html``; } return html`${unsafeHTML(toHtml(md))}`; }
/** Word, Excel and the like, turned into a page by the same code as the converter. */
async function office(x: Item, version?: string): Promise<TemplateResult> {
  if (x.size > 60 << 20) throw new Error(tp('This document is too large to show here.', '呢份文件太大，呢度顯示唔到。'));
  const [{ convert }, { clean }] = await Promise.all([import('../tools/convert/convert'), import('../rich/clean')]), b = await call<Uint8Array>('read', { id: x.id, version }), r = convert(b, x.name, extOf(x.name), 'html');
  const page = new DOMParser().parseFromString(new TextDecoder().decode(r.bytes), 'text/html'); return html`${unsafeHTML(clean(page.body.innerHTML))}`;
}
