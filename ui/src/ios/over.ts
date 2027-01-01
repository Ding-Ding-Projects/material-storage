// Dialogs, sheets and the viewer of the pages stand over everything on the iPhone, also over the bar at the foot. While one
// is open the page lets what lies under it show through. A sheet follows the finger and closes when it is pulled down.
import { say } from './native';

const OVER = '.scrim, md-dialog[open], .plain-dialog, .f-viewer, .mr-moment, .guide-card, .onboarding, .float-panel';
let on = false;
function look(): void {
  const now = !!document.body.querySelector(OVER); if (now === on) return; on = now;
  document.documentElement.toggleAttribute('data-over', now); say('over', { on: now });
}
export function watchModals(): void {
  new MutationObserver(look).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
  pull(); holds(); edge();
  // A panel has no ground of its own to press beside it.
  // The system makes no click of a touch on the bare page, so the touch itself counts.
  let beside = false; const bare = (e: Event) => e.target === document.documentElement || e.target === document.body;
  addEventListener('touchstart', (e) => { beside = e.touches.length === 1 && bare(e); }, { passive: true }); addEventListener('touchmove', () => { beside = false; }, { passive: true });
  addEventListener('touchend', (e) => { const p = document.querySelector<HTMLElement>('.float-panel'); if (p && beside && bare(e)) p.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
  // The keyboard takes the foot of the screen; a sheet moves up by as much.
  const v = window.visualViewport, keys = () => document.documentElement.style.setProperty('--keys', `${Math.max(0, Math.round(innerHeight - (v?.height ?? innerHeight)))}px`); v?.addEventListener('resize', keys);
}
/** A long touch on a page opens the menu that the right button opens on a computer. The system sends nothing for it. */
function holds(): void {
  let timer: ReturnType<typeof setTimeout> | undefined, at = { x: 0, y: 0 }, held = false;
  const off = () => { clearTimeout(timer); timer = undefined; };
  addEventListener('touchstart', (e) => {
    off(); held = false; const t = e.target as HTMLElement, one = e.touches[0]; if (e.touches.length !== 1 || t.closest('input, textarea, [contenteditable], canvas, .hold-btn, .colour-field, pre, code, .cm-editor, .f-viewer')) return;
    at = { x: one.clientX, y: one.clientY }; timer = setTimeout(() => { held = true; say('knock', { how: 'medium' }); t.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, composed: true, clientX: at.x, clientY: at.y, button: 2 })); }, 480);
  }, { passive: true });
  addEventListener('touchmove', (e) => { const o = e.touches[0]; if (timer && Math.hypot(o.clientX - at.x, o.clientY - at.y) > 10) off(); }, { passive: true });
  // Letting go after the menu came is no press.
  addEventListener('touchend', (e) => { off(); if (held) { held = false; e.preventDefault(); } }, { passive: false }); addEventListener('touchcancel', off);
}
const still = () => document.documentElement.dataset.motion === 'reduced';
/** A file that is open in a page of its own goes away with the swipe from the edge, like any other page. */
function edge(): void {
  let el: HTMLElement | null = null, from = 0, high = 0, at = 0, when = 0, by = 0, sure = false;
  addEventListener('touchstart', (e) => { el = null; const o = e.touches[0]; if (e.touches.length !== 1 || o.clientX > 26 || document.querySelector('.scrim, md-dialog[open]')) return; el = document.querySelector('.f-viewer'); from = at = o.clientX; high = o.clientY; when = performance.now(); by = 0; sure = false; }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (!el) return; const o = e.touches[0], d = o.clientX - from; if (!sure) { if (Math.abs(o.clientY - high) > 14) { el = null; return; } if (d < 8) return; sure = true; }
    by = o.clientX - at; at = o.clientX; when = performance.now(); e.preventDefault(); el.style.transition = 'none'; el.style.transform = `translateX(${Math.max(0, d)}px)`;
  }, { passive: false });
  const end = () => {
    if (!el || !sure) { el = null; return; } const s = el, far = at - from > innerWidth * 0.35 || (by > 5 && performance.now() - when < 80); el = null; s.style.transition = still() ? 'none' : 'transform .26s cubic-bezier(.2,.9,.3,1)';
    if (!far) { s.style.transform = ''; return; }
    s.style.transform = 'translateX(100%)'; setTimeout(() => { s.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); setTimeout(() => { if (s.isConnected) s.style.transform = ''; }, 60); }, still() ? 0 : 200);
  };
  addEventListener('touchend', end); addEventListener('touchcancel', end);
}
/** Pulling a sheet down by its top, or from anywhere in it once it is scrolled to its start. */
function pull(): void {
  let el: HTMLElement | null = null, from = 0, at = 0, when = 0, by = 0, sure = false;
  addEventListener('touchstart', (e) => {
    el = null; if (e.touches.length !== 1) return; const t = e.target as HTMLElement, s = t.closest<HTMLElement>('.scrim > :is(.sheet, .palette, .super-confirm, .onboarding), .float-panel'); if (!s || t.closest('input, textarea, select, input[type=range], canvas, .colour-field, .cm-editor, [data-no-pull], .hold-btn')) return;
    for (let p: HTMLElement | null = t; p && p !== s.parentElement; p = p.parentElement) if (p.scrollTop > 0) return;
    el = s; from = at = e.touches[0].clientY; when = performance.now(); by = 0; sure = false;
  }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (!el) return; const y = e.touches[0].clientY, d = y - from; if (!sure) { if (d < -6) { el = null; return; } if (d < 10) return; sure = true; }
    by = y - at; at = y; when = performance.now(); e.preventDefault(); el.style.transition = 'none'; el.style.transform = `translateY(${Math.max(0, d)}px)`;
  }, { passive: false });
  const end = () => {
    if (!el || !sure) { el = null; return; } const s = el, d = at - from; el = null; const fast = by > 6 && performance.now() - when < 80;
    s.style.transition = still() ? 'none' : 'transform .28s cubic-bezier(.2,.9,.3,1)';
    if (d > Math.min(160, s.offsetHeight * 0.35) || fast) { s.style.transform = 'translateY(110%)'; setTimeout(() => { s.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); setTimeout(() => { if (s.isConnected) { s.style.transform = ''; } }, 60); }, still() ? 0 : 180); }
    else s.style.transform = '';
  };
  addEventListener('touchend', end); addEventListener('touchcancel', end);
}
