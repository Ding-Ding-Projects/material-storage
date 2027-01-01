// Taking a line out of a box leaves every other line with its own look, place and name.
import { describe, it, expect } from 'vitest';
import { open, save, plainText, type Para } from '../src/docs/slides';
import { readZip } from '../src/tools/convert/archive';
import { retext } from '../src/docs/slides/model';
import { b, t, pptx, odp } from './docs-slides-fixtures';

type Line = [text: string, level?: number, bold?: boolean];
const BOX = /<a:p><a:r><a:t>First<\/a:t><\/a:r><\/a:p><a:p><a:r><a:t>Second &amp; last<\/a:t><\/a:r><\/a:p>/;

const pptxLines = (lines: Line[]) => pptx((p) => {
  const xml = t(p['ppt/slides/slide1.xml']);
  expect(xml).toMatch(BOX);
  p['ppt/slides/slide1.xml'] = b(xml.replace(BOX, lines.map(([text, level, bold]) =>
    `<a:p>${level ? `<a:pPr lvl="${level}"/>` : ''}<a:r><a:rPr lang="en-US"${bold ? ' b="1"' : ''}/><a:t>${text}</a:t></a:r></a:p>`).join('')));
});

/** Each line as it reads: text, level, and the pieces that are bold. */
const read = (paras: Para[]) => paras.map((p) => ({ text: p.runs.map((r) => r.text).join(''), level: p.level ?? 0, bold: p.runs.filter((r) => r.bold).map((r) => r.text).join('') }));
const as = (lines: Line[]) => lines.map(([text, level, bold]) => ({ text, level: level ?? 0, bold: bold ? text : '' }));

function typed(lines: Line[], next: string): Para[] {
  const deck = open(pptxLines(lines));
  deck.run({ type: 'text', slide: 0, id: '3', text: next });
  return open(save(deck)).slide(0).items.find((i) => i.id === '3')!.text!;
}

describe('a .pptx line taken out', () => {
  const cases: [string, Line[], number][] = [
    ['between lines that start alike', [['The plan'], ['The details', 1], ['The budget']], 1],
    ['before one that starts with the same figures', [['2023 sales', 1], ['2024 sales']], 0],
    ['before the last', [['Costs by region', 1], ['Conclusion']], 0],
    ['bold before plain', [['The risks', 0, true], ['The budget']], 0],
    ['plain before bold', [['The risks'], ['The budget', 0, true]], 0],
    ['after one that ends alike', [['Sales in May'], ['Costs in May', 1], ['Notes']], 1],
    ['first, with a line between empty', [['Alpha one', 1], [''], ['Alpha two']], 0],
    ['last', [['The plan'], ['The details', 1]], 1],
  ];
  it.each(cases)('%s leaves the rest alone', (_name, lines, gone) => {
    const rest = lines.filter((_, i) => i !== gone);
    expect(read(typed(lines, rest.map((l) => l[0]).join('\n')))).toEqual(as(rest));
  });

  it('leaves the next line its look when that line is typed in at the same time', () => {
    const lines: Line[] = [['The plan'], ['The details', 1, true], ['The budget']];
    for (const next of ['The budgets', 'A: The budget', 'The new budget']) {
      expect(read(typed(lines, `The plan\n${next}`))).toEqual(as([['The plan'], [next]]));
    }
    expect(read(typed([['2023 sales', 1, true], ['2024 sales']], '2024 sales!'))).toEqual(as([['2024 sales!']]));
  });

  it('keeps both looks when two lines are joined or one is split', () => {
    expect(read(typed([['Hello ', 1], ['world', 0, true]], 'Hello world'))).toEqual([{ text: 'Hello world', level: 1, bold: 'world' }]);
    expect(read(typed([['Hello world', 1, true]], 'Hello\n world'))).toEqual(as([['Hello', 1, true], [' world', 1, true]]));
  });

  it('keeps each look in a very long box', () => {
    const lines: Line[] = Array.from({ length: 400 }, (_, i) => [`The line ${i}`, i % 2]);
    const rest = lines.filter((_, i) => i !== 5 && i !== 300);
    const now = rest.map((l) => l[0]);
    now[100] += ' changed';
    rest[100] = [now[100], rest[100][1]];
    expect(read(typed(lines, now.join('\n')))).toEqual(as(rest));
  });
});

describe('an .odp line taken out', () => {
  it('leaves the next line in its own list, with its own name', () => {
    const li = (id: string, text: string, under = '') => `<text:list-item><text:p xml:id="${id}" text:id="${id}">${text}</text:p>${under}</text:list-item>`;
    const file = odp((p) => {
      const xml = t(p['content.xml']);
      expect(xml).toContain('<text:p>Untouched</text:p>');
      p['content.xml'] = b(xml.replace('<text:p>Untouched</text:p>', `<text:list>${li('a1', 'The plan', `<text:list>${li('a2', 'The details')}</text:list>`)}${li('a3', 'The budget')}</text:list>`));
    });
    const deck = open(file);
    deck.run({ type: 'text', slide: 1, id: 'keep', text: 'The plan\nThe budget' });
    const saved = save(deck);
    const xml = t(readZip(saved)['content.xml']);
    expect(xml).toContain('<text:p xml:id="a1" text:id="a1">The plan</text:p>');
    expect(xml).toContain('<text:list-item><text:p xml:id="a3" text:id="a3">The budget</text:p></text:list-item></text:list>');
    expect(xml).not.toContain('a2');
    expect(plainText(open(saved).slide(1).items.find((i) => i.id === 'keep')!.text)).toBe('The plan\nThe budget');
  });
});

describe('any lines taken out', () => {
  let seed = 7;
  const random = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const words = ['The', 'the', 'plan', 'budget', '2023', '2024', 'a', ''];
  const text = () => Array.from({ length: random(4) }, () => words[random(words.length)]).join(' ');

  it('leave every other line whole, in its own paragraph', () => {
    for (let round = 0; round < 3000; round++) {
      const lines = Array.from({ length: 2 + random(5) }, text);
      const keep = lines.map(() => random(3) > 0);
      if (!keep.includes(true)) continue;
      const old = lines.map((line, i) => ({ para: i, units: [...line].map((ch) => ({ ch, from: i })) }));
      const next = lines.filter((_, i) => keep[i]).join('\n');
      const made = retext<number, number>(old, next, -1);
      const what = JSON.stringify([lines, keep]);
      expect(made.map((p) => p.units.map((u) => u.ch).join('')).join('\n'), what).toBe(next);
      // Lines that read alike cannot be told apart, so each must come from one that read as it does.
      for (const p of made) {
        const line = p.units.map((u) => u.ch).join('');
        if (line) expect([lines[p.para], ...p.units.map((u) => lines[u.from])], what).toEqual(Array(p.units.length + 1).fill(line));
      }
    }
  });

  it('give the text asked for after any change, with the paragraphs in their order', () => {
    for (let round = 0; round < 3000; round++) {
      const old = Array.from({ length: 1 + random(5) }, (_, i) => ({ para: i, units: [...text()].map((ch) => ({ ch, from: i })) }));
      const next = Array.from({ length: 1 + random(5) }, text).join('\n');
      const made = retext<number, number>(old, next, -1);
      expect(made.map((p) => p.units.map((u) => u.ch).join('')).join('\n')).toBe(next);
      const order = made.map((p) => p.para);
      expect(order).toEqual([...order].sort((a, z) => a - z));
    }
  });
});
