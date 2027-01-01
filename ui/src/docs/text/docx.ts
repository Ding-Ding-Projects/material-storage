// Word documents. Only the body of the main part is ever written again, and in it only the blocks that were changed;
// an edited paragraph keeps every property and mark that the editor has no name for.
import { Block, Cell, DocModel, Inline, Level, List, Numbers, Look, Paragraph, Picture, Row, Table, print, safeLink, sealed, tableWidth, unchanged } from './model';
import { damaged, DocError, LIMITS } from './limits';
import { Wrap, wrapped } from './wraps';
import { part, readZip, writeZip, Zip } from './zip';
import { append, declare, deep, El, esc, every, guard, kid, openTagOf, parseXml, rewrite, slice, textOf, xmlText, ended, lined, LINE } from './xml';
import { EXT, sniff } from './picture';
import { wordNumber } from './numerals';

const NS = 'http://schemas.openxmlformats.org';
const W = `${NS}/wordprocessingml/2006/main`, R = `${NS}/officeDocument/2006/relationships`;
const REL = `${NS}/officeDocument/2006/relationships/`;
const EMU = 9525;
const HIGHLIGHT: Record<string, string> = { yellow: 'FFFF00', green: '00FF00', cyan: '00FFFF', magenta: 'FF00FF', blue: '0000FF', red: 'FF0000', darkBlue: '00008B', darkCyan: '008B8B', darkGreen: '006400', darkMagenta: '8B008B', darkRed: '8B0000', darkYellow: '808000', darkGray: 'A9A9A9', lightGray: 'D3D3D3', black: '000000', white: 'FFFFFF' };
const TCPR = 'cnfStyle tcW gridSpan hMerge vMerge tcBorders shd noWrap tcMar textDirection tcFitText vAlign hideMark headers cellIns cellDel cellMerge tcPrChange';
const order = (s: string) => new Map(s.split(' ').map((n, i) => [`w:${n}`, i]));
const RPR = order('ins del moveFrom moveTo rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden color spacing w kern position sz szCs highlight u effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath rPrChange');
const PPR = order('pStyle keepNext keepLines pageBreakBefore framePr widowControl numPr suppressLineNumbers pBdr shd tabs suppressAutoHyphens kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN bidi adjustRightInd snapToGrid spacing ind contextualSpacing mirrorIndents suppressOverlap jc textDirection textAlignment textboxTightWrap outlineLvl divId cnfStyle rPr sectPr pPrChange');

interface Rel { type: string; target: string; external: boolean }
interface Style { heading: number; numId?: string; level: number }
interface Source { zip: Zip; main: string; dir: string; text: string; head: string; tail: string; rels: Map<string, Rel>; styles: Map<string, Style>; nums: Map<string, Numbers>; slots: number }

const val = (e: El | undefined) => e?.at['w:val'];
/** A style or list number as the editor uses it: one too long to be real is left to the file. */
const named = (v: string | undefined) => (v !== undefined && v.length <= LIMITS.name ? v : undefined);
/** What a table of our own says for a word from a file, which may also be the name of something every object has. */
const own = <T>(table: Record<string, T>, key: string): T | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);
const on = (e: El | undefined) => (e ? !['0', 'false', 'off', 'none'].includes(val(e) ?? '') : undefined);
const near = (dir: string, target: string) => {
  const out: string[] = [];
  for (const s of (target.startsWith('/') ? target.slice(1) : dir + target).split('/')) if (s === '..') out.pop(); else if (s && s !== '.') out.push(s);
  return out.join('/');
};
const folder = (name: string) => name.slice(0, name.lastIndexOf('/') + 1);
const relsOf = (name: string) => `${folder(name)}_rels/${name.slice(folder(name).length)}.rels`;
/** Marks that may stand between paragraphs. They are not shown and do not keep two paragraphs apart. */
const BETWEEN = new Set(['bookmarkStart', 'bookmarkEnd', 'commentRangeStart', 'commentRangeEnd', 'permStart', 'permEnd', 'proofErr', 'moveFromRangeStart', 'moveFromRangeEnd', 'moveToRangeStart', 'moveToRangeEnd',
  ...['Ins', 'Del', 'MoveFrom', 'MoveTo'].flatMap((n) => [`customXml${n}RangeStart`, `customXml${n}RangeEnd`])].map((n) => `w:${n}`));

function readRels(zip: Zip, name: string): Map<string, Rel> {
  const data = part(zip, name), out = new Map<string, Rel>();
  if (data) for (const r of parseXml(xmlText(data, name), name).kids) out.set(r.at.Id, { type: (r.at.Type ?? '').split('/').pop()!, target: r.at.Target ?? '', external: r.at.TargetMode === 'External' });
  return out;
}

export function openDocx(bytes: Uint8Array, name: string, zip = readZip(bytes)): DocModel {
  for (const e of zip.entries) if (/\.(xml|rels|vml)$/i.test(e.name)) guard(e.data);
  const start = [...readRels(zip, '_rels/.rels').values()].find((r) => r.type === 'officeDocument');
  const main = near('', start?.target ?? 'word/document.xml'), dir = folder(main);
  const data = part(zip, main);
  if (!data || !part(zip, '[Content_Types].xml')) throw damaged('it has no main text', '冇正文');
  const text = xmlText(data, main), root = parseXml(text, main), body = kid(root, 'w:body');
  if (!body || ![W, 'http://purl.oclc.org/ooxml/wordprocessingml/main'].includes(root.at['xmlns:w'])) throw new DocError('This Word document is written in a way this editor cannot change safely.', '呢份 Word 文件嘅寫法，呢個編輯器冇辦法安全咁改。');
  const source: Source = { zip, main, dir, text, head: '', tail: '', rels: readRels(zip, relsOf(main)), styles: new Map(), nums: new Map(), slots: 0 };
  const side = (type: string, usual: string) => { const r = [...source.rels.values()].find((x) => x.type === type); const n = near(dir, r?.target ?? usual); const d = part(zip, n); return d ? { text: xmlText(d, n), name: n } : null; };
  const styles = side('styles', 'styles.xml');
  if (styles) for (const s of parseXml(styles.text, styles.name).kids) if (s.name === 'w:style') {
    const id = named(s.at['w:styleId']) ?? '', p = kid(s, 'w:pPr'), numPr = kid(p, 'w:numPr');
    const h = /^heading ([1-6])$/i.exec(val(kid(s, 'w:name')) ?? '') ?? /^Heading([1-6])$/.exec(id ?? '');
    const outline = Number(val(kid(p, 'w:outlineLvl')) ?? 9);
    if (id) source.styles.set(id, { heading: h ? +h[1] : outline < 6 ? outline + 1 : 0, numId: named(val(kid(numPr, 'w:numId'))), level: Number(val(kid(numPr, 'w:ilvl')) ?? 0) });
  }
  const numbering = side('numbering', 'numbering.xml');
  if (numbering) readNumbering(source, parseXml(numbering.text, numbering.name));
  const model: DocModel = { kind: 'docx', name, blocks: [], notes: notes(zip, source), nextId: 1, source };
  const kids = body.kids.filter((k, i) => !(k.name === 'w:sectPr' && i === body.kids.length - 1));
  const read = blocksOf(model, text, kids, body.open, 0);
  model.blocks = read.blocks;
  source.head = text.slice(0, body.open);
  source.tail = text.slice(read.at);
  return model;
}

