// The site that is open: what is chosen, every step that can be taken back, and its saving.
import { redraw } from '../../../load';
import { askBridge, canAct } from '../../../bridge';
import { toast } from '../../../ui';
import { El, Page, Site, State, copyOf, find, move, newId, put, roots, Place } from '../../../web/model';
import { buildSite } from '../../../web/build';
import { kindOf, make } from '../../../web/library';

interface Step { label: string; site: string; page: string; at: number }
export const w = {
  id: '', site: undefined as Site | undefined, page: '', width: 'base' as 'base' | 'tablet' | 'phone', at: 'base' as State,
  picked: [] as string[], left: 'blocks', right: 'content', dark: false, preview: false, saved: true, error: '',
  steps: [] as Step[], now: -1, clip: [] as El[],
};
export const page = (): Page => w.site!.pages.find((p) => p.id === w.page) ?? w.site!.pages[0];
export const lists = (): El[][] => roots(w.site!, page());
export const chosen = (): El | undefined => (w.picked.length ? find(lists(), w.picked[w.picked.length - 1])?.el : undefined);
export const nameOf = (e: El, words: (p: [string, string]) => string): string => e.name || `${words(kindOf(e.kind)!.name)}${e.set.text ? `: ${e.set.text.slice(0, 24)}` : ''}`;

export function openSite(id: string, site: Site): void {
  Object.assign(w, { id, site, page: site.pages[0].id, picked: [], width: 'base', at: 'base', preview: false, saved: true, error: '', steps: [], now: -1 });
  mark('Opened');
  redraw();
}
function mark(label: string): void {
  const snap = JSON.stringify(w.site), last = w.steps[w.now];
  if (last && last.site === snap) return;
  w.steps.length = w.now + 1;
  // Letters typed one after another in the same box are one step.
  if (last && w.now > 0 && last.label === label && label.startsWith('Changed') && Date.now() - last.at < 1200) Object.assign(last, { site: snap, at: Date.now() });
  else w.steps.push({ label, site: snap, page: w.page, at: Date.now() });
  let size = 0;
  for (let i = w.steps.length - 1; i >= 0; i--) { size += w.steps[i].site.length; if ((size > 60_000_000 || w.steps.length - i > 300) && i < w.steps.length - 2) { w.steps.splice(0, i + 1); break; } }
  w.now = w.steps.length - 1;
}
export function change(label: string, f: () => void | boolean): void {
  if (!w.site) return;
  if (f() === false) return;
  mark(label); save(); redraw();
}
export function goTo(i: number): void {
  const s = w.steps[i]; if (!s) return;
  w.now = i; w.site = JSON.parse(s.site); w.page = w.site!.pages.some((p) => p.id === s.page) ? s.page : w.site!.pages[0].id;
  w.picked = w.picked.filter((x) => find(lists(), x));
  save(); redraw();
}
export const undo = (): void => { if (w.now > 0) goTo(w.now - 1); };
export const redo = (): void => { if (w.now < w.steps.length - 1) goTo(w.now + 1); };

let timer: ReturnType<typeof setTimeout> | undefined, saving: Promise<void> = Promise.resolve();
export function save(): void { w.saved = false; clearTimeout(timer); timer = setTimeout(() => void flush(), 700); }
/** Writes what is waiting. Resolves true when it is on the disk. */
export async function flush(): Promise<boolean> {
  clearTimeout(timer);
  if (!w.site || w.saved || !canAct()) return !!w.site && canAct();
  const id = w.id, site = w.site, snap = JSON.stringify(site);
  let ok = false;
  saving = saving.then(async () => {
    const r = await askBridge({ op: 'site-save', id, files: buildSite(site) });
    ok = r.ok;
    if (w.id !== id) return;
    if (r.ok) { w.error = ''; if (JSON.stringify(w.site) === snap) w.saved = true; } else { if (!w.error) toast(r.error ?? '', { tone: 'error' }); w.error = r.error ?? ''; }
    redraw();
  });
  await saving;
  return ok;
}

export const pick = (id: string, more = false): void => { w.picked = more ? (w.picked.includes(id) ? w.picked.filter((x) => x !== id) : [...w.picked, id]) : id ? [id] : []; redraw(); };
/** The chosen ones without those inside another chosen one, in page order. */
export function tops(): El[] { const l = lists(); const got = new Set(w.picked); const out: El[] = []; const walk = (x: El[]) => x.forEach((e) => { if (got.has(e.id)) out.push(e); else if (e.kids) walk(e.kids); }); l.forEach(walk); return out; }

