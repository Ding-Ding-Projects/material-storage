// Changing a .pptx. Every command edits the XML of the parts it is about and nothing else.
import { Package, LIMITS, sniff, tooMuchText, budget } from './package';
import { El, XNode, all, attrOf, child, children, copy, declare, el, elements, escapeAttr, escapeText, find, frag, isEl, path, remove, setAttr, textOf, weigh, Doc } from './xml';
import { addRel, byExtension, free, override, relative, rels, related, relsOf, setRels, typeOf, unoverride, REL } from './opc';
import { Box, Clip, Command, Edit, Format, Item, ListKind, Result, ShapeName, SHAPES, TableChange, TextFormat, ParaUnits, Unit, around, clamp, fail, group, hex, length, rescaled, restyle, retext, said, sized, touched, unchanged } from './model';
import { EMU, idOf, notesBody, presentationPart, properties, readSlide, readXfrm, slideRefs, textSize, tree, xfrmOf, Xfrm, phOf, SlideRef } from './pptx-read';

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const CT = 'application/vnd.openxmlformats-officedocument.';
const emu = (pt: number) => String(Math.round(length(pt) * EMU));
const size = (pt: number) => String(Math.round(Math.max(0, length(pt)) * EMU));
const DRAWN = new Set(['p:sp', 'p:pic', 'p:graphicFrame', 'p:grpSp', 'p:cxnSp', 'p:contentPart', 'mc:AlternateContent']);

/* What a copied slide may not share with the one it came from */

const local = (e: El) => e.tag.slice(e.tag.indexOf(':') + 1);
/** The number by which the deck knows a slide, wherever it is moved. */
const hiddenSlide = (root: El) => ['0', 'false'].includes(attrOf(root, 'show') ?? '');
/** The title PowerPoint gives a slide with none, in the list of titles. */
const UNTITLED = 'PowerPoint Presentation';
const words = (e: El, value: string) => { e.kids = [{ text: value, raw: null }]; };
const creationIds = (root: El) => all(root, 'p14:creationId').map((e) => attrOf(e, 'val'));
const commented = (root: El) => local(root) === 'cmLst';
function guid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const h = [...b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `{${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}}`;
}

/* Text */

const BREAK = '\v';
const textIn = (run: El) => textOf(child(run, 'a:t') ?? { text: '', raw: null });
export function unitsOf(p: El): ParaUnits<El, El | null> {
  const units: Unit<El | null>[] = [];
  for (const r of elements(p)) {
    if (r.tag === 'a:pPr' || r.tag === 'a:endParaRPr') continue;
    const text = r.tag === 'a:br' ? BREAK : r.tag === 'a:r' || r.tag === 'a:fld' ? textIn(r) : '';
    // Equations, empty fields and whatever else is not known here are held in their place.
    if (!text) units.push({ ch: '', from: r });
    else for (const ch of text) units.push({ ch, from: r });
  }
  return { para: p, units };
}

/** Run properties under another name: what a new run takes from the end of its paragraph, and back. */
const renamed = (props: El | undefined, name: 'rPr' | 'endParaRPr'): El | undefined => (props ? { ...copy(props), name: `a:${name}`, tag: `a:${name}`, open: null, close: null } : undefined);

function run(props: El | undefined, text: string): El {
  const made = el(`<a:r><a:t>${escapeText(text)}</a:t></a:r>`);
  if (props) made.kids.unshift(copy(props));
  return made;
}
/** What writing needs from old paragraphs and runs, found once however many new lines come from one. */
function reader() {
  const paragraphs = new Map<El, { units: Unit<El | null>[]; pPr?: El; end?: El }>();
  const texts = new Map<El, string>();
  return {
    spend: budget(),
    para(p: El) {
      let known = paragraphs.get(p);
      if (!known) paragraphs.set(p, (known = { units: unitsOf(p).units, pPr: child(p, 'a:pPr'), end: child(p, 'a:endParaRPr') }));
      return known;
    },
    text(run: El) {
      let known = texts.get(run);
      if (known === undefined) texts.set(run, (known = textIn(run)));
      return known;
    },
  };
}
function writeParagraph({ para, units }: ParaUnits<El | undefined, El | null>, read = reader()): El {
  const old = para && read.para(para);
  if (old && unchanged(units, old.units)) { read.spend(weigh(para!)); return copy(para!); }
  const made = el('<a:p></a:p>');
  const pPr = old?.pPr;
  // Each copy is counted first, as one look may be asked for by very many new lines.
  const again = (n: El) => { read.spend(weigh(n)); return copy(n); };
  if (pPr) made.kids.push(again(pPr));
  const typed = (from: El | null) => (from ? child(from, 'a:rPr') : renamed(old?.end, 'rPr'));
  for (const { text, from } of group(units)) {
    // What is not text goes back as it was, and so does a run or a field (a slide number, a date)
    // whose words are untouched.
    if (from && (!text || (from.tag !== 'a:br' && text === read.text(from)))) { made.kids.push(again(from)); continue; }
    const props = typed(from);
    text.split(BREAK).forEach((piece, i) => {
      if (i) { const br = el('<a:br></a:br>'); if (props) br.kids.push(again(props)); made.kids.push(br); }
      if (piece) { if (props) read.spend(weigh(props)); made.kids.push(run(props, piece)); }
    });
  }
  if (old?.end) made.kids.push(again(old.end));
  return made;
}

const RPR_FILLS = ['a:noFill', 'a:solidFill', 'a:gradFill', 'a:blipFill', 'a:pattFill', 'a:grpFill'];
function patchRun(props: El, format: TextFormat): void {
  const flag = (name: string, v: boolean | undefined, on: string, off: string) => { if (v !== undefined) setAttr(props, name, v ? on : off); };
  flag('b', format.bold, '1', '0');
  flag('i', format.italic, '1', '0');
  flag('u', format.underline, 'sng', 'none');
  flag('strike', format.strike, 'sngStrike', 'noStrike');
  if (format.size !== undefined) setAttr(props, 'sz', String(Math.round(clamp(format.size, 1, 4000, 18) * 100)));
  const colour = hex(format.color);
  if (colour) {
    for (const k of elements(props)) if (RPR_FILLS.includes(k.tag)) remove(props, k);
    const line = child(props, 'a:ln');
    props.kids.splice(line ? props.kids.indexOf(line) + 1 : 0, 0, el(`<a:solidFill><a:srgbClr val="${colour.slice(1)}"/></a:solidFill>`));
  }
  if (format.font !== undefined) {
    for (const k of elements(props)) if (k.tag === 'a:latin' || k.tag === 'a:ea') remove(props, k);
    const next = elements(props).find((k) => ['a:cs', 'a:sym', 'a:hlinkClick', 'a:hlinkMouseOver', 'a:rtl', 'a:extLst'].includes(k.tag));
    const face = escapeAttr(format.font.slice(0, 100));
    props.kids.splice(next ? props.kids.indexOf(next) : props.kids.length, 0, ...frag(`<a:latin typeface="${face}"/><a:ea typeface="${face}"/>`));
  }
}
function patched(props: El | undefined, format: TextFormat): El {
  const made = props ? copy(props) : el('<a:rPr/>');
  patchRun(made, format);
  return made;
}

/** Put new paragraphs in the place of the old ones, keeping the body's own settings. */
function setParagraphs(body: El, paras: El[]): void {
  const first = body.kids.findIndex((k) => isEl(k) && k.tag === 'a:p');
  const rest = body.kids.filter((k) => !(isEl(k) && k.tag === 'a:p'));
  const at = first < 0 ? rest.length : first;
  // Not spread into a call: a box can hold more lines than a call takes arguments.
  body.kids = [...rest.slice(0, at), ...paras, ...rest.slice(at)];
}
/** Gives where each old line went, by its number, when any of them is no longer where it was. */
export function setText(body: El, text: string, edit?: Edit): Map<number, number> | undefined {
  if (text.length > LIMITS.boxText) throw tooMuchText();
  const old = children(body, 'a:p').map(unitsOf);
  const read = reader();
  const made = retext<El, El | null>(old, text.replace(/\u2028/g, BREAK), null, edit);
  setParagraphs(body, made.map((p) => writeParagraph(p, read)));
  const now = new Map(made.flatMap((p, i) => (p.heir === undefined ? [] : [[p.heir, i] as const])));
  return old.every((_, i) => now.get(i) === i) ? undefined : now;
}

/* Boxes */

