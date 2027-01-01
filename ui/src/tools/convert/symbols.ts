// Symbol fonts draw shapes where other fonts have letters. These are the shapes a document is likely to use:
// ticks, boxes, bullets, arrows, and the letters and signs of the Symbol font.
const table = (from: number, signs: string): [number, string][] => [...signs].map((s, i) => [from + i, s]);
const pairs = (list: string): [number, string][] => list.split(' ').map((p) => [parseInt(p.slice(0, 2), 16), p.slice(2)]);

const FONTS: Record<string, Map<number, string>> = {
  wingdings: new Map(pairs('22✂ 28☎ 2A✉ 4A☺ 4B😐 4C☹ 6C● 6D❍ 6E■ 6F□ 70□ 71❑ 72❒ 73⬧ 74⧫ 75◆ 76❖ 77⬥ 9E· 9F• A0▪ A1○ A2⭕ A4◉ A5◎ A7▪ A8◻ AA✦ AB★ AC✶ AD✴ AE✹ AF✵ D8➢ DF← E0→ E1↑ E2↓ E3↖ E4↗ E5↙ E6↘ E7⬅ E8➔ E9⬆ EA⬇ EB⬉ EC⬈ ED⬋ EE⬊ EF⇦ F0⇨ F1⇧ F2⇩ F3⬄ F4⇳ F5⬀ F6⬁ F7⬃ F8⬂ FB✗ FC✔ FD☒ FE☑')),
  'wingdings 2': new Map(pairs('4F✗ 50✓ 51☒ 52☑ 53☒ 54☒ 97● 98● A3☐')),
  symbol: new Map([
    ...table(0x21, '!∀#∃%&∍()∗+,−./0123456789:;<=>?≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_'),
    ...table(0x61, 'αβχδεφγηιϕκλμνοπθρστυϖωξψζ{|}∼'),
    ...pairs('A3≤ A5∞ A7♣ A8♦ A9♥ AA♠ AB↔ AC← AD↑ AE→ AF↓ B0° B1± B3≥ B4× B5∝ B6∂ B7• B8÷ B9≠ BA≡ BB≈ BC… C4⊗ C5⊕ C6∅ C7∩ C8∪ C9⊃ CC⊂ CE∈ CF∉ D1∇ D5∏ D6√ D7⋅ D8¬ D9∧ DA∨ DB⇔ DC⇐ DD⇑ DE⇒ DF⇓ E0◊ E5∑ F2∫'),
  ]),
  'wingdings 3': new Map(), webdings: new Map(),
};

/** Whether letters in this font are shapes. */
export const symbolFont = (font?: string): boolean => !!FONTS[font?.trim().toLowerCase() ?? ''];

/** What the character numbered `code` looks like in `font`, or undefined when it is not known here. Word
 *  writes the characters of symbol fonts at F000 and above. */
export function symbol(font: string | undefined, code: number): string | undefined {
  if (!(code > 0 && code <= 0x10ffff)) return undefined;
  const shapes = FONTS[font?.trim().toLowerCase() ?? ''];
  if (!shapes) return code >= 0xe000 && code <= 0xf8ff ? undefined : String.fromCodePoint(code);
  const at = code >= 0xf000 && code <= 0xf0ff ? code - 0xf000 : code;
  return at === 0x20 ? ' ' : shapes.get(at);
}

export const UNKNOWN = '[?]';

/** Text typed in a symbol font, as the shapes it draws. `missed` is told when one is not known. */
export function inFont(font: string, text: string, missed: () => void): string {
  return [...text].map((c) => {
    const code = c.codePointAt(0)!;
    if (code <= 0x20 || (code > 0xff && !(code >= 0xf000 && code <= 0xf0ff))) return c;
    return symbol(font, code) ?? (missed(), UNKNOWN);
  }).join('');
}

/** A SYMBOL field, which names a character by its number and a font. */
export function symbolField(code: string): { code: number; font?: string } | undefined {
  const m = /^\s*SYMBOL\s+(0x[0-9a-f]+|\d+)/i.exec(code);
  return m ? { code: Number(m[1]), font: /\\f\s+"?([^"\\]+?)"?\s*(?:\\|$)/i.exec(code)?.[1] } : undefined;
}
