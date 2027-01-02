// The styles part of xlsx: read into plain styles, and extended with the new ones when saving.
// Existing entries are never rewritten, so what is not understood here stays as it was.
import { Edge, Style } from '../model';
import { XNode, Splice, append, attr, attrs, kid, kids, parseXml, retag, splice } from '../xml';
import { colour } from './common';

export const BUILTIN: Record<number, string> = {
  0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 5: '$#,##0;($#,##0)', 6: '$#,##0;[Red]($#,##0)', 7: '$#,##0.00;($#,##0.00)', 8: '$#,##0.00;[Red]($#,##0.00)',
  9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??', 14: 'yyyy-mm-dd', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM',
  20: 'h:mm', 21: 'h:mm:ss', 22: 'yyyy-mm-dd h:mm', 37: '#,##0;(#,##0)', 38: '#,##0;[Red](#,##0)', 39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;[Red](#,##0.00)',
  45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0', 48: '##0.0E+0', 49: '@',
};

/**
 * The ids Excel uses without writing their codes. What each shows depends on the language of the
 * program (money, East Asian and Thai dates), so they are only read, never given to a new style.
 * Some are a month and day in one language and a time of day in another, so those are told apart
 * by the value.
 */
const DATE = 'yyyy-mm-dd', EITHER = '[<1]h:mm;yyyy-mm-dd';
const BY_LANGUAGE: Record<number, string> = {
  5: '$#,##0_);($#,##0)', 6: '$#,##0_);[Red]($#,##0)', 7: '$#,##0.00_);($#,##0.00)', 8: '$#,##0.00_);[Red]($#,##0.00)',
  41: '_(* #,##0_);_(* (#,##0);_(* "-"_);_(@_)', 42: '_($* #,##0_);_($* (#,##0);_($* "-"_);_(@_)',
  43: '_(* #,##0.00_);_(* (#,##0.00);_(* "-"??_);_(@_)', 44: '_($* #,##0.00_);_($* (#,##0.00);_($* "-"??_);_(@_)',
  59: '0', 60: '0.00', 61: '#,##0', 62: '#,##0.00', 67: '0%', 68: '0.00%', 69: '# ?/?', 70: '# ??/??',
  71: DATE, 72: DATE, 73: DATE, 74: DATE, 75: 'h:mm', 76: 'h:mm:ss', 77: 'yyyy-mm-dd h:mm', 78: 'mm:ss', 79: '[h]:mm:ss', 80: 'mm:ss.0', 81: DATE,
  27: DATE, 28: DATE, 29: DATE, 30: DATE, 31: DATE, 32: 'h:mm', 33: 'h:mm:ss', 34: EITHER, 35: EITHER, 36: DATE,
  50: DATE, 51: DATE, 52: EITHER, 53: EITHER, 54: DATE, 55: EITHER, 56: EITHER, 57: DATE, 58: DATE,
};

/** The colours of the file's theme, in the order cells count them. */
export function themeColours(xml: XNode | null): string[] {
  if (!xml) return [];
  const scheme = kid(kid(kids(xml)[0], 'themeElements'), 'clrScheme');
  const list = kids(scheme).map((n) => { const c = kids(n)[0]; const hex = attr(c, 'lastClr') ?? attr(c, 'val'); return colour(`#${hex}`); });
  // Cells count light before dark in the first two pairs.
  return [list[1], list[0], list[3], list[2], ...list.slice(4)].map((c) => c ?? '#000000');
}

function tinted(hex: string, tint: number): string {
  const part = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16);
    const v = Math.round(tint > 0 ? c + (255 - c) * tint : c * (1 + tint));
    return Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0');
  };
  return `#${part(1)}${part(3)}${part(5)}`;
}
const INDEXED = ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff'];
function colourOf(n: XNode | undefined, theme: string[]): string | undefined {
  if (!n) return undefined;
  const rgb = attr(n, 'rgb');
  if (rgb) return colour(`#${rgb.slice(-6)}`);
  const t = attr(n, 'theme');
  if (t !== undefined && theme[Number(t)]) return tinted(theme[Number(t)], Number(attr(n, 'tint') ?? 0) || 0);
  const i = Number(attr(n, 'indexed') ?? NaN);
  return i >= 0 && i < 64 ? INDEXED[i % 8] : undefined;
}

const on = (n: XNode | undefined) => !!n && !['0', 'false', 'none'].includes(attr(n, 'val') ?? '');
const SIDES = ['left', 'right', 'top', 'bottom'] as const;

