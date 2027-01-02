// Reading a slide of a .pptx: its own boxes, and what its layout, master and theme give them.
import { Package, LIMITS, inBox } from './package';
import { El, all, attrOf, child, children, elements, find, path, textOf } from './xml';
import { rels, relsOf, related, targetOf } from './opc';
import { Align, Box, Cell, Fill, Item, Line, Para, Run, Slide, clamp, fontName, hex, length, number } from './model';

export const EMU = 12700;
export const PRESENTATION = 'ppt/presentation.xml';
export const presentationPart = (pkg: Package): string => related(pkg, '', 'officeDocument') ?? PRESENTATION;

export interface SlideRef { id: string; rid: string; part: string }
export function slideRefs(pkg: Package): SlideRef[] {
  const pres = presentationPart(pkg);
  return pkg.memo('slides', [pres, relsOf(pres)], () => {
    const links = new Map(rels(pkg, pres).map((r) => [r.id, r]));
    return children(child(pkg.xml(pres)?.root, 'p:sldIdLst'), 'p:sldId').slice(0, LIMITS.slides).flatMap((s) => {
      const rid = attrOf(s, 'r:id') ?? '';
      const part = links.get(rid)?.target;
      return part && pkg.has(part) ? [{ id: attrOf(s, 'id') ?? '', rid, part }] : [];
    });
  });
}

/* Colours and fonts */

export interface Theme { colors: Record<string, string>; major: [string, string]; minor: [string, string] }
export interface Ctx { pkg: Package; theme: Theme; map: Record<string, string>; defaults?: El; styles?: El; kept: WeakMap<El, Map<string, unknown>> }

/**
 * Something worked out from one element, once for all the boxes and lines that ask. What is kept
 * lives as long as its context, which is dropped at every change of the package.
 */
function once<T>(ctx: Ctx, e: El, key: string, make: () => T): T {
  let known = ctx.kept.get(e);
  if (!known) ctx.kept.set(e, (known = new Map()));
  if (!known.has(key)) known.set(key, make());
  return known.get(key) as T;
}
const look = (ctx: Ctx, e: El | undefined, tag: string): El | undefined => e && once(ctx, e, tag, () => child(e, tag));

const PRESET: Record<string, string> = { black: '000000', white: 'ffffff', red: 'ff0000', green: '008000', blue: '0000ff', yellow: 'ffff00', gray: '808080', grey: '808080', cyan: '00ffff', magenta: 'ff00ff', orange: 'ffa500' };
const num = (e: El | undefined, name: string, or = 0) => number(attrOf(e, name), or);
const emu = (e: El | undefined, name: string, or = 0) => length(num(e, name, or * EMU) / EMU);

export function readTheme(pkg: Package, part: string | undefined): Theme {
  const root = part ? pkg.xml(part)?.root : undefined;
  const scheme = path(root, 'a:themeElements', 'a:clrScheme');
  const colors: Record<string, string> = { dk1: '000000', lt1: 'ffffff', dk2: '1f2937', lt2: 'eeeeee', accent1: '4472c4', accent2: 'ed7d31', accent3: 'a5a5a5', accent4: 'ffc000', accent5: '5b9bd5', accent6: '70ad47', hlink: '0563c1', folHlink: '954f72' };
  for (const c of elements(scheme)) {
    const inner = elements(c)[0];
    const v = hex(attrOf(inner, inner?.tag === 'a:sysClr' ? 'lastClr' : 'val'));
    if (v) colors[c.tag.slice(2)] = v.slice(1);
  }
  const fonts = path(root, 'a:themeElements', 'a:fontScheme');
  const pair = (tag: string): [string, string] => { const f = child(fonts, tag); return [fontName(attrOf(child(f, 'a:latin'), 'typeface') ?? ''), fontName(attrOf(child(f, 'a:ea'), 'typeface') ?? '')]; };
  return { colors, major: pair('a:majorFont'), minor: pair('a:minorFont') };
}

const COLOR_TAGS = new Set(['a:srgbClr', 'a:schemeClr', 'a:sysClr', 'a:prstClr', 'a:scrgbClr', 'a:hslClr']);

function toHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return [0, 0, l];
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, d / (1 - Math.abs(2 * l - 1)), l];
}
function fromHsl(h: number, s: number, l: number): [number, number, number] {
  const f = (n: number) => { const k = (n + h * 12) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0), f(8), f(4)];
}

