// Saving xlsx keeps most of the package as it was. What in it points at cells (rules, links,
// comments, drawing anchors, charts, pivot sources) is moved here to follow rows and columns that
// were put in or taken out, and sheets that were renamed or deleted.
import { MAX_COLS, MAX_ROWS, Range, Sheet, Workbook, parseRange, rangeName } from '../model';
import { XNode, Splice, escapeXml, find, kid, kids, parseXml, retag, splice, textOf } from '../xml';
import { Ref, mapRefs, shiftRef, shiftSpan, translate } from '../formula/tokens';
import { Entries, part, relations, utf8 } from './package';
import { CELLS } from './common';
import type { XlsxMeta } from './xlsx-read';

type Shifts = Sheet['shifts'];
/** A formula as written in the file, on the sheet the file called `here`, as it should now read. */
type Rewrite = (formula: string, here: string) => string;

/** An area after the shifts, and how far its first cell's content sits from where the area began. */
function moveArea(area: Range, shifts: Shifts): { area: Range; dr: number; dc: number } | null {
  let { r1, c1, r2, c2 } = area;
  const skipped = { r: 0, c: 0 };
  // Where the first surviving cell is now, to count the rows or columns deleted from the start.
  for (const { axis, at, n } of shifts) {
    const from = axis === 'r' ? r1 : c1;
    const span = shiftSpan(from, axis === 'r' ? r2 : c2, at, n);
    if (!span || span[0] >= (axis === 'r' ? MAX_ROWS : MAX_COLS)) return null;
    const end = Math.min(span[1], (axis === 'r' ? MAX_ROWS : MAX_COLS) - 1);
    if (n < 0 && from >= at && from < at - n) skipped[axis] += at - n - from;
    if (axis === 'r') [r1, r2] = [span[0], end]; else [c1, c2] = [span[0], end];
  }
  return { area: { r1, c1, r2, c2 }, dr: skipped.r, dc: skipped.c };
}

/** A list of areas ("A1:B2 D4") after the shifts, with the offset of the first one left. */
function moveList(refs: string, shifts: Shifts): { text: string; dr: number; dc: number } {
  const out: string[] = [];
  let first: Range | null = null, dr = 0, dc = 0;
  for (const one of refs.split(/\s+/).filter(Boolean)) {
    const area = parseRange(one);
    // What is not a cell or an area (a whole column, say) is left as it is written.
    if (!area) { out.push(one); continue; }
    first ??= area;
    const moved = moveArea(area, shifts);
    if (!moved) continue;
    if (!out.length) { dr = area.r1 - first.r1 + moved.dr; dc = area.c1 - first.c1 + moved.dc; }
    out.push(rangeName(moved.area));
  }
  const text = out.join(' ');
  return { text: text === refs.trim() ? refs : text, dr, dc };
}

/** New words inside an element that holds only text. */
function words(edits: Splice[], node: XNode, next: string) {
  if (next !== textOf(node) && node.close !== node.end) edits.push([node.inner, node.close, escapeXml(next)]);
}
const leaf = (node: XNode) => node.kids.every((k) => typeof k === 'string');

/** Rules with relative formulas: they are read from the first cell of the area they apply to. */
function rule(edits: Splice[], node: XNode, shifts: Shifts, here: string, rewrite: Rewrite): boolean {
  const sqref = kid(node, 'sqref');
  const before = node.attrs.sqref ?? textOf(sqref);
  const moved = moveList(before, shifts);
  if (before.trim() && !moved.text) return false;
  if (node.attrs.sqref !== undefined && moved.text !== node.attrs.sqref) edits.push([node.start, node.inner, retag(node, { sqref: moved.text }, node.close === node.end)]);
  if (sqref) words(edits, sqref, moved.text);
  const formula = (text: string) => rewrite(moved.dr || moved.dc ? translate(text, moved.dr, moved.dc) : text, here);
  const walk = (n: XNode) => {
    for (const k of kids(n)) {
      if (['formula', 'formula1', 'formula2', 'f'].includes(k.local) && leaf(k)) words(edits, k, formula(textOf(k)));
      else if (k.local === 'cfvo' && k.attrs.val !== undefined) {
        const val = formula(k.attrs.val);
        if (val !== k.attrs.val) edits.push([k.start, k.inner, retag(k, { val }, k.close === k.end)]);
      } else walk(k);
    }
  };
  walk(node);
  return true;
}

