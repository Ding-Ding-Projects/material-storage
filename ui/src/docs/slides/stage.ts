// One slide on screen: pick a box, drag it, size it, turn to another slide, type into it. It is
// deliberately plain; toolbars and lists of slides are built around it through what it returns.
import { tp } from '../../i18n';
import { draw } from './draw';
import type { Deck } from './index';
import { Command, Item, Result, plainText } from './model';

export interface StageOptions {
  onChange?: (deck: Deck) => void;
  onSelect?: (id: string | undefined) => void;
  readOnly?: boolean;
  /** Told when a command cannot be done; without it the error is thrown. */
  onError?: (error: Error) => void;
}
export interface Stage {
  readonly index: number;
  readonly selected: string | undefined;
  show(index: number): void;
  select(id: string | undefined): void;
  run(command: Command): Result | undefined;
  undo(): void;
  redo(): void;
  destroy(): void;
}

const SVG = 'http://www.w3.org/2000/svg';

export function mount(host: HTMLElement, deck: Deck, options: StageOptions = {}): Stage {
  const root = document.createElement('div');
  root.tabIndex = 0;
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', tp('Slide editor', '投影片編輯器'));
  Object.assign(root.style, { position: 'relative', width: '100%', maxHeight: '100%', aspectRatio: `${deck.width} / ${deck.height}`, userSelect: 'none', touchAction: 'none' });
  host.append(root);
  let index = 0, selected: string | undefined, svg: SVGSVGElement | undefined, typing: HTMLTextAreaElement | undefined;
  let closing = false;
  let drag: { id: string; size: boolean; x: number; y: number; item: Item; g: SVGGElement; turn: string; dx: number; dy: number } | undefined;

  const item = () => (deck.count ? deck.slide(index).items.find((i) => i.id === selected) : undefined);
  const attempt = <T>(work: () => T): T | undefined => {
    try { return work(); } catch (e) { if (!options.onError) throw e; options.onError(e as Error); return undefined; }
  };
  function render(): void {
    typing = undefined;
    drag = undefined;
    // Taking a focused text area away makes it report that it lost the focus; that is not typing.
    closing = true;
    root.replaceChildren();
    closing = false;
    svg = undefined;
    index = Math.max(0, Math.min(index, deck.count - 1));
    if (!deck.count) { root.textContent = tp('This presentation has no slides.', '呢份簡報冇投影片。'); return; }
    svg = draw(deck, index);
    root.append(svg);
    // What is kept in the file and not played is named, so nobody thinks it was lost.
    const kept = deck.slide(index).extras.map((x) => (x === 'transition' ? tp('Transition', '轉場效果') : tp('Animations', '動畫')));
    if (kept.length) {
      const note = document.createElement('div');
      note.dataset.kept = '';
      note.textContent = `${tp('Kept, not played', '保留但唔播放')}: ${kept.join(', ')}`;
      Object.assign(note.style, { position: 'absolute', left: '4px', bottom: '4px', font: '12px sans-serif', padding: '2px 6px', background: '#ffffffd0', color: '#333333', border: '1px dashed #808080', pointerEvents: 'none' });
      root.append(note);
    }
    const i = item();
    if (!i) { selected = undefined; return; }
    const frame = document.createElementNS(SVG, 'g');
    if (i.rot) frame.setAttribute('transform', `rotate(${i.rot} ${i.x + i.w / 2} ${i.y + i.h / 2})`);
    const box = (tag: string, attrs: Record<string, string | number>) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); frame.append(e); return e; };
    box('rect', { x: i.x, y: i.y, width: i.w, height: i.h, fill: 'none', stroke: '#1a73e8', 'stroke-width': 1.5, 'pointer-events': 'none', 'data-selection': '' });
    const handle = deck.width / 100;
    if (!options.readOnly) box('rect', { x: i.x + i.w - handle, y: i.y + i.h - handle, width: handle * 2, height: handle * 2, fill: '#1a73e8', 'data-handle': '' }).setAttribute('style', 'cursor: nwse-resize');
    svg.append(frame);
  }
  function select(id: string | undefined): void {
    if (id === selected) return;
    selected = id;
    render();
    options.onSelect?.(selected);
  }
  const run = (command: Command) => attempt(() => deck.run(command));

  /** A place on the screen in points on the slide. */
  const at = (e: MouseEvent) => {
    const r = root.getBoundingClientRect();
    const scale = Math.min((r.width || deck.width) / deck.width, (r.height || deck.height) / deck.height);
    return { x: (e.clientX - r.left - ((r.width || deck.width) - deck.width * scale) / 2) / scale, y: (e.clientY - r.top - ((r.height || deck.height) - deck.height * scale) / 2) / scale };
  };
  const hit = (e: Event) => (e.target as Element).closest?.('[data-id]')?.getAttribute('data-id') ?? undefined;

  root.addEventListener('pointerdown', (e) => {
    if (typing) { if (e.target === typing) return; typing.blur(); }
    root.focus({ preventScroll: true });
    const size = (e.target as Element).hasAttribute?.('data-handle');
    const id = size ? selected : hit(e);
    select(id);
    const i = item();
    const g = id ? [...(svg?.querySelectorAll<SVGGElement>('[data-id]') ?? [])].find((n) => n.getAttribute('data-id') === id) : undefined;
    if (options.readOnly || !i || !g) return;
    drag = { id: i.id, size, ...at(e), item: i, g, turn: g.getAttribute('transform') ?? '', dx: 0, dy: 0 };
  });
  const move = (e: PointerEvent) => {
    if (!drag) return;
    const p = at(e);
    drag.dx = p.x - drag.x;
    drag.dy = p.y - drag.y;
    if (!drag.size) drag.g.setAttribute('transform', `translate(${drag.dx} ${drag.dy}) ${drag.turn}`);
  };
  const up = () => {
    const d = drag;
    drag = undefined;
    // A click is not a move.
    if (!d || Math.hypot(d.dx, d.dy) < 1) return;
    if (!d.size) run({ type: 'move', slide: index, id: d.id, x: d.item.x + d.dx, y: d.item.y + d.dy });
    else run({ type: 'resize', slide: index, id: d.id, w: Math.max(4, d.item.w + d.dx), h: Math.max(4, d.item.h + d.dy) });
    render();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);

  function type(cell?: [number, number]): void {
    const i = item();
    const paras = cell ? i?.cells?.[cell[0]]?.[cell[1]]?.text : i?.text;
    if (!i || !paras || options.readOnly) return;
    const area = document.createElement('textarea');
    area.value = plainText(paras).replace(/\v/g, '\u2028');
    area.setAttribute('aria-label', tp('Text of the box', '框入面嘅文字'));
    const before = area.value;
    const pct = (v: number, of: number) => `${(v / of) * 100}%`;
    Object.assign(area.style, { position: 'absolute', left: pct(i.x, deck.width), top: pct(i.y, deck.height), width: pct(Math.max(i.w, 72), deck.width), height: pct(Math.max(i.h, 36), deck.height), font: 'inherit', boxSizing: 'border-box', resize: 'none' });
    let over = false;
    const done = (keep: boolean) => {
      if (over || closing) return;
      over = true;
      if (keep && area.value !== before) run({ type: 'text', slide: index, id: i.id, text: area.value, cell });
      else render();
    };
    area.addEventListener('blur', () => done(true));
    area.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); done(false); root.focus(); }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); done(true); root.focus(); }
    });
    typing = area;
    root.append(area);
    area.focus();
  }
  root.addEventListener('dblclick', (e) => {
    const cell = (e.target as Element).closest?.('[data-cell]')?.getAttribute('data-cell');
    type(cell ? (cell.split(',').map(Number) as [number, number]) : undefined);
  });

  root.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    let used = true;
    if (e.key === 'PageDown' || (!selected && e.key === 'ArrowRight')) api.show(index + 1);
    else if (e.key === 'PageUp' || (!selected && e.key === 'ArrowLeft')) api.show(index - 1);
    else if (e.key === 'Escape' && selected) select(undefined);
    else if (options.readOnly) used = false;
    else if (mod && key === 'z' && !e.shiftKey) api.undo();
    else if (mod && (key === 'y' || (key === 'z' && e.shiftKey))) api.redo();
    else if (selected && (e.key === 'Delete' || e.key === 'Backspace')) run({ type: 'delete', slide: index, id: selected });
    else if (selected && (e.key === 'Enter' || e.key === 'F2')) type();
    else if (selected && e.key.startsWith('Arrow')) {
      const i = item()!, step = e.shiftKey ? 10 : 1;
      run({ type: 'move', slide: index, id: i.id, x: i.x + (e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0), y: i.y + (e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0) });
    } else used = false;
    if (used) e.preventDefault();
  });

  const stop = deck.listen(() => { render(); options.onChange?.(deck); });
  const api: Stage = {
    get index() { return index; },
    get selected() { return selected; },
    show(i) { if (i < 0 || i >= deck.count || i === index) return; typing?.blur(); index = i; selected = undefined; render(); options.onSelect?.(undefined); },
    select,
    run: (command) => (options.readOnly ? undefined : run(command)),
    undo: () => { if (!options.readOnly) deck.undo(); },
    redo: () => { if (!options.readOnly) deck.redo(); },
    destroy() { stop(); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); root.remove(); },
  };
  render();
  return api;
}
