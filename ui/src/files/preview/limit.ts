// The one place that says how much of a file may reach the window to be drawn. A small file can hold more
// than a window can lay out, so every kind is cut here, counted over all its slides, rows and pages, and the
// cut is told. What a worker reads passes through `bounded` on its way out; text the window already holds
// for changing passes through `textWithin` just before it is drawn, and stays whole where it is kept.
import { tp } from '../../i18n';
import type { Listing } from './archive';
import type { Mail } from './mail';
import { clip } from './source';
import type { Deck } from './slides';
import type { Sheet } from './tables';
import type { Job } from './slow-jobs';

/** `block` is one paragraph, line or cell: laying out a very long one takes far longer than many short ones.
 *  `pictures` counts the letters of the pictures written into a page. */
export const MOST = { elements: 15_000, characters: 400_000, block: 10_000, pictures: 24 << 20 };
/** Plain text is cheaper to draw. A long line is only broken for drawing, so nothing of it is lost. */
export const TEXT = { lines: 20_000, characters: 1_000_000, width: 5000 };

/** The box for changing text lays out every line at once, so it is not offered past this many. From `long`
 *  letters on, a text with very long lines is not wrapped in it. */
export const EDIT = { lines: 50_000, long: 500_000 };
// A text box and a drawn block end a line at a carriage return too, with or without a line feed after it.
const ends = () => /\r\n?|\n/g;
export function manyLines(text: string): boolean {
  const end = ends();
  for (let n = 0; end.test(text);) if (++n > EDIT.lines) return true;
  return false;
}
export function unwrapped(text: string): boolean {
  if (text.length <= EDIT.long) return false;
  const end = ends();
  for (let from = 0; from < text.length; from = end.lastIndex) {
    const found = end.exec(text);
    if ((found ? found.index : text.length) - from > TEXT.width) return true;
    if (!found) break;
  }
  return false;
}

export const notDrawn = (n: number) => tp(`Pictures not drawn: ${n}.`, `冇畫出嚟嘅圖：${n} 張。`);
export const leftOut = () => tp('It is too long to draw all of it here, so the rest is left out. Download the file to see all of it.', '太長喇，呢度畫唔晒，後面嗰啲冇顯示。想睇晒就下載個檔。');

