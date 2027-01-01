// @vitest-environment jsdom
// What reaches the window is limited by more than its count: wide and tall cells, deep nesting, endless
// attributes and piles of marks on one letter each held a real window for seconds or for good.
import { describe, expect, it } from 'vitest';
import { useDoor } from '../src/files/client';
import { safeHtml } from '../src/files/preview/doc';
import { EDIT, htmlWithin, MOST, textWithin } from '../src/files/preview/limit';
import { load } from '../src/files/preview/load';
import { fontNames } from '../src/files/preview/font';
import { shows } from '../src/files/kinds';
import { src } from './preview-kit';

useDoor({ on: () => () => {}, call: async () => ({ value: undefined }) });
const dom = (html: string) => new DOMParser().parseFromString(safeHtml(html), 'text/html').body;
const open = (name: string, text: string): Promise<any> => load(src(name, new TextEncoder().encode(text)), shows(name));
const depth = (e: Element): number => 1 + Math.max(0, ...[...e.children].map(depth));
const row = (tr: Element) => [...tr.children].reduce((n, c) => n + Number(c.getAttribute('colspan') ?? 1), 0);

describe('cells of a page', () => {
  it('are no wider or taller than a window can lay out, and spans count', () => {
    const page = htmlWithin(`<table>${'<tr><td colspan="1000">a</td><td rowspan="65534">b</td></tr>'.repeat(3000)}</table>`);
    const cells = [...dom(page.html).querySelectorAll('td')];
    expect(Math.max(...cells.map((c) => Number(c.getAttribute('colspan') ?? 1)))).toBeLessThanOrEqual(50);
    expect(Math.max(...cells.map((c) => Number(c.getAttribute('rowspan') ?? 1)))).toBeLessThanOrEqual(50);
    expect(cells.reduce((n, c) => n + Number(c.getAttribute('colspan') ?? 1) * Number(c.getAttribute('rowspan') ?? 1), 0)).toBeLessThanOrEqual(MOST.elements);
    expect(page.over).toBe(true);
  });
  it('beyond a hundred in a row go on in a new row, losing no words', () => {
    const page = htmlWithin(`<table><tr>${'<td>a</td>'.repeat(450)}</tr></table>`), body = dom(page.html);
    expect(body.querySelectorAll('td').length).toBe(450);
    expect(Math.max(...[...body.querySelectorAll('tr')].map(row))).toBeLessThanOrEqual(100);
  });
  it('of an ordinary table stay as they are', () => {
    const html = '<table><tr><td colspan="2" rowspan="3">a</td><td>b</td></tr></table>';
    expect(htmlWithin(html)).toEqual({ html, over: false, undrawn: 0 });
  });
});

describe('nesting', () => {
  it('stops at a depth a window can lay out, and keeps the words', () => {
    for (const [open, n] of [['<div>', 5000], ['<span>', 5000], ['<table><tr><td>', 2000], ['<ul><li>', 2000], ['<blockquote>', 5000]] as const) {
      const body = dom(htmlWithin(`${open}w `.repeat(n)).html);
      expect(depth(body), open).toBeLessThanOrEqual(45);
      expect(body.textContent!.match(/w/g)!.length, open).toBeGreaterThan(1000);
    }
  });
  it('does not count paragraphs, list items and cells that close by the next one', () => {
    for (const html of [`${'<p>a'.repeat(100)}`, `<ul>${'<li>a'.repeat(100)}</ul>`, `<table>${'<tr><td>a<td>b'.repeat(100)}</table>`]) expect(htmlWithin(html).html).toBe(html);
    const closed = `${'<div><p><b>x</b></p></div>'.repeat(100)}`;
    expect(htmlWithin(closed).html).toBe(closed);
  });
});

describe('attributes', () => {
  it('that are never drawn are dropped before the page is cleaned', () => {
    const page = htmlWithin(`<p ${Array.from({ length: 100_000 }, (_, i) => `data-a${i}=1`).join(' ')} title="t">x</p>`);
    expect(page.html).toBe('<p title="t">x</p>');
  });
  it('that hold words are cut short', () => {
    const page = htmlWithin(`<img src="data:image/png;base64,AAAA" alt="${'word '.repeat(100_000)}">`);
    expect(page.html.length).toBeLessThan(1000);
    expect(page.html).toContain('src="data:image/png;base64,AAAA"');
    expect(page.over).toBe(true);
  });
  it('keep their quotes inside', () => {
    expect(htmlWithin(`<a href='x"y'>z</a>`).html).toBe('<a href="x&quot;y">z</a>');
  });
});

describe('marks piled on one letter', () => {
  const pile = `a${'\u0301'.repeat(5000)}b`;
  it('are thinned in a page and in plain text, and said', () => {
    for (const out of [htmlWithin(`<p>${pile}</p>`).html, textWithin(pile).text]) expect(out.match(/\u0301/g)!.length).toBeLessThanOrEqual(30);
    expect(htmlWithin(`<p>${pile}</p>`).over).toBe(true);
    expect(textWithin(pile).over).toBe(true);
    expect(textWithin('e\u0301 and ก\u0e34\u0e48').over).toBe(false);
  });
  it('make a text one that is read here and not changed', async () => {
    const p = await open('a.txt', pile);
    expect(p).toMatchObject({ editable: false, text: pile });
    expect(p.note).toContain('marks');
  });
});

describe('the box for changing', () => {
  it('is not offered past thirty-five thousand lines', async () => {
    expect(EDIT.lines).toBeLessThanOrEqual(35_000);
    expect((await open('a.log', 'a line\n'.repeat(29_000))).editable).toBe(true);
    expect((await open('a.log', 'a line\n'.repeat(49_000))).editable).toBe(false);
  });
});

describe('a font name', () => {
  it('is read only as far as it is shown', () => {
    const b = new Uint8Array(40_000), v = new DataView(b.buffer);
    v.setUint16(4, 1); v.setUint32(12, 0x6e616d65); v.setUint32(20, 28);
    v.setUint16(30, 1); v.setUint16(32, 18);
    v.setUint16(34, 3); v.setUint16(40, 1); v.setUint16(42, 30_000);
    for (let i = 46; i < 40_000; i += 2) v.setUint16(i, 65);
    expect(fontNames(b)).toEqual([['Family', 'A'.repeat(300)]]);
  });
});
