// Rich text. The file is a stream of groups and control words, so it is cut at its paragraph ends: a paragraph that was
// not changed is copied byte for byte. Formatting carries on from one paragraph into the next, so a changed or removed
// paragraph leaves behind the same control words it had, and what follows looks as it did.
import { Align, Block, DocModel, Inline, Level, List, ListMark, Numbers, Look, Paragraph, Picture, Table, listMarks, safeLink, sealed, unchanged } from './model';
import { damaged, DocError, LIMITS, tooBig } from './limits';
import { sniff } from './picture';
import { pnNumber, richNumber } from './numerals';

interface Tok { t: 'group' | 'word' | 'sym' | 'text'; start: number; end: number; name: string; arg?: number; kids: Tok[] }
type Words = Record<string, string>;
/** The `{\\*\\pn ...}` group in force. It is given on a list's first item and holds for the ones after, until `\\pard`. */
interface Pn { raw: string; level: number; mark: ListMark }
/**
 * The settings in force. `snap` and `psnap` are copies of `c` and `p`, shared by everything written with them until a
 * word changes one. `tab` holds the words waiting for their tab stop and `side` the border the next border words belong
 * to. `size` and `stops` count the settings in `c` and `p`.
 */
interface Held { c: Words; p: Words; uc: number; snap?: Words; psnap?: Words; size: number; stops: number; tab?: string; side?: string; pn?: Pn }
/** A group does not copy the settings: what it changes is noted in `undo` and put back where the group ends. */
interface State extends Held { depth: number; undo: [Words, string, string | undefined][]; copied: number }
interface Source { raw: string; head: string; tail: string; restores: string[]; colors: (string | null)[]; fonts: Map<number, { name: string; page: number }>; page: number; headings: Map<number, number>; lists: Map<number, Numbers> }

const DEST = new Set('fonttbl colortbl stylesheet info listtable listoverridetable header headerl headerr headerf footer footerl footerr footerf footnote pict object field pntext pn bkmkstart bkmkend shp fldinst generator mmathPr pgdsctbl upr rsidtbl themedata datastore latentstyles xmlnstbl filetbl revtbl nonshppict listtext template shppict annotation atnid atnauthor xe tc'.split(' '));
const PARA = new Set('q li ri fi lin rin sb sa sl slmult sbauto saauto keep keepn intbl itap tx tqr tqc tqdec tldot tlhyph tlul ls ilvl outlinelevel s pagebb widctlpar nowidctlpar rtlpar ltrpar hyphpar noline contextualspace brdrt brdrb brdrl brdrr box brdrbtw brdrbar cbpat cfpat shading bghoriz bgvert bgfdiag bgbdiag bgcross bgdcross indmirror culi curi cufi lisa lisb pararsid nosnaplinegrid nooverflow nocwrap nocsnap toplinepunct subdocument level wrapdefault wrapalpha aspalpha aspnum faauto fahang facenter faroman favar fafixed adjustright nowwrap collapsed absw absh absnoovrlp phmrg phpg phcol pvmrg pvpg pvpara posx posnegx posxc posxi posxo posxl posxr posy posnegy posyil posyt posyc posyb posyin posyout abslock nowrap dxfrtext dfrmtxtx dfrmtxty overlay dropcapli dropcapt wraparound wraptight wrapthrough frmtxlrtb frmtxtbrl frmtxbtlr frmtxlrtbv frmtxtbrlv'.split(' '));
const SIDES = new Set('brdrt brdrb brdrl brdrr box brdrbtw brdrbar'.split(' '));
// How letters look. Only these are said again for a run of words: a word of a table, a section or the whole document that
// was written in front of a run would add a row or a section there. Every other word stays where the file has it.
const LETTERS = new Set('b i f fs cf cb cs v up dn super lang langfe langnp langfenp noproof kerning expnd expndtw charscalex caps scaps outl shad strike striked embo impr highlight chbrdr chshdng chcfpat chcbpat animtext accnone accdot acccomma acccircle accunderdot cchs cgrid g gcw gridtbl fittext nosectexpand horzvert twoinone webhidden ltrch loch fcs ab ai af afs acf acaps ascaps astrike aoutl ashad adn aup aexpnd aul auld auldb aulnone aulw alang rsid insrsid charrsid delrsid deleted revised revauth revdttm revauthdel revdttmdel crauth crdate mvf mvt mvauth mvdate'.split(' '));
const letters = (key: string) => LETTERS.has(key) || /^(ul|chbg)/.test(key);
// A word not known here is kept with the letters only when it ends with their group, and never when it builds a table,
// a section or a page.
const BUILDS = /^(tr|cl|ts|cell|nest|row|irow|lastrow|ltrrow|rtlrow|sect|ltrsect|rtlsect|sbk|cols|pg|line(mod|x|starts|ppage|cont|restart)|margmirror|gutter)/;
const CHARS: Record<string, string> = { emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', emspace: ' ', enspace: ' ', qmspace: ' ', zwj: '\u200d', zwnj: '\u200c', zwbo: '\u200b', zwnbo: '\u2060', ltrmark: '\u200e', rtlmark: '\u200f' };
// Words that stand for one thing at their place. They are kept there and say nothing about the letters after them.
const SIGNS: Record<string, string> = { chpgn: 'Field', chdate: 'Field', chtime: 'Field', chdpl: 'Field', chdpa: 'Field', chftn: 'Field', sectnum: 'Field', bin: 'Field', column: '', lbr: '', softline: '', softpage: '', softcol: '' };
const PAGES: Record<number, string> = { 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 65001: 'utf-8' };
const SETS: Record<number, number> = { 128: 932, 129: 949, 134: 936, 136: 950, 161: 1253, 162: 1254, 163: 1258, 177: 1255, 178: 1256, 186: 1257, 204: 1251, 222: 874, 238: 1250 };

const latin1 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return s; };

