// Turns a file into what the viewer draws, for every kind that is not handed straight to the browser.
import { zipSync } from 'fflate';
import { tp } from '../../i18n';
import { bytes } from '../../kit/format';
import { colouredLines, HIGHLIGHT_LIMIT, languageFor, textLines } from '../../highlight';
import { slow, TooLong } from './slow';
import { extOf, mimeOf, Shows } from '../kinds';
import type { Listing } from './archive';
import { safeHtml } from './doc';
import { leftOut, manyLines, notDrawn, Page, textWithin } from './limit';
import { fontNames } from './font';
import type { Mail } from './mail';
import { insideRaw } from './photo';
import { hexDump, kindOf, textOf } from './sniff';
import type { Deck } from './slides';
import { damaged, locked, Src, tooLarge, whole } from './source';
import { Sheet, sheetNote, textSheet } from './tables';
import { openZip } from './zip';

export type Preview =
  | { as: 'empty' }
  | { as: 'text'; text: string; lines?: string[]; editable: boolean; note?: string; /** Only the start was read. */ cut?: boolean; /** It began with a byte order mark, which `text` leaves out. */ bom?: boolean }
  /** `open` reads a sheet that has not been read yet, and puts it in its place. */
  | { as: 'sheet'; sheets: Sheet[]; on: number; note?: string; open?(on: number): Promise<void> }
  | { as: 'slides'; deck: Deck; note?: string }
  | { as: 'doc'; html: string; note?: string }
  | { as: 'list'; list: Listing; note?: string }
  | { as: 'mail'; mail: Mail; note?: string }
  | { as: 'image'; url: string; note?: string }
  | { as: 'font'; data: Uint8Array; names: [string, string][]; note?: string }
  | { as: 'card'; kind: string; hex: string; note?: string }
  /** The first bytes say it is something another viewer shows. */
  | { as: 'again'; how: 'picture' | 'pdf'; name: string };

export const TEXT_WHOLE = 5 << 20, TEXT_PART = 1 << 20;
const DOC_MOST = 60 << 20, DOC_UNPACKED = 150 << 20, FONT_MOST = 30 << 20, MAIL_PART = 8 << 20;

const firstPart = (most: number, size: number) => tp(`This file is ${bytes(size)}. Only its first ${bytes(most)} is shown.`, `呢個檔有 ${bytes(size)}，淨係顯示開頭 ${bytes(most)}。`);

async function text(s: Src, orCard: boolean): Promise<Preview> {
  const cut = s.size > TEXT_WHOLE, want = cut ? TEXT_PART : s.size, b = await s.read(0, want), t = textOf(b, cut);
  // Less than the storage told is a text cut off: it must never reach the box it could be saved from.
  if (b.length !== want) throw damaged();
  if (!t) return card(s, orCard ? b : undefined);
  // Colours go on the lines as they are drawn.
  const ext = extOf(s.name), lines = t.text.length < HIGHLIGHT_LIMIT && languageFor(s.name) && !['md', 'markdown'].includes(ext) ? await slow({ name: 'highlight', args: [textLines(textWithin(t.text).text).join('\n'), s.name] }, COLOUR_TIME).then((h) => (h ? colouredLines(h as string) : undefined)).catch(() => undefined) : undefined;
  // Saving writes what is in the box, so only a file read whole and kept in the same letters may be changed.
  const many = !cut && manyLines(t.text);
  const note = cut ? firstPart(TEXT_PART, s.size) : !t.utf8 ? tp('This text is not UTF-8, so it can be read but not changed here.', '呢篇文字唔係 UTF-8，呢度可以睇，但改唔到。') : many ? tp('This text has too many lines to change here. Download it to change it.', '呢篇文字行數太多，呢度改唔到。下載咗先改啦。') : undefined;
  return { as: 'text', text: t.text, lines, editable: !cut && t.utf8 && !many, note, cut, bom: t.utf8 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf };
}

