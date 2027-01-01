import { carry } from './wraps';
// What an open document looks like to the editor, and the changes that can be made to it. Whatever a format reader
// does not turn into one of these stays in the `keep` of a block or in the package, and goes back as it was.
export type Kind = 'docx' | 'odt' | 'rtf';
export type Align = '' | 'left' | 'center' | 'right' | 'justify';
/** Formatting set on the words themselves. Unset means the document's style decides. Colours are RRGGBB, sizes points. */
export interface Look { bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; color?: string; highlight?: string; font?: string; size?: number }
export type Keep = Record<string, any>;
interface Part { link?: string; keep?: Keep }
export type Text = Part & Look & { type: 'text'; text: string };
export type Break = Part & Look & { type: 'break'; page: boolean };
export type Tab = Part & Look & { type: 'tab' };
/** `data` is null for a picture that is elsewhere (never fetched) or of a kind that is not shown. Sizes are CSS pixels. */
export type Picture = Part & { type: 'image'; data: Uint8Array | null; mime: string; width: number; height: number; alt: string; remote?: string };
/** Something the editor keeps but does not edit: a comment mark, a tracked change, a field, an object. */
export type KeptInline = Part & { type: 'kept'; label: string; text: string };
export type Inline = Text | Break | Tab | Picture | KeptInline;
/** How the file writes a list's numbers: the kind, the words before and after, and the first number. */
export interface ListMark { as: 'dec' | 'lcltr' | 'ucltr' | 'lcrm' | 'ucrm' | 'blt' | 'none'; before: string; after: string; start: number }
/** `mark` and `indent` (twips) are read from lists that say them on the paragraph, and are kept with it. */
export interface List { kind: 'bullet' | 'number'; level: number; mark?: ListMark; indent?: number }
export interface Paragraph { type: 'paragraph'; id: number; heading: number; list: List | null; align: Align; pageBreakBefore: boolean; inlines: Inline[]; keep?: Keep }
/** `span` columns wide and `down` rows tall; `skip` is the grid columns in front that no cell of this row holds. */
export interface Cell { blocks: Block[]; span?: number; down?: number; skip?: number; keep?: Keep }
export interface Row { cells: Cell[]; skip?: number; keep?: Keep }
export interface Table { type: 'table'; id: number; rows: Row[]; keep?: Keep }
export interface KeptBlock { type: 'kept'; id: number; label: string; text: string; keep?: Keep }
export type Block = Paragraph | Table | KeptBlock;
export interface DocModel {
  kind: Kind;
  name: string;
  blocks: Block[];
  /** Things the person should be told: macros that are kept and never run, links to other places. */
  notes: string[];
  nextId: number;
  /** The file as opened. Only the reader and writer of its format look inside. */
  source: any;
}

export const length = (i: Inline) => (i.type === 'text' ? i.text.length : 1);
export const plainText = (p: Paragraph) => p.inlines.map((i) => (i.type === 'text' ? i.text : i.type === 'tab' ? '\t' : i.type === 'break' ? '\n' : i.type === 'kept' ? i.text : '')).join('');

/** A short mark of a picture's bytes, so two pictures of one size are still told apart. */
const marks = new WeakMap<Uint8Array, string>();
function mark(b: Uint8Array) {
  let known = marks.get(b);
  if (known === undefined) {
    let h = 0x811c9dc5;
    for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 0x01000193);
    marks.set(b, (known = `${b.length}:${h >>> 0}`));
  }
  return known;
}
/** Everything a person can change about a block. A block with the same print as when read is written back as it was. */
export const print = (v: unknown): string => JSON.stringify(v, (k, x) => (k === 'keep' || k === 'id' || x === undefined ? undefined : x instanceof Uint8Array ? mark(x) : x));
export const sealed = <T extends { keep?: Keep }>(block: T): T => { block.keep!.print = print(block); return block; };
export const unchanged = (block: { keep?: Keep }) => !!block.keep?.print && block.keep.print === print(block);

