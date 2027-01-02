// The text encodings a CSV or TSV file arrives in, and writing it back in the same one. Excel on a
// Traditional Chinese Windows saves Big5; on a Western one, windows-1252.
import { utf8 } from './package';

export type Encoding = 'utf-8' | 'utf-16le' | 'utf-16be' | 'big5' | 'windows-1252';

/** What each character was in the file that was read, where an encoding has two ways to write it. */
export type Written = Map<string, number[]>;

const decoder = (encoding: Encoding, fatal: boolean) => new TextDecoder(encoding, { fatal, ignoreBOM: true });
const lead = (b: number) => b >= 0x81 && b <= 0xfe;
const trail = (b: number) => (b >= 0x40 && b <= 0x7e) || (b >= 0xa1 && b <= 0xfe);
const letter = (b: number) => (b | 0x20) >= 0x61 && (b | 0x20) <= 0x7a;
// The bytes that are accented letters in western text. The others there are signs such as "©",
// which do not sit inside words, so "A座" is not mistaken for one.
const accented = (b: number) => b >= 0xc0 || [0x8a, 0x8c, 0x8e, 0x9a, 0x9c, 0x9e, 0x9f].includes(b);

/**
 * Whether bytes read as Chinese rather than as western text. Accented letters can pass as Big5
 * pairs, but they sit inside words, and the letter after one is plain ASCII; common Chinese
 * characters often end in a high byte.
 */
function looksBig5(bytes: Uint8Array): boolean {
  let pairs = 0, high = 0, inWord = 0, plain = false;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b < 0x80) { plain = true; continue; }
    if (!lead(b) || !trail(bytes[i + 1])) return false;
    pairs++;
    if (bytes[i + 1] >= 0xa1) high++;
    if (plain && letter(bytes[i - 1]) && accented(b)) inWord++;
    plain = false;
    i++;
  }
  return pairs > 0 && high * 5 >= pairs && inWord * 2 <= pairs;
}

export function decode(bytes: Uint8Array): { text: string; encoding: Encoding; written?: Written } {
  const wide: Encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  try {
    return { text: decoder(wide, true).decode(bytes), encoding: wide };
  } catch { /* not what its first bytes say */ }
  if (looksBig5(bytes)) {
    try {
      const text = decoder('big5', true).decode(bytes);
      const one = decoder('big5', false), written: Written = new Map();
      for (let i = 0; i < bytes.length; i++) {
        if (bytes[i] < 0x80) continue;
        const pair = [bytes[i], bytes[++i]];
        written.set(one.decode(new Uint8Array(pair)), pair);
      }
      return { text, encoding: 'big5', written };
    } catch { /* not Big5 after all */ }
  }
  return { text: decoder('windows-1252', false).decode(bytes), encoding: 'windows-1252' };
}

const TABLES = new Map<Encoding, Written>();
/** Every character of an encoding and its bytes, as this device's own decoder reads them. */
function table(encoding: 'big5' | 'windows-1252'): Written {
  let out = TABLES.get(encoding);
  if (out) return out;
  TABLES.set(encoding, (out = new Map()));
  const read = decoder(encoding, false);
  const add = (bytes: number[]) => {
    const ch = read.decode(new Uint8Array(bytes));
    if (!ch.includes('\ufffd') && !out!.has(ch)) out!.set(ch, bytes);
  };
  if (encoding === 'windows-1252') for (let b = 0x80; b <= 0xff; b++) add([b]);
  // The standard range first; the Hong Kong additions below it only for what it lacks.
  else for (const [from, to] of [[0xa1, 0xfe], [0x81, 0xa0]]) for (let a = from; a <= to; a++) for (let b = 0x40; b <= 0xfe; b++) if (trail(b)) add([a, b]);
  return out;
}

/** `text` in the encoding of its file. What that has no place for turns the file into marked UTF-8. */
export function encode(text: string, encoding: Encoding, written?: Written): Uint8Array {
  if (encoding === 'utf-8') return utf8(text);
  if (encoding === 'utf-16le' || encoding === 'utf-16be') {
    const out = new Uint8Array(text.length * 2), view = new DataView(out.buffer);
    for (let i = 0; i < text.length; i++) view.setUint16(i * 2, text.charCodeAt(i), encoding === 'utf-16le');
    return out;
  }
  const known = table(encoding), out: number[] = [];
  // A few Big5 codes stand for a letter and its accent together, so two characters are tried first.
  for (let i = 0; i < text.length;) {
    const code = text.codePointAt(i)!;
    if (code < 0x80) { out.push(code); i++; continue; }
    const one = String.fromCodePoint(code), two = text.slice(i, i + one.length + 1);
    const found = written?.get(two) ?? known.get(two);
    const bytes = found ?? written?.get(one) ?? known.get(one);
    if (!bytes) return utf8(`\ufeff${text}`);
    for (const b of bytes) out.push(b);
    i += found ? two.length : one.length;
  }
  return new Uint8Array(out);
}
