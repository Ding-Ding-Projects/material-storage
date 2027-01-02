// A page or a sheet of the iPhone app, as the phone draws it: lines, files, pictures and cards, with what each press does.
// What it says is sent as JSON, and only when it changed. What it does stays here.
import { inOwnWords, say } from './native';

export interface Swipe { id: string; label: string; icon: string; tone: string; run: () => unknown }
export interface Line {
  /** The title is a name that a person gave. */
  theirs?: boolean;
  id: string; title: string; sub?: string; icon?: string; tone?: string; thumb?: string; star?: boolean; dot?: string; dotLabel?: string; share?: number;
  after?: string; afterLabel?: string; picked?: boolean; bad?: boolean; faded?: boolean; big?: boolean; badge?: string; colour?: string; group?: string; groupIcon?: string;
  lead?: Swipe; trail?: Swipe[]; buttons?: Line[];
  run?: () => unknown;
  /** The button behind the text: three dots, a switch or another sign. */
  also?: () => unknown;
}
export type Style = 'files' | 'grid' | 'folders' | 'photos' | 'lines' | 'tiles' | 'chips' | 'cards' | 'note' | 'empty' | 'colours' | 'buttons';
export interface Part { id: string; style: Style; title?: string; more?: string; onMore?: () => unknown; items: (Line | false | undefined | null)[] }
export interface Field { hint: string; text?: string; regex?: boolean; regexLabel: string; wrong?: string; leads?: boolean; more?: string; /** The name of the button that opens the builder for patterns. */ build?: string; onBuild?: () => unknown; onLead?: () => unknown; onMore?: () => unknown; onType?: (text: string, regex: boolean) => void }
export interface Picking { title: string; all?: string; done: string; more?: string; bar: Line[]; onAll?: () => unknown; onDone?: () => unknown; onMore?: () => unknown }
export interface Page {
  theirs?: boolean; id: string; title: string; sub?: string; up?: string; tools?: Line[]; search?: Field; picking?: Picking; words?: Record<string, string>; parts: (Part | false | undefined | null)[];
  onHold?: (id: string, part: string) => unknown; onPicked?: (ids: string[]) => unknown; onPickFrom?: () => unknown; onRefresh?: () => unknown;
}

interface Kept { page: Page; json: string; does: Map<string, () => unknown> }
const kept = new Map<string, Kept>();
const bare = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== false && typeof v !== 'function')) as Partial<T>;

/** The words of a page, without what it does. */
export function pack(p: Page): { json: string; does: Map<string, () => unknown> } {
  const does = new Map<string, () => unknown>(), note = (part: string, id: string, act: string, f?: () => unknown) => { if (f) does.set(`${part}\n${id}\n${act}`, f); };
  const line = (part: string, l: Line): object => {
    note(part, l.id, '', l.run); note(part, l.id, 'more', l.also); note(part, l.id, 'after', l.also); note(part, l.id, 'switch', l.also ?? l.run);
    for (const s of [l.lead, ...(l.trail ?? [])]) if (s) note(part, l.id, `swipe ${s.id}`, s.run);
    for (const b of l.buttons ?? []) note(part, l.id, b.id, b.run);
    return { ...bare(l), lead: l.lead && bare(l.lead), trail: l.trail?.map(bare), buttons: l.buttons?.map(bare) };
  };
  if (p.search) { note('', '@search', '', p.search.onLead); note('', '@tune', '', p.search.onMore); note('', '@build', '', p.search.onBuild); }
  if (p.picking) { const k = p.picking; note('@tools', '@all', '', k.onAll); note('@tools', '@done', '', k.onDone); note('@bar', '@more', '', k.onMore); for (const b of k.bar) note('@bar', b.id, '', b.run); }
  for (const s of p.parts) if (s && s.onMore) note('', `@more ${s.id}`, '', s.onMore);
  const json = JSON.stringify(inOwnWords({
    theirs: p.theirs, id: p.id, title: p.title, sub: p.sub || undefined, up: p.up, words: p.words, tools: p.tools?.map((x) => line('@tools', x)), search: p.search && bare(p.search),
    picking: p.picking && { ...bare(p.picking), bar: p.picking.bar.map(bare) },
    sections: p.parts.filter((s): s is Part => !!s).map((s) => ({ id: s.id, style: s.style, title: s.title, more: s.more, items: s.items.filter((x): x is Line => !!x).map((x) => line(s.id, x)) })).filter((s) => s.items.length),
  }));
  return { json, does };
}
export function show(p: Page, how: 'screen' | 'sheet' = 'screen', o: Record<string, unknown> = {}): void {
  const { json, does } = pack(p), was = kept.get(p.id); kept.set(p.id, { page: p, json, does });
  if (was?.json !== json) say(how, { ...o, json });
}
/** The phone closed it, or it is to be sent again from the start. */
export const forget = (id?: string): void => { if (id === undefined) { kept.clear(); closed.clear(); return; } const k = kept.get(id); if (k) closed.set(id, k.does); kept.delete(id); };
/** What a sheet did. A press in it closes it first and is told after that. */
const closed = new Map<string, Map<string, () => unknown>>();
export const pageOf = (id: string): Page | undefined => kept.get(id)?.page;
/** Does what was pressed. False when that is not there any more. */
export function pressed(screen: string, part: string, id: string, act = ''): boolean { const f = (kept.get(screen)?.does ?? closed.get(screen))?.get(`${part}\n${id}\n${act}`); if (!f) return false; void f(); return true; }
