// Looking closer at a picture: two fingers, a double tap, the wheel, a drag, or the buttons. What is under the
// fingers stays under them, and the picture never leaves the screen.
export interface Look { zoom: number; x: number; y: number; turned: number; moving: boolean }
export const LEAST = 1, MOST = 12;
export const plainLook = (): Look => ({ zoom: 1, x: 0, y: 0, turned: 0, moving: false });
export const lookStyle = (l: Look): string => `transform:translate(${l.x}px, ${l.y}px) rotate(${l.turned}deg) scale(${l.zoom})${l.moving ? ';transition:none' : ''}`;

/** How far the picture may be moved from the middle before its edge comes into the screen. */
function hold(l: Look, box: HTMLElement): void {
  const img = box.querySelector('img'), side = l.turned % 180 !== 0, w = (side ? img?.offsetHeight : img?.offsetWidth) ?? 0, h = (side ? img?.offsetWidth : img?.offsetHeight) ?? 0;
  const mx = Math.max(0, (w * l.zoom - box.clientWidth) / 2), my = Math.max(0, (h * l.zoom - box.clientHeight) / 2);
  l.x = Math.max(-mx, Math.min(mx, l.x)) || 0; l.y = Math.max(-my, Math.min(my, l.y)) || 0;
}
/** Enlarges around a point of the screen, or around the middle. */
export function zoomTo(l: Look, to: number, box: HTMLElement | null, at?: { x: number; y: number }): void {
  const was = l.zoom; l.zoom = Math.max(LEAST, Math.min(MOST, to)); if (!box) return;
  const r = box.getBoundingClientRect(), px = at ? at.x - r.left - r.width / 2 : 0, py = at ? at.y - r.top - r.height / 2 : 0, k = l.zoom / was;
  l.x = px - (px - l.x) * k; l.y = py - (py - l.y) * k; hold(l, box);
}
export function turn(l: Look, box: HTMLElement | null): void { l.turned += 90; l.x = l.y = 0; if (box) hold(l, box); }

/** Hears the fingers on the box of a picture. `step` goes to the one before (-1) or the next one (1). */
export function hands(look: () => Look, changed: () => void, step: (by: number) => void) {
  const at = new Map<number, { x: number; y: number }>();
  let begun = { x: 0, y: 0, t: 0 }, tap = { x: 0, y: 0, t: 0 }, gap = 0, many = false;
  const middle = () => { const l = [...at.values()]; return { x: l.reduce((s, p) => s + p.x, 0) / l.length, y: l.reduce((s, p) => s + p.y, 0) / l.length }; };
  const apart = () => { const [a, b] = [...at.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const box = (e: Event) => e.currentTarget as HTMLElement;
  return {
    down(e: PointerEvent) {
      if (e.button > 0) return; const el = box(e); try { el.setPointerCapture(e.pointerId); } catch { /* it is up again */ }
      if (!at.size) { many = false; begun = { x: e.clientX, y: e.clientY, t: e.timeStamp }; } at.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (at.size === 2) { many = true; gap = apart(); } look().moving = true;
    },
    move(e: PointerEvent) {
      const p = at.get(e.pointerId); if (!p) return; const l = look(), was = middle(); p.x = e.clientX; p.y = e.clientY; const now = middle();
      if (at.size === 1 && l.zoom === 1) return;
      l.x += now.x - was.x; l.y += now.y - was.y;
      if (at.size === 2) { const g = apart(); if (gap > 0 && g > 0) zoomTo(l, l.zoom * (g / gap), box(e), now); gap = g; } else hold(l, box(e));
      changed();
    },
    up(e: PointerEvent) {
      const p = at.get(e.pointerId); if (!p) return; at.delete(e.pointerId); if (at.size) { if (at.size === 2) gap = apart(); return; }
      const l = look(), dx = e.clientX - begun.x, dy = e.clientY - begun.y, t = e.timeStamp; l.moving = false;
      if (e.type === 'pointerup' && !many) {
        if (Math.hypot(dx, dy) < 12 && t - begun.t < 350) {
          if (t - tap.t < 350 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 40) { zoomTo(l, l.zoom > 1 ? 1 : 2.5, box(e), { x: e.clientX, y: e.clientY }); tap.t = 0; } else tap = { x: e.clientX, y: e.clientY, t };
        } else if (l.zoom === 1 && e.pointerType !== 'mouse' && Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) { step(dx < 0 ? 1 : -1); return; }
      }
      changed();
    },
    wheel(e: WheelEvent) { const l = look(); if (!e.ctrlKey && l.zoom === 1) return; e.preventDefault(); zoomTo(l, l.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), box(e), { x: e.clientX, y: e.clientY }); changed(); },
  };
}
