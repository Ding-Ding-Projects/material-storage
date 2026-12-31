// The loud movements, kept for what deserves them: a message leaves the box it was written in, a
// finished piece of work throws shapes, something deleted breaks apart, and a change of colour
// spreads from the finger. Each follows a thing that really happened, and none can be clicked.
import { SHAPES } from '../shapes';
import { ghost, insideScroller, layer, onScreen, play, timing } from './play';

let press = { x: 0, y: 0, el: null as Element | null };
let row: Element | null = null;
const ROW = '[data-key], [data-m]';
const took = (x: number, y: number, el: Element) => {
  press = { x, y, el };
  // A press in a menu or a question is about the row that opened it.
  if (!el.closest?.('.context-menu, .scrim, [popover]')) row = el.closest?.(ROW) ?? null;
};
/** Where the person last pressed, by finger or by key. */
export const pressed = (): { x: number; y: number } => (press.x || press.y ? press : { x: innerWidth / 2, y: innerHeight / 2 });

export function watchPress(): void {
  addEventListener('pointerdown', (e) => took(e.clientX, e.clientY, e.target as Element), true);
  addEventListener('keydown', (e) => {
    const el = document.activeElement;
    if ((e.key !== 'Enter' && e.key !== ' ') || !el || el === document.body) return;
    const r = el.getBoundingClientRect();
    took(r.left + r.width / 2, r.top + r.height / 2, el);
  }, true);
}

const COLOURS = ['--x', '--p', '--c2', '--c3', '--c4'];
const gone = (el: Element) => () => el.remove();

/** Shapes thrown from a point. They rise, turn and fall. */
export function burst(x: number, y: number, many = 18, reach = 1): void {
  const t = timing('burst');
  if (!t) return;
  const host = layer();
  for (let i = 0; i < many; i++) {
    const bit = host.appendChild(document.createElement('i'));
    const size = 10 + ((i * 7) % 16), turn = (i / many) * Math.PI * 2 + (i % 3) * 0.3, far = (90 + ((i * 53) % 130)) * t.amount * reach;
    bit.className = 'mr-bit';
    Object.assign(bit.style, { left: `${x - size / 2}px`, top: `${y - size / 2}px`, width: `${size}px`, height: `${size}px`, background: `var(${COLOURS[i % COLOURS.length]})`, clipPath: `var(--shape-${SHAPES[i % SHAPES.length]})` });
    const dx = Math.cos(turn) * far, dy = Math.sin(turn) * far - 60 * t.amount * reach, spin = (i % 2 ? 1 : -1) * (180 + i * 20);
    play(bit, 'burst', [
      { transform: 'translate(0, 0) scale(.2)', opacity: 1, easing: 'cubic-bezier(.1, .8, .3, 1)' },
      { transform: `translate(${dx}px, ${dy}px) scale(1) rotate(${spin / 2}deg)`, opacity: 1, offset: 0.45, easing: 'cubic-bezier(.5, 0, .9, .6)' },
      { transform: `translate(${dx * 1.25}px, ${dy + 190 * t.amount * reach}px) scale(.6) rotate(${spin}deg)`, opacity: 0 },
    ], { id: `burst-${i}`, delay: (i % 4) * 18, easing: 'linear', done: gone(bit) });
  }
}

// Seven pieces that fit together exactly, as corners in percent of the thing that breaks.
export const PIECES: [number, number][][] = [
  [[0, 0], [42, 0], [30, 38]], [[42, 0], [100, 0], [64, 34], [30, 38]], [[100, 0], [100, 52], [64, 34]], [[0, 0], [30, 38], [0, 62]],
  [[30, 38], [64, 34], [52, 72]], [[0, 62], [30, 38], [52, 72], [24, 100], [0, 100]], [[64, 34], [100, 52], [100, 100], [76, 100], [52, 72]], [[52, 72], [76, 100], [24, 100]],
];

