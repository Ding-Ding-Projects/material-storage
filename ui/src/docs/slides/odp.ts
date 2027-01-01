// Changing an .odp. All slides live in content.xml; the writer in xml.ts keeps the text of every
// element nobody touched, so only the edited slide reads differently afterwards.
import { Package, LIMITS, sniff, tooMuchText, budget } from './package';
import { Doc, El, XNode, all, attrOf, child, children, copy, declare, el, elements, escapeAttr, escapeText, find, isEl, remove, setAttr, textOf, weigh, weighTag } from './xml';
import { Command, Format, Result, ShapeName, SHAPES, TextFormat, ParaUnits, clamp, fail, group, hex, length, number, restyle, retext, touched, unchanged } from './model';
import { CONTENT, STYLES, SHAPE_TAGS, From, NO_FROM, Line, Place, Styles, linesOf, masterOf, mastersOf, notesFrame, ownId, pageSize, pagesOf, placeOf, readSlide, shapesOf, textHolder, unitsOf, pageText, masterText, points } from './odp-read';
import { forget, handOn, idsIn, rename, unshared } from './odp-ids';

const cm = (pt: number) => `${Math.round(length(pt) * 25400 / 72) / 10000}cm`;
const MANIFEST = 'META-INF/manifest.xml';

/* Text */

/** Spaces, tabs and breaks the way OpenDocument writes them. */
function encode(text: string, first: boolean): string {
  return text.split(/(\t|\v| {2,}|^ )/).map((part, i) => {
    if (!part) return '';
    if (part === '\t') return '<text:tab/>';
    if (part === '\v') return '<text:line-break/>';
    if (/^ +$/.test(part)) {
      // One space may stay a space, unless it would open the paragraph.
      if (first && i <= 1) return `<text:s text:c="${part.length}"/>`;
      return part.length === 1 ? ' ' : ` <text:s text:c="${part.length - 1}"/>`;
    }
    return escapeText(part);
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
  // Whether a space written next would be read as nothing.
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
function setLines(holder: El, text: string): void {
  if (text.length > LIMITS.boxText) throw tooMuchText();
  let lines: Line[] = linesOf(holder);
  if (!lines.length) {
    const p = el('<text:p></text:p>');
    holder.kids.push(p);
    lines = [{ p, parent: holder, depth: 0 }];
  }
  const made = retext<El, From>(lines.map((l) => unitsOf(l.p)), text.replace(/\u2028/g, '\v'), NO_FROM);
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
    declare(doc, 'draw', 'svg', 'text', 'presentation', 'style', 'fo', 'xlink', 'office');
    switch (command.type) {
      case 'addSlide': return { slide: this.addSlide(command.at, command.layout) };
      case 'copySlide': return { slide: this.copySlide(command.slide) };
      case 'moveSlide': return { slide: this.moveSlide(command.slide, command.to) };
      case 'deleteSlide': this.deleteSlide(command.slide); return {};
      case 'notes': this.setNotes(command.slide, command.text); return {};
      case 'background': this.background(command.slide, command.color, command.picture); return {};
      case 'addText': case 'addShape': case 'addPicture': return { id: this.add(command) };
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
    const found = shapes.find((s) => s.id === command.id);
    if (!found) throw fail('That box is not on the slide.', '呢張投影片冇嗰個框。');
    const { node, parent, top } = found;
    if (command.type === 'format' || command.type === 'paragraph') this.editText(doc, node, command);
    else if (command.type === 'text') {
      // A line that is taken out takes its animations with it.
      const before = idsIn(node);
      this.editText(doc, node, command);
      const after = idsIn(node);
      const gone = new Set([...before].filter((id) => !after.has(id)));
      if (gone.size) forget(page, gone);
    }
    else if (!top) throw fail('A box inside a group is moved and sized with its group.', '群組入面嘅框，要成個群組一齊移動同改大細。');
    else if (command.type === 'delete') {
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
      else {
        if (['draw:g', 'draw:line', 'draw:connector', 'draw:measure'].includes(node.tag) || child(node, 'table:table')) throw fail('This cannot be turned.', '呢樣唔可以旋轉。');
        next = { ...now, rot: ((clamp(command.angle, -36000, 36000) % 360) + 360) % 360 };
      }
      let read: Styles | undefined;
      const table = (frame: El, sx: number, sy: number) => sizeTable(doc, frame, () => (read ??= new Styles(this.pkg, CONTENT)), sx, sy);
      if (node.tag === 'draw:g') regroup(node, now, next, table);
      else {
        table(node, now.w ? next.w / now.w : 1, now.h ? next.h / now.h : 1);
        setPlace(node, next);
      }
    }
    return { id: command.id };
  }

  private editText(doc: Doc, node: El, command: Extract<Command, { type: 'text' | 'format' | 'paragraph' }>): void {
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
      setLines(holder, command.text);
      return;
    }
    const lines = linesOf(holder);
    const paras = lines.map((l) => unitsOf(l.p));
    if (command.type === 'paragraph') {
      if (command.level !== undefined) throw fail('Changing the level of a line is not possible in an OpenDocument presentation yet.', 'OpenDocument 簡報暫時改唔到行嘅層級。');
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
  private add(command: Extract<Command, { type: 'addText' | 'addShape' | 'addPicture' }>): string {
    const page = this.page(command.slide);
    const doc = this.pkg.xml(CONTENT)!;
    const id = this.freshIds()();
    const b = command.box;
    const at = `svg:x="${cm(b.x)}" svg:y="${cm(b.y)}" svg:width="${cm(Math.max(0, b.w))}" svg:height="${cm(Math.max(0, b.h))}"`;
    let node: El;
    if (command.type === 'addPicture') {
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
    const notes = child(page, 'presentation:notes');
    const last = elements(page).filter((e) => SHAPE_TAGS.has(e.tag)).pop();
    page.kids.splice(last ? page.kids.indexOf(last) + 1 : notes ? page.kids.indexOf(notes) : page.kids.length, 0, node);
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

  private setNotes(index: number, text: string): void {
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
    setLines(box, text);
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