const counted = (v: string | undefined, usual: number) => Math.min(32767, Math.max(0, Math.floor(Number(v ?? usual)) || 0));
function levelOf(l: El, i: number): Level {
  const restart = val(kid(l, 'w:lvlRestart'));
  return {
    as: wordNumber(val(kid(l, 'w:numFmt')) ?? 'decimal'), text: (kid(l, 'w:lvlText') ? val(kid(l, 'w:lvlText')) ?? '' : `%${i + 1}.`).slice(0, LIMITS.font),
    start: counted(val(kid(l, 'w:start')), 1), ...(restart !== undefined && { restart: counted(restart, 0) }), ...(on(kid(l, 'w:isLgl')) && { legal: true }),
  };
}
/** The levels given inside an abstract list or an override, laid over those given. */
function levelsOf(e: El, levels: Level[]): Level[] {
  for (const l of e.kids) { const i = Number(l.at['w:ilvl']); if (l.name === 'w:lvl' && i >= 0 && i < 9) levels[i] = levelOf(l, i); }
  return levels;
}
const plainLevels = (): Level[] => Array.from({ length: 9 }, (_, i) => ({ as: 'dec', text: `%${i + 1}.`, start: 1 }));

/** Lists made from one abstract list count on together. One may take its levels from a list style. */
function readNumbering(source: Source, top: El) {
  const abstract = new Map<string, El>(), styled = new Map<string, El>(), read = new Map<string, Level[]>();
  for (const a of top.kids) if (a.name === 'w:abstractNum') {
    abstract.set(a.at['w:abstractNumId'], a);
    const style = val(kid(a, 'w:styleLink'));
    if (style) styled.set(style, a);
  }
  for (const n of top.kids) if (n.name === 'w:num') {
    const id = val(kid(n, 'w:abstractNumId')) ?? '';
    let levels = read.get(id);
    if (!levels) {
      const own = abstract.get(id), link = val(kid(own, 'w:numStyleLink'));
      const from = link ? styled.get(link) ?? own : own;
      read.set(id, (levels = from ? levelsOf(from, plainLevels()) : plainLevels()));
    }
    const starts: Record<number, number> = {};
    for (const o of n.kids) if (o.name === 'w:lvlOverride') {
      const i = Number(o.at['w:ilvl']), start = val(kid(o, 'w:startOverride'));
      if (!(i >= 0 && i < 9)) continue;
      if (start !== undefined) starts[i] = counted(start, 1);
      if (kid(o, 'w:lvl')) levels = levelsOf(o, levels.slice());
    }
    source.nums.set(n.at['w:numId'], Object.freeze({ key: `word ${id}`, levels, ...(Object.keys(starts).length && { from: { id: n.at['w:numId'], starts } }) }));
  }
}

