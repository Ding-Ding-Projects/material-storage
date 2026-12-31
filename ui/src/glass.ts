// How much glass the window wears. Little, the look every copy starts with: Google's own Material 3,
// where only what floats over the page for a while (a menu, a tooltip, a dialog, the bar of running
// work) is a little see-through. Solid: the same look with none at all. Full: the earlier look, clear
// panes with lights behind them. Light: those panes, and nothing blurs.
// Left to itself it steps down for good reasons only: the system asks for less transparency, the
// person asks for more contrast, or this computer draws too slowly.
import type { Settings } from './settings';
import { calmRoles, rolesFor, type Roles } from './roles';

export type Glass = 'little' | 'full' | 'light' | 'solid';
let slow = false;
const wantsSolid = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-transparency: reduce)').matches;

export function glassFor(s: Pick<Settings, 'glass' | 'contrast'>): Glass {
  if (s.contrast) return 'solid';
  if (s.glass !== 'auto') return s.glass;
  return wantsSolid() || slow ? 'solid' : 'little';
}

/** The colours as this much glass shows them. What has no blur behind it gets its opaque twin. */
export function dressed(r: Roles, glass: Glass): Roles {
  if (glass === 'full') return r;
  return glass === 'little' ? r : { ...r, pop: r.o2 };
}
/** All colours of the window for one chosen colour. */
export const coloursFor = (seed: string, dark: boolean, glass: Glass): Roles => dressed(calm(glass) ? calmRoles(seed, dark) : rolesFor(seed, dark), glass);
/** Whether it is Google's look, with the glass on or off, and not the earlier panes. */
export const calm = (glass: Glass): boolean => glass === 'little' || glass === 'solid';

/** The middle time between frames, in milliseconds. A few long ones are work, not a weak computer. */
export const middle = (frames: number[]): number => [...frames].sort((a, b) => a - b)[Math.floor(frames.length / 2)] ?? 0;
const TOO_SLOW = 34;

/** Watches one second of movement. Two slow ones in a row and the blur goes, until the app starts again. */
export function watchFrames(stepDown: () => void): void {
  if (typeof requestAnimationFrame !== 'function' || slow) return;
  let bad = 0, resting = 0;
  const look = () => {
    if (slow || document.hidden) return;
    const frames: number[] = [];
    let last = 0;
    const tick = (now: number) => {
      if (last) frames.push(now - last);
      last = now;
      if (frames.length < 45) { requestAnimationFrame(tick); return; }
      bad = middle(frames) > TOO_SLOW ? bad + 1 : 0;
      if (bad >= 2) { slow = true; removeEventListener('hashchange', soon); stepDown(); }
    };
    requestAnimationFrame(tick);
  };
  const soon = () => { clearTimeout(resting); resting = window.setTimeout(look, 40); };
  addEventListener('hashchange', soon);
}