interface Found { node: El; parent: El; top: boolean }
function locate(doc: Doc, id: string): Found {
  const root = tree(doc.root);
  const look = (parent: El, top: boolean): Found | undefined => {
    for (const node of elements(parent)) {
      if (!DRAWN.has(node.tag)) continue;
      const own = node.tag === 'mc:AlternateContent' ? idOf(elements(elements(node)[0])[0] ?? node) : idOf(node.tag === 'p:grpSp' ? child(node, 'p:nvGrpSpPr') ?? node : node);
      if (own === id) return { node, parent, top };
      if (node.tag === 'p:grpSp') { const inner = look(node, false); if (inner) return inner; }
    }
    return undefined;
  };
  const found = root && look(root, true);
  if (!found) throw fail('That box is not on the slide.', '呢張投影片冇嗰個框。');
  return found;
}

function newId(doc: Doc): number {
  return all(doc.root, 'p:cNvPr').reduce((n, e) => Math.max(n, Number(attrOf(e, 'id')) || 0), 1) + 1;
}

/** Change the place of a box, writing one down when it only had the layout's. */
function place(node: El, now: Xfrm, change: Partial<Xfrm>): void {
  if (node.tag === 'mc:AlternateContent') { for (const branch of elements(node)) for (const inner of elements(branch)) place(inner, now, change); return; }
  if (node.tag === 'p:contentPart') throw fail('This part cannot be moved here.', '呢部分喺呢度郁唔到。');
  const next = { ...now, ...change };
  let x = xfrmOf(node);
  if (!x) {
    if (node.tag === 'p:graphicFrame') { x = el('<p:xfrm></p:xfrm>'); node.kids.splice(1, 0, x); } else {
      let pr = properties(node);
      if (!pr) { pr = el(node.tag === 'p:grpSp' ? '<p:grpSpPr></p:grpSpPr>' : '<p:spPr></p:spPr>'); node.kids.splice(1, 0, pr); }
      x = el('<a:xfrm></a:xfrm>');
      pr.kids.unshift(x);
    }
  }
  const set = (tag: string, a: [string, string], b: [string, string]) => {
    let e = child(x, tag);
    if (!e) { e = el(`<${tag}/>`); if (tag === 'a:off') x!.kids.unshift(e); else x!.kids.splice(1, 0, e); }
    setAttr(e, a[0], a[1]);
    setAttr(e, b[0], b[1]);
  };
  set('a:off', ['x', emu(next.x)], ['y', emu(next.y)]);
  set('a:ext', ['cx', size(next.w)], ['cy', size(next.h)]);
  if (node.tag === 'p:grpSp' && !child(x, 'a:chOff')) x.kids.push(...frag(`<a:chOff x="${emu(now.x)}" y="${emu(now.y)}"/><a:chExt cx="${size(now.w)}" cy="${size(now.h)}"/>`));
  if (change.rot !== undefined) setAttr(x, 'rot', next.rot ? String(Math.round(next.rot * 60000)) : undefined);
  if (change.flipH !== undefined) setAttr(x, 'flipH', next.flipH ? '1' : undefined);
  if (change.flipV !== undefined) setAttr(x, 'flipV', next.flipV ? '1' : undefined);
}

/** Bullets or numbers for a paragraph. One that already hangs under its sign keeps the room it has. */
const BULLETS = ['a:buNone', 'a:buChar', 'a:buAutoNum', 'a:buBlip', 'a:buFont', 'a:buFontTx'];
const STEP = 285750;
function setList(pPr: El, kind: ListKind, hangs: boolean): void {
  for (const k of elements(pPr)) if (BULLETS.includes(k.tag)) remove(pPr, k);
  const next = elements(pPr).find((k) => ['a:tabLst', 'a:defRPr', 'a:extLst'].includes(k.tag));
  const sign = kind === 'none' ? '<a:buNone/>' : kind === 'bullets' ? '<a:buFont typeface="Arial"/><a:buChar char="\u2022"/>' : '<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod"/>';
  pPr.kids.splice(next ? pPr.kids.indexOf(next) : pPr.kids.length, 0, ...frag(sign));
  if (kind === 'none') { setAttr(pPr, 'marL', '0'); setAttr(pPr, 'indent', '0'); } else if (!hangs) {
    setAttr(pPr, 'marL', String(STEP * (1 + (Number(attrOf(pPr, 'lvl')) || 0))));
    setAttr(pPr, 'indent', String(-STEP));
  }
}

/** The fill and the edge of a shape stand after its form and before its effects. */
function paint(pr: El, fill: string | null | undefined, line: { color: string; width: number } | null | undefined): void {
  const colour = (c: string) => { const v = hex(c); if (!v) throw fail('That is not a colour.', '呢個唔係顏色。'); return `<a:solidFill><a:srgbClr val="${v.slice(1)}"/></a:solidFill>`; };
  const after = (...tags: string[]) => pr.kids.reduce((n, k, i) => (isEl(k) && tags.includes(k.tag) ? i + 1 : n), 0);
  const form = ['a:xfrm', 'a:prstGeom', 'a:custGeom'];
  if (fill !== undefined) {
    const made = el(fill === null ? '<a:noFill/>' : colour(fill));
    for (const k of elements(pr)) if (RPR_FILLS.includes(k.tag)) remove(pr, k);
    pr.kids.splice(after(...form), 0, made);
  }
  if (line === undefined) return;
  let ln = child(pr, 'a:ln');
  const inside = el(line === null ? '<a:noFill/>' : colour(line.color));
  if (!ln) pr.kids.splice(after(...form, ...RPR_FILLS), 0, (ln = el('<a:ln></a:ln>')));
  for (const k of elements(ln)) if (RPR_FILLS.includes(k.tag)) remove(ln, k);
  ln.kids.unshift(inside);
  if (line) setAttr(ln, 'w', size(clamp(line.width, 0.25, 100, 1)));
}

const TABLE = 'http://schemas.openxmlformats.org/drawingml/2006/table';
const WORDS = ['p:sp', 'p:pic', 'p:cxnSp'];

/** What an animation names: a box it does something to or waits for, or one in the list of what is built. */
const aimed = (ids: Set<string>) => (e: El): boolean => (e.tag === 'p:spTgt' || e.tag.startsWith('p:bld')) && ids.has(attrOf(e, 'spid') ?? '');
/** True when an animation names one of these boxes, and would be lost with its number. */
const animated = (root: El, ids: Iterable<string>): boolean => { const timing = child(root, 'p:timing'); return !!timing && !!find(timing, aimed(new Set(ids))); };

/** A deleted box takes its animations and the ends of its connectors with it. */
function forget(root: El, ids: Set<string>): void {
  const unhook = (e: El) => { e.kids = e.kids.filter((k) => !isEl(k) || (k.tag !== 'a:stCxn' && k.tag !== 'a:endCxn') || !ids.has(attrOf(k, 'id') ?? '')); for (const k of elements(e)) unhook(k); };
  unhook(root);
  unanimate(root, aimed(ids));
}

/** Take out the animations aimed at what `aims` names, and nothing that belongs to another box. */
function unanimate(root: El, aims: (e: El) => boolean): void {
  const timing = child(root, 'p:timing');
  if (!timing || !find(timing, aims)) return;
  const target = (e: El) => e.tag === 'p:spTgt' || e.tag === 'p:inkTgt';
  const times = (e: El | undefined) => elements(child(e, 'p:childTnLst')).length;
  /** One thing that moves, plays or changes, with the box it does that to. */
  const moves = (e: El) => [child(e, 'p:cBhvr'), child(e, 'p:cMediaNode')].some((b) => !!b && !!find(b, aims));
  /** An effect as a whole, when all it does is done to what goes. */
  const effect = (e: El) => e.tag === 'p:par' && attrOf(child(e, 'p:cTn'), 'presetClass') !== undefined && !!find(e, aims) && !find(e, (x) => target(x) && !aims(x));
  // What can only start by way of a box that goes can no longer start.
  const waits = (e: El) => {
    const starts = elements(child(child(e, 'p:cTn'), 'p:stCondLst'));
    return starts.length > 0 && starts.every((c) => !!find(c, aims));
  };
  const prune = (e: El) => {
    e.kids = e.kids.filter((k) => {
      if (!isEl(k)) return true;
      if ((k.tag.startsWith('p:bld') && aims(k)) || (k.tag === 'p:cond' && find(k, aims)) || moves(k) || effect(k) || waits(k)) return false;
      const held = times(child(k, 'p:cTn')), listed = elements(k).length;
      prune(k);
      // A step, or a list, that has lost all it held goes too; the file may not hold an empty one.
      if ((k.tag === 'p:par' || k.tag === 'p:seq') && held && !times(child(k, 'p:cTn'))) return false;
      return !(listed && !elements(k).length && (k.tag === 'p:bldLst' || k.tag.endsWith('CondLst') || k.tag === 'p:subTnLst'));
    });
  };
  prune(timing);
  if (!find(timing, target)) remove(root, timing);
}

/**
 * An animation names the lines of a box by their numbers, so it follows them when lines are added
 * or taken out above. One whose lines are all gone goes too.
 */
