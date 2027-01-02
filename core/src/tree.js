// Section 5: files and folders, worked out from lists of changes. The same lists give the same
// tree in whatever order they arrive.
export const ROOT = 'root';
const FIELDS = new Set(['parent', 'name', 'kind', 'trash', 'star', 'color', 'note', 'tags', 'cur']), SHAPE = new Set(['parent', 'name', 'kind']);
export const later = (a, b) => (a[0] - b[0]) || (a[1] - b[1]) || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0);
const goodTime = (t) => Array.isArray(t) && t.length === 3 && Number.isSafeInteger(t[0]) && Number.isSafeInteger(t[1]) && typeof t[2] === 'string';

export function createTree(dev, now = Date.now) {
  const nodes = new Map(); // id -> { f: { field: [value, time] }, vers: Map }
  const packs = new Map(), chunks = new Map(), gone = new Map(), idle = new Map(), dead = new Map();
  let clock = [0, 0, dev], stamp = 0, view = null; const moved = new Set(); // whose place or name changed since the view was made
  const see = (t) => { if (later(t, clock) > 0) clock = [t[0], t[1], dev]; };
  /** A time later than every time seen so far, also when this computer's clock is behind. */
  const tick = () => { const n = now(); clock = n > clock[0] ? [n, 0, dev] : [clock[0], clock[1] + 1, dev]; return [...clock]; };
  const node = (id) => { let n = nodes.get(id); if (!n) nodes.set(id, (n = { f: {}, vers: new Map() })); return n; };
  const get = (id, f) => nodes.get(id)?.f[f]?.[0];

  function apply(op) {
    if (op.t) { if (!goodTime(op.t)) return; see(op.t); }
    switch (op.o) {
      case 'set': { if (!FIELDS.has(op.f) || !op.t || op.n === ROOT) return; const n = node(op.n), old = n.f[op.f]; if (!old || later(op.t, old[1]) > 0) { n.f[op.f] = [op.x, op.t]; if (SHAPE.has(op.f)) moved.add(op.n); } break; }
      case 'ver': if (op.t && Array.isArray(op.c)) node(op.n).vers.set(op.id, { id: op.id, size: op.size, mtime: op.mtime, cs: op.cs, c: op.c, t: op.t }); break;
      case 'pack': if (!packs.has(op.p) && Array.isArray(op.c)) { packs.set(op.p, op.c); for (const c of op.c) { const at = chunks.get(c[0]); if (at) at.push([op.p, ...c.slice(1)]); else chunks.set(c[0], [[op.p, ...c.slice(1)]]); } } break;
      case 'idle': if (!(idle.get(op.p)?.[0] > op.t[0])) idle.set(op.p, op.t); break; // the newest one counts, in whatever order they come
      case 'drop': gone.set(op.p, op.t); break;
      case 'forget': dead.set(op.n, op.t); view = null; break;
      default: return; // from a newer version: kept in the list, not understood here
    }
    stamp++;
  }

  /** One new item goes into the view as it is. Working everything out anew for each of thousands of files would take ever longer. */
  function slip(id) {
    const { kids, parent, names, by, wanted } = view, n = nodes.get(id);
    if (names.has(id) || dead.has(id)) return dead.has(id) && !names.has(id);
    if (!get(id, 'kind') || typeof get(id, 'name') !== 'string') return true; // not whole yet, so nobody sees it
    const p = get(id, 'parent') ?? ROOT, name = get(id, 'name'), low = name.toLowerCase();
    if (wanted.has(id) || p === id || (p !== ROOT && !(names.has(p) && get(p, 'kind') === 'folder'))) return false;
    if (!kids.has(p)) kids.set(p, []); if (!by.has(p)) by.set(p, new Map()); const list = kids.get(p), last = list.at(-1);
    if (by.get(p).has(low) || (last && !(later(n.f.name[1], nodes.get(last).f.name[1]) > 0))) return false;
    list.push(id); parent.set(id, p); names.set(id, name); by.get(p).set(low, id); return true;
  }

  /** Folders with their items, names made different and loops opened. */
  function see2() {
    if (view) { let fits = true; for (const id of moved) if (!(fits = slip(id))) break; moved.clear(); if (fits) return view; }
    moved.clear();
    const kids = new Map([[ROOT, []]]), ids = [...nodes.keys()].filter((id) => !dead.has(id) && get(id, 'kind') && typeof get(id, 'name') === 'string').sort(), alive = new Set(ids), parent = new Map(), wanted = new Set(), by = new Map();
    for (const id of ids) { const p = get(id, 'parent'); if (p && p !== ROOT && !alive.has(p)) wanted.add(p); parent.set(id, p !== id && alive.has(p) && get(p, 'kind') === 'folder' ? p : ROOT); }
    for (const id of ids) { // smallest id first, so every device opens a loop at the same place
      const path = new Set(); let at = id;
      while (at !== ROOT && !path.has(at)) { path.add(at); at = parent.get(at); }
      if (at !== ROOT) { const loop = [at]; for (let x = parent.get(at); x !== at; x = parent.get(x)) loop.push(x); parent.set(loop.sort()[0], ROOT); }
    }
    for (const id of ids) { const p = parent.get(id); if (!kids.has(p)) kids.set(p, []); kids.get(p).push(id); }
    const names = new Map();
    for (const [at, list] of kids) {
      const mine = new Map(); by.set(at, mine);
      list.sort((a, b) => later(nodes.get(a).f.name[1], nodes.get(b).f.name[1]) || (a < b ? -1 : 1));
      const used = new Set(list.map((id) => get(id, 'name').toLowerCase())), taken = new Set();
      for (const id of list) {
        let n = get(id, 'name'); const low = n.toLowerCase();
        if (taken.has(low)) { const dot = get(id, 'kind') === 'file' ? n.lastIndexOf('.') : -1, a = dot > 0 ? n.slice(0, dot) : n, b = dot > 0 ? n.slice(dot) : ''; let i = 2; while (used.has(`${a} (${i})${b}`.toLowerCase())) i++; n = `${a} (${i})${b}`; used.add(n.toLowerCase()); }
        taken.add(n.toLowerCase()); names.set(id, n); mine.set(n.toLowerCase(), id);
      }
    }
    return (view = { kids, parent, names, by, wanted });
  }
  function item(id) {
    if (id === ROOT) return { id, kind: 'folder', name: '', parent: null, trash: false, star: false, tags: [] };
    const v = see2(); if (!v.names.has(id)) return null;
    const n = nodes.get(id), vers = [...n.vers.values()].sort((a, b) => later(b.t, a.t)), cur = n.vers.get(get(id, 'cur')) ?? vers[0];
    return { id, kind: get(id, 'kind'), name: v.names.get(id), parent: v.parent.get(id), trash: !!get(id, 'trash'), star: !!get(id, 'star'), color: get(id, 'color') ?? '', note: get(id, 'note') ?? '', tags: get(id, 'tags') ?? [], size: cur?.size ?? 0, mtime: cur?.mtime ?? n.f.name[1][0], version: cur?.id, versions: vers.length };
  }
  const inTrash = (id) => { for (let at = id; at && at !== ROOT; at = see2().parent.get(at)) if (get(at, 'trash')) return true; return false; };

  return {
    apply, tick, item, inTrash,
    /** Notes how these items stand and gives what puts them back so: only for changes that could not be written down. */
    hold(ids) {
      const was = ids.map((id) => { const n = nodes.get(id); return [id, n && { f: { ...n.f }, vers: new Map(n.vers) }, dead.get(id)]; });
      return () => { for (const [id, n, end] of was) { if (n) nodes.set(id, n); else nodes.delete(id); if (end) dead.set(id, end); else dead.delete(id); } stamp++; view = null; };
    },
    get stamp() { return stamp; },
    clock: () => [...clock],
    list: (id = ROOT, { trash = false } = {}) => (see2().kids.get(id) ?? []).map(item).filter((x) => x.trash === trash),
    /** The one item with this name in a folder, whatever the case of its letters. */
    named: (at, name) => { const id = see2().by.get(at)?.get(String(name).normalize('NFC').toLowerCase()); return id ? item(id) : null; },
    all: () => [...see2().names.keys()].map(item),
    parentOf: (id) => see2().parent.get(id) ?? null,
    under(id) { const out = [], go = (x) => { for (const k of see2().kids.get(x) ?? []) { out.push(k); go(k); } }; go(id); return out; },
    versions: (id) => [...(nodes.get(id)?.vers.values() ?? [])].sort((a, b) => later(b.t, a.t)),
    version: (id, ver) => { const it = item(id); return nodes.get(id)?.vers.get(ver ?? it?.version); },
    path(id) { const out = []; for (let at = id; at && at !== ROOT; at = see2().parent.get(at)) out.unshift(see2().names.get(at)); return out; },
    find(path) { const parts = (Array.isArray(path) ? path : path.split('/')).filter(Boolean); let at = ROOT; for (const p of parts) { const v = see2(), low = p.normalize('NFC').toLowerCase(), c = (v.kids.get(at) ?? []).filter((k) => !get(k, 'trash')), hit = c.find((k) => v.names.get(k) === p) ?? c.find((k) => v.names.get(k).normalize('NFC').toLowerCase() === low); if (!hit) return null; at = hit; } return at; },
    /** Where a chunk is: [pack, offset, stored length, plain length, compressed]. */
    where: (c) => (chunks.get(c) ?? []).filter(([p]) => !gone.has(p)),
    /** Since when nobody needs a part, or undefined. New files are not put onto such a part. */
    idle: (p) => idle.get(p)?.[0],
    knows: (p) => packs.has(p),
    /** Takes a part out as if it had never been there: only for one that no other device has heard of. */
    unpack(p) { for (const [c] of packs.get(p) ?? []) { const l = (chunks.get(c) ?? []).filter(([q]) => q !== p); if (l.length) chunks.set(c, l); else chunks.delete(c); } packs.delete(p); idle.delete(p); gone.delete(p); stamp++; },
    packs: () => [...packs.keys()].filter((p) => !gone.has(p)),
    /** A part that was given up after nobody had needed it for two weeks. */
    gone: (p) => gone.has(p),
    packChunks: (p) => packs.get(p) ?? [],
    /** Chunks that some file still needs. */
    needed() { const s = new Set(); for (const [id, n] of nodes) if (!dead.has(id)) for (const v of n.vers.values()) for (const c of v.c) s.add(c); return s; },
    /** Everything known, as one list of changes: a snapshot. */
    dump() {
      const ops = [];
      for (const [p, c] of packs) if (!gone.has(p)) ops.push({ o: 'pack', p, c });
      for (const [p, t] of idle) if (!gone.has(p)) ops.push({ o: 'idle', p, t });
      for (const [p, t] of gone) ops.push({ o: 'drop', p, t });
      for (const [n, t] of dead) ops.push({ o: 'forget', n, t });
      for (const [n, x] of nodes) if (!dead.has(n)) { for (const [f, [v, t]] of Object.entries(x.f)) ops.push({ o: 'set', n, f, x: v, t }); for (const v of x.vers.values()) ops.push({ o: 'ver', n, ...v }); }
      return ops;
    },
  };
}
