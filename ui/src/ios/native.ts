// The door to the part of the iPhone app that is written in Swift (phone/ios/Look and LookPlugin.swift).
import { applyVocabulary } from '../vocab';

/** What a person reads of it. Their own words for things are put in here, because nothing of this passes through the page. */
const READ = new Set(['title', 'sub', 'up', 'more', 'label', 'afterLabel', 'dotLabel', 'hint', 'regexLabel', 'build', 'wrong', 'done', 'all', 'action', 'close', 'none', 'group', 'note', 'old', 'said', 'name', 'picked']), FILES = ['files', 'grid', 'folders', 'photos'];
/** `theirs`: the title is a name that a person gave, so it stays as it is. Files and folders in a list always are. */
export function inOwnWords<T>(o: T, names = false): T {
  if (Array.isArray(o)) return o.map((x) => inOwnWords(x, names)) as T; if (!o || typeof o !== 'object') return o;
  const r = o as Record<string, unknown>, stays = names || r.theirs === true, inside = FILES.includes(r.style as string);
  return Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'theirs').map(([k, v]) => [k, typeof v === 'string' ? (READ.has(k) && !(k === 'title' && stays) ? applyVocabulary(v) : v) : inOwnWords(v, k === 'items' && inside)])) as T;
}

interface Cap { PluginHeaders?: { name: string }[]; nativePromise(plugin: string, what: string, o: object): Promise<any>; addListener?(plugin: string, event: string, f: (o: any) => void): unknown }
const cap = (): Cap | undefined => (globalThis as { Capacitor?: Cap }).Capacitor;
/** The phone only names this part when the new look is switched on. */
export const here = (): boolean => !!cap()?.PluginHeaders?.some((p) => p.name === 'Look');
export const say = (what: string, o: Record<string, unknown> = {}): void => { void cap()?.nativePromise('Look', 'say', { ...o, what }).catch((e: unknown) => console.warn(`The phone did not take ${what}:`, e)); };
export const hear = (f: (what: string, o: any) => void): void => { cap()?.addListener?.('Look', 'did', (o: { what: string }) => f(o.what, o)); };