async function card(s: Src, have?: Uint8Array): Promise<Preview> {
  const b = have && have.length >= Math.min(s.size, 0x8006) ? have : await s.read(0, 0x8006);
  return { as: 'card', kind: kindOf(b).name, hex: hexDump(b), note: tp(`The first ${Math.min(b.length, 512)} bytes of ${bytes(s.size)} are shown below.`, `下面係 ${bytes(s.size)} 入面頭 ${Math.min(b.length, 512)} 個 byte。`) };
}

const joined = (...notes: (string | false | undefined)[]) => notes.filter(Boolean).join(' ') || undefined;

async function listed(s: Src): Promise<Preview> {
  const list = await slow<Listing>({ name: 'list', args: [s.name, s.size] }, DOC_TIME, undefined, s);
  return { as: 'list', list, note: joined(list.partial && tp('The archive is very large, so only the start of its list is shown.', '個壓縮檔好大，清單淨係顯示開頭。'),
    list.total > list.entries.length && tp(`Showing ${list.entries.length} of ${list.total} entries.`, `${list.total} 項入面顯示緊 ${list.entries.length} 項。`), list.over && leftOut()) };
}

async function mailed(s: Src): Promise<Preview> {
  const size = Math.min(s.size, MAIL_PART), mail = await slow<Mail>({ name: 'mail', args: [s.name, size] }, DOC_TIME, undefined, s);
  if (mail.html) mail.html = safeHtml(mail.html);
  return { as: 'mail', mail, note: joined(s.size > MAIL_PART ? firstPart(MAIL_PART, s.size) : mail.html && !mail.text && tp('Pictures and links from the internet are not loaded.', '網上嘅圖同連結唔會載入。'), !!mail.undrawn && notDrawn(mail.undrawn), mail.over && leftOut()) };
}

// How long each may take.
const COLOUR_TIME = 3000, DOC_TIME = 20_000;

/** Sheets, slides, lists and e-mail are read where it can be ended: any of them can take any length of time. */
async function tabled(s: Src, ext: string): Promise<Preview> {
  const read = (on: number) => slow<Sheet[]>({ name: 'sheets', args: [ext, s.name, s.size, on, tp('(# bytes)', '（# 個 byte）')] }, DOC_TIME, undefined, s);
  const all = await read(0);
  const p: Extract<Preview, { as: 'sheet' }> = { as: 'sheet', sheets: all, on: 0, note: sheetNote(all), open: async (on) => { all[on] = (await read(on))[on]; p.note = sheetNote(all); } };
  return p;
}

/** The same archive again, holding only what was really unpacked from it and counted, stored as it is. The
 *  readers go by the sizes an archive's list declares, so they are never given the file itself. */
async function counted(s: Src): Promise<Uint8Array> {
  const z = await openZip(s), files: Record<string, Uint8Array> = Object.create(null);
  if (z.total > z.entries.length) throw tooLarge(DOC_UNPACKED);
  let used = 0;
  for (const e of z.entries) {
    if (e.dir) continue;
    if (e.name in files) throw damaged();
    if (e.locked) throw locked();
    const part = await z.head(e.name, DOC_UNPACKED - used);
    if (part.cut) throw tooLarge(DOC_UNPACKED);
    used += part.bytes.length; files[e.name] = part.bytes;
  }
  return zipSync(files, { level: 0 });
}