function retime(root: El, id: string, now: Map<number, number>): void {
  const timing = child(root, 'p:timing');
  if (!timing) return;
  const targets: El[] = [];
  const walk = (e: El) => { if (e.tag === 'p:spTgt' && attrOf(e, 'spid') === id) targets.push(e); for (const k of elements(e)) walk(k); };
  walk(timing);
  const ranges = targets.flatMap((target) => { const range = path(target, 'p:txEl', 'p:pRg'); return range ? [{ target, range }] : []; });
  if (!ranges.length) return;
  // The first line that is left from each old number on, and the last one up to it, each found once.
  const count = [...now.keys()].reduce((n, i) => Math.max(n, i + 1), 0);
  const from: (number | undefined)[] = [], upTo: (number | undefined)[] = [];
  for (let i = count - 1; i >= 0; i--) from[i] = now.get(i) ?? from[i + 1];
  for (let i = 0; i < count; i++) upTo[i] = now.get(i) ?? upTo[i - 1];
  const dead = new Set<El>();
  for (const { target, range } of ranges) {
    const st = Number(attrOf(range, 'st')), end = Number(attrOf(range, 'end'));
    if (!Number.isInteger(st) || !Number.isInteger(end) || st < 0 || end < st) continue;
    const first = from[st], last = upTo[Math.min(end, count - 1)];
    if (first === undefined || last === undefined || first > last) dead.add(target);
    else { setAttr(range, 'st', String(first)); setAttr(range, 'end', String(last)); }
  }
  if (!dead.size) return;
  unanimate(root, (e) => dead.has(e));
  // A box with nothing left to build has no entry in the list of what is built.
  if (!find(root, (e) => e.tag === 'p:spTgt' && attrOf(e, 'spid') === id)) unanimate(root, (e) => e.tag.startsWith('p:bld') && attrOf(e, 'spid') === id);
}

/**
 * When the deck is in sections, every slide is in one, in the order of the slides. One that was
 * added or moved stays in its section while it still touches it, and else joins the slide before it.
 */
function section(doc: Doc, list: El, id: string): void {
  const order = children(list, 'p:sldId').map((e) => attrOf(e, 'id'));
  const at = order.indexOf(id), prev = order[at - 1], next = order[at + 1];
  for (const sections of all(doc.root, 'p14:sectionLst')) {
    const lists = all(sections, 'p14:sldIdLst');
    if (!lists.length) continue;
    const entry = (l: El, of: string | undefined) => (of === undefined ? undefined : elements(l).find((e) => attrOf(e, 'id') === of));
    const own = lists.find((l) => entry(l, id));
    const home = own && (entry(own, prev) || entry(own, next)) ? own : lists.find((l) => entry(l, prev)) ?? lists.find((l) => entry(l, next)) ?? own ?? lists[0];
    let node = own && entry(own, id);
    const was = own && node ? own.kids.indexOf(node) : 0;
    if (own && node) remove(own, node);
    else { declare(doc, 'p14'); node = el(`<p14:sldId id="${id}"/>`); }
    const before = entry(home, prev), after = entry(home, next);
    home.kids.splice(before ? home.kids.indexOf(before) + 1 : after ? home.kids.indexOf(after) : home === own ? was : 0, 0, node);
  }
}

/* The deck */

export class Pptx implements Format {
  constructor(private pkg: Package) {
    const pres = presentationPart(pkg);
    if (!child(pkg.xml(pres)?.root, 'p:sldSz') || !pkg.has('[Content_Types].xml')) throw fail('This is not a PowerPoint presentation, or it is damaged.', '呢個唔係 PowerPoint 簡報，或者已經壞咗。');
    this.checkText();
  }
  checkText(): void {
    const size = (part: string | undefined) => (part ? this.pkg.measure(part, textSize) : undefined) ?? { all: 0, drawn: 0 };
    let total = 0;
    for (const { part } of slideRefs(this.pkg)) {
      const layout = related(this.pkg, part, 'slideLayout');
      const master = layout ? related(this.pkg, layout, 'slideMaster') : undefined;
      // What the layout and the master write is read again for every slide, so it counts each time.
      total += size(part).all + size(related(this.pkg, part, 'notesSlide')).all + size(layout).drawn + size(master).drawn;
      if (total > LIMITS.deckText) throw tooMuchText();
    }
  }
  private get pres() { return presentationPart(this.pkg); }
  size() {
    const s = child(this.pkg.xml(this.pres)!.root, 'p:sldSz');
    return { width: clamp(Number(attrOf(s, 'cx')) / EMU, 72, 10000, 960), height: clamp(Number(attrOf(s, 'cy')) / EMU, 72, 10000, 540) };
  }
  count() { return slideRefs(this.pkg).length; }
  private ref(index: number): SlideRef {
    const ref = slideRefs(this.pkg)[index];
    if (!ref) throw fail('There is no such slide.', '冇呢張投影片。');
    return ref;
  }
  slide(index: number) { return readSlide(this.pkg, this.ref(index)); }
  private layoutParts(): string[] {
    const masters = rels(this.pkg, this.pres).filter((r) => r.type === 'slideMaster' && this.pkg.has(r.target));
    return [...new Set(masters.map((m) => m.target))].flatMap((m) => rels(this.pkg, m).filter((r) => r.type === 'slideLayout' && this.pkg.has(r.target)).map((r) => r.target)).slice(0, 200);
  }
  layouts() {
    return this.layoutParts().map((id) => ({ id, name: attrOf(child(this.pkg.xml(id)!.root, 'p:cSld'), 'name') ?? id.split('/').pop()! }));
  }

