import { describe, expect, it } from 'vitest';
import { copyOf, find, move, pathOf, put, readSite, Site } from '../src/web/model';
import { GROUPS, isBox, KINDS, kindOf, make, READY } from '../src/web/library';
import { buildSite, checks, elements, styleOf } from '../src/web/build';
import { bringHtml, starter } from '../src/web/bring';
import { diff } from '../src/views/tools/web/state';

const ready = (id: string) => READY.find((r) => r.id === id)!.make();
const blank = (...body: ReturnType<typeof make>[]): Site => { const s = starter('Tea shop', 'blank', ready); s.pages[0].body = body; return s; };
const home = (s: Site) => buildSite(s)['site/index.html'] as string;

describe('the web app builder', () => {
  it('names every element in both languages and draws each of them', () => {
    for (const k of KINDS) { expect(k.name[1], k.id).toMatch(/[\u4e00-\u9fff]|HTML|Space/); expect(GROUPS.some(([g]) => g === k.group)).toBe(true); expect(home(blank(make(k.id))), k.id).toContain(`k-${k.id}`); for (const f of k.fields) expect(f.label[1], `${k.id} ${f.key}`).toMatch(/[\u4e00-\u9fff]|HTML/); }
    for (const kind of ['landing', 'model', 'docs', 'blank'] as const) expect(Object.keys(buildSite(starter('X', kind, ready)))).toContain('Dockerfile');
  });
  it('moves elements about, never into themselves', () => {
    const inner = make('text'), box = make('stack', {}, [inner]), other = make('heading'), lists = [[], [box, other], []];
    expect(move(lists, box.id, inner.id, 'after')).toBe(false);
    expect(move(lists, other.id, box.id, 'inside')).toBe(true);
    expect(box.kids!.map((k) => k.id)).toEqual([inner.id, other.id]);
    expect(move(lists, inner.id, 'root:0', 'inside')).toBe(true);
    expect(find(lists, inner.id)!.list).toBe(lists[0]);
    expect(put(lists, make('text'), other.id, 'inside')).toBe(false);
    expect(copyOf(box).kids![0].id).not.toBe(box.kids![0].id);
  });
  it('keeps what is typed as words, and refuses addresses and styles that run something', () => {
    const e = make('button', { text: '<img src=x onerror=alert(1)>', link: 'javascript:alert(1)' }, undefined, { base: { color: 'red;}</style><script>alert(1)</script>', background: 'url(javascript:x)' } });
    const files = buildSite(blank(e, make('image', { src: 'javascript:alert(1)', alt: '"><script>' }), make('rich', { text: '<script>x</script> [a](javascript:alert(1))' }), make('link', { text: 'x', link: '//evil.example' })));
    const doc = new DOMParser().parseFromString(files['site/index.html'] as string, 'text/html');
    expect(doc.body.querySelectorAll('script')).toHaveLength(0);
    expect([...doc.querySelectorAll('*')].flatMap((n) => [...n.attributes]).filter((a) => /^on/i.test(a.name) || /javascript:/i.test(a.value))).toEqual([]);
    expect([...doc.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['#', '#', '#']);
    expect(files['site/site.css']).not.toMatch(/<|javascript:/);
  });
  it('writes a style for each size, on the element or on its place', () => {
    const e = make('heading', {}, undefined, { base: { color: 'red', 'align-self': 'center' }, phone: { 'font-size': '1rem' }, hover: { color: 'blue' } });
    const css = styleOf(blank(e)), inside = styleOf(blank(e), { inside: true });
    expect(css).toContain(`.el.${e.id}{align-self:center}`); expect(css).toContain(`.el.${e.id}>*{color:red}`); expect(css).toContain(`.el.${e.id}:hover>*{color:blue}`);
    expect(css).toMatch(new RegExp(`@media \\(max-width:600px\\)[\\s\\S]*${e.id}>\\*\\{font-size:1rem\\}`)); expect(inside).toContain('@container site (max-width:600px)');
  });
  it('links pages from any depth and lifts pictures out into files', () => {
    const s = blank(make('link', { text: 'Menu', link: 'page:m' })); const pic = 'data:image/png;base64,iVBORw0KGgo=';
    s.pages.push({ id: 'm', name: 'Menu', path: 'food/menu', title: '', about: 'What we serve', body: [make('link', { text: 'Home', link: `page:${s.pages[0].id}` }), make('image', { src: pic, alt: 'Tea' })] });
    const f = buildSite(s), menu = f['site/food/menu/index.html'] as string;
    expect(f['site/index.html']).toContain('href="food/menu/"'); expect(menu).toContain('href="../../"'); expect(menu).toContain('content="What we serve"');
    const file = Object.keys(f).find((n) => n.startsWith('site/assets/'))!; expect(menu).toContain(`src="../../${file.slice(5)}"`); expect([...(f[file] as Uint8Array)].slice(0, 4)).toEqual([137, 80, 78, 71]);
    expect(JSON.parse(f['project.site.json'] as string)).toEqual(s);
  });
  it('makes one for each row of data', () => {
    const s = blank(make('repeat', { data: 'Dishes' }, [make('text', { text: '{{name}}: {{ price }}' })])); s.data.Dishes = [{ name: 'Bun <b>', price: '9' }, { name: 'Tart', price: '7' }];
    expect(home(s)).toContain('Bun &#60;b&#62;: 9'); expect(home(s)).toContain('Tart: 7');
  });
  it('reads a site back, and drops what does not belong', () => {
    const s = starter('Tea', 'landing', ready), kinds = (k: string) => !!kindOf(k);
    const back = readSite(JSON.parse(JSON.stringify(s)), kinds, isBox);
    expect(back.pages[0].body).toEqual(s.pages[0].body); expect(buildSite(back)['site/index.html']).toBeTruthy();
    const odd = readSite({ v: 1, pages: [{ body: [{ kind: 'nothing' }, { kind: 'text', id: 'x"><script>', set: { text: 5, 'a b': 'x' } }, { kind: 'text', id: 'ea' }, { kind: 'text', id: 'ea' }] }, { path: '../../etc' }, { path: '' }] }, kinds, isBox);
    expect(odd.pages[0].body).toHaveLength(3); expect(new Set(odd.pages[0].body.map((e) => e.id)).size).toBe(3); expect(odd.pages[1].path).toBe('etc'); expect(odd.pages[2].path).toBe('page-3');
    expect(() => readSite({ v: 2 }, kinds, isBox)).toThrow(); expect(pathOf(' Our Menu! / Tea ')).toBe('our-menu/tea');
  });
  it('brings in an HTML page and says what stayed as it was', () => {
    const r = bringHtml('<title>Old</title><main><h1>Hello</h1><p>Some <b>bold</b> words</p><p>Plain</p><img src="a.png" alt="A"><ul><li>1<li>2</ul><object data="x"></object><script>bad()</script></main>');
    expect(r.title).toBe('Old'); expect(r.body[0].kids!.map((k) => k.kind)).toEqual(['heading', 'rich', 'text', 'image', 'list', 'embed']);
    expect(r.body[0].kids![1].set.text).toBe('Some **bold** words'); expect(r.kept).toHaveLength(2);
  });
  it('points out what is unfinished', () => {
    const said = checks(blank(make('image'), make('button'), make('repeat'))).map((c) => c.en).join(' ');
    expect(said).toMatch(/not been chosen/); expect(said).toMatch(/does not go anywhere/); expect(said).toMatch(/no list of data/); expect(said).toMatch(/0 level 1 headings/);
  });
  it('tells two versions apart', () => {
    const a = blank(make('heading'), make('text')), b = structuredClone(a); b.pages[0].body[0].set.text = 'New'; b.pages[0].body.pop(); b.pages[0].body.push(make('divider'));
    expect(diff(a, b).map((d) => d.kind).sort()).toEqual(['added', 'content', 'removed']); expect(diff(a, structuredClone(a))).toEqual([]);
  });

});