export const paragraph = (model: DocModel, inlines: Inline[] | string = [], props: Partial<Paragraph> = {}): Paragraph => ({
  type: 'paragraph', id: model.nextId++, heading: 0, list: null, align: '', pageBreakBefore: false,
  inlines: typeof inlines === 'string' ? (inlines ? [{ type: 'text', text: inlines }] : []) : inlines, ...props,
});
export const newTable = (model: DocModel, rows: number, cols: number): Table => ({
  type: 'table', id: model.nextId++,
  rows: Array.from({ length: Math.max(1, Math.min(200, rows)) }, () => ({ cells: Array.from({ length: Math.max(1, Math.min(60, cols)) }, () => ({ blocks: [paragraph(model)] as Block[] })) })),
});

const ROMAN: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
function numeral(as: ListMark['as'], n: number): string {
  let out = String(n);
  if (as === 'lcltr' || as === 'ucltr') out = String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.min(5, Math.floor((n - 1) / 26) + 1));
  else if ((as === 'lcrm' || as === 'ucrm') && n < 4000) { let left = n; out = ''; for (const [v, t] of ROMAN) while (left >= v) { out += t; left -= v; } }
  return as === 'ucltr' || as === 'ucrm' ? out.toUpperCase() : out;
}
/** The number or bullet in front of each list paragraph among some blocks. */
export function listMarks(blocks: Block[]): Map<number, string> {
  const out = new Map<number, string>(), numbers: number[] = [];
  for (const b of blocks) {
    if (b.type !== 'paragraph' || !b.list) { numbers.length = 0; continue; }
    const { level, kind, mark } = b.list;
    numbers.length = level + 1;
    const n = (numbers[level] = (numbers[level] ?? (mark?.start ?? 1) - 1) + 1);
    // The middle dot is how a symbol font's bullet is read.
    out.set(b.id, mark?.as === 'none' ? '' : kind === 'bullet' ? `${!mark?.before || mark.before === '\u00b7' ? '•' : mark.before} ` : mark ? `${mark.before}${numeral(mark.as, n)}${mark.after} ` : `${n}. `);
  }
  return out;
}

export interface Found { block: Block; list: Block[]; index: number; table?: Table; row: number; cell: number }
export function find(model: DocModel, id: number, list: Block[] = model.blocks, at: Partial<Found> = {}): Found | undefined {
  for (let index = 0; index < list.length; index++) {
    const block = list[index];
    if (block.id === id) return { row: -1, cell: -1, ...at, block, list, index };
    if (block.type === 'table') for (let row = 0; row < block.rows.length; row++) for (let cell = 0; cell < block.rows[row].cells.length; cell++) {
      const hit = find(model, id, block.rows[row].cells[cell].blocks, { table: block, row, cell });
      if (hit) return hit;
    }
  }
}
/** Every paragraph by its number, for work that asks for very many of them. */
export function paragraphsOf(model: DocModel): Map<number, Paragraph> {
  const out = new Map<number, Paragraph>();
  const walk = (list: Block[]) => { for (const b of list) if (b.type === 'paragraph') out.set(b.id, b); else if (b.type === 'table') for (const r of b.rows) for (const c of r.cells) walk(c.blocks); };
  walk(model.blocks);
  return out;
}
const para = (model: DocModel, id: number) => {
  const hit = find(model, id);
  if (!hit || hit.block.type !== 'paragraph') throw new Error(`No paragraph ${id}`);
  return hit as Found & { block: Paragraph };
};

/** Cuts the text piece that holds `offset`, and gives the index of the first piece after it. */
function cut(p: Paragraph, offset: number): number {
  let at = 0;
  for (let i = 0; i < p.inlines.length; i++) {
    const piece = p.inlines[i];
    // Marks with no words (a comment's start) stay in front of the place.
    if (at >= offset) return i;
    if (piece.type === 'text' && offset < at + piece.text.length) {
      p.inlines.splice(i, 1, { ...piece, text: piece.text.slice(0, offset - at) }, { ...piece, text: piece.text.slice(offset - at) });
      return i + 1;
    }
    at += length(piece);
  }
  return p.inlines.length;
}

