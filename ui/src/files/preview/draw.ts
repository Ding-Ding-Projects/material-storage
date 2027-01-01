// How each kind of preview looks. Everything from the file goes in as text, never as page code, except
// HTML that is cleaned first and then shown in a frame that may run and load nothing.
import { nothing, TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { html } from '../../words';
import { progress } from '../../c';
import { zh } from '../../cantonese';
import { tp } from '../../i18n';
import { bytes } from '../../kit/format';
import { framePage } from './doc';
import { leftOut, textWithin } from './limit';
import type { Preview } from './load';
import type { Sheet } from './tables';
import { FONT_LABELS } from './font';

export interface Drawing { name: string; redraw(): void; onKey(e: KeyboardEvent): void }

const note = (text?: string) => (text ? html`<p class="pv-note" role="note">${text}</p>` : nothing);
const wrap = (text: string | undefined, body: TemplateResult, more = '') => html`<div class=${`pv ${more}`}>${note(text)}${body}</div>`;

export function frame(name: string, body: string, d: Drawing): TemplateResult {
  const view = document.querySelector('.f-view'), style = view ? getComputedStyle(view) : undefined;
  const page = framePage(body, { color: style?.color ?? '', background: style?.backgroundColor ?? '', line: style?.getPropertyValue('--ln').trim() ?? '' });
  // The same origin lets keys reach the viewer; with no scripts in the frame it gives the file nothing.
  return html`<iframe class="pv-frame" sandbox="allow-same-origin" title=${name} .srcdoc=${live(page)} @load=${(e: Event) => (e.target as HTMLIFrameElement).contentDocument?.addEventListener('keydown', (k) => d.onKey(k))}></iframe>`;
}

function table(sheet: Sheet, name: string): TemplateResult {
  const [head, ...rest] = sheet.rows;
  // A sheet that holds something only further down or across is not an empty one.
  if (!head?.length) return html`<p class="pv-empty">${sheet.more || sheet.over || sheet.floats ? tp('Nothing is in the part that is shown.', '顯示緊嘅部分冇嘢。') : tp('This sheet is empty.', '呢張表係空嘅。')}</p>`;
  return html`<div class="pv-scroll pv-sheet" tabindex="0" role="region" aria-label=${name}><table><thead><tr><th scope="col"></th>${head.map((c) => html`<th scope="col" data-user-text>${c}</th>`)}</tr></thead><tbody>${rest.map((r, i) => html`<tr><th scope="row">${i + 2}</th>${r.map((c) => html`<td data-user-text>${c}</td>`)}</tr>`)}</tbody></table></div>`;
}

// Sheets being read, so that drawing again does not ask again.
const asked = new WeakSet<Sheet>();
function opening(p: Extract<Preview, { as: 'sheet' }>, on: number, d: Drawing): TemplateResult {
  const sheet = p.sheets[on];
  if (sheet.wrong !== undefined) return html`<p class="pv-empty" role="alert">${sheet.wrong}</p>`;
  if (!asked.has(sheet)) {
    asked.add(sheet);
    void p.open!(on).catch((e) => { const why = (e as Error).message; p.sheets[on] = { ...sheet, wrong: zh(why) ?? why }; }).then(() => d.redraw());
  }
  return html`<div class="f-wait" role="status">${progress()}</div>`;
}

export function sheets(p: Extract<Preview, { as: 'sheet' }>, d: Drawing): TemplateResult {
  const on = Math.min(p.on, p.sheets.length - 1), label = (s: Sheet, i: number) => s.name || (p.sheets.length > 1 ? `${tp('Sheet', '工作表')} ${i + 1}` : d.name);
  const move = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!step) return;
    e.preventDefault(); p.on = (on + step + p.sheets.length) % p.sheets.length; d.redraw();
    ((e.target as HTMLElement).parentElement?.children[p.on] as HTMLElement | undefined)?.focus();
  };
  return wrap(p.note, html`${p.sheets.length > 1 ? html`<div class="pv-tabs" role="tablist" aria-label=${tp('Sheets', '工作表')} @keydown=${move}>${p.sheets.map((s, i) => html`<button role="tab" aria-selected=${String(i === on)} tabindex=${i === on ? 0 : -1} data-user-text @click=${() => { p.on = i; d.redraw(); }}>${label(s, i)}</button>`)}</div>` : nothing}${p.sheets[on].unread ? opening(p, on, d) : table(p.sheets[on], label(p.sheets[on], on))}`, 'pv-fill');
}

const HEADS: Record<string, [string, string]> = { Subject: ['Subject', '主旨'], From: ['From', '寄件人'], To: ['To', '收件人'], Cc: ['Cc', '副本'], Date: ['Date', '日期'] };
let faces = 0;
const fonts = new WeakMap<Uint8Array, { family: string; state: 'loading' | 'ready' | 'failed' }>();
function specimen(p: Extract<Preview, { as: 'font' }>, d: Drawing): TemplateResult {
  let f = fonts.get(p.data);
  if (!f) {
    const made: { family: string; state: 'loading' | 'ready' | 'failed' } = (f = { family: `pv-face-${++faces}`, state: 'loading' });
    fonts.set(p.data, made);
    if (typeof FontFace !== 'function') made.state = 'failed';
    else void new FontFace(made.family, p.data.slice().buffer as ArrayBuffer).load().then((face) => { (document.fonts as any).add(face); made.state = 'ready'; d.redraw(); }, () => { made.state = 'failed'; d.redraw(); });
  }
  if (f.state === 'loading') return html`<div class="f-wait">${progress()}</div>`;
  if (f.state === 'failed') return html`<p class="pv-empty">${tp('This font cannot be drawn: it is damaged, or of a kind this app does not know.', '呢款字型畫唔到：可能壞咗，或者呢度唔識呢種。')}</p>`;
  return html`<div class="pv-scroll pv-font" tabindex="0"><dl>${p.names.map(([k, v]) => html`<dt>${tp(...FONT_LABELS[k])}</dt><dd data-user-text>${v}</dd>`)}</dl><div style=${`font-family:'${f.family}'`}>${[48, 32, 22, 16].map((n) => html`<p style=${`font-size:${n}px`}>The quick brown fox jumps over the lazy dog</p>`)}<p>ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789 .,;:!?&amp;@#()[]{}</p><p>天地玄黃　宇宙洪荒　香港 廣東話</p></div></div>`;
}

