// The page as it will look, drawn inside its own shadow so the app's style and the site's never mix.
// Scripts of the site do not run here.
import { El, Site, Page, Place, find } from '../../../web/model';
import { pageBody, styleOf } from '../../../web/build';
import { isBox, kindOf } from '../../../web/library';
import { w, lists, pick, addKind, moveTo, add, setOn } from './state';
import { READY } from '../../../web/library';
import { copyOf } from '../../../web/model';

const MARKS = `:host{display:block}.frame-of{container:site/inline-size;margin-inline:auto;background:#fff}
.site{min-height:560px;position:relative}
.editing .el{cursor:default;min-width:0}.editing .el:hover{outline:1px dashed color-mix(in srgb,var(--pick) 70%,transparent);outline-offset:1px}
.editing .el:has(.el:hover):hover{outline:none}.editing .el.picked{outline:2px solid var(--pick)!important;outline-offset:1px}
.editing [data-hidden]{opacity:.35}.editing a,.editing button,.editing input,.editing textarea,.editing select{pointer-events:none}
.empty{display:grid;place-items:center;min-height:72px;padding:16px;border:1px dashed var(--soft);border-radius:12px;color:var(--soft);font-size:.9rem;text-align:center}.empty.big{min-height:320px;margin:20px}
.editing .el.box-empty{min-height:56px;outline:1px dashed var(--line)}
.drop-line{position:absolute;z-index:9;pointer-events:none;background:var(--pick);border-radius:2px}.drop-in{outline:3px solid var(--pick)!important;outline-offset:-3px}
[contenteditable]{outline:2px solid var(--pick);cursor:text!important;pointer-events:auto!important}`;
export const DRAG = 'application/x-site-element';
let dragging: string[] = [];
export const startDrag = (e: DragEvent, what: string): void => { e.dataTransfer!.setData(DRAG, what); e.dataTransfer!.setData('text/plain', what); e.dataTransfer!.effectAllowed = 'copyMove'; dragging = what.startsWith('move:') ? what.slice(5).split(',') : []; };

export function landed(what: string, target: string, place: Place): void {
  const [how, id] = [what.slice(0, what.indexOf(':')), what.slice(what.indexOf(':') + 1)];
  if (how === 'new' && kindOf(id)) addKind(id, target, place);
  else if (how === 'ready') { const r = READY.find((x) => x.id === id); if (r) add(r.make(), target, place); }
  else if (how === 'part') { const p = w.site!.parts.find((x) => x.id === id); if (p) add(copyOf(p), target, place); }
  else if (how === 'move') moveTo(id.split(','), target, place);
}

/** Where a drop at this point would go. */
export function spot(el: HTMLElement, x: number, y: number, box: boolean, across: boolean): Place {
  const r = el.getBoundingClientRect(), part = across ? (x - r.left) / (r.width || 1) : (y - r.top) / (r.height || 1);
  return box ? (part < 0.18 ? 'before' : part > 0.82 ? 'after' : 'inside') : part < 0.5 ? 'before' : 'after';
}

export class SiteCanvas extends HTMLElement {
  private root = this.attachShadow({ mode: 'open' });
  private sheet = document.createElement('style');
  private holder = document.createElement('div');
  private shown = ''; private styled = '';
  site?: Site; page?: Page; editing = false; dark = false; width = 0; picked: string[] = [];
  onMenu?: (x: number, y: number) => void;