/** Sheet XML outside the cells. Returns whether anything of `node` is left. */
function sheetNode(edits: Splice[], node: XNode, shifts: Shifts, here: string, rewrite: Rewrite): boolean {
  const drop = () => { edits.push([node.start, node.end, '']); return false; };
  switch (node.local) {
    case 'sheetData': case 'cols': case 'sheetViews': case 'autoFilter': case 'mergeCells': case 'dimension':
      return true;
    case 'conditionalFormatting': case 'dataValidation':
      return rule(edits, node, shifts, here, rewrite) || drop();
    case 'hyperlink': case 'protectedRange': case 'ignoredError': case 'sortState': case 'sortCondition': {
      const name = node.attrs.ref !== undefined ? 'ref' : 'sqref';
      const change: Record<string, string> = {};
      if (node.attrs[name] !== undefined) {
        const next = moveList(node.attrs[name], shifts).text;
        if (!next) return drop();
        if (next !== node.attrs[name]) change[name] = next;
      }
      if (node.attrs.location !== undefined) {
        const next = rewrite(node.attrs.location, here);
        if (next !== node.attrs.location) change.location = next;
      }
      const inner: Splice[] = [];
      for (const k of kids(node)) sheetNode(inner, k, shifts, here, rewrite);
      if (Object.keys(change).length) edits.push([node.start, node.inner, retag(node, change, node.close === node.end)]);
      edits.push(...inner);
      return true;
    }
    case 'brk': {
      // A break between columns runs down every row.
      const axis = Number(node.attrs.max) === MAX_ROWS - 1 ? 'c' : 'r';
      let id = Number(node.attrs.id);
      for (const s of shifts) if (s.axis === axis && id >= s.at) id = s.n > 0 ? id + s.n : Math.max(s.at, id + s.n);
      if (id !== Number(node.attrs.id)) edits.push([node.start, node.inner, retag(node, { id: String(id) }, node.close === node.end)]);
      return true;
    }
    case 'f':
      if (leaf(node)) words(edits, node, rewrite(textOf(node), here));
      return true;
    case 'sqref': {
      const next = moveList(textOf(node), shifts).text;
      words(edits, node, next);
      return true;
    }
  }
  const children = kids(node);
  if (!children.length) return true;
  const inner: Splice[] = [];
  let left = 0;
  for (const k of children) if (sheetNode(inner, k, shifts, here, rewrite)) left++;
  // A group with nothing left in it is not allowed, so it goes whole.
  if (!left) return drop();
  if (left !== children.length && node.attrs.count !== undefined) edits.push([node.start, node.inner, retag(node, { count: String(left) })]);
  edits.push(...inner);
  return true;
}

function change(files: Entries, name: string, edit: (root: XNode, edits: Splice[]) => void) {
  const doc = part(files, name, CELLS);
  const root = doc && kids(doc.root)[0];
  if (!doc || !root) return;
  const edits: Splice[] = [];
  edit(root, edits);
  if (edits.length) files[name] = utf8(splice(doc.text, edits));
}

/** Drawing anchors: cell corners counted from 0. */
function anchors(edits: Splice[], root: XNode, shifts: Shifts) {
  const walk = (node: XNode) => {
    if (node.local === 'sheetData' || node.attrs.editAs === 'absolute') return;
    if (node.local !== 'from' && node.local !== 'to') { kids(node).forEach(walk); return; }
    for (const [axis, at_, off] of [['r', 'row', 'rowOff'], ['c', 'col', 'colOff']] as const) {
      const where = kid(node, at_);
      if (!where) continue;
      let i = Number(textOf(where)), lost = false;
      for (const s of shifts) if (s.axis === axis && i >= s.at) {
        if (s.n > 0) i += s.n;
        else if (i >= s.at - s.n) i += s.n;
        else { i = s.at; lost = true; }
      }
      words(edits, where, String(Math.min(i, (axis === 'r' ? MAX_ROWS : MAX_COLS) - 1)));
      const offset = kid(node, off);
      if (lost && offset) words(edits, offset, '0');
    }
  };
  walk(root);
}

/** The legacy drawing that holds comment boxes. It is often not well-formed XML, so it is read as text. */
function legacy(files: Entries, name: string, shifts: Shifts) {
  if (!files[name]) return;
  const text = new TextDecoder().decode(files[name]);
  const place = (axis: 'r' | 'c', i: number): number | null => {
    for (const s of shifts) if (s.axis === axis && i >= s.at) {
      if (s.n < 0 && i < s.at - s.n) return null;
      i += s.n;
    }
    return i;
  };
  const near = (axis: 'r' | 'c', i: number) => {
    for (const s of shifts) if (s.axis === axis && i >= s.at) i = s.n > 0 ? i + s.n : Math.max(s.at, i + s.n);
    return i;
  };
  const moveShape = (shape: string) => {
    let gone = false;
    let out = shape;
    for (const [tag, axis] of [['Row', 'r'], ['Column', 'c']] as const) {
      out = out.replace(new RegExp(`(<x:${tag}>)\\s*(\\d+)\\s*(</x:${tag}>)`), (_, a: string, n: string, z: string) => {
        const to = place(axis, Number(n));
        gone ||= to === null;
        return `${a}${to ?? n}${z}`;
      });
    }
    out = out.replace(/(<x:Anchor>)([^<]*)(<\/x:Anchor>)/, (all, a: string, list: string, z: string) => {
      const n = list.split(',').map((x) => Number(x.trim()));
      if (n.length !== 8 || n.some((x) => !Number.isFinite(x))) return all;
      n[0] = near('c', n[0]); n[4] = near('c', n[4]); n[2] = near('r', n[2]); n[6] = near('r', n[6]);
      return `${a}${n.join(', ')}${z}`;
    });
    return gone ? '' : out;
  };
  // Each shape is found once; a start with no end stops the search.
  const open = /<v:shape[\s>]/g;
  let next = '', done = 0;
  for (let m = open.exec(text); m; m = open.exec(text)) {
    const end = text.indexOf('</v:shape>', open.lastIndex);
    if (end < 0) break;
    const stop = end + '</v:shape>'.length;
    next += text.slice(done, m.index) + moveShape(text.slice(m.index, stop));
    done = open.lastIndex = stop;
  }
  next += text.slice(done);
  if (next !== text) files[name] = utf8(next);
}

