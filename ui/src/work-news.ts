// Tells the bar at the foot that something moved, so that it alone is drawn again and not the whole page.
let hear = (): void => {};
export const onWork = (fn: () => void): void => { hear = fn; };
export const workChanged = (): void => hear();