async function document(s: Src): Promise<Preview> {
  const ext = extOf(s.name);
  if (ext === 'rtf') {
    const b = await s.read(0, Math.min(s.size, 4 << 20));
    let raw = ''; for (let i = 0; i < b.length; i += 0x8000) raw += String.fromCharCode(...b.subarray(i, i + 0x8000));
    const page = await slow<Page>({ name: 'rtf', args: [raw] }, DOC_TIME).catch((e) => { throw e instanceof TooLong ? e : damaged(); });
    // A page is cut where it was read, and cleaned here before it is drawn.
    return { as: 'doc', html: safeHtml(page.html), note: joined(s.size > b.length && firstPart(b.length, s.size), page.undrawn > 0 && notDrawn(page.undrawn), page.over && leftOut()) };
  }
  if (s.size > DOC_MOST) throw tooLarge(DOC_MOST);
  const all = await whole(s, DOC_MOST), stored = await counted({ ...s, read: async (a, n) => all.subarray(a, a + n) });
  // Charts and diagrams are parts of their own, which the page made from a document does not hold.
  const drawings = (await openZip({ ...s, size: stored.length, read: async (a, n) => stored.subarray(a, a + n) })).entries.some((e) => /^word\/(diagrams|charts)\/|^Object [^/]*\/content\.xml$/.test(e.name));
  const page = await slow<Page>({ name: 'office', args: [ext, stored] }, DOC_TIME).catch((e) => {
    if (/locked by its shop/.test((e as Error).message)) throw new Error(tp('This e-book is locked by its shop, so it cannot be read.', '呢本電子書俾間舖鎖住，讀唔到。'));
    throw e instanceof TooLong ? e : damaged();
  });
  return { as: 'doc', html: safeHtml(page.html), note: joined(drawings && tp('Words inside charts and diagrams are not shown.', '圖表同圖解入面嘅字冇顯示。'), page.undrawn > 0 && notDrawn(page.undrawn), page.over && leftOut()) };
}

const SLIDE_NOTE = () => tp('The words and pictures of each slide. The layout is not drawn.', '每張簡報嘅文字同圖，版面冇畫出嚟。');

export async function load(s: Src, how: Shows): Promise<Preview> {
  if (!s.size) return how === 'text' || how === 'sniff' ? { as: 'text', text: '', editable: true } : { as: 'empty' };
  const ext = extOf(s.name);
  switch (how) {
    case 'text': return text(s, false);
    case 'sheet': return tabled(s, ext);
    case 'slides': {
      const deck = await slow<Deck>({ name: 'slides', args: [ext, s.name, s.size] }, DOC_TIME, undefined, s);
      const notes = [SLIDE_NOTE(), deck.total > deck.slides.length && tp(`Showing ${deck.slides.length} of ${deck.total} slides.`, `${deck.total} 張入面顯示緊 ${deck.slides.length} 張。`), deck.undrawn > 0 && notDrawn(deck.undrawn),
        deck.slides.some((x) => x.unread) && tp('Some charts or drawings hold words that are not shown.', '有啲圖表或者圖入面啲字冇顯示。'), deck.over && leftOut()];
      return { as: 'slides', deck, note: joined(...notes) };
    }
    case 'office': return document(s);
    case 'archive': return listed(s);
    case 'mail': return mailed(s);
    case 'raw': {
      const jpeg = await insideRaw(s);
      if (jpeg) return { as: 'image', url: URL.createObjectURL(new Blob([jpeg as BlobPart], { type: mimeOf('a.jpg') })), note: tp('This is the picture the camera saved inside the raw file.', '呢張係相機喺 raw 檔入面儲低嘅圖。') };
      const { borrow } = await import('./borrow');
      return { as: 'image', url: await borrow(s, 'raw') };
    }
    case 'font': { const data = await whole(s, FONT_MOST); return { as: 'font', data, names: fontNames(data) }; }
    default: {
      const head = await s.read(0, 0x8006), kind = kindOf(head);
      if (kind.as === 'archive') { try { return await listed(s); } catch { return card(s, head); } }
      if (kind.as) return { as: 'again', how: kind.as, name: kind.as === 'pdf' ? 'file.pdf' : `file.${head[0] === 0x89 ? 'png' : head[0] === 0xff ? 'jpg' : head[0] === 0x47 ? 'gif' : 'webp'}` };
      const t = textOf(head, s.size > head.length);
      return t ? text(s, true) : card(s, head);
    }
  }
}
export { textSheet };
