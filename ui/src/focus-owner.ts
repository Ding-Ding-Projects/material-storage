// Who has the keyboard after the address in the bar has changed. One rule, for every way there is of getting there:
//   1. A dialog on top of everything keeps it.
//   2. What the person is at keeps it, when that is still in front: a field, a document or a button in a panel that was on
//      screen already, or the search field at the top while the search is the page in front.
//   3. A menu speaks for the place it was opened on. It stays, with the keyboard, for as long as that place would keep it.
//   4. Everything else goes to the page that is now in front.
// A press that brings another panel forward, the focus, a menu and the new address reach us in any order, so nothing here
// asks what happened first: a menu knows the address its place had when it opened, and the shell which panel was on screen.
const MODAL = '[aria-modal="true"], .f-viewer, md-dialog, dialog[open]';
const address = (hash = location.hash): string => hash.replace(/^#\/?/, '') || 'home';

interface Origin { el: Element | null; route?: string }
const menus = new WeakMap<Element, Origin>();
let pressed: Element | null = null;
if (typeof addEventListener === 'function') {
  for (const type of ['pointerdown', 'contextmenu', 'click', 'keydown']) addEventListener(type, (e) => { const at = e.composedPath()[0]; pressed = at instanceof Element ? at : null; }, true);
}

/** The panel an element is in. The row of tabs above a panel belongs to the panel that shows under it. */
const pageOf = (el: Element | null | undefined): HTMLElement | null => el?.closest<HTMLElement>('.dock-page') ?? el?.closest('.dv-groupview')?.querySelector<HTMLElement>('.dock-page') ?? null;
const searching = (el: Element | null | undefined): boolean => el?.id === 'find' && /^search\b/.test(address());

const WRITTEN = '[contenteditable]:not([contenteditable=false])', FOCUSED = `${WRITTEN}, a[href], button, input, textarea, select, [tabindex]`;
/**
 * Remembers what a menu was opened on: what was pressed last, or else what has the focus. The answer is what gets the
 * keyboard when the menu closes: what had it before, unless that is in another panel. A finger held on a document beside
 * opens its menu before that document has the focus, and the words typed afterwards belong there.
 */
export function openedOn(menu: Element, before: HTMLElement | null): HTMLElement | null {
  const el = pressed?.isConnected && !pressed.closest('.context-menu') ? pressed : before, page = pageOf(el);
  menus.set(menu, { el, route: page?.dataset.route });
  if (!el || !page?.contains(el) || page.contains(before)) return before;
  return el.closest<HTMLElement>(WRITTEN) ?? page.querySelector<HTMLElement>(WRITTEN) ?? el.closest<HTMLElement>(FOCUSED);
}

/** Whether a menu is still in front of the place it was opened on. */
export function menuStays(menu: Element): boolean {
  const from = menus.get(menu);
  return !!from && ((from.route !== undefined && from.route === address()) || searching(from.el));
}

/** What keeps the keyboard. `place` is a panel that was there already, so its page stays where it was as well. */
export type Keeps = 'dialog' | 'place' | 'field' | null;
/** `front` is the panel now in front, when it was on screen before the address changed. */
export function keepsFocus(front: HTMLElement | undefined, at: Element | null = document.activeElement): Keeps {
  if (at?.closest(MODAL)) return 'dialog';
  const menu = at?.closest('.context-menu');
  if (menu) return menuStays(menu) ? (searching(menus.get(menu)!.el) ? 'field' : 'place') : null;
  if (front?.isConnected && front.contains(at)) return 'place';
  return searching(at) ? 'field' : null;
}