interface Sheetful { numFmts: Map<number, string>; fonts: XNode[]; fills: XNode[]; borders: XNode[]; xfs: XNode[] }
function collections(root: XNode): Sheetful {
  const top = kids(root)[0];
  const list = (name: string, item: string) => kids(kid(top, name), item);
  return {
    numFmts: new Map(list('numFmts', 'numFmt').map((n) => [Number(n.attrs.numFmtId), n.attrs.formatCode ?? 'General'])),
    fonts: list('fonts', 'font'), fills: list('fills', 'fill'), borders: list('borders', 'border'), xfs: list('cellXfs', 'xf'),
  };
}

export function readStyles(root: XNode | null, theme: string[]): Style[] {
  if (!root) return [{ numFmt: 'General' }];
  const c = collections(root);
  // Very many cell formats may share one font, fill or border, so each of those is looked through once.
  const children = new Map<XNode, Map<string, XNode>>();
  const first = (n: XNode | undefined, local: string): XNode | undefined => {
    if (!n) return undefined;
    let found = children.get(n);
    if (!found) {
      children.set(n, (found = new Map()));
      for (const k of kids(n)) if (!found.has(k.local)) found.set(k.local, k);
    }
    return found.get(local);
  };
  const out = c.xfs.map((xf, i): Style => {
    const style: Style = { numFmt: 'General', base: i };
    const fmt = Number(xf.attrs.numFmtId ?? 0);
    style.numFmt = c.numFmts.get(fmt) ?? BUILTIN[fmt] ?? BY_LANGUAGE[fmt] ?? 'General';
    const font = c.fonts[Number(xf.attrs.fontId ?? 0)];
    const family = attr(first(font, 'name'), 'val'), size = Number(attr(first(font, 'sz'), 'val'));
    if (family) style.fontName = family;
    if (size > 0 && size <= 409) style.fontSize = size;
    if (on(first(font, 'b'))) style.bold = true;
    if (on(first(font, 'i'))) style.italic = true;
    if (first(font, 'u') && attr(first(font, 'u'), 'val') !== 'none') style.underline = true;
    const ink = colourOf(first(font, 'color'), theme);
    // The theme's plain text colour is no colour of its own.
    if (ink && ink !== '#000000') style.color = ink;
    const pattern = first(c.fills[Number(xf.attrs.fillId ?? 0)], 'patternFill');
    if (pattern && pattern.attrs.patternType === 'solid') style.fill = colourOf(kid(pattern, 'fgColor'), theme);
    const border = c.borders[Number(xf.attrs.borderId ?? 0)];
    for (const side of SIDES) {
      const e = first(border, side);
      if (e?.attrs.style && e.attrs.style !== 'none') (style.border ??= {})[side] = { style: e.attrs.style, color: colourOf(kid(e, 'color'), theme) };
    }
    const align = kid(xf, 'alignment');
    const h = align?.attrs.horizontal;
    if (h === 'left' || h === 'center' || h === 'right') style.align = h;
    if (align?.attrs.wrapText === '1' || align?.attrs.wrapText === 'true') style.wrap = true;
    return style;
  });
  return out.length ? out : [{ numFmt: 'General' }];
}

export const SKELETON_STYLES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>';

