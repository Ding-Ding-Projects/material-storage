// Tells the bar at the foot that something moved, so that it alone is drawn again and not the whole page.
const hear = new Set<() => void>();
export const onWork = (fn: () => void): void => { hear.add(fn); };
export const workChanged = (): void => { for (const f of hear) f(); };
