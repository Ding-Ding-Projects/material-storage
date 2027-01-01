// The small dot beside every file and folder: uploaded, on its way, not yet, or needs you. Each state has its own shape,
// its own name for a screen reader and its own colour, so nobody has to tell the colours apart.
//
// A dot draws itself. The engine says a few times a second at most which files and folders changed, and only their
// dots are drawn again, never the list around them. The circle of a file on its way is the share of its bytes that the
// places have accepted. It is never guessed: as long as nobody knows, only the arrow turns.
import { nothing, render, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, plain } from '../c';
import { tp } from '../i18n';
import { redraw } from '../load';
import { bytes } from '../kit/format';
// @ts-expect-error plain JavaScript of the engine, shared so that both mean the same
import { dotOf, dotOfAll } from '../../../core/src/dot.js';
import type { FolderStand, Item, Stand } from './client';
import { wordFor } from './safety';

export type Dot = 'up' | 'go' | 'not' | 'bad' | 'check';
type Any = Stand | FolderStand;
const whole = (s: Any): s is FolderStand => 'files' in s;
export const NAMES: Record<Dot, () => string> = { up: () => tp('Uploaded', '上載咗'), go: () => tp('On its way', '送緊'), not: () => tp('Not yet', '未上載'), bad: () => tp('Needs you', '要你幫手'), check: () => tp('Checking', '睇緊') };

// ---- What was heard since the list was asked for ----
const heard = new Map<string, Any>(), seen = new Map<string, Set<Mark>>(), folks = new Set<() => void>(); let lastTick = 0;
/** The newest word about it: what came with the list, or what was heard after that. */
export function latest(id: string, s?: Any): Any | undefined { const h = heard.get(id); return h && (!s || (h.t ?? 0) > (s.t ?? 0)) ? h : s; }
export const dotFrom = (s?: Any): Dot | undefined => (s ? s.dot ?? (whole(s) ? dotOfAll(s) : dotOf(s)) : undefined) as Dot | undefined;
export const dotFor = (x: Pick<Item, 'id' | 'stand'>): Dot | undefined => dotFrom(latest(x.id, x.stand));
/** With what was heard meanwhile, for the words that stand beside the dot. */
export const fresh = <T extends Item>(x: T): T => { const s = latest(x.id, x.stand); return s === x.stand ? x : { ...x, stand: s }; };
/** Told after any dot changed, for a list that is filtered by them. */
export const onDots = (f: () => void): void => { folks.add(f); };
/** News from the engine. Gives true when so much changed that the lists have to be asked again. */
export function hear(m: { t: number; all?: boolean; items?: [string, Any][] }): boolean {
  if (m.all || m.t < lastTick) heard.clear(); lastTick = m.t; if (m.all) return true;
  for (const [id, s] of m.items ?? []) { heard.set(id, s); for (const e of seen.get(id) ?? []) e.draw(); }
  for (const f of folks) f(); return false;
}
export const forgetDots = (): void => { heard.clear(); lastTick = 0; };

