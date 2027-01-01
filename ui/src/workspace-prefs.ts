// Stored choices for the docked workspace and the drawing surface. One field of the settings
// record, so export, import and reset treat it like every other choice.
export interface SavedLayout { name: string; layout: object; at: number }
export interface WorkspacePrefs {
  layout: object | null;
  saved: SavedLayout[];
  start: 'restore' | 'default';
  locked: string[];
  drawDock: 'top' | 'bottom' | 'left';
  drawMinimised: boolean;
}

export const workspaceDefaults: WorkspacePrefs = { layout: null, saved: [], start: 'restore', locked: [], drawDock: 'bottom', drawMinimised: false };

const obj = (v: unknown): object | null => (v && typeof v === 'object' && !Array.isArray(v) && JSON.stringify(v).length < 200_000 ? (v as object) : null);

export function sanitizeWorkspace(raw: unknown): WorkspacePrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const saved = Array.isArray(r.saved) ? r.saved : [];
  return {
    layout: obj(r.layout),
    saved: saved.filter((s: any) => s && typeof s.name === 'string' && s.name.trim() && s.name.length <= 60 && obj(s.layout))
      .map((s: any) => ({ name: s.name, layout: s.layout, at: Number(s.at) || 0 })).slice(0, 20),
    start: r.start === 'default' ? 'default' : 'restore',
    locked: Array.isArray(r.locked) ? r.locked.filter((x): x is string => typeof x === 'string').slice(0, 100) : [],
    drawDock: r.drawDock === 'top' || r.drawDock === 'left' ? r.drawDock : 'bottom',
    drawMinimised: r.drawMinimised === true,
  };
}

/** A kept arrangement without some of its pages, or null when nothing else was in it. */
export function withoutPages(layout: object, which: (key: string) => boolean): object | null {
  const l = structuredClone(layout) as any; if (!l.panels || !l.grid?.root || !Object.keys(l.panels).some(which)) return layout;
  for (const k of Object.keys(l.panels)) if (which(k)) delete l.panels[k];
  const group = (g: any): boolean => { if (!Array.isArray(g?.views)) return true; g.views = g.views.filter((k: string) => !which(k)); if (!g.views.includes(g.activeView)) g.activeView = g.views[0]; if (!g.views.length && l.activeGroup === g.id) delete l.activeGroup; return g.views.length > 0; };
  const node = (n: any): boolean => { if (n.type === 'leaf') return group(n.data); n.data = (n.data ?? []).filter(node); return n.data.length > 0; };
  for (const k of ['floatingGroups', 'popoutGroups', 'edgeGroups']) if (Array.isArray(l[k])) l[k] = l[k].filter((g: any) => group(g?.data));
  return node(l.grid.root) && Object.keys(l.panels).length ? l : null;
}