function parse(s: string): Tok {
  const root: Tok = { t: 'group', start: 0, end: 0, name: '', kids: [] };
  const stack = [root];
  const word = /\\([a-z]+)(-?\d{1,10})? ?/iy, plain = /[^\\{}\r\n]+/y;
  let count = 0, at = 0;
  const add = (t: 'word' | 'sym' | 'text' | 'group', end: number, name = '', arg?: number) => {
    if (++count > LIMITS.elements) throw tooBig('the number of parts in it', '入面嘅部件數目');
    const tok: Tok = { t, start: at, end, name, arg, kids: [] };
    stack[stack.length - 1].kids.push(tok);
    at = end;
    return tok;
  };
  while (at < s.length) {
    const c = s[at];
    if (c === '{') { if (stack.length > LIMITS.depth) throw tooBig('how deeply it is nested', '巢狀層數'); stack.push(add('group', at + 1)); }
    else if (c === '}') {
      if (stack.length === 1) throw damaged('it closes a group that was never opened', '閂咗一個冇開過嘅組');
      const g = stack.pop()!;
      g.end = ++at;
      const first = g.kids[0];
      g.name = first?.name === '*' ? '*' : first?.t === 'word' ? first.name : '';
      if (stack.length === 1) break;
    } else if (c === '\r' || c === '\n') at++;
    else if (c === '\\') {
      word.lastIndex = at;
      const w = word.exec(s);
      if (w) {
        const arg = w[2] === undefined ? undefined : Number(w[2]);
        if (w[1] === 'bin') {
          const end = word.lastIndex + (arg ?? 0);
          if (!(arg! >= 0) || end > s.length) throw damaged('it says it holds more data than it does', '報稱嘅資料多過實際有嘅');
          add('word', end, 'bin', arg);
        } else add('word', word.lastIndex, w[1], arg);
      } else if (s[at + 1] === "'") add('sym', at + 4, "'", parseInt(s.substr(at + 2, 2), 16) || 0);
      else if (s[at + 1] === '\r' || s[at + 1] === '\n') add('word', at + 2, 'par');
      else add('sym', Math.min(s.length, at + 2), s[at + 1] ?? '');
    } else { plain.lastIndex = at; plain.exec(s); add('text', plain.lastIndex); }
  }
  if (stack.length !== 1 || root.kids[0]?.t !== 'group' || root.kids[0].start !== 0 || root.kids[0].name !== 'rtf') throw damaged('it is not one complete rich text document', '唔係一份完整嘅富文字文件');
  return root.kids[0];
}

const destination = (g: Tok) => g.name === '*' || DEST.has(g.name);
const has = (g: Tok, names: string[]): boolean => g.kids.some((k) => (k.t === 'word' && names.includes(k.name)) || (k.t === 'group' && !destination(k) && has(k, names)));
const every = (g: Tok, name: string, out: Tok[] = []): Tok[] => { for (const k of g.kids) { if (k.t === 'word' && k.name === name) out.push(k); if (k.t === 'group') every(k, name, out); } return out; };

/** Words that switch one another off are one setting, so the last one said is the one written. */
function slot(name: string): string {
  if (/^q[lcrjd]$/.test(name)) return 'q';
  if (/^ul(?!c$)/.test(name)) return 'ul';
  if (name === 'super' || name === 'sub' || name === 'nosupersub') return 'super';
  if (name === 'up' || name === 'dn') return 'up';
  if (name === 'rtlch' || name === 'ltrch') return 'ltrch';
  if (name === 'loch' || name === 'hich' || name === 'dbch') return 'loch';
  if (name === 'rtlpar' || name === 'ltrpar') return 'ltrpar';
  if (name === 'widctlpar' || name === 'nowidctlpar') return 'widctlpar';
  if (/^fa(auto|hang|center|roman|var|fixed)$/.test(name)) return 'faauto';
  return name;
}
const fresh = (): State => ({ c: {}, p: {}, uc: 1, size: 0, stops: 0, depth: 0, undo: [], copied: 0 });
function put(state: State, words: Words, key: string, value: string) {
  const old = Object.prototype.hasOwnProperty.call(words, key) ? words[key] : undefined;
  if (old === value) return;
  if (old === undefined) { if (words === state.c) state.size++; else state.stops++; }
  if (state.depth) state.undo.push([words, key, old]);
  words[key] = value;
  if (words === state.c) state.snap = undefined; else state.psnap = undefined;
}
/** A copy for what is written with these settings. The copies of a whole document are counted together. */
function share(state: State, words: Words, size: number): Words {
  if ((state.copied += size + 1) > LIMITS.copied) throw tooBig('the number of settings its words ask for', '啲字要求嘅設定數目');
  // Frozen, so that everything written with it can go on sharing it: the editor does not copy what cannot change.
  return Object.freeze({ ...words });
}
const snap = (s: State) => (s.snap ??= share(s, s.c, s.size));
const psnap = (s: State) => (s.psnap ??= share(s, s.p, s.stops));
/** Runs `work` as the inside of a group: what it sets ends with it. */
function group(state: State, work: () => void) {
  // The copies in force are taken first, so that a group which changes nothing leaves them to be shared.
  const { c, p, uc, snap: was, psnap: pwas, size, stops, tab, side, pn } = state, mark = state.undo.length;
  let cSame = true, pSame = true;
  state.depth++;
  work();
  state.depth--;
  while (state.undo.length > mark) {
    const [words, key, old] = state.undo.pop()!;
    if (words === c) cSame = false; else if (words === p) pSame = false;
    if (old === undefined) delete words[key]; else words[key] = old;
  }
  // One taken inside the group, of settings it did not change, holds outside it too.
  const cNow = was ?? (cSame && state.c === c ? state.snap : undefined), pNow = pwas ?? (pSame && state.p === p ? state.psnap : undefined);
  Object.assign(state, { c, p, uc, snap: cNow, psnap: pNow, size, stops, tab, side, pn });
}
function apply(state: State, name: string, raw: string) {
  if (name === 'pard') { state.p = {}; state.psnap = undefined; state.stops = 0; state.tab = state.side = undefined; state.pn = undefined; return; }
  if (name === 'plain') { state.c = {}; state.snap = undefined; state.size = 0; state.side = undefined; return; }
  const key = slot(name);
  const word = raw.trimEnd();
  // Tab stops and borders come as several words, and one name many times over, so they are kept in their order.
  if (/^(tq|tl)/.test(name)) { if ((state.tab?.length ?? 0) < LIMITS.font) state.tab = (state.tab ?? '') + word; return; }
  if (name === 'tx' || name === 'tb') {
    put(state, state.p, word, (state.tab ?? '') + word);
    state.tab = undefined;
    if (state.stops > LIMITS.words) throw tooBig('the number of settings in force at once', '同一時間生效嘅設定數目');
    return;
  }
  if (SIDES.has(name)) { state.side = name; put(state, state.p, name, word); return; }
  if (/^(cl|tr)brdr/.test(name)) state.side = undefined;
  else if (name === 'chbrdr') state.side = name;
  else if (/^(brdr|brsp)/.test(name) && state.side) {
    const held = state.side === 'chbrdr' ? state.c : state.p;
    if ((held[state.side]?.length ?? 0) < LIMITS.link) put(state, held, state.side, (held[state.side] ?? '') + word);
    return;
  }
  if (PARA.has(key)) { put(state, state.p, key, word); return; }
  if (!letters(key) && (!state.depth || BUILDS.test(key))) return;
  // Rich text names have at most 32 letters, and a real document sets a few dozen of them at once.
  if (key.length > 32) return;
  if (!Object.prototype.hasOwnProperty.call(state.c, key) && state.size >= LIMITS.words) throw tooBig('the number of settings in force at once', '同一時間生效嘅設定數目');
  put(state, state.c, key, word);
}
const numberOf = (w: string | undefined) => (w === undefined ? undefined : Number(/-?\d+$/.exec(w)?.[0] ?? 1));
const destinationName = (k: Tok) => (k.t !== 'group' ? '' : k.name === '*' ? k.kids[1]?.name ?? '' : k.name);

