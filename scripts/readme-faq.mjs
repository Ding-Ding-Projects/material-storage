// Writes the questions of docs/faq.md into README.md, between its two marks.
import { readFileSync, writeFileSync } from 'node:fs';
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const list = read('docs/faq.md').split(/^## /m).slice(1).map((b) => {
  const [head, ...rest] = b.split('\n');
  return { q: head.replace(/\s*\{#[^}]*\}\s*$/, '').trim(), a: rest.filter((l) => !/^\[.*\]\(#\/.*\)$/.test(l)).join('\n').trim() };
});
const text = `<!-- faq:start -->\n${list.map((x) => `<details><summary>${x.q}</summary>\n\n${x.a}\n\n</details>`).join('\n\n')}\n<!-- faq:end -->`;
writeFileSync(new URL('../README.md', import.meta.url), read('README.md').replace(/<!-- faq:start -->[\s\S]*<!-- faq:end -->/, () => text));