  apply(command: Command): Result {
    switch (command.type) {
      case 'layout': {
        if (!this.layoutParts().includes(command.layout)) throw fail('There is no such layout.', '冇呢個版面配置。');
        const part = this.ref(command.slide).part, name = relsOf(part);
        const links = this.pkg.has(name) ? children(this.pkg.edit(name).root, 'Relationship')
          .filter(r => attrOf(r, 'Type')?.endsWith('/slideLayout')) : [];
        if (!links.length) addRel(this.pkg, part, 'slideLayout', command.layout);
        for (const link of links) {
          setAttr(link, 'TargetMode', undefined);
          setAttr(link, 'Target', relative(part, command.layout));
        }
        this.tally();
        return {};
      }
      case 'addSlide': return { slide: this.addSlide(command.at, command.layout) };
      case 'copySlide': return { slide: this.copySlide(command.slide) };
      case 'moveSlide': return { slide: this.moveSlide(command.slide, command.to) };
      case 'deleteSlide': this.deleteSlide(command.slide); return {};
      case 'notes': this.setNotes(command.slide, command.text, command.edit); return {};
      case 'background': this.background(command.slide, command.color, command.picture); return {};
      case 'addText': case 'addShape': case 'addPicture': case 'addTable': return { id: this.add(command) };
      case 'paste': return { id: this.paste(command.slide, command.clip, command.dx, command.dy) };
      case 'group': return { id: this.together(command.slide, command.ids) };
      case 'hide': {
        const root = this.pkg.edit(this.ref(command.slide).part).root;
        setAttr(root, 'show', command.hidden ? '0' : undefined);
        this.tally();
        return {};
      }
      case 'slideSize': this.resize(sized(command.width), sized(command.height)); return {};
    }
    const ref = this.ref(command.slide);
    const doc = this.pkg.edit(ref.part);
    declare(doc, 'a', 'p', 'r');
    const { node, parent, top } = locate(doc, command.id);
    if (command.type === 'list') {
      const item = readSlide(this.pkg, ref).items.find((i) => i.id === command.id);
      this.editText(node, command, item);
    } else if (command.type === 'text' || command.type === 'format' || command.type === 'paragraph') {
      const moved = this.editText(node, command);
      if (moved) retime(doc.root, command.id, moved);
    } else if (!top) {
      throw fail('A box inside a group is moved and sized with its group.', '群組入面嘅框，要成個群組一齊移動同改大細。');
    } else if (command.type === 'crop') {
      const fill = child(node, 'p:blipFill'), image = child(fill, 'a:blip');
      if (node.tag !== 'p:pic' || !fill || !image) throw fail('Select a picture first.', '請先揀圖片。');
      const edges = command.edges.map(x => Math.round(x * 100000));
      if (edges.length !== 4 || edges.some(x => !Number.isFinite(x) || x < 0 || x > 95000) || edges[0] + edges[2] >= 100000 || edges[1] + edges[3] >= 100000)
        throw fail('Keep part of the picture visible. Use 0 to 95 percent per edge.', '每邊可以裁剪 0 至 95%，要保留部分圖片。');
      const old = child(fill, 'a:srcRect');
      if (old) remove(fill, old);
      if (edges.some(Boolean)) {
        const rect = el('<a:srcRect/>');
        ['l', 't', 'r', 'b'].forEach((side, i) => setAttr(rect, side, String(edges[i])));
        fill.kids.splice(fill.kids.indexOf(image) + 1, 0, rect);
      }
    } else if (command.type === 'describe') {
      setAttr(find(node, (e) => e.tag === 'p:cNvPr')!, 'descr', command.text.slice(0, 2000) || undefined);
    } else if (command.type === 'look') {
      if (!WORDS.includes(node.tag)) throw fail('The colours of this cannot be changed here.', '呢樣嘢嘅顏色喺呢度改唔到。');
      let pr = properties(node);
      if (!pr) node.kids.splice(1, 0, (pr = el('<p:spPr></p:spPr>')));
      paint(pr, command.fill, command.line);
    } else if (command.type === 'table') {
      this.changeTable(node, readSlide(this.pkg, ref).items.find((i) => i.id === command.id), command.cell, command.change);
    } else if (command.type === 'ungroup') {
      return { id: this.apart(doc.root, parent, node) };
    } else if (command.type === 'delete') {
      remove(parent, node);
      this.release(ref.part, doc.root, node);
      forget(doc.root, new Set([command.id, ...all(node, 'p:cNvPr').map((e) => attrOf(e, 'id') ?? '')]));
    } else if (command.type === 'order') {
      const others = elements(parent).filter((e) => DRAWN.has(e.tag));
      const i = others.indexOf(node);
      const j = command.to === 'front' ? others.length - 1 : command.to === 'back' ? 0 : clamp(i + (command.to === 'forward' ? 1 : -1), 0, others.length - 1);
      if (i !== j) {
        const beside = others[j];
        remove(parent, node);
        parent.kids.splice(parent.kids.indexOf(beside) + (j > i ? 1 : 0), 0, node);
      }
    } else {
      const item = readSlide(this.pkg, ref).items.find((i) => i.id === command.id);
      if (!item) throw fail('This box is hidden and cannot be changed here.', '呢個框隱藏咗，喺呢度改唔到。');
      const now: Xfrm = { x: item.x, y: item.y, w: item.w, h: item.h, rot: item.rot, flipH: !!item.flipH, flipV: !!item.flipV };
      if (command.type === 'move') place(node, now, { x: command.x, y: command.y });
      else if (command.type === 'resize' || command.type === 'place') {
        const w = Math.max(0, length(command.w)), h = Math.max(0, length(command.h));
        if (item.kind === 'table') this.sizeTable(node, item.w ? w / item.w : 1, item.h ? h / item.h : 1);
        const turned = command.type === 'place' && command.rot !== undefined && command.rot !== item.rot;
        if (turned && node.tag === 'p:graphicFrame') throw fail('Tables and charts cannot be turned.', '表格同圖表唔可以旋轉。');
        place(node, now, command.type === 'resize' ? { w, h } : {
          x: command.x, y: command.y, w, h, ...(turned ? { rot: ((clamp(command.rot!, -36000, 36000) % 360) + 360) % 360 } : {}),
          ...(item.kind === 'line' && command.flipH !== undefined ? { flipH: command.flipH } : {}), ...(item.kind === 'line' && command.flipV !== undefined ? { flipV: command.flipV } : {}),
        });
      } else {
        if (node.tag === 'p:graphicFrame') throw fail('Tables and charts cannot be turned.', '表格同圖表唔可以旋轉。');
        place(node, now, { rot: ((clamp(command.angle, -36000, 36000) % 360) + 360) % 360 });
      }
    }
    return { id: command.id };
  }

  /** Take away the links only a removed box used, and then the parts nothing points at. */
  private release(part: string, root: El, node: El): void {
    const idsIn = (e: El, found = new Set<string>()): Set<string> => { for (const a of e.attrs) if (a.c.startsWith('r:')) found.add(a.v); for (const k of elements(e)) idsIn(k, found); return found; };
    const used = idsIn(root), mine = idsIn(node);
    const gone = rels(this.pkg, part).filter((r) => mine.has(r.id) && !used.has(r.id));
    if (!gone.length) return;
    const ids = new Set(gone.map((g) => g.id));
    setRels(this.pkg, part, (r) => !ids.has(attrOf(r, 'Id') ?? ''));
    const uses = this.uses();
    this.drop(gone.filter((g) => !g.external && !uses.get(g.target)).map((g) => g.target), uses);
  }
  /** How many relationships in the whole package point at each part, counted in one pass. */
  private uses(): Map<string, number> {
    const out = new Map<string, number>();
    for (const n of this.pkg.names()) {
      if (!n.endsWith('.rels')) continue;
      for (const r of rels(this.pkg, n.replace(/_rels\/([^/]*)\.rels$/, '$1'))) out.set(r.target, (out.get(r.target) ?? 0) + 1);
    }
    return out;
  }

  clip(slide: number, id: string): Clip {
    const ref = this.ref(slide);
    const { node, top } = locate(this.pkg.xml(ref.part)!, id);
    const item = readSlide(this.pkg, ref).items.find((i) => i.id === id);
    if (!top || !item || node.tag === 'mc:AlternateContent' || node.tag === 'p:contentPart') throw said.whole();
    const made = copy(node), list = rels(this.pkg, ref.part), pictures: Clip['pictures'] = [];
    const walk = (e: El) => {
      e.kids = e.kids.filter((k) => {
        if (!isEl(k)) return true;
        const ids = k.attrs.filter((a) => a.c.startsWith('r:') && a.v);
        for (const { v } of ids) {
          const rel = list.find((r) => r.id === v);
          // A link leads somewhere by way of this slide, and is not taken along.
          if (k.tag === 'a:hlinkClick' || k.tag === 'a:hlinkMouseOver') return false;
          if (rel?.type !== 'image' || rel.external || !this.pkg.has(rel.target)) throw said.whole();
          if (!pictures.some((p) => p.id === v)) pictures.push({ id: v, part: rel.target, bytes: this.pkg.bytes(rel.target)!, type: typeOf(this.pkg, rel.target) });
        }
        walk(k);
        return true;
      });
    };
    walk(made);
    return { owner: this.pkg, node: made, at: { x: item.x, y: item.y, w: item.w, h: item.h }, pictures };
  }
  private paste(slide: number, clip: Clip, dx: number, dy: number): string {
    if (clip.owner !== this.pkg) throw said.elsewhere();
    const ref = this.ref(slide);
    const doc = this.pkg.edit(ref.part);
    declare(doc, 'a', 'p', 'r');
    const spTree = tree(doc.root);
    if (!spTree) throw fail('This slide is damaged.', '呢張投影片壞咗。');
    const node = copy(clip.node as El);
    const links = new Map<string, string>(), ids = new Map<string, string>();
    for (const p of clip.pictures) {
      if (!this.pkg.has(p.part)) {
        this.pkg.put(p.part, p.bytes);
        const ext = p.part.slice(p.part.lastIndexOf('.') + 1).toLowerCase(), kind = sniff(p.bytes);
        if (p.type) override(this.pkg, p.part, p.type); else if (kind) byExtension(this.pkg, ext, kind.type);
      }
      links.set(p.id, addRel(this.pkg, ref.part, 'image', p.part));
    }
    let next = newId(doc);
    const first = next;
    for (const e of all(node, 'p:cNvPr')) { ids.set(attrOf(e, 'id') ?? '', String(next)); setAttr(e, 'id', String(next++)); }
    const walk = (e: El) => {
      for (const a of [...e.attrs]) if (a.c.startsWith('r:') && links.has(a.v)) setAttr(e, a.c, links.get(a.v));
      if (local(e) === 'creationId' && attrOf(e, 'id')?.startsWith('{')) setAttr(e, 'id', guid());
      // A connector lets go of what was not copied with it.
      e.kids = e.kids.filter((k) => !isEl(k) || (k.tag !== 'a:stCxn' && k.tag !== 'a:endCxn') || ids.has(attrOf(k, 'id') ?? ''));
      for (const k of elements(e)) { if (k.tag === 'a:stCxn' || k.tag === 'a:endCxn') setAttr(k, 'id', ids.get(attrOf(k, 'id')!)); walk(k); }
    };
    walk(node);
    const now: Xfrm = { ...clip.at, rot: 0, flipH: false, flipV: false };
    place(node, now, { x: clip.at.x + length(dx), y: clip.at.y + length(dy) });
    this.append(spTree, node);
    return String(first);
  }
  private append(spTree: El, node: El): void {
    const ext = child(spTree, 'p:extLst');
    spTree.kids.splice(ext ? spTree.kids.indexOf(ext) : spTree.kids.length, 0, node);
  }