/** The words inside a small group, such as what stands before a list's number. */
function wordsIn(src: Source, g: Tok | undefined): string {
  let out = '';
  let bytes: number[] = [], skip = 0, uc = 1;
  const flush = () => { if (!bytes.length) return; try { out += new TextDecoder(PAGES[src.page] ?? `windows-${src.page}`).decode(new Uint8Array(bytes)); } catch { out += String.fromCharCode(...bytes); } bytes = []; };
  for (const k of g?.kids ?? []) {
    if (bytes.length + out.length > 32) break;
    // After a `\u` come `uc` bytes that stand for the same letter, for readers that do not know it.
    if (k.t === 'text') for (let i = k.start; i < k.end && bytes.length <= 32; i++) { if (skip) skip--; else bytes.push(src.raw.charCodeAt(i)); }
    else if (k.t === 'sym' && k.name === "'") { if (skip) skip--; else bytes.push(k.arg!); }
    else if (k.t === 'word' && k.name === 'uc') uc = Math.max(0, k.arg ?? 1);
    else if (k.t === 'word' && k.name === 'u') { flush(); out += String.fromCharCode((k.arg ?? 0) & 0xffff); skip = uc; }
  }
  flush();
  return out.slice(0, 32);
}

function pnOf(src: Source, g: Tok): Pn {
  const word = (re: RegExp) => g.kids.find((k) => k.t === 'word' && re.test(k.name));
  const part = (name: string) => wordsIn(src, g.kids.find((k) => k.t === 'group' && k.name === name));
  const as: ListMark['as'] = word(/^pnlvlblt$/) ? 'blt' : word(/^pnlvlcont$/) ? 'none' : pnNumber(g.kids.filter((k) => k.t === 'word').map((k) => k.name));
  const level = Math.min(8, Math.max(0, (word(/^pnlvl$/)?.arg ?? 1) - 1));
  const start = Math.min(32767, Math.max(1, word(/^pnstart$/)?.arg ?? 1));
  // One too long to be real is not written again on each item.
  return { raw: g.end - g.start <= LIMITS.link ? src.raw.slice(g.start, g.end) : '', level, mark: { as, before: part('pntxtb'), after: part('pntxta'), start } };
}

/** The settings of a paragraph at its end. */
interface Ended { p: Words; pn?: Pn }
function lookOf(src: Source, c: Words): Look {
  const look: Look = {};
  const flag = (k: 'bold' | 'italic' | 'strike', w: string) => { if (c[w]) look[k] = numberOf(c[w]) !== 0; };
  flag('bold', 'b'); flag('italic', 'i'); flag('strike', 'strike');
  if (c.super) look.script = c.super === '\\super' ? 'super' : c.super === '\\sub' ? 'sub' : 'none';
  if (c.ul) look.underline = c.ul !== '\\ulnone' && numberOf(c.ul) !== 0;
  const color = src.colors[numberOf(c.cf) ?? 0], back = src.colors[numberOf(c.highlight ?? c.chcbpat ?? c.cb) ?? 0];
  if (color) look.color = color;
  if (back) look.highlight = back;
  const font = src.fonts.get(numberOf(c.f) ?? -1), size = numberOf(c.fs);
  if (font) look.font = font.name;
  if (size) look.size = size / 2;
  return look;
}

