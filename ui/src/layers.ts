// What lies on top of the page: menus, dropdown lists and dialogs. Each one hears Escape by itself while the
// focus is inside it. When the focus is anywhere else, such as on the button that was pressed with the mouse,
// Escape still goes to the one on top.
interface Layer { el: HTMLElement; escape: () => void }
const layers: Layer[] = [];
const onKey = (e: KeyboardEvent) => {
  if (e.key !== 'Escape' || e.isComposing) return;
  while (layers.length && !layers[layers.length - 1].el.isConnected) layers.pop();
  const top = layers[layers.length - 1];
  if (!top || e.composedPath().includes(top.el)) return;
  e.preventDefault(); e.stopImmediatePropagation(); top.escape();
};

/** Puts a layer on top. The answer takes it away again. */
export function onTop(el: HTMLElement, escape: () => void): () => void {
  if (!layers.length) addEventListener('keydown', onKey, true);
  const layer = { el, escape }; layers.push(layer);
  return () => { const i = layers.indexOf(layer); if (i >= 0) layers.splice(i, 1); if (!layers.length) removeEventListener('keydown', onKey, true); };
}