  /** Several boxes as one. */
  private together(slide: number, ids: string[]): string {
    const ref = this.ref(slide);
    const doc = this.pkg.edit(ref.part);
    declare(doc, 'a', 'p');
    const found = [...new Set(ids)].map((id) => locate(doc, id));
    const items = readSlide(this.pkg, ref).items.filter((i) => ids.includes(i.id));
    if (found.length < 2 || items.length !== found.length || found.some((f) => !f.top)) throw fail('Choose two or more things first.', '先揀兩樣或者以上。');
    if (found.some((f) => phOf(f.node))) throw said.places();
    if (found.some((f) => f.node.tag === 'p:graphicFrame' || f.node.tag === 'mc:AlternateContent' || f.node.tag === 'p:contentPart')) throw fail('Tables, charts and objects cannot be kept together with other things.', '表格、圖表同物件唔可以同其他嘢綁埋。');
    if (animated(doc.root, ids)) throw fail('One of these has an animation, which would be lost if they were kept together.', '其中一樣有動畫，綁埋就會冇咗。');
    const b = around(items), id = newId(doc);
    const box = (tag: string, kind: 'off' | 'ext') => (kind === 'off' ? `<a:${tag} x="${emu(b.x)}" y="${emu(b.y)}"/>` : `<a:${tag} cx="${size(b.w)}" cy="${size(b.h)}"/>`);
    const made = el(`<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="Group ${id}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm>${box('off', 'off')}${box('ext', 'ext')}${box('chOff', 'off')}${box('chExt', 'ext')}</a:xfrm></p:grpSpPr></p:grpSp>`);
    const spTree = found[0].parent, nodes = new Set<XNode>(found.map((f) => f.node));
    const inside = spTree.kids.filter((k) => nodes.has(k));
    const last = inside[inside.length - 1];
    spTree.kids = spTree.kids.flatMap((k) => (k === last ? [made] : nodes.has(k) ? [] : [k]));
    for (const k of inside) made.kids.push(k);
    return String(id);
  }
  /** A group taken apart again, each part where it was seen. Gives the first of them. */
  private apart(root: El, parent: El, node: El): string {
    if (node.tag !== 'p:grpSp') throw fail('This is not a group.', '呢個唔係一組嘢。');
    const x = xfrmOf(node), at = readXfrm(x), off = child(x, 'a:chOff'), ext = child(x, 'a:chExt');
    const inner = elements(node).filter((e) => DRAWN.has(e.tag));
    if (at && (at.rot || at.flipH || at.flipV) || find(node, (e) => e.tag === 'a:grpFill') || inner.some((e) => e.tag === 'mc:AlternateContent' || e.tag === 'p:contentPart')) throw fail('This group is turned, mirrored or coloured as a whole, so it cannot be taken apart here.', '呢組嘢係成組轉咗、反轉咗或者上咗色，喺呢度拆唔開。');
    // The number of the group goes with it: an animation would aim at nothing, and a connector lets go.
    const gone = new Set([idOf(child(node, 'p:nvGrpSpPr')!)]);
    if (animated(root, gone)) throw said.groupMoves();
    forget(root, gone);
    const n = (e: El | undefined, name: string) => Number(attrOf(e, name)) / EMU || 0;
    for (const e of inner) {
      const own = readXfrm(xfrmOf(e));
      if (!at || !own || !off || !ext) continue;
      const sx = n(ext, 'cx') ? at.w / n(ext, 'cx') : 1, sy = n(ext, 'cy') ? at.h / n(ext, 'cy') : 1;
      place(e, own, { x: at.x + (own.x - n(off, 'x')) * sx, y: at.y + (own.y - n(off, 'y')) * sy, w: own.w * sx, h: own.h * sy });
    }
    parent.kids.splice(parent.kids.indexOf(node), 1, ...inner);
    return inner[0] ? idOf(inner[0].tag === 'p:grpSp' ? child(inner[0], 'p:nvGrpSpPr')! : inner[0]) : '';
  }

  private changeTable(node: El, item: Item | undefined, [r, c]: [number, number], change: TableChange): void {
    const table = path(node, 'a:graphic', 'a:graphicData', 'a:tbl'), rows = children(table, 'a:tr'), grid = child(table, 'a:tblGrid'), cols = children(grid, 'a:gridCol');
    if (!table || !grid || !item || !children(rows[r], 'a:tc')[c]) throw fail('There is no such cell.', '冇呢個儲存格。');
    if (rows.some((row) => children(row, 'a:tc').length !== cols.length || children(row, 'a:tc').some((t) => ['gridSpan', 'rowSpan', 'hMerge', 'vMerge'].some((a) => attrOf(t, a) !== undefined)))) throw said.joined();
    const num = (e: El, name: string) => Number(attrOf(e, name)) || 0;
    const now: Xfrm = { x: item.x, y: item.y, w: item.w, h: item.h, rot: 0, flipH: false, flipV: false };
    // A new row or cell has the look of the one beside it, and none of its words or its number.
    const empty = (e: El): El => { const made = copy(e); for (const k of elements(made)) if (k.tag === 'a:extLst') remove(made, k); for (const body of all(made, 'a:txBody')) setText(body, ''); return made; };
    const emptyCell = (e: El): El => { const made = copy(e), body = child(made, 'a:txBody'); if (body) setText(body, ''); return made; };
    if (change === 'rowBelow') {
      table.kids.splice(table.kids.indexOf(rows[r]) + 1, 0, empty(rows[r]));
      place(node, now, { h: now.h + num(rows[r], 'h') / EMU });
    } else if (change === 'removeRow') {
      if (rows.length < 2) throw said.lastOne();
      remove(table, rows[r]);
      place(node, now, { h: Math.max(1, now.h - num(rows[r], 'h') / EMU) });
    } else {
      const was = cols.reduce((n, e) => n + num(e, 'w'), 0);
      if (change === 'columnRight') {
        const made = copy(cols[c]);
        for (const k of elements(made)) remove(made, k);
        grid.kids.splice(grid.kids.indexOf(cols[c]) + 1, 0, made);
        for (const row of rows) { const cell = children(row, 'a:tc')[c]; row.kids.splice(row.kids.indexOf(cell) + 1, 0, emptyCell(cell)); }
      } else {
        if (cols.length < 2) throw said.lastOne();
        remove(grid, cols[c]);
        for (const row of rows) remove(row, children(row, 'a:tc')[c]);
      }
      // The table stays as wide as it was.
      const left = children(grid, 'a:gridCol'), total = left.reduce((n, e) => n + num(e, 'w'), 0);
      if (total) for (const e of left) setAttr(e, 'w', String(Math.round(num(e, 'w') * was / total)));
    }
  }

  private resize(width: number, height: number): void {
    const old = this.size();
    const sz = child(this.pkg.edit(this.pres).root, 'p:sldSz')!;
    setAttr(sz, 'cx', emu(width)); setAttr(sz, 'cy', emu(height)); setAttr(sz, 'type', undefined);
    const sx = width / old.width, sy = height / old.height;
    if (sx === 1 && sy === 1) return;
    const masters = [...new Set(rels(this.pkg, this.pres).filter((r) => r.type === 'slideMaster' && this.pkg.has(r.target)).map((r) => r.target))];
    for (const part of new Set([...masters, ...this.layoutParts(), ...slideRefs(this.pkg).map((s) => s.part)])) {
      const doc = this.pkg.edit(part);
      for (const e of elements(tree(doc.root))) {
        if (!DRAWN.has(e.tag) || e.tag === 'p:contentPart') continue;
        const at = readXfrm(e.tag === 'mc:AlternateContent' ? find(e, (k) => (k.tag === 'a:xfrm' || k.tag === 'p:xfrm') && !!child(k, 'a:off')) : xfrmOf(e));
        if (!at) continue;
        const next = rescaled(at, sx, sy, e.tag === 'p:pic' || e.tag === 'mc:AlternateContent');
        if (e.tag === 'p:graphicFrame') this.sizeTable(e, at.w ? next.w / at.w : 1, at.h ? next.h / at.h : 1);
        place(e, at, next);
      }
    }
  }

  private sizeTable(node: El, sx: number, sy: number): void {
    const table = path(node, 'a:graphic', 'a:graphicData', 'a:tbl');
    for (const [list, name, by] of [[children(child(table, 'a:tblGrid'), 'a:gridCol'), 'w', sx], [children(table, 'a:tr'), 'h', sy]] as const)
      for (const e of list) setAttr(e, name, String(Math.round((Number(attrOf(e, name)) || 0) * by)));
  }

