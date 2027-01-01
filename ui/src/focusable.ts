// What the Tab key stops at, in one place for everything that keeps the focus inside itself. The buttons of Material are
// elements of their own, so a search for "button" alone passes them by.
const STOPS = 'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"]), md-filled-button, md-filled-tonal-button, md-outlined-button, md-text-button, md-icon-button, md-outlined-text-field, md-outlined-select, mr-select, iframe, md-switch, md-filter-chip';

/** Every stop inside an element, in the order of the page, without the ones that are switched off. */
export const stopsIn = (el: HTMLElement): HTMLElement[] => [...el.querySelectorAll<HTMLElement>(STOPS)].filter((e) => !e.hasAttribute('disabled'));
