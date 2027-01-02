// OpenDocument cell styles and number formats. Reading follows parent styles and style:map. Writing
// copies the style a cell had and changes only the properties that were edited.
import { Borders, Style } from '../model';
import { XNode, attrs, escapeXml, kid, kids, textOf } from '../xml';
import { isDateFormat, isPercentFormat } from '../format';
import { colour } from './common';

export const SIDES = ['top', 'right', 'bottom', 'left'] as const;

const COLOURS: Record<string, string> = { Black: '#000000', Red: '#ff0000', Green: '#00ff00', Blue: '#0000ff', White: '#ffffff', Yellow: '#ffff00', Magenta: '#ff00ff', Cyan: '#00ffff' };
const COLOUR_NAMES = new Map(Object.entries(COLOURS).map(([name, hex]) => [hex, name]));

/** A format code longer than this is no real format, and would be copied once for every style. */
const CODE = 1000;

// Each element is read once, however many styles point at it.
const codeCache = new WeakMap<XNode, string>();
function plainCode(n: XNode): string {
  let code = codeCache.get(n);
  if (code === undefined) {
    code = readCode(n);
    const shade = colour(kid(n, 'text-properties')?.attrs['fo:color']);
    const name = shade && COLOUR_NAMES.get(shade);
    if (code.length > CODE) code = 'General';
    else if (name && name !== 'Black') code = `[${name}]${code}`;
    codeCache.set(n, code);
  }
  return code;
}