  private editText(node: El, command: Extract<Command, { type: 'text' | 'format' | 'paragraph' | 'list' }>, item?: Item): Map<number, number> | undefined {
    let body: El | undefined;
    if (command.cell) {
      const rows = children(path(node, 'a:graphic', 'a:graphicData', 'a:tbl'), 'a:tr');
      const cell = children(rows[command.cell[0]], 'a:tc')[command.cell[1]];
      if (!cell) throw fail('There is no such cell.', '冇呢個儲存格。');
      body = child(cell, 'a:txBody');
      if (!body) { body = el('<a:txBody><a:bodyPr/><a:lstStyle/><a:p/></a:txBody>'); cell.kids.unshift(body); }
    } else {
      if (node.tag !== 'p:sp') throw fail('This box holds no text.', '呢個框冇得放文字。');
      body = child(node, 'p:txBody');
      if (!body) {
        body = el('<p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody>');
        const after = child(node, 'p:style') ?? properties(node);
        node.kids.splice(after ? node.kids.indexOf(after) + 1 : node.kids.length, 0, body);
      }
    }
    if (command.type === 'text') { const moved = setText(body, command.text, command.edit); return command.cell ? undefined : moved; }
    const paras = children(body, 'a:p').map(unitsOf);
    if (command.type === 'format') {
      const range = command.range;
      restyle<El, El | null>(paras, range, (from) => {
        if (!from) return from!;
        const made = copy(from);
        const old = child(made, 'a:rPr');
        const props = patched(old, command.format);
        if (old) made.kids[made.kids.indexOf(old)] = props; else made.kids.unshift(props);
        return made;
      }, (from) => from?.tag === 'a:fld');
      const inside = new Set(touched(paras, range));
      const read = reader();
      setParagraphs(body, paras.map((p, i) => {
        // The mark at the end holds the look of what is typed next, and of an empty line.
        if (inside.has(i) && (!range || !p.units.some((u) => u.ch))) {
          const end = child(p.para, 'a:endParaRPr');
          const made = renamed(patched(renamed(end, 'rPr'), command.format), 'endParaRPr')!;
          const para = { ...p.para, kids: p.para.kids.filter((k) => k !== end) };
          return writeParagraph({ para: { ...para, kids: [...para.kids, made] }, units: p.units }, read);
        }
        return writeParagraph(p, read);
      }));
      return;
    }
    const inside = touched(paras, command.range);
    const all_ = children(body, 'a:p');
    for (const i of inside) {
      let pPr = child(all_[i], 'a:pPr');
      if (!pPr) { pPr = el('<a:pPr/>'); all_[i].kids.unshift(pPr); }
      if (command.type === 'list') {
        const seen = (command.cell ? item?.cells?.[command.cell[0]]?.[command.cell[1]]?.text : item?.text)?.[i];
        setList(pPr, command.list, (seen?.indent ?? 0) < 0);
        continue;
      }
      if (command.align) setAttr(pPr, 'algn', { left: 'l', center: 'ctr', right: 'r', justify: 'just' }[command.align]);
      if (command.level !== undefined) {
        const was = Number(attrOf(pPr, 'lvl')) || 0, level = Math.round(clamp(command.level, 0, 8)), margin = attrOf(pPr, 'marL');
        setAttr(pPr, 'lvl', String(level));
        // A line with a margin of its own would not be seen to move otherwise.
        if (margin !== undefined && Number(margin) > 0) setAttr(pPr, 'marL', String(Math.max(0, Math.round(Number(margin) + (level - was) * STEP))));
      }
    }
  }

  private media(part: string, bytes: Uint8Array): string {
    const kind = sniff(bytes);
    if (!kind) throw fail('Only PNG, JPEG, GIF, BMP and WebP pictures can be added.', '只可以加 PNG、JPEG、GIF、BMP 同 WebP 圖片。');
    if (bytes.length > LIMITS.picture) throw fail('This picture is too large.', '呢張圖片太大。');
    const taken = new Set(this.pkg.names().map((x) => /^ppt\/media\/image(\d+)\./.exec(x)?.[1]));
    let n = 1;
    while (taken.has(String(n))) n++;
    const name = `ppt/media/image${n}.${kind.ext}`;
    this.pkg.put(name, bytes);
    byExtension(this.pkg, kind.ext, kind.type);
    return addRel(this.pkg, part, 'image', name);
  }

