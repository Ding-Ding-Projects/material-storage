// Whether the last thing that happened was a finger on the screen. A search field that takes the focus by itself would
// then open the keyboard over the very list the person wants to read, so it waits until it is tapped.
let last = '';
if (typeof addEventListener === 'function') {
  addEventListener('pointerdown', (e) => { last = (e as PointerEvent).pointerType ?? ''; }, { capture: true, passive: true });
  // The keyboard on the screen only writes while a field has the focus, and a press comes before the next menu.
  addEventListener('keydown', () => { last = 'key'; }, { capture: true, passive: true });
}
export const byFinger = (): boolean => (last ? last === 'touch' || last === 'pen' : typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches);
