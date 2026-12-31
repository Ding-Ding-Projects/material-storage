// OpenDocument writes references as [.A1] and separates arguments with ";". These turn such a
// formula into the form used here and back.
import { tokenize, Ref, refText, quoteSheet } from '../formula/tokens';
import { colName } from '../model';
import { NEWER } from './common';

/** Null when the formula points into another file; it is then kept exactly as written. */
export function fromOdf(text: string): string | null {
  const body = text.replace(/^(of:|oooc:|msoxl:)?=/, '');
  let out = '', braces = 0;
  const re = /"(?:[^"]|"")*"|\[((?:'(?:[^']|'')*'|[^\]'])*)\]|([\s\S])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    if (m[1] !== undefined) {
      if (m[1].includes('#') && m[1].includes("'file")) return null;
      const ends = /^(\$?(?:'(?:[^']|'')*'|[^.:']*))\.([^:]*)(?::(\$?(?:'(?:[^']|'')*'|[^.:']*))\.(.*))?$/.exec(m[1]);
      if (!ends) return null;
      const sheet = ends[1].replace(/^\$/, '').replace(/^'|'$/g, '').replace(/''/g, "'");
      const other = ends[3]?.replace(/^\$/, '').replace(/^'|'$/g, '').replace(/''/g, "'");
      if (other && other !== sheet) return null;
      out += (sheet ? `${quoteSheet(sheet)}!` : '') + ends[2] + (ends[4] !== undefined ? `:${ends[4]}` : '');
    } else if (m[2] !== undefined) {
      const c = m[2];
      if (c === '{') braces++;
      if (c === '}') braces--;
      out += c === ';' ? ',' : c === '|' && braces > 0 ? ';' : c;
    } else out += m[0];
  }
  return out.replace(/\b(?:COM\.MICROSOFT\.|ORG\.OPENOFFICE\.)/g, '');
}

const point = (p: Ref['a']) => (p.c === undefined ? '' : (p.absC ? '$' : '') + colName(p.c)) + (p.r === undefined ? '' : (p.absR ? '$' : '') + (p.r + 1));

export function toOdf(formula: string): string {
  let braces = 0;
  const body = tokenize(formula).map((t) => {
    if (t.t === 'ref') {
      if (t.ref.external) return refText(t.ref);
      const sheet = t.ref.sheet === undefined ? '' : `$${quoteSheet(t.ref.sheet)}`;
      return `[${sheet}.${point(t.ref.a)}${t.ref.b ? `:${sheet}.${point(t.ref.b)}` : ''}]`;
    }
    if (t.s === '{') braces++;
    if (t.s === '}') braces--;
    if (t.t === 'op' && t.s === ',') return ';';
    if (t.t === 'op' && t.s === ';' && braces > 0) return '|';
    if (t.t === 'func' && NEWER.has(t.s.toUpperCase())) return `COM.MICROSOFT.${t.s}`;
    return t.s;
  }).join('');
  return `of:=${body}`;
}