export function format(model: DocModel, id: number | Paragraph, from: number, to: number, change: Look & { link?: string }) {
  const p = typeof id === 'number' ? para(model, id).block : id;
  const a = cut(p, from), b = cut(p, to);
  for (let i = a; i < b; i++) {
    const piece = p.inlines[i] as any;
    if (piece.type === 'kept') continue;
    for (const [k, v] of Object.entries(change)) {
      if (piece.type === 'image' && k !== 'link') continue;
      if (v === undefined || v === '') delete piece[k]; else piece[k] = v;
    }
  }
}

export function insert(model: DocModel, id: number, offset: number, piece: Inline) {
  const p = para(model, id).block;
  p.inlines.splice(cut(p, offset), 0, piece);
}

export function remove(model: DocModel, id: number | Paragraph, from: number, to: number) {
  const p = typeof id === 'number' ? para(model, id).block : id;
  const a = cut(p, from), b = cut(p, to);
  p.inlines = p.inlines.slice(0, a).concat(p.inlines.slice(a, b).filter((i) => i.type === 'kept'), p.inlines.slice(b));
}

/** Enter: the words after `offset` move to a new paragraph below, which is returned. */
export function split(model: DocModel, id: number, offset: number): Paragraph {
  const { block: p, list, index } = para(model, id);
  const rest = p.inlines.splice(cut(p, offset));
  const next = paragraph(model, rest, { heading: rest.length ? p.heading : 0, list: p.list && { ...p.list }, align: p.align });
  if (p.keep) {
    // A section ends at the last of the two. What starts a page style, a list item's number and the paragraph's own
    // identity stay with the first.
    next.keep = { ...p.keep, src: undefined, before: '', after: p.keep.after, print: undefined, copy: true, item: undefined, cont: false, ...(p.keep.starts && { starts: false }) };
    p.keep = { ...p.keep, sect: '', after: '', noPar: false, print: undefined };
  }
  list.splice(index + 1, 0, next);
  return next;
}

/* What lies between two blocks (a bookmark's end, say) is not seen, and stays when a block goes. */
const lead = (b: Block, text: string) => { if (text) b.keep = { ...b.keep, before: text + (b.keep?.before ?? '') }; };
const trail = (b: Block, text: string) => { if (text) b.keep = { ...b.keep, after: (b.keep?.after ?? '') + text }; };
const between = (b: Block) => `${b.keep?.before ?? ''}${b.keep?.after ?? ''}`;

/** Takes a block out of its list. A list left empty gets a paragraph, which holds what stood beside the block. */
export function drop(model: DocModel, list: Block[], index: number) {
  const [gone] = list.splice(index, 1);
  if (list[index]) lead(list[index], between(gone)); else if (list[index - 1]) trail(list[index - 1], between(gone));
  else { const held = paragraph(model); lead(held, between(gone)); list.push(held); }
}

/**
 * Puts `p` and the paragraph above it together and gives the one that stays; the caller takes the other out. Page
 * setup is not something a person can see in the words, so it is never joined away: a section that ends above, or a
 * page style that starts here, keeps the two apart.
 */
function merge(up: Paragraph, p: Paragraph): Paragraph | null {
  if (up.keep?.sect || p.keep?.starts) return null;
  // An empty paragraph above just goes, and this one stays exactly as it was.
  if (!up.inlines.length && !up.keep?.starts) { lead(p, between(up)); return p; }
  up.inlines = up.inlines.concat(p.inlines);
  if (p.keep?.sect) up.keep = { ...up.keep, sect: p.keep.sect, print: undefined };
  trail(up, between(p));
  return up;
}

/** Backspace at the start: joins a paragraph to the one above it. Gives that one and where the join is. */
export function join(model: DocModel, id: number): { id: number; offset: number } | null {
  const { block: p, list, index } = para(model, id);
  const up = list[index - 1];
  if (up?.type !== 'paragraph') return null;
  const offset = up.inlines.reduce((n, i) => n + length(i), 0);
  const stays = merge(up, p);
  if (!stays) return null;
  list.splice(stays === p ? index - 1 : index, 1);
  return { id: stays.id, offset: stays === p ? 0 : offset };
}

