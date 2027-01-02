// Looking at a file without taking it out: pictures, video, sound, PDF, text that can be changed, and a
// preview of every other kind (see preview/). It covers the window, and the arrows go to the next one.
import { nothing, render, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, iconBtn, plain, progress } from '../c';
import { tp } from '../i18n';
import { zh } from '../cantonese';
import { confirm, contextMenu, toast } from '../ui';
import { bytes } from '../kit/format';
import { onTop } from '../layers';
import { veil } from './veil';
import { call, Item } from './client';
import { blobOf } from './thumb';
import { canEdit } from '../docs/engine';
import { hands, lookStyle, plainLook, turn as turnIt, zoomTo } from './zoom';
import { extOf, iconFor, mimeOf, shows, Shows, toneFor } from './kinds';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { encodeBase64 } from '../tools/bytes';
import { safeHtml } from './preview/doc';
import { leftOut, notDrawn, Page, unwrapped } from './preview/limit';
import { draw as drawPreview, Drawing, frame, sheets } from './preview/draw';
import type { Preview } from './preview/load';
import { slow } from './preview/slow';
import { source, told, tooLarge } from './preview/source';
import { boxed, keepEndings } from './preview/eol';
import css from '../styles/preview.css?inline';

const BLOB_MOST = 900 << 20, SVG_MOST = 8 << 20, MARKDOWN_MOST = 1 << 20, MARKDOWN_TIME = 5000;
type Shown = { url?: string; text?: string; preview?: Preview; how?: Shows; borrowed?: boolean; wrong?: string };
const BORROW: Record<string, 'heic' | 'tiff' | 'mkv'> = { heic: 'heic', heif: 'heic', tif: 'tiff', tiff: 'tiff', mkv: 'mkv' };
let host: HTMLElement | null = null;
/** What is on screen, and how to end it without asking. With `keep`, text that was typed is saved first. */
let now: { id: () => string; end: (keep: boolean) => Promise<void> } | undefined;
export const endView = async (which: (id: string) => boolean, keep: boolean): Promise<void> => { if (host && now && which(now.id())) await now.end(keep); };
// Saves still on their way, by file. A file is not read, and not saved again, until the one before has landed.
const saving = new Map<string, Promise<void>>();
// A drawing could hold a script, so its address is not served; as the source of a picture it stays harmless.
const direct = (x: Item, version?: string): string | undefined => (/svg/.test(mimeOf(x.name)) ? undefined : (globalThis as any).materialStorage?.storage?.url?.(x.id, version, mimeOf(x.name)));

