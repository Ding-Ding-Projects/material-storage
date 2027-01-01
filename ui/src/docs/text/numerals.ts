// The kinds of number a list may count in, how each is written, and what the three file formats call them. A kind that
// is not here is shown in ordinary digits.
export type NumberAs =
  | 'dec' | 'dec0' | 'lcltr' | 'ucltr' | 'lcrm' | 'ucrm' | 'blt' | 'none'
  // Chinese: counted (十一), counted up to 99 and then figure by figure, figure by figure, and the forms used on money.
  | 'han' | 'han99' | 'handigit' | 'legaltc' | 'legalsc'
  // The ten stems, the twelve branches, and the cycle of both.
  | 'stem' | 'branch' | 'ganzhi'
  // Full width figures, and figures in a circle, in brackets, with a full stop, and circled Chinese ones.
  | 'wide' | 'circle' | 'paren' | 'stop' | 'ringed';

const ROMAN: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
const HAN = '零一二三四五六七八九';
const STEMS = '甲乙丙丁戊己庚辛壬癸', BRANCHES = '子丑寅卯辰巳午未申酉戌亥';
const LEGAL = { legaltc: ['零壹貳參肆伍陸柒捌玖', '拾佰仟'], legalsc: ['零壹贰叁肆伍陆柒捌玖', '拾佰仟'] };
/** Figures from one code point on, for the kinds that have a sign for each number up to `most`. */
const SIGNS: Partial<Record<NumberAs, [first: number, most: number]>> = { circle: [0x2460, 20], paren: [0x2474, 20], stop: [0x2488, 20], ringed: [0x3280, 10] };

const figures = (n: number, digits: string) => String(n).replace(/\d/g, (d) => digits[Number(d)]);
/** A number as it is read out: 一百零一. `units` are the words for ten, a hundred and a thousand. */
function counted(n: number, digits: string, units: string): string {
  if (n >= 10_000) { const rest = n % 10_000; return `${counted(Math.floor(n / 10_000), digits, units)}萬${rest ? (rest < 1000 ? digits[0] : '') + counted(rest, digits, units) : ''}`; }
  let out = '', gap = false;
  for (let p = 3; p >= 0; p--) {
    const d = Math.floor(n / 10 ** p) % 10;
    if (!d) { gap = !!out; continue; }
    out += (gap ? digits[0] : '') + digits[d] + (p ? units[p - 1] : '');
    gap = false;
  }
  return out;
}

export function numeral(as: NumberAs, n: number): string {
  const out = String(n);
  if (as === 'none' || as === 'blt') return '';
  if (as === 'dec0') return out.padStart(2, '0');
  if (as === 'wide') return figures(n, '０１２３４５６７８９');
  if (n < 1) return out;
  const letters = (t: string) => (as === 'ucltr' || as === 'ucrm' ? t.toUpperCase() : t);
  if (as === 'lcltr' || as === 'ucltr') return letters(String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.min(5, Math.floor((n - 1) / 26) + 1)));
  if (as === 'lcrm' || as === 'ucrm') {
    if (n >= 4000) return out;
    let left = n, roman = '';
    for (const [v, t] of ROMAN) while (left >= v) { roman += t; left -= v; }
    return letters(roman);
  }
  if (as === 'handigit') return figures(n, '〇一二三四五六七八九');
  if (as === 'han99' && n >= 100) return figures(n, '○一二三四五六七八九');
  // Ten to nineteen are said without the one in front, except in the money forms.
  if (as === 'han' || as === 'han99') { const said = counted(n, HAN, '十百千'); return n >= 10 && n < 20 ? said.slice(1) : said; }
  if (as === 'legaltc' || as === 'legalsc') return counted(n, LEGAL[as][0], LEGAL[as][1]);
  if (as === 'stem') return STEMS[n - 1] ?? out;
  if (as === 'branch') return BRANCHES[n - 1] ?? out;
  if (as === 'ganzhi') return STEMS[(n - 1) % 10] + BRANCHES[(n - 1) % 12];
  const sign = SIGNS[as];
  return sign && n <= sign[1] ? String.fromCharCode(sign[0] + n - 1) : out;
}