export function shatter(copy: Element, r: DOMRect, parent?: Element | null): void {
  const t = timing('shatter');
  if (!t || !onScreen(r)) return;
  PIECES.forEach((p, i) => {
    const box = ghost(copy.cloneNode(true) as Element, r, parent);
    box.classList.add('mr-shard');
    box.style.clipPath = `polygon(${p.map(([x, y]) => `${x}% ${y}%`).join(', ')})`;
    const mx = p.reduce((n, c) => n + c[0], 0) / p.length, my = p.reduce((n, c) => n + c[1], 0) / p.length;
    box.style.transformOrigin = `${mx}% ${my}%`;
    const dx = (mx - 50) * 2.4 * t.amount, dy = (my - 50) * 0.7 * t.amount, spin = ((mx - 50) / 2.2 + (i % 2 ? 9 : -9)) * t.amount;
    play(box, 'shatter', [
      { transform: 'none', opacity: 1 },
      { transform: `translate(${dx * 0.12}px, ${dy * 0.12}px) rotate(${spin * 0.08}deg)`, opacity: 1, offset: 0.16, easing: 'cubic-bezier(.3, 0, .8, .5)' },
      { transform: `translate(${dx}px, ${dy + 230 * t.amount}px) rotate(${spin}deg) scale(.86)`, opacity: 0 },
    ], { easing: 'cubic-bezier(.2, 0, 0, 1)', delay: i * t.stagger, done: gone(box) });
  });
}

const keyOf = (el: Element) => el.getAttribute('data-key') ?? el.getAttribute('data-m');
let breaking = '';
/** Whether this row is breaking apart already, so it needs no other way of leaving. */
export const isBreaking = (key: string): boolean => breaking === key;

/** The row or card the person was pressing something in. */
export const pressedRow = (): Element | null => (row?.isConnected ? row : null);

/**
 * Call when the person has agreed to something that may delete the row they pressed in. If the row
 * then really leaves the page, it leaves in pieces. If it stays, nothing happens.
 */
export function breakWhenGone(from: Element | null): void {
  const row = from, key = row && keyOf(row);
  if (!row || !key || !timing('shatter') || !row.isConnected) return;
  const r = row.getBoundingClientRect(), copy = row.cloneNode(true) as Element, parent = row.parentElement, page = location.hash;
  if (!onScreen(r) || !insideScroller(row, r)) return;
  const watch = new MutationObserver(() => {
    if (location.hash !== page) { end(); return; }
    // A list may give the row's own element to the next row, so the name on it counts, not the element.
    if (row.isConnected && keyOf(row) === key) return;
    if ([...document.querySelectorAll(ROW)].some((x) => keyOf(x) === key)) return;
    end();
    shatter(copy, r, parent);
  });
  const end = () => { watch.disconnect(); clearTimeout(limit); setTimeout(() => { breaking = ''; }, 100); };
  const limit = setTimeout(end, 20_000);
  breaking = key;
  watch.observe(document.querySelector('.dock-host') ?? document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-key', 'data-m'] });
}

/** The newest thing you said flies out of the box it was written in. Call before it is drawn. */
export function launch(from: Element | null, button?: Element | null): void {
  const t = timing('launch');
  if (!t || !from) return;
  const start = from.getBoundingClientRect(), b = button?.getBoundingClientRect(), before = document.querySelectorAll('.c-thread .me').length;
  let tries = 0;
  const look = () => {
    const all = document.querySelectorAll<HTMLElement>('.c-thread .me'), bub = all[all.length - 1]?.querySelector<HTMLElement>('.c-bub') ?? all[all.length - 1];
    if ((all.length <= before && tries < 20) || !bub) { if (tries++ < 30) requestAnimationFrame(look); return; }
    const r = bub.getBoundingClientRect(), dx = start.left - r.left, dy = start.top - r.top;
    play(bub, 'launch', [
      { transform: `translate(${dx}px, ${dy}px) scale(.94)`, transformOrigin: '0 0', opacity: 0.4 },
      { transform: `translate(${dx * 0.3}px, ${-14 * t.amount}px) scale(1.02)`, transformOrigin: '0 0', opacity: 1, offset: 0.6 },
      { transform: 'none', transformOrigin: '0 0', opacity: 1 },
    ]);
    if (b) burst(b.left + b.width / 2, b.top + b.height / 2, 9, 0.55);
  };
  requestAnimationFrame(look);
}

let spreading = 0;
/** A new colour or theme spreads as a circle from where the person pressed. */
export function spread(change: () => void): void {
  const start = (document as any).startViewTransition?.bind(document);
  const t = timing('spread');
  if (!t || !start || document.hidden || Date.now() - spreading < 900) { change(); return; }
  spreading = Date.now();
  const { x, y } = pressed(), far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)), root = document.documentElement;
  root.dataset.travel = 'spread';
  const vt = start(change);
  vt.ready?.then(() => play(root, 'spread', [{ clipPath: `circle(0 at ${x}px ${y}px)` }, { clipPath: `circle(${far}px at ${x}px ${y}px)` }], { pseudoElement: '::view-transition-new(root)' }), () => {});
  const tidy = () => { if (root.dataset.travel === 'spread') delete root.dataset.travel; };
  vt.finished.then(tidy, tidy);
}
