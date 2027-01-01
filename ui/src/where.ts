// Where these screens run. The main app and the Windows drive bring a door of their own; a browser page has none.
// The drive has fewer things behind that door than the main app, so "no door for this" does not mean "a browser".
export const inBrowser = (): boolean => !(globalThis as any).materialStorage;
