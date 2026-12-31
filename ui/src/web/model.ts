// A site as plain data: pages of elements inside elements, a look they share, and lists of data.
export type Width = 'base' | 'tablet' | 'phone';
export type State = Width | 'hover';
export type Css = Record<string, string>;
export interface El { id: string; kind: string; name?: string; set: Record<string, string>; css: Partial<Record<State, Css>>; kids?: El[]; hidden?: boolean; locked?: boolean }
export interface Page { id: string; name: string; path: string; title: string; about: string; body: El[]; /** Only for people who sign in. */ closed?: boolean }
export interface Site { v: 1; name: string; look: Record<string, string>; header: El[]; footer: El[]; pages: Page[]; data: Record<string, Record<string, string>[]>; parts: El[]; css: string }

let last = 0;
export const newId = (): string => `e${Date.now().toString(36)}${(last++ % 1296).toString(36).padStart(2, '0')}${Math.random().toString(36).slice(2, 5)}`;
export const LOOK: Record<string, string> = { main: '#6750a4', onMain: '#ffffff', paper: '#fffbfe', card: '#f3edf7', ink: '#1d1b20', soft: '#5b5663', line: '#d8d0de', font: "system-ui, 'Segoe UI', Roboto, sans-serif", headings: "system-ui, 'Segoe UI', Roboto, sans-serif", radius: '16px', gap: '24px', wide: '1120px' };

export type Place = 'before' | 'after' | 'inside';
/** The lists an element can stand in: the page, then what every page shares. */
export const roots = (s: Site, page: Page): El[][] => [s.header, page.body, s.footer];

export function find(lists: El[][], id: string): { el: El; list: El[]; at: number; path: El[] } | undefined {
  for (const list of lists) {
    const walk = (l: El[], path: El[]): ReturnType<typeof find> => {
      for (let i = 0; i < l.length; i++) {
        if (l[i].id === id) return { el: l[i], list: l, at: i, path };
        const r = l[i].kids && walk(l[i].kids!, [...path, l[i]]);
        if (r) return r;
      }
      return undefined;
    };
    const r = walk(list, []);
    if (r) return r;
  }
  return undefined;
}

/** A copy with names of its own all the way down. */
export function copyOf(e: El): El { return { ...structuredClone(e), id: newId(), ...(e.kids ? { kids: e.kids.map(copyOf) } : {}) }; }

export function put(lists: El[][], e: El, target: string, place: Place): boolean {
  if (target.startsWith('root:')) { lists[Number(target.slice(5))]?.push(e); return true; }
  const t = find(lists, target);
  if (!t) return false;
  if (place === 'inside') { if (!t.el.kids) return false; t.el.kids.push(e); } else t.list.splice(t.at + (place === 'after' ? 1 : 0), 0, e);
  return true;
}
/** Moves it, unless that would put it inside itself. */
export function move(lists: El[][], id: string, target: string, place: Place): boolean {
  const from = find(lists, id);
  if (!from || id === target || from.el.locked) return false;
  const to = target.startsWith('root:') ? undefined : find(lists, target);
  if (!target.startsWith('root:') && (!to || to.path.some((p) => p.id === id) || (place === 'inside' && !to.el.kids))) return false;
  from.list.splice(from.at, 1);
  return put(lists, from.el, target, place);
}

const text = (v: unknown, most = 20_000) => (typeof v === 'string' ? v.slice(0, most) : '');
export const pathOf = (s: string): string => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9/]+/g, '-').replace(/-*\/-*/g, '/').replace(/^[-/]+|[-/]+$/g, '').replace(/\/{2,}/g, '/');
const strings = (o: unknown, most?: number): Record<string, string> => Object.fromEntries(Object.entries(o && typeof o === 'object' && !Array.isArray(o) ? o : {}).filter(([k, v]) => /^[A-Za-z][\w-]{0,40}$/.test(k) && typeof v === 'string').map(([k, v]) => [k, text(v, most)]));

/** Reads a saved or brought-in site, and keeps only what this app can draw. */
export function readSite(raw: unknown, kinds: (k: string) => boolean, box: (k: string) => boolean): Site {
  const r = raw as Partial<Site> | null;
  if (!r || typeof r !== 'object' || r.v !== 1 || !Array.isArray(r.pages) || !r.pages.length) throw new Error('This is not a site from this app.');
  const seen = new Set<string>(); let count = 0;
  const el = (e: any, depth: number): El[] => {
    if (!e || typeof e !== 'object' || !kinds(e.kind) || depth > 40 || ++count > 20_000) return [];
    let id = typeof e.id === 'string' && /^[a-z][\w-]{1,40}$/.test(e.id) ? e.id : newId();
    if (seen.has(id)) id = newId();
    seen.add(id);
    return [{ id, kind: e.kind, ...(e.name ? { name: text(e.name, 60) } : {}), set: strings(e.set, 2_000_000), css: Object.fromEntries((['base', 'tablet', 'phone', 'hover'] as const).filter((w) => e.css?.[w]).map((w) => [w, strings(e.css[w], 400)])), ...(e.hidden ? { hidden: true } : {}), ...(e.locked ? { locked: true } : {}), ...(box(e.kind) ? { kids: list(e.kids, depth + 1) } : {}) }];
  };
  const list = (l: unknown, depth = 0): El[] => (Array.isArray(l) ? l.flatMap((e) => el(e, depth)) : []);
  const paths = new Set<string>();
  const pages = r.pages.slice(0, 500).map((p: any, i): Page => { let path = i === 0 ? '' : pathOf(text(p?.path, 200)) || `page-${i + 1}`; while (paths.has(path)) path = `${path}-${i + 1}`; paths.add(path); return { id: newId(), name: text(p?.name, 80) || `Page ${i + 1}`, path, title: text(p?.title, 200), about: text(p?.about, 500), body: list(p?.body), ...(p?.closed === true ? { closed: true } : {}) }; });
  const data = Object.fromEntries(Object.entries(r.data ?? {}).filter(([k, v]) => /^[\w -]{1,60}$/.test(k) && Array.isArray(v)).map(([k, v]) => [k, (v as unknown[]).slice(0, 5000).map((row) => Object.fromEntries(Object.entries(row && typeof row === 'object' ? row : {}).map(([a, b]) => [a.slice(0, 60), typeof b === 'string' ? b : b === null || b === undefined ? '' : typeof b === 'object' ? JSON.stringify(b) : String(b)])))]));
  return { v: 1, name: text(r.name, 80) || 'Site', look: { ...LOOK, ...strings(r.look, 300) }, header: list(r.header), footer: list(r.footer), pages, data, parts: list(r.parts), css: text(r.css, 200_000) };
}
