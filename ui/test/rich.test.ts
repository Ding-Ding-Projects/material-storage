// Attack texts in the shapes of the published holes of TinyMCE 6 (data-mce-*, media, protected comments,
// SVG namespaces, object and embed), and the way of ordinary text to the editor and back.
import { describe, expect, it } from 'vitest';
import { clean } from '../src/rich/clean';
import { keeps, toHtml, toMarkdown } from '../src/rich/convert';

const ATTACKS = {
  'stored link, CVE-2026-47759': '<a href="https://ok.example" data-mce-href="javascript:alert(1)">x</a>',
  'stored picture': '<img src="https://ok.example/a.png" data-mce-src="x" data-mce-style="x" onerror="alert(1)">',
  'stored style': '<p style="color:red" data-mce-style="background:url(javascript:alert(1))">x</p>',
  'media plugin': '<span class="mce-preview-object" data-mce-object="iframe" data-mce-p-src="javascript:alert(1)" data-mce-html="%3Cscript%3Ealert(1)%3C/script%3E"><iframe src="javascript:alert(1)"></iframe></span>',
  'media video': '<video src="x" onerror="alert(1)" data-mce-html="<script>alert(1)</script>"><source onerror="alert(1)"></video>',
  'protected comment, CVE-2026-47762': '<p>a</p><!--mce:protected %3Cscript%3Ealert(1)%3C%2Fscript%3E--><p>b</p>',
  'svg namespaces': '<svg><g/onload=alert(2)><foreignObject><p><svg><style><img src=x onerror=alert(1)></style></svg></p></foreignObject></svg>',
  'svg title': '<svg><title><svg><a xlink:href="javascript:alert(1)"><text>x</text></a></svg></title></svg>',
  'mathml': '<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=alert(1)&gt;">',
  'object, CVE-2024-29881': '<object data="data:image/svg+xml;base64,PHN2Zz4=" type="image/svg+xml"></object><embed src="https://bad.example/x.svg">',
  'noscript': '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>',
  'textarea': '<textarea><img title="</textarea><img src=x onerror=alert(1)>"></textarea>',
  'split address': '<a href="java\tscript:alert(1)">x</a><a href=" &#1;javascript:alert(1)">y</a><a href="vbscript:x">z</a><a href="data:text/html,<script>1</script>">q</a>',
  'form': '<form action="https://bad.example"><input name="token"><button formaction="javascript:alert(1)">x</button></form>',
  'data picture': '<img src="data:image/svg+xml,<svg onload=alert(1)>">',
  'template': '<template><script>alert(1)</script></template><script>alert(1)</script><style>*{}</style><base href="//bad">',
};
const harmless = (out: string) => {
  const d = document.createElement('div'); d.innerHTML = out;
  for (const e of d.querySelectorAll('*')) {
    expect(e.matches('p,br,hr,h1,h2,h3,h4,h5,h6,strong,b,em,i,del,s,strike,code,pre,blockquote,ul,ol,li,a,img,table,thead,tbody,tr,th,td'), e.outerHTML).toBe(true);
    for (const a of e.attributes) expect(['href', 'src', 'alt', 'title', 'class', 'start', 'align', 'data-mce-bogus'], `${a.name}=${a.value}`).toContain(a.name);
    for (const a of ['href', 'src']) if (e.hasAttribute(a)) expect(e.getAttribute(a)).toMatch(/^(https?:|mailto:|[^:]*$)/i);
  }
  expect(d.innerHTML).not.toContain('<!--');
};
describe('cleaning', () => {
  for (const [name, dirty] of Object.entries(ATTACKS)) it(`takes the attack out: ${name}`, () => {
    for (const inEditor of [false, true]) { const once = clean(dirty, inEditor); harmless(once); harmless(clean(once, inEditor)); }
    harmless(toHtml(dirty)); // also when it is written in a Markdown text
    const md = toMarkdown(dirty); expect(md).not.toMatch(/(?<!\\)<\w/); harmless(toHtml(md));
  });
  it('leaves other uses of the cleaner alone', async () => { clean('<p>x</p>'); const { default: P } = await import('dompurify'); expect(P.sanitize('<p class="a">x</p>')).toBe('<p class="a">x</p>'); });
});
describe('Markdown to the editor and back', () => {
  const text = '# Title\n\nSome **bold**, *slanted*, ~~gone~~ and `code` by @some_one, see [the page](https://a.example/x_y "Tip") or https://a.example/b_c.\n\n- one\n- two\n  - deeper\n\n1. first\n2. second\n\n> said\n\n```python\nprint("a_b")\n```\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n![a cat](https://a.example/cat.png)\n\n---\n\nend';
  it('keeps ordinary text', () => { expect(keeps(text)).toBe(true); const out = toMarkdown(toHtml(text)); expect(out).toContain('@some_one'); expect(out).toContain('- one\n- two\n  - deeper\n\n1. first\n2. second'); expect(out).toContain('https://a.example/b_c'); expect(out).toContain('```python\nprint("a_b")\n```'); expect(out).toMatch(/\| 1 +\| 2 +\|/); });
  it('says no to what it would lose', () => { for (const bad of ['<div align="center">x</div>', '- [ ] a task', 'Energy $E = mc^2$', '$$x_1$$', '<!-- note -->', '> [!NOTE]\n> x', 'x[^1]\n\n[^1]: y', '<details><summary>a</summary>b</details>']) expect(keeps(bad), bad).toBe(false); });
  it('keeps typed marks as words', () => { const out = toMarkdown('<p>a &lt;b&gt; &amp;amp; 1 &lt; 2</p>'); expect(toHtml(out)).toBe('<p>a &lt;b&gt; &amp;amp; 1 &lt; 2</p>\n'); });
  it('gives nothing for nothing', () => { expect(toMarkdown('<p><br></p>')).toBe(''); expect(keeps('')).toBe(true); });
});
describe('no other editor', () => {
  it('has only TinyMCE for formatted text, pinned', async () => {
    const { readFileSync, readdirSync, statSync } = await import('node:fs');
    const p = JSON.parse(readFileSync('package.json', 'utf8')).dependencies;
    expect(p.tinymce).toBe('6.8.6');
    for (const other of ['quill', 'lexical', '@lexical/rich-text', 'slate', 'draft-js', '@tiptap/core', 'prosemirror-view', '@ckeditor/ckeditor5-core']) expect(p[other]).toBeUndefined();
    const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(`${d}/${f}`).isDirectory() ? files(`${d}/${f}`) : [`${d}/${f}`]));
    for (const f of files('src').filter((x) => x.endsWith('.ts'))) for (const m of readFileSync(f, 'utf8').matchAll(/contentEditable\s*=\s*'([^']*)'|contenteditable="([^"]*)"/g)) expect(m[1] ?? m[2], f).toBe('plaintext-only');
    const frame = readFileSync('src/rich/frame.ts', 'utf8');
    expect(frame).not.toMatch(/plugins\/(media|codesample|template|preview)|protect:/);
  });
});
