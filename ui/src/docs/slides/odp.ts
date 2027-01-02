// Changing an .odp. All slides live in content.xml; the writer in xml.ts keeps the text of every
// element nobody touched, so only the edited slide reads differently afterwards.
import { Package, LIMITS, sniff, tooMuchText, budget } from './package';
import { Doc, El, XNode, all, attrOf, carry, child, children, copy, declare, el, elements, escapeAttr, escapeText, find, isEl, remove, setAttr, textOf, weigh, weighTag } from './xml';
import { Clip, Command, Edit, Format, Item, ListKind, Result, ShapeName, SHAPES, TableChange, TextFormat, ParaUnits, around, clamp, fail, group, hex, length, number, rescaled, restyle, retext, said, sized, touched, unchanged } from './model';
import { CONTENT, STYLES, SHAPE_TAGS, From, NO_FROM, Line, Place, Styles, linesOf, masterOf, mastersOf, notesFrame, ownId, pageSize, pagesOf, placeOf, readSlide, shapesOf, textHolder, unitsOf, pageText, masterText, points } from './odp-read';
import { animated, forget, handOn, idsIn, ownIds, rename, unshared } from './odp-ids';

const cm = (pt: number) => `${Math.round(length(pt) * 25400 / 72) / 10000}cm`;
const MANIFEST = 'META-INF/manifest.xml';

/* Text */

/**
 * Spaces, tabs and breaks the way OpenDocument writes them. `blank` says that what stands before is
 * nothing, a space or a break: some programs then read a plain space as layout and drop it.
 */
function encode(text: string, blank: boolean): string {
  return text.split(/(\t|\v| +)/).map((part) => {
    if (!part) return '';
    const after = blank;
    blank = part === '\v' || part[0] === ' ';
    if (part === '\t') return '<text:tab/>';
    if (part === '\v') return '<text:line-break/>';
    if (part[0] !== ' ') return escapeText(part);
    return after ? `<text:s text:c="${part.length}"/>` : part.length === 1 ? ' ' : ` <text:s text:c="${part.length - 1}"/>`;
  }).join('');
}
const sameFrom = (a: From, b: From) => a.field === b.field && a.wrap.length === b.wrap.length && a.wrap.every((w, i) => w === b.wrap[i]);
/** What writing needs from old lines and fields, found once however many new lines come from one. */
function reader() {
  const paragraphs = new Map<El, ParaUnits<El, From>['units']>();
  const fields = new Map<El, string>();
  return {
    spend: budget(),
    /** The ids written so far. */
    ids: new Set<string>(),
    units(p: El) {
      let known = paragraphs.get(p);
      if (!known) paragraphs.set(p, (known = unitsOf(p).units));
      return known;
    },
    text(field: El) {
      let known = fields.get(field);
      if (known === undefined) fields.set(field, (known = textOf(field)));
      return known;
    },
  };
}
function writeParagraph({ para, units }: ParaUnits<El, From>, read = reader()): El {
  if (unchanged(units, read.units(para), sameFrom)) { read.spend(weigh(para)); return unshared(copy(para), read.ids); }
  // Each copy is counted first, as one look may be asked for by very many new lines.
  const again = <T extends XNode>(n: T): T => { read.spend(weigh(n)); return copy(n); };
  /** The element without what it holds. */
  const bare = (e: El): El => { read.spend(weighTag(e)); return { ...e, attrs: e.attrs.map((a) => ({ ...a })), kids: [] }; };
  const made = bare(para);
  // Whether a space written next could be read as nothing.
  let space = true;
  // Wrappers shared with the piece before stay one element.
  let open: { from: El; to: El }[] = [];
  for (const { text, from } of group(units)) {
    let depth = 0;
    while (depth < open.length && depth < from.wrap.length && open[depth].from === from.wrap[depth]) depth++;
    open = open.slice(0, depth);
    for (const wrapper of from.wrap.slice(depth)) {
      const to: El = { ...bare(wrapper), open: null };
      (open.length ? open[open.length - 1].to : made).kids.push(to);
      open.push({ from: wrapper, to });
    }
    const holder = open.length ? open[open.length - 1].to : made;
    if (from.held) { holder.kids.push(again(from.field!)); continue; }
    if (from.field && text === read.text(from.field)) holder.kids.push(again(from.field));
    // One at a time: a run of very many tabs is more pieces than a call takes arguments.
    else for (const k of el(`<text:span>${encode(text, space)}</text:span>`).kids) holder.kids.push(k);
    space = /[ \v]$/.test(text);
  }
  return unshared(made, read.ids);
}

/** New words in place of the old lines; new paragraphs sit beside the one they grew out of. */
function setLines(holder: El, text: string, edit?: Edit): void {
  if (text.length > LIMITS.boxText) throw tooMuchText();
  let lines: Line[] = linesOf(holder);
  if (!lines.length) {
    const p = el('<text:p></text:p>');
    holder.kids.push(p);
    lines = [{ p, parent: holder, depth: 0 }];
  }
  const made = retext<El, From>(lines.map((l) => unitsOf(l.p)), text.replace(/\u2028/g, '\v'), NO_FROM, edit);
  // Each old line gives its place to the first new one made from it; the rest of the new lines
  // follow the one before them.
  const read = reader();
  const old = new Set(lines.map((l) => l.p));
  const planned = new Map<El, Plan>();
  let after: Plan | undefined;
  // An id stays with the first that is written: so the lines that carry old ones on are written
  // first, then those with something kept, and the typed ones last, wherever they stand.
  const rank = (m: (typeof made)[number]) => (m.heir !== undefined ? 0 : m.kept ? 1 : 2);
  const written: El[] = [];
  for (const i of made.map((_, i) => i).sort((a, z) => rank(made[a]) - rank(made[z]))) written[i] = writeParagraph(made[i], read);
  made.forEach((m, i) => {
    let plan = planned.get(m.para);
    if (!plan) {
      planned.set(m.para, (after = plan = { fresh: written[i], more: [], heir: 0 }));
    } else {
      after!.more.push(written[i]);
      if (m.heir !== undefined) after!.heir = after!.more.length;
    }
  });
  rebuild(holder, old, planned);
}

/** What takes the place of one old line, and which of those carries it on: 0 is `fresh`. */
interface Plan { fresh: El; more: El[]; heir: number }

/**
 * Put the planned lines in, and take out the old ones that nothing was made from, in one pass. A
 * paragraph in a list is moved and copied together with its list item: a new line after it gets an
 * item of its own, and what hung under the line above, such as its sub-list, comes after the new one.
 */
function rebuild(parent: El, old: Set<El>, planned: Map<El, Plan>): void {
  const out: XNode[] = [];
  for (const kid of parent.kids) {
    if (!isEl(kid)) { out.push(kid); continue; }
    if (old.has(kid)) {
      const plan = planned.get(kid);
      if (plan) { out.push(plan.fresh); for (const p of plan.more) out.push(p); }
    } else if (kid.tag !== 'text:list-item') { rebuild(kid, old, planned); out.push(kid); } else {
      let item: El = kid, kids: XNode[] = [], lost = false;
      for (const k of kid.kids) {
        if (isEl(k) && old.has(k)) {
          const plan = planned.get(k);
          if (!plan) { lost = true; continue; }
          kids.push(plan.fresh);
          const first = item;
          let heir = item;
          plan.more.forEach((p, i) => {
            item.kids = kids;
            out.push(item);
            item = { ...kid, attrs: [], kids: [], open: null, close: null };
            kids = [p];
            if (i + 1 === plan.heir) heir = item;
          });
          // The names of an item stay with the line that was in it.
          if (first === kid && heir !== first) handOn(kid, heir);
        } else { if (isEl(k)) rebuild(k, old, planned); kids.push(k); }
      }
      item.kids = kids;
      // An item that lost its only line goes as a whole.
      if (!lost || kids.some(isEl)) out.push(item);
    }
  }
  parent.kids = out;
}

