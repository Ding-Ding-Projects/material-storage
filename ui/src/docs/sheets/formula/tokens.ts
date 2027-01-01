// Formulas cut into pieces. References are found here, so they can be moved when rows, columns or
// sheets move, even inside a formula whose functions this engine does not know.
import { colIndex, colName, MAX_COLS, MAX_ROWS } from '../model';

export interface Point { r?: number; c?: number; absR?: boolean; absC?: boolean }
export interface Ref { sheet?: string; a: Point; b?: Point; /** Points into another workbook. Never followed. */ external?: boolean }
export type Token =
  | { t: 'num' | 'str' | 'err' | 'name' | 'func' | 'op' | 'ws' | 'other'; s: string }
  | { t: 'ref'; s: string; ref: Ref };

// A sheet name before a cell: 'quoted'!, or a run of name characters, with an optional second name.
const NAME_RUN = /[\p{L}\p{N}_.\[\]]*/uy;
const NAME_END = /(?::[\p{L}\p{N}_.]+)?!/uy;
const BODY = /(?:\$?[A-Za-z]{1,3}\$?\d{1,7}(?::\$?[A-Za-z]{1,3}\$?\d{1,7})?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d{1,7}:\$?\d{1,7})(?![\p{L}\p{N}_.(!\[\\?])/uy;
const RULES: [Exclude<Token['t'], 'ref'>, RegExp][] = [
  ['ws', /\s+/y],
  ['str', /"(?:[^"]|"")*"/y],
  ['err', /#(?:NULL!|DIV\/0!|VALUE!|REF!|NAME\?|NUM!|N\/A|SPILL!|CALC!|CIRC!|GETTING_DATA)/y],
  ['num', /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y],
  ['func', /[\p{L}_][\p{L}\p{N}_.]*(?=\()/uy],
  ['name', /[\p{L}_\\][\p{L}\p{N}_.\\?]*/uy],
  ['op', /<>|<=|>=|[-+*/^&=<>%(),:;{}]/y],
];

function point(text: string): Point | null {
  const m = /^(\$?)([A-Za-z]*)(\$?)(\d*)$/.exec(text)!;
  const p: Point = {};
  if (m[2]) { p.c = colIndex(m[2]); p.absC = !!m[1]; if (p.c >= MAX_COLS) return null; }
  if (m[4]) { p.r = Number(m[4]) - 1; p.absR = !!(m[2] ? m[3] : m[1] || m[3]); if (p.r < 0 || p.r >= MAX_ROWS) return null; }
  return p;
}

/** Just past the "]" that closes the "[" at `from`; an apostrophe takes the next mark as it is. */
function bracketEnd(text: string, from: number): number {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (c === "'") i++;
    else if (c === '[') depth++;
    else if (c === ']' && !--depth) return i + 1;
  }
  return text.length;
}

export function tokenize(formula: string): Token[] {
  const out: Token[] = [];
  let at = 0;
  const match = (re: RegExp, from: number) => { re.lastIndex = from; return re.exec(formula)?.[0]; };
  // A run of name characters and a quoted text are each looked through once, however many places
  // in them are tried, so the time grows with the length of the formula and not with its square.
  let runEnd = 0, tail: string | undefined, quoteEnd = 0;
  const sheetAt = (from: number): string | undefined => {
    if (formula[from] === "'") {
      if (from < quoteEnd) return undefined;
      let end = from + 1;
      while (end < formula.length && !(formula[end] === "'" && formula[end + 1] !== "'")) end += formula[end] === "'" ? 2 : 1;
      quoteEnd = end;
      return formula[end] === "'" && formula[end + 1] === '!' ? formula.slice(from, end + 2) : undefined;
    }
    if (from >= runEnd) {
      runEnd = from + (match(NAME_RUN, from)?.length ?? 0);
      tail = runEnd > from ? match(NAME_END, runEnd) : undefined;
    }
    return from < runEnd && tail !== undefined ? formula.slice(from, runEnd) + tail : undefined;
  };
  scan: while (at < formula.length) {
    const ch = formula[at];
    if (ch !== '"' && ch !== '#') {
      const sheet = sheetAt(at);
      const body = match(BODY, at + (sheet?.length ?? 0));
      if (body) {
        const [x, y] = body.split(':');
        const a = point(x), b = y === undefined ? undefined : point(y);
        if (a && b !== null) {
          const ref: Ref = { a, b };
          if (sheet) {
            let name = sheet.slice(0, -1);
            if (name.startsWith("'")) name = name.slice(1, -1).replace(/''/g, "'");
            ref.sheet = name;
            if (/[\[\]:]/.test(name)) ref.external = true;
          }
          const s = (sheet ?? '') + body;
          out.push({ t: 'ref', s, ref });
          at += s.length;
          continue;
        }
      }
      // A sheet name in front of something that is not a cell, such as a deleted reference.
      if (sheet) { out.push({ t: 'other', s: sheet }); at += sheet.length; continue; }
      // The brackets of a table reference hold column names, which may look like cells ("Q1").
      if (ch === '[') {
        const s = formula.slice(at, bracketEnd(formula, at));
        out.push({ t: 'other', s });
        at += s.length;
        continue;
      }
    }
    for (const [t, re] of RULES) {
      const s = match(re, at);
      if (s) { out.push({ t, s }); at += s.length; continue scan; }
    }
    out.push({ t: 'other', s: ch });
    at++;
  }
  return out;
}

export const quoteSheet = (name: string) => (/^[\p{L}_][\p{L}\p{N}_.]*$/u.test(name) && !/^[A-Za-z]{1,3}\d+$/.test(name) && !/^(true|false)$/i.test(name) ? name : `'${name.replace(/'/g, "''")}'`);

const pointText = (p: Point) => (p.c === undefined ? '' : (p.absC ? '$' : '') + colName(p.c)) + (p.r === undefined ? '' : (p.absR ? '$' : '') + (p.r + 1));
export const refText = (ref: Ref) => (ref.sheet === undefined ? '' : `${quoteSheet(ref.sheet)}!`) + pointText(ref.a) + (ref.b ? `:${pointText(ref.b)}` : '');

/** Rewrites each reference; null makes it #REF!, and the same object leaves its text alone. */
export function mapRefs(formula: string, change: (ref: Ref) => Ref | null): string {
  let changed = false;
  const out = tokenize(formula).map((tok) => {
    if (tok.t !== 'ref' || tok.ref.external) return tok.s;
    const next = change(tok.ref);
    if (next === tok.ref) return tok.s;
    changed = true;
    return next ? refText(next) : '#REF!';
  });
  return changed ? out.join('') : formula;
}

/** A formula as it reads after being copied `dr` rows down and `dc` columns right. */
export function translate(formula: string, dr: number, dc: number): string {
  const move = (p: Point): Point | null => {
    const r = p.r === undefined || p.absR ? p.r : p.r + dr;
    const c = p.c === undefined || p.absC ? p.c : p.c + dc;
    if ((r !== undefined && (r < 0 || r >= MAX_ROWS)) || (c !== undefined && (c < 0 || c >= MAX_COLS))) return null;
    return { ...p, r, c };
  };
  return mapRefs(formula, (ref) => {
    const a = move(ref.a), b = ref.b && move(ref.b);
    return a && b !== null ? { ...ref, a, b } : null;
  });
}

/** `n` rows or columns put in before `at`, or (negative) taken out from `at` on. Null: gone. */
export function shiftSpan(from: number, to: number, at: number, n: number): [number, number] | null {
  if (n >= 0) return [from >= at ? from + n : from, to >= at ? to + n : to];
  const gone = -n;
  const a = from < at ? from : Math.max(at, from - gone);
  const b = to < at ? to : to < at + gone ? at - 1 : to - gone;
  return b < a ? null : [a, b];
}

/** A formula after rows or columns moved on the sheet `target`; `here` is the formula's own sheet. */
export function shiftRefs(formula: string, here: string, target: string, axis: 'r' | 'c', at: number, n: number): string {
  const low = target.toLowerCase();
  return mapRefs(formula, (ref) => ((ref.sheet ?? here).toLowerCase() !== low ? ref : shiftRef(ref, axis, at, n)));
}

/** One reference after rows or columns moved on its sheet. Null: what it pointed at is gone. */
export function shiftRef(ref: Ref, axis: 'r' | 'c', at: number, n: number): Ref | null {
  const from = ref.a[axis];
  if (from === undefined) return ref;
  const to = ref.b?.[axis] ?? from;
  const span = shiftSpan(Math.min(from, to), Math.max(from, to), at, n);
  const max = axis === 'r' ? MAX_ROWS : MAX_COLS;
  if (!span || span[0] >= max) return null;
  const [x, y] = [span[0], Math.min(span[1], max - 1)];
  if (x === Math.min(from, to) && y === Math.max(from, to)) return ref;
  const swap = from > to;
  return { ...ref, a: { ...ref.a, [axis]: swap ? y : x }, b: ref.b && { ...ref.b, [axis]: swap ? x : y } };
}

/** References to a renamed sheet follow it; to a deleted one (null) they become #REF!. */
export function renameRefs(formula: string, old: string, next: string | null, order: string[] = []): string {
  const low = old.toLowerCase();
  const single = mapRefs(formula, (ref) => (ref.sheet?.toLowerCase() !== low ? ref : next === null ? null : { ...ref, sheet: next }));
  // A reference across several sheets names the two at its ends.
  if (!single.includes(':')) return single;
  let changed = false;
  const out = tokenize(single).map((tok) => {
    const ends = tok.t === 'ref' && tok.ref.external && !/[\[\]]/.test(tok.ref.sheet!) ? tok.ref.sheet!.split(':') : [];
    if (ends.length !== 2) return tok.s;
    const at = ends.map((name) => name.toLowerCase() === low);
    if (!at[0] && !at[1]) return tok.s;
    changed = true;
    const ref = (tok as Extract<Token, { t: 'ref' }>).ref;
    if (next !== null) return spanText(ends.map((name, i) => (at[i] ? next : name)), ref);
    // A deleted end gives its place to the sheet beside it, towards the other end.
    const places = ends.map((name) => order.findIndex((s) => s.toLowerCase() === name.toLowerCase()));
    if ((at[0] && at[1]) || places.includes(-1)) return '#REF!';
    const gone = at[0] ? 0 : 1, beside = places[gone] + Math.sign(places[1 - gone] - places[gone]);
    return spanText(ends.map((name, i) => (i === gone ? order[beside] : name)), ref);
  });
  return changed ? out.join('') : single;
}

/** "First:Last!A1", or the sheet itself when both ends are one; quoted as a whole when either needs it. */
function spanText([first, last]: string[], ref: Ref): string {
  if (first.toLowerCase() === last.toLowerCase()) return refText({ ...ref, sheet: first, external: undefined });
  const names = quoteSheet(first) === first && quoteSheet(last) === last ? `${first}:${last}` : `'${`${first}:${last}`.replace(/'/g, "''")}'`;
  return `${names}!${refText({ ...ref, sheet: undefined })}`;
}

const ESCAPED = /'(.)/g;
const columnText = (name: string) => name.replace(/['\[\]#]/g, "'$&");

/** One bracket of a table reference with its column names looked up in `names` (keys in lower case). */
function renameBracket(bracket: string, names: Map<string, string>): string {
  const one = (all: string, body: string) => {
    const at = body.startsWith('@') ? '@' : '';
    const word = body.slice(at.length);
    const next = word.startsWith('#') ? undefined : names.get(word.replace(ESCAPED, '$1').toLowerCase());
    if (next === undefined) return all;
    // After "@" a name with more than letters and digits goes in brackets of its own.
    return at && !/^[\p{L}\p{N}_]+$/u.test(next) ? `[@[${columnText(next)}]]` : `[${at}${columnText(next)}]`;
  };
  const inside = bracket.slice(1, -1);
  const items = /\[((?:'.|[^\[\]'])*)\]/g;
  return items.test(inside) ? `[${inside.replace(items, one)}]` : one(bracket, inside);
}

/**
 * A formula after columns of the table `table` were renamed. `within` is set for a formula inside
 * that table, where a bracket needs no table name before it.
 */
export function renameColumns(formula: string, table: string, names: Map<string, string>, within: boolean): string {
  if (formula.indexOf('[') < 0) return formula;
  const low = table.toLowerCase();
  let changed = false, before = '';
  const out = tokenize(formula).map((tok) => {
    const named = before;
    before = tok.t === 'name' ? tok.s.toLowerCase() : '';
    if (tok.t !== 'other' || tok.s[0] !== '[' || (named ? named !== low : !within)) return tok.s;
    const next = renameBracket(tok.s, names);
    changed ||= next !== tok.s;
    return next;
  });
  return changed ? out.join('') : formula;
}