function notes(zip: Zip, s: Source): string[] {
  const out: string[] = [];
  const found = (re: RegExp) => zip.entries.filter((e) => re.test(e.name)).map((e) => e.name);
  const say = (names: string[], en: string, yue: string) => { if (names.length) out.push(new DocError(`${en}: ${names.join(', ')}`, `${yue}：${names.join('、')}`).message); };
  say(found(/vbaProject\.bin$|vbaData\.xml$/i), 'This document has macros. They are kept and never run', '呢份文件有巨集。會原封保留，永遠唔會執行');
  say(found(/(embeddings|activeX)\//i), 'Embedded objects are kept and never opened', '嵌入物件會保留，唔會打開');
  say([...s.rels.values()].filter((r) => r.external && r.type !== 'hyperlink').map((r) => r.target.slice(0, 200)), 'Things kept elsewhere are never loaded', '放喺其他地方嘅嘢唔會載入');
  return out;
}

/* ---------- reading ---------- */

/** The blocks among some elements. Marks between them travel with the block that follows. `at` is where the last ends. */
function blocksOf(model: DocModel, s: string, kids: El[], from: number, depth: number) {
  const blocks: Block[] = [];
  let at = from;
  for (const k of kids) {
    if (BETWEEN.has(k.name)) continue;
    blocks.push(block(model, s, k, s.slice(at, k.start), depth));
    at = k.end;
  }
  return { blocks, at };
}

function block(model: DocModel, s: string, e: El, before: string, depth: number): Block {
  if (e.name === 'w:p') return paragraphOf(model, s, e, before);
  if (e.name === 'w:tbl' && fits(model.source, e, depth)) return tableOf(model, s, e, before, depth + 1);
  const words = lined(said(s, e));
  return sealed({ type: 'kept', id: model.nextId++, label: e.name === 'w:tbl' ? 'Table' : words || e.name === 'w:sdt' ? 'Content control' : '', text: words, keep: { src: slice(s, e), before } });
}

function lookOf(rPr: El | undefined): Look {
  const look: Look = {};
  if (!rPr) return look;
  const flag = (k: 'bold' | 'italic' | 'strike', n: string) => { const v = on(kid(rPr, n)); if (v !== undefined) look[k] = v; };
  flag('bold', 'w:b'); flag('italic', 'w:i'); flag('strike', 'w:strike');
  const raise = val(kid(rPr, 'w:vertAlign'));
  if (raise) look.script = raise === 'superscript' ? 'super' : raise === 'subscript' ? 'sub' : 'none';
  const u = kid(rPr, 'w:u');
  if (u) look.underline = (val(u) ?? 'none') !== 'none';
  const color = val(kid(rPr, 'w:color')), hi = val(kid(rPr, 'w:highlight')), fill = kid(rPr, 'w:shd')?.at['w:fill'];
  if (/^[0-9a-f]{6}$/i.test(color ?? '')) look.color = color!.toUpperCase();
  if (Object.hasOwn(HIGHLIGHT, hi ?? '')) look.highlight = HIGHLIGHT[hi!]; else if (/^[0-9a-f]{6}$/i.test(fill ?? '')) look.highlight = fill!.toUpperCase();
  const fonts = kid(rPr, 'w:rFonts'), font = fonts?.at['w:ascii'] ?? fonts?.at['w:hAnsi'], size = Number(val(kid(rPr, 'w:sz')));
  if (font && font.length <= LIMITS.font) look.font = font;
  if (size > 0) look.size = size / 2;
  return look;
}

function propsOf(source: Source, pPr: El | undefined) {
  const style = source.styles.get(val(kid(pPr, 'w:pStyle')) ?? '');
  const outline = Number(val(kid(pPr, 'w:outlineLvl')) ?? 9);
  const numPr = kid(pPr, 'w:numPr');
  const numId = named(val(kid(numPr, 'w:numId'))) ?? style?.numId;
  const level = Math.min(8, Math.max(0, Math.floor(Number(val(kid(numPr, 'w:ilvl')) ?? style?.level ?? 0)) || 0));
  const list: List | null = numId && numId !== '0' ? { kind: source.nums.get(numId)?.levels[level]?.as === 'blt' ? 'bullet' : 'number', level } : null;
  const jc = val(kid(pPr, 'w:jc')) ?? '';
  const align = own<Paragraph['align']>({ left: 'left', start: 'left', center: 'center', right: 'right', end: 'right', both: 'justify' }, jc) ?? '';
  return { heading: outline < 6 ? outline + 1 : style?.heading ?? 0, list, align, pageBreakBefore: !!on(kid(pPr, 'w:pageBreakBefore')), numId, styleList: !!style?.numId, num: list ? source.nums.get(numId!) : undefined };
}

const tag = (s: string, e: El) => s.slice(e.start, e.open).replace(/\/>$/, '>');
const kept = (s: string, xml: string, label: string, e: El, link?: string): Inline => ({ type: 'kept', label, text: ['w:del', 'w:moveFrom'].includes(e.name) ? '' : lined(said(s, e)), keep: { xml }, ...(link !== undefined && { link }) });
const LABEL: Record<string, string> = { 'w:ins': 'Tracked insertion', 'w:moveTo': 'Tracked insertion', 'w:del': 'Tracked deletion', 'w:moveFrom': 'Tracked deletion', 'w:commentRangeStart': 'Comment', 'w:commentRangeEnd': 'Comment', 'w:commentReference': 'Comment', 'w:footnoteReference': 'Footnote', 'w:endnoteReference': 'Endnote', 'w:fldSimple': 'Field', 'w:sdt': 'Content control', 'w:object': 'Embedded object', 'w:pict': 'Drawing', 'w:drawing': 'Drawing', 'm:oMath': 'Formula', 'm:oMathPara': 'Formula', 'mc:AlternateContent': 'Drawing', 'w:sym': 'Symbol' };

function paragraphOf(model: DocModel, s: string, p: El, before: string): Paragraph {
  const source = model.source as Source, pPr = kid(p, 'w:pPr');
  const { numId, styleList, num, ...props } = propsOf(source, pPr);
  const inlines: Inline[] = [];
  const children = p.kids.filter((k) => k !== pPr);
  const fld = (e: El, type: string) => every(e, 'w:fldChar').filter((f) => f.at['w:fldCharType'] === type).length;
  // How many field starts are open after each child, and for each the first place where no more are than before it.
  // Worked out once, so very many starts that are never closed cost no more than any other runs.
  const opened = children.map((c) => fld(c, 'begin') - fld(c, 'end'));
  const depth = [0];
  for (const n of opened) depth.push(depth[depth.length - 1] + n);
  const closes: number[] = [], waiting: number[] = [];
  for (let j = children.length; j >= 0; j--) {
    while (waiting.length && depth[waiting[waiting.length - 1]] > depth[j]) waiting.pop();
    if (waiting.length) closes[j] = waiting[waiting.length - 1] - 1;
    waiting.push(j);
  }
  for (let i = 0; i < children.length; i++) {
    const c = children[i];
    if (opened[i] > 0) {
      // A field spread over several runs is one thing: taking a piece of it away would break it.
      const j = closes[i];
      if (j !== undefined) {
        const whole = children.slice(i, j + 1);
        inlines.push({ type: 'kept', label: 'Field', text: lined(whole.map((e) => said(s, e)).join('')), keep: { xml: s.slice(c.start, children[j].end) } });
        i = j;
        continue;
      }
      inlines.push(kept(s, slice(s, c), 'Field', c));
      continue;
    }
    if (c.name === 'w:r') { if (fld(c, 'begin') || fld(c, 'end') || fld(c, 'separate') || deep(c, 'w:instrText')) inlines.push(kept(s, slice(s, c), 'Field', c)); else run(model, s, c, inlines); continue; }
    if (c.name === 'w:hyperlink' && c.kids.length && c.kids.every((r) => r.name === 'w:r' && !deep(r, 'w:fldChar') && !deep(r, 'w:instrText'))) {
      const rel = source.rels.get(c.at['r:id']);
      const href = rel ? rel.target + (c.at['w:anchor'] ? `#${c.at['w:anchor']}` : '') : c.at['w:anchor'] ? `#${c.at['w:anchor']}` : '';
      // A link too long to be a real one is kept whole.
      if (href.length > LIMITS.link) { inlines.push(kept(s, slice(s, c), '', c)); continue; }
      const link = { open: tag(s, c), href, key: c.start };
      const from = inlines.length;
      for (const r of c.kids) run(model, s, r, inlines);
      for (const piece of inlines.slice(from)) { piece.link = href; piece.keep = { ...piece.keep, link, ...(piece.type === 'kept' && { wrapped: true }) }; }
      continue;
    }
    inlines.push(kept(s, slice(s, c), own(LABEL, c.name) ?? '', c));
  }
  return sealed({ type: 'paragraph', id: model.nextId++, ...props, inlines, keep: { src: slice(s, p), before, open: tag(s, p), pPr: pPr ? slice(s, pPr) : '', sect: ((x) => (x ? slice(s, x) : ''))(kid(pPr, 'w:sectPr')), was: { ...props }, numId, styleList, num } });
}

function run(model: DocModel, s: string, r: El, out: Inline[]) {
  const rPr = kid(r, 'w:rPr'), raw = rPr ? slice(s, rPr) : '', look = lookOf(rPr);
  let words: (Inline & { type: 'text' }) | null = null;
  // What came from one run goes back into one run, so its properties are written once.
  const open = tag(s, r);
  const keep: { r: string; run: number; open?: string; lit?: boolean } = { r: raw, run: r.start, ...(open !== '<w:r>' && { open }) };
  for (const c of r.kids) {
    if (c === rPr) continue;
    // A hyphen that never breaks a line is an element of its own in Word. Here it is its letter, among the others.
    if (c.name === 'w:t' || c.name === 'w:noBreakHyphen') {
      const t = c.name === 'w:t' ? textOf(s, c) : '\u2011';
      // One that the file wrote as a letter stays a letter when the run is written again.
      if (c.name === 'w:t' && t.includes('\u2011')) keep.lit = true;
      if (words) words.text += t; else out.push(words = { type: 'text', text: t, ...look, keep });
      continue;
    }
    words = null;
    const type = c.at['w:type'];
    if (c.name === 'w:tab') out.push({ type: 'tab', ...look, keep });
    else if (c.name === 'w:br' && (type === 'page' || !type || type === 'textWrapping')) out.push({ type: 'break', page: type === 'page', ...look, keep: { ...keep, br: slice(s, c) } });
    else if (c.name === 'w:drawing' && deep(c, 'a:blip')) { const found = picture(model.source, s, c, raw); Object.assign(found.keep!, { run: r.start, open: keep.open }); out.push(found); }
    else { const other = kept(s, slice(s, c), own(LABEL, c.name) ?? '', c); other.keep = { ...other.keep, ...keep }; out.push(other); }
  }
}

function picture(source: Source, s: string, d: El, raw: string): Picture {
  const blip = deep(d, 'a:blip'), extent = deep(d, 'wp:extent'), doc = deep(d, 'wp:docPr');
  const rid = blip.at['r:embed'], rel = source.rels.get(rid ?? blip.at['r:link']);
  const data = rid && rel && !rel.external && rel.target.length <= LIMITS.link ? part(source.zip, near(source.dir, rel.target)) : undefined;
  const info = data && sniff(data);
  const shown = { width: Math.round(Number(extent?.at.cx ?? 0) / EMU) || info?.width || 100, height: Math.round(Number(extent?.at.cy ?? 0) / EMU) || info?.height || 100, alt: doc?.at.descr ?? '' };
  return { type: 'image', data: info ? data! : null, mime: info?.mime ?? '', ...shown, ...(rel?.external && { remote: rel.target.slice(0, 500) }), keep: { r: raw, xml: slice(s, d), was: shown } };
}

/** The words an element shows. Of two forms of one thing (a text box and its older drawing) only one is read. */
function said(s: string, e: El): string {
  if (e.name === 'w:t') return textOf(s, e);
  // What else puts something on the page, so that the words around it do not run together. A tab stop that is only
  // set (it says where) is not a tab, and words moved away are not here.
  if (e.name === 'w:noBreakHyphen') return '\u2011';
  if (e.name === 'w:br' || e.name === 'w:cr') return '\n';
  if (e.name === 'w:ptab' || (e.name === 'w:tab' && !e.at['w:val'])) return '\t';
  if (e.name === 'w:del' || e.name === 'w:moveFrom') return '';
  const one = e.name === 'mc:AlternateContent' ? kid(e, 'mc:Choice') ?? kid(e, 'mc:Fallback') : undefined;
  const inside = (one ? [one] : e.kids).map((k) => said(s, k)).join('');
  // A paragraph and a table row each end their line, a cell ends with a tab, and a list item has its bullet.
  if (e.name === 'w:p') return `${inside && ![undefined, '0'].includes(val(kid(kid(kid(e, 'w:pPr'), 'w:numPr'), 'w:numId'))) ? '• ' : ''}${inside}${LINE}`;
  if (e.name === 'w:tc') return `${ended(inside, LINE)}\t`;
  if (e.name === 'w:tr') return `${ended(inside, '\t')}${LINE}`;
  return inside;
}

/** What a wrapper holds its rows or cells in. */
const inner = (e: El) => (e.name === 'w:sdt' ? kid(e, 'w:sdtContent') : e.name === 'w:customXml' ? e : undefined);

/** The rows of a table, or the cells of a row, also those inside content controls and custom XML. */
function within(s: string, parent: El, name: string) {
  const known = new Map<El, boolean>();
  const holds = (e: El): boolean => {
    let yes = known.get(e);
    if (yes === undefined) known.set(e, (yes = !!inner(e)?.kids.some((k) => k.name === name || holds(k))));
    return yes;
  };
  const items: { el: El; wraps: Wrap[]; before: string }[] = [];
  let loose: string[] = [];
  const take = () => { const t = loose.join(''); loose = []; return t; };
  const walk = (kids: El[], wraps: Wrap[]) => {
    for (const k of kids) {
      if (k.name === name) items.push({ el: k, wraps, before: take() });
      else if (holds(k)) {
        const box = inner(k)!;
        const wrap: Wrap = { key: k.start, open: s.slice(k.start, box.open), close: s.slice(box.close, k.end), before: take(), tail: '' };
        walk(box.kids, [...wraps, wrap]);
        wrap.tail = take();
      // A row's own properties are written from the row.
      } else if (wraps.length || (k.name !== 'w:trPr' && k.name !== 'w:tblPrEx')) loose.push(slice(s, k));
    }
  };
  walk(parent.kids, []);
  return { items, rest: take() };
}

const whole = (v: string | undefined, least: number) => Math.min(LIMITS.columns + 1, Math.max(least, Math.floor(Number(v ?? least)) || least));
/** Whether a table is small enough to be edited. One that is not is kept as it is. */
function fits(source: Source, t: El, depth: number): boolean {
  if (depth >= LIMITS.nested) return false;
  const rows = within('', t, 'w:tr').items;
  let widest = 0;
  for (const { el } of rows) {
    const trPr = kid(el, 'w:trPr');
    let width = whole(val(kid(trPr, 'w:gridBefore')), 0) + whole(val(kid(trPr, 'w:gridAfter')), 0);
    for (const { el: tc } of within('', el, 'w:tc').items) width += whole(val(kid(kid(tc, 'w:tcPr'), 'w:gridSpan')), 1);
    widest = Math.max(widest, width);
  }
  const size = widest * rows.length;
  if (widest > LIMITS.columns || source.slots + size > LIMITS.slots) return false;
  source.slots += size;
  return true;
}

function tableOf(model: DocModel, s: string, t: El, before: string, depth: number): Table {
  const found = within(s, t, 'w:tr');
  // What stands in front of the first row is the table's own.
  let head = found.rest;
  if (found.items.length) {
    const first = found.items[0].wraps[0] ?? found.items[0];
    head = first.before;
    first.before = '';
  }
  const rows: Row[] = found.items.map(({ el: tr, wraps, before: front_ }) => {
    const inside = within(s, tr, 'w:tc');
    const top = tr.kids.filter((k) => k.name === 'w:trPr' || k.name === 'w:tblPrEx').map((k) => slice(s, k)).join('');
    const cells: Cell[] = inside.items.map(({ el: tc, wraps: around, before: between }) => {
      const tcPr = kid(tc, 'w:tcPr');
      const read = blocksOf(model, s, tc.kids.filter((k) => k !== tcPr), tcPr?.end ?? tc.open, depth);
      const rest = s.slice(read.at, tc.close), last = read.blocks[read.blocks.length - 1];
      if (rest && last) last.keep!.after = rest;
      const span = whole(val(kid(tcPr, 'w:gridSpan')), 1);
      return { blocks: read.blocks, ...(span > 1 && { span }), keep: { open: tag(s, tc), tcPr: tcPr ? slice(s, tcPr) : '', before: between, wraps: around, span } };
    });
    const trPr = kid(tr, 'w:trPr'), front = whole(val(kid(trPr, 'w:gridBefore')), 0), back = whole(val(kid(trPr, 'w:gridAfter')), 0);
    if (front && cells[0]) cells[0].skip = front;
    return { cells, ...(back && { skip: back }), keep: { open: tag(s, tr), head: top, after: inside.rest, before: front_, wraps, front, back, bare: !cells.length } };
  });
  const grid = kid(t, 'w:tblGrid'), at = grid ? head.indexOf(slice(s, grid)) : -1;
  const table: Table = sealed({ type: 'table', id: model.nextId++, rows, keep: { src: slice(s, t), before, open: tag(s, t), head, after: found.items.length ? found.rest : '', grid: at < 0 ? null : [at, grid!.end - grid!.start] } });
  table.keep!.cols = tableWidth(table);
  return table;
}
/* ---------- writing ---------- */

const highest = (text: string, re: RegExp) => { let n = 0; for (const m of text.matchAll(re)) if (m[1].length < 10) n = Math.max(n, Number(m[1])); return n; };

/** What a save adds to the package: relationships, pictures, styles and numbering, each only when needed. */
class Extra {
  changes = new Map<string, Uint8Array>();
  private texts = new Map<string, string>();
  private lists = new Map<string, string>();
  private headings = new Map<number, string>();
  private made = 0;
  private drawing: number;
  constructor(private s: Source) { this.drawing = highest(s.text, /<wp:docPr\b[^<>]*?\sid="(\d+)"/g); }
  private read(name: string, empty: string) { return this.texts.get(name) ?? (part(this.s.zip, name) ? xmlText(part(this.s.zip, name)!, name) : empty); }
  private write(name: string, text: string) { this.texts.set(name, text); this.changes.set(name, new TextEncoder().encode(text)); }
  private unused(stem: string, ext: string) { let n = 1; while (part(this.s.zip, `${stem}${n}${ext}`) || this.changes.has(`${stem}${n}${ext}`)) n++; return `${stem}${n}${ext}`; }
  rel(type: string, target: string, external = false) {
    const name = relsOf(this.s.main), text = this.read(name, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${NS}/package/2006/relationships"></Relationships>`);
    let id = '';
    do id = `rIdMs${++this.made}`; while (text.includes(`"${id}"`));
    this.write(name, append(text, `<Relationship Id="${id}" Type="${REL}${type}" Target="${esc(target)}"${external ? ' TargetMode="External"' : ''}/>`));
    return id;
  }
  private type(add: string, has: (t: string) => boolean) { const t = this.read('[Content_Types].xml', ''); if (!has(t)) this.write('[Content_Types].xml', append(t, add)); }
  picture(i: Picture): string {
    const info = i.data && sniff(i.data);
    if (!info) throw new DocError('Only PNG, JPEG, GIF, BMP and WebP pictures can be put in.', '只可以放 PNG、JPEG、GIF、BMP 同 WebP 圖片。');
    const ext = EXT[info.mime], name = this.unused(`${this.s.dir}media/image`, `.${ext}`);
    this.changes.set(name, i.data!);
    this.type(`<Default Extension="${ext}" ContentType="${info.mime}"/>`, (t) => new RegExp(`Extension="${ext}"`, 'i').test(t));
    const rid = this.rel('image', name.slice(this.s.dir.length)), id = ++this.drawing;
    const cx = Math.max(1, Math.round(i.width * EMU)), cy = Math.max(1, Math.round(i.height * EMU)), D = `${NS}/drawingml/2006`;
    return `<w:drawing><wp:inline xmlns:wp="${D}/wordprocessingDrawing" xmlns:a="${D}/main" xmlns:pic="${D}/picture" xmlns:r="${R}"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Picture ${id}" descr="${esc(i.alt)}"/><a:graphic><a:graphicData uri="${D}/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`;
  }
  private sidePart(kind: 'styles' | 'numbering') {
    const rel = [...this.s.rels.values()].find((r) => r.type === kind), name = near(this.s.dir, rel?.target ?? `${kind}.xml`);
    if (!part(this.s.zip, name) && !this.changes.has(name)) {
      this.write(name, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:${kind} xmlns:w="${W}"></w:${kind}>`);
      if (!rel) this.rel(kind, `${kind}.xml`);
      this.type(`<Override PartName="/${name}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${kind}+xml"/>`, (t) => t.includes(`"/${name}"`));
    }
    return { name, text: this.read(name, '') };
  }
  heading(n: number) {
    let id = this.headings.get(n) ?? [...this.s.styles].find(([, x]) => x.heading === n)?.[0];
    if (!id) {
      id = `Heading${n}`;
      const { name, text } = this.sidePart('styles');
      this.write(name, append(text, `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="heading ${n}"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${[36, 32, 28, 26, 24, 22][n - 1]}"/></w:rPr></w:style>`));
    }
    this.headings.set(n, id);
    return id;
  }
  list(list: List, old?: string): string {
    // The paragraph's own list still serves when its level there is of the kind asked for.
    if (old && this.s.nums.has(old) && (this.s.nums.get(old)!.levels[list.level]?.as === 'blt') === (list.kind === 'bullet')) return old;
    let id = this.lists.get(list.kind) ?? (list.kind === 'bullet' ? [...this.s.nums].find(([, n]) => n.levels[0].as === 'blt')?.[0] : undefined);
    if (!id) {
      const { name, text } = this.sidePart('numbering');
      const next = (re: RegExp) => highest(text, re) + 1;
      const a = next(/w:abstractNumId="(\d+)"/g);
      id = String(next(/w:numId="(\d+)"/g));
      const levels = Array.from({ length: 9 }, (_, l) => `<w:lvl w:ilvl="${l}"><w:start w:val="1"/><w:numFmt w:val="${list.kind === 'bullet' ? 'bullet' : ['decimal', 'lowerLetter', 'lowerRoman'][l % 3]}"/><w:lvlText w:val="${list.kind === 'bullet' ? '•' : `%${l + 1}.`}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (l + 1)}" w:hanging="360"/></w:pPr></w:lvl>`).join('');
      const abstract = `<w:abstractNum w:abstractNumId="${a}">${levels}</w:abstractNum>`;
      const first = text.search(/<w:num[\s>]/);
      const withAbstract = first < 0 ? append(text, abstract) : text.slice(0, first) + abstract + text.slice(first);
      this.write(name, append(withAbstract, `<w:num w:numId="${id}"><w:abstractNumId w:val="${a}"/></w:num>`));
    }
    this.lists.set(list.kind, id);
    return id;
  }
}

/** The children of a property element, by name, so single ones can be swapped and the rest left as written. */
function parts(raw: string): [string, string][] {
  return raw ? parseXml(raw, ['a property', '一項屬性']).kids.map((k) => [k.name, slice(raw, k)]) : [];
}
function joined(tagName: string, list: [string, string][], ranks: Map<string, number>) {
  const sorted = list.map((x, i) => [x, i] as const).sort((a, b) => (ranks.get(a[0][0]) ?? 999) - (ranks.get(b[0][0]) ?? 999) || a[1] - b[1]);
  return sorted.length ? `<${tagName}>${sorted.map(([x]) => x[1]).join('')}</${tagName}>` : '';
}

/** Run properties worked out once for each original and each look. */
const worked = new WeakMap<Extra, Map<string, Map<string, string>>>();
function runProps(extra: Extra, raw: string, look: Look): string {
  let all = worked.get(extra);
  if (!all) worked.set(extra, (all = new Map()));
  let own = all.get(raw);
  if (!own) all.set(raw, (own = new Map()));
  const key = JSON.stringify(look);
  let out = own.get(key);
  if (out === undefined) own.set(key, (out = rPrOf(raw, look)));
  return out;
}

function rPrOf(raw: string, look: Look): string {
  const was = lookOf(raw ? parseXml(raw, ['a property', '一項屬性']) : undefined);
  let list = parts(raw), changed = false;
  const swap = (names: string[], xml: [string, string][]) => { list = list.filter(([n]) => !names.includes(n)).concat(xml); changed = true; };
  const flag = (k: 'bold' | 'italic' | 'strike', ...names: string[]) => { if (look[k] !== was[k]) swap(names, look[k] === undefined ? [] : names.map((n) => [n, look[k] ? `<${n}/>` : `<${n} w:val="0"/>`])); };
  flag('bold', 'w:b', 'w:bCs'); flag('italic', 'w:i', 'w:iCs'); flag('strike', 'w:strike');
  if (look.underline !== was.underline) swap(['w:u'], look.underline === undefined ? [] : [['w:u', `<w:u w:val="${look.underline ? 'single' : 'none'}"/>`]]);
  const hex = (c?: string) => (/^[0-9a-f]{6}$/i.test(c ?? '') ? c!.toUpperCase() : undefined);
  if (look.script !== was.script) swap(['w:vertAlign'], look.script ? [['w:vertAlign', `<w:vertAlign w:val="${{ super: 'superscript', sub: 'subscript', none: 'baseline' }[look.script]}"/>`]] : []);
  if (look.color !== was.color) swap(['w:color'], hex(look.color) ? [['w:color', `<w:color w:val="${hex(look.color)}"/>`]] : []);
  if (look.highlight !== was.highlight) {
    const c = hex(look.highlight), named = Object.keys(HIGHLIGHT).find((k) => HIGHLIGHT[k] === c);
    swap(['w:highlight', 'w:shd'], !c ? [] : named ? [['w:highlight', `<w:highlight w:val="${named}"/>`]] : [['w:shd', `<w:shd w:val="clear" w:color="auto" w:fill="${c}"/>`]]);
  }
  if (look.font !== was.font) swap(['w:rFonts'], look.font ? [['w:rFonts', `<w:rFonts w:ascii="${esc(look.font)}" w:hAnsi="${esc(look.font)}" w:eastAsia="${esc(look.font)}" w:cs="${esc(look.font)}"/>`]] : []);
  if (look.size !== was.size) { const half = Math.round(Math.min(1638, Math.max(1, look.size || 0)) * 2); swap(['w:sz', 'w:szCs'], look.size ? [['w:sz', `<w:sz w:val="${half}"/>`], ['w:szCs', `<w:szCs w:val="${half}"/>`]] : []); }
  return changed ? joined('w:rPr', list, RPR) : raw;
}

function pPrOf(p: Paragraph, extra: Extra): string {
  const k = p.keep, was = k?.was ?? { heading: 0, list: null, align: '', pageBreakBefore: false };
  const raw: string = k?.pPr ?? '';
  let list = parts(raw), changed = false;
  const swap = (names: string[], xml: string[] = []) => { list = list.filter(([n]) => !names.includes(n)).concat(xml.map((x, i) => [names[i], x])); changed = true; };
  if (p.heading !== was.heading) {
    swap(['w:outlineLvl']);
    swap(['w:pStyle'], p.heading ? [`<w:pStyle w:val="${esc(extra.heading(Math.min(6, Math.max(1, p.heading | 0))))}"/>`] : []);
  }
  if (print(p.list) !== print(was.list)) {
    const level = Math.min(8, Math.max(0, p.list?.level ?? 0));
    const id = p.list ? extra.list({ kind: p.list.kind, level }, k?.numId) : k?.styleList ? '0' : '';
    swap(['w:numPr'], id ? [`<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${id}"/></w:numPr>`] : []);
  }
  if (p.align !== was.align) swap(['w:jc'], p.align ? [`<w:jc w:val="${p.align === 'justify' ? 'both' : ['left', 'center', 'right'].includes(p.align) ? p.align : 'left'}"/>`] : []);
  if (p.pageBreakBefore !== was.pageBreakBefore) swap(['w:pageBreakBefore'], p.pageBreakBefore ? ['<w:pageBreakBefore/>'] : []);
  const sect: string = k?.sect ?? '';
  if (sect !== (list.find(([n]) => n === 'w:sectPr')?.[1] ?? '')) swap(['w:sectPr'], sect ? [sect] : []);
  return changed ? joined('w:pPr', list, PPR) : raw;
}

const words = (t: string, lit?: boolean) => t.split(lit ? /([\t\n])/ : /([\t\n\u2011])/).map((x) => (x === '\t' ? '<w:tab/>' : x === '\n' ? '<w:br/>' : x === '\u2011' && !lit ? '<w:noBreakHyphen/>' : x ? `<w:t xml:space="preserve">${esc(x)}</w:t>` : '')).join('');

/** A picture's XML with a new size or description. */
function reshaped(xml: string, i: Picture, was: { width: number; height: number; alt: string }): string {
  return rewrite(xml, (e) => {
    const sized = (i.width !== was.width || i.height !== was.height) && (e.name === 'wp:extent' || e.name === 'a:ext') && 'cx' in e.at;
    const at = sized ? { ...e.at, cx: String(Math.max(1, Math.round(i.width * EMU))), cy: String(Math.max(1, Math.round(i.height * EMU))) }
      : i.alt !== was.alt && e.name === 'wp:docPr' ? { ...e.at, descr: i.alt } : null;
    // Only the opening tag is written again; what the element holds stays.
    if (!at) return;
    return openTagOf(e.name, at, e.close === e.end) + xml.slice(e.open, e.end);
  });
}

/** One inline: the run it came from, that run's properties, and what goes inside. With no properties it stands alone. */
type Piece = [run: number | undefined, rPr: string | null, xml: string, open?: string];
function inlineOf(i: Inline, extra: Extra): Piece {
  const raw: string = i.keep?.r ?? '', run: number | undefined = i.keep?.run;
  const open: string | undefined = i.keep?.open;
  if (i.type === 'kept') return run === undefined ? [undefined, null, i.keep!.xml] : [run, raw, i.keep!.xml, open];
  if (i.type === 'image') {
    let xml: string = i.keep?.xml ?? '';
    if (!xml) return [undefined, raw, extra.picture(i)];
    const was = i.keep!.was;
    if (i.width !== was.width || i.height !== was.height || i.alt !== was.alt) xml = reshaped(xml, i, was);
    return [run, raw, xml, open];
  }
  const { type, keep, link, ...rest } = i as Inline & { text?: string; page?: boolean };
  const { text, page, ...look } = rest as Look & { text?: string; page?: boolean };
  // A break keeps what else it says (which side it clears), while it is still the same kind of break.
  const br: string | undefined = i.type === 'break' && keep?.br && /w:type="page"/.test(keep.br) === i.page ? keep.br : undefined;
  return [run, runProps(extra, raw, look), i.type === 'text' ? words(i.text, i.keep?.lit) : i.type === 'tab' ? '<w:tab/>' : br ?? (i.page ? '<w:br w:type="page"/>' : '<w:br/>'), open];
}
function runsOf(list: Inline[], extra: Extra): string {
  const pieces = list.map((x) => inlineOf(x, extra));
  let out = '';
  pieces.forEach(([run, rPr, xml, open], n) => {
    if (rPr === null) { out += xml; return; }
    const joins = (other: Piece | undefined) => run !== undefined && other?.[0] === run && other[1] === rPr;
    out += `${joins(pieces[n - 1]) ? '' : `${open ?? '<w:r>'}${rPr}`}${xml}${joins(pieces[n + 1]) ? '' : '</w:r>'}`;
  });
  return out;
}

function paragraphXml(p: Paragraph, extra: Extra): string {
  let open: string = p.keep?.open ?? '<w:p>';
  if (p.keep?.copy) open = open.replace(/\sw14:(paraId|textId)="[^"]*"/g, '');
  let out = open + pPrOf(p, extra);
  for (let i = 0; i < p.inlines.length;) {
    const href = p.inlines[i].link || '';
    let j = i + 1, link = p.inlines[i].keep?.link;
    // Two links to one place that stand side by side stay two.
    while (j < p.inlines.length && (p.inlines[j].link || '') === href) {
      const other = p.inlines[j].keep?.link;
      if (link && other && link.key !== other.key) break;
      link ??= other;
      j++;
    }
    const group = p.inlines.slice(i, j);
    const inner = runsOf(group, extra);
    i = j;
    if (!href) out += inner;
    else if (link && link.href === href) out += `${link.open}${inner}</w:hyperlink>`;
    else {
      if (!safeLink(href)) throw new DocError(`This link is not allowed: ${href}`, `呢條連結唔准用：${href}`);
      const to = href.startsWith('#') ? `w:anchor="${esc(href.slice(1))}"` : `r:id="${extra.rel('hyperlink', href, true)}"`;
      // A link that was there keeps its tip and the rest; only where it leads is written anew.
      const rest = (link?.open ?? '<w:hyperlink>').slice('<w:hyperlink'.length, -1).replace(/\s(r:id|w:anchor)="[^"]*"/g, '');
      out += `<w:hyperlink${href.startsWith('#') || rest.includes('xmlns:r=') ? '' : ` xmlns:r="${R}"`} ${to}${rest}>${inner}</w:hyperlink>`;
    }
  }
  return `${out}</w:p>`;
}

/** The properties of a cell made to say how many columns it covers. */
function spanned(raw: string, span: number): string {
  const list = parts(raw).filter(([n]) => n !== 'w:gridSpan');
  if (span > 1) list.push(['w:gridSpan', `<w:gridSpan w:val="${span}"/>`]);
  return joined('w:tcPr', list, order(TCPR));
}

function tableXml(t: Table, extra: Extra): string {
  const k = t.keep, cols = tableWidth(t);
  const width = Math.floor(9000 / Math.max(1, cols));
  const grid = `<w:tblGrid>${`<w:gridCol w:w="${width}"/>`.repeat(cols)}</w:tblGrid>`;
  const border = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((n) => `<w:${n} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`).join('');
  let head: string = k?.head ?? `<w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${border}</w:tblBorders></w:tblPr>${grid}`;
  if (k?.grid && cols !== k.cols) head = head.slice(0, k.grid[0]) + grid + head.slice(k.grid[0] + k.grid[1]);
  // The columns where the row above has a cell merged downwards: only there can a cell carry one on.
  let above = new Set<number>();
  const filled = t.rows.filter((r) => r.cells.length || (r.keep?.bare && !r.keep.copy));
  /** The columns at which a row has a cell that carries on the one above it. Looked through once for each row. */
  const carried = new Map<Row, Set<number>>();
  const carries = (row: Row | undefined, at: number) => {
    if (!row) return false;
    let found = carried.get(row);
    if (!found) {
      carried.set(row, (found = new Set()));
      let x = 0;
      for (const c of row.cells) {
        x += c.skip ?? 0;
        if (!c.keep?.copy && /<w:vMerge\b(?![^<>]*restart)[^<>]*\/>/.test(c.keep?.tcPr ?? '')) found.add(x);
        x += c.span ?? 1;
      }
    }
    return found.has(at);
  };
  let n = -1;
  const rows = t.rows.map((r) => {
    // A row that lost its last cell goes; what stood beside its cells stays where the row was.
    if (!r.cells.length && !(r.keep?.bare && !r.keep.copy)) return { xml: r.keep && !r.keep.copy ? `${r.keep.before}${r.keep.after}` : '', wraps: r.keep?.wraps, copy: r.keep?.copy };
    n++;
    const own = r.keep && !r.keep.copy, merged = new Set<number>();
    let x = 0;
    const cells = r.cells.map((c) => {
      x += c.skip ?? 0;
      const span = c.span ?? 1;
      let tcPr: string = c.keep?.tcPr ?? `<w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>`;
      if (c.keep?.copy) tcPr = tcPr.replace(/<w:(vMerge|hMerge)\b[^<>]*\/>/g, '');
      // A new row in the middle of a tall cell is part of it.
      if (c.keep?.copy && above.has(x) && carries(filled[n + 1], x)) tcPr = joined('w:tcPr', [...parts(tcPr).filter(([name]) => name !== 'w:vMerge'), ['w:vMerge', '<w:vMerge/>']], order(TCPR));
      if (span !== (c.keep?.span ?? 1)) tcPr = spanned(tcPr, span);
      const down = /<w:vMerge\b[^<>]*\/>/.exec(tcPr)?.[0];
      if (down) { merged.add(x); if (!down.includes('restart') && !above.has(x)) tcPr = tcPr.replace(down, '<w:vMerge w:val="restart"/>'); }
      x += span;
      const last = c.blocks[c.blocks.length - 1];
      // A cell ends with a paragraph. A content control that stood at the end is one as far as this goes.
      const open_ = !last || last.type === 'table' || (last.type === 'kept' && /^<w:tbl[\s>]/.test(last.keep!.src));
      const xml = `${c.keep && !c.keep.copy ? c.keep.before : ''}${c.keep?.open ?? '<w:tc>'}${tcPr}${c.blocks.map((b) => blockXml(b, extra)).join('')}${open_ ? '<w:p/>' : ''}</w:tc>`;
      return { xml, wraps: c.keep?.wraps, copy: c.keep?.copy };
    });
    above = merged;
    let open: string = r.keep?.open ?? '<w:tr>', top: string = r.keep?.head ?? '';
    if (r.keep?.copy) open = open.replace(/\sw14:(paraId|textId)="[^"]*"/g, '');
    // The empty columns at either end of the row, where a column was taken from them.
    for (const [name, now, was] of [['gridBefore', r.cells[0]?.skip ?? r.keep?.front ?? 0, r.keep?.front ?? 0], ['gridAfter', r.skip ?? 0, r.keep?.back ?? 0]] as const)
      if (now !== was) top = top.replace(new RegExp(`<w:${name}\\b[^<>]*/>`), now ? `<w:${name} w:val="${now}"/>` : '');
    return { xml: `${own ? r.keep!.before : ''}${open}${top}${wrapped(cells)}${own ? r.keep!.after : ''}</w:tr>`, wraps: r.keep?.wraps, copy: r.keep?.copy };
  });
  return `${k?.open ?? '<w:tbl>'}${head}${wrapped(rows)}${k?.after ?? ''}</w:tbl>`;
}

function blockXml(b: Block, extra: Extra): string {
  const before = b.keep?.before ?? '';
  const xml = b.type === 'kept' || (unchanged(b) && b.keep!.src) ? b.keep!.src : b.type === 'table' ? tableXml(b, extra) : paragraphXml(b, extra);
  return before + xml + (b.keep?.after ?? '');
}

export function saveDocx(model: DocModel): Uint8Array {
  const s = model.source as Source, extra = new Extra(s);
  const body = model.blocks.map((b) => blockXml(b, extra)).join('');
  let text = s.head + body + s.tail;
  if (text !== s.text) {
    if (/<w:drawing|<w:hyperlink/.test(body) && /\sr:(id|embed)="/.test(body)) text = declare(text, { r: R });
    // What was written must read back as XML before it may replace the old text.
    parseXml(text, ['the written text', '寫出嚟嘅文字']);
    extra.changes.set(s.main, new TextEncoder().encode(text));
  }
  return writeZip(s.zip, extra.changes);
}