  connectedCallback(): void {
    if (this.root.childNodes.length) return;
    const marks = document.createElement('style'); marks.textContent = MARKS;
    this.holder.className = 'frame-of';
    this.root.append(this.sheet, marks, this.holder);
    this.root.addEventListener('click', (e) => this.clicked(e as MouseEvent));
    this.root.addEventListener('submit', (e) => e.preventDefault());
    this.root.addEventListener('dblclick', (e) => this.write(e as MouseEvent));
    this.root.addEventListener('contextmenu', (e) => { if (!this.editing) return; const m = e as MouseEvent, id = this.hit(e)?.dataset.el; e.preventDefault(); e.stopPropagation(); if (id && !w.picked.includes(id)) pick(id); this.onMenu?.(m.clientX, m.clientY); });
    this.root.addEventListener('dragstart', (e) => { const id = this.hit(e)?.dataset.el; if (!id || !this.editing) return; if (!w.picked.includes(id)) pick(id); startDrag(e as DragEvent, `move:${w.picked.join(',')}`); });
    this.root.addEventListener('dragover', (e) => this.over(e as DragEvent));
    this.root.addEventListener('dragleave', (e) => { if (!(e as DragEvent).relatedTarget) this.unmark(); });
    this.root.addEventListener('drop', (e) => { const d = e as DragEvent, t = this.target(d); this.unmark(); const what = d.dataTransfer?.getData(DRAG); if (!what || !t) return; d.preventDefault(); d.stopPropagation(); landed(what, t.id, t.place); });
    this.draw();
  }
  private hit(e: Event): HTMLElement | undefined { return (e.composedPath() as HTMLElement[]).find((n) => n.dataset?.el); }
  private clicked(e: MouseEvent): void {
    const link = (e.composedPath() as HTMLElement[]).find((n) => n.tagName === 'A') as HTMLAnchorElement | undefined;
    if (link) e.preventDefault();
    if (!this.editing) { this.act(e, link); return; }
    if ((e.target as HTMLElement).isContentEditable) return;
    pick(this.hit(e)?.dataset.el ?? '', e.shiftKey || e.ctrlKey || e.metaKey);
    this.focus();
  }
  /** In the try-out, what moves on the page works; links to its own pages open them. */
  private act(e: MouseEvent, link?: HTMLAnchorElement): void {
    if (link) { const href = link.getAttribute('href') ?? ''; const up = this.page!.path ? '../'.repeat(this.page!.path.split('/').length) : ''; if (/^(https?:|mailto:|tel:)/i.test(href)) return; if (href.startsWith('#')) { this.root.getElementById(href.slice(1))?.scrollIntoView({ behavior: 'smooth' }); return; } const path = (up && href.startsWith(up) ? href.slice(up.length) : href).replace(/^\.\//, '').replace(/\/$/, ''); this.dispatchEvent(new CustomEvent('go', { detail: path })); return; }
    const path = e.composedPath() as HTMLElement[], b = path.find((n) => n.dataset?.act), tab = path.find((n) => n.getAttribute?.('role') === 'tab');
    if (tab) { const all = [...tab.closest('.tabs')!.querySelectorAll<HTMLElement>('[role=tab]')]; for (const x of all) { x.setAttribute('aria-selected', String(x === tab)); this.root.getElementById(x.getAttribute('aria-controls')!)!.hidden = x !== tab; } }
    if (b?.dataset.act === 'menu') b.closest('.nav')!.classList.toggle('open');
    if (b?.dataset.act === 'popup') (b.nextElementSibling as HTMLDialogElement).showModal?.();
    if (b?.dataset.act === 'show') { const x = [...this.root.querySelectorAll<HTMLElement>('[data-name]')].find((n) => n.dataset.name === b.dataset.target); if (x) x.hidden = !x.hidden; }
    if (b?.dataset.act === 'slide') { const s = b.closest('.el')!.querySelector('.slides')!; s.scrollBy({ left: Number(b.dataset.target) * s.clientWidth, behavior: 'smooth' }); }
  }
  /** Words are written right on the page. */
  private write(e: MouseEvent): void {
    const id = this.editing && this.hit(e)?.dataset.el, el = id && find(lists(), id)?.el;
    if (!el || el.locked || !['heading', 'text', 'button', 'link', 'badge'].includes(el.kind)) return;
    const node = this.root.querySelector<HTMLElement>(`[data-el="${el.id}"] > *`); if (!node) return;
    const before = el.set.text;
    node.contentEditable = 'plaintext-only'; node.focus(); getSelection()?.selectAllChildren(node);
    const end = (keep: boolean) => { node.onblur = null; node.removeAttribute('contenteditable'); const now = (node.innerText ?? node.textContent ?? '').replace(/\n$/, ''); if (keep && now !== before) setOn(el, 'text', now); else { this.shown = ''; this.draw(); } };
    node.onblur = () => end(true);
    node.onkeydown = (k) => { k.stopPropagation(); if (k.key === 'Escape') end(false); if (k.key === 'Enter' && (k.ctrlKey || el.kind !== 'text')) { k.preventDefault(); end(true); } };
  }
  private target(e: DragEvent): { id: string; place: Place; el?: HTMLElement; across: boolean } | undefined {
    if (!this.editing) return undefined;
    const path = e.composedPath() as HTMLElement[];
    const el = path.find((n) => n.dataset?.el && !dragging.some((d) => n.dataset.el === d || n.closest(`[data-el="${d}"]`)));
    if (!el) { const r = path.find((n) => n.dataset?.root); return dragging.length && path.some((n) => n.dataset?.el) ? undefined : { id: `root:${r?.dataset.root ?? 1}`, place: 'inside', across: false }; }
    const kind = find(lists(), el.dataset.el!)?.el.kind ?? '', up = el.parentElement ? getComputedStyle(el.parentElement) : undefined;
    const across = !!up && ((up.display === 'flex' && !up.flexDirection.startsWith('column')) || (up.display === 'grid' && up.gridTemplateColumns.split(' ').length > 1));
    return { id: el.dataset.el!, place: spot(el, e.clientX, e.clientY, isBox(kind), across), el, across };
  }
  private unmark(): void { this.root.querySelector('.drop-line')?.remove(); this.root.querySelector('.drop-in')?.classList.remove('drop-in'); }
  private over(e: DragEvent): void {
    if (!e.dataTransfer?.types.includes(DRAG)) return;
    const t = this.target(e); this.unmark(); if (!t) return;
    e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = dragging.length ? 'move' : 'copy';
    if (t.place === 'inside' || !t.el) { (t.el ?? this.root.querySelector(`[data-root="${t.id.slice(5)}"]`))?.classList.add('drop-in'); return; }
    const line = document.createElement('i'), r = t.el.getBoundingClientRect(), o = this.holder.querySelector('.site')!.getBoundingClientRect(), after = t.place === 'after';
    line.className = 'drop-line';
    Object.assign(line.style, t.across ? { left: `${(after ? r.right : r.left) - o.left - 2}px`, top: `${r.top - o.top}px`, width: '4px', height: `${r.height}px` } : { left: `${r.left - o.left}px`, top: `${(after ? r.bottom : r.top) - o.top - 2}px`, width: `${r.width}px`, height: '4px' });
    this.holder.querySelector('.site')!.append(line);
  }
  draw(): void {
    if (!this.site || !this.page || !this.isConnected || this.root.querySelector('[contenteditable]')) return;
    const css = styleOf(this.site, { inside: true, dark: this.dark });
    if (css !== this.styled) { this.styled = css; this.sheet.textContent = css; }
    this.holder.style.maxWidth = this.width ? `${this.width}px` : 'none';
    this.holder.style.setProperty('--pick', 'var(--md-sys-color-primary)');
    const body = pageBody(this.site, this.page, this.editing, true), key = `${this.editing}${body}`;
    if (key !== this.shown) {
      this.shown = key;
      this.holder.innerHTML = `<div class="site${this.editing ? ' editing' : ''}">${body}</div>`;
      if (this.editing) for (const n of this.root.querySelectorAll<HTMLElement>('[data-el]')) { n.draggable = true; n.querySelectorAll('a,img').forEach((x) => { (x as HTMLElement).draggable = false; }); }
    }
    const on = new Set(this.picked);
    for (const n of this.root.querySelectorAll<HTMLElement>('[data-el]')) { n.classList.toggle('picked', this.editing && on.has(n.dataset.el!)); const e = this.editing ? find([this.site.header, this.page.body, this.site.footer], n.dataset.el!)?.el : undefined; n.classList.toggle('box-empty', !!e?.kids && !e.kids.length); }
  }
}
if (!customElements.get('site-canvas')) customElements.define('site-canvas', SiteCanvas);
export type { El };