// The last text cut for drawing: every redraw asks for it again.
let shortened: { from: string; to: ReturnType<typeof textWithin> } | undefined;
const short = (text: string) => (shortened?.from === text ? shortened : (shortened = { from: text, to: textWithin(text) })).to;
function plain(p: Extract<Preview, { as: 'text' }>): TemplateResult {
  const t = short(p.text);
  return wrap([p.note, t.over ? leftOut() : ''].filter(Boolean).join(' ') || undefined, p.text ? html`<pre class="f-code" tabindex="0" data-user-text>${p.lines ? p.lines.map((l) => html`<span>${unsafeHTML(l)}\n</span>`) : t.text}</pre>` : html`<p class="pv-empty">${tp('This file is empty.', '呢個檔係空嘅。')}</p>`, 'pv-fill');
}

export function draw(p: Preview, d: Drawing): TemplateResult {
  switch (p.as) {
    case 'empty': return html`<p class="pv-empty">${tp('This file is empty.', '呢個檔係空嘅。')}</p>`;
    case 'sheet': return sheets(p, d);
    case 'slides': return wrap(p.note, p.deck.slides.length ? html`<ol class="pv-scroll pv-slides" tabindex="0">${p.deck.slides.map((s, i) => html`<li><h3>${tp('Slide', '簡報')} ${i + 1}</h3>${s.lines.map((l) => html`<p data-user-text>${l}</p>`)}${s.pictures.map((u) => html`<img alt=${tp('Picture on the slide', '簡報入面嘅圖')} src=${u}>`)}${s.cut ? html`<p class="pv-empty">${tp('Words on this slide are left out.', '呢張有啲字冇顯示。')}</p>` : nothing}${s.hidden ? html`<p class="pv-empty">${tp('A picture on this slide is not shown.', '呢張有圖冇顯示。')}</p>` : nothing}${s.unread ? html`<p class="pv-empty">${tp('This slide also holds a chart or drawing whose words are not shown.', '呢張仲有圖表或者圖，入面啲字冇顯示。')}</p>` : s.cut || s.hidden || s.lines.length || s.pictures.length ? nothing : html`<p class="pv-empty">${tp('Nothing to read on this slide.', '呢張冇嘢睇。')}</p>`}</li>`)}</ol>` : html`<p class="pv-empty">${tp('There are no slides in this file.', '呢個檔冇簡報。')}</p>`, 'pv-fill');
    case 'doc': return wrap(p.note, p.html.trim() ? frame(d.name, p.html, d) : html`<p class="pv-empty">${tp('There are no words here that can be shown.', '呢度冇可以顯示嘅字。')}</p>`, 'pv-fill');
    case 'list': return wrap(p.note, p.list.total ? html`<p class="pv-sum">${tp(`Entries: ${p.list.total}. Unpacked: ${bytes(p.list.bytes ?? 0)}.`, `項目：${p.list.total}。解壓後：${bytes(p.list.bytes ?? 0)}。`)}</p><div class="pv-scroll pv-list" tabindex="0" role="region" aria-label=${d.name}><table><thead><tr><th scope="col">${tp('Name', '名')}</th><th scope="col">${tp('Size', '大細')}</th><th scope="col">${tp('Changed', '改過')}</th></tr></thead><tbody>${p.list.entries.map((e) => html`<tr><td data-user-text>${e.name}</td><td>${e.dir ? '' : bytes(e.size)}</td><td>${e.time > 0 && e.time < 8e15 ? new Date(e.time).toISOString().slice(0, 10) : ''}</td></tr>`)}</tbody></table></div>` : html`<p class="pv-empty">${tp('This archive is empty.', '呢個壓縮檔係空嘅。')}</p>`, 'pv-fill');
    case 'mail': return wrap(p.note, html`<dl class="pv-head">${p.mail.head.map(([k, v]) => html`<dt>${tp(...HEADS[k])}</dt><dd data-user-text>${v}</dd>`)}</dl>${p.mail.files.length ? html`<ul class="pv-files" aria-label=${tp('Attachments', '附件')}>${p.mail.files.map((f) => html`<li data-user-text>${f.name} (${bytes(f.size)})</li>`)}</ul>` : nothing}${p.mail.text !== undefined ? html`<pre class="pv-scroll pv-text" tabindex="0" data-user-text>${p.mail.text}</pre>` : p.mail.html?.trim() ? frame(d.name, p.mail.html, d) : html`<p class="pv-empty">${tp('This e-mail has no words.', '呢封電郵冇字。')}</p>`}`, 'pv-fill');
    case 'font': return wrap(p.note, specimen(p, d), 'pv-fill');
    case 'card': return wrap(p.note, html`<h2 class="pv-kind">${p.kind}</h2><pre class="pv-scroll pv-hex" tabindex="0" aria-label=${tp('The first bytes in hex', '開頭嘅 byte（十六進制）')}>${p.hex}</pre>`, 'pv-fill');
    case 'text': return plain(p);
    default: return html``;
  }
}
