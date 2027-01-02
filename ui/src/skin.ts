// A phone may draw the frame, the lists, the menus and the short messages itself. It then puts its skin on here, and the
// shared parts ask it first. Without one, which is everywhere but in the iPhone app, nothing changes.
import type { Location } from './router';
import type { MenuItem } from './ui';
import type { Item } from './files/client';
import type { SearchState } from './regex/search-box';

export interface Skin {
  /** Whether the phone draws this page itself, so that the web has nothing to draw. */
  covers(l: Location): boolean;
  /** After every drawing: the page that is open, or that a cover such as the sign-in lies over everything. */
  drawn(l: Location, covered: boolean): void;
  /** Running work moved on. */
  work(): void;
  menu(items: MenuItem[]): void;
  toast(text: string, o: { action?: string; onAction?: () => void; timeout?: number; tone?: 'error' | 'info' }): void;
  /** Shows a file itself. False leaves it to the viewer of the page. */
  look(x: Item, others: Item[]): boolean;
  /** The sheet with everything about a file, or about the page when nothing was given. */
  about?(one?: Item): boolean;
  /** The builder for patterns in a sheet of its own, for a search bar that has no room for it. */
  patterns?(s: SearchState, change: () => void, done?: () => void): void;
}
let worn: Skin | undefined;
export const skin = (): Skin | undefined => worn;
export const wear = (s: Skin | undefined): void => { worn = s; };
