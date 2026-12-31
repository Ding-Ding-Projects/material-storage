// Where files go that leave the app. The page only says "to my downloads" or "ask me"; which folder that is, is
// known here. `saves()` gives the folder for saved files from the settings, `pick()` opens the folder window.
export async function sendTo(o, { saves, pick }) {
  const to = o?.to ?? {};
  if (typeof to.dir === 'string' && to.dir) return o;
  if (to.ask) { const dir = await pick(); return dir ? { ...o, to: { dir } } : null; }
  return { ...o, to: { dir: saves() } };
}