/**
 * The lines of a box set anew as lists: each line with how deep it stands and the list style it has,
 * or none for a line that is in no list; `as` says that the style is a new one. Only boxes of plain lines and lists are taken apart; what
 * else a box may hold is refused rather than lost.
 */
function relist(holder: El, want: { p: El; depth: number; style?: string; as?: boolean }[]): void {
  const simple = (e: El): boolean => elements(e).every((k) => k.tag === 'text:p' || k.tag === 'text:h' || (k.tag === 'text:list' && elements(k).every((i) => i.tag === 'text:list-item' && simple(i))));
  const words = elements(holder).filter((k) => k.tag === 'text:p' || k.tag === 'text:h' || k.tag === 'text:list');
  if (!words.every((k) => k.tag !== 'text:list' || elements(k).every((i) => i.tag === 'text:list-item' && simple(i)))) throw fail('The lists in this box are made in a way that cannot be changed here.', '呢個框入面啲清單嘅做法，喺呢度改唔到。');
  // What each line stood in: its lists from the outermost in, and its item. They keep their names, which
  // animations and other lists may use, and all else the file says of them.
  const stood = new Map<El, { lists: El[]; item: El }>();
  const gather = (e: El, lists: El[], item?: El) => { for (const k of elements(e)) if (k.tag === 'text:list') gather(k, [...lists, k]); else if (k.tag === 'text:list-item') gather(k, lists, k); else if (item) stood.set(k, { lists, item }); };
  gather(holder, []);
  // Nothing but elements is in the lists made here.
  const lastOf = (e: El) => e.kids[e.kids.length - 1] as El | undefined;
  const used = new Set<El>(), made: El[] = [], items = new Map<El, El | undefined>();
  let open: { list: El; style?: string }[] = [];
  let last: El | undefined;
  for (const { p, depth, style, as } of want) {
    if (!depth) { open = []; last = undefined; made.push(p); continue; }
    const { lists, item: of } = stood.get(p) ?? { lists: [], item: undefined };
    // Two lists of the file that stand one behind the other stay two.
    const root = as ? undefined : lists[0];
    if (root && last && root !== last) open = [];
    last = root;
    open = open.slice(0, depth);
    // A list inside another may have a style of its own.
    if (open.length === depth && open[depth - 1].style !== style) open.pop();
    while (open.length < depth) {
      const list = el('<text:list></text:list>'), was = lists[open.length], above = open[open.length - 1];
      if (was && !used.has(was)) { used.add(was); carry(list, was.attrs); }
      if (!above || above.style !== style || attrOf(list, 'text:style-name') !== undefined) setAttr(list, 'text:style-name', style);
      if (!above) made.push(list);
      else {
        let item = lastOf(above.list);
        if (!item) above.list.kids.push((item = el('<text:list-item></text:list-item>')));
        item.kids.push(list);
      }
      open.push({ list, style });
    }
    const list = open[depth - 1].list, before = lastOf(list);
    // Several paragraphs of one item stay together.
    if (before && of && items.get(before) === of) { before.kids.push(p); continue; }
    const item = el('<text:list-item></text:list-item>');
    if (of && !used.has(of)) { used.add(of); carry(item, of.attrs); }
    items.set(item, of);
    item.kids.push(p);
    list.kids.push(item);
  }
  const first = words[0] ? holder.kids.indexOf(words[0]) : holder.kids.length, old = new Set<XNode>(words);
  const rest = holder.kids.filter((k) => !old.has(k));
  holder.kids = [...rest.slice(0, first), ...made, ...rest.slice(first)];
}

/** A list style of our own, made once for the whole file. */
function listStyle(doc: Doc, kind: 'bullets' | 'numbers'): string {
  const name = `ms-${kind}`, holder = automatic(doc);
  if (children(holder, 'text:list-style').some((e) => attrOf(e, 'style:name') === name)) return name;
  const levels = Array.from({ length: 10 }, (_, i) => {
    const room = `<style:list-level-properties text:space-before="${Math.round(i * 60) / 100}cm" text:min-label-width="0.6cm"/>`;
    return kind === 'bullets' ? `<text:list-level-style-bullet text:level="${i + 1}" text:bullet-char="\u2022">${room}</text:list-level-style-bullet>` : `<text:list-level-style-number text:level="${i + 1}" style:num-suffix="." style:num-format="1">${room}</text:list-level-style-number>`;
  }).join('');
  holder.kids.push(el(`<text:list-style style:name="${name}">${levels}</text:list-style>`));
  return name;
}

/* Styles of our own */

const holders = new WeakMap<Doc, El>();
function automatic(doc: Doc): El {
  let holder = holders.get(doc) ?? child(doc.root, 'office:automatic-styles');
  if (!holder) {
    holder = el('<office:automatic-styles></office:automatic-styles>');
    const body = child(doc.root, 'office:body');
    doc.root.kids.splice(body ? doc.root.kids.indexOf(body) : doc.root.kids.length, 0, holder);
  }
  holders.set(doc, holder);
  return holder;
}
/**
 * The styles among a document's own, by name, so that one more does not mean looking through all of
 * them. Only `derive` adds to such a list, and it keeps this up to date.
 */
const known = new WeakMap<El, { names: Set<string>; byKey: Map<string, El>; made: Map<string, string>; next: number }>();
function catalogue(holder: El) {
  let out = known.get(holder);
  if (!out) {
    out = { names: new Set(), byKey: new Map(), made: new Map(), next: 1 };
    known.set(holder, out);
    const names = (e: El) => { for (const k of elements(e)) { const name = attrOf(k, 'style:name'); if (name) out!.names.add(name); names(k); } };
    names(holder);
    for (const s of children(holder, 'style:style')) {
      const key = `${attrOf(s, 'style:family')}/${attrOf(s, 'style:name')}`;
      if (!out.byKey.has(key)) out.byKey.set(key, s);
    }
  }
  return out;
}
/**
 * A style like `base` with some properties changed. Styles that exist are never changed, so all that
 * ask for the same change of the same base are given one.
 */
function derive(doc: Doc, family: string, base: string | undefined, kind: string, change: Record<string, string | undefined>): string {
  declare(doc, 'style', 'fo', 'svg', 'draw', 'text');
  const holder = automatic(doc);
  const list = catalogue(holder);
  const asked = JSON.stringify([family, base, kind, Object.entries(change)]);
  const done = list.made.get(asked);
  if (done) return done;
  const old = list.byKey.get(`${family}/${base}`);
  while (list.names.has(`ms${list.next}`)) list.next++;
  const name = `ms${list.next}`;
  const made = old ? copy(old) : el(`<style:style style:family="${family}"${base ? ` style:parent-style-name="${escapeAttr(base)}"` : ''}></style:style>`);
  setAttr(made, 'style:name', name);
  let props = child(made, `style:${kind}-properties`);
  if (!props) { props = el(`<style:${kind}-properties/>`); made.kids.push(props); }
  for (const [attr, value] of Object.entries(change)) setAttr(props, attr, value);
  holder.kids.push(made);
  list.names.add(name);
  list.byKey.set(`${family}/${name}`, made);
  list.made.set(asked, name);
  return name;
}

