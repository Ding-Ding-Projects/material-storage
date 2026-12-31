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
export interface List { kind: 'bullet' | 'number'; level: number }
export interface Paragraph { type: 'paragraph'; id: number; heading: number; list: List | null; align: Align; pageBreakBefore: boolean; inlines: Inline[]; keep?: Keep }
export interface Cell { blocks: Block[]; keep?: Keep }
export interface Row { cells: Cell[]; keep?: Keep }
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
function mark(b: Uint8Array) { let h = 0x811c9dc5; for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 0x01000193); return `${b.length}:${h >>> 0}`; }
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

export function format(model: DocModel, id: number, from: number, to: number, change: Look & { link?: string }) {
  const p = para(model, id).block;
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

export function remove(model: DocModel, id: number, from: number, to: number) {
  const p = para(model, id).block;
  const a = cut(p, from), b = cut(p, to);
  p.inlines.splice(a, b - a, ...p.inlines.slice(a, b).filter((i) => i.type === 'kept'));
}

/** Enter: the words after `offset` move to a new paragraph below, which is returned. */
export function split(model: DocModel, id: number, offset: number): Paragraph {
  const { block: p, list, index } = para(model, id);
  const rest = p.inlines.splice(cut(p, offset));
  const next = paragraph(model, rest, { heading: rest.length ? p.heading : 0, list: p.list && { ...p.list }, align: p.align });
  if (p.keep) {
    // A section ends at the last of the two, and only the first keeps the paragraph's own identity.
    next.keep = { ...p.keep, src: undefined, before: '', print: undefined, copy: true };
    p.keep = { ...p.keep, noSection: true, noPar: false, print: undefined };
  }
  list.splice(index + 1, 0, next);
  return next;
}

/** Backspace at the start: joins a paragraph to the one above it. Gives that one and where the join is. */
export function join(model: DocModel, id: number): { id: number; offset: number } | null {
  const { block: p, list, index } = para(model, id);
  const up = list[index - 1];
  if (up?.type !== 'paragraph') return null;
  const offset = up.inlines.reduce((n, i) => n + length(i), 0);
  up.inlines.push(...p.inlines);
  list.splice(index, 1);
  return { id: up.id, offset };
}

export function insertAfter(model: DocModel, id: number, block: Block) {
  const hit = find(model, id);
  if (!hit) model.blocks.push(block); else hit.list.splice(hit.index + 1, 0, block);
}

const emptyCell = (model: DocModel, like?: Cell): Cell => ({ blocks: [paragraph(model)], keep: like?.keep && { ...like.keep, copy: true } });
export function addRow(model: DocModel, table: Table, after: number) {
  const like = table.rows[Math.max(0, Math.min(after, table.rows.length - 1))];
  table.rows.splice(after + 1, 0, { keep: like.keep && { ...like.keep, copy: true }, cells: like.cells.map((c) => emptyCell(model, c)) });
}
export function addColumn(model: DocModel, table: Table, after: number) {
  for (const row of table.rows) row.cells.splice(Math.min(after + 1, row.cells.length), 0, emptyCell(model, row.cells[Math.min(after, row.cells.length - 1)]));
}
export function removeRow(table: Table, at: number) { if (table.rows.length > 1) table.rows.splice(at, 1); }
export function removeColumn(table: Table, at: number) { for (const row of table.rows) if (row.cells.length > 1) row.cells.splice(at, 1); }

/** A new link may only lead to the web, to mail or to a place in the same document. */
export const safeLink = (u: string) => /^(https?:\/\/|mailto:|#)[^\s"<>]*$/i.test(u);