export function add(e: El, target?: string, place: Place = 'after'): void {
  change(`Added ${kindOf(e.kind)!.name[0]}`, () => {
    const l = lists(), c = chosen();
    const ok = target ? put(l, e, target, place) : c ? put(l, e, c.id, c.kids ? 'inside' : 'after') : put(l, e, 'root:1', 'inside');
    if (!ok) return false;
    w.picked = [e.id]; w.right = 'content';
    return true;
  });
}
export const addKind = (id: string, target?: string, place?: Place): void => add(make(id), target, place);
export const moveTo = (ids: string[], target: string, place: Place): void => change('Moved', () => { let ok = false; for (const id of place === 'after' ? [...ids].reverse() : ids) ok = move(lists(), id, target, place) || ok; return ok; });
export function step(dir: -1 | 1): void {
  const c = chosen(); if (!c || c.locked) return;
  change('Moved', () => {
    const f = find(lists(), c.id)!, next = f.at + dir;
    if (next >= 0 && next < f.list.length) { f.list.splice(f.at, 1); f.list.splice(next, 0, c); return true; }
    const parent = f.path[f.path.length - 1]; // At an end: out of its box.
    return parent ? move(lists(), c.id, parent.id, dir < 0 ? 'before' : 'after') : false;
  });
}
export const remove = (): void => change('Deleted', () => { const gone = tops().filter((e) => !e.locked); if (!gone.length) return false; for (const e of gone) { const f = find(lists(), e.id)!; f.list.splice(f.at, 1); } w.picked = []; return true; });
export const duplicate = (): void => change('Duplicated', () => { const made: string[] = []; for (const e of tops()) { const n = copyOf(e); put(lists(), n, e.id, 'after'); made.push(n.id); } if (!made.length) return false; w.picked = made; return true; });
export const copyEls = (): void => { w.clip = tops().map((e) => structuredClone(e)); redraw(); };
export const paste = (): void => change('Pasted', () => { if (!w.clip.length) return false; const made = w.clip.map(copyOf), c = chosen(); let last = c?.id; for (const e of made) { put(lists(), e, last ?? 'root:1', !last ? 'inside' : last === c?.id && c.kids ? 'inside' : 'after'); last = e.id; } w.picked = made.map((e) => e.id); return true; });
export const wrap = (kind: string): void => change('Grouped', () => { const t = tops(); if (!t.length || t.some((e) => e.locked)) return false; const box = make(kind, {}, []); put(lists(), box, t[0].id, 'before'); for (const e of t) move(lists(), e.id, box.id, 'inside'); w.picked = [box.id]; return true; });
export const unwrap = (): void => change('Ungrouped', () => { const c = chosen(); if (!c?.kids?.length || c.locked) return false; const f = find(lists(), c.id)!; f.list.splice(f.at, 1, ...c.kids); w.picked = c.kids.map((k) => k.id); return true; });
export const setOn = (e: El, key: string, value: string): void => change(`Changed ${key}`, () => { e.set[key] = value; });
export const setCss = (e: El, key: string, value: string): void => change(`Changed ${key}`, () => { const c = { ...e.css[w.at] }; if (value) c[key] = value; else delete c[key]; if (Object.keys(c).length) e.css[w.at] = c; else delete e.css[w.at]; });
export const addPage = (name: string, path: string): void => change('Added a page', () => { const p: Page = { id: newId(), name, path, title: '', about: '', body: [] }; w.site!.pages.push(p); w.page = p.id; w.picked = []; });

export interface Diff { kind: 'added' | 'removed' | 'moved' | 'content' | 'look'; name: string; page: string; what?: string }
/** What differs between two versions, element by element. */
export function diff(a: Site, b: Site): Diff[] {
  const index = (s: Site) => { const m = new Map<string, { e: El; page: string; place: string }>(); const walk = (l: El[], p: string, up: string) => l.forEach((e, i) => { m.set(e.id, { e, page: p, place: `${p}/${up}/${i}` }); if (e.kids) walk(e.kids, p, e.id); }); walk(s.header, 'Header', ''); s.pages.forEach((p) => walk(p.body, p.name, '')); walk(s.footer, 'Footer', ''); return m; };
  const x = index(a), y = index(b), out: Diff[] = [], label = (e: El) => e.name || e.set.text?.slice(0, 40) || kindOf(e.kind)!.name[0];
  for (const [id, o] of x) if (!y.has(id)) out.push({ kind: 'removed', name: label(o.e), page: o.page });
  for (const [id, n] of y) {
    const o = x.get(id);
    if (!o) { out.push({ kind: 'added', name: label(n.e), page: n.page }); continue; }
    const set = Object.keys({ ...o.e.set, ...n.e.set }).filter((k) => o.e.set[k] !== n.e.set[k]);
    if (set.length) out.push({ kind: 'content', name: label(n.e), page: n.page, what: set.join(', ') });
    if (JSON.stringify(o.e.css) !== JSON.stringify(n.e.css) || o.e.hidden !== n.e.hidden) out.push({ kind: 'look', name: label(n.e), page: n.page });
    if (o.place.split('/').slice(0, 2).join() !== n.place.split('/').slice(0, 2).join()) out.push({ kind: 'moved', name: label(n.e), page: n.page });
  }
  if (JSON.stringify(a.look) !== JSON.stringify(b.look)) out.push({ kind: 'look', name: 'The look of the whole site', page: '' });
  return out;
}