/** Joins the paragraphs named that now follow one another, in one pass. `caret` is moved along. */
export function joinAll(model: DocModel, ids: Set<number>, caret: { id: number; offset: number } | null) {
  const walk = (list: Block[]) => {
    const out: Block[] = [];
    let held: Paragraph | null = null;
    for (const b of list) {
      if (b.type === 'table') for (const r of b.rows) for (const c of r.cells) walk(c.blocks);
      if (b.type !== 'paragraph' || !ids.has(b.id)) { out.push(b); held = null; continue; }
      const stays: Paragraph | null = held && merge(held, b);
      if (!stays) { out.push(b); held = b; continue; }
      if (stays === b) { if (caret && caret.id === held!.id) { caret.id = b.id; caret.offset = 0; } out[out.length - 1] = b; held = b; }
    }
    if (out.length !== list.length) { list.length = 0; for (const b of out) list.push(b); }
  };
  walk(model.blocks);
}

export function insertAfter(model: DocModel, id: number, block: Block) {
  const hit = find(model, id);
  if (!hit) model.blocks.push(block); else hit.list.splice(hit.index + 1, 0, block);
}

/* Tables are changed by grid column, not by the place of a cell in its row: cells may be several columns wide. */

interface Placed { cell: Cell; start: number; end: number }
const places = (row: Row): Placed[] => { let x = 0; return row.cells.map((cell) => { const start = (x += cell.skip ?? 0); x += cell.span ?? 1; return { cell, start, end: x }; }); };
export const rowWidth = (row: Row) => (places(row).pop()?.end ?? 0) + (row.skip ?? 0);
export const tableWidth = (table: Table) => table.rows.reduce((n, r) => Math.max(n, rowWidth(r)), 0);
/** The grid column where a cell begins. */
export const gridColumn = (table: Table, row: number, cell: number) => places(table.rows[row])[cell]?.start ?? 0;

/** The cell of a row above that reaches down into `row` at column `x`. */
function tall(table: Table, row: number, x: number): Placed | undefined {
  for (let r = row - 1; r >= 0; r--) { const hit = places(table.rows[r]).find((c) => c.start <= x && x < c.end); if (hit) return r + (hit.cell.down ?? 1) > row ? hit : undefined; }
}
/** Puts `cell` into a row at grid column `x`, which no cell of the row holds yet. It takes the room it needs from there. */
function fill(row: Row, x: number, cell: Cell) {
  const all = places(row), i = all.findIndex((c) => c.start > x), span = cell.span ?? 1;
  const from = (i < 0 ? all[all.length - 1] : all[i - 1])?.end ?? 0;
  cell.skip = x - from;
  if (i < 0) row.skip = Math.max(0, (row.skip ?? 0) - cell.skip - span);
  else row.cells[i].skip = Math.max(0, all[i].start - x - span);
  row.cells.splice(i < 0 ? row.cells.length : i, 0, cell);
}
/** Changes by `by` the run of columns around `x` that no cell of the row holds. */
function stretch(row: Row, x: number, by: number) {
  const next = places(row).find((c) => c.start > x);
  if (next) next.cell.skip = Math.max(0, (next.cell.skip ?? 0) + by); else row.skip = Math.max(0, (row.skip ?? 0) + by);
}

const emptyCell = (model: DocModel, like?: Cell): Cell => ({ blocks: [paragraph(model)], ...((like?.span ?? 1) > 1 && { span: like!.span }), keep: like?.keep && { ...like.keep, copy: true } });

