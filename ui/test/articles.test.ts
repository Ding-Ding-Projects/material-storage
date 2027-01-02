// The help articles: each one has its Cantonese twin and a picture of the running app that is part of the build.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { render } from 'lit';
import { ARTICLES, picture } from '../src/records/articles';
import { helpView } from '../src/views/help';
import { settings } from '../src/settings';

const dir = resolve(__dirname, '../../docs/articles'), own = ARTICLES.filter((a) => a.group === 'articles');
it('has both languages and a real picture in every article, with words for people who cannot see it', () => {
  expect(own.map((a) => `${a.id.slice(9)}.md`).sort()).toEqual(readdirSync(dir).filter((f) => !f.endsWith('.yue.md')).sort());
  for (const a of own) { expect(a.bodyYue, a.id).toMatch(/[\u4e00-\u9fff]/); const of = (s: string) => [...s.matchAll(/!\[([^\]]*)\]\(([^)]+)\)/g)]; expect(of(a.body).length, a.id).toBeGreaterThan(0); expect(of(a.bodyYue!).map((m) => m[2])).toEqual(of(a.body).map((m) => m[2])); for (const [, alt, src] of [...of(a.body), ...of(a.bodyYue!)]) { expect(alt.length, src).toBeGreaterThan(5); expect(picture(a, src), src).toBeTruthy(); expect(readFileSync(resolve(dir, src)).subarray(8, 12).toString()).toBe('WEBP'); } }
});
it('says in both languages what happens when a place is gone or is resting', () => { const a = own.find((x) => x.id === 'articles.storage-places')!; expect(a.body).toContain('the line names that place first'); expect(a.bodyYue).toContain('嗰行字亦都會先講係邊個地方'); expect(a.body).toContain('offers to use that place again'); expect(a.bodyYue).toContain('亦都可以即刻再用返'); });
it('shows them in the language of the app, one entry for both', () => {
  const el = document.createElement('div'), show = (language: 'en' | 'yue' | 'both') => { settings.set({ language, look: 'modern' } as any); render(helpView(['articles.vpn']), el); return el.querySelector('.markdown')!; };
  expect(show('en').textContent).toContain('the transfers wait'); expect(show('en').textContent).not.toContain('傳送就會等'); expect(show('en').querySelector('img')!.getAttribute('src')).toContain('vpn'); expect(show('yue').textContent).toContain('傳送就會等'); expect(show('yue').textContent).not.toContain('the transfers wait'); const both = show('both').textContent!; expect(both).toContain('the transfers wait'); expect(both).toContain('傳送就會等');
  expect([...el.querySelectorAll('.article-list a')].filter((a) => a.getAttribute('href')!.includes('vpn'))).toHaveLength(1);
});
