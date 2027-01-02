// A formula into a tree. Anything this engine cannot work out (another workbook, a table's column
// names, a union of ranges) is refused here, and the cell then keeps the value the file had.
import { tokenize, Token, Ref } from './tokens';

export type Node =
  | { k: 'lit'; v: number | string | boolean }
  | { k: 'err'; code: string }
  | { k: 'ref'; ref: Ref }
  | { k: 'name'; name: string }
  | { k: 'call'; name: string; args: Node[] }
  | { k: 'bin'; op: string; a: Node; b: Node }
  | { k: 'un'; op: string; a: Node }
  | { k: 'arr'; rows: Node[][] }
  | { k: 'none' };

export class Unsupported extends Error {}

const LEVELS = [['=', '<>', '<', '>', '<=', '>='], ['&'], ['+', '-'], ['*', '/'], ['^']];
const MAX_DEPTH = 64;

export function parse(formula: string): Node {
  const toks = tokenize(formula).filter((t) => t.t !== 'ws');
  let at = 0, depth = 0;
  const peek = (): Token | undefined => toks[at];
  const isOp = (s: string) => toks[at]?.t === 'op' && toks[at].s === s;
  const take = (s: string) => { if (!isOp(s)) throw new Unsupported(); at++; };
  const deeper = () => { if (++depth > MAX_DEPTH * 8) throw new Unsupported(); };

  function level(i: number): Node {
    if (i === LEVELS.length) return unary();
    let a = level(i + 1);
    let chain = 0;
    while (peek()?.t === 'op' && LEVELS[i].includes(peek()!.s)) {
      // A very long chain would make a tree too deep to walk.
      if (++chain > 1000) throw new Unsupported();
      a = { k: 'bin', op: toks[at++].s, a, b: level(i + 1) };
    }
    return a;
  }
  function unary(): Node {
    if (isOp('-') || isOp('+')) {
      deeper();
      const op = toks[at++].s;
      const n: Node = { k: 'un', op, a: unary() };
      depth--;
      return n;
    }
    let n = primary();
    let marks = 0;
    while (isOp('%')) { if (++marks > 10) throw new Unsupported(); at++; n = { k: 'un', op: '%', a: n }; }
    return n;
  }
  function primary(): Node {
    const t = toks[at++];
    if (!t) throw new Unsupported();
    switch (t.t) {
      case 'num': return { k: 'lit', v: Number(t.s) };
      case 'str': return { k: 'lit', v: t.s.slice(1, -1).replace(/""/g, '"') };
      case 'err': return { k: 'err', code: t.s };
      case 'ref':
        if (t.ref.external) throw new Unsupported();
        return { k: 'ref', ref: t.ref };
      case 'name':
        if (/^(true|false)$/i.test(t.s)) return { k: 'lit', v: t.s.toUpperCase() === 'TRUE' };
        return { k: 'name', name: t.s };
      case 'func': {
        deeper();
        take('(');
        const args: Node[] = [];
        if (!isOp(')')) for (;;) {
          args.push(isOp(',') || isOp(')') ? { k: 'none' } : level(0));
          if (args.length > 255) throw new Unsupported();
          if (!isOp(',')) break;
          at++;
        }
        take(')');
        depth--;
        return { k: 'call', name: t.s.toUpperCase().replace(/^_XLFN\.(_XLWS\.)?/, ''), args };
      }
      case 'op':
        if (t.s === '(') {
          if (++depth > MAX_DEPTH) throw new Unsupported();
          const n = level(0);
          take(')');
          depth--;
          return n;
        }
        if (t.s === '{') {
          const rows: Node[][] = [[]];
          for (;;) {
            rows[rows.length - 1].push(unary());
            if (isOp(',')) at++;
            else if (isOp(';')) { at++; rows.push([]); } else break;
          }
          take('}');
          return { k: 'arr', rows };
        }
    }
    throw new Unsupported();
  }

  const tree = level(0);
  if (at !== toks.length) throw new Unsupported();
  return tree;
}

/** What is left open at the end of a formula: a quote, brackets, and its signs without the words in quotes. */
function ends(formula: string): { wrong?: boolean; quote: string; open: string[]; bare: string } {
  const open: string[] = [], pair: Record<string, string> = { ')': '(', '}': '{', ']': '[' };
  let quote = '', bare = '';
  for (let i = 0; i < formula.length; i++) {
    const c = formula[i], inside = open[open.length - 1] === '[';
    if (quote) { if (c === quote) { if (formula[i + 1] === quote) i++; else quote = ''; } continue; }
    if (inside && c === "'") { i++; continue; }
    if ((c === '"' && !inside) || (c === "'" && !inside)) { quote = c; bare += 'q'; continue; }
    if ('([{'.includes(c)) open.push(c); else if (pair[c] && open.pop() !== pair[c]) return { wrong: true, quote, open, bare };
    bare += c;
  }
  return { quote, open, bare };
}
/** How many round brackets are missing at the end of a formula that has all else it needs; 0 when that is not what is wrong. */
export function unclosed(formula: string): number {
  const { wrong, quote, open, bare } = ends(formula);
  if (wrong || quote || !open.every((x) => x === '(')) return 0;
  // Behind such a sign the place or number itself is missing, but for a function that needs none, as TODAY does.
  return /[-+*/^&=<>,;:(]\s*$/.test(bare) && !/(?:^|[^\p{L}\p{N}_.])(?:TODAY|NOW|PI|RAND|TRUE|FALSE|NA)\(\s*$/iu.test(bare) ? 0 : open.length;
}

/**
 * A formula no program could read: its brackets or quotes are not closed, or something is missing in it. Written into a
 * file it would make other programs call the file damaged. One that only this editor cannot work out is not broken.
 */
export function broken(formula: string): boolean {
  try { parse(formula); return false; } catch (e) { if (!(e instanceof Unsupported)) return false; }
  const { wrong, quote, open, bare } = ends(formula);
  // Things this editor does not know stand in such signs; without one, the formula itself is wrong.
  return !!wrong || !!quote || open.length > 0 || /[-+*/^&=<>,;(]\s*$/.test(bare) || !/[[{#@!:]/.test(bare);
}