export function addRow(model: DocModel, table: Table, after: number) {
  const at = Math.max(0, Math.min(after, table.rows.length - 1)), like = table.rows[at], all = places(like);
  const added: Row = { keep: like.keep && { ...like.keep, copy: true }, cells: [] };
  const grow = new Set<Cell>();
  let skip = 0;
  for (let x = 0; x < rowWidth(like);) {
    const own = all.find((c) => c.start <= x && x < c.end), from = own ?? tall(table, at, x);
    // A tall cell that goes on below the new row covers it too.
    const over = tall(table, at + 1, x);
    if (over) { grow.add(over.cell); skip += over.end - x; x = over.end; continue; }
    if (!from) { skip++; x++; continue; }
    added.cells.push({ ...emptyCell(model, from.cell), ...(skip && { skip }) });
    skip = 0;
    x = from.end;
  }
  if (skip) added.skip = skip;
  for (const cell of grow) cell.down = (cell.down ?? 1) + 1;
  table.rows.splice(at + 1, 0, added);
}

export function addColumn(model: DocModel, table: Table, after: number) {
  // The cell last seen in this column, and its row, so that no row is looked through twice.
  let held: { hit: Placed; r: number } | undefined;
  const rows = table.rows.map((row, r) => {
    const hit = places(row).find((c) => c.start <= after && after < c.end);
    const over = held && held.r + (held.hit.cell.down ?? 1) > r ? held.hit : undefined;
    if (hit) held = { hit, r };
    return { row, hit, over };
  });
  // Worked out before anything is changed, so every row sees the table as it was.
  for (const { row, hit, over } of rows) {
    const wide = hit ?? over;
    if (wide && wide.end > after + 1) { if (hit) hit.cell.span = (hit.cell.span ?? 1) + 1; else stretch(row, after, 1); }
    else if (hit) row.cells.splice(row.cells.indexOf(hit.cell) + 1, 0, emptyCell(model, { ...hit.cell, span: 1 }));
    else { stretch(row, after, 1); fill(row, after + 1, emptyCell(model, row.cells[0] && { ...row.cells[0], span: 1 })); }
  }
}

export function removeRow(table: Table, at: number) {
  if (table.rows.length <= 1 || !table.rows[at]) return;
  for (let r = 0; r < at; r++) for (const c of table.rows[r].cells) if (r + (c.down ?? 1) > at) c.down = (c.down ?? 1) - 1;
  // A tall cell that began here leaves an empty one below, so the grid stays whole.
  for (const c of places(table.rows[at])) {
    const down = c.cell.down ?? 1;
    if (down > 1 && table.rows[at + 1]) fill(table.rows[at + 1], c.start, { blocks: c.cell.blocks.map((b) => ({ ...b, inlines: [] }) as Paragraph).slice(0, 1), span: c.cell.span, down: down - 1, keep: c.cell.keep && { ...c.cell.keep, copy: true } });
  }
  const [gone] = table.rows.splice(at, 1);
  carry(table.rows, at, gone, table);
}

export function removeColumn(table: Table, at: number) {
  if (tableWidth(table) <= 1) return;
  for (const row of table.rows) {
    const hit = places(row).find((c) => c.start <= at && at < c.end);
    if (!hit) { if (at < rowWidth(row)) stretch(row, at, -1); continue; }
    if ((hit.cell.span ?? 1) > 1) { hit.cell.span!--; continue; }
    const i = row.cells.indexOf(hit.cell), skip = hit.cell.skip ?? 0;
    row.cells.splice(i, 1);
    carry(row.cells, i, hit.cell, row);
    // Covered cells in front of it may hold words of their own.
    const lead: string[] | undefined = hit.cell.keep?.copy ? undefined : hit.cell.keep?.lead;
    if (lead?.length) { const to: Cell | Row = row.cells[i] ?? row; to.keep = { ...to.keep, lead: [...lead, ...(to.keep?.lead ?? [])] }; }
    if (skip && row.cells[i]) row.cells[i].skip = (row.cells[i].skip ?? 0) + skip; else if (skip) row.skip = (row.skip ?? 0) + skip;
  }
}

/** A new link may only lead to the web, to mail or to a place in the same document. */
export const safeLink = (u: string) => /^(https?:\/\/|mailto:|#)[^\s"<>]*$/i.test(u);
