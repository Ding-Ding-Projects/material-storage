// A box for formatted text. TinyMCE runs in a frame with an address of its own; this side cleans what goes in and
// what comes out, and keeps the text as Markdown, which is what the Hub stores.
import { render } from 'lit';
import { html, say } from '../words';
import { btn, chip, plain, textField } from '../c';
import { openModal } from '../modal';
import { t, tp } from '../i18n';
import { keeps, toHtml, toMarkdown } from './convert';

const EDITOR = 'app://editor';
const KEY = 'mhf.rich';
/** Only the installed app has the editor's own address. Elsewhere the box writes Markdown. */
export const canFormat = () => location.protocol === 'app:';
const here = canFormat;
const wish = () => localStorage.getItem(KEY) ?? (plain() ? 'markdown' : 'formatted');

class RichText extends HTMLElement {
  label = ''; rows = 4; supporting = ''; name = '';
  private text = ''; private mode = 'markdown'; private why = ''; private frame?: HTMLIFrameElement; private started = false; private timer = 0;
  private bar = document.createElement('div'); private body = document.createElement('div'); private watch?: MutationObserver;
  get value() { return this.text; }
  set value(v: string) { if (v === this.text) return; this.text = v; if (!this.isConnected) return; if (this.mode === 'formatted' && !keeps(v)) { this.show(); return; } if (this.started) this.send({ t: 'set', html: toHtml(v) }); else if (this.mode !== 'formatted') this.draw(); }
  connectedCallback() { if (!this.bar.isConnected) this.replaceChildren(this.bar, this.body); addEventListener('message', this.hear); this.watch = new MutationObserver(() => this.started && this.send({ t: 'look', look: this.look() })); this.watch.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'data-dark', 'data-look', 'lang'] }); this.show(); }
  disconnectedCallback() { removeEventListener('message', this.hear); this.watch?.disconnect(); clearTimeout(this.timer); this.frame?.remove(); this.frame = undefined; this.started = false; }
  refresh() { if (this.isConnected) this.draw(); }
  private look() {
    const s = getComputedStyle(document.documentElement), vars: Record<string, string> = {};
    for (const k of ['on-surface', 'on-surface-variant', 'primary', 'surface-container-lowest', 'surface-container', 'surface-container-high', 'surface-container-highest', 'outline-variant', 'secondary-container', 'on-secondary-container']) vars[`--md-sys-color-${k}`] = s.getPropertyValue(`--md-sys-color-${k}`).trim();
    return { vars, dark: document.documentElement.dataset.dark === 'true', plain: plain(), yue: /^zh|yue/.test(document.documentElement.lang), label: this.label, max: 420 };
  }
  private send(m: Record<string, unknown>) { this.frame?.contentWindow?.postMessage(m, EDITOR); }
  private show() {
    const want = here() ? wish() : 'markdown';
    this.why = want === 'formatted' && !keeps(this.text) ? tp('This text has parts that only Markdown can hold, such as HTML, formulas or tick lists, so it stays in Markdown.', '呢段文字有啲嘢得 Markdown 先裝得落，例如 HTML、公式或者剔格，所以留喺 Markdown。') : '';
    this.mode = this.why ? 'markdown' : want;
    if (this.mode === 'formatted' && !this.frame) {
      const f = this.frame = document.createElement('iframe');
      f.title = this.label; f.setAttribute('sandbox', 'allow-scripts allow-same-origin'); f.referrerPolicy = 'no-referrer'; f.src = `${EDITOR}/index.html`;
      render(html``, this.body); this.body.append(f);
      this.timer = window.setTimeout(() => { if (!this.started) { this.close(); this.mode = 'markdown'; this.why = tp('The formatted editor did not start, so this box takes Markdown.', '格式編輯器開唔到，所以呢格寫 Markdown。'); this.draw(); } }, 10_000);
    } else if (this.mode !== 'formatted') this.close();
    this.draw();
  }
  private close() { clearTimeout(this.timer); this.frame?.remove(); this.frame = undefined; this.started = false; }
  private put(md: string) { this.text = md; this.dispatchEvent(new CustomEvent('change')); }
  private draw() {
    this.classList.toggle('formatted', this.mode === 'formatted');
    render(here() ? html`<div class="row wrap sb"><span class="rich-label" aria-hidden="true">${this.label}</span><span class="row" role="group" aria-label=${tp('How to write', '點樣寫')}>${chip(tp('Formatted', '有格式'), this.mode === 'formatted', () => { localStorage.setItem(KEY, 'formatted'); this.show(); })}${chip('Markdown', this.mode === 'markdown', () => { localStorage.setItem(KEY, 'markdown'); this.show(); })}</span></div>${this.why ? html`<p class="muted">${this.why}</p>` : ''}` : html``, this.bar);
    if (this.mode !== 'formatted') render(textField(this.label, this.text, (v) => { this.put(v); }, { multiline: true, rows: this.rows, id: this.name || undefined, supporting: this.supporting || undefined }), this.body);
  }
  private hear = (e: MessageEvent) => {
    if (!this.frame || e.source !== this.frame.contentWindow || e.origin !== EDITOR) return;
    const m = e.data as { t?: string; html?: unknown; h?: unknown; kind?: string; href?: unknown; text?: unknown };
    if (m?.t === 'here') this.send({ t: 'start', look: this.look(), html: toHtml(this.text) });
    else if (m?.t === 'started') { this.started = true; clearTimeout(this.timer); }
    else if (m?.t === 'size') this.frame.style.height = `${Math.min(620, Math.max(120, Number(m.h) || 0))}px`;
    else if (m?.t === 'html' && typeof m.html === 'string') this.put(toMarkdown(m.html));
    else if (m?.t === 'escape') this.frame.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    else if (m?.t === 'ask') this.ask(String(m.kind), String(m.href ?? ''), String(m.text ?? ''));
  };
  private ask(kind: string, href: string, text: string) {
    let rows = '3', cols = '3';
    const title = kind === 'link' ? tp('Link', '連結') : kind === 'image' ? tp('Picture', '圖片') : tp('Table', '表格');
    const good = () => (kind === 'table' ? [rows, cols].every((n) => +n >= 1 && +n <= 30) : kind === 'image' ? /^https?:\/\/\S+$/i.test(href.trim()) : /^(https?:\/\/|mailto:|[#/.])\S+$/i.test(href.trim()));
    const send = (x: Record<string, unknown>) => { m.close(); this.send({ t: 'put', kind, ...x }); this.frame?.focus(); };
    const had = !!href;
    const m = openModal((d) => html`<div class="sheet-head"><h2>${title}</h2><button class="plain-btn sheet-close" aria-label=${t('action.close')} @click=${() => d.close()}>×</button></div>
      ${kind === 'table' ? html`<div class="row wrap">${textField(tp('Rows', '行'), rows, (v) => { rows = v; d.redraw(); }, { type: 'number', id: 'rich-rows' })}${textField(tp('Columns', '欄'), cols, (v) => { cols = v; d.redraw(); }, { type: 'number', id: 'rich-cols' })}</div>`
        : html`${textField(tp('Address', '網址'), href, (v) => { href = v; d.redraw(); }, { placeholder: 'https://', id: 'rich-address' })}${textField(kind === 'image' ? tp('What it shows', '入面係咩') : tp('Words', '文字'), text, (v) => { text = v; }, { id: 'rich-words' })}`}
      <div class="row end">${had ? btn(tp('Take the link off', '拎走連結'), () => send({ href: '' }), { kind: 'text' }) : ''}${btn(t('action.cancel'), () => d.close(), { kind: 'text' })}${btn(say('Add'), () => send(kind === 'table' ? { rows: +rows, cols: +cols } : kind === 'image' ? { src: href.trim(), alt: text } : { href: href.trim(), text: text || href.trim() }), { disabled: !good() })}</div>`, { label: title, className: 'sheet h-action' });
  }
}
if (typeof customElements !== 'undefined' && !customElements.get('rich-text')) customElements.define('rich-text', RichText);

/** A labelled box for formatted text; `value` and `set` speak Markdown. */
export function richField(label: string, value: string, set: (v: string) => void, o: { id?: string; rows?: number; supporting?: string } = {}) {
  return html`<rich-text .label=${label} .name=${o.id ?? ''} .rows=${o.rows ?? 4} .supporting=${o.supporting ?? ''} .value=${value} @change=${(e: Event) => { if (e.target instanceof RichText) set(e.target.value); }}></rich-text>`;
}
