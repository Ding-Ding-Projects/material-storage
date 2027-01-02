// OpenDocument writes references as [.A1] and separates arguments with ";". These turn such a
// formula into the form used here and back.
import { tokenize, Ref, refText, quoteSheet } from '../formula/tokens';
import { colName } from '../model';
import { NEWER } from './common';

/** The quote that ends what `from` opens, with a doubled quote standing for one; -1 if none. */
function closing(text: string, from: number, quote: string): number {
  for (let i = from + 1; ; i += 2) {
    i = text.indexOf(quote, i);
    if (i < 0 || text[i + 1] !== quote) return i;
  }
}

/** Null when the formula points into another file; it is then kept exactly as written. */
export function fromOdf(text: string): string | null {
  const body = text.replace(/^(of:|oooc:|msoxl:)?=/, '');
  let out = '', braces = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '"') {
      const end = closing(body, i, '"');
      // A string or a reference that never ends: the formula is kept as written.
      if (end < 0) return null;
      out += body.slice(i, end + 1);
      i = end;
    } else if (c === '[') {
      let end = i + 1;
      while (end < body.length && body[end] !== ']' && body[end] !== '[') {
        if (body[end] === "'") end = closing(body, end, "'");
        if (end < 0) return null;
        end++;
      }
      if (body[end] !== ']') return null;
      const ref = body.slice(i + 1, end);
      i = end;
      if (ref.includes('#') && ref.includes("'file")) return null;
      // A sheet name is quoted, with or without "$" before it, or holds no quote at all.
      const ends = /^(\$?'(?:[^']|'')*'|[^.:']*)\.([^:]*)(?::(\$?'(?:[^']|'')*'|[^.:']*)\.(.*))?$/.exec(ref);
      if (!ends) return null;
      const sheet = ends[1].replace(/^\$/, '').replace(/^'|'$/g, '').replace(/''/g, "'");
      const other = ends[3]?.replace(/^\$/, '').replace(/^'|'$/g, '').replace(/''/g, "'");
      if (other && other !== sheet) return null;
      out += (sheet ? `${quoteSheet(sheet)}!` : '') + ends[2] + (ends[4] !== undefined ? `:${ends[4]}` : '');
    } else {
      if (c === '{') braces++;
      if (c === '}') braces--;
      out += c === ';' ? ',' : c === '|' && braces > 0 ? ';' : c;
    }
  }
  // Only function names lose their prefix, not text that happens to hold one. OpenDocument's own
  // CEILING and FLOOR round a negative number as the .MATH ones do, not as Excel's plain ones.
  return tokenize(out).map((t) => {
    if (t.t !== 'func') return t.s;
    const name = t.s.replace(/^(?:COM\.MICROSOFT\.|ORG\.OPENOFFICE\.)/i, '');
    return name === t.s && /^(CEILING|FLOOR)$/i.test(name) ? `${name}.MATH` : name;
  }).join('');
}

/** A formula as OpenDocument writes it, with one sheet given another name. Text in quotes stays. */
export function renameOdf(formula: string, old: string, name: string): string {
  const low = old.toLowerCase(), next = `'${name.replace(/'/g, "''")}'`;
  // Strings, quoted names and the rest are taken in turn, so a quoted text is never looked into.
  return formula.replace(/("(?:[^"]|"")*")|([[:])(\$?)('(?:[^']|'')*'|[^[\]':."$]+)(?=\.)/g, (whole, text, before, fixed, sheet) => {
    if (text !== undefined) return whole;
    const said = sheet.startsWith("'") ? sheet.slice(1, -1).replace(/''/g, "'") : sheet;
    return said.toLowerCase() === low ? `${before}${fixed}${next}` : whole;
  });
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
    if (t.t === 'func' && (NEWER.has(t.s.toUpperCase()) || /^(CEILING|FLOOR)$/i.test(t.s))) return `COM.MICROSOFT.${t.s}`;
    return t.s;
  }).join('');
  return `of:=${body}`;
}