export function view(first: Item, others?: Item[], writing = false, version?: string): void {
  if (host) return;
  if (!document.getElementById('preview-css')) document.head.append(Object.assign(document.createElement('style'), { id: 'preview-css', textContent: css }));
  const near = others?.filter((x) => x.kind === 'file') ?? [], list = near.some((x) => x.id === first.id) ? near : [first]; let x = first, shown: Shown | null = null, edit = writing, draft: string | null = null, look = plainLook(), playing = false, timer: ReturnType<typeof setInterval> | undefined, turn = 0;
  const box = (host = document.createElement('div')); box.className = 'f-viewer'; document.body.append(box); const app = document.getElementById('app'), before = document.activeElement as HTMLElement | null; app?.setAttribute('inert', '');
  // Asked twice at every key, so the text as the box holds it is worked out once.
  let held: { from: string; as: string } | undefined;
  const inBox = (from: string) => (held?.from === from ? held : (held = { from, as: boxed(from) })).as;
  const dirty = () => draft !== null && draft !== inBox(shown?.text ?? '');
  // A dialog opened from here: it lies above and has the keys.
  const covered = () => document.querySelector('.f-viewer ~ div > .scrim, .f-viewer ~ div > md-dialog[open], .f-viewer ~ div > .plain-dialog');
  const free = () => { if (shown?.url?.startsWith('blob:')) URL.revokeObjectURL(shown.url); };
  const close = async () => { if (dirty() && !(await confirm(tp('Leave without saving?', '唔儲存就走？'), tp('What you changed in this file is lost.', '你改過嘅嘢會冇咗。'), tp('Leave', '走')))) return; end(); };
  const end = () => { clearInterval(timer); turn++; free(); down(); box.remove(); host = null; now = undefined; if (!covered()) app?.removeAttribute('inert'); removeEventListener('keydown', key, true); if (before?.isConnected) before.focus(); };
  // The files are about to be locked: nobody can be asked, so what was typed is kept as a new version first.
  const down = onTop(box, () => void close(), () => { const id = x.id; if (dirty()) save(true); const job = saving.get(id); end(); return job; });
  const say = (e: unknown) => zh((e as Error).message) ?? String((e as Error).message ?? e);
  async function open(how: Shows): Promise<Shown> {
    if (how === 'picture' || how === 'video' || how === 'audio' || how === 'pdf') {
      if (!x.size) return { preview: { as: 'empty' } };
      // A drawing is given as data: it can then never run as a page of this app.
      if (extOf(x.name) === 'svg') { if (x.size > SVG_MOST) throw tooLarge(SVG_MOST); return { url: `data:image/svg+xml;base64,${encodeBase64(await call<Uint8Array>('read', { id: x.id, version: x.version }))}` }; }
      const u = direct(x, version); if (u) return { url: u };
      if (x.size > BLOB_MOST) throw tooLarge(BLOB_MOST);
      return { url: URL.createObjectURL(await blobOf(x, x.version)) };
    }
    const { load: read } = await import('./preview/load'), p = await read(source(x, x.version), how);
    if (p.as === 'again') { if (x.size > BLOB_MOST) throw tooLarge(BLOB_MOST); return { how: p.how, url: URL.createObjectURL(new Blob([(await call<Uint8Array>('read', { id: x.id, version: x.version })) as BlobPart], { type: mimeOf(p.name) })) }; }
    if (p.as === 'image') return { how: 'picture', url: p.url, preview: p };
    return { preview: p, text: p.as === 'text' ? p.text : undefined };
  }
  /** What is now known of a file takes the place of what the list said. */
  function know(now: Item): void {
    const i = list.findIndex((y) => y.id === now.id); if (i < 0) return;
    const next = { ...list[i], name: now.name, size: now.size, mtime: now.mtime, version: now.version };
    list[i] = next; if (x.id === now.id) x = next;
  }
  async function load(): Promise<void> {
    const mine = ++turn, gone = () => mine !== turn || !box.isConnected;
    free(); shown = null; draft = null; look = plainLook(); draw();
    let s: Shown;
    try {
      await saving.get(x.id); if (gone()) return;
      const now = await told(x.id, version); if (gone()) return;
      know(now); s = await open(shows(x.name));
    } catch (e) { s = { wrong: say(e) }; }
    if (gone()) { if (s.url?.startsWith('blob:')) URL.revokeObjectURL(s.url); return; } shown = s; draw();
  }
  /** The browser could not show it: a program on the computer may be able to turn it into something it can. */
  async function failed(why: string): Promise<void> {
    const from = BORROW[extOf(x.name)], mine = turn;
    if (!from || !shown || shown.borrowed) { shown = { wrong: why }; draw(); return; }
    free(); shown = null; draw();
    let s: Shown;
    try { const { borrow } = await import('./preview/borrow'); s = { url: await borrow(source(x, x.version), from), borrowed: true }; } catch (e) { s = { wrong: say(e) }; }
    if (mine !== turn || !box.isConnected) { if (s.url?.startsWith('blob:')) URL.revokeObjectURL(s.url); return; } shown = s; draw();
  }
  const step = async (by: number) => { const i = list.findIndex((y) => y.id === x.id), n = list[(i + by + list.length) % list.length]; if (!n || n.id === x.id) return; if (dirty() && !(await confirm(tp('Leave without saving?', '唔儲存就走？'), tp('What you changed in this file is lost.', '你改過嘅嘢會冇咗。'), tp('Leave', '走')))) return; edit = false; x = list.find((y) => y.id === n.id) ?? n; void load(); };
  // The text and the file are taken when Save is pressed. A save that ends after the person went elsewhere
  // touches neither what is on screen nor what is typed there.
  const save = (unasked = false) => {
    if (draft === null || !writable() || shown?.preview?.as !== 'text' || (!dirty() && !saving.has(x.id))) return;
    const id = x.id, name = x.name, at = turn, sent = draft, bom = !!shown.preview.bom, text = keepEndings(shown.text!, sent), seen = x;
    const job = (saving.get(id) ?? Promise.resolve()).then(async () => {
      try {
        // The version this was typed over: the one read, or the one the save before this made.
        const base = (list.find((y) => y.id === id) ?? seen).version;
        if (!unasked && (await told(id)).version !== base && !(await confirm(tp('Changed somewhere else', '喺第二度改過'), tp(`“${name}” was changed after it was opened here. Save your text as the newest version? The other one is kept.`, `“${name}” 喺呢度打開之後俾人改過。將你嘅文字儲存做最新版本？另一個照留。`), tp('Save', '儲存')))) return;
        await call('write', { id, text: bom ? `\ufeff${text}` : text });
        const now = await told(id).catch(() => null); if (now) know(now);
        toast(tp('Saved as a new version', '儲存做新版本'));
        if (at !== turn || !box.isConnected) return;
        shown = { text, preview: { as: 'text', text, editable: true, bom } }; if (draft === sent) draft = null; draw();
      } catch (e) { toast(veil.on ? say(e) : `${seen.in ? '' : `${name}: `}${say(e)}`, { tone: 'error' }); }
    }).finally(() => { if (saving.get(id) === job) saving.delete(id); });
    saving.set(id, job);
  };
  const writable = () => !version && shown?.text !== undefined && shown.preview?.as === 'text' && shown.preview.editable;
  const drawing = (): Drawing => ({ name: x.name, redraw: () => draw(), onKey: (e) => { if (e.key === 'Escape' || e.ctrlKey || e.metaKey) key(e); } });
  function body(): TemplateResult {
    if (!shown) return html`<div class="f-wait" role="status">${progress()}<p>${tp('Opening the lock', '開緊鎖')}</p></div>`;
    if (shown.wrong) return none(shown.wrong);
    const how = shown.how ?? shows(x.name);
    if (how === 'picture' && shown.url) return html`<div class="f-canvas" @wheel=${hand.wheel} @pointerdown=${hand.down} @pointermove=${hand.move} @pointerup=${hand.up} @pointercancel=${hand.up}><img draggable="false" alt=${x.name} src=${shown.url} style=${lookStyle(look)} @error=${() => void failed(tp('This picture cannot be shown here: it is damaged, or of a kind this app does not know.', '呢張圖呢度開唔到：可能壞咗，或者呢度唔識呢種。'))}></div>`;
    if (how === 'video' && shown.url) return html`<video controls autoplay src=${shown.url} @error=${() => void failed(tp('This video cannot be played here: it is damaged, or of a kind this app does not know.', '呢段影片呢度播唔到：可能壞咗，或者呢度唔識呢種。'))}></video>`;
    if (how === 'audio' && shown.url) return html`<div class="f-sound"><span class="f-ic big" data-tone=${toneFor(x)}>${icon('headphones')}</span><strong data-user-text>${x.name}</strong><audio controls autoplay src=${shown.url} @error=${() => void failed(tp('This sound cannot be played here.', '呢段聲呢度播唔到。'))}></audio></div>`;
    if (how === 'pdf' && shown.url) return html`<iframe title=${x.name} src=${shown.url}></iframe>`;
    if (shown.text !== undefined && shown.preview?.as === 'text') {
      const p = shown.preview, now = draft ?? shown.text, ext = extOf(x.name);
      if (edit && writable()) return html`<textarea class="f-edit" spellcheck="true" style=${unwrapped(shown.text) ? 'white-space:pre;overflow-wrap:normal' : nothing} aria-label=${x.name} .value=${now} @input=${(e: Event) => { const was = dirty(); draft = (e.target as HTMLTextAreaElement).value; if (was !== dirty()) draw(); }}></textarea>`;
      if (/^(md|markdown)$/.test(ext) && now.trim() && now.length <= MARKDOWN_MOST) return rich(now, p.note);
      if ((ext === 'csv' || ext === 'tsv') && now.trim()) { const t = table(now, ext === 'tsv' ? '\t' : ',', !!p.cut); if (t) return t; }
      return drawPreview(draft === null ? p : { ...p, text: draft, lines: undefined }, drawing());
    }
    return shown.preview ? drawPreview(shown.preview, drawing()) : none(tp('This kind of file has no preview here.', '呢種檔案冇得預覽。'));
  }
  // Comma and tab separated text is drawn as a table; what cannot be read as one stays text.
  let parsed: { text: string; sep: string; view: Extract<Preview, { as: 'sheet' }> | null } | undefined, toTable: typeof import('./preview/load').textSheet | undefined;
  function table(text: string, sep: string, partial: boolean): TemplateResult | null {
    if (!toTable) { void import('./preview/load').then((m) => { toTable = m.textSheet; if (host) draw(); }); return html`<div class="f-wait">${progress()}</div>`; }
    if (parsed?.text !== text || parsed.sep !== sep) {
      try {
        const sheet = toTable(text, sep, partial), note = [sheet.more ? tp('Only the first rows and columns are shown.', '淨係顯示開頭嘅行同欄。') : '', sheet.over ? leftOut() : ''].filter(Boolean).join(' ');
        parsed = { text, sep, view: { as: 'sheet', sheets: [sheet], on: 0, note: note || undefined } };
      } catch { parsed = { text, sep, view: null }; }
    }
    return parsed.view && sheets(parsed.view, drawing());
  }
  // Markdown is set out in a worker: some texts would keep it busy for hours, and those stay as written.
  let set: { md: string; html?: string; over?: boolean; undrawn?: number; failed?: boolean } | undefined;
  function rich(md: string, note?: string): TemplateResult {
    if (set?.md !== md) {
      const mine: NonNullable<typeof set> = (set = { md });
      void slow<Page>({ name: 'markdown', args: [md] }, MARKDOWN_TIME).then((page) => { mine.html = safeHtml(page.html); mine.over = page.over; mine.undrawn = page.undrawn; }, () => { mine.failed = true; }).then(() => { if (host && set === mine) draw(); });
    }
    if (set.failed) return drawPreview({ as: 'text', text: md, editable: false, note: tp('This text takes too long to set out, so it is shown as written.', '呢篇文字排版要太耐，照原樣顯示。') }, drawing());
    if (set.html === undefined) return html`<div class="f-wait">${progress()}</div>`;
    const said = [note, set.undrawn ? notDrawn(set.undrawn) : '', set.over ? leftOut() : ''].filter(Boolean).join(' ');
    return html`<div class="pv pv-fill">${said ? html`<p class="pv-note">${said}</p>` : nothing}${frame(x.name, set.html, drawing())}</div>`;
  }
  const none = (why: string) => html`<div class="f-sound"><span class="f-ic big" data-tone=${toneFor(x)}>${icon(iconFor(x))}</span><strong data-user-text>${x.name}</strong><p>${why}</p>${btn(tp('Download', '下載'), async () => (await import('./actions')).download([x]), { icon: 'download' })}</div>`;
  const canvas = () => box.querySelector<HTMLElement>('.f-canvas');
  const hand = hands(() => look, () => draw(), (by) => void step(by));
  const closer = () => html`${iconBtn('zoom_out', tp('Smaller', '縮細'), () => { zoomTo(look, look.zoom / 1.4, canvas()); draw(); })}${iconBtn('zoom_in', tp('Larger', '放大'), () => { zoomTo(look, look.zoom * 1.4, canvas()); draw(); })}${iconBtn('rotate_right', tp('Turn', '轉'), () => { turnIt(look, canvas()); draw(); })}${list.length > 1 ? iconBtn(playing ? 'pause' : 'slideshow', playing ? tp('Stop the slides', '停止播放') : tp('Play as slides', '幻燈片播放'), slides) : nothing}`;
  const slides = () => { playing = !playing; clearInterval(timer); if (playing) timer = setInterval(() => void step(1), 5000); draw(); };
  /** The editor is a page of the app, so this window makes way for it. */
  const toEditor = () => { const { id } = x; void close().then(() => { if (!host) location.hash = `#/doc/${id}`; }); };
  // The same list as everywhere, less what opens or shows it (it is open, and the editor has its button) and with
  // “Details” leading to the panel behind.
  function menu(a: typeof import('./actions')) {
    const mine = x;
    return a.menuFor([mine], 'list').filter((i) => !['open_in_full', 'preview', 'edit_document'].includes(i.icon!)).map((i) => (i.icon !== 'info' ? i : { ...i, run: () => void close().then(async () => { if (host) return; (await import('./pick')).set([mine.id]); a.details(true, mine); }) }));
  }
  /** On a phone the buttons of a picture stand under it, near the thumb, so that the ones at the top fit. */
  const small = () => typeof matchMedia === 'function' && matchMedia('(max-width: 700px)').matches;
  function draw(): void {
    const how = shown?.how ?? shows(x.name), i = list.findIndex((y) => y.id === x.id), text = writable();
    render(html`<div class="f-view" role="dialog" aria-modal="true" aria-label=${x.name} tabindex="-1">
      <header>${iconBtn('arrow_back', tp('Close', '閂'), () => void close())}<span class="f-ic" data-tone=${toneFor(x)}>${icon(iconFor(x))}</span><strong class="f-name" data-user-text>${x.name}</strong><small>${bytes(x.size)}${list.length > 1 ? `, ${i + 1} / ${list.length}` : ''}</small><span class="f-gap"></span>
        ${how === 'picture' && !small() ? closer() : nothing}
        ${text ? (edit ? html`${dirty() ? btn(tp('Save', '儲存'), () => void save(), { icon: 'save' }) : nothing}${iconBtn('visibility', tp('Read', '閱讀'), () => { edit = false; draw(); })}` : iconBtn('edit', tp('Change the text', '改文字'), () => { edit = true; draw(); })) : nothing}
        ${canEdit(x.name) && !version && !x.trash ? iconBtn('edit_document', tp('Open in Material Docs', '用 Material Docs 打開'), toEditor) : nothing}
        ${iconBtn('download', tp('Download', '下載'), async () => (await import('./actions')).download([x]))}${iconBtn('swap_horiz', tp('Download as…', '下載做…'), async () => (await import('./actions')).downloadAs([x]))}${iconBtn('more_vert', tp('More', '更多'), async (e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(), actions = await import('./actions'); contextMenu(r.left, r.bottom, menu(actions)); })}</header>
      <div class="f-stage">${list.length > 1 && !edit ? html`<button class="f-turn left" aria-label=${tp('The one before', '上一個')} @click=${() => void step(-1)}>${plain() ? '<' : icon('chevron_left')}</button>` : nothing}${body()}${list.length > 1 && !edit ? html`<button class="f-turn right" aria-label=${tp('The next one', '下一個')} @click=${() => void step(1)}>${plain() ? '>' : icon('chevron_right')}</button>` : nothing}</div>${how === 'picture' && small() ? html`<div class="f-closer">${closer()}</div>` : nothing}</div>`, box);
  }
  const key = (e: KeyboardEvent) => { if (covered() || document.querySelector('.context-menu')) return; const typing = (e.target as HTMLElement).matches?.('textarea, input, [role="tab"], .pv-scroll, .f-code'); if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); void close(); } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void save(); } else if (!typing && e.key === 'ArrowRight') void step(1); else if (!typing && e.key === 'ArrowLeft') void step(-1); else if (!typing && e.key === ' ' && list.length > 1 && (shown?.how ?? shows(x.name)) === 'picture') { e.preventDefault(); slides(); } };
  now = { id: () => x.id, end: async (keep) => { if (!box.isConnected) return; if (!keep) { end(); return; } if (dirty()) { save(); await saving.get(x.id); } } };
  addEventListener('keydown', key, true); void load(); box.querySelector<HTMLElement>('.f-view')?.focus();
}