/** One element cut out of a sheet, with the cells it names moved. */
export function movedXml(xml: string, shifts: Shifts): string {
  if (!shifts.length) return xml;
  const edits: Splice[] = [];
  for (const node of kids(parseXml(xml))) sheetNode(edits, node, shifts, '', (formula) => formula);
  return splice(xml, edits);
}

export function moveReferences(files: Entries, wb: Workbook, meta: XlsxMeta) {
  const was = [...meta.sheets].map(([id, m]) => ({ ...m, now: wb.sheets.find((s) => s.id === id) }));
  if (was.every((e) => e.now && e.now.name === e.name && !e.now.shifts.length)) return;
  const byName = new Map(was.map((e) => [e.name.toLowerCase(), e]));

  const rewrite: Rewrite = (formula, here) => mapRefs(formula, (ref) => {
    const entry = byName.get((ref.sheet ?? here).toLowerCase());
    if (!entry) return ref;
    if (!entry.now) return ref.sheet === undefined ? ref : null;
    let next: Ref | null = ref;
    for (const { axis, at, n } of entry.now.shifts) next = next && shiftRef(next, axis, at, n);
    if (next && next.sheet !== undefined && entry.now.name !== entry.name) next = { ...next, sheet: entry.now.name };
    return next;
  });

  const moved = new Set<string>();
  for (const entry of was) {
    if (!entry.now || !entry.part) continue;
    const { name: here } = entry, { shifts } = entry.now;
    change(files, entry.part, (root, edits) => {
      for (const k of kids(root)) sheetNode(edits, k, shifts, here, rewrite);
      if (shifts.length) anchors(edits, root, shifts);
    });
    for (const rel of relations(files, entry.part)) {
      if (rel.external || moved.has(rel.target)) continue;
      moved.add(rel.target);
      if (rel.type === 'table') change(files, rel.target, (root, edits) => {
        for (const local of ['calculatedColumnFormula', 'totalsRowFormula']) for (const f of find(root, local)) words(edits, f, rewrite(textOf(f), here));
      });
      if (!shifts.length) continue;
      if (rel.type === 'drawing') change(files, rel.target, (root, edits) => anchors(edits, root, shifts));
      if (rel.type === 'vmlDrawing') legacy(files, rel.target, shifts);
      if (rel.type === 'comments' || rel.type === 'threadedComment') change(files, rel.target, (root, edits) => {
        const list = root.local === 'comments' ? kids(kid(root, 'commentList'), 'comment') : kids(root, 'threadedComment');
        for (const node of list) {
          const ref = node.attrs.ref ?? '';
          const next = moveList(ref, shifts).text;
          if (!next) edits.push([node.start, node.end, '']);
          else if (next !== ref) edits.push([node.start, node.inner, retag(node, { ref: next })]);
        }
      });
    }
  }

  for (const name of Object.keys(files)) {
    // Every formula in a chart names its sheet.
    if (/^xl\/charts\/[^/]*\.xml$/i.test(name)) change(files, name, (root, edits) => {
      for (const f of find(root, 'f')) if (leaf(f)) words(edits, f, rewrite(textOf(f), ''));
    });
    if (/^xl\/pivotCache\/pivotCacheDefinition[^/]*\.xml$/i.test(name)) change(files, name, (root, edits) => {
      for (const source of [...find(root, 'worksheetSource'), ...find(root, 'rangeSet')]) {
        const entry = byName.get((source.attrs.sheet ?? '').toLowerCase());
        if (!entry?.now) continue;
        const ref = source.attrs.ref;
        const next: Record<string, string> = { sheet: entry.now.name };
        if (ref) next.ref = moveList(ref, entry.now.shifts).text || ref;
        if (next.sheet !== source.attrs.sheet || (ref && next.ref !== ref)) edits.push([source.start, source.inner, retag(source, next, source.close === source.end)]);
      }
    });
  }
}
