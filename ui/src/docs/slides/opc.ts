// The relationships and content types that tie the parts of a .pptx together.
import { Package, resolvePart } from './package';
import { El, XNode, attrOf, children, el, remove, setAttr, find } from './xml';

export const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export interface Rel { id: string; type: string; target: string; external: boolean }

export const relsOf = (part: string) => { const at = part.lastIndexOf('/') + 1; return `${part.slice(0, at)}_rels/${part.slice(at)}.rels`; };

interface Links { list: Rel[]; byId: Map<string, string>; byType: Map<string, string> }
/** The relationships of a part, resolved once and found by id or kind without a search. */
function links(pkg: Package, part: string): Links {
  const name = relsOf(part);
  return pkg.memo(`rels:${name}`, [name], () => {
    const out: Links = { list: [], byId: new Map(), byType: new Map() };
    const folder = part.slice(0, part.lastIndexOf('/') + 1);
    for (const r of children(pkg.xml(name)?.root, 'Relationship')) {
      const external = attrOf(r, 'TargetMode') === 'External';
      // What lives outside the package is named and never followed.
      const rel: Rel = { id: attrOf(r, 'Id') ?? '', type: (attrOf(r, 'Type') ?? '').split('/').pop()!, target: external ? '' : resolvePart(folder, attrOf(r, 'Target') ?? ''), external };
      out.list.push(rel);
      if (external || !pkg.has(rel.target)) continue;
      if (!out.byId.has(rel.id)) out.byId.set(rel.id, rel.target);
      if (!out.byType.has(rel.type)) out.byType.set(rel.type, rel.target);
    }
    return out;
  });
}
export const rels = (pkg: Package, part: string): Rel[] => links(pkg, part).list;
export const related = (pkg: Package, part: string, type: string): string | undefined => links(pkg, part).byType.get(type);
export const targetOf = (pkg: Package, part: string, id: string | undefined): string | undefined => (id === undefined ? undefined : links(pkg, part).byId.get(id));

export function relative(from: string, to: string): string {
  const a = from.split('/').slice(0, -1), b = to.split('/');
  let same = 0;
  while (same < a.length && same < b.length - 1 && a[same] === b[same]) same++;
  return '../'.repeat(a.length - same) + b.slice(same).join('/');
}
const EMPTY_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
export function addRel(pkg: Package, part: string, type: string, target: string): string {
  const name = relsOf(part);
  if (!pkg.has(name)) pkg.put(name, EMPTY_RELS);
  const root = pkg.edit(name).root;
  const used = new Set(children(root, 'Relationship').map((r) => attrOf(r, 'Id')));
  let n = 1;
  while (used.has(`rId${n}`)) n++;
  const r = el(`<Relationship Id="rId${n}" Type="${type.includes('/') ? type : `${REL}/${type}`}" Target="${relative(part, target)}"/>`);
  root.kids.push(r);
  return `rId${n}`;
}
export function setRels(pkg: Package, part: string, keep: (r: El) => boolean): void {
  const name = relsOf(part);
  if (!pkg.has(name)) return;
  const root = pkg.xml(name)!.root;
  const gone = children(root, 'Relationship').filter((r) => !keep(r));
  if (!gone.length) return;
  pkg.edit(name);
  const out = new Set<XNode>(gone);
  root.kids = root.kids.filter((k) => !out.has(k));
}

const TYPES = '[Content_Types].xml';
export const typeOf = (pkg: Package, part: string) => attrOf(find(pkg.xml(TYPES)!.root, (e) => e.tag === 'Override' && attrOf(e, 'PartName') === `/${part}`), 'ContentType');
/** Take the types of many parts out in one pass. */
export function unoverride(pkg: Package, parts: Set<string>): void {
  const root = pkg.xml(TYPES)!.root;
  const gone = new Set<XNode>(children(root, 'Override').filter((e) => parts.has((attrOf(e, 'PartName') ?? '').slice(1))));
  if (!gone.size) return;
  pkg.edit(TYPES);
  root.kids = root.kids.filter((k) => !gone.has(k));
}
export function override(pkg: Package, part: string, type: string | undefined): void {
  const root = pkg.xml(TYPES)!.root;
  const old = children(root, 'Override').find((e) => attrOf(e, 'PartName') === `/${part}`);
  if (!old && !type) return;
  pkg.edit(TYPES);
  if (!type) remove(root, old!); else if (old) setAttr(old, 'ContentType', type); else root.kids.push(el(`<Override PartName="/${part}" ContentType="${type}"/>`));
}
export function byExtension(pkg: Package, ext: string, type: string): void {
  const root = pkg.xml(TYPES)!.root;
  if (children(root, 'Default').some((e) => attrOf(e, 'Extension')?.toLowerCase() === ext)) return;
  pkg.edit(TYPES);
  root.kids.unshift(el(`<Default Extension="${ext}" ContentType="${type}"/>`));
}
/** A part name that is not taken: `free(pkg, 'ppt/slides/slide', '.xml')`. */
export function free(pkg: Package, stem: string, end: string): string {
  let n = 1;
  while (pkg.has(`${stem}${n}${end}`)) n++;
  return `${stem}${n}${end}`;
}