// Number formats are elements of their own; this writes one as the format code used elsewhere,
// without what its style:map elements say.
function readCode(n: XNode): string {
  const literal = (s: string) => (/^[$\-+/():!^&'~{}<>= .,%€£¥]*$/.test(s) ? s : `"${s.replace(/"/g, '')}"`);
  if (n.local === 'boolean-style') return 'General';
  return kids(n).map((k) => {
    const long = k.attrs['number:style'] === 'long';
    switch (k.local) {
      case 'text': return literal(textOf(k));
      case 'currency-symbol': return `"${textOf(k)}"`;
      case 'text-content': return '@';
      case 'number': case 'scientific-number': {
        const places = k.attrs['number:decimal-places'];
        const decimals = Number(places ?? 0);
        const ints = Number(k.attrs['number:min-integer-digits'] ?? 1);
        const grouped = k.attrs['number:grouping'] === 'true';
        // A number with no stated decimals and nothing else is the "General" format.
        if (k.local === 'number' && places === undefined && ints === 1 && !grouped && kids(n).length === 1) return 'General';
        const base = grouped ? (ints > 1 ? '#,#00' : '#,##0') : '0'.repeat(Math.max(1, Math.min(ints, 30)));
        const tail = decimals > 0 ? `.${'0'.repeat(Math.min(decimals, 30))}` : '';
        return k.local === 'number' ? base + tail : `${base}${tail}E+00`;
      }
      case 'fraction': {
        const marks = (name: string) => '?'.repeat(Math.max(1, Math.min(Number(k.attrs[name] ?? 1) || 1, 4)));
        const whole = k.attrs['number:min-integer-digits'];
        const below = Number(k.attrs['number:denominator-value']) || marks('number:min-denominator-digits');
        return `${whole === undefined ? '' : Number(whole) > 0 ? '0 ' : '# '}${marks('number:min-numerator-digits')}/${below}`;
      }
      case 'year': return long ? 'yyyy' : 'yy';
      case 'month': return k.attrs['number:textual'] === 'true' ? (long ? 'mmmm' : 'mmm') : long ? 'mm' : 'm';
      case 'day': return long ? 'dd' : 'd';
      case 'day-of-week': return long ? 'dddd' : 'ddd';
      case 'hours': return long ? 'hh' : 'h';
      case 'minutes': return long ? 'mm' : 'm';
      case 'seconds': return long ? 'ss' : 's';
      case 'am-pm': return 'AM/PM';
      default: return '';
    }
  }).join('') || 'General';
}

/** The format code of a number style, with the styles its style:map elements pick by value. */
export function formatCode(n: XNode, named: (name: string) => XNode | undefined): string {
  const main = plainCode(n);
  const maps: { when: string; code: string }[] = [];
  for (const map of kids(n, 'map').slice(0, 3)) {
    const condition = map.attrs['style:condition'] ?? '';
    const m = condition.length > CODE ? null : /^\s*value\(\)\s*(>=|<=|!=|=|>|<)\s*(-?\d+(?:\.\d+)?)\s*$/.exec(condition);
    const target = named(map.attrs['style:apply-style-name']);
    if (m && target) maps.push({ when: `${m[1] === '!=' ? '<>' : m[1]}${Number(m[2])}`, code: plainCode(target) });
  }
  if (!maps.length) return main;
  const of = (when: string) => maps.find((m) => m.when === when)?.code;
  const text = n.local === 'text-style';
  const signs = maps.map((m) => m.when).sort().join(' ');
  // The usual shapes are written as the sections every spreadsheet knows.
  if (signs === '>=0') return text ? main : `${of('>=0')};${main}`;
  if (signs === '<0') return `${main};${of('<0')}`;
  if (signs === '<0 >0') return `${of('>0')};${of('<0')};${main}`;
  if (signs === '<0 >=0') return `${of('>=0')};${of('<0')}${text ? `;${of('>=0')};${main}` : ''}`;
  if (signs === '<0 =0 >0') return `${of('>0')};${of('<0')};${of('=0')}${text ? `;${main}` : ''}`;
  return [...maps.map((m) => `[${m.when}]${m.code}`), main].join(';');
}

// A chain of parent styles is followed this far and no further.
const DEPTH = 16;
const GROUPS = ['table-cell-properties', 'paragraph-properties', 'text-properties'] as const;
/** The properties the model holds. */
const READ = {
  'table-cell-properties': ['fo:background-color', 'fo:wrap-option', ...SIDES.map((s) => `fo:border-${s}`)],
  'paragraph-properties': ['fo:text-align'],
  'text-properties': ['fo:font-family', 'style:font-name', 'fo:font-size', 'fo:font-weight', 'fo:font-style', 'style:text-underline-style', 'fo:color'],
} as const;
type Said = Record<string, string>;
// A parent shared by very many styles is looked through once.
const saidCache = new WeakMap<XNode, Said>();
function saidBy(n: XNode): Said {
  let said = saidCache.get(n);
  if (!said) {
    saidCache.set(n, (said = {}));
    for (const group of GROUPS) {
      const own = kid(n, group)?.attrs;
      if (!own) continue;
      for (const key of READ[group]) {
        // The one-for-all border of a style stands over the single sides of its parents.
        const value = own[key] ?? (key.startsWith('fo:border-') ? own['fo:border'] : undefined);
        if (value !== undefined) said[key] = value;
      }
    }
  }
  return said;
}

/** What one cell style says, its parents included. `find` looks a style up by name. */
export function readStyle(node: XNode | undefined, find: (name: string) => XNode | undefined, format: (name: string) => string | undefined): Style {
  const chain: XNode[] = [];
  for (let n = node; n && chain.length < DEPTH && !chain.includes(n); n = find(n.attrs['style:parent-style-name'])) chain.push(n);
  const own: Said = {};
  let data: string | undefined;
  for (const n of chain.reverse()) {
    data = n.attrs['style:data-style-name'] ?? data;
    Object.assign(own, saidBy(n));
  }
  const out: Style = { numFmt: (data === undefined ? undefined : format(data)) ?? 'General' };
  const family = own['fo:font-family'] || own['style:font-name'];
  if (family) out.fontName = family.replace(/^['"]|['"]$/g, '');
  const size = own['fo:font-size'];
  if (size?.endsWith('pt') && parseFloat(size) > 0 && parseFloat(size) <= 409) out.fontSize = parseFloat(size);
  if (own['fo:font-weight'] === 'bold') out.bold = true;
  if (own['fo:font-style'] === 'italic') out.italic = true;
  if (own['style:text-underline-style'] && own['style:text-underline-style'] !== 'none') out.underline = true;
  const ink = colour(own['fo:color']);
  if (ink && ink !== '#000000') out.color = ink;
  const fill = colour(own['fo:background-color']);
  if (fill) out.fill = fill;
  const border: Borders = {};
  for (const side of SIDES) {
    const value = own[`fo:border-${side}`];
    if (value && value !== 'none') {
      const [width, kind, shade] = value.split(/\s+/);
      border[side] = { style: kind === 'dashed' || kind === 'dotted' || kind === 'double' ? kind : (parseFloat(width) > 1.5 ? 'medium' : 'thin'), color: colour(shade) };
    }
  }
  if (Object.keys(border).length) out.border = border;
  const align = own['fo:text-align'];
  if (align === 'center') out.align = 'center';
  if (align === 'end' || align === 'right') out.align = 'right';
  if (align === 'start' || align === 'left') out.align = 'left';
  if (own['fo:wrap-option'] === 'wrap') out.wrap = true;
  return out;
}

/** The parts of a format code between ";", leaving alone what is quoted, escaped or in brackets. */
const sectionsOf = (code: string) => code.match(/(?:"[^"]*"?|\\.|\[[^\[\]]*\]|[^;"\\\[]|\[)+/g) ?? [code];

function dateBody(code: string): string {
  let body = '', last = '';
  for (const m of code.matchAll(/AM\/PM|y+|m+|d+|h+|s+|"([^"]*)"|\\(.)|./gi)) {
    const t = m[0].toLowerCase();
    const long = t.length > 1 ? ' number:style="long"' : '';
    if (t[0] === 'y') body += `<number:year${t.length > 2 ? ' number:style="long"' : ''}/>`;
    else if (t[0] === 'd') body += t.length > 2 ? `<number:day-of-week${t.length > 3 ? ' number:style="long"' : ''}/>` : `<number:day${long}/>`;
    else if (t[0] === 'h') body += `<number:hours${long}/>`;
    else if (t[0] === 's') body += `<number:seconds${long}/>`;
    else if (t === 'am/pm') body += '<number:am-pm/>';
    else if (t[0] === 'm') body += last === 'h' && t.length <= 2 ? `<number:minutes${long}/>` : `<number:month${t.length > 2 ? ` number:textual="true"${t.length > 3 ? ' number:style="long"' : ''}` : long}/>`;
    else body += `<number:text>${escapeXml(m[1] ?? m[2] ?? m[0])}</number:text>`;
    if (/^[ymdhs]/.test(t)) last = t[0];
  }
  return body;
}

/** One section of a format code as a number style; "" when OpenDocument has no element for it. */
function sectionStyle(name: string, section: string, maps: string): string {
  const shade = /\[(Black|Red|Green|Blue|White|Yellow|Magenta|Cyan)\]/i.exec(section)?.[1].toLowerCase();
  const paint = shade ? `<style:text-properties fo:color="${Object.entries(COLOURS).find(([k]) => k.toLowerCase() === shade)![1]}"/>` : '';
  const code = section.replace(/\[\$([^\[\]\-]*)(?:-[^\[\]]*)?\]/g, '"$1"').replace(/\[[^\[\]]*\]/g, '');
  const style = (tag: string, body: string) => `<number:${tag} style:name="${name}">${paint}${body}${maps}</number:${tag}>`;
  if (code === 'General') return style('number-style', '<number:number number:min-integer-digits="1"/>');
  if (code === '@') return style('text-style', '<number:text-content/>');
  if (isDateFormat(code)) return style('date-style', dateBody(code));
  const literal = (s: string) => { const t = s.replace(/["\\]|_./g, ''); return t ? `<number:text>${escapeXml(t)}</number:text>` : ''; };
  const fraction = /(?:(?<![#0])([#0]+) +)?(?<![?#0])([?#0]+)\/([?#0]+|[1-9]\d*)/.exec(code);
  if (fraction) {
    const [all, whole, above, below] = fraction;
    const digits = /^[1-9]/.test(below) ? `number:denominator-value="${below}"` : `number:min-denominator-digits="${below.length}"`;
    const ints = whole === undefined ? '' : ` number:min-integer-digits="${whole.replace(/#/g, '').length}"`;
    return style('number-style', `${literal(code.slice(0, fraction.index))}<number:fraction${ints} number:min-numerator-digits="${above.length}" ${digits}/>${literal(code.slice(fraction.index + all.length))}`);
  }
  const m = /[#0][#0,]*(\.0+)?(E\+0+)?/i.exec(code);
  // Only words, as in a section that shows "none" for zero.
  if (!m) return style('number-style', literal(code));
  const places = ` number:decimal-places="${m[1] ? m[1].length - 1 : 0}" number:min-integer-digits="1"`;
  const number = m[2]
    ? `<number:scientific-number${places} number:min-exponent-digits="${m[2].length - 2}"/>`
    : `<number:number${places}${m[0].includes(',') ? ' number:grouping="true"' : ''}/>`;
  return style(isPercentFormat(code) ? 'percentage-style' : 'number-style', `${literal(code.slice(0, m.index))}${number}${literal(code.slice(m.index + m[0].length))}`);
}

/** The data styles for a format code: the one named `name`, and those its style:map picks. */
export function formatStyle(name: string, code: string): string {
  // A code no real format reaches is written as General.
  if (code.length > 5000) code = 'General';
  const parts = sectionsOf(code).slice(0, 3);
  if (parts.length === 1) return sectionStyle(name, parts[0], '');
  const signs = parts.length === 2 ? ['>=0'] : ['>0', '<0'];
  const conditions = parts.map((p) => /\[(>=|<=|<>|=|>|<)(-?\d+(?:\.\d+)?)\]/.exec(p));
  // The last section is the style itself; the ones before it are picked by their condition.
  const picked = parts.slice(0, -1).map((p, i) => ({ part: p, name: `${name}P${i}`, when: conditions[i] ? `${conditions[i]![1] === '<>' ? '!=' : conditions[i]![1]}${conditions[i]![2]}` : signs[i] }));
  const maps = picked.map((p) => `<style:map${attrs({ 'style:condition': `value()${p.when}`, 'style:apply-style-name': p.name })}/>`).join('');
  return picked.map((p) => sectionStyle(p.name, p.part, '')).join('') + sectionStyle(name, parts[parts.length - 1], maps);
}

/** What a new style is made from: an automatic style of the content, or a named one as its parent. */
export interface StyleBase { text: string; node?: XNode; parent?: string }

/** An automatic cell style that is `base` with only what differs between `was` and `st` changed. */
export function styleXml(name: string, st: Style, was: Style, base: StyleBase): string {
  const { text, node } = base;
  const head: Record<string, string | undefined> = node
    ? { ...node.attrs, 'style:name': name }
    : { 'style:name': name, 'style:family': 'table-cell', 'style:parent-style-name': base.parent };

  const cell: Record<string, string | undefined> = {}, para: Record<string, string | undefined> = {}, font: Record<string, string | undefined> = {};
  if (st.fill !== was.fill) cell['fo:background-color'] = st.fill ?? 'transparent';
  if (!!st.wrap !== !!was.wrap) cell['fo:wrap-option'] = st.wrap ? 'wrap' : 'no-wrap';
  const sides = SIDES.filter((s) => st.border?.[s]?.style !== was.border?.[s]?.style || st.border?.[s]?.color !== was.border?.[s]?.color);
  if (sides.length) {
    const all = kid(node, 'table-cell-properties')?.attrs['fo:border'];
    if (all !== undefined) {
      cell['fo:border'] = undefined;
      for (const side of SIDES) cell[`fo:border-${side}`] = kid(node, 'table-cell-properties')!.attrs[`fo:border-${side}`] ?? all;
    }
    for (const side of sides) {
      const e = st.border?.[side];
      cell[`fo:border-${side}`] = e ? `${e.style === 'medium' || e.style === 'thick' ? '2pt' : '0.75pt'} ${e.style === 'dashed' || e.style === 'dotted' || e.style === 'double' ? e.style : 'solid'} ${e.color ?? '#000000'}` : 'none';
    }
  }
  if (st.align !== was.align) {
    para['fo:text-align'] = st.align === 'right' ? 'end' : st.align === 'left' ? 'start' : st.align;
    cell['style:text-align-source'] = st.align ? 'fix' : 'value-type';
  }
  // Asian and complex scripts have properties of their own for these two.
  const scripts = (property: 'weight' | 'style', value: string) => {
    font[`fo:font-${property}`] = value;
    for (const script of ['asian', 'complex']) if (kid(node, 'text-properties')?.attrs[`style:font-${property}-${script}`] !== undefined) font[`style:font-${property}-${script}`] = value;
  };
  if (st.fontName !== was.fontName) {
    font['fo:font-family'] = st.fontName;
    font['style:font-name'] = undefined;
  }
  if (st.fontSize !== was.fontSize) font['fo:font-size'] = st.fontSize ? `${st.fontSize}pt` : undefined;
  if (!!st.bold !== !!was.bold) scripts('weight', st.bold ? 'bold' : 'normal');
  if (!!st.italic !== !!was.italic) scripts('style', st.italic ? 'italic' : 'normal');
  if (!!st.underline !== !!was.underline) font['style:text-underline-style'] = st.underline ? 'solid' : 'none';
  if (st.color !== was.color) {
    font['fo:color'] = st.color ?? '#000000';
    if (kid(node, 'text-properties')?.attrs['style:use-window-font-color'] !== undefined) font['style:use-window-font-color'] = undefined;
  }

  let data = '';
  if (st.numFmt !== was.numFmt) {
    data = formatStyle(`${name}n`, st.numFmt);
    head['style:data-style-name'] = `${name}n`;
  }

  const changes = { 'table-cell-properties': cell, 'paragraph-properties': para, 'text-properties': font };
  const element = (local: (typeof GROUPS)[number], old: XNode | undefined) => {
    const own = attrs({ ...old?.attrs, ...changes[local] });
    const inside = old ? text.slice(old.inner, old.close) : '';
    return inside ? `<style:${local}${own}>${inside}</style:${local}>` : own ? `<style:${local}${own}/>` : '';
  };
  const wanted = GROUPS.filter((g) => Object.keys(changes[g]).length);
  let inside = '';
  const written = new Set<string>();
  const missing = () => wanted.filter((g) => !written.has(g) && !kid(node, g)).map((g) => { written.add(g); return element(g, undefined); }).join('');
  for (const k of kids(node)) {
    if (k.local === 'map') inside += missing();
    const group = GROUPS.find((g) => g === k.local);
    if (group && wanted.includes(group)) { inside += element(group, k); written.add(group); } else inside += text.slice(k.start, k.end);
  }
  inside += missing();
  return `${data}<style:style${attrs(head)}>${inside}</style:style>`;
}
