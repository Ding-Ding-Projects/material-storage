// The ids of an .odp and what points at them. An id names one thing in content.xml: a copy gets new
// ones, and what pointed at a thing that was taken out lets go of it.
import { El, XNode, attrOf, elements, isEl, setAttr } from './xml';

const IDS = new Set(['xml:id', 'text:id', 'draw:id', 'form:id', 'anim:id']);
/** Attributes that hold one id. */
const AIMS = new Set(['smil:targetElement', 'draw:shape-id', 'draw:start-shape', 'draw:end-shape', 'draw:control', 'draw:caption-id', 'text:continue-list', 'presentation:master-element']);
/** One time of an animation that waits for something: "id9.click", or "id3.end+1s". */
const EVENT = /^(\s*)(\S.*?)(\.(?:begin|end|beginEvent|endEvent|repeatEvent|repeat|click|dblclick|doubleclick|mouseover|mouseout|mouseenter|mouseleave|next|prev|activate|focus|blur|stopaudio)\b[^]*)$/;

function each(e: El, visit: (x: El) => void): void {
  visit(e);
  for (const k of elements(e)) each(k, visit);
}
/** The ids an element has itself. Glue points are numbered within their shape, so theirs are not ids of the file. */
const own = (e: El) => (e.tag === 'draw:glue-point' ? [] : e.attrs.filter((a) => IDS.has(a.c)));

export const ownIds = (e: El): string[] => own(e).map((a) => a.v);

export function idsIn(e: El, out = new Set<string>()): Set<string> {
  each(e, (x) => { for (const a of own(x)) out.add(a.v); });
  return out;
}

/** Move an element's own ids to the one that now stands for it. */
export function handOn(from: El, to: El): void {
  for (const a of own(from)) {
    setAttr(from, a.c, undefined);
    to.attrs.push(a);
    to.open = null;
  }
}

/** An id is written once: of several copies of one element only the first keeps it. */
export function unshared(e: El, seen: Set<string>): El {
  each(e, (x) => {
    const ids = own(x);
    for (const a of ids.filter((i) => seen.has(i.v))) setAttr(x, a.c, undefined);
    for (const a of ids) seen.add(a.v);
  });
  return e;
}

/**
 * New ids for everything in a copied page, with what pointed at the old ones inside it following,
 * links from the page to itself included.
 */
export function rename(page: El, fresh: () => string, from: string | undefined, to: string): void {
  const renamed = new Map<string, string>();
  each(page, (x) => {
    for (const a of own(x)) {
      let next = renamed.get(a.v);
      if (next === undefined) renamed.set(a.v, (next = fresh()));
      setAttr(x, a.c, next);
    }
  });
  const now = (id: string) => renamed.get(id) ?? id;
  each(page, (x) => {
    for (const a of [...x.attrs]) {
      let v = a.v;
      if (AIMS.has(a.c)) v = now(v);
      else if (a.c === 'draw:nav-order') v = v.split(/\s+/).map(now).join(' ');
      else if (a.c === 'smil:begin' || a.c === 'smil:end') v = v.split(';').map((t) => t.replace(EVENT, (_, space: string, id: string, rest: string) => space + now(id) + rest)).join(';');
      else if (a.c === 'xlink:href' && from !== undefined && v === `#${from}`) v = `#${to}`;
      if (v !== a.v) setAttr(x, a.c, v);
    }
  });
}

/** What an animation does something to. */
const aimOf = (e: El) => attrOf(e, 'smil:targetElement') ?? (e.name.startsWith('presentation:') ? attrOf(e, 'draw:shape-id') : undefined);
/** What one time of an animation waits for. */
const waitsFor = (time: string) => EVENT.exec(time)?.[2] ?? '';

/** True when an animation does something to one of these things, or waits for it. */
export function animated(page: El, ids: Set<string>): boolean {
  let found = false;
  each(page, (e) => { found ||= ids.has(aimOf(e) ?? '') || ['smil:begin', 'smil:end'].some((name) => !!attrOf(e, name)?.split(';').some((t) => ids.has(waitsFor(t)))); });
  return found;
}

/**
 * What was taken out of a page takes with it the animations aimed at it and what waited for it to be
 * clicked; connectors and the reading order let go of it.
 */
export function forget(e: El, gone: Set<string>): void {
  const order = attrOf(e, 'draw:nav-order');
  if (order !== undefined) setAttr(e, 'draw:nav-order', order.split(/\s+/).filter((id) => !gone.has(id)).join(' '));
  const kept: XNode[] = [];
  for (const k of e.kids) {
    if (!isEl(k)) { kept.push(k); continue; }
    const aim = aimOf(k);
    if (aim !== undefined && gone.has(aim)) continue;
    let waits = false;
    for (const name of ['smil:begin', 'smil:end']) {
      const times = attrOf(k, name)?.split(';');
      if (!times) continue;
      const left = times.filter((t) => !gone.has(waitsFor(t)));
      if (left.length === times.length) continue;
      // With nothing left to start it, it never would.
      if (!left.length && name === 'smil:begin') waits = true;
      setAttr(k, name, left.length ? left.join(';') : undefined);
    }
    if (waits) continue;
    for (const end of ['start', 'end']) {
      const to = attrOf(k, `draw:${end}-shape`);
      if (to !== undefined && gone.has(to)) { setAttr(k, `draw:${end}-shape`, undefined); setAttr(k, `draw:${end}-glue-point`, undefined); }
    }
    const held = elements(k).length;
    forget(k, gone);
    // A step of an animation that has nothing left in it goes too.
    if (held && !elements(k).length && (k.name === 'anim:par' || k.name === 'anim:seq' || k.name === 'anim:iterate')) continue;
    kept.push(k);
  }
  e.kids = kept;
}
