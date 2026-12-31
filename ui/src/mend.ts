// What a message says is missing can be put right where the message is, without a trip to Settings.
// Each entry changes the very same stored value as its page does, then tries again.
export type Need = 'token' | 'offline' | 'editor';
export interface Mender { label: () => string; run: (again: () => void) => void | Promise<void> }
const menders = new Map<string, Mender>();
export const canMend = (need: Need, m: Mender): void => { menders.set(need, m); };
export const mender = (need: string | undefined): Mender | undefined => (need ? menders.get(need) : undefined);
