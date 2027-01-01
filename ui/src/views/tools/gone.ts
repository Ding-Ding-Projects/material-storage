// What pages of tools keep in mind about servers belongs to the person who is signed in. Once the files are locked or
// somebody signs out, all of it goes.
import { on } from '../../files/client';

const goes = new Set<() => void>(); let heard = false;
/** `f` lets go of what a page remembers. */
export const onGone = (f: () => void): void => { goes.add(f); };
export const allGone = (): void => { for (const f of goes) f(); };
/** Called by whoever first asks a storage something. */
export function hearGone(): void { if (heard) return; heard = true; on('state', (s) => { if (!s.signedIn || s.locked) allGone(); }); }
/** For tests, which change the storage behind the page. */
export const deafGone = (): void => { heard = false; };