/** Word's `w:numFmt`. */
const WORD: Record<string, NumberAs> = {
  decimal: 'dec', decimalZero: 'dec0', lowerLetter: 'lcltr', upperLetter: 'ucltr', lowerRoman: 'lcrm', upperRoman: 'ucrm', bullet: 'blt', none: 'none',
  chineseCountingThousand: 'han', taiwaneseCountingThousand: 'han', chineseCounting: 'han99', taiwaneseCounting: 'han99', ideographDigital: 'handigit', taiwaneseDigital: 'handigit',
  ideographLegalTraditional: 'legaltc', chineseLegalSimplified: 'legalsc', ideographTraditional: 'stem', ideographZodiac: 'branch', ideographZodiacTraditional: 'ganzhi',
  decimalFullWidth: 'wide', decimalFullWidth2: 'wide', decimalEnclosedCircle: 'circle', decimalEnclosedCircleChinese: 'circle', decimalEnclosedParen: 'paren', decimalEnclosedFullstop: 'stop', ideographEnclosedCircle: 'ringed',
};
export const wordNumber = (name: string): NumberAs => (Object.hasOwn(WORD, name) ? WORD[name] : 'dec');

/** Rich text's `\\levelnfc`: the place of the same kinds in Microsoft's list of them. */
const NFC: Record<number, string> = {
  1: 'upperRoman', 2: 'lowerRoman', 3: 'upperLetter', 4: 'lowerLetter', 10: 'ideographDigital', 14: 'decimalFullWidth', 18: 'decimalEnclosedCircle', 19: 'decimalFullWidth2', 22: 'decimalZero', 23: 'bullet',
  26: 'decimalEnclosedFullstop', 27: 'decimalEnclosedParen', 28: 'decimalEnclosedCircleChinese', 29: 'ideographEnclosedCircle', 30: 'ideographTraditional', 31: 'ideographZodiac', 32: 'ideographZodiacTraditional',
  33: 'taiwaneseCounting', 34: 'ideographLegalTraditional', 35: 'taiwaneseCountingThousand', 36: 'taiwaneseDigital', 37: 'chineseCounting', 38: 'chineseLegalSimplified', 39: 'chineseCountingThousand', 255: 'none',
};
export const richNumber = (code: number): NumberAs => wordNumber(NFC[code] ?? 'decimal');

/** The words of rich text's older `\\pn` numbering, without the `pn` they start with. */
const PN: Record<string, NumberAs> = { lcltr: 'lcltr', ucltr: 'ucltr', lcrm: 'lcrm', ucrm: 'ucrm', decd: 'wide', cnum: 'circle', zodiac: 'stem', zodiacd: 'branch', zodiacl: 'ganzhi', gbnum: 'stop', gbnumd: 'paren', gbnuml: 'circle' };
export const pnNumber = (words: string[]): NumberAs => PN[words.find((w) => w.startsWith('pn') && Object.hasOwn(PN, w.slice(2)))?.slice(2) ?? ''] ?? 'dec';

/** OpenDocument's `style:num-format`: `1`, `a`, `I` and so on, or the first few numbers written out. */
const ODF: Record<string, NumberAs> = { 1: 'dec', a: 'lcltr', A: 'ucltr', i: 'lcrm', I: 'ucrm', '': 'none', '一': 'han', '壹': 'legaltc', '甲': 'stem', '子': 'branch', '甲子': 'ganzhi', '１': 'wide', '①': 'circle' };
export function odfNumber(format: string): NumberAs {
  // The attribute comes from the file and only its first two signs are read, so it is cut before it is taken apart:
  // splitting at spaces around commas takes a long run of spaces again from every one of them.
  const [first = '', second = ''] = format.slice(0, 40).split(/\s*[,、，]\s*/);
  if (first === '壹' && second === '贰') return 'legalsc';
  return Object.hasOwn(ODF, first) ? ODF[first] : 'dec';
}
