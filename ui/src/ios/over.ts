// Dialogs, sheets and the viewer of the pages stand over everything on the iPhone, also over the bar at the foot. While one
// is open the page lets what lies under it show through. A sheet follows the finger and closes when it is pulled down.
import { say } from './native';

const OVER = '.scrim, md-dialog[open], .plain-dialog, .f-viewer, .mr-moment, .guide-card, .onboarding';
let on = false;
function look(): void {
  const now = !!document.body.querySelector(OVER); if (now === on) return; on = now;
  document.documentElement.toggleAttribute('data-over', now); say('over', { on: now });
}
export function watchModals(): void {
  new MutationObserver(look).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
  pull();
  // The keyboard takes the foot of the screen; a sheet moves up by as much.
  const v = window.visualViewport, keys = () => document.documentElement.style.setProperty('--keys', `${Math.max(0, Math.round(innerHeight - (v?.height ?? innerHeight)))}px`); v?.addEventListener('resize', keys);
}
const still = () => document.documentElement.dataset.motion === 'reduced';
/** Pulling a sheet down by its top, or from anywhere in it once it is scrolled to its start. */
function pull(): void {
  let el: HTMLElement | null = null, from = 0, at = 0, when = 0, by = 0, sure = false;
  addEventListener('touchstart', (e) => {
    el = null; if (e.touches.length !== 1) return; const t = e.target as HTMLElement, s = t.closest<HTMLElement>('.scrim > :is(.sheet, .palette, .super-confirm, .onboarding)'); if (!s || t.closest('input, textarea, select, input[type=range], canvas, .cm-editor, [data-no-pull], .hold-btn')) return;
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