// ---- The picture ----
const share = (s?: Any): number | undefined => (s?.share === undefined ? undefined : Math.min(0.99, Math.max(0, s.share)));
/** Plain look: letters that every font has. Only the circle that fills stays a picture, because no letter can say how far it is. */
const LETTER: Record<Exclude<Dot, 'go'>, string> = { up: '✓', not: '○', bad: '!', check: '?' };
export function dotPicture(d: Dot, v?: number, label = NAMES[d]()): TemplateResult {
  const now = v === undefined ? nothing : Math.floor(v * 100), bar = d === 'go';
  return html`<span class="dot is-${d} ${bar && v === undefined ? 'unsure' : ''}" role=${bar ? 'progressbar' : 'img'} aria-label=${label || nothing} aria-hidden=${label ? nothing : 'true'} title=${label || nothing} aria-valuemin=${bar ? 0 : nothing} aria-valuemax=${bar ? 100 : nothing} aria-valuenow=${bar ? now : nothing}>${bar ? going(v) : plain() ? html`<b aria-hidden="true">${LETTER[d]}</b>` : SHAPE[d]}</span>`;
}
const SHAPE = {
  up: html`<svg viewBox="0 0 20 20" aria-hidden="true"><circle class="full" cx="10" cy="10" r="9"></circle><path class="in" d="M5.8 10.4l2.8 2.8 5.6-6"></path></svg>`,
  not: html`<svg viewBox="0 0 20 20" aria-hidden="true"><circle class="ring" cx="10" cy="10" r="7.4"></circle></svg>`,
  bad: html`<svg viewBox="0 0 20 20" aria-hidden="true"><path class="full tri" d="M10 2.5 18 17H2z"></path><path class="in" d="M10 7.8v4M10 14.3v.1"></path></svg>`,
  check: html`<svg viewBox="0 0 20 20" aria-hidden="true"><circle class="dash" cx="10" cy="10" r="7.6"></circle></svg>`,
};
const going = (v?: number) => html`<svg viewBox="0 0 20 20" aria-hidden="true"><circle class="track" cx="10" cy="10" r="8.5"></circle><circle class="run" cx="10" cy="10" r="8.5" pathLength="100" transform="rotate(-90 10 10)" stroke-dasharray=${`${((v ?? 0) * 100).toFixed(1)} 200`} style=${v ? '' : 'display:none'}></circle><g class="turn"><path d="M13.7 8.3A4 4 0 1 0 14 10.8"></path><path d="M14.3 5.7v2.9h-2.9"></path></g></svg>`;

// ---- One that draws itself ----
export type Look = 'dot' | 'word' | 'ring';
/** <f-mark>: the dot of one file or folder, alone, with its words, or large with the percent and the amounts. */
class Mark extends HTMLElement {
  private item?: Item; private look: Look = 'dot'; private extra?: unknown; private was = '';
  set o(v: { x: Item; look?: Look; extra?: unknown }) { const id = this.item?.id; this.item = v.x; this.look = v.look ?? 'dot'; this.extra = v.extra; if (this.isConnected && id !== v.x.id) { this.leave(id); this.join(); } this.draw(); }
  connectedCallback(): void { this.join(); this.draw(); }
  disconnectedCallback(): void { this.leave(this.item?.id); }
  private join(): void { const id = this.item?.id; if (id) (seen.get(id) ?? seen.set(id, new Set()).get(id)!).add(this); }
  private leave(id?: string): void { const s = id && seen.get(id); if (s) { s.delete(this); if (!s.size) seen.delete(id); } }
  draw(): void {
    if (!this.item) return; const x = fresh(this.item), s = x.stand as Any | undefined, d = dotFrom(s), w = this.look === 'dot' ? undefined : wordFor(x), v = d === 'go' ? share(s) : undefined, text = w ? tp(...w.text) : '', sums = this.look === 'ring' && s && whole(s) ? `${s.up} ${s.go} ${s.not} ${s.bad}` : '';
    const k = `${this.look} ${d} ${v?.toFixed(3)} ${text} ${w?.tone} ${this.extra ?? ''} ${this.look === 'ring' ? `${s?.sent} ${s?.size} ${sums}` : ''} ${plain()} ${document.documentElement.lang}`; if (k === this.was) return; this.was = k;
    this.dataset.dot = d ?? ''; render(this.look === 'ring' ? ring(s, d, v) : this.look === 'word' ? html`<span class="f-st ${w?.tone ?? ''}"><span>${text}</span>${this.extra ? html`<small>${this.extra}</small>` : nothing}</span>` : d ? dotPicture(d, v) : nothing, this);
  }
}
if (typeof customElements !== 'undefined' && !customElements.get('f-mark')) customElements.define('f-mark', Mark);
export const dot = (x: Item): TemplateResult => html`<f-mark .o=${{ x }}></f-mark>`;
/** The words of one file, for a row or a tile. They follow its dot. */
export const standMark = (x: Item, extra?: unknown): TemplateResult | typeof nothing => (x.stand || latest(x.id) || extra ? html`<f-mark .o=${{ x, look: 'word', extra }}></f-mark>` : nothing);
export const bigDot = (x: Item): TemplateResult => html`<f-mark .o=${{ x, look: 'ring' }}></f-mark>`;

