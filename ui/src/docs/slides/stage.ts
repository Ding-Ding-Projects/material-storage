// One slide on screen: pick a box, drag it, size it, turn to another slide, type into it. It is
// deliberately plain; toolbars and lists of slides are built around it through what it returns.
//
// By keyboard: Enter or Space picks the first box, Tab and Shift+Tab go from box to box and leave
// after the last one, arrows move (Shift for bigger steps, Alt to change the size), Enter or F2
// types, Delete removes and Escape lets go. In a table, Enter goes into the cells.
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
  root.setAttribute('aria-description', tp('Press Enter to pick a box, Tab for the next one, arrow keys to move it, Alt with arrow keys to change its size, Enter to type, Escape to let go.', '撳 Enter 揀框，Tab 去下一個，方向鍵移動，Alt 加方向鍵改大細，Enter 打字，Escape 放手。'));
  Object.assign(root.style, { position: 'relative', width: '100%', maxHeight: '100%', aspectRatio: `${deck.width} / ${deck.height}`, userSelect: 'none', touchAction: 'none' });
  host.append(root);
  // Says which box or cell is picked, for those who do not see the frame around it.
  const live = document.createElement('div');
  live.setAttribute('aria-live', 'polite');
  Object.assign(live.style, { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' });
  root.append(live);
  const say = (text: string) => { if (live.textContent !== text) live.textContent = text; };
  /** The table cell picked by keyboard, as row and column. */
  let cell: [number, number] | undefined;
  let index = 0, selected: string | undefined, svg: SVGSVGElement | undefined, typing: HTMLTextAreaElement | undefined;
  let closing = false;
  let drag: { id: string; size: boolean; x: number; y: number; item: Item; g: SVGGElement; turn: string; dx: number; dy: number } | undefined;

  const item = () => (deck.count ? deck.slide(index).items.find((i) => i.id === selected) : undefined);
  /** Where a cell of a table is on the slide. */
  const cellBox = (i: Item, [r, c]: [number, number]) => {
    const sum = (list: number[] | undefined, from: number, to: number) => (list ?? []).slice(from, to).reduce((a, b) => a + b, 0);
    const at = i.cells![r][c];
    return { x: i.x + sum(i.cols, 0, c), y: i.y + sum(i.rows, 0, r), w: sum(i.cols, c, c + at.colSpan), h: sum(i.rows, r, r + at.rowSpan) };
  };
  /** The next cell that way, over the ones hidden under a merged cell; the same one at the edge. */
  function step(i: Item, from: [number, number], key: string): [number, number] {
    const [dr, dc] = key === 'ArrowUp' ? [-1, 0] : key === 'ArrowDown' ? [1, 0] : key === 'ArrowLeft' ? [0, -1] : [0, 1];
    for (let r = from[0] + dr, c = from[1] + dc; i.cells?.[r]?.[c]; r += dr, c += dc) if (!i.cells[r][c].hidden) return [r, c];
    return from;
  }
  const attempt = <T>(work: () => T): T | undefined => {
    try { return work(); } catch (e) { if (!options.onError) throw e; options.onError(e as Error); return undefined; }
  };
  function render(): void {
    typing = undefined;
    drag = undefined;
    // Taking a focused text area away makes it report that it lost the focus; that is not typing.
    closing = true;
    for (const old of [...root.childNodes]) if (old !== live) old.remove();
    closing = false;
    svg = undefined;
    index = Math.max(0, Math.min(index, deck.count - 1));
    if (!deck.count) { root.append(tp('This presentation has no slides.', '呢份簡報冇投影片。')); return; }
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
    if (!i) { selected = undefined; cell = undefined; say(''); return; }
    if (cell && !i.cells?.[cell[0]]?.[cell[1]]) cell = undefined;
    const frame = document.createElementNS(SVG, 'g');
    if (i.rot) frame.setAttribute('transform', `rotate(${i.rot} ${i.x + i.w / 2} ${i.y + i.h / 2})`);
    const box = (tag: string, attrs: Record<string, string | number>) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); frame.append(e); return e; };
    box('rect', { x: i.x, y: i.y, width: i.w, height: i.h, fill: 'none', stroke: '#1a73e8', 'stroke-width': 1.5, 'pointer-events': 'none', 'data-selection': '' });
    const handle = deck.width / 100;
    if (!options.readOnly) box('rect', { x: i.x + i.w - handle, y: i.y + i.h - handle, width: handle * 2, height: handle * 2, fill: '#1a73e8', 'data-handle': '' }).setAttribute('style', 'cursor: nwse-resize');
    if (cell) {
      const b = cellBox(i, cell);
      box('rect', { x: b.x, y: b.y, width: b.w, height: b.h, fill: '#1a73e822', stroke: '#1a73e8', 'stroke-width': 3, 'pointer-events': 'none', 'data-at': cell.join() });
    }
    svg.append(frame);
    const items = deck.slide(index).items;
    const n = items.findIndex((x) => x.id === i.id) + 1, name = i.name || tp('Box', '框');
    say(cell ? tp(`${name}, row ${cell[0] + 1}, column ${cell[1] + 1}`, `${name}，第 ${cell[0] + 1} 列第 ${cell[1] + 1} 欄`)
      : tp(`${name}, box ${n} of ${items.length}`, `${name}，第 ${n} 個框，共 ${items.length} 個`));
  }
  function select(id: string | undefined): void {
    if (id === selected) return;
    selected = id;
    cell = undefined;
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
    if (cell) { cell = undefined; render(); }
    const i = item();
    const g = id ? [...(svg?.querySelectorAll<SVGGElement>('[data-id]') ?? [])].find((n) => n.getAttribute('data-id') === id) : undefined;
    if (options.readOnly || !i || !g) return;
    drag = { id: i.id, size, ...at(e), item: i, g, turn: g.getAttribute('transform') ?? '', dx: 0, dy: 0 };
  });
  /** A new width or height: never under 4 points, unless it was thinner already, like a flat line. */
  const sized = (now: number, by: number) => (by ? Math.max(Math.min(4, now), now + by) : now);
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
    else run({ type: 'resize', slide: index, id: d.id, w: sized(d.item.w, d.dx), h: sized(d.item.h, d.dy) });
    render();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);

  function type(cell?: [number, number]): void {
    if (typing) return;
    const i = item();
    const paras = cell ? i?.cells?.[cell[0]]?.[cell[1]]?.text : i?.text;
    if (!i || !paras || options.readOnly) return;
    const area = document.createElement('textarea');
    area.value = plainText(paras).replace(/\v/g, '\u2028');
    area.setAttribute('aria-label', tp('Text of the box', '框入面嘅文字'));
    const before = area.value;
    const pct = (v: number, of: number) => `${(v / of) * 100}%`;
    const b = cell ? cellBox(i, cell) : i;
    Object.assign(area.style, { position: 'absolute', left: pct(b.x, deck.width), top: pct(b.y, deck.height), width: pct(Math.max(b.w, 72), deck.width), height: pct(Math.max(b.h, 36), deck.height), font: 'inherit', boxSizing: 'border-box', resize: 'none' });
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
    const at = (e.target as Element).closest?.('[data-cell]')?.getAttribute('data-cell');
    type(at ? (at.split(',').map(Number) as [number, number]) : undefined);
  });

  root.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    const items = deck.count ? deck.slide(index).items : [];
    const i = item();
    const enter = e.key === 'Enter' || e.key === 'F2';
    const arrow = e.key.startsWith('Arrow');
    let used = true;
    if (e.key === 'PageDown' || (!selected && e.key === 'ArrowRight')) api.show(index + 1);
    else if (e.key === 'PageUp' || (!selected && e.key === 'ArrowLeft')) api.show(index - 1);
    else if (!selected && (enter || e.key === ' ') && items.length) select(items[0].id);
    else if (e.key === 'Escape' && cell) { cell = undefined; render(); }
    else if (e.key === 'Escape' && selected) select(undefined);
    else if (e.key === 'Tab' && i && !mod) {
      const next = items[items.findIndex((x) => x.id === i.id) + (e.shiftKey ? -1 : 1)];
      select(next?.id);
      // Past the last box the key does what it always does, so the stage is never a trap.
      used = !!next;
    } else if (cell && i && arrow) { cell = step(i, cell, e.key); render(); }
    else if (!cell && i?.kind === 'table' && enter) { cell = [0, 0]; render(); }
    else if (options.readOnly) used = false;
    else if (mod && key === 'z' && !e.shiftKey) api.undo();
    else if (mod && (key === 'y' || (key === 'z' && e.shiftKey))) api.redo();
    else if (i && !cell && (e.key === 'Delete' || e.key === 'Backspace')) run({ type: 'delete', slide: index, id: i.id });
    else if (i && enter) type(cell);
    else if (i && arrow && !mod) {
      const by = e.shiftKey ? 10 : 1;
      const dx = e.key === 'ArrowLeft' ? -by : e.key === 'ArrowRight' ? by : 0, dy = e.key === 'ArrowUp' ? -by : e.key === 'ArrowDown' ? by : 0;
      if (e.altKey) run({ type: 'resize', slide: index, id: i.id, w: sized(i.w, dx), h: sized(i.h, dy) });
      else run({ type: 'move', slide: index, id: i.id, x: i.x + dx, y: i.y + dy });
    } else used = false;
    if (used) e.preventDefault();
  });

  const stop = deck.listen(() => { render(); options.onChange?.(deck); });
  const api: Stage = {
    get index() { return index; },
    get selected() { return selected; },
    show(i) { if (i < 0 || i >= deck.count || i === index) return; typing?.blur(); index = i; selected = undefined; cell = undefined; render(); options.onSelect?.(undefined); },
    select,
    run: (command) => (options.readOnly ? undefined : run(command)),
    undo: () => { if (!options.readOnly) deck.undo(); },
    redo: () => { if (!options.readOnly) deck.redo(); },
    destroy() { stop(); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); root.remove(); },
  };
  render();
  return api;
}