export function openRtf(bytes: Uint8Array, name: string): DocModel {
  if (bytes.length > LIMITS.rtf) throw tooBig('its size', '檔案大小');
  const raw = latin1(bytes), root = parse(raw);
  const source: Source = { raw, head: '', tail: '', restores: [], colors: [], fonts: new Map(), page: 1252, headings: new Map(), lists: new Map() };
  tables(source, root);
  const model: DocModel = { kind: 'rtf', name, blocks: [], notes: notes(raw), nextId: 1, source };
  const starts = root.kids.findIndex((k) => (k.t === 'text') || ['pn', 'pntext', 'listtext', 'field', 'pict', 'shppict'].includes(destinationName(k)) || (k.t === 'sym' && k.name !== '*') || (k.t === 'word' && (['pard', 'par', 'trowd', 'tab', 'line', 'page', 'u'].includes(k.name) || Object.hasOwn(CHARS, k.name))) || (k.t === 'group' && !destination(k)));
  const body = starts < 0 ? root.kids.length : starts;
  const state = fresh();
  for (const k of root.kids.slice(0, body)) if (k.t === 'word') { if (k.name === 'uc') state.uc = k.arg ?? 1; else apply(state, k.name, raw.slice(k.start, k.end)); }
  const bodyStart = body < root.kids.length ? root.kids[body].start : root.end - 1;
  source.head = raw.slice(0, bodyStart);
  let from = bodyStart, segment: Tok[] = [], opaque = false;
  const close = (end: number, ended: boolean) => {
    const src = raw.slice(from, end);
    const found: Inline[] = [], props: Numbering = {};
    let ended_: Ended | undefined;
    walk(source, segment, state, found, props, (e) => { ended_ = e; });
    const at = ended_ ?? { p: psnap(state), pn: state.pn };
    const table = opaque || 'intbl' in at.p || segment.some((k) => has({ ...k, kids: [k] }, ['trowd', 'cell', 'row', 'intbl', 'sect']));
    const restore = restoreOf(raw, segment);
    const index = source.restores.push(restore) - 1;
    const words = found.map((i) => (i.type === 'text' ? i.text : i.type === 'tab' ? '\t' : '')).join('');
    if (table) model.blocks.push(sealed({ type: 'kept', id: model.nextId++, label: segment.some((k) => has({ ...k, kids: [k] }, ['cell', 'row'])) ? 'Table' : words.trim() ? 'Kept part' : '', text: words, keep: { src, index, restore } }));
    else {
      const { shown, num } = paraProps(source, at.p, at.pn);
      model.blocks.push(sealed({ type: 'paragraph', id: model.nextId++, ...shown, inlines: found, keep: { src, index, restore, p: at.p, marker: props.marker, pn: at.pn?.raw, was: { ...shown }, num, noPar: !ended } }));
    }
    from = end; segment = []; opaque = false;
  };
  const rest = root.kids.slice(body);
  for (const k of rest) {
    segment.push(k);
    if (k.t === 'word' && ['par', 'row', 'sect'].includes(k.name)) close(k.end, true);
    else if (k.t === 'group' && !destination(k) && has(k, ['par', 'row', 'sect'])) {
      // One paragraph wrapped in a group of its own can still be edited; a group around several cannot.
      const pars = every(k, 'par'), last = k.kids[k.kids.length - 1];
      opaque = !(pars.length === 1 && last?.name === 'par' && !has(k, ['row', 'sect']));
      close(k.end, true);
    }
  }
  // Nothing but spaces or settings after the last paragraph end stays as the tail.
  if (segment.some((k) => k.t === 'text' || k.t === 'sym' || (k.t === 'group' && !destination(k)) || k.name === 'u' || k.name === 'tab')) close(root.end - 1, false);
  source.tail = raw.slice(from);
  return model;
}

/** The control words (and the list numbering) a stretch leaves in force, without any of its words. */
function restoreOf(raw: string, segment: Tok[]): string {
  return segment.filter((k) => destinationName(k) === 'pn' || (k.t === 'word' && !['par', 'row', 'sect', 'line', 'tab', 'page', 'u', 'cell'].includes(k.name) && !Object.hasOwn(SIGNS, k.name) && !Object.hasOwn(CHARS, k.name))).map((k) => raw.slice(k.start, k.end).trimEnd()).join('');
}

function tables(src: Source, root: Tok) {
  const s = src.raw;
  const named = (name: string) => root.kids.find((k) => k.t === 'group' && (k.name === name || (k.name === '*' && k.kids[1]?.name === name)));
  const page = root.kids.find((k) => k.name === 'ansicpg')?.arg;
  if (page) src.page = page;
  const label = (g: Tok) => g.kids.filter((k) => k.t === 'text').map((k) => s.slice(k.start, k.end)).join('').replace(/;.*$/, '').trim();
  const arg = (g: Tok, name: string) => g.kids.find((k) => k.t === 'word' && k.name === name)?.arg;
  for (const g of named('fonttbl')?.kids.filter((k) => k.t === 'group') ?? []) {
    const n = arg(g, 'f');
    if (n !== undefined) src.fonts.set(n, { name: label(g).slice(0, LIMITS.font), page: SETS[arg(g, 'fcharset') ?? 0] ?? 0 });
  }
  let rgb: number[] | null = null;
  for (const k of named('colortbl')?.kids.slice(1) ?? []) {
    if (k.t === 'word') { const i = ['red', 'green', 'blue'].indexOf(k.name); if (i >= 0) { rgb ??= [0, 0, 0]; rgb[i] = Math.min(255, k.arg ?? 0); } }
    else if (k.t === 'text') for (const c of s.slice(k.start, k.end)) if (c === ';') { src.colors.push(rgb && rgb.map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase()); rgb = null; }
  }
  for (const g of named('stylesheet')?.kids.filter((k) => k.t === 'group') ?? []) {
    const h = /^heading ([1-6])$/i.exec(label(g)), n = arg(g, 's');
    if (h && n !== undefined) src.headings.set(n, Number(h[1]));
  }
  listsOf(src, named('listtable'), named('listoverridetable'));
}

