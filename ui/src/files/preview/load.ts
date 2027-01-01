// Turns a file into what the viewer draws, for every kind that is not handed straight to the browser.
import { zipSync } from 'fflate';
import { tp } from '../../i18n';
import { bytes } from '../../kit/format';
import { colouredLines, HIGHLIGHT_LIMIT, languageFor, textLines } from '../../highlight';
import { slow, TooLong } from './slow';
import { extOf, mimeOf, Shows } from '../kinds';
import { listArchive, Listing } from './archive';
import { safeHtml } from './doc';
import { fontNames } from './font';
import { Mail, readMail } from './mail';
import { insideRaw } from './photo';
import { hexDump, kindOf, textOf } from './sniff';
import type { Deck } from './slides';
import { damaged, locked, Src, tooLarge, whole } from './source';
import { parquetSheets, Sheet, sheetNote, textSheet } from './tables';
import { openZip } from './zip';

export type Preview =
  | { as: 'empty' }
  | { as: 'text'; text: string; lines?: string[]; editable: boolean; note?: string; /** Only the start was read. */ cut?: boolean; /** It began with a byte order mark, which `text` leaves out. */ bom?: boolean }
  | { as: 'sheet'; sheets: Sheet[]; on: number; note?: string }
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
  const ext = extOf(s.name), lines = t.text.length < HIGHLIGHT_LIMIT && languageFor(s.name) && !['md', 'markdown'].includes(ext) ? await slow({ name: 'highlight', args: [textLines(t.text).join('\n'), s.name] }, COLOUR_TIME).then(colouredLines).catch(() => undefined) : undefined;
  // Saving writes what is in the box, so only a file read whole and kept in the same letters may be changed.
  const note = cut ? firstPart(TEXT_PART, s.size) : t.utf8 ? undefined : tp('This text is not UTF-8, so it can be read but not changed here.', '呢篇文字唔係 UTF-8，呢度可以睇，但改唔到。');
  return { as: 'text', text: t.text, lines, editable: !cut && t.utf8, note, cut, bom: t.utf8 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf };
}

async function card(s: Src, have?: Uint8Array): Promise<Preview> {
  const b = have && have.length >= Math.min(s.size, 0x8006) ? have : await s.read(0, 0x8006);
  return { as: 'card', kind: kindOf(b).name, hex: hexDump(b), note: tp(`The first ${Math.min(b.length, 512)} bytes of ${bytes(s.size)} are shown below.`, `下面係 ${bytes(s.size)} 入面頭 ${Math.min(b.length, 512)} 個 byte。`) };
}

async function listed(s: Src): Promise<Preview> {
  const list = await listArchive(s);
  const more = list.total > list.entries.length ? tp(`Showing ${list.entries.length} of ${list.total} entries.`, `${list.total} 項入面顯示緊 ${list.entries.length} 項。`) : undefined;
  return { as: 'list', list, note: [list.note, more].filter(Boolean).join(' ') || undefined };
}

// How long each may take, and how much page a document may turn into.
const COLOUR_TIME = 3000, DOC_TIME = 20_000, PAGE_MOST = 40 << 20;

/** Sheets and slides are read where it can be ended: their XML can take any length of time. */
const read = <T>(name: 'sheets' | 'slides', kind: string, s: Src) => slow<T>({ name, args: [kind, s.name, s.size] }, DOC_TIME, undefined, s);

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

function page(html: string): string {
  if (html.length > PAGE_MOST) throw tooLarge(PAGE_MOST);
  return safeHtml(html);
}

async function document(s: Src): Promise<Preview> {
  const ext = extOf(s.name);
  if (ext === 'rtf') {
    const b = await s.read(0, Math.min(s.size, 4 << 20));
    let raw = ''; for (let i = 0; i < b.length; i += 0x8000) raw += String.fromCharCode(...b.subarray(i, i + 0x8000));
    const html = await slow({ name: 'rtf', args: [raw] }, DOC_TIME).catch((e) => { throw e instanceof TooLong ? e : damaged(); });
    return { as: 'doc', html: page(html), note: s.size > b.length ? firstPart(b.length, s.size) : undefined };
  }
  if (s.size > DOC_MOST) throw tooLarge(DOC_MOST);
  const all = await whole(s, DOC_MOST), stored = await counted({ ...s, read: async (a, n) => all.subarray(a, a + n) });
  const html = await slow({ name: 'office', args: [ext, stored] }, DOC_TIME).catch((e) => {
    if (/locked by its shop/.test((e as Error).message)) throw new Error(tp('This e-book is locked by its shop, so it cannot be read.', '呢本電子書俾間舖鎖住，讀唔到。'));
    throw e instanceof TooLong ? e : damaged();
  });
  return { as: 'doc', html: page(html) };
}

const SLIDE_NOTE = () => tp('The words and pictures of each slide. The layout is not drawn.', '每張簡報嘅文字同圖，版面冇畫出嚟。');

export async function load(s: Src, how: Shows): Promise<Preview> {
  if (!s.size) return how === 'text' || how === 'sniff' ? { as: 'text', text: '', editable: true } : { as: 'empty' };
  const ext = extOf(s.name);
  switch (how) {
    case 'text': return text(s, false);
    case 'sheet': {
      const sheets = ext === 'parquet' ? await parquetSheets(s) : await read<Sheet[]>('sheets', ext, s);
      return { as: 'sheet', sheets, on: 0, note: sheetNote(sheets) };
    }
    case 'slides': {
      const deck = await read<Deck>('slides', ext, s);
      const notes = [SLIDE_NOTE(), deck.total > deck.slides.length ? tp(`Showing ${deck.slides.length} of ${deck.total} slides.`, `${deck.total} 張入面顯示緊 ${deck.slides.length} 張。`) : '', deck.undrawn ? tp(`Pictures not drawn: ${deck.undrawn}.`, `冇畫出嚟嘅圖：${deck.undrawn} 張。`) : ''];
      return { as: 'slides', deck, note: notes.filter(Boolean).join(' ') };
    }
    case 'office': return document(s);
    case 'archive': return listed(s);
    case 'mail': {
      const mail = readMail(await s.read(0, Math.min(s.size, MAIL_PART)));
      if (mail.html) mail.html = safeHtml(mail.html);
      if (mail.text && mail.text.length > TEXT_PART) mail.text = mail.text.slice(0, TEXT_PART);
      return { as: 'mail', mail, note: s.size > MAIL_PART ? firstPart(MAIL_PART, s.size) : mail.html && !mail.text ? tp('Pictures and links from the internet are not loaded.', '網上嘅圖同連結唔會載入。') : undefined };
    }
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