const argb = (c: string | undefined) => (colour(c) ? `FF${c!.slice(1).toUpperCase()}` : undefined);
const colourXml = (tag: string, c: string | undefined) => (argb(c) ? `<${tag} rgb="${argb(c)}"/>` : '');
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The styles part with entries for `styles[from...]` added at the end, in order. */
export function extendStyles(text: string, styles: Style[], from: number, sameFile: boolean, theme: string[]): string {
  if (styles.length <= from) return text;
  const root = parseXml(text);
  const c = collections(root);
  const was = readStyles(root, theme);
  const p = kids(root)[0].name.includes(':') ? `${kids(root)[0].name.split(':')[0]}:` : '';
  const added: Record<'numFmts' | 'fonts' | 'fills' | 'borders' | 'cellXfs', string[]> = { numFmts: [], fonts: [], fills: [], borders: [], cellXfs: [] };
  let nextFmt = Math.max(163, ...c.numFmts.keys()) + 1;
  const fmtIds = new Map<string, number>([...Object.entries(BUILTIN).map(([id, code]) => [code, Number(id)] as [string, number]), ...[...c.numFmts].map(([id, code]) => [code, id] as [string, number])]);

  for (const style of styles.slice(from)) {
    const b = sameFile && style.base !== undefined && c.xfs[style.base] ? style.base : 0;
    const base = c.xfs[b], old = was[b];
    const own: Record<string, string | undefined> = { ...base?.attrs };
    if (style.numFmt !== old.numFmt) {
      let id = fmtIds.get(style.numFmt);
      if (id === undefined) {
        id = nextFmt++;
        fmtIds.set(style.numFmt, id);
        added.numFmts.push(`<${p}numFmt${attrs({ numFmtId: id, formatCode: style.numFmt })}/>`);
      }
      own.numFmtId = String(id);
      own.applyNumberFormat = '1';
    }
    if (style.fontName !== old.fontName || style.fontSize !== old.fontSize || !same([style.bold, style.italic, style.underline, style.color], [old.bold, old.italic, old.underline, old.color])) {
      const font = c.fonts[Number(own.fontId ?? 0)];
      // Only what was changed is written anew: a double underline stays one when the font turns bold.
      const changed: Record<string, string> = {};
      for (const [tag, now, before] of [['b', style.bold, old.bold], ['i', style.italic, old.italic], ['u', style.underline, old.underline]] as const) if (!!now !== !!before) changed[tag] = now ? `<${p}${tag}/>` : '';
      if (style.fontName !== old.fontName) {
        changed.name = style.fontName ? `<${p}name${attrs({ val: style.fontName })}/>` : '';
        changed.scheme = '';
      }
      if (style.fontSize !== old.fontSize) changed.sz = style.fontSize ? `<${p}sz${attrs({ val: style.fontSize })}/>` : '';
      if (style.color !== old.color) changed.color = colourXml(`${p}color`, style.color);
      const keep = kids(font).filter((n) => changed[n.local] === undefined).map((n) => text.slice(n.start, n.end)).join('');
      added.fonts.push(`<${p}font>${Object.values(changed).join('')}${keep}</${p}font>`);
      own.fontId = String(c.fonts.length + added.fonts.length - 1);
      own.applyFont = '1';
    }
    if (style.fill !== old.fill) {
      if (!argb(style.fill)) own.fillId = '0';
      else {
        added.fills.push(`<${p}fill><${p}patternFill patternType="solid">${colourXml(`${p}fgColor`, style.fill)}<${p}bgColor indexed="64"/></${p}patternFill></${p}fill>`);
        own.fillId = String(c.fills.length + added.fills.length - 1);
      }
      own.applyFill = '1';
    }
    if (!same(style.border, old.border)) {
      const side = (name: string, e?: Edge) => {
        const ink = colourXml(`${p}color`, e?.color);
        return `<${p}${name}${attrs({ style: e?.style })}${ink ? `>${ink}</${p}${name}>` : '/>'}`;
      };
      const border = c.borders[Number(own.borderId ?? 0)];
      const changed = SIDES.filter((s) => !same(style.border?.[s], old.border?.[s]));
      const parts = kids(border).map((n) => ({ local: n.local, xml: text.slice(n.start, n.end) }));
      for (const name of changed) {
        // "start" and "end" are what newer files call left and right.
        const at = parts.findIndex((n) => n.local === name || n.local === (name === 'left' ? 'start' : name === 'right' ? 'end' : name));
        if (at >= 0) parts[at].xml = side(name, style.border?.[name]);
        else {
          const order = ['start', 'left', 'end', 'right', 'top', 'bottom', 'diagonal', 'vertical', 'horizontal'];
          const next = parts.findIndex((n) => order.indexOf(n.local) > order.indexOf(name));
          parts.splice(next < 0 ? parts.length : next, 0, { local: name, xml: side(name, style.border?.[name]) });
        }
      }
      added.borders.push(`<${p}border${attrs({ ...border?.attrs })}>${parts.map((n) => n.xml).join('')}</${p}border>`);
      own.borderId = String(c.borders.length + added.borders.length - 1);
      own.applyBorder = '1';
    }
    let inner = base ? text.slice(base.inner, base.close) : '';
    if (style.align !== old.align || style.wrap !== old.wrap) {
      const align = kid(base, 'alignment');
      const rest = kids(base).filter((n) => n.local !== 'alignment').map((n) => text.slice(n.start, n.end)).join('');
      inner = `<${p}alignment${attrs({ ...align?.attrs, horizontal: style.align, wrapText: style.wrap ? '1' : undefined })}/>${rest}`;
      own.applyAlignment = '1';
    }
    added.cellXfs.push(`<${p}xf${attrs(own)}>${inner}</${p}xf>`);
  }

  const top = kids(root)[0];
  const edits: Splice[] = [];
  for (const [name, list] of Object.entries(added)) {
    if (!list.length) continue;
    const node = kid(top, name);
    if (!node) {
      // Only the number formats may be missing; they come first.
      const at = top.inner;
      edits.push([at, at, `<${p}${name} count="${list.length}">${list.join('')}</${p}${name}>`]);
      continue;
    }
    const count = String(kids(node).length + list.length);
    if (node.close === node.end) edits.push([node.start, node.end, `${retag(node, { count })}${list.join('')}</${node.name}>`]);
    else edits.push([node.start, node.inner, retag(node, { count })], append(text, node, list.join('')));
  }
  return splice(text, edits);
}