/** The words of a level, from its `\\leveltext`: a count of letters, then the letters, those below 9 being numbers. */
function levelText(src: Source, g: Tok): string {
  const codes: number[] = [];
  let skip = 0, uc = 1;
  for (const k of g.kids) {
    if (codes.length > LIMITS.font) break;
    if (k.t === 'sym' && k.name === "'") { if (skip) skip--; else codes.push(k.arg!); }
    else if (k.t === 'word' && k.name === 'uc') uc = Math.max(0, k.arg ?? 1);
    else if (k.t === 'word' && k.name === 'u') { codes.push((k.arg ?? 0) & 0xffff); skip = uc; }
    else if (k.t === 'text') for (let i = k.start; i < k.end && codes.length <= LIMITS.font; i++) { if (skip) skip--; else codes.push(src.raw.charCodeAt(i)); }
  }
  return codes.slice(1, 1 + Math.min(codes[0] ?? 0, LIMITS.font)).map((c) => (c < 9 ? `%${c + 1}` : String.fromCharCode(c))).join('');
}
/** Word's list tables: the levels of each list, and the overrides by which a paragraph names one. */
function listsOf(src: Source, table: Tok | undefined, overrides: Tok | undefined) {
  const arg = (g: Tok, name: string) => g.kids.find((k) => k.t === 'word' && k.name === name)?.arg;
  const at = (v: number | undefined) => Math.min(32767, Math.max(0, v ?? 1));
  const lists = new Map<number, Level[]>();
  for (const g of table?.kids.filter((k) => k.name === 'list') ?? []) lists.set(arg(g, 'listid') ?? 0, g.kids.filter((k) => k.name === 'listlevel').slice(0, 9).map((l, i) => {
    const text = l.kids.find((k) => k.name === 'leveltext');
    return {
      as: richNumber(arg(l, 'levelnfc') ?? 0), text: text ? levelText(src, text) : `%${i + 1}.`, start: at(arg(l, 'levelstartat')),
      ...(arg(l, 'levelnorestart') === 1 && { restart: 0 }), ...(l.kids.some((k) => k.name === 'levellegal' && k.arg !== 0) && { legal: true }),
    };
  }));
  for (const g of overrides?.kids.filter((k) => k.t === 'group') ?? []) {
    const id = arg(g, 'listid') ?? 0, ls = arg(g, 'ls') ?? 0, starts: Record<number, number> = {};
    g.kids.filter((k) => k.name === 'lfolevel').slice(0, 9).forEach((l, i) => { const v = arg(l, 'levelstartat'); if (v !== undefined) starts[i] = at(v); });
    src.lists.set(ls, Object.freeze({ key: `list ${id}`, levels: lists.get(id) ?? [], ...(Object.keys(starts).length && { from: { id: String(ls), starts } }) }));
  }
}

function notes(raw: string): string[] {
  const out: string[] = [];
  if (/\\object\b|\\objdata\b/.test(raw)) out.push(new DocError('Embedded objects are kept and never opened.', '嵌入物件會保留，唔會打開。').message);
  if (/INCLUDEPICTURE|INCLUDETEXT|DDEAUTO|\bDDE\b|\\template\b/.test(raw)) out.push(new DocError('This document asks for things kept elsewhere or for other programs. They are never loaded or run.', '呢份文件想搵其他地方嘅嘢或者其他程式。一律唔會載入或者執行。').message);
  return out;
}

function paraProps(src: Source, p: Words, pn?: Pn) {
  const q = p.q?.slice(2) ?? '';
  const align = ({ l: 'left', c: 'center', r: 'right', j: 'justify' } as const)[q as 'l'] ?? '';
  const outline = numberOf(p.outlinelevel);
  const heading = outline !== undefined && outline < 6 ? outline + 1 : src.headings.get(numberOf(p.s) ?? -1) ?? 0;
  const level = Math.min(8, Math.max(0, numberOf(p.ilvl) ?? pn?.level ?? 0)), ls = numberOf(p.ls), li = numberOf(p.li);
  const list: List | null = ls ? { kind: src.lists.get(ls)?.levels[level]?.as === 'blt' ? 'bullet' : 'number', level } : pn ? { kind: pn.mark.as === 'blt' ? 'bullet' : 'number', level, mark: pn.mark, ...(li !== undefined && { indent: Math.min(20_000, Math.max(0, li)) }) } : null;
  return { shown: { heading, list, align: align as Align, pageBreakBefore: 'pagebb' in p }, num: ls ? src.lists.get(ls) : undefined };
}

const texts = new WeakMap<Words, string>();
/** Settings as one string, worked out once for each copy. */
const written = (w: Words) => { let s = texts.get(w); if (s === undefined) texts.set(w, (s = JSON.stringify(w))); return s; };

/** The old style number words in front of a list item, for programs that do not number lists themselves. */
interface Numbering { marker?: string }

function walk(src: Source, list: Tok[], state: State, out: Inline[], props: Numbering, ended: (e: Ended) => void, skip = { n: 0 }) {
  const s = src.raw;
  let bytes: number[] = [];
  const add = (text: string) => {
    if (!text) return;
    const last = out[out.length - 1], r = snap(state);
    if (last?.type === 'text' && !last.link && !last.keep!.href && (last.keep!.r === r || written(last.keep!.r) === written(r))) last.text += text;
    else out.push({ type: 'text', text, ...lookOf(src, state.c), keep: { r } });
  };
  const flush = () => {
    if (!bytes.length) return;
    const page = src.fonts.get(numberOf(state.c.f) ?? -1)?.page || src.page;
    let decoder: TextDecoder;
    try { decoder = new TextDecoder(PAGES[page] ?? `windows-${page}`); } catch { decoder = new TextDecoder('windows-1252'); }
    add(decoder.decode(new Uint8Array(bytes)));
    bytes = [];
  };
  const push = (i: Inline) => { flush(); out.push(i); };
  const byte = (b: number) => { if (skip.n > 0) skip.n--; else bytes.push(b); };
  // A field shows the result it was last given; it is never worked out again. Its words are read as any others are.
  const shown = (result: Tok): string => {
    const found: Inline[] = [];
    group(state, () => walk(src, result.kids.slice(1), state, found, {}, () => {}));
    return found.map((i) => (i.type === 'text' || i.type === 'kept' ? i.text : i.type === 'tab' ? '\t' : i.type === 'break' ? '\n' : '')).join('');
  };
  const kept = (g: Tok, label: string) => {
    const result = g.kids.find((k) => k.name === 'fldrslt');
    push({ type: 'kept', label, text: result ? shown(result) : '', keep: { xml: s.slice(g.start, g.end) } });
  };
  for (const k of list) {
    if (k.t === 'text') { for (let i = k.start; i < k.end; i++) byte(s.charCodeAt(i)); continue; }
    if (k.t === 'sym') {
      if (k.name === "'") byte(k.arg!);
      else if ('\\{}'.includes(k.name)) byte(k.name.charCodeAt(0));
      else { flush(); add(k.name === '~' ? ' ' : k.name === '_' ? '‑' : k.name === '-' ? '­' : ''); }
      continue;
    }
    flush();
    if (k.t === 'word') {
      if (k.name === 'u') { skip.n = 0; add(String.fromCharCode((k.arg ?? 0) & 0xffff)); skip.n = state.uc; }
      else if (k.name === 'uc') state.uc = Math.max(0, k.arg ?? 1);
      else if (k.name === 'tab') push({ type: 'tab', ...lookOf(src, state.c), keep: { r: snap(state) } });
      else if (k.name === 'line' || k.name === 'page') push({ type: 'break', page: k.name === 'page', ...lookOf(src, state.c), keep: { r: snap(state) } });
      else if (Object.hasOwn(CHARS, k.name)) add(CHARS[k.name]);
      else if (k.name === 'par') ended({ p: psnap(state), pn: state.pn });
      else if (Object.hasOwn(SIGNS, k.name)) kept(k, SIGNS[k.name]);
      else apply(state, k.name, s.slice(k.start, k.end));
      continue;
    }
    if (!destination(k)) {
      group(state, () => walk(src, k.kids, state, out, props, ended, skip));
      continue;
    }
    const name = k.name === '*' ? k.kids[1]?.name ?? '' : k.name;
    if (name === 'pict' || name === 'shppict') { const found = picture(s, name === 'pict' ? k : k.kids.find((x) => x.name === 'pict')); if (found) push({ ...found, keep: { xml: s.slice(k.start, k.end), was: { width: found.width, height: found.height } } }); else kept(k, 'Drawing'); }
    else if (name === 'field') { if (!link(src, k, state, out, props)) kept(k, 'Field'); }
    else if (name === 'pn') state.pn = pnOf(src, k);
    else if (name === 'pntext' || name === 'listtext') { if (k.end - k.start <= LIMITS.link) props.marker = s.slice(k.start, k.end); }
    else kept(k, name === 'footnote' ? 'Footnote' : name === 'object' ? 'Embedded object' : name.startsWith('atn') || name === 'annotation' ? 'Comment' : name === 'shp' ? 'Drawing' : '');
  }
  flush();
}

