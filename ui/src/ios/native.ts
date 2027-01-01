// The door to the part of the iPhone app that is written in Swift (phone/ios/Look and LookPlugin.swift).
interface Cap { PluginHeaders?: { name: string }[]; nativePromise(plugin: string, what: string, o: object): Promise<any>; addListener?(plugin: string, event: string, f: (o: any) => void): unknown }
const cap = (): Cap | undefined => (globalThis as { Capacitor?: Cap }).Capacitor;
/** The phone only names this part when the new look is switched on. */
export const here = (): boolean => !!cap()?.PluginHeaders?.some((p) => p.name === 'Look');
export const say = (what: string, o: Record<string, unknown> = {}): void => { void cap()?.nativePromise('Look', 'say', { ...o, what }).catch((e: unknown) => console.warn(`The phone did not take ${what}:`, e)); };
export const hear = (f: (what: string, o: any) => void): void => { cap()?.addListener?.('Look', 'did', (o: { what: string }) => f(o.what, o)); };