/** The table styles without colours: a plain grid, and not even that. */
const BARE = new Set(['{5940675A-B579-460E-94D1-54222C63F5DA}', '{2D5ABB26-0587-4C30-8999-92F81FD0307C}']);
/** The colour inside a fill or a reference, with its lighter and darker changes applied. */
export function color(holder: El | undefined, ctx: Ctx, placeholder?: string): string | undefined {
  const c = elements(holder).find((e) => COLOR_TAGS.has(e.tag));
  if (!c) return undefined;
  const val = attrOf(c, 'val') ?? '';
  let base: string | undefined;
  if (c.tag === 'a:srgbClr') base = val;
  else if (c.tag === 'a:schemeClr') base = val === 'phClr' ? placeholder?.replace('#', '') : ctx.theme.colors[ctx.map[val] ?? val];
  else if (c.tag === 'a:sysClr') base = attrOf(c, 'lastClr') ?? (val === 'window' ? 'ffffff' : '000000');
  else if (c.tag === 'a:prstClr') base = PRESET[val];
  else if (c.tag === 'a:scrgbClr') base = ['r', 'g', 'b'].map((k) => Math.round(clamp(num(c, k) / 100000, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
  else base = fromHsl(clamp(num(c, 'hue') / 21600000, 0, 1), clamp(num(c, 'sat') / 100000, 0, 1), clamp(num(c, 'lum') / 100000, 0, 1)).map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
  const clean = hex(base);
  if (!clean) return undefined;
  let rgb = [1, 3, 5].map((i) => parseInt(clean.slice(i, i + 2), 16) / 255) as [number, number, number];
  let alpha = 1;
  for (const t of elements(c)) {
    const v = clamp(num(t, 'val') / 100000, 0, 10);
    if (t.tag === 'a:alpha') alpha = Math.min(1, v);
    else if (t.tag === 'a:shade') rgb = rgb.map((x) => x * v) as typeof rgb;
    else if (t.tag === 'a:tint') rgb = rgb.map((x) => 1 - (1 - x) * v) as typeof rgb;
    else if (t.tag === 'a:lumMod' || t.tag === 'a:lumOff' || t.tag === 'a:satMod') {
      const [h, s, l] = toHsl(...rgb);
      rgb = fromHsl(h, t.tag === 'a:satMod' ? clamp(s * v, 0, 1) : s, clamp(t.tag === 'a:lumMod' ? l * v : t.tag === 'a:lumOff' ? l + v : l, 0, 1));
    }
  }
  const out = `#${rgb.map((x) => Math.round(clamp(x, 0, 1) * 255).toString(16).padStart(2, '0')).join('')}`;
  return alpha < 1 ? out + Math.round(alpha * 255).toString(16).padStart(2, '0') : out;
}

const blip = (fill: El | undefined, part: string, ctx: Ctx): string | undefined => targetOf(ctx.pkg, part, attrOf(child(fill, 'a:blip'), 'r:embed'));

/** The fill named by properties; `null` says "none", `undefined` says nothing at all. */
export function fillOf(pr: El | undefined, part: string, ctx: Ctx, placeholder?: string): Fill | null | undefined {
  for (const f of elements(pr)) {
    if (f.tag === 'a:noFill') return null;
    if (f.tag === 'a:solidFill') { const c = color(f, ctx, placeholder); return c ? { color: c } : undefined; }
    if (f.tag === 'a:gradFill') {
      const stops = children(child(f, 'a:gsLst'), 'a:gs').slice(0, 20).map((g) => ({ at: clamp(num(g, 'pos') / 100000, 0, 1), color: color(g, ctx, placeholder) ?? '#ffffff' }));
      return stops.length ? { stops, angle: clamp(num(child(f, 'a:lin'), 'ang') / 60000, 0, 360) } : undefined;
    }
    if (f.tag === 'a:blipFill') { const p = blip(f, part, ctx); return p ? { picture: p } : undefined; }
    if (f.tag === 'a:pattFill') { const c = color(child(f, 'a:fgClr'), ctx, placeholder); return c ? { color: c } : undefined; }
  }
  return undefined;
}

function lineOf(pr: El | undefined, style: El | undefined, ctx: Ctx): Line | null | undefined {
  const ln = child(pr, 'a:ln');
  const ref = child(style, 'a:lnRef');
  const refColor = num(ref, 'idx') > 0 ? color(ref, ctx) : undefined;
  if (child(ln, 'a:noFill')) return null;
  const c = color(child(ln, 'a:solidFill'), ctx) ?? (child(ln, 'a:gradFill') ? color(path(ln, 'a:gradFill', 'a:gsLst', 'a:gs'), ctx) : undefined) ?? refColor;
  if (!c) return undefined;
  const dash = attrOf(child(ln, 'a:prstDash'), 'val');
  const arrow = (tag: string) => !!attrOf(child(ln, tag), 'type') && attrOf(child(ln, tag), 'type') !== 'none';
  return { color: c, width: clamp(num(ln, 'w', 9525) / EMU, 0, 200), dash: !!dash && dash !== 'solid', head: arrow('a:headEnd'), tail: arrow('a:tailEnd') };
}

/* Placeholders */

export const phOf = (sp: El): El | undefined => find(elements(sp).find((e) => /^p:nv\w+Pr$/.test(e.tag)) ?? sp, (e) => e.tag === 'p:ph');
const family = (type: string) => (type === 'title' || type === 'ctrTitle' ? 'title' : ['dt', 'ftr', 'sldNum'].includes(type) ? type : 'body');
export const tree = (doc: El | undefined): El | undefined => path(doc, 'p:cSld', 'p:spTree');

/** The placeholders of a layout or a master, found by index, kind or family without a search. */
export interface Places { byIdx: Map<string, El>; byType: Map<string, El>; byFamily: Map<string, El>; kinds: Map<El, string | undefined> }
function placesOf(doc: El | undefined): Places {
  const out: Places = { byIdx: new Map(), byType: new Map(), byFamily: new Map(), kinds: new Map() };
  const first = (map: Map<string, El>, key: string, e: El) => { if (!map.has(key)) map.set(key, e); };
  for (const e of elements(tree(doc))) {
    const ph = e.tag === 'p:sp' ? phOf(e) : undefined;
    if (!ph) continue;
    out.kinds.set(e, attrOf(ph, 'type'));
    const idx = attrOf(ph, 'idx'), type = attrOf(ph, 'type') ?? 'obj';
    if (idx !== undefined) first(out.byIdx, idx, e);
    first(out.byType, type, e);
    first(out.byFamily, family(type), e);
  }
  return out;
}
function match(places: Places | undefined, type: string, idx: string | undefined, byIndex: boolean): El | undefined {
  return (byIndex && idx !== undefined ? places?.byIdx.get(idx) : undefined) ?? places?.byType.get(type) ?? places?.byFamily.get(family(type));
}

export interface Inherited { type?: string; layout?: El; master?: El }
export function inherit(sp: El, layout: Places | undefined, master: Places | undefined): Inherited {
  const ph = phOf(sp);
  if (!ph) return {};
  const idx = attrOf(ph, 'idx');
  const own = attrOf(ph, 'type');
  const fromLayout = match(layout, own ?? 'obj', idx, true);
  const type = own ?? (fromLayout ? layout!.kinds.get(fromLayout) : undefined) ?? 'obj';
  return { type, layout: fromLayout, master: match(master, type, idx, false) };
}

/* Geometry */

export const properties = (node: El): El | undefined => child(node, 'p:spPr') ?? child(node, 'p:grpSpPr');
export const xfrmOf = (node: El): El | undefined => (node.tag === 'p:graphicFrame' ? child(node, 'p:xfrm') : child(properties(node), 'a:xfrm'));

export interface Xfrm extends Box { rot: number; flipH: boolean; flipV: boolean }
export function readXfrm(x: El | undefined): Xfrm | undefined {
  const off = child(x, 'a:off'), ext = child(x, 'a:ext');
  if (!off || !ext) return undefined;
  return { x: emu(off, 'x'), y: emu(off, 'y'), w: Math.max(0, emu(ext, 'cx')), h: Math.max(0, emu(ext, 'cy')), rot: (num(x, 'rot') / 60000) % 360, flipH: attrOf(x, 'flipH') === '1', flipV: attrOf(x, 'flipV') === '1' };
}

/* Text */

const ALIGN: Record<string, Align> = { l: 'left', ctr: 'center', r: 'right', just: 'justify', dist: 'justify' };

export interface TextSources { own?: El; lists: (El | undefined)[]; master?: El; defaults?: El; fontColor?: string; font?: 'major' | 'minor' }

const levelOf = (ctx: Ctx, list: El | undefined, level: number) => [look(ctx, list, `a:lvl${level + 1}pPr`), look(ctx, list, 'a:defPPr')].filter((e): e is El => !!e);
const isBullet = (k: El) => k.tag === 'a:buNone' || k.tag === 'a:buChar' || k.tag === 'a:buAutoNum' || k.tag === 'a:buBlip';
const textColor = (ctx: Ctx, rPr: El | undefined): string | undefined => {
  const fill = look(ctx, rPr, 'a:solidFill');
  return fill && once(ctx, fill, 'color', () => color(fill, ctx));
};

export function readText(body: El | undefined, src: TextSources, ctx: Ctx): Para[] {
  const numbers: number[] = [];
  return children(body, 'a:p').slice(0, LIMITS.items).map((p) => {
    const pPr = child(p, 'a:pPr');
    const level = clamp(num(pPr, 'lvl'), 0, 8);
    const near = [pPr, ...levelOf(ctx, look(ctx, body, 'a:lstStyle'), level)].filter((e): e is El => !!e);
    const far = [...src.lists.flatMap((l) => levelOf(ctx, l, level)), ...levelOf(ctx, src.master, level), ...levelOf(ctx, src.defaults, level)];
    const chain = [...near, ...far];
    const first = <T>(get: (e: El) => T | undefined): T | undefined => { for (const e of chain) { const v = get(e); if (v !== undefined) return v; } return undefined; };
    const defaults = chain.map((e) => look(ctx, e, 'a:defRPr'));
    const runProps = (rPr: El | undefined) => [rPr, ...defaults];
    const nearCount = near.length + 1;
    const lookOf = (rPr: El | undefined, text: string): Run => {
      const list = runProps(rPr);
      const prop = (name: string) => { for (const e of list) { const v = attrOf(e, name); if (v !== undefined) return v; } return undefined; };
      let c: string | undefined;
      for (let i = 0; i < list.length && !c; i++) {
        if (i === nearCount && src.fontColor) c = src.fontColor;
        c ??= textColor(ctx, list[i]);
      }
      c ??= src.fontColor ?? `#${ctx.theme.colors[ctx.map.tx1] ?? '000000'}`;
      if (child(rPr, 'a:hlinkClick') && !child(rPr, 'a:solidFill')) c = `#${ctx.theme.colors.hlink}`;
      const face = (tag: string, slot: 0 | 1): string | undefined => {
        let name: string | undefined;
        for (const e of list) { name = attrOf(look(ctx, e, tag), 'typeface'); if (name) break; }
        name ||= src.font ? `+${src.font === 'major' ? 'mj' : 'mn'}-` : '+mn-';
        if (name.startsWith('+mj')) return ctx.theme.major[slot] || undefined;
        if (name.startsWith('+mn')) return ctx.theme.minor[slot] || undefined;
        return fontName(name);
      };
      const fonts = [face('a:latin', 0), face('a:ea', 1)].filter(Boolean).join(', ');
      const under = prop('u'), strike = prop('strike');
      return {
        text, size: clamp(number(prop('sz'), 1800) / 100, 1, 4000), color: c, font: fonts || undefined,
        bold: ['1', 'true'].includes(prop('b') ?? ''), italic: ['1', 'true'].includes(prop('i') ?? ''),
        underline: !!under && under !== 'none', strike: !!strike && strike !== 'noStrike',
      };
    };
    const runs: Run[] = [];
    for (const r of elements(p)) {
      if (r.tag === 'a:r' || r.tag === 'a:fld') runs.push(lookOf(child(r, 'a:rPr'), textOf(child(r, 'a:t') ?? { text: '', raw: null })));
      else if (r.tag === 'a:br') runs.push(lookOf(child(r, 'a:rPr'), '\v'));
    }
    if (!runs.length) runs.push(lookOf(child(p, 'a:endParaRPr'), ''));
    const align = ALIGN[first((e) => attrOf(e, 'algn')) ?? 'l'] ?? 'left';
    const bu = first((e) => once(ctx, e, 'bullet', () => elements(e).find(isBullet)));
    let bullet: string | undefined;
    if (bu && bu.tag !== 'a:buNone' && runs.some((r) => r.text)) {
      if (bu.tag === 'a:buAutoNum') {
        numbers.length = level + 1;
        const n = (numbers[level] = (numbers[level] ?? clamp(num(bu, 'startAt', 1), 1, 30000) - 1) + 1);
        const kind = attrOf(bu, 'type') ?? '';
        const mark = kind.startsWith('alphaLc') ? String.fromCharCode(97 + ((n - 1) % 26)) : kind.startsWith('alphaUc') ? String.fromCharCode(65 + ((n - 1) % 26)) : String(n);
        bullet = `${mark}${kind.endsWith('ParenR') ? ')' : '.'}`;
      } else bullet = bu.tag === 'a:buChar' ? [...(attrOf(bu, 'char') ?? '•').slice(0, 4)].slice(0, 2).join('') : '•';
    } else if (!bu || bu.tag === 'a:buNone') numbers.length = level;
    const space = (tag: string) => { const s = first((e) => look(ctx, e, tag)); return { pct: look(ctx, s, 'a:spcPct'), pts: look(ctx, s, 'a:spcPts') }; };
    const line = space('a:lnSpc'), before = space('a:spcBef'), after = space('a:spcAft');
    return {
      runs, align, level, bullet,
      margin: clamp(number(first((e) => attrOf(e, 'marL'))) / EMU, 0, 2000),
      indent: clamp(number(first((e) => attrOf(e, 'indent'))) / EMU, -2000, 2000),
      spacing: line.pct ? clamp(num(line.pct, 'val') / 100000, 0.5, 5) : undefined,
      before: before.pts ? clamp(num(before.pts, 'val') / 100, 0, 500) : undefined,
      after: after.pts ? clamp(num(after.pts, 'val') / 100, 0, 500) : undefined,
    };
  });
}

/**
 * The text of a part, counted before anything is made of it; a box with too much is refused.
 * `drawn` leaves out the empty places, which is what a layout or a master puts behind a slide.
 */
export function textSize(root: El): { all: number; drawn: number } {
  const out = { all: 0, drawn: 0 };
  // Only a place directly on the page is left out behind a slide; one inside a group is drawn.
  const walk = (parent: El, placeholder: boolean) => {
    for (const k of elements(parent)) {
      if (k.tag !== 'p:txBody' && k.tag !== 'a:txBody') { walk(k, placeholder || (parent.tag === 'p:spTree' && k.tag === 'p:sp' && !!phOf(k))); continue; }
      let n = 0;
      for (const p of children(k, 'a:p')) {
        n = inBox(n + 1);
        for (const r of elements(p)) {
          if (r.tag === 'a:pPr' || r.tag === 'a:endParaRPr') continue;
          n = inBox(n + Math.max(1, r.tag === 'a:r' || r.tag === 'a:fld' ? textOf(child(r, 'a:t') ?? { text: '', raw: null }).length : 1));
        }
      }
      out.all += n;
      if (!placeholder) out.drawn += n;
    }
  };
  walk(root, false);
  return out;
}

/* Shapes */

export const idOf = (node: El): string => attrOf(find(node, (e) => e.tag === 'p:cNvPr'), 'id') ?? '';

interface Where { part: string; layout?: Places; master?: Places; ctx: Ctx; count: { left: number } }

function custom(geom: El): Item['path'] {
  const paths = children(child(geom, 'a:pathLst'), 'a:path').slice(0, 50);
  let d = '', w = 0, h = 0;
  for (const p of paths) {
    w ||= clamp(num(p, 'w'), 0, 1e9);
    h ||= clamp(num(p, 'h'), 0, 1e9);
    for (const c of elements(p).slice(0, LIMITS.items)) {
      // Guide names instead of numbers are left out rather than guessed.
      const pts = children(c, 'a:pt').map((pt) => `${clamp(num(pt, 'x'), -1e9, 1e9)} ${clamp(num(pt, 'y'), -1e9, 1e9)}`).join(' ');
      d += c.tag === 'a:moveTo' ? `M${pts}` : c.tag === 'a:lnTo' ? `L${pts}` : c.tag === 'a:cubicBezTo' ? `C${pts}` : c.tag === 'a:quadBezTo' ? `Q${pts}` : c.tag === 'a:close' ? 'Z' : '';
    }
  }
  return d.startsWith('M') && w && h ? { d, w, h } : undefined;
}

const SHAPES = new Set(['p:sp', 'p:pic', 'p:graphicFrame', 'p:grpSp', 'p:cxnSp', 'p:contentPart']);

export function readNode(node: El, where: Where): Item | undefined {
  if (--where.count.left < 0) return undefined;
  const { ctx, part } = where;
  if (node.tag === 'mc:AlternateContent') {
    const branch = child(node, 'mc:Choice') ?? child(node, 'mc:Fallback');
    const inner = elements(branch)[0];
    if (!inner) return undefined;
    const at = readXfrm(find(node, (e) => (e.tag === 'a:xfrm' || e.tag === 'p:xfrm') && !!child(e, 'a:off')));
    return { id: idOf(inner), kind: 'unknown', label: 'object', name: attrOf(find(inner, (e) => e.tag === 'p:cNvPr'), 'name') ?? '', ...(at ?? { x: 0, y: 0, w: 0, h: 0, rot: 0 }) };
  }
  if (!SHAPES.has(node.tag)) return undefined;
  const nv = find(node, (e) => e.tag === 'p:cNvPr');
  const from = inherit(node, where.layout, where.master);
  const chain = [node, from.layout, from.master].filter((e): e is El => !!e);
  // What a layout or a master gives is worked out once, however many boxes take it.
  const inherited = chain.slice(1);
  const given = <T>(e: El, key: string, make: () => T) => once(ctx, e, key, make);
  const at = readXfrm(xfrmOf(node)) ?? inherited.map((n) => given(n, 'xfrm', () => readXfrm(xfrmOf(n)))).find(Boolean);
  const item: Item = { id: attrOf(nv, 'id') ?? '', name: attrOf(nv, 'name') ?? '', kind: 'shape', placeholder: from.type, ...(at ?? { x: 0, y: 0, w: 0, h: 0, rot: 0 }) };
  const descr = attrOf(nv, 'descr');
  if (descr) item.descr = descr.slice(0, 2000);
  if (attrOf(nv, 'hidden') === '1') return undefined;
  const style = child(node, 'p:style');
  const pr = properties(node);
  const prs = inherited.map((n) => given(n, 'properties', () => properties(n)));

  if (node.tag === 'p:grpSp') {
    item.kind = 'group';
    item.canRotate = true;
    const x = xfrmOf(node), off = child(x, 'a:chOff'), ext = child(x, 'a:chExt');
    const cx = off ? emu(off, 'x') : item.x, cy = off ? emu(off, 'y') : item.y;
    const sx = ext && emu(ext, 'cx') ? item.w / emu(ext, 'cx') : 1, sy = ext && emu(ext, 'cy') ? item.h / emu(ext, 'cy') : 1;
    // A flipped group has what is in it on the other side, each mirrored in its turn.
    const across = attrOf(x, 'flipH') === '1', down = attrOf(x, 'flipV') === '1';
    const place = (i: Item): Item => {
      const left = item.x + (i.x - cx) * sx, top = item.y + (i.y - cy) * sy, w = length(i.w * sx), h = length(i.h * sy);
      return {
        ...i, w, h, x: length(across ? 2 * item.x + item.w - left - w : left), y: length(down ? 2 * item.y + item.h - top - h : top),
        ...(across ? { flipH: !i.flipH } : {}), ...(down ? { flipV: !i.flipV } : {}), ...(across !== down ? { rot: i.rot ? -i.rot : 0 } : {}),
        // A table has its size in its columns and rows.
        ...(i.cols ? { cols: i.cols.map((v) => length(v * sx)) } : {}), ...(i.rows ? { rows: i.rows.map((v) => length(v * sy)) } : {}),
        children: i.children?.map(place),
      };
    };
    item.children = elements(node).flatMap((n) => readNode(n, where) ?? []).map(place);
    return item;
  }
  if (node.tag === 'p:graphicFrame') {
    const data = path(node, 'a:graphic', 'a:graphicData');
    const table = child(data, 'a:tbl');
    if (table) return readTable(item, table, where);
    const uri = attrOf(data, 'uri') ?? '';
    return { ...item, kind: 'unknown', label: uri.endsWith('/chart') || uri.includes('chartex') ? 'chart' : uri.endsWith('/diagram') ? 'diagram' : 'object' };
  }
  if (node.tag === 'p:contentPart') return { ...item, kind: 'unknown', label: 'object' };
  item.canRotate = true;
  let fill = fillOf(pr, part, ctx);
  for (let i = 0; i < prs.length && fill === undefined; i++) fill = prs[i] && given(prs[i]!, 'fill', () => fillOf(prs[i], '', ctx));
  const ref = child(style, 'a:fillRef');
  const styled = num(ref, 'idx') > 0 ? color(ref, ctx) : undefined;
  item.fill = fill === undefined ? (styled ? { color: styled } : undefined) : fill ?? undefined;
  let line = lineOf(pr, style, ctx);
  for (let i = 0; i < prs.length && line === undefined; i++) line = prs[i] && given(prs[i]!, 'line', () => lineOf(prs[i], undefined, ctx));
  item.line = line ?? undefined;
  const geometry = (p: El | undefined) => child(p, 'a:prstGeom') ?? child(p, 'a:custGeom');
  const geom = geometry(pr) ?? prs.map((p) => p && given(p, 'geometry', () => geometry(p))).find(Boolean);
  item.shape = geom?.tag === 'a:prstGeom' ? attrOf(geom, 'prst') : 'rect';
  if (geom?.tag === 'a:custGeom') item.path = given(geom, 'path', () => custom(geom));

  if (node.tag === 'p:pic') {
    const nvPr = path(node, 'p:nvPicPr', 'p:nvPr');
    const media = !!(child(nvPr, 'a:videoFile') || child(nvPr, 'a:audioFile') || child(nvPr, 'a:wavAudioFile') || child(nvPr, 'a:quickTimeFile') || child(nvPr, 'a:audioCd'));
    const bf = child(node, 'p:blipFill');
    item.kind = media ? 'unknown' : 'picture';
    if (media) item.label = 'media';
    item.picture = blip(bf, part, ctx);
    const src = child(bf, 'a:srcRect');
    if (src) item.crop = (['l', 't', 'r', 'b'].map((k) => clamp(num(src, k) / 100000, 0, 0.95))) as Item['crop'];
    return item;
  }
  if (node.tag === 'p:cxnSp') return { ...item, kind: 'line' };
  if (item.shape === 'line') item.kind = 'line';

  const bodies = [child(node, 'p:txBody'), ...inherited.map((n) => look(ctx, n, 'p:txBody'))];
  const body = bodies[0];
  const bodyPr = (name: string) => { for (const b of bodies) { const v = attrOf(look(ctx, b, 'a:bodyPr'), name); if (v !== undefined) return v; } return undefined; };
  const isText = attrOf(path(node, 'p:nvSpPr', 'p:cNvSpPr'), 'txBox') === '1' || !!from.type;
  if (isText) item.kind = 'text';
  if (item.kind === 'line') return item;
  const fontRef = child(style, 'a:fontRef');
  const kind = from.type ? family(from.type) : '';
  const master = from.type ? look(ctx, ctx.styles, kind === 'title' ? 'p:titleStyle' : kind === 'body' ? 'p:bodyStyle' : 'p:otherStyle') : undefined;
  item.text = readText(body, {
    lists: bodies.slice(1).map((b) => look(ctx, b, 'a:lstStyle')), master, defaults: ctx.defaults,
    fontColor: color(fontRef, ctx),
    font: kind === 'title' || attrOf(fontRef, 'idx') === 'major' ? 'major' : 'minor',
  }, ctx);
  const inset = (name: string, or: number) => clamp(number(bodyPr(name), or) / EMU, 0, 2000);
  item.inset = [inset('lIns', 91440), inset('tIns', 45720), inset('rIns', 91440), inset('bIns', 45720)];
  item.anchor = bodyPr('anchor') === 'ctr' ? 'middle' : bodyPr('anchor') === 'b' ? 'bottom' : 'top';
  item.wrap = bodyPr('wrap') !== 'none';
  // Text that was shrunk to fit is shrunk here too.
  const scale = num(path(body, 'a:bodyPr', 'a:normAutofit'), 'fontScale', 100000) / 100000;
  if (scale > 0 && scale < 1) for (const p of item.text) for (const r of p.runs) r.size! *= scale;
  return item;
}

function readTable(item: Item, table: El, where: Where): Item {
  const { ctx, part } = where;
  item.kind = 'table';
  item.cols = children(child(table, 'a:tblGrid'), 'a:gridCol').slice(0, 200).map((c) => Math.max(0, emu(c, 'w')));
  const rows = children(table, 'a:tr').slice(0, 2000);
  item.rows = rows.map((r) => Math.max(0, emu(r, 'h')));
  const tblPr = child(table, 'a:tblPr');
  // The named table styles are built into PowerPoint, not into the file; the usual one is imitated.
  // Two of them are bare, so nothing is imitated there.
  const style = textOf(child(tblPr, 'a:tableStyleId') ?? { text: '', raw: null }).trim().toUpperCase(), styled = !!style && !BARE.has(style);
  const accent = `#${ctx.theme.colors.accent1}`;
  item.cells = rows.map((row, y) => children(row, 'a:tc').slice(0, 200).map((tc): Cell => {
    if (--where.count.left < 0) return { text: [], colSpan: 1, rowSpan: 1, hidden: true };
    const head = styled && y === 0 && attrOf(tblPr, 'firstRow') === '1';
    const own = fillOf(child(tc, 'a:tcPr'), part, ctx);
    const banded = styled && attrOf(tblPr, 'bandRow') === '1' ? { color: `${accent}${(y - (attrOf(tblPr, 'firstRow') === '1' ? 1 : 0)) % 2 === 0 ? '40' : '1a'}` } : undefined;
    const text = readText(child(tc, 'a:txBody'), { lists: [], defaults: ctx.defaults, fontColor: head ? '#ffffff' : undefined }, ctx);
    if (head) for (const p of text) for (const r of p.runs) r.bold = true;
    return {
      text, fill: own === undefined ? (head ? { color: accent } : banded) : own ?? undefined,
      colSpan: clamp(num(tc, 'gridSpan', 1), 1, 200), rowSpan: clamp(num(tc, 'rowSpan', 1), 1, 2000),
      hidden: attrOf(tc, 'hMerge') === '1' || attrOf(tc, 'vMerge') === '1',
    };
  }));
  item.w ||= item.cols.reduce((a, b) => a + b, 0);
  item.h ||= item.rows.reduce((a, b) => a + b, 0);
  return item;
}

/* A whole slide */

const SLOTS = ['bg1', 'tx1', 'bg2', 'tx2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
const SCHEME = new Set(['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink']);
/**
 * Real decks map the colours under one master in one or two ways. A file that maps them in very many
 * would have the master drawn again for each, so further ways are shown as the layout or else the
 * master has them.
 */
const MAPS = 32;

type Colours = Record<string, string>;
/** The slots a colour mapping sets. Only the names it may use are taken, so an odd value makes no new way. */
function mapping(e: El | undefined): Colours {
  const out: Colours = {};
  for (const slot of SLOTS) { const v = attrOf(e, slot); if (v !== undefined && SCHEME.has(v)) out[slot] = v; }
  return out;
}
const named = (map: Colours) => JSON.stringify(SLOTS.map((slot) => map[slot]));

/** One way of mapping the theme's colours under a master, shared by all its layouts and slides that use it. */
interface Way {
  ctx: Ctx;
  /** What the master draws, read once, and how many more boxes a layout may draw over it. */
  behind?: { items: Item[]; left: number };
}
/** What all the layouts of one master take from it and from its theme. */
interface Master {
  part?: string; root?: El; theme: Theme; defaults?: El; styles?: El;
  map: Colours;
  places: Places;
  /** The shapes it puts behind a slide: none of its empty places. */
  drawn: El[];
  ways: Map<string, Way>;
  from: string[];
}
/** What all the slides of one layout take from it. */
interface Layout {
  part?: string; root?: El; master: Master;
  map: Colours;
  places: Places;
  drawn: El[];
  /** What is behind its slides, for each way of colouring it. */
  behind: Map<Way, () => Item[]>;
}

const drawnOf = (doc: El | undefined) => elements(tree(doc)).filter((n) => n.tag === 'mc:AlternateContent' || (SHAPES.has(n.tag) && !phOf(n))).slice(0, LIMITS.items);

/** A theme may serve many masters; it is read once. */
const themeOf = (pkg: Package, part: string | undefined): Theme => pkg.memo(`theme:${part ?? ''}`, part ? [part] : [], () => readTheme(pkg, part));

function masterData(pkg: Package, part: string | undefined): Master {
  const themePart = part ? related(pkg, part, 'theme') : undefined;
  const pres = presentationPart(pkg);
  const parts = [part, themePart, pres].filter((p): p is string => !!p);
  const from = [...parts, ...parts.map(relsOf)];
  return pkg.memo(`master:${part ?? ''}`, from, () => {
    const root = part ? pkg.xml(part)?.root : undefined;
    const defaults = pkg.memo('defaults', [pres], () => child(pkg.xml(pres)?.root, 'p:defaultTextStyle'));
    return {
      part, root, theme: themeOf(pkg, themePart), defaults, styles: child(root, 'p:txStyles'),
      map: { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2', ...mapping(child(root, 'p:clrMap')) },
      places: placesOf(root), drawn: drawnOf(root), ways: new Map(), from,
    };
  });
}

function layoutData(pkg: Package, part: string | undefined): Layout {
  const master = masterData(pkg, part ? related(pkg, part, 'slideMaster') : undefined);
  const from = part ? [part, relsOf(part), ...master.from] : master.from;
  return pkg.memo(`layout:${part ?? ''}`, from, () => {
    const root = part ? pkg.xml(part)?.root : undefined;
    return { part, root, master, map: mapping(path(root, 'p:clrMapOvr', 'a:overrideClrMapping')), places: placesOf(root), drawn: drawnOf(root), behind: new Map() };
  });
}

/** The way a slide of a layout colours what it takes. */
function around(pkg: Package, layoutPart: string | undefined, slide: El): { layout: Layout; way: Way } {
  const layout = layoutData(pkg, layoutPart);
  const { master } = layout;
  const usual = { ...master.map, ...layout.map };
  let map = { ...usual, ...mapping(path(slide, 'p:clrMapOvr', 'a:overrideClrMapping')) };
  let key = named(map);
  if (!master.ways.has(key) && master.ways.size >= MAPS) {
    map = master.ways.has(named(usual)) ? usual : master.map;
    key = named(map);
  }
  let way = master.ways.get(key);
  if (!way) master.ways.set(key, (way = { ctx: { pkg, theme: master.theme, map, defaults: master.defaults, styles: master.styles, kept: new WeakMap() } }));
  return { layout, way };
}

/** The layout's and the master's own drawings, never their empty places. */
function behindOf(layout: Layout, way: Way): () => Item[] {
  let out = layout.behind.get(way);
  if (out) return out;
  const { master } = layout;
  const drawings = (nodes: El[], part: string | undefined, count: { left: number }) => (part ? nodes.flatMap((n) => readNode(n, { part, ctx: way.ctx, count }) ?? []) : []);
  let under: Item[] = [];
  const count = { left: LIMITS.items };
  if (attrOf(layout.root, 'showMasterSp') !== '0') {
    if (!way.behind) {
      const all = { left: LIMITS.items };
      way.behind = { items: drawings(master.drawn, master.part, all), left: all.left };
    }
    under = way.behind.items;
    count.left = way.behind.left;
  }
  const over = drawings(layout.drawn, layout.part, count);
  // The two are joined when asked for: a list of both kept for every layout would grow with the
  // layouts times the drawings of the master.
  const shared = under;
  layout.behind.set(way, (out = !over.length ? () => shared : !shared.length ? () => over : () => shared.concat(over)));
  return out;
}

function background(pkg: Package, levels: [El | undefined, string | undefined][], ctx: Ctx): Fill {
  for (const [doc, part] of levels) {
    if (!doc) continue;
    const fill = once(ctx, doc, 'background', () => {
      const bg = path(doc, 'p:cSld', 'p:bg');
      const ref = child(bg, 'p:bgRef');
      const own = !bg || ref ? undefined : fillOf(child(bg, 'p:bgPr'), part!, ctx);
      if (own) return own;
      const c = color(ref, ctx);
      return c ? { color: c } : undefined;
    });
    if (fill) return fill;
  }
  return { color: `#${ctx.theme.colors[ctx.map.bg1] ?? 'ffffff'}` };
}

export function notesBody(doc: El | undefined): El | undefined {
  return elements(tree(doc)).find((e) => e.tag === 'p:sp' && attrOf(phOf(e), 'type') === 'body');
}

/** A notes page may be named by many slides; its words are taken from it once. */
const notesText = (pkg: Package, part: string): string => pkg.memo(`notes:${part}`, [part], () => {
  const body = notesBody(pkg.xml(part)?.root);
  return children(child(body, 'p:txBody'), 'a:p').map((p) => elements(p).map((r) => (r.tag === 'a:br' ? '\v' : r.tag === 'a:r' || r.tag === 'a:fld' ? textOf(child(r, 'a:t') ?? { text: '', raw: null }) : '')).join('')).join('\n');
});

/** A deck may list one slide many times; it is read once until something changes. */
export const readSlide = (pkg: Package, ref: SlideRef): Slide => pkg.memo(`slide:${ref.part}`, [ref.part, relsOf(ref.part)], () => readPart(pkg, ref));

function readPart(pkg: Package, ref: SlideRef): Slide {
  const root = pkg.xml(ref.part)!.root;
  const { layout: a, way } = around(pkg, related(pkg, ref.part, 'slideLayout'), root);
  const count = { left: LIMITS.items };
  const items = elements(tree(root)).flatMap((n) => readNode(n, { part: ref.part, layout: a.places, master: a.master.places, ctx: way.ctx, count }) ?? []);
  const behind = attrOf(root, 'showMasterSp') !== '0' ? behindOf(a, way) : () => [];
  const notesPart = related(pkg, ref.part, 'notesSlide');
  const notes = notesPart ? notesText(pkg, notesPart) : '';
  const extras: Slide['extras'] = [];
  if (all(root, 'p:transition').length) extras.push('transition');
  if (child(root, 'p:timing')) extras.push('animations');
  const title = items.find((i) => i.placeholder === 'title' || i.placeholder === 'ctrTitle');
  return {
    id: ref.part, items, get behind() { return behind(); }, notes, extras,
    name: title?.text?.map((p) => p.runs.map((r) => r.text).join('')).join(' ').trim() ?? '',
    background: background(pkg, [[root, ref.part], [a.root, a.part], [a.master.root, a.master.part]], way.ctx),
    hidden: attrOf(root, 'show') === '0',
    layout: a.part,
  };
}