/** A web link with words, tabs, line breaks and pictures inside becomes those, each with the link. */
function link(src: Source, field: Tok, state: State, out: Inline[], props: Numbering): boolean {
  const s = src.raw;
  const textIn = (g: Tok): string => g.kids.map((k) => (k.t === 'text' ? s.slice(k.start, k.end) : k.t === 'group' ? textIn(k) : k.t === 'sym' && '\\{}'.includes(k.name) ? k.name : '')).join('');
  const inst = field.kids.find((k) => k.name === '*' && k.kids[1]?.name === 'fldinst'), result = field.kids.find((k) => k.name === 'fldrslt');
  const m = inst && /^\s*HYPERLINK\s+(\\l\s+)?"([^"]*)"\s*$/.exec(textIn(inst).replace(/\\\\/g, '\\'));
  if (!m || !result || m[2].length > LIMITS.link) return false;
  const found: Inline[] = [];
  // The first word of the result opens it; it is no setting of the letters.
  group(state, () => walk(src, result.kids.slice(1), state, found, props, () => {}));
  if (!found.length || found.some((i) => i.type === 'kept')) return false;
  const href = m[1] ? `#${m[2]}` : m[2];
  // The field as it was written, cut around its instruction and its result.
  const held = { key: field.start, before: s.slice(field.start, inst.start), inst: s.slice(inst.start, inst.end), between: s.slice(inst.end, result.start), after: s.slice(result.end, field.end) };
  for (const i of found) out.push({ ...i, link: href, keep: { ...i.keep, href, field: held } });
  return true;
}

function picture(s: string, g: Tok | undefined): Picture | null {
  if (!g) return null;
  const word = (n: string) => g.kids.find((k) => k.t === 'word' && k.name === n);
  if (!word('pngblip') && !word('jpegblip')) return null;
  const bin = word('bin');
  let data: Uint8Array;
  if (bin) data = Uint8Array.from(s.slice(bin.end - bin.arg!, bin.end), (c) => c.charCodeAt(0));
  else {
    const hex = g.kids.filter((k) => k.t === 'text').map((k) => s.slice(k.start, k.end)).join('').replace(/\s+/g, '');
    if (!hex || hex.length % 2 || /[^0-9a-f]/i.test(hex)) return null;
    data = new Uint8Array(hex.length / 2);
    for (let i = 0; i < data.length; i++) data[i] = parseInt(hex.substr(i * 2, 2), 16);
  }
  const info = sniff(data);
  if (!info) return null;
  return { type: 'image', data, mime: info.mime, width: Math.round((word('picwgoal')?.arg ?? info.width * 15) / 15), height: Math.round((word('pichgoal')?.arg ?? info.height * 15) / 15), alt: '' };
}

/* ---------- writing ---------- */

const text = (t: string) => t.replace(/[\\{}\t\n]|[^\x20-\x7e]/g, (c) => {
  if ('\\{}'.includes(c)) return `\\${c}`;
  if (c === '\t') return '\\tab ';
  if (c === '\u2011') return '\\_';
  if (c === '\n') return '\\line ';
  const n = c.charCodeAt(0);
  return n < 32 ? '' : `\\u${n > 32767 ? n - 65536 : n}?`;
});