/** Never ends a piece of text in the middle of one letter. */
const cut = (s: string, at: number) => s.slice(0, at > 0 && (s.charCodeAt(at - 1) & 0xfc00) === 0xd800 ? at - 1 : at);
const breaks = (s: string) => { const end = ends(); let n = 0; while (end.test(s)) n++; return n; };
/** Character references that end a line inside a block of code. */
const LINE_MARKS = /&(?:#0*1[03](?!\d)|#[xX]0*[aAdD](?![\da-fA-F]));?|&NewLine;/g;

class Room {
  elements = 0; characters = 0; over = false;
  /** Nothing more fits. */
  full = false;
  element(n = 1): boolean {
    if (this.full || this.elements + n > MOST.elements) { this.over = this.full = true; return false; }
    this.elements += n; return true;
  }
  /** As much of one block of words as fits. */
  words(s: string): string {
    const most = Math.min(MOST.block, MOST.characters - this.characters);
    if (s.length > most) { this.over = true; s = `${cut(s, most)}…`; if (most < MOST.block) this.full = true; }
    this.characters += s.length;
    return s;
  }
}

export function textWithin(text: string): { text: string; over: boolean } {
  text = text.replace(/\r\n?/g, '\n');
  const out: string[] = [];
  let lines = 0, from = 0, used = 0, over = false;
  while (from <= text.length) {
    let end = text.indexOf('\n', from); if (end < 0) end = text.length;
    // One line of the file, in as many drawn lines as it takes.
    let line = '', at = from;
    do {
      if (lines >= TEXT.lines || used >= TEXT.characters) { over = true; break; }
      const width = Math.min(TEXT.width, TEXT.characters - used);
      const part = end - at > width ? cut(text.slice(at, at + width), width) : text.slice(at, end);
      line += at > from ? `\n${part}` : part;
      at += part.length; used += part.length; lines++;
      if (!part.length) break;
    } while (at < end);
    if (line || at >= end) out.push(line);
    if (over) break;
    from = end + 1;
  }
  return { text: out.join('\n'), over };
}

// Elements after which the words begin a new paragraph, and those whose inside is not page at all.
const BLOCKS = new Set(['p', 'br', 'hr', 'li', 'ul', 'ol', 'td', 'th', 'tr', 'table', 'pre', 'div', 'blockquote', 'center', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const RAW = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'plaintext']);
// A browser opens these again in every new paragraph while they are left open, so only a few may be.
const CARRIED = new Set(['a', 'b', 'big', 'code', 'em', 'font', 'i', 'nobr', 's', 'small', 'strike', 'strong', 'tt', 'u']);
const OPEN_MOST = 12;

/** Where the tag that starts at `from` ends, the way a browser finds it: a quote only counts after "=". */
function tagEnd(html: string, from: number): number {
  let named = false;
  for (let i = from + 1; i < html.length; i++) {
    const c = html[i];
    if (c === '>') return i + 1;
    if (c === '=' && named) {
      let j = i + 1; while (/\s/.test(html[j] ?? '')) j++;
      if (html[j] === '"' || html[j] === "'") { j = html.indexOf(html[j], j + 1); if (j < 0) return -1; i = j; }
      else { while (j < html.length && !/[\s>]/.test(html[j])) j++; i = j - 1; }
      named = false;
    } else if (!/[\s/]/.test(c)) named = true;
  }
  return -1;
}

/** A page as it may be drawn. `undrawn` counts its pictures that had no room. */
export interface Page { html: string; over: boolean; undrawn: number }

export function htmlWithin(html: string): Page {
  html = html.replace(/\r\n?/g, '\n');
  const room = new Room(), out: string[] = [], open = new Map<string, number>();
  let block = 0, pre = 0, carried = 0, pictures = 0, undrawn = 0, at = 0;
  const piece = (s: string) => {
    if (block > MOST.block) return;
    const most = Math.max(0, Math.min(MOST.block - block, MOST.characters - room.characters));
    if (s.length > most) {
      room.over = true;
      if (most < MOST.block - block) room.full = true;
      s = `${cut(s, most).replace(/&[#\w]{0,10}$/, '')}…`;
      block = MOST.block + 1;
    } else block += s.length;
    room.characters += s.length; out.push(s);
  };
  // In a block of code every line is a line on the screen, so each counts as a block of its own.
  const words = (s: string) => {
    if (!pre) return piece(s);
    const lines = s.replace(LINE_MARKS, '\n').split('\n', MOST.elements + 2);
    for (let i = 0; i < lines.length && !room.full; i++) {
      if (i) {
        if (!room.element()) return;
        out.push('\n'); room.characters++; block = 0;
      }
      if (lines[i]) piece(lines[i]);
    }
  };
  while (at < html.length && !room.full) {
    let lt = html.indexOf('<', at); if (lt < 0) lt = html.length;
    if (lt > at) { words(html.slice(at, lt)); at = lt; continue; }
    const next = html[at + 1] ?? '';
    if (next === '!' || next === '?') {
      const comment = html.startsWith('<!--', at), end = html.indexOf(comment ? '-->' : '>', at + 2);
      at = end < 0 ? html.length : end + (comment ? 3 : 1); continue;
    }
    const closing = next === '/';
    if (!/[a-z]/i.test(html[at + (closing ? 2 : 1)] ?? '')) { words('<'); at++; continue; }
    const end = tagEnd(html, at); if (end < 0) break;
    const tag = html.slice(at, end), name = /^<\/?([^\s/>]+)/.exec(tag)![1].toLowerCase();
    at = end;
    if (RAW.has(name)) {
      if (!closing) { const close = new RegExp(`</${name}(?=[\\s/>])`, 'ig'); close.lastIndex = at; at = close.exec(html)?.index ?? html.length; }
      continue;
    }
    if (BLOCKS.has(name)) block = 0;
    if (name === 'pre') pre = closing ? Math.max(0, pre - 1) : pre + 1;
    if (CARRIED.has(name)) {
      const n = open.get(name) ?? 0;
      if (closing) { if (!n) continue; open.set(name, n - 1); carried--; }
      else { if (carried >= OPEN_MOST) continue; open.set(name, n + 1); carried++; }
    }
    // A stray closing paragraph or line break makes an element too.
    if (!closing || name === 'p' || name === 'br') {
      if (name === 'img') {
        if (pictures + tag.length > MOST.pictures) { undrawn++; continue; }
        pictures += tag.length;
      }
      if (!room.element()) break;
    }
    out.push(tag);
  }
  return { html: out.join(''), over: room.over, undrawn };
}

export function deckWithin(deck: Deck): Deck {
  const room = new Room(), slides: Deck['slides'] = [];
  let pictures = 0, undrawn = deck.undrawn;
  for (const s of deck.slides) {
    // The card, its heading and its list of words.
    if (!room.element(3)) break;
    const slide: Deck['slides'][number] = { ...s, lines: [], pictures: [] };
    slides.push(slide);
    for (const line of s.lines) { if (!room.element(1 + breaks(line.slice(0, MOST.block)))) { slide.cut = true; break; } slide.lines.push(room.words(line)); }
    for (const url of s.pictures) {
      if (pictures + url.length > MOST.pictures || !room.element()) { undrawn++; slide.hidden = true; continue; }
      pictures += url.length; slide.pictures.push(url);
    }
  }
  return { ...deck, slides, undrawn, over: room.over };
}

export function sheetWithin(sheet: Sheet): Sheet {
  const room = new Room(), rows: string[][] = [];
  for (const r of sheet.rows) {
    const size = r.reduce((n, c) => n + c.length, 0), lines = r.reduce((n, c) => n + breaks(c), 0);
    // Whole rows only.
    if (room.characters + size > MOST.characters || !room.element(1 + r.length + lines)) { room.over = true; break; }
    room.characters += size; rows.push(r);
  }
  return room.over ? { ...sheet, rows, over: true } : sheet;
}

export function mailWithin(mail: Mail): Mail {
  const room = new Room();
  const head = mail.head.map(([k, v]): [string, string] => [k, room.words(v)]);
  const files = mail.files.map((f) => ({ ...f, name: room.words(clip(f.name)) }));
  const text = mail.text === undefined ? undefined : textWithin(mail.text), page = mail.html === undefined ? undefined : htmlWithin(mail.html);
  return { head, files, text: text?.text, html: page?.html, undrawn: page?.undrawn, over: !!mail.over || room.over || !!text?.over || !!page?.over };
}

export function listWithin(list: Listing): Listing {
  const room = new Room(), entries: Listing['entries'] = [];
  for (const e of list.entries) { if (!room.element(4)) break; entries.push({ ...e, name: room.words(e.name) }); if (room.full) break; }
  return { ...list, entries, over: room.over };
}

/** What a worker answers, cut to what the window can draw. */
export function bounded(job: Job['name'], value: unknown): unknown {
  switch (job) {
    case 'sheets': return (value as Sheet[]).map(sheetWithin);
    case 'slides': return deckWithin(value as Deck);
    case 'mail': return mailWithin(value as Mail);
    case 'list': return listWithin(value as Listing);
    // Colours only: text with too many of them is shown without.
    case 'highlight': return (value as string).split('<span').length > MOST.elements ? '' : value;
    case 'markdown': return htmlWithin(value as string);
    // A document also counts the pictures its reader left out.
    default: { const { html, pictures, ...more } = value as { html: string; pictures: number }, page = htmlWithin(html); return { ...more, ...page, undrawn: page.undrawn + pictures }; }
  }
}