  private add(command: Extract<Command, { type: 'addText' | 'addShape' | 'addPicture' | 'addTable' }>): string {
    const ref = this.ref(command.slide);
    const doc = this.pkg.edit(ref.part);
    declare(doc, 'a', 'p', 'r');
    const spTree = tree(doc.root);
    if (!spTree) throw fail('This slide is damaged.', '呢張投影片壞咗。');
    const id = newId(doc);
    const b: Box = command.box;
    const at = `<a:xfrm><a:off x="${emu(b.x)}" y="${emu(b.y)}"/><a:ext cx="${size(b.w)}" cy="${size(b.h)}"/></a:xfrm>`;
    let node: El;
    if (command.type === 'addTable') {
      const rows = Math.round(clamp(command.rows, 1, 100, 2)), cols = Math.round(clamp(command.cols, 1, 50, 2));
      const cell = (fill: string) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p/></a:txBody><a:tcPr><a:solidFill><a:srgbClr val="${fill}"/></a:solidFill></a:tcPr></a:tc>`;
      // PowerPoint knows a plain grid by this number. The colours are written out, so every program shows the same.
      node = el(`<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Table ${id}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${emu(b.x)}" y="${emu(b.y)}"/><a:ext cx="${size(b.w)}" cy="${size(b.h)}"/></p:xfrm><a:graphic><a:graphicData uri="${TABLE}"><a:tbl><a:tblPr firstRow="1" bandRow="1"><a:tableStyleId>{5940675A-B579-460E-94D1-54222C63F5DA}</a:tableStyleId></a:tblPr><a:tblGrid>${`<a:gridCol w="${size(b.w / cols)}"/>`.repeat(cols)}</a:tblGrid>${Array.from({ length: rows }, (_, i) => `<a:tr h="${size(b.h / rows)}">${cell(i ? 'F4F7FE' : 'D6E2FB').repeat(cols)}</a:tr>`).join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`);
    } else if (command.type === 'addPicture') {
      const rid = this.media(ref.part, command.bytes);
      node = el(`<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${escapeAttr(command.name ?? `Picture ${id}`)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${at}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`);
    } else if (command.type === 'addText') {
      node = el(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="TextBox ${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${at}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p/></p:txBody></p:sp>`);
      setText(child(node, 'p:txBody')!, command.text);
    } else {
      if (!SHAPES.includes(command.shape as ShapeName)) throw fail('That shape is not known.', '唔識呢款圖形。');
      const fill = hex(command.fill);
      const look = command.shape === 'line'
        ? `<a:ln w="19050"><a:solidFill>${fill ? `<a:srgbClr val="${fill.slice(1)}"/>` : '<a:schemeClr val="tx1"/>'}</a:solidFill></a:ln>`
        : `<a:solidFill>${fill ? `<a:srgbClr val="${fill.slice(1)}"/>` : '<a:schemeClr val="accent1"/>'}</a:solidFill>`;
      node = el(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Shape ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${at}<a:prstGeom prst="${command.shape}"><a:avLst/></a:prstGeom>${look}</p:spPr></p:sp>`);
    }
    this.append(spTree, node);
    return String(id);
  }

  /* Slides */

  private listSlide(part: string, at: number): { index: number; id: string } {
    const doc = this.pkg.edit(this.pres);
    declare(doc, 'p', 'r');
    let list = child(doc.root, 'p:sldIdLst');
    if (!list) {
      list = el('<p:sldIdLst></p:sldIdLst>');
      const before = elements(doc.root).filter((e) => ['p:sldMasterIdLst', 'p:notesMasterIdLst', 'p:handoutMasterIdLst'].includes(e.tag)).pop();
      doc.root.kids.splice(before ? doc.root.kids.indexOf(before) + 1 : 0, 0, list);
    }
    const refs = children(list, 'p:sldId');
    if (refs.length >= LIMITS.slides) throw fail('This deck has too many slides.', '呢份簡報嘅投影片太多。');
    const id = String(refs.reduce((n, e) => Math.max(n, Number(attrOf(e, 'id')) || 0), 255) + 1);
    const rid = addRel(this.pkg, this.pres, 'slide', part);
    const index = Math.round(clamp(at, 0, refs.length, refs.length));
    const made = el(`<p:sldId id="${id}" r:id="${rid}"/>`);
    list.kids.splice(index < refs.length ? list.kids.indexOf(refs[index]) : list.kids.length, 0, made);
    section(doc, list, id);
    return { index, id };
  }

  private addSlide(at: number, layout?: string): number {
    const layouts = this.layoutParts();
    if (!layouts.length) throw fail('This deck has no layouts to make a slide from.', '呢份簡報冇版面配置，開唔到新投影片。');
    let from = layout;
    if (from && !layouts.includes(from)) throw fail('There is no such layout.', '冇呢個版面配置。');
    if (!from) {
      const refs = slideRefs(this.pkg);
      const near = refs[clamp(at - 1, 0, refs.length - 1)];
      const used = near && related(this.pkg, near.part, 'slideLayout');
      const type = (p: string) => attrOf(this.pkg.xml(p)!.root, 'type');
      from = used && type(used) !== 'title' ? used : layouts.find((p) => type(p) === 'obj') ?? used ?? layouts[0];
    }
    const source = this.pkg.xml(from)!.root;
    let id = 1;
    const shapes = elements(tree(source)).filter((e) => e.tag === 'p:sp' && phOf(e) && !['dt', 'ftr', 'sldNum', 'hdr'].includes(attrOf(phOf(e), 'type') ?? '')).map((e) => {
      const ph = phOf(e)!;
      const type = attrOf(ph, 'type') ?? 'obj';
      const name = attrOf(find(e, (x) => x.tag === 'p:cNvPr'), 'name') ?? '';
      const keep = ['type', 'orient', 'sz', 'idx'].flatMap((k) => (attrOf(ph, k) === undefined ? [] : [`${k}="${escapeAttr(attrOf(ph, k)!)}"`])).join(' ');
      const text = ['title', 'ctrTitle', 'subTitle', 'body', 'obj'].includes(type) ? '<p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody>' : '';
      return `<p:sp><p:nvSpPr><p:cNvPr id="${++id}" name="${escapeAttr(name)}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${keep}/></p:nvPr></p:nvSpPr><p:spPr/>${text}</p:sp>`;
    }).join('');
    const part = free(this.pkg, 'ppt/slides/slide', '.xml');
    this.pkg.put(part, `${HEAD}<p:sld ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`);
    override(this.pkg, part, `${CT}presentationml.slide+xml`);
    addRel(this.pkg, part, 'slideLayout', from);
    const { index } = this.listSlide(part, at);
    this.tally(undefined, index);
    return index;
  }

  /** A second copy of a part and of what belongs to it alone, such as a chart's numbers. */
  private twin(part: string, made: Map<string, string>): string {
    const m = /^(.*?)(\d*)(\.[^./]*)$/.exec(part)!;
    const name = free(this.pkg, m[1], m[3]);
    made.set(part, name);
    this.pkg.put(name, this.pkg.bytes(part)!);
    const type = typeOf(this.pkg, part);
    if (type) override(this.pkg, name, type);
    if (!this.pkg.has(relsOf(part))) return name;
    this.pkg.put(relsOf(name), this.pkg.bytes(relsOf(part))!);
    const links = rels(this.pkg, part);
    let entries: Map<string | undefined, El> | undefined;
    for (const link of links) {
      if (link.external || !this.pkg.has(link.target)) continue;
      // Layouts, masters and pictures are shared by every slide that uses them.
      if (['slideLayout', 'notesMaster', 'image', 'media', 'video', 'audio', 'slide', 'theme', 'tags'].includes(link.type) && !made.has(link.target)) continue;
      if (made.size > 200) throw fail('This slide is made of too many parts to copy.', '呢張投影片由太多部分組成，複製唔到。');
      const target = made.get(link.target) ?? this.twin(link.target, made);
      const root = this.pkg.edit(relsOf(name)).root;
      // Backwards, so the first of two with one id is the one kept.
      entries ??= new Map(children(root, 'Relationship').reverse().map((r) => [attrOf(r, 'Id'), r]));
      setAttr(entries.get(link.id)!, 'Target', relative(name, target));
    }
    return name;
  }
  private copySlide(index: number): number {
    const ref = this.ref(index);
    const part = this.twin(ref.part, new Map());
    const creation = this.recreate(part);
    const listed = this.listSlide(part, index + 1);
    for (const link of rels(this.pkg, part).filter((r) => r.type === 'comments' && this.pkg.measure(r.target, commented))) this.recomment(link.target, listed.id, creation);
    this.tally(undefined, listed.index, index);
    return listed.index;
  }

  /** A copied slide and its notes are numbered anew. Gives the number of the slide, if it has one. */
  private recreate(part: string): string | undefined {
    const parts = [part, related(this.pkg, part, 'notesSlide')].filter((p): p is string => !!p && !!this.pkg.measure(p, creationIds)?.length);
    if (!parts.length) return undefined;
    const taken = new Set<string | undefined>(['0']);
    for (const s of slideRefs(this.pkg)) {
      for (const id of this.pkg.measure(s.part, creationIds) ?? []) taken.add(id);
      const notes = related(this.pkg, s.part, 'notesSlide');
      for (const id of (notes && this.pkg.measure(notes, creationIds)) || []) taken.add(id);
    }
    let slide: string | undefined;
    for (const p of parts) {
      for (const e of all(this.pkg.edit(p).root, 'p14:creationId')) {
        let next: string;
        do next = String(crypto.getRandomValues(new Uint32Array(1))[0] >>> 1); while (taken.has(next));
        taken.add(next);
        setAttr(e, 'val', next);
        if (p === part) slide ??= next;
      }
    }
    return slide;
  }

  /** Comments are known across the deck, so copied ones are numbered anew. */
  private recomment(part: string, slide: string, creation: string | undefined): void {
    const root = this.pkg.edit(part).root;
    const found: El[] = [];
    const walk = (e: El) => { found.push(e); for (const k of elements(e)) walk(k); };
    walk(root);
    // Old comments count up for each author; the list of authors holds where each has got to.
    const list = related(this.pkg, this.pres, 'commentAuthors');
    const authors = list && found.some((e) => attrOf(e, 'idx') !== undefined) ? new Map(children(this.pkg.edit(list).root, 'p:cmAuthor').map((a) => [attrOf(a, 'id'), a])) : undefined;
    const renumbered = new Map<string, string>();
    const of = (e: El) => `${attrOf(e, 'authorId')}/${attrOf(e, 'idx')}`;
    for (const e of found) {
      const name = local(e);
      const author = authors?.get(attrOf(e, 'authorId'));
      if (name === 'cm' && attrOf(e, 'idx') !== undefined && author) {
        const next = String((Number(attrOf(author, 'lastIdx')) || 0) + 1);
        setAttr(author, 'lastIdx', next);
        renumbered.set(of(e), next);
        setAttr(e, 'idx', next);
      } else if ((name === 'cm' || name === 'reply') && attrOf(e, 'id')?.startsWith('{')) setAttr(e, 'id', guid());
      else if (name === 'sldMk') {
        setAttr(e, 'sldId', slide);
        if (creation) setAttr(e, 'cId', creation);
      }
    }
    // A reply names the comment it answers.
    for (const e of found) { const next = local(e) === 'parentCm' ? renumbered.get(of(e)) : undefined; if (next) setAttr(e, 'idx', next); }
  }

  private moveSlide(index: number, to: number): number {
    const ref = this.ref(index);
    const doc = this.pkg.edit(this.pres);
    const list = child(doc.root, 'p:sldIdLst')!;
    const node = children(list, 'p:sldId').find((e) => attrOf(e, 'r:id') === ref.rid)!;
    remove(list, node);
    const rest = children(list, 'p:sldId');
    const at = Math.round(clamp(to, 0, rest.length, index));
    list.kids.splice(at < rest.length ? list.kids.indexOf(rest[at]) : list.kids.length, 0, node);
    // One put back where it was has not moved, also when it is alone in its section.
    if (at !== index) {
      section(doc, list, attrOf(node, 'id') ?? '');
      this.tally(index, at);
    }
    return at;
  }

  /** Take a part out, with the parts that nothing else points at any more. */
  private drop(parts: string[], uses: Map<string, number>): void {
    const gone = new Set<string>();
    // A list of what is next, not calls inside calls: a chain of parts can be very long.
    const next = [...parts].reverse();
    while (next.length) {
      const part = next.pop()!;
      if (!this.pkg.has(part)) continue;
      const links = rels(this.pkg, part);
      this.pkg.delete(part);
      if (this.pkg.has(relsOf(part))) this.pkg.delete(relsOf(part));
      gone.add(part);
      for (const { target, external } of links) {
        if (external) continue;
        const left = (uses.get(target) ?? 1) - 1;
        uses.set(target, left);
        if (!left) next.push(target);
      }
    }
    unoverride(this.pkg, gone);
  }
  private deleteSlide(index: number): void {
    const ref = this.ref(index);
    const doc = this.pkg.edit(this.pres);
    const list = child(doc.root, 'p:sldIdLst')!;
    const without = (l: El | undefined, name: string, value: string) => { if (l) l.kids = l.kids.filter((e) => !isEl(e) || attrOf(e, name) !== value); };
    without(list, 'r:id', ref.rid);
    for (const sections of all(doc.root, 'p14:sectionLst')) for (const l of all(sections, 'p14:sldIdLst')) without(l, 'id', ref.id);
    for (const shows of all(doc.root, 'p:custShow')) without(child(shows, 'p:sldLst'), 'r:id', ref.rid);
    setRels(this.pkg, this.pres, (r) => attrOf(r, 'Id') !== ref.rid);
    const notes = related(this.pkg, ref.part, 'notesSlide');
    // Links to this slide, from other slides or from the outline view, would point at nothing.
    for (const name of this.pkg.names()) {
      if (!name.endsWith('.rels')) continue;
      const part = name.replace(/_rels\/([^/]*)\.rels$/, '$1');
      // The notes page points back at its slide, and goes with it.
      if (part === ref.part || part === notes) continue;
      const gone = new Set(rels(this.pkg, part).filter((r) => r.target === ref.part).map((r) => r.id));
      if (!gone.size) continue;
      setRels(this.pkg, part, (r) => !gone.has(attrOf(r, 'Id') ?? ''));
      if (!this.pkg.measure(part, () => true)) continue;
      const names = (k: El) => (k.tag.startsWith('a:hlink') || k.tag === 'p:sld') && gone.has(attrOf(k, 'r:id') ?? '');
      const clean = (e: El) => { e.kids = e.kids.filter((k) => !isEl(k) || !names(k)); for (const k of elements(e)) clean(k); };
      clean(this.pkg.edit(part).root);
    }
    // The notes page points back at its slide, so it goes first.
    if (notes) setRels(this.pkg, ref.part, (r) => !(attrOf(r, 'Type') ?? '').endsWith('/notesSlide'));
    // These two go whatever points at them; what they alone pointed at goes with them.
    this.drop(notes ? [notes, ref.part] : [ref.part], this.uses());
    this.tally(index);
  }

  /**
   * The counts of slides, notes pages and hidden slides, and the list of slide titles, that the
   * document's properties hold. `from` is where a slide was taken out, `to` where one was put in;
   * a new one that is a copy takes the title of `twin`.
   */
  private tally(from?: number, to?: number, twin?: number): void {
    const part = related(this.pkg, '', 'extended-properties') ?? 'docProps/app.xml';
    if (!this.pkg.measure(part, () => true)) return;
    const slides = slideRefs(this.pkg);
    const doc = this.pkg.xml(part)!;
    const root = copy(doc.root);
    const named = (e: El | undefined, name: string) => elements(e).find((k) => local(k) === name);
    let changed = false;
    const put = (e: El | undefined, value: string) => { if (e && textOf(e) !== value) { words(e, value); changed = true; } };
    put(named(root, 'Slides'), String(slides.length));
    put(named(root, 'Notes'), String(slides.filter((s) => related(this.pkg, s.part, 'notesSlide')).length));
    put(named(root, 'HiddenSlides'), String(slides.filter((s) => this.pkg.measure(s.part, hiddenSlide)).length));
    const pairs = named(named(root, 'HeadingPairs'), 'vector'), titles = named(named(root, 'TitlesOfParts'), 'vector');
    if (pairs && titles && (from !== undefined || to !== undefined)) {
      // The headings say how many of the titles that follow are theirs: a name, then its number.
      const list = elements(pairs);
      const was = slides.length + (to === undefined ? 1 : from === undefined ? -1 : 0);
      let offset = 0, found: { count: El; offset: number } | undefined;
      for (let i = 0; i + 1 < list.length; i += 2) {
        const count = elements(list[i + 1])[0];
        const n = count ? Number(textOf(count)) : NaN;
        if (!Number.isInteger(n) || n < 0) break;
        const english = textOf(list[i]) === 'Slide Titles';
        // The heading is in the language of whoever saved the file, so the number tells it too.
        if (english || (n === was && was > 0)) found = { count, offset };
        if (english) break;
        offset += n;
      }
      const all_ = elements(titles);
      if (found && Number(textOf(found.count)) === was && all_.length >= found.offset + was) {
        const own = all_.slice(found.offset, found.offset + was);
        const taken = from === undefined ? undefined : own.splice(from, 1)[0];
        if (to !== undefined) {
          let made = taken;
          if (!made) {
            made = copy((twin === undefined ? undefined : own[twin]) ?? all_[0]);
            if (twin === undefined) words(made, UNTITLED);
          }
          own.splice(to, 0, made);
        }
        titles.kids = [...all_.slice(0, found.offset), ...own, ...all_.slice(found.offset + was)];
        setAttr(titles, 'size', String(titles.kids.length));
        put(found.count, String(own.length));
        changed = true;
      }
    }
    if (!changed) return;
    this.pkg.edit(part);
    doc.kids[doc.kids.indexOf(doc.root)] = root;
    doc.root = root;
  }

  private notesMaster(): string {
    const known = related(this.pkg, this.pres, 'notesMaster');
    if (known) return known;
    const master = related(this.pkg, this.pres, 'slideMaster');
    const theme = master && related(this.pkg, master, 'theme');
    const part = free(this.pkg, 'ppt/notesMasters/notesMaster', '.xml');
    const ph = (id: number, type: string, x: number, y: number, w: number, h: number, idx: string) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${type} ${id}"/><p:cNvSpPr/><p:nvPr><p:ph type="${type}"${idx}/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>${type === 'body' ? '<p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody>' : ''}</p:sp>`;
    this.pkg.put(part, `${HEAD}<p:notesMaster ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${ph(2, 'sldImg', 685800, 1143000, 5486400, 3086100, ' idx="2"')}${ph(3, 'body', 685800, 4400550, 5486400, 3600450, ' sz="quarter" idx="3"')}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:notesMaster>`);
    override(this.pkg, part, `${CT}presentationml.notesMaster+xml`);
    if (theme) {
      const own = free(this.pkg, 'ppt/theme/theme', '.xml');
      this.pkg.put(own, this.pkg.bytes(theme)!);
      override(this.pkg, own, `${CT}theme+xml`);
      addRel(this.pkg, part, 'theme', own);
    }
    const rid = addRel(this.pkg, this.pres, `${REL}/notesMaster`, part);
    const doc = this.pkg.edit(this.pres);
    declare(doc, 'p', 'r');
    const after = child(doc.root, 'p:sldMasterIdLst');
    doc.root.kids.splice(after ? doc.root.kids.indexOf(after) + 1 : 0, 0, el(`<p:notesMasterIdLst><p:notesMasterId r:id="${rid}"/></p:notesMasterIdLst>`));
    return part;
  }
  private setNotes(index: number, text: string, edit?: Edit): void {
    const ref = this.ref(index);
    let part = related(this.pkg, ref.part, 'notesSlide');
    if (!part) {
      if (!text) return;
      const master = this.notesMaster();
      part = free(this.pkg, 'ppt/notesSlides/notesSlide', '.xml');
      this.pkg.put(part, `${HEAD}<p:notes ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp></p:spTree></p:cSld></p:notes>`);
      override(this.pkg, part, `${CT}presentationml.notesSlide+xml`);
      addRel(this.pkg, part, 'notesMaster', master);
      addRel(this.pkg, part, 'slide', ref.part);
      addRel(this.pkg, ref.part, 'notesSlide', part);
      this.tally();
    }
    const doc = this.pkg.edit(part);
    declare(doc, 'a', 'p');
    const body = notesBody(doc.root);
    let words = body && child(body, 'p:txBody');
    if (!words) {
      if (!body) throw fail('The notes of this slide have no place for words.', '呢張投影片嘅備忘稿冇地方寫字。');
      words = el('<p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody>');
      body.kids.push(words);
    }
    setText(words, text, edit);
  }

  private background(index: number, colour?: string, picture?: Uint8Array): void {
    const ref = this.ref(index);
    const doc = this.pkg.edit(ref.part);
    declare(doc, 'a', 'p', 'r');
    const cSld = child(doc.root, 'p:cSld');
    if (!cSld) throw fail('This slide is damaged.', '呢張投影片壞咗。');
    for (const old of children(cSld, 'p:bg')) remove(cSld, old as XNode);
    const solid = hex(colour);
    if (colour !== undefined && !solid) throw fail('That is not a colour.', '呢個唔係顏色。');
    if (!solid && !picture) return;
    const fill = picture ? `<a:blipFill><a:blip r:embed="${this.media(ref.part, picture)}"/><a:stretch><a:fillRect/></a:stretch></a:blipFill>` : `<a:solidFill><a:srgbClr val="${solid!.slice(1)}"/></a:solidFill>`;
    cSld.kids.unshift(el(`<p:bg><p:bgPr>${fill}<a:effectLst/></p:bgPr></p:bg>`));
  }
}