const of = (s: Any): string => tp(`${bytes(s.sent ?? 0)} of ${bytes(s.size ?? 0)} accepted`, `${bytes(s.size ?? 0)} 收咗 ${bytes(s.sent ?? 0)}`);
/** "12 uploaded, 3 not yet": only the states that are there. */
export function counts(s: FolderStand): string {
  const l = ([['up', 'uploaded', '個上載咗'], ['go', 'on their way', '個送緊'], ['not', 'not yet', '個未上載'], ['bad', 'need you', '個要你幫手'], ['unknown', 'not checked yet', '個未睇過']] as const).filter(([k]) => s[k]);
  return tp(l.map(([k, en]) => `${s[k]} ${s[k] === 1 && k === 'go' ? 'on its way' : s[k] === 1 && k === 'bad' ? 'needs you' : en}`).join(', '), l.map(([k, , yue]) => `${s[k]} ${yue}`).join('，'));
}
function ring(s: Any | undefined, d: Dot | undefined, v: number | undefined): TemplateResult | typeof nothing {
  if (!s || !d) return nothing; const sum = whole(s) ? counts(s) : '', some = d !== 'up' && !!s.sent && !!s.size;
  return html`<div class="dot-big">${dotPicture(d, v)}<span><b>${d === 'go' && v !== undefined ? tp(`${Math.floor(v * 100)}% uploaded`, `上載咗 ${Math.floor(v * 100)}%`) : NAMES[d]()}</b>${sum ? html`<span>${sum}</span>` : nothing}${some || (d === 'go' && s.size) ? html`<span>${of(s)}</span>` : nothing}</span></div>`;
}

// ---- What they mean ----
const MEAN: [Dot, readonly [string, string]][] = [['up', ['Every part and the list that names it are at enough places.', '每一份同埋寫住佢個名嘅清單都到咗夠數嘅地方。']], ['go', ['The circle is what the place has accepted so far.', '粒圈係嗰邊已經收咗幾多。']], ['not', ['Only on this device, waiting for its turn, or with fewer copies than you asked for.', '淨係喺呢部機、等緊，或者份數未夠你想要嘅咁多。']], ['bad', ['It cannot go on without you.', '冇你幫手就去唔到。']]];
export const dotKey = (): TemplateResult => html`<dl class="dot-key">${MEAN.map(([d, m]) => html`<div><dt>${dotPicture(d, d === 'go' ? 0.4 : undefined)}<b>${NAMES[d]()}</b></dt><dd>${tp(...m)}</dd></div>`)}</dl>`;
const MET = 'material-storage.dots.v1'; let met = (() => { try { return localStorage.getItem(MET) === 'yes'; } catch { return false; } })();
/** Shown above the files until it was read once. */
export function firstKey(any: boolean): TemplateResult | typeof nothing {
  if (met || !any) return nothing;
  return html`<section class="dot-first" aria-label=${tp('What the dots mean', '啲點係乜意思')}>${([['up'], ['go'], ['not'], ['bad']] as [Dot][]).map(([d]) => html`<span>${dotPicture(d, d === 'go' ? 0.4 : undefined, '')}${NAMES[d]()}</span>`)}<span class="f-gap"></span>${btn(tp('Got it', '明白'), () => { met = true; try { localStorage.setItem(MET, 'yes'); } catch { /* no storage */ } redraw(); }, { kind: 'text' })}</section>`;
}
/** What stands on top of a menu: what it is about, with its dot. */
export const menuHead = (l: Item[]): TemplateResult | undefined => (!l.length ? undefined : html`<div class="menu-about">${l.length === 1 ? dot(l[0]) : nothing}<b data-user-text=${l.length === 1 ? '' : nothing}>${l.length === 1 ? l[0].name : tp(`${l.length} picked`, `揀咗 ${l.length} 樣`)}</b>${l.length === 1 ? nothing : l.slice(0, 5).map(dot)}</div>`);