class Writer {
  colors: (string | null)[];
  private at = new Map<string, number>();
  private highest = -1;
  private styles = new Map<number, number>();
  fonts = new Map<string, number>();
  newColors: string[] = [];
  newFonts: [number, string][] = [];
  constructor(readonly s: Source) {
    this.colors = [...s.colors];
    this.colors.forEach((c, i) => { if (c && !this.at.has(c)) this.at.set(c, i); });
    for (const [n, f] of s.fonts) { this.fonts.set(f.name, n); this.highest = Math.max(this.highest, n); }
    // The first style of each heading level.
    for (const [style, h] of s.headings) if (!this.styles.has(h)) this.styles.set(h, style);
  }
  color(hex: string) {
    let i = this.at.get(hex);
    if (i === undefined) { if (!this.colors.length) this.colors.push(null); i = this.colors.push(hex) - 1; this.at.set(hex, i); this.newColors.push(hex); }
    return i;
  }
  font(name: string) {
    let n = this.fonts.get(name);
    if (n === undefined) { n = ++this.highest; this.fonts.set(name, n); this.newFonts.push([n, name]); }
    return n;
  }
  /** The header, with entries added to its tables when the text needs new colours or fonts. */
  head(): string {
    let head = this.s.head;
    const table = (word: string, add: string, empty: string) => {
      const at = head.indexOf(`{\\${word}`);
      if (at < 0) { const rtf = /^\{\\rtf\d* ?/.exec(head)![0].length; const plain = /^(\\(ansi|mac|pca?|ansicpg\d+|deff\d+|deflang\d+|uc\d+) ?|[\r\n])*/.exec(head.slice(rtf))![0].length; head = `${head.slice(0, rtf + plain)}{\\${word}${empty}${add}}${head.slice(rtf + plain)}`; return; }
      let depth = 0, i = at;
      for (; i < head.length; i++) { if (head[i] === '\\') i++; else if (head[i] === '{') depth++; else if (head[i] === '}' && !--depth) break; }
      head = head.slice(0, i) + add + head.slice(i);
    };
    if (this.newColors.length) table('colortbl', this.newColors.map((c) => `\\red${parseInt(c.slice(0, 2), 16)}\\green${parseInt(c.slice(2, 4), 16)}\\blue${parseInt(c.slice(4), 16)};`).join(''), ';');
    if (this.newFonts.length) table('fonttbl', this.newFonts.map(([n, f]) => `{\\f${n}\\fnil ${text(f.replace(/;/g, ''))};}`).join(''), '');
    return head;
  }
  /** How long the settings written for pieces have grown, in all. */
  private asked = 0;
  chars(i: Inline & { type: 'text' | 'tab' | 'break' }): string {
    const c: Words = { ...i.keep?.r }, was = lookOf(this.s, c);
    const set = (key: string, word: string | undefined) => { if (word) c[key] = word; else delete c[key]; };
    const flag = (v: boolean | undefined, on: string, off: string) => (v === undefined ? undefined : v ? on : off);
    const hex = (v?: string) => (/^[0-9a-f]{6}$/i.test(v ?? '') ? v!.toUpperCase() : undefined);
    if (i.bold !== was.bold) set('b', flag(i.bold, '\\b', '\\b0'));
    if (i.italic !== was.italic) set('i', flag(i.italic, '\\i', '\\i0'));
    if (i.underline !== was.underline) set('ul', flag(i.underline, '\\ul', '\\ulnone'));
    if (i.strike !== was.strike) set('strike', flag(i.strike, '\\strike', '\\strike0'));
    if (i.script !== was.script) set('super', i.script && { super: '\\super', sub: '\\sub', none: '\\nosupersub' }[i.script]);
    if (i.color !== was.color) set('cf', hex(i.color) && `\\cf${this.color(hex(i.color)!)}`);
    if (i.highlight !== was.highlight) { delete c.chcbpat; delete c.cb; set('highlight', hex(i.highlight) && `\\highlight${this.color(hex(i.highlight)!)}`); }
    if (i.font !== was.font) set('f', i.font ? `\\f${this.font(i.font)}` : undefined);
    if (i.size !== was.size) set('fs', i.size && i.size > 0 ? `\\fs${Math.round(Math.min(1638, i.size) * 2)}` : undefined);
    const out = Object.values(c).join('');
    // Each piece says all its settings, so very many pieces can ask for far more than a document that would open again.
    if ((this.asked += out.length) > LIMITS.rtf) throw tooBig('its size', '檔案大小');
    return out;
  }
  inline(i: Inline): string {
    if (i.type === 'kept') return i.keep!.xml;
    if (i.type === 'image') {
      const was = i.keep?.was;
      if (was) {
        // Only the size wanted is written anew; cropping and the rest of the picture stay.
        let xml: string = i.keep!.xml;
        for (const [word, now, old] of [['picwgoal', i.width, was.width], ['pichgoal', i.height, was.height]] as const) {
          if (now === old) continue;
          const set = `\\${word}${Math.round(now * 15)}`, re = new RegExp(`\\\\${word}-?\\d+`);
          xml = re.test(xml) ? xml.replace(re, () => set) : xml.replace(/\\(png|jpeg)blip/, (m) => m + set);
        }
        return xml;
      }
      const info = i.data && sniff(i.data);
      if (!info || !['image/png', 'image/jpeg'].includes(info.mime)) throw new DocError('Only PNG and JPEG pictures can be put into rich text.', '富文字檔淨係放到 PNG 同 JPEG 圖片。');
      let hex = '';
      for (const b of i.data!) hex += b.toString(16).padStart(2, '0');
      return `{\\pict\\${info.mime === 'image/png' ? 'pngblip' : 'jpegblip'}\\picw${info.width}\\pich${info.height}\\picwgoal${Math.round(i.width * 15)}\\pichgoal${Math.round(i.height * 15)} ${hex}}`;
    }
    const body = i.type === 'text' ? text(i.text) : i.type === 'tab' ? '\\tab ' : i.page ? '\\page ' : '\\line ';
    return `{\\uc1${this.chars(i)} ${body}}`;
  }
  inlines(list: Inline[]): string {
    let out = '';
    for (let i = 0; i < list.length;) {
      const href = list[i].link || '';
      let j = i + 1, field = list[i].keep?.field;
      // Two links to one place that stand side by side stay two.
      while (j < list.length && (list[j].link || '') === href) {
        const other = list[j].keep?.field;
        if (field && other && field.key !== other.key) break;
        field ??= other;
        j++;
      }
      const inner = list.slice(i, j).map((x) => this.inline(x)).join('');
      if (!href) out += inner;
      else {
        if (!safeLink(href) && !list.slice(i, j).every((x) => x.keep?.href === href)) throw new DocError(`This link is not allowed: ${href}`, `呢條連結唔准用：${href}`);
        const inst = `{\\*\\fldinst{HYPERLINK ${href.startsWith('#') ? `\\\\l "${text(href.slice(1))}"` : `"${text(href)}"`}}}`;
        const result = `{\\fldrslt ${inner}}`;
        // A field that was there keeps its other words; the instruction is written anew only for a new address.
        const same = field && list.slice(i, j).some((x) => x.keep?.field && x.keep.href === href);
        out += field ? `${field.before}${same ? field.inst : inst}${field.between}${result}${field.after}` : `{\\field${inst}${result}}`;
      }
      i = j;
    }
    return out;
  }
  /** `number` is what stands in front of the paragraph, worked out for one that did not bring its own. */
  para(p: Paragraph, number = ''): string {
    const k = p.keep, was = k?.was ?? { heading: 0, list: null, align: '', pageBreakBefore: false };
    const w: Words = { ...k?.p };
    let inlines = p.inlines, marker = '';
    if (p.align !== was.align) { if (p.align) w.q = `\\q${p.align[0]}`; else delete w.q; }
    if (p.pageBreakBefore !== was.pageBreakBefore) { if (p.pageBreakBefore) w.pagebb = '\\pagebb'; else delete w.pagebb; }
    if (p.heading !== was.heading) {
      delete w.s; delete w.outlinelevel;
      if (p.heading) {
        const n = Math.min(6, p.heading), style = this.styles.get(n);
        if (style !== undefined) w.s = `\\s${style}`;
        w.outlinelevel = `\\outlinelevel${n - 1}`;
        inlines = inlines.map((i) => (i.type === 'text' ? { ...i, bold: i.bold ?? true, size: i.size ?? [18, 16, 14, 13, 12, 11][n - 1] } : i));
      }
    }
    if (p.list) {
      const level = Math.min(8, Math.max(0, p.list.level));
      // A list that stays of its kind keeps the numbering it came with.
      const own = was.list && was.list.kind === p.list.kind && JSON.stringify(was.list.mark) === JSON.stringify(p.list.mark) && (k?.pn || 'ls' in w);
      if (own) {
        const moved = level - was.list.level;
        if (moved) {
          if (level) w.ilvl = `\\ilvl${level}`; else delete w.ilvl;
          if (w.li) w.li = `\\li${Math.max(0, numberOf(w.li)! + 720 * moved)}`;
        }
        // The second half of a split paragraph is given its own number.
        const stale = !!k?.copy && !!k.pn && p.list.kind === 'number';
        marker = (stale ? `{\\pntext ${text(number.trim())}\\tab}` : k?.marker ?? '') + (k?.pn ?? '');
      } else {
        delete w.ls;
        if (level) w.ilvl = `\\ilvl${level}`; else delete w.ilvl;
        w.fi = '\\fi-360'; w.li = `\\li${720 * (level + 1)}`;
        marker = p.list.kind === 'bullet' ? `{\\pntext\\'b7\\tab}{\\*\\pn\\pnlvlblt\\pnindent360{\\pntxtb\\'b7}}` : `{\\pntext 1.\\tab}{\\*\\pn\\pnlvlbody\\pndec\\pnindent360{\\pntxta .}}`;
      }
    } else if (was.list) { delete w.ls; delete w.ilvl; delete w.fi; delete w.li; }
    return `{\\pard\\plain${Object.values(w).join('')} ${marker}${this.inlines(inlines)}\\par}`;
  }
  table(t: Table): string {
    const cols = Math.max(1, ...t.rows.map((r) => r.cells.length)), width = Math.floor(9000 / cols);
    const edges = Array.from({ length: cols }, (_, i) => `\\clbrdrt\\brdrs\\clbrdrl\\brdrs\\clbrdrb\\brdrs\\clbrdrr\\brdrs\\cellx${width * (i + 1)}`).join('');
    return t.rows.map((r) => `{\\trowd\\trgaph108${edges}${r.cells.map((c) => `\\pard\\plain\\intbl ${c.blocks.map((b) => (b.type === 'paragraph' ? this.inlines(b.inlines) : '')).join('\\par ')}\\cell `).join('')}\\row}`).join('\n');
  }
}

/** Whether a stretch ends in a control word, which the words after it would run into. Only its end is looked at. */
function dangling(a: string): boolean {
  let i = a.length;
  const is = (re: RegExp) => i > 0 && re.test(a[i - 1]);
  while (is(/\d/)) i--;
  if (i < a.length && a[i - 1] === '-') i--;
  const end = i;
  while (is(/[a-z]/i)) i--;
  return i < end && a[i - 1] === '\\';
}
const glue = (a: string, b: string) => (/^[a-z0-9 -]/i.test(b) && dangling(a) ? '\n' : '');

export function saveRtf(model: DocModel): Uint8Array {
  const s = model.source as Source, w = new Writer(s);
  // Kept as a list: looking back into one long string for every block would take longer and longer.
  const body: string[] = [];
  let next = 0, open = false;
  const put = (x: string) => { if (x) body.push(glue(body[body.length - 1] ?? '', x), x); };
  const skipped = (to: number) => { for (; next < to; next++) put(s.restores[next]); };
  const marks = listMarks(model.blocks, 'rtf');
  for (const b of model.blocks) {
    const k = b.keep, index: number | undefined = k && !k.copy ? k.index : undefined;
    // Paragraphs that were taken out still leave their formatting words behind.
    if (index !== undefined && index >= next) { skipped(index); next = index + 1; }
    if (open) put('\\par ');
    open = false;
    if (k?.src && unchanged(b)) { put(k.src); open = !!k.noPar; continue; }
    if (b.type === 'kept') put(k!.src);
    else put((b.type === 'table' ? w.table(b) : w.para(b, marks.get(b.id))) + (k?.restore ?? ''));
  }
  skipped(s.restores.length);
  const written = w.head() + body.join('');
  const all = written + glue(body[body.length - 1] ?? written, s.tail) + s.tail;
  if (all === s.raw) return Uint8Array.from(all, (c) => c.charCodeAt(0));
  parse(all); // What was written must read back before it is handed over.
  return Uint8Array.from(all, (c) => c.charCodeAt(0) & 255);
}