function textChange(format: TextFormat): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  const three = (name: string, v: string) => { out[`fo:${name}`] = v; out[`style:${name}-asian`] = v; out[`style:${name}-complex`] = v; };
  if (format.bold !== undefined) three('font-weight', format.bold ? 'bold' : 'normal');
  if (format.italic !== undefined) three('font-style', format.italic ? 'italic' : 'normal');
  if (format.size !== undefined) three('font-size', `${clamp(format.size, 1, 4000, 18)}pt`);
  if (format.underline !== undefined) out['style:text-underline-style'] = format.underline ? 'solid' : 'none';
  if (format.strike !== undefined) out['style:text-line-through-style'] = format.strike ? 'solid' : 'none';
  if (hex(format.color)) out['fo:color'] = hex(format.color);
  if (format.font !== undefined) { out['fo:font-family'] = format.font.slice(0, 100); out['style:font-name'] = undefined; }
  return out;
}

/* Geometry */

function setPlace(node: El, next: Place): void {
  if (node.tag === 'draw:line' || node.tag === 'draw:connector' || node.tag === 'draw:measure') {
    const x = [next.x, next.x + next.w], y = [next.y, next.y + next.h];
    if (next.flipH) x.reverse();
    if (next.flipV) y.reverse();
    setAttr(node, 'svg:x1', cm(x[0])); setAttr(node, 'svg:x2', cm(x[1])); setAttr(node, 'svg:y1', cm(y[0])); setAttr(node, 'svg:y2', cm(y[1]));
    return;
  }
  setAttr(node, 'svg:width', cm(next.w));
  setAttr(node, 'svg:height', cm(next.h));
  if (!next.rot) {
    setAttr(node, 'draw:transform', undefined);
    setAttr(node, 'svg:x', cm(next.x));
    setAttr(node, 'svg:y', cm(next.y));
    return;
  }
  const a = (-next.rot * Math.PI) / 180;
  const dx = (next.w / 2) * Math.cos(a) + (next.h / 2) * Math.sin(a), dy = -(next.w / 2) * Math.sin(a) + (next.h / 2) * Math.cos(a);
  setAttr(node, 'draw:transform', `rotate (${a}) translate (${cm(next.x + next.w / 2 - dx)} ${cm(next.y + next.h / 2 - dy)})`);
  setAttr(node, 'svg:x', undefined);
  setAttr(node, 'svg:y', undefined);
}
/** Move and stretch what is in a group along with the group. */
function regroup(node: El, from: Place, to: Place, table: (frame: El, sx: number, sy: number) => void): void {
  const sx = from.w ? to.w / from.w : 1, sy = from.h ? to.h / from.h : 1;
  for (const k of elements(node)) {
    if (!SHAPE_TAGS.has(k.tag)) continue;
    if (k.tag === 'draw:g') { regroup(k, from, to, table); continue; }
    table(k, sx, sy);
    const at = placeOf(k);
    if (at) setPlace(k, { ...at, x: to.x + (at.x - from.x) * sx, y: to.y + (at.y - from.y) * sy, w: at.w * sx, h: at.h * sy });
  }
}

/** The columns and rows of a table follow its frame. */
function sizeTable(doc: Doc, frame: El, styles: () => Styles, sx: number, sy: number): void {
  const table = child(frame, 'table:table');
  if (!table) return;
  for (const [kind, prop, by] of [['table-column', 'style:column-width', sx], ['table-row', 'style:row-height', sy]] as const) {
    if (by === 1) continue;
    for (const e of all(table, `table:${kind}`)) {
      const name = attrOf(e, 'table:style-name');
      const old = points(styles().props(kind, name, kind)[prop]);
      // One with no size of its own already takes its share of the frame.
      if (old) setAttr(e, 'table:style-name', derive(doc, kind, name, kind, { [prop]: cm(old * by) }));
    }
  }
}

const PATHS: Record<string, [string, string]> = {
  roundRect: ['round-rectangle', 'M 3600 0 L 18000 0 Q 21600 0 21600 3600 L 21600 18000 Q 21600 21600 18000 21600 L 3600 21600 Q 0 21600 0 18000 L 0 3600 Q 0 0 3600 0 Z N'],
  triangle: ['isosceles-triangle', 'M 10800 0 L 21600 21600 0 21600 Z N'],
  diamond: ['diamond', 'M 10800 0 L 21600 10800 10800 21600 0 10800 Z N'],
  rightArrow: ['right-arrow', 'M 0 5400 L 14400 5400 14400 0 21600 10800 14400 21600 14400 16200 0 16200 Z N'],
};

/** The shows, the first slide to show and the links that name a page that is gone. */
function unlink(holder: El, name: string): void {
  const there = `#${name}`;
  const points = (e: El) => {
    const href = attrOf(e, 'xlink:href');
    if (href === undefined || href[0] !== '#') return false;
    try { return href === there || decodeURIComponent(href) === there; } catch { return href === there; }
  };
  const clean = (e: El) => {
    const out: XNode[] = [];
    for (const k of e.kids) {
      if (!isEl(k)) { out.push(k); continue; }
      if (k.tag === 'presentation:event-listener' && points(k)) continue;
      const held = elements(k).length;
      clean(k);
      // The words and shapes of a link stay, without the link.
      if ((k.tag === 'text:a' || k.tag === 'draw:a') && points(k)) for (const inner of k.kids) out.push(inner);
      else if (!(held && k.tag === 'office:event-listeners' && !elements(k).length)) out.push(k);
    }
    e.kids = out;
  };
  clean(holder);
  const settings = child(holder, 'presentation:settings');
  if (!settings) return;
  if (attrOf(settings, 'presentation:start-page') === name) setAttr(settings, 'presentation:start-page', undefined);
  for (const show of children(settings, 'presentation:show')) {
    const pages = attrOf(show, 'presentation:pages')?.split(',');
    if (!pages?.includes(name)) continue;
    const left = pages.filter((p) => p !== name);
    if (left.length) { setAttr(show, 'presentation:pages', left.join(',')); continue; }
    remove(settings, show);
    if (attrOf(settings, 'presentation:show') === attrOf(show, 'presentation:name')) setAttr(settings, 'presentation:show', undefined);
  }
}

/* The deck */

