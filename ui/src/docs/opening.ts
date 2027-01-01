// What a double click on a document does. Kept on this computer.
const KEY = 'material-storage.docs.open.v1';
export type DocOpen = 'here' | 'other' | 'show';
/** The desktop app's way of handing a file to another program, where there is one. */
export const outsideOpener = (): ((id: string) => unknown) | undefined => (globalThis as any).materialStorage?.storage?.outside;
export const docOpen = (): DocOpen => { try { const v = localStorage.getItem(KEY); return v === 'show' || (v === 'other' && outsideOpener()) ? v : 'here'; } catch { return 'here'; } };
export const setDocOpen = (v: string): void => { try { localStorage.setItem(KEY, v); } catch { /* no storage */ } };
