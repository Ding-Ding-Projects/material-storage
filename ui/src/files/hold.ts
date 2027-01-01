// Picking with a finger. Holding a file or a photo picks it, and while anything is picked a tap adds or takes away one more.
// The same goes for a mouse once "Select" was pressed. It listens in one place, so every list of files has it.
import * as pick from './pick';

const HOLD = 420, FAR = 10, ITEM = '.f-tile[data-key], .f-row[data-key], .f-photos [data-key]', OWN = '.f-dots, a, input, mr-select';
let timer: ReturnType<typeof setTimeout> | undefined, at = { x: 0, y: 0 }, by = '', held = '', quiet = 0;
const itemOf = (e: Event): HTMLElement | null => (e.target as Element | null)?.closest?.<HTMLElement>(ITEM) ?? null;
const drop = () => { clearTimeout(timer); timer = undefined; };
const stop = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation(); };
function take(el: HTMLElement): void {
  const id = el.dataset.key!; drop(); held = id; quiet = Date.now(); if (!pick.isPicked(id)) pick.tap(id, { ctrl: true }); try { navigator.vibrate?.(12); } catch { /* no such thing here */ }
}
export function start(on: Document = document): void {
  on.addEventListener('pointerdown', (e) => {
    by = e.pointerType; held = ''; drop(); const el = itemOf(e); if (!el || by === 'mouse' || (e.target as Element).closest('.f-dots')) return;
    // The system would begin to drag a picture of it instead.
    if (el.draggable) { el.draggable = false; on.addEventListener('pointerdown', () => { el.draggable = true; }, { once: true, capture: true }); }
    at = { x: e.clientX, y: e.clientY }; timer = setTimeout(() => take(el), HOLD);
  }, { capture: true });
  on.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - at.x, e.clientY - at.y) > FAR) drop(); }, { capture: true, passive: true });
  for (const end of ['pointerup', 'pointercancel', 'scroll']) on.addEventListener(end, drop, { capture: true, passive: true });
  // Android asks for the menu on a long touch. The three dots open it, and so does "More" in the bar of what is picked.
  on.addEventListener('contextmenu', (e) => { const el = itemOf(e); if (!el || by === 'mouse' || !by) return; stop(e); if (held !== el.dataset.key) take(el); }, { capture: true });
  on.addEventListener('click', (e) => {
    const el = itemOf(e); if (!el) return;
    // The finger that held it lets go, and that is no tap.
    if (held && Date.now() - quiet < 1500 && held === el.dataset.key) { held = ''; stop(e); return; } held = '';
    if (!(e.target as Element).closest(OWN) && (pick.choosing() || (by !== 'mouse' && by && pick.count()))) { stop(e); pick.tap(el.dataset.key!, { ctrl: !e.shiftKey, shift: e.shiftKey }); }
  }, { capture: true });
}