export class Odp implements Format {
  constructor(private pkg: Package) {
    const manifest = pkg.xml(MANIFEST)?.root;
    if (manifest && find(manifest, (e) => e.tag === 'manifest:encryption-data')) throw fail('This presentation is locked with a password, so it cannot be read.', '呢份簡報用密碼鎖住咗，讀唔到。');
    if (!pkg.has(CONTENT) || !child(child(pkg.xml(CONTENT)!.root, 'office:body'), 'office:presentation')) throw fail('This is not an OpenDocument presentation, or it is damaged.', '呢個唔係 OpenDocument 簡報，或者已經壞咗。');
    this.checkText();
  }
  checkText(): void {
    const masters = this.pkg.measure(STYLES, masterText);
    const total = (this.pkg.measure(CONTENT, pageText) ?? []).reduce((n, p) => n + p.size + (masters?.get(p.master) ?? 0), 0);
    if (total > LIMITS.deckText) throw tooMuchText();
  }
  size() { return pageSize(this.pkg); }
  count() { return pagesOf(this.pkg).length; }
  private page(index: number): El {
    const page = pagesOf(this.pkg)[index];
    if (!page) throw fail('There is no such slide.', '冇呢張投影片。');
    return page;
  }
  slide(index: number) { return readSlide(this.pkg, this.page(index)); }
  layouts() { return mastersOf(this.pkg).map((m) => ({ id: attrOf(m, 'style:name') ?? '', name: attrOf(m, 'style:display-name') ?? attrOf(m, 'style:name') ?? '' })); }

  apply(command: Command): Result {
    const doc = this.pkg.edit(CONTENT);
    declare(doc, 'draw', 'svg', 'text', 'presentation', 'style', 'fo', 'xlink', 'office', 'table');
    switch (command.type) {
      case 'layout': {
        if (!this.layouts().some(l => l.id === command.layout)) throw fail('There is no such layout.', '冇呢個版面配置。');
        setAttr(this.page(command.slide), 'draw:master-page-name', command.layout);
        return {};
      }
      case 'crop': throw fail('Cropping is available for PowerPoint pictures only.', '只可以裁剪 PowerPoint 圖片。');
      case 'addSlide': return { slide: this.addSlide(command.at, command.layout) };
      case 'copySlide': return { slide: this.copySlide(command.slide) };
      case 'moveSlide': return { slide: this.moveSlide(command.slide, command.to) };
      case 'deleteSlide': this.deleteSlide(command.slide); return {};
      case 'notes': this.setNotes(command.slide, command.text, command.edit); return {};
      case 'background': this.background(command.slide, command.color, command.picture); return {};
      case 'addText': case 'addShape': case 'addPicture': case 'addTable': return { id: this.add(command) };
      case 'paste': return { id: this.paste(command.slide, command.clip, command.dx, command.dy) };
      case 'hide': {
        const page = this.page(command.slide);
        setAttr(page, 'draw:style-name', derive(doc, 'drawing-page', attrOf(page, 'draw:style-name'), 'drawing-page', { 'presentation:visibility': command.hidden ? 'hidden' : 'visible' }));
        return {};
      }
      case 'slideSize': this.resize(doc, sized(command.width), sized(command.height)); return {};
    }
    const page = this.page(command.slide);
    const shapes = shapesOf(page);
    // The names that were made up on reading are written down, so they stay with their shapes.
    const unnamed = shapes.filter((s) => !ownId(s.node));
    if (unnamed.length) {
      const taken = idsIn(doc.root);
      const fresh = this.freshIds();
      for (const s of unnamed) setAttr(s.node, 'draw:id', taken.has(s.id) ? fresh() : s.id);
    }
    if (command.type === 'group') return { id: this.together(page, command.ids, shapes) };
    const found = shapes.find((s) => s.id === command.id);
    if (!found) throw fail('That box is not on the slide.', '呢張投影片冇嗰個框。');
    const { node, parent, top } = found;
    if (command.type === 'format' || command.type === 'paragraph' || command.type === 'list') this.editText(doc, node, command);
    else if (command.type === 'text') {
      // A line that is taken out takes its animations with it.
      const before = idsIn(node);
      this.editText(doc, node, command);
      const after = idsIn(node);
      const gone = new Set([...before].filter((id) => !after.has(id)));
      if (gone.size) forget(page, gone);
    }
    else if (!top) throw fail('A box inside a group is moved and sized with its group.', '群組入面嘅框，要成個群組一齊移動同改大細。');
    else if (command.type === 'describe') {
      for (const k of elements(node)) if (k.tag === 'svg:desc') remove(node, k);
      if (command.text) {
        const made = el(`<svg:desc>${escapeText(command.text.slice(0, 2000))}</svg:desc>`), title = child(node, 'svg:title');
        // A frame holds its words about itself after what it shows, a shape before its text.
        node.kids.splice(title ? node.kids.indexOf(title) + 1 : node.tag === 'draw:frame' ? node.kids.length : 0, 0, made);
      }
    } else if (command.type === 'look') {
      if (node.tag === 'draw:g' || child(node, 'table:table')) throw fail('The colours of this cannot be changed here.', '呢樣嘢嘅顏色喺呢度改唔到。');
      const colour = (c: string) => { const v = hex(c); if (!v) throw fail('That is not a colour.', '呢個唔係顏色。'); return v; };
      const pres = attrOf(node, 'presentation:style-name') !== undefined, name = pres ? 'presentation:style-name' : 'draw:style-name';
      setAttr(node, name, derive(doc, pres ? 'presentation' : 'graphic', attrOf(node, name), 'graphic', {
        ...(command.fill === undefined ? {} : command.fill === null ? { 'draw:fill': 'none' } : { 'draw:fill': 'solid', 'draw:fill-color': colour(command.fill) }),
        ...(command.line === undefined ? {} : command.line === null ? { 'draw:stroke': 'none' } : { 'draw:stroke': 'solid', 'svg:stroke-color': colour(command.line.color), 'svg:stroke-width': cm(clamp(command.line.width, 0.25, 100, 1)) }),
      }));
    } else if (command.type === 'table') this.changeTable(doc, node, command.cell, command.change);
    else if (command.type === 'ungroup') {
      if (node.tag !== 'draw:g') throw fail('This is not a group.', '呢個唔係一組嘢。');
      const inner = elements(node).filter((e) => SHAPE_TAGS.has(e.tag));
      // The ids of the group go with it: an animation would aim at nothing, and connectors and the reading order let go.
      const gone = new Set([command.id, ...ownIds(node)]);
      if (animated(page, gone)) throw said.groupMoves();
      forget(page, gone);
      const z = attrOf(node, 'draw:z-index');
      // The parts stand where the group stood in the order, one on the other as before.
      if (z !== undefined) for (const e of inner) setAttr(e, 'draw:z-index', z);
      parent.kids.splice(parent.kids.indexOf(node), 1, ...inner);
      return { id: shapes.find((s) => s.node === inner[0])?.id };
    } else if (command.type === 'delete') {
      const inside = new Set<El>();
      const gather = (e: El) => { for (const k of elements(e)) { inside.add(k); gather(k); } };
      gather(node);
      const gone = idsIn(node, new Set([command.id, ...shapes.filter((s) => inside.has(s.node)).map((s) => s.id)]));
      remove(parent, node);
      forget(page, gone);
      this.release(node);
    } else if (command.type === 'order') this.order(page, node, command.to);
    else {
      const at = placeOf(node) ?? this.slide(command.slide).items.find((i) => i.id === command.id)!;
      const now: Place = { x: at.x, y: at.y, w: at.w, h: at.h, rot: at.rot, flipH: at.flipH, flipV: at.flipV };
      let next: Place;
      if (command.type === 'move') next = { ...now, x: command.x, y: command.y };
      else if (command.type === 'resize') next = { ...now, w: Math.max(0, length(command.w)), h: Math.max(0, length(command.h)) };
      else if (command.type === 'place' && (command.rot === undefined || command.rot === now.rot)) next = { ...now, x: command.x, y: command.y, w: Math.max(0, length(command.w)), h: Math.max(0, length(command.h)), flipH: command.flipH ?? now.flipH, flipV: command.flipV ?? now.flipV };
      else {
        if (['draw:g', 'draw:line', 'draw:connector', 'draw:measure'].includes(node.tag) || child(node, 'table:table')) throw fail('This cannot be turned.', '呢樣唔可以旋轉。');
        const turned = (angle: number) => ((clamp(angle, -36000, 36000) % 360) + 360) % 360;
        next = command.type === 'rotate' ? { ...now, rot: turned(command.angle) } : { ...now, x: command.x, y: command.y, w: Math.max(0, length(command.w)), h: Math.max(0, length(command.h)), rot: turned(command.rot!) };
      }
      this.reshape(doc, node, now, next, CONTENT);
    }
    return { id: command.id };
  }

