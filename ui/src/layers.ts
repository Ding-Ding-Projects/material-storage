// What lies on top of the page: menus, dropdown lists and dialogs. Each one hears Escape by itself while the
// focus is inside it. When the focus is anywhere else, such as on the button that was pressed with the mouse,
// Escape still goes to the one on top.
interface Layer { el: HTMLElement; escape: () => void; drop?: () => unknown; aside?: Aside }
/** For a layer that may not be lost: out of the page while the files are locked, and back or ended afterwards. `away` answers false when there is nothing to keep, and then the layer is closed. */
export interface Aside { away(): boolean; back(): void; end(): void }
const layers: Layer[] = [];
const onKey = (e: KeyboardEvent) => {
  if (e.key !== 'Escape' || e.isComposing) return;
  while (layers.length && !layers[layers.length - 1].el.isConnected) layers.pop();
  const top = layers[layers.length - 1];
  if (!top || e.composedPath().includes(top.el)) return;
  e.preventDefault(); e.stopImmediatePropagation(); top.escape();
};

/** Puts a layer on top. The answer takes it away again. `drop` closes it without asking, for when the files are locked. `aside` keeps it for afterwards instead. */
export function onTop(el: HTMLElement, escape: () => void, drop?: () => unknown, aside?: Aside): () => void {
  if (!layers.length) addEventListener('keydown', onKey, true);
  const layer = { el, escape, drop, aside }; layers.push(layer);
  return () => { const i = layers.indexOf(layer); if (i >= 0) layers.splice(i, 1); if (!layers.length) removeEventListener('keydown', onKey, true); };
}
const waiting: Aside[] = [];
/** The files are open again: what was put aside comes back as it was left, the lowest first. */
export function layersBack(): void { for (const a of waiting.splice(0).reverse()) a.back(); }
/** Nobody is signed in any more, so nothing comes back. */
export function layersEnd(): void { for (const a of waiting.splice(0)) a.end(); }
/** Closes every one of them, or puts it aside, the top one first: none may stay above the lock screen. It waits for what they still save. */
export async function closeLayers(): Promise<void> {
  const saving: unknown[] = [];
  for (const l of [...layers].reverse()) try { if (l.aside?.away()) waiting.push(l.aside); else saving.push((l.drop ?? l.escape)()); } catch { /* the next one still closes */ }
  await Promise.allSettled(saving);
}
