// The part of a slider before its handle is filled. Browsers that draw no such part themselves are told where the
// handle stands through --at, also when the app moved it and not a hand.
export const filled = (e: HTMLInputElement): string => {
  const least = Number(e.min || 0), most = Number(e.max || 100), part = most > least ? (Number(e.value) - least) / (most - least) : 0;
  return `${Math.round(Math.min(1, Math.max(0, part)) * 1000) / 10}%`;
};
const fill = (e: HTMLInputElement) => { const at = filled(e); if (e.style.getPropertyValue('--at') !== at) e.style.setProperty('--at', at); };
export function watchSliders(): void {
  let soon = 0;
  const all = () => { soon = 0; for (const e of document.querySelectorAll<HTMLInputElement>('input[type="range"]')) fill(e); };
  const later = () => { soon ||= requestAnimationFrame(all); };
  addEventListener('input', (e) => { const x = e.target; if (x instanceof HTMLInputElement && x.type === 'range') fill(x); later(); }, true);
  addEventListener('change', later, true);
  new MutationObserver(later).observe(document.documentElement, { childList: true, characterData: true, subtree: true });
}