  /** A shape in a new place, with what is in it. */
  private reshape(doc: Doc, node: El, now: Place, next: Place, from: string): void {
    let read: Styles | undefined;
    const table = (frame: El, sx: number, sy: number) => sizeTable(doc, frame, () => (read ??= new Styles(this.pkg, from)), sx, sy);
    if (node.tag === 'draw:g') regroup(node, now, next, table);
    else {
      table(node, now.w ? next.w / now.w : 1, now.h ? next.h / now.h : 1);
      setPlace(node, next);
    }
  }

  private resize(doc: Doc, width: number, height: number): void {
    const old = this.size(), sx = width / old.width, sy = height / old.height;
    const styles = this.pkg.edit(STYLES);
    declare(styles, 'style', 'fo', 'svg', 'draw');
    const masters = mastersOf(this.pkg), names = new Set(masters.map((m) => attrOf(m, 'style:page-layout-name')));
    const layouts = children(child(styles.root, 'office:automatic-styles'), 'style:page-layout').filter((l) => names.has(attrOf(l, 'style:name')));
    if (!layouts.length) throw fail('This presentation does not say how large its slides are, so that cannot be changed here.', '呢份簡報冇講投影片幾大，所以喺呢度改唔到。');
    for (const l of layouts) {
      let props = child(l, 'style:page-layout-properties');
      if (!props) l.kids.unshift((props = el('<style:page-layout-properties/>')));
      setAttr(props, 'fo:page-width', cm(width)); setAttr(props, 'fo:page-height', cm(height));
      setAttr(props, 'style:print-orientation', width >= height ? 'landscape' : 'portrait');
    }
    if (sx === 1 && sy === 1) return;
    for (const [list, of, from] of [[masters, styles, STYLES], [pagesOf(this.pkg), doc, CONTENT]] as const) for (const page of list) for (const e of elements(page)) {
      const at = SHAPE_TAGS.has(e.tag) ? placeOf(e) : undefined;
      if (at) this.reshape(of, e, at, { ...at, ...rescaled(at, sx, sy, !!child(e, 'draw:image') && !child(e, 'draw:object')) }, from);
    }
  }

