// The relationships and content types that tie the parts of a .pptx together.
import { Package, resolvePart } from './package';
import { El, attrOf, children, el, remove, setAttr, find } from './xml';

export const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export interface Rel { id: string; type: string; target: string; external: boolean }

export const relsOf = (part: string) => part.replace(/([^/]*)$/, '_rels/$1.rels');
export function rels(pkg: Package, part: string): Rel[] {
  return children(pkg.xml(relsOf(part))?.root, 'Relationship').map((r) => {
    const external = attrOf(r, 'TargetMode') === 'External';
    const target = attrOf(r, 'Target') ?? '';
    // What lives outside the package is named and never followed.
    return { id: attrOf(r, 'Id') ?? '', type: (attrOf(r, 'Type') ?? '').split('/').pop()!, target: external ? '' : resolvePart(part, target), external };
  });
}
export const related = (pkg: Package, part: string, type: string): string | undefined => rels(pkg, part).find((r) => r.type === type && !r.external && pkg.has(r.target))?.target;
export const targetOf = (pkg: Package, part: string, id: string | undefined): string | undefined => rels(pkg, part).find((r) => r.id === id && !r.external && pkg.has(r.target))?.target;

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
  for (const r of gone) remove(root, r);
}

const TYPES = '[Content_Types].xml';
export const typeOf = (pkg: Package, part: string) => attrOf(find(pkg.xml(TYPES)!.root, (e) => e.tag === 'Override' && attrOf(e, 'PartName') === `/${part}`), 'ContentType');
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
