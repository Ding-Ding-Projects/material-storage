import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { keepScale } from '../src/viewport';

const page = () => new DOMParser().parseFromString(readFileSync(join(__dirname, '../index.html'), 'utf8'), 'text/html');
const scale = (d: Document) => d.querySelector<HTMLMetaElement>('meta[name="viewport"]')!.content;

describe('the scale of the page', () => {
  it('stays at 1 on an iPhone when a field is pressed', () => {
    const d = page(); keepScale(d, true); keepScale(d, true);
    expect(scale(d)).toBe('width=device-width, initial-scale=1, viewport-fit=cover, maximum-scale=1');
  });
  it('can still be enlarged with two fingers everywhere else', () => {
    const d = page(), was = scale(d); keepScale(d, false);
    expect(scale(d)).toBe(was);
  });
});