  clip(slide: number, id: string): Clip {
    const page = this.page(slide), found = shapesOf(page).find((s) => s.id === id), at = this.slide(slide).items.find((i) => i.id === id);
    if (!found?.top || !at) throw said.whole();
    const node = copy(found.node), pictures: Clip['pictures'] = [];
    if (find(node, (e) => e.tag === 'draw:object' || e.tag === 'draw:object-ole' || e.tag === 'draw:plugin') || node.tag === 'draw:control') throw said.whole();
    const manifest = children(this.pkg.xml(MANIFEST)?.root, 'manifest:file-entry');
    const walk = (e: El) => {
      const href = attrOf(e, 'xlink:href')?.replace(/^\.\//, '');
      if (href && e.tag === 'draw:image' && this.pkg.has(href) && !pictures.some((p) => p.part === href)) pictures.push({ id: href, part: href, bytes: this.pkg.bytes(href)!, type: attrOf(manifest.find((m) => attrOf(m, 'manifest:full-path') === href), 'manifest:media-type') });
      for (const k of elements(e)) walk(k);
    };
    walk(node);
    return { owner: this.pkg, node, at: { x: at.x, y: at.y, w: at.w, h: at.h }, pictures };
  }
  private paste(slide: number, clip: Clip, dx: number, dy: number): string {
    if (clip.owner !== this.pkg) throw said.elsewhere();
    const page = this.page(slide), doc = this.pkg.xml(CONTENT)!, node = copy(clip.node as El);
    for (const p of clip.pictures) {
      if (this.pkg.has(p.part)) continue;
      this.pkg.put(p.part, p.bytes);
      if (this.pkg.has(MANIFEST)) this.pkg.edit(MANIFEST).root.kids.push(el(`<manifest:file-entry manifest:full-path="${escapeAttr(p.part)}" manifest:media-type="${escapeAttr(p.type ?? sniff(p.bytes)?.type ?? '')}"/>`));
    }
    const fresh = this.freshIds();
    rename(node, fresh, undefined, '');
    const name = (e: El) => { if (SHAPE_TAGS.has(e.tag) && !ownId(e)) setAttr(e, 'draw:id', fresh()); for (const k of elements(e)) name(k); };
    name(node);
    // It goes on top, whatever number it had in the order of its old slide.
    setAttr(node, 'draw:z-index', undefined);
    const at = placeOf(node) ?? { ...clip.at, rot: 0 };
    this.reshape(doc, node, at, { ...at, x: clip.at.x + length(dx), y: clip.at.y + length(dy) }, CONTENT);
    this.onTop(page, node);
    return ownId(node)!;
  }
  private onTop(page: El, node: El): void {
    const shapes = elements(page).filter((e) => SHAPE_TAGS.has(e.tag)), notes = child(page, 'presentation:notes');
    const last = shapes[shapes.length - 1];
    page.kids.splice(last ? page.kids.indexOf(last) + 1 : notes ? page.kids.indexOf(notes) : page.kids.length, 0, node);
    if (shapes.some((s) => attrOf(s, 'draw:z-index') !== undefined)) this.order(page, node, 'front');
  }

  private together(page: El, ids: string[], shapes: ReturnType<typeof shapesOf>): string {
    const found = [...new Set(ids)].map((id) => shapes.find((s) => s.id === id && s.top));
    if (found.length < 2 || found.some((f) => !f)) throw fail('Choose two or more things first.', '先揀兩樣或者以上。');
    if (found.some((f) => attrOf(f!.node, 'presentation:class') !== undefined)) throw said.places();
    // The order in the file becomes the order on the slide, so the group can stand where its top part stood.
    const top = elements(page).filter((e) => SHAPE_TAGS.has(e.tag)), z = (e: El) => number(attrOf(e, 'draw:z-index'));
    const last = [...top].sort((a, b) => z(a) - z(b)).pop()!;
    this.order(page, last, 'front');
    const id = this.freshIds()(), made = el(`<draw:g draw:id="${id}"></draw:g>`);
    const nodes = new Set<XNode>(found.map((f) => f!.node)), inside = page.kids.filter((k) => nodes.has(k)), end = inside[inside.length - 1];
    page.kids = page.kids.flatMap((k) => (k === end ? [made] : nodes.has(k) ? [] : [k]));
    for (const k of inside) made.kids.push(k);
    return id;
  }

  private changeTable(doc: Doc, frame: El, [r, c]: [number, number], change: TableChange): void {
    const table = child(frame, 'table:table'), rows = all(table, 'table:table-row');
    const cells = (row: El) => elements(row).filter((e) => e.tag === 'table:table-cell' || e.tag === 'table:covered-table-cell');
    if (!table || !rows[r] || !cells(rows[r])[c]) throw fail('There is no such cell.', '冇呢個儲存格。');
    const holds = (parent: El, e: El): El | undefined => { if (parent.kids.includes(e)) return parent; for (const k of elements(parent)) { const inner = holds(k, e); if (inner) return inner; } return undefined; };
    // One entry for many columns is written out, so that each can be changed.
    for (const e of all(table, 'table:table-column')) {
      const n = clamp(number(attrOf(e, 'table:number-columns-repeated'), 1), 1, 200, 1), holder = holds(table, e)!;
      setAttr(e, 'table:number-columns-repeated', undefined);
      if (n > 1) holder.kids.splice(holder.kids.indexOf(e), 1, ...Array.from({ length: n }, () => copy(e)));
    }
    const cols = all(table, 'table:table-column');
    if (rows.some((row) => attrOf(row, 'table:number-rows-repeated') !== undefined || cells(row).length !== cols.length || cells(row).some((t) => t.tag === 'table:covered-table-cell' || ['table:number-columns-spanned', 'table:number-rows-spanned', 'table:number-columns-repeated'].some((a) => number(attrOf(t, a), 1) !== 1)))) throw said.joined();
    const styles = new Styles(this.pkg, CONTENT), at = placeOf(frame);
    const wide = (e: El) => points(styles.props('table-column', attrOf(e, 'table:style-name'), 'table-column')['style:column-width']);
    const high = (e: El) => points(styles.props('table-row', attrOf(e, 'table:style-name'), 'table-row')['style:row-height']);
    const empty = (e: El): El => { const made = copy(e); for (const t of made.tag === 'table:table-row' ? cells(made) : [made]) setLines(t, ''); for (const id of ['xml:id', 'text:id']) { const strip = (x: El) => { setAttr(x, id, undefined); for (const k of elements(x)) strip(k); }; strip(made); } return made; };
    const row = holds(table, rows[r])!;
    if (change === 'rowBelow' || change === 'removeRow') {
      if (change === 'removeRow' && rows.length < 2) throw said.lastOne();
      const h = high(rows[r]) || (at ? at.h / rows.length : 0);
      if (change === 'rowBelow') row.kids.splice(row.kids.indexOf(rows[r]) + 1, 0, empty(rows[r])); else remove(row, rows[r]);
      if (at) setPlace(frame, { ...at, h: Math.max(1, at.h + (change === 'rowBelow' ? h : -h)) });
      return;
    }
    if (change === 'removeColumn' && cols.length < 2) throw said.lastOne();
    const was = cols.reduce((n, e) => n + wide(e), 0), holder = holds(table, cols[c])!;
    if (change === 'columnRight') {
      holder.kids.splice(holder.kids.indexOf(cols[c]) + 1, 0, copy(cols[c]));
      for (const e of rows) { const cell = cells(e)[c]; e.kids.splice(e.kids.indexOf(cell) + 1, 0, empty(cell)); }
    } else { remove(holder, cols[c]); for (const e of rows) remove(e, cells(e)[c]); }
    // The table stays as wide as it was.
    const left = all(table, 'table:table-column'), total = left.reduce((n, e) => n + wide(e), 0);
    if (total) for (const e of left) setAttr(e, 'table:style-name', derive(doc, 'table-column', attrOf(e, 'table:style-name'), 'table-column', { 'style:column-width': cm(wide(e) * was / total) }));
  }

  private editText(doc: Doc, node: El, command: Extract<Command, { type: 'text' | 'format' | 'paragraph' | 'list' }>): void {
    let holder: El | undefined;
    if (command.cell) {
      const row = all(child(node, 'table:table'), 'table:table-row')[command.cell[0]];
      holder = elements(row).filter((c) => c.tag === 'table:table-cell' || c.tag === 'table:covered-table-cell')[command.cell[1]];
      if (!holder) throw fail('There is no such cell.', '冇呢個儲存格。');
    } else {
      if (node.tag === 'draw:g' || node.tag === 'draw:frame' && !child(node, 'draw:text-box')) throw fail('This box holds no text.', '呢個框冇得放文字。');
      holder = textHolder(node)!;
    }
    if (command.type === 'text') {
      // A placeholder that has words is no longer an empty place.
      setAttr(node, 'presentation:placeholder', undefined);
      setLines(holder, command.text, command.edit);
      return;
    }
    const lines = linesOf(holder);
    const paras = lines.map((l) => unitsOf(l.p));
    if (command.type === 'list' || command.type === 'paragraph' && command.level !== undefined) {
      const chosen = new Set(touched(paras, command.range)), styles = new Styles(this.pkg, CONTENT);
      const sign = (l: Line): ListKind => (!l.depth ? 'none' : styles.level(l.list, l.depth)?.tag === 'text:list-level-style-number' ? 'numbers' : 'bullets');
      const level = command.type === 'paragraph' ? Math.round(clamp(command.level!, 0, 8)) + 1 : 0;
      if (level && [...chosen].some((i) => !lines[i].depth)) throw fail('Only a line of a list can move in or out in an OpenDocument presentation.', 'OpenDocument 簡報入面，淨係清單嘅行先可以入或者出一級。');
      relist(holder, lines.map((l, i) => {
        if (!chosen.has(i)) return { p: l.p, depth: l.depth, style: l.list };
        if (level) return { p: l.p, depth: level, style: l.list };
        const list = (command as { list: ListKind }).list;
        return list === 'none' ? { p: l.p, depth: 0 } : sign(l) === list ? { p: l.p, depth: l.depth, style: l.list } : { p: l.p, depth: Math.max(1, l.depth), style: listStyle(doc, list), as: true };
      }));
      if (command.type === 'list' || !command.align) return;
    }
    if (command.type === 'paragraph') {
      if (!command.align) return;
      const align = { left: 'start', center: 'center', right: 'end', justify: 'justify' }[command.align];
      for (const i of touched(paras, command.range)) setAttr(lines[i].p, 'text:style-name', derive(doc, 'paragraph', attrOf(lines[i].p, 'text:style-name'), 'paragraph', { 'fo:text-align': align }));
      return;
    }
    const change = textChange(command.format);
    // The new look goes in a span inside what is there, which keeps everything it had; one of our
    // own from before is taken over instead, so spans do not pile up. Made once for each element
    // it goes under, however much text that holds.
    const made = new Map<El | undefined, El>();
    restyle<El, From>(paras, command.range, (from) => {
      const last = from.wrap[from.wrap.length - 1];
      const inner = last?.tag === 'text:span' ? attrOf(last, 'text:style-name') : undefined;
      // A file that nests very deeply gets no deeper.
      const over = last?.tag === 'text:span' && (/^ms\d+$/.test(inner ?? '') || from.wrap.length > 60);
      let span = made.get(last);
      if (!span) {
        span = over ? { ...last, attrs: last.attrs.map((a) => ({ ...a })), kids: [], open: null } : el('<text:span></text:span>');
        setAttr(span, 'text:style-name', derive(doc, 'text', over ? inner : undefined, 'text', change));
        made.set(last, span);
      }
      return { ...from, wrap: [...(over ? from.wrap.slice(0, -1) : from.wrap), span] };
    }, (from) => !!from.field);
    const read = reader();
    const written = new Map<XNode, El>();
    paras.forEach((p, i) => {
      if (p.units.some((u) => u.ch)) written.set(lines[i].p, writeParagraph(p, read));
      else if (!command.range) setAttr(lines[i].p, 'text:style-name', derive(doc, 'paragraph', attrOf(lines[i].p, 'text:style-name'), 'text', change));
    });
    for (const parent of new Set(lines.map((l) => l.parent))) parent.kids = parent.kids.map((k) => written.get(k) ?? k);
  }

  private order(page: El, node: El, to: 'front' | 'back' | 'forward' | 'backward'): void {
    const z = (e: El) => number(attrOf(e, 'draw:z-index'));
    const shapes = elements(page).filter((e) => SHAPE_TAGS.has(e.tag));
    const sorted = [...shapes].sort((a, b) => z(a) - z(b));
    const i = sorted.indexOf(node);
    const j = to === 'front' ? sorted.length - 1 : to === 'back' ? 0 : clamp(i + (to === 'forward' ? 1 : -1), 0, sorted.length - 1);
    sorted.splice(i, 1);
    sorted.splice(j, 0, node);
    // From now on the order in the file is the order on the slide.
    let n = 0;
    page.kids = page.kids.map((k) => (isEl(k) && SHAPE_TAGS.has(k.tag) ? sorted[n++] : k));
    for (const s of sorted) setAttr(s, 'draw:z-index', undefined);
  }

  /** Pictures and objects that only the removed part showed leave the file as well. */
  private release(node: El): void {
    const hrefs = (e: El | undefined, out = new Set<string>()): Set<string> => { const h = attrOf(e, 'xlink:href'); if (h) out.add(h.replace(/^\.\//, '').replace(/\/$/, '')); for (const k of elements(e)) hrefs(k, out); return out; };
    const used = hrefs(this.pkg.xml(STYLES)?.root, hrefs(this.pkg.xml(CONTENT)!.root));
    const dropped = new Set([...hrefs(node)].filter((h) => !used.has(h) && /^(Pictures\/|Object[^/]*$|ObjectReplacements\/|Media\/)/.test(h)));
    if (!dropped.size) return;
    /** Whether a path is one of these, or is inside one of these folders. */
    const gone = (path: string) => {
      if (dropped.has(path)) return true;
      for (let at = path.indexOf('/'); at >= 0 && at < 512; at = path.indexOf('/', at + 1)) if (dropped.has(path.slice(0, at))) return true;
      return false;
    };
    const names = this.pkg.names().filter(gone);
    for (const n of names) this.pkg.delete(n);
    if (names.length) this.unlist(gone);
  }
  private unlist(gone: (path: string) => boolean): void {
    if (!this.pkg.has(MANIFEST)) return;
    const root = this.pkg.edit(MANIFEST).root;
    root.kids = root.kids.filter((e) => !isEl(e) || !gone(attrOf(e, 'manifest:full-path') ?? ''));
  }
  private media(bytes: Uint8Array): string {
    const kind = sniff(bytes);
    if (!kind) throw fail('Only PNG, JPEG, GIF, BMP and WebP pictures can be added.', '只可以加 PNG、JPEG、GIF、BMP 同 WebP 圖片。');
    if (bytes.length > LIMITS.picture) throw fail('This picture is too large.', '呢張圖片太大。');
    const taken = new Set(this.pkg.names().map((x) => /^Pictures\/ms(\d+)\./.exec(x)?.[1]));
    let n = 1;
    while (taken.has(String(n))) n++;
    const name = `Pictures/ms${n}.${kind.ext}`;
    this.pkg.put(name, bytes);
    if (this.pkg.has(MANIFEST)) this.pkg.edit(MANIFEST).root.kids.push(el(`<manifest:file-entry manifest:full-path="${name}" manifest:media-type="${kind.type}"/>`));
    return name;
  }

  /** Ids nothing in the file has, one after another. The file is read once for all of them. */
  private freshIds(): () => string {
    const taken = idsIn(this.pkg.xml(CONTENT)!.root);
    let n = 0;
    return () => {
      do n++; while (taken.has(`msnew${n}`));
      return `msnew${n}`;
    };
  }
  private add(command: Extract<Command, { type: 'addText' | 'addShape' | 'addPicture' | 'addTable' }>): string {
    const page = this.page(command.slide);
    const doc = this.pkg.xml(CONTENT)!;
    const id = this.freshIds()();
    const b = command.box;
    const at = `svg:x="${cm(b.x)}" svg:y="${cm(b.y)}" svg:width="${cm(Math.max(0, b.w))}" svg:height="${cm(Math.max(0, b.h))}"`;
    let node: El;
    if (command.type === 'addTable') {
      const rows = Math.round(clamp(command.rows, 1, 100, 2)), cols = Math.round(clamp(command.cols, 1, 50, 2));
      const column = derive(doc, 'table-column', undefined, 'table-column', { 'style:column-width': cm(b.w / cols) }), row = derive(doc, 'table-row', undefined, 'table-row', { 'style:row-height': cm(b.h / rows) });
      const look = (fill: string) => derive(doc, 'table-cell', derive(doc, 'table-cell', undefined, 'graphic', { 'draw:fill': 'solid', 'draw:fill-color': fill }), 'paragraph', { 'fo:border': '0.75pt solid #9aa5b8' });
      const cells = (fill: string) => `<table:table-cell table:style-name="${look(fill)}"><text:p/></table:table-cell>`.repeat(cols);
      node = el(`<draw:frame draw:id="${id}" ${at}><table:table>${`<table:table-column table:style-name="${column}"/>`.repeat(cols)}${Array.from({ length: rows }, (_, i) => `<table:table-row table:style-name="${row}">${cells(i ? '#f4f7fe' : '#d6e2fb')}</table:table-row>`).join('')}</table:table></draw:frame>`);
    } else if (command.type === 'addPicture') {
      const style = derive(doc, 'graphic', undefined, 'graphic', { 'draw:fill': 'none', 'draw:stroke': 'none' });
      const name = this.media(command.bytes);
      node = el(`<draw:frame draw:id="${id}" draw:name="${escapeAttr(command.name ?? `Picture ${id}`)}" draw:style-name="${style}" ${at}><draw:image xlink:href="${name}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame>`);
    } else if (command.type === 'addText') {
      const style = derive(doc, 'graphic', undefined, 'graphic', { 'draw:fill': 'none', 'draw:stroke': 'none' });
      node = el(`<draw:frame draw:id="${id}" draw:style-name="${style}" ${at}><draw:text-box><text:p/></draw:text-box></draw:frame>`);
      setLines(child(node, 'draw:text-box')!, command.text);
    } else {
      if (!SHAPES.includes(command.shape as ShapeName)) throw fail('That shape is not known.', '唔識呢款圖形。');
      const fill = hex(command.fill) ?? (command.shape === 'line' ? '#000000' : '#4472c4');
      const style = derive(doc, 'graphic', undefined, 'graphic', command.shape === 'line' ? { 'draw:stroke': 'solid', 'svg:stroke-color': fill, 'svg:stroke-width': '0.053cm' } : { 'draw:fill': 'solid', 'draw:fill-color': fill, 'draw:stroke': 'none' });
      const head = `draw:id="${id}" draw:style-name="${style}"`;
      const custom = PATHS[command.shape];
      node = el(command.shape === 'line' ? `<draw:line ${head} svg:x1="${cm(b.x)}" svg:y1="${cm(b.y)}" svg:x2="${cm(b.x + b.w)}" svg:y2="${cm(b.y + b.h)}"/>`
        : custom ? `<draw:custom-shape ${head} ${at}><draw:enhanced-geometry svg:viewBox="0 0 21600 21600" draw:type="${custom[0]}" draw:enhanced-path="${custom[1]}"/></draw:custom-shape>`
          : `<draw:${command.shape} ${head} ${at}/>`);
    }
    this.onTop(page, node);
    return id;
  }

  /* Slides */

  private freshName(): string {
    const taken = new Set(pagesOf(this.pkg).map((p) => attrOf(p, 'draw:name')));
    let n = 1;
    while (taken.has(`page${n}`)) n++;
    return `page${n}`;
  }
  private insert(page: El, at: number): number {
    const holder = child(child(this.pkg.xml(CONTENT)!.root, 'office:body'), 'office:presentation')!;
    const pages = children(holder, 'draw:page');
    if (pages.length >= LIMITS.slides) throw fail('This deck has too many slides.', '呢份簡報嘅投影片太多。');
    const index = Math.round(clamp(at, 0, pages.length, pages.length));
    const next = index < pages.length ? holder.kids.indexOf(pages[index]) : pages.length ? holder.kids.indexOf(pages[pages.length - 1]) + 1 : 0;
    holder.kids.splice(next, 0, page);
    return index;
  }
  private addSlide(at: number, layout?: string): number {
    const pages = pagesOf(this.pkg);
    const near = pages[clamp(at - 1, 0, pages.length - 1)];
    const master = layout ? mastersOf(this.pkg).find((m) => attrOf(m, 'style:name') === layout) : (near && masterOf(this.pkg, near)) ?? mastersOf(this.pkg)[0];
    if (!master) throw fail('There is no such layout.', '冇呢個版面配置。');
    const name = attrOf(master, 'style:name') ?? '';
    const styles = new Styles(this.pkg, STYLES);
    const fresh = this.freshIds();
    const named = new Map<string, string>();
    const look = (cls: string) => {
      let out = named.get(cls);
      if (out === undefined) {
        const style = `${name}-${cls === 'outline' ? 'outline1' : cls}`;
        named.set(cls, (out = styles.find('presentation', style) ? ` presentation:style-name="${escapeAttr(style)}"` : ''));
      }
      return out;
    };
    const spend = budget();
    const under = escapeAttr(name);
    spend(under.length);
    const frames = elements(master).filter((e) => e.tag === 'draw:frame' && ['title', 'outline', 'subtitle'].includes(attrOf(e, 'presentation:class') ?? '') && placeOf(e)).map((e) => {
      const cls = attrOf(e, 'presentation:class')!;
      const place = placeOf(e)!;
      const id = fresh(), style = look(cls);
      spend(style.length);
      return `<draw:frame draw:id="${id}" presentation:class="${cls}" presentation:placeholder="true"${style} svg:x="${cm(place.x)}" svg:y="${cm(place.y)}" svg:width="${cm(place.w)}" svg:height="${cm(place.h)}"><draw:text-box/></draw:frame>`;
    }).join('');
    return this.insert(el(`<draw:page draw:name="${this.freshName()}" draw:master-page-name="${under}">${frames}</draw:page>`), at);
  }
  private copySlide(index: number): number {
    const page = copy(this.page(index));
    const from = attrOf(page, 'draw:name');
    const name = this.freshName();
    setAttr(page, 'draw:name', name);
    // Everything with an id gets a new one, and whatever in the copy pointed at the old ones follows.
    const fresh = this.freshIds();
    rename(page, fresh, from, name);
    for (const s of shapesOf(page)) if (!ownId(s.node)) setAttr(s.node, 'draw:id', fresh());
    return this.insert(page, index + 1);
  }
  private moveSlide(index: number, to: number): number {
    const page = this.page(index);
    const holder = child(child(this.pkg.xml(CONTENT)!.root, 'office:body'), 'office:presentation')!;
    remove(holder, page);
    return this.insert(page, Number.isFinite(to) ? to : index);
  }
  private deleteSlide(index: number): void {
    const page = this.page(index);
    const holder = child(child(this.pkg.xml(CONTENT)!.root, 'office:body'), 'office:presentation')!;
    remove(holder, page);
    const name = attrOf(page, 'draw:name');
    if (name !== undefined && !children(holder, 'draw:page').some((p) => attrOf(p, 'draw:name') === name)) unlink(holder, name);
    this.release(page);
  }

  private setNotes(index: number, text: string, edit?: Edit): void {
    const page = this.page(index);
    let frame = notesFrame(page);
    if (!frame) {
      if (!text) return;
      let notes = child(page, 'presentation:notes');
      if (!notes) { notes = el('<presentation:notes></presentation:notes>'); page.kids.push(notes); }
      frame = el(`<draw:frame presentation:class="notes" svg:x="2cm" svg:y="14cm" svg:width="17cm" svg:height="12cm"><draw:text-box/></draw:frame>`);
      notes.kids.push(frame);
    }
    let box = child(frame, 'draw:text-box');
    if (!box) { box = el('<draw:text-box></draw:text-box>'); frame.kids.push(box); }
    setAttr(frame, 'presentation:placeholder', undefined);
    setLines(box, text, edit);
  }

  private background(index: number, colour?: string, picture?: Uint8Array): void {
    const page = this.page(index);
    const doc = this.pkg.xml(CONTENT)!;
    const solid = hex(colour);
    if (colour !== undefined && !solid) throw fail('That is not a colour.', '呢個唔係顏色。');
    let fillImage: string | undefined;
    if (picture) {
      const href = this.media(picture);
      const styles = this.pkg.edit(STYLES);
      declare(styles, 'draw', 'xlink');
      const holder = child(styles.root, 'office:styles');
      if (!holder) throw fail('This presentation has no place for a background picture.', '呢份簡報冇地方放背景圖片。');
      const taken = new Set(children(holder, 'draw:fill-image').map((e) => attrOf(e, 'draw:name')));
      let n = 1;
      while (taken.has(`msfill${n}`)) n++;
      fillImage = `msfill${n}`;
      holder.kids.push(el(`<draw:fill-image draw:name="${fillImage}" xlink:href="${href}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>`));
    }
    setAttr(page, 'draw:style-name', derive(doc, 'drawing-page', attrOf(page, 'draw:style-name'), 'drawing-page', {
      'draw:fill': picture ? 'bitmap' : solid ? 'solid' : undefined, 'draw:fill-color': solid, 'draw:fill-image-name': fillImage, 'style:repeat': picture ? 'stretch' : undefined,
    }));
  }
}
