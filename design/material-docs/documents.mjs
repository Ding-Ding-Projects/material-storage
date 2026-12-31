// Documents: one writing screen, drawn in four states on the computer and used again on the phone.
import { t, ic, ib, iba, btn, tapb, dd, seg, sw, rx, field, range, tag, tools, tiles, when, flag, pick, pop, typed, num, multi, hill, kind, menu } from './kit.mjs';
import { shell, status, step } from './shell.mjs';

const FONTS = [['Google Sans Flex', 'Sans'], ['Noto Serif', 'Serif'], ['Noto Sans HK', '中文'], ['Google Sans Code', 'Code']];
const COLOURS = ['var(--on)', 'var(--p)', 'var(--e)', 'var(--g)', 'var(--t)'];

/** The tools of a document, by task. The computer draws one task as a row, the phone draws the same groups as tiles. */
export function docTools(k) {
  return [
    ['Write', 'edit', [
      [{ l: t('Paste'), i: 'paste' }, { l: t('Cut'), i: 'cut' }, { l: t('Copy'), i: 'copy' }, { l: t('Copy the look'), i: 'brush' }],
      [{ l: t('Paragraph style'), dd: [[t('Body text'), t('Title'), t('Heading 1'), t('Heading 2'), t('Quote')], t('Body text'), '134px'] }, { l: t('Font'), dd: [FONTS, 'Google Sans Flex', '178px'] }, { l: t('Text size'), html: step(k.size, t('Smaller text'), t('Larger text')) }],
      [{ l: t('Bold'), i: 'bold', k: k.b }, { l: t('Italic'), i: 'italic', k: k.i }, { l: t('Underline'), i: 'under', k: k.u }, { l: t('Strike through'), i: 'strike', k: k.st }, { l: t('Text colour'), i: 'ink', k: k.ink }, { l: t('Marker'), i: 'mark', k: k.mark }, { l: t('Clear the look'), i: 'clear', act: `${k.plain}.tap` }],
      [{ l: t('Align'), seg: [[t('Left'), 'left'], [t('Centre'), 'center'], [t('Right'), 'right'], [t('Both sides'), 'justify']], key: k.al }],
      [{ l: t('Bullets'), i: 'ul', k: k.ul }, { l: t('Numbers'), i: 'ol', k: k.ol }, { l: t('Tick list'), i: 'tasks', k: k.tk }, { l: t('Less indent'), i: 'outdent' }, { l: t('More indent'), i: 'indent' }, { l: t('Line spacing'), i: 'spacing', k: k.sp }],
    ]],
    ['Insert', 'plus', [
      [{ l: t('Table'), i: 'table', wide: 1, act: 's.addTable' }, { l: t('Picture'), i: 'image', wide: 1, act: 's.addPic' }, { l: t('Shape'), i: 'shape', wide: 1 }, { l: t('Chart'), i: 'chart', wide: 1 }, { l: t('Link'), i: 'link', wide: 1 }],
      [{ l: t('Page break'), i: 'pagebreak', wide: 1 }, { l: t('Header and footer'), i: 'header', wide: 1 }, { l: t('Table of contents'), i: 'toc', wide: 1 }],
      [{ l: t('Comment'), i: 'addcomment', act: 's.newComment' }, { l: t('Footnote'), i: 'footnote' }, { l: t('Equation'), i: 'formula' }, { l: t('Symbol'), i: 'symbol' }, { l: t('Date'), i: 'date' }, { l: t('Signature'), i: 'sign' }],
    ]],
    ['Page', 'page', [
      [{ l: t('Paper size'), dd: [[['A4', '210 × 297 mm'], ['A5', '148 × 210 mm'], ['Letter', '8.5 × 11 in']], 'A4', '110px'] }, { l: t('Direction'), seg: [[t('Upright'), 'page'], [t('Sideways'), 'wide']], key: k.dir, wide: 1 }],
      [{ l: t('Margins'), i: 'margins', dd: [[t('Normal'), t('Narrow'), t('Wide')], t('Normal'), '150px'] }, { l: t('Columns'), i: 'cols', dd: [['1', '2', '3'], '1', '100px'] }],
      [{ l: t('Page colour'), i: 'palette', wide: 1 }, { l: t('Page numbers'), i: 'number', wide: 1 }, { l: t('Print'), i: 'print', wide: 1 }],
    ]],
    ['Review', 'comment', [
      [{ l: t('Comment'), i: 'addcomment', wide: 1, act: 's.newComment' }, { l: t('Suggest changes'), i: 'suggest', k: k.sug, wide: 1 }],
      [{ l: t('Accept all'), i: 'yes', wide: 1, act: 's.accept' }, { l: t('Turn all down'), i: 'no', wide: 1, act: 's.reject' }],
      [{ l: t('Spelling'), i: 'spell', k: k.spell, wide: 1 }, { l: t('Count words'), i: 'count' }, { l: t('Read aloud'), i: 'speak' }, { l: t('Language'), i: 'globe' }, { l: t('Compare with another file'), i: 'layers' }],
    ]],
    ['View', 'eye', [
      [{ l: t('Layout'), seg: [[t('Pages'), 'page'], [t('One long page'), 'wide']], key: k.flow, wide: 1 }],
      [{ l: t('Outline'), i: 'toc', k: k.outline, wide: 1 }, { l: t('Comments'), i: 'comment', k: k.cms, wide: 1 }, { l: t('Ruler'), i: 'ruler', k: k.ruler, wide: 1 }],
      [{ l: t('Only the page'), i: 'focus', k: k.focus, wide: 1 }, { l: t('White paper'), i: 'sun', k: k.white, wide: 1 }],
    ]],
    ['Table', 'table', [
      [{ l: t('Row above'), i: 'rowup', act: 's.rowUp' }, { l: t('Row below'), i: 'rowdown', act: 's.rowDown' }, { l: t('Column to the left'), i: 'colleft' }, { l: t('Column to the right'), i: 'colright' }, { l: t('Take the row out'), i: 'delrow', act: 's.rowDel' }],
      [{ l: t('Join cells'), i: 'merge' }, { l: t('Split the cell'), i: 'split' }, { l: t('Lines'), i: 'border', k: k.lines }, { l: t('Cell colour'), i: 'fill' }],
      [{ l: t('Heading row'), i: 'header', k: k.head, wide: 1 }, { l: t('Stripes'), i: 'list', k: k.stripes, wide: 1 }],
      [{ l: t('Sort'), i: 'sortup', act: 's.sort' }, { l: t('Sum the column'), i: 'sum' }, { l: t('Take the table out'), i: 'trash' }],
    ]],
    ['Picture', 'image', [
      [{ l: t('Put another picture'), i: 'swap', wide: 1 }, { l: t('Crop'), i: 'crop' }, { l: t('Turn'), i: 'rotate' }],
      [{ l: t('Text around it'), seg: [[t('In the line'), 'wrap'], [t('Text beside it'), 'dockr'], [t('Behind the text'), 'behind']], key: k.wrap }],
      [{ l: t('Width'), html: step(k.pw, t('Narrower'), t('Wider'), '%') }],
      [{ l: t('Describe the picture'), i: 'alt', k: k.alt, wide: 1 }, { l: t('Take the picture out'), i: 'trash' }],
    ]],
  ];
}

export const DOC = {
  title: 'Harbour fair plan', sub: 'Working plan for the weekend of 12 and 13 September',
  p: ['The fair opens at 10:00 on Saturday. Boats leave the pier every 20 minutes and the last one comes back at 21:30. Volunteers meet at the blue tent one hour before the fair opens.', 'Each stall is three metres wide. Power reaches the first two rows only, so food stalls stand there. Every stall gets a table, two chairs and a lamp.'],
  rows: [['Ferry pier', '12', 'Food', 'Yes'], ['Main square', '18', 'Crafts', 'No'], ['Lantern walk', '9', 'Lights', 'Yes'], ['School yard', '6', 'Games', 'No']],
};
export const keys = (o = {}) => ({ b: flag(), i: flag(), u: flag(), st: flag(), ink: flag(), mark: flag(), al: pick(4), ul: flag(), ol: flag(), tk: flag(), sp: flag(), size: num(16, 10, 40), dir: pick(2), sug: flag(true), spell: flag(true), flow: pick(2), outline: flag(o.outline ?? true), cms: flag(o.cms ?? false), ruler: flag(), focus: flag(), white: flag(), head: flag(true), stripes: flag(), lines: flag(true), wrap: pick(3, 0), pw: num(o.pw ?? 100, 40, 100, 10), alt: flag(o.alt ?? false), plain: null, zoom: num(100, 60, 160, 10), find: typed(o.find ?? ''), put: typed(o.put ?? ''), finder: flag(o.finder ?? false), word: flag(), big: flag(), reg: flag(), tab: pick(o.tabs ?? 7, o.tab ?? 0), note: typed('') });

const para = (i) => `<p class="xbk" style="{{s.st${i}}}"><button class="{{s.hit${i}}}" aria-label="${t('Choose this paragraph')}" onClick="{{s.on${i}}}"></button><sc-for list="{{s.p${i}}}" as="x" hint-placeholder-count="1"><span class="{{x.c}}">{{x.t}}</span></sc-for></p>`;
export const paper = (k) => `<article class="{{s.paper}}" style="zoom: {{s.zoom}}" aria-label="${t('Page')}">
<h1>${DOC.title}</h1><p class="sub">${DOC.sub}</p>${para(0)}
<h2>What has to be ready</h2><ul><li><span class="xbx on">${ic('check', 14)}</span>Boats and pier crew agreed</li><li><span class="xbx on">${ic('check', 14)}</span>Stall plan sent to the traders</li><li><span class="xbx"></span>Lantern walk tested after dark</li></ul>
<h2>Stalls</h2>${para(1)}
<p>${when('s.sugOpen', 'Traders set up from <del>07:00</del> <ins>06:30</ins> on both days.')}${when('s.sugYes', 'Traders set up from 06:30 on both days.')}${when('s.sugNo', 'Traders set up from 07:00 on both days.')}</p>
<div class="{{s.tw}}" style="padding: 0"><button class="xhit" aria-label="${t('Choose the table')}" onClick="{{s.pickTable}}"></button><table class="xta"><thead><tr><th scope="col" style="width: 34%">Place</th><th scope="col" style="width: 18%">Stalls</th><th scope="col" style="width: 26%">Kind</th><th scope="col" style="width: 22%">Power</th></tr></thead><tbody><sc-for list="{{s.rows}}" as="r" hint-placeholder-count="4"><tr><th scope="row">{{r.a}}</th><td>{{r.b}}</td><td>{{r.c}}</td><td>{{r.d}}</td></tr></sc-for></tbody></table></div>
<h2>The lantern walk</h2><div class="{{s.pwr}}" style="width: {{s.pw}}"><button class="xhit" aria-label="${t('Choose the picture')}" onClick="{{s.pickPic}}"></button><span style="display: block; border-radius: 8px; overflow: hidden; height: 240px" class="xpic">${hill('#101a3c', '#1d356b', '#ffdb98', '#081028', 'A sail boat under the moon in front of dark hills')}</span>${when('s.picOn', '<i class="hd2" style="left: -6px; top: -6px"></i><i class="hd2" style="right: -6px; top: -6px"></i><i class="hd2" style="left: -6px; bottom: -6px"></i><i class="hd2" style="right: -6px; bottom: -6px"></i>')}</div><p class="sub" style="font-size: 13.5px">Lamps go out at 22:00. The path stays open until 22:30.</p>
</article>`;

export const comments = (k) => `<div class="row sb"><h2>${t('Comments')}</h2>${ib(t('Close comments'), 'close', 20, `onClick="{{${k.cms}.no}}"`)}</div>
<sc-for list="{{s.cm}}" as="m" hint-placeholder-count="2"><div class="{{m.cls}}"><div class="row g8"><span class="{{m.av}}" aria-hidden="true">{{m.a}}</span><div class="f1"><b class="t1">{{m.who}}</b><div class="sm mut">{{m.when}}</div></div><button class="ib" aria-label="${t('Mark as done')}" title="${t('Mark as done')}" onClick="{{m.done}}">${ic('check', 20)}</button></div><p>{{m.text}}</p></div></sc-for>
${when('s.noCm', `<p class="mut">${t('No open comments')}</p>`)}
<div class="col g8">${field(t('Write a comment'), '', { area: 2, key: k.note })}${tapb('s.addCm', t('Add comment'), 't', 'addcomment')}</div>${when('s.sugOpen', `<div class="cmt"><div class="row g8">${ic('suggest', 20)}<b class="t1 f1">${t('Suggested change')}</b></div><p><del>07:00</del> <ins>06:30</ins></p><div class="row g8">${tapb('s.accept', t('Accept'), 't')}${tapb('s.reject', t('Turn down'), 'x')}</div></div>`)}`;

export const findBox = (k, phone = false) => `<div class="col g8"><div class="row g8"><div class="in f1" style="min-width: 0">${ic('search', 20)}<input type="text" aria-label="${t('Find')}" placeholder="${t('Find')}" value="{{${k.find}.val}}" onChange="{{s.setFind}}"><span class="sm mut" role="status" style="white-space: nowrap">{{s.found}}</span>${rx(k.reg)}</div>${ib(t('Previous match'), 'prev', 20, 'onClick="{{s.prevHit}}"')}${ib(t('Next match'), 'next', 20, 'onClick="{{s.nextHit}}"')}${ib(t('Close find'), 'close', 20, `onClick="{{${k.finder}.no}}"`)}</div><div class="row g8"><div class="in f1" style="min-width: 0">${ic('replace', 20)}<input type="text" aria-label="${t('Put in its place')}" placeholder="${t('Put in its place')}" value="{{${k.put}.val}}" onChange="{{${k.put}.set}}"></div>${tapb('s.repOne', t('Replace'), 'n')}${tapb('s.repAll', t('All'), 'n')}</div><div class="row g8 wrap"><button class="{{${k.big}.on1}}" aria-pressed="{{${k.big}.on}}" onClick="{{${k.big}.tap}}">${t('Same capitals')}</button><button class="{{${k.word}.on1}}" aria-pressed="{{${k.word}.on}}" onClick="{{${k.word}.tap}}">${t('Whole words')}</button></div></div>`;

/** What the document does: marks what is found, replaces, keeps comments, rows and the look of the chosen paragraph. */
export const docRun = (k, o = {}) => ({
  first: `{ txt: ${JSON.stringify(DOC.p)}, rows: ${JSON.stringify(DOC.rows)}, sel: '${o.sel ?? 'p0'}', at: 0, sugIs: 0, look: {}, cmOf: [{ a: 'M', av: 'avt', who: 'Mei', when: '14:02', text: 'Can we say which pier? There are two.' }, { a: 'J', av: 'avt b', who: 'Jonas', when: '14:10', text: 'The lamps for row two arrive on Friday.' }] }`,
  code: `finder(c) { const q = ${k.find.replace('c.', 'c.')}.val; if (!q) return null; try { let s = ${k.reg}.on ? q : q.replace(/[.*+?^$()|{}\\[\\]\\\\]/g, '\\\\$&'); if (${k.word}.on) s = '\\\\b(?:' + s + ')\\\\b'; return new RegExp(s, ${k.big}.on ? 'g' : 'gi'); } catch (e) { return null; } }
cut(txt, R, from, at) { const out = []; let last = 0, n = from; if (R) for (const m of txt.matchAll(R)) { if (!m[0]) continue; if (m.index > last) out.push({ t: txt.slice(last, m.index), c: '' }); out.push({ t: m[0], c: n === at ? 'xcm on' : 'xcm' }); last = m.index + m[0].length; n++; } if (last < txt.length) out.push({ t: txt.slice(last), c: '' }); return { out, n }; }`,
  more: `const R = ${k.finder}.on ? this.finder(c) : null, a = this.cut(S.txt[0], R, 0, S.at), b = this.cut(S.txt[1], R, a.n, S.at), n = b.n, put = (v) => () => this.setState(typeof v === 'function' ? v : () => v), to = (sel, tab) => () => this.setState((s) => ({ sel, v: { ...s.v, ['${k.tab.slice(2)}']: tab } }));
const deco = (on) => on ? 'font-weight: ' + (${k.b}.on ? 700 : 400) + '; font-style: ' + (${k.i}.on ? 'italic' : 'normal') + '; text-decoration: ' + ([${k.u}.on && 'underline', ${k.st}.on && 'line-through'].filter(Boolean).join(' ') || 'none') + '; color: ' + (${k.ink}.on ? 'var(--p)' : 'inherit') + '; background: ' + (${k.mark}.on ? 'color-mix(in srgb, var(--t) 34%, transparent)' : 'none') + '; font-size: ' + ${k.size}.val + 'px; line-height: ' + (${k.sp}.on ? 2.1 : 1.65) + '; text-align: ' + ['left', 'center', 'right', 'justify'][S.v['${k.al.slice(2)}']] + (${k.ul}.on || ${k.ol}.on || ${k.tk}.on ? '; display: list-item; margin-left: 24px; list-style: ' + (${k.tk}.on ? 'square' : ${k.ol}.on ? 'decimal' : 'disc') : '') : '';
const rep = (all) => () => { if (!R) return; let i = 0; const w = ${k.put}.val; this.setState({ txt: S.txt.map((x) => x.replace(R, (m) => (all || i++ === S.at ? w : m))), at: 0 }); };
const row = ['New place', '0', 'To decide', 'No'], say = ${k.note}.val.trim() || 'Please look at this part.';
return { p0: a.out, p1: b.out, st0: deco(S.sel === 'p0'), st1: deco(S.sel === 'p1'), hit0: 'xhit' + (S.sel === 'p0' ? ' me' : ''), hit1: 'xhit' + (S.sel === 'p1' ? ' me' : ''), on0: put({ sel: 'p0' }), on1: put({ sel: 'p1' }),
found: R ? (n ? Math.min(S.at + 1, n) + ' ' + '${t('of')}' + ' ' + n : '${t('None')}') : '', setFind: (e) => { ${k.find}.set(e); this.setState({ at: 0 }); }, nextHit: put({ at: n ? (S.at + 1) % n : 0 }), prevHit: put({ at: n ? (S.at + n - 1) % n : 0 }), repOne: rep(false), repAll: rep(true),
rows: S.rows.map((r) => ({ a: r[0], b: r[1], c: r[2], d: r[3] })), rowUp: put({ rows: [row, ...S.rows] }), rowDown: put({ rows: [...S.rows, row] }), rowDel: put({ rows: S.rows.length > 1 ? S.rows.slice(0, -1) : S.rows }), sort: put({ rows: [...S.rows].sort((x, y) => x[0].localeCompare(y[0])) }),
tw: 'xbk' + (S.sel === 'table' ? ' on' : '') + (${k.head}.on ? ' hd' : '') + (${k.stripes}.on ? ' st' : '') + (${k.lines}.on ? ' gr' : ''), pwr: 'xbk' + (S.sel === 'pic' ? ' on' : ''), picOn: S.sel === 'pic', pw: ${k.pw}.val + '%', pickTable: to('table', 5), pickPic: to('pic', 6), addTable: to('table', 5), addPic: to('pic', 6),
sugOpen: ${k.sug}.on && !S.sugIs, sugYes: S.sugIs === 1, sugNo: S.sugIs === 2 || (!${k.sug}.on && !S.sugIs), accept: put({ sugIs: 1 }), reject: put({ sugIs: 2 }),
cm: S.cmOf.map((m, i) => ({ ...m, cls: 'cmt' + (i === 0 ? ' on' : ''), done: put({ cmOf: S.cmOf.filter((x) => x !== m) }) })), noCm: !S.cmOf.length, newComment: ${k.cms}.yes, addCm: () => this.setState((s) => ({ v: { ...s.v, ['${k.note.slice(2)}']: '' }, cmOf: [...s.cmOf, { a: 'Y', av: 'avt', who: '${t('You')}', when: '14:32', text: say }] })),
paper: 'xp' + (${k.white}.on ? ' day' : '') + (${k.flow}.i1.on ? ' flow' : '') + (${k.dir}.i1.on ? ' side' : ''), showOut: ${k.outline}.on && !${k.focus}.on, showCm: ${k.cms}.on && !${k.focus}.on, zoom: ${k.zoom}.val / 100, words: (S.txt.join(' ').split(/\\s+/).length + 62) + '', isT: S.sel === 'table', isP: S.sel === 'pic' };`,
});

export const outline = () => `<div class="row sb"><h2>${t('Outline')}</h2></div><nav class="col" aria-label="${t('Outline')}" style="gap: 2px">${(() => { const o = pick(5, 0); return [['Harbour fair plan', ''], ['What has to be ready', 'l2'], ['Stalls', 'l2'], ['The lantern walk', 'l2'], ['Who to call', 'l2']].map(([n, l], i) => `<button class="{{${o}.i${i}.ln}} ${l}" onClick="{{${o}.i${i}.tap}}">${n}</button>`).join(''); })()}</nav><div class="col g8" style="margin-top: auto"><span class="sm mut">${t('Drag a heading to move its whole part')}</span></div>`;

const make = (o) => () => {
  const k = keys(o); k.plain = multi([k.b, false], [k.i, false], [k.u, false], [k.st, false], [k.ink, false], [k.mark, false]);
  const T = docTools(k), bar = (from, to) => T.slice(from, to).map(([n, i], j) => `<button class="{{${k.tab}.i${from + j}.tab}}" aria-pressed="{{${k.tab}.i${from + j}.on}}" onClick="{{${k.tab}.i${from + j}.tap}}">${from ? ic(i, 18) : ''}${t(n)}</button>`).join('');
  const html = shell({ k: 'doc', name: 'Harbour fair plan.docx', folder: 'Harbour fair', history: 'DocumentHistory',
    tabs: `${bar(0, 5)}${when('s.isT', bar(5, 6))}${when('s.isP', bar(6, 7))}`,
    right: `${ib(t('Find and replace'), 'search', 22, `onClick="{{${k.finder}.tap}}"`)}${ib(t('Comments'), 'comment', 22, `onClick="{{${k.cms}.tap}}"`)}`,
    tool: T.map(([n, , g], i) => when(`${k.tab}.i${i}.on`, tools(t(n), g))).join(''),
    main: `${when('s.showOut', `<aside class="xpn" aria-label="${t('Outline')}">${outline()}</aside>`)}<main class="xs">${when(`${k.finder}.on`, `<div class="xf" role="search" style="right: 20px; top: 14px; width: 500px; max-width: calc(100% - 40px)">${findBox(k)}</div>`)}${when(`${k.alt}.on`, `<div class="xf" style="left: 50%; margin-left: -210px; bottom: 20px; width: 420px; padding: 16px">${field(t('Describe the picture for people who cannot see it'), 'A sail boat under the moon in front of dark hills', { area: 2 })}<div class="row" style="justify-content: flex-end; margin-top: 10px">${tapb(`${k.alt}.no`, t('Done'), 'p')}</div></div>`)}<div class="xsc"${o.scroll ? ` style="padding-top: 0"` : ''}>${o.scroll ? `<div class="xup" style="margin-top: -${o.scroll}px">` : ''}${when(`${k.ruler}.on`, '<div class="xrul" aria-hidden="true"></div>')}${paper(k)}${o.scroll ? '</div>' : ''}</div></main>${when('s.showCm', `<aside class="xpn r" aria-label="${t('Comments')}">${comments(k)}</aside>`)}`,
    foot: status([`<span>${t('Page')} 1 ${t('of')} 3</span>`, `<span>{{s.words}} ${t('words')}</span>`, `<span>${t('English')}</span>`, when(`${k.spell}.on`, `<span class="xsave">${ic('spell', 17)}${t('Spelling: nothing to fix')}</span>`)], step(k.zoom, t('Zoom out'), t('Zoom in'), '%')) });
  return { html, ...docRun(k, o) };
};

const VERSIONS = [['14:32', 'Now', 'You'], ['14:10', 'Setup time changed', 'Jonas'], ['11:48', 'Stall table added', 'You'], ['2026-12-29 18:05', 'First full plan', 'Mei'], ['2026-12-28 09:12', 'Started from a template', 'You']];
const history = () => {
  const at = pick(5, 2), diff = flag(true), back = flag(false);
  const say = VERSIONS.map(([w, n, who], i) => `<button class="{{${at}.i${i}.ln}}" style="min-height: 60px" aria-pressed="{{${at}.i${i}.on}}" onClick="{{${at}.i${i}.tap}}"><span class="f1" style="text-align: left"><b class="t1">${i ? n : t('Now')}</b><br><span class="sm">${w}, ${who === 'You' ? t('You') : who}</span></span>${i === 2 ? ic('pin', 18) : ''}</button>`).join('');
  return shell({ k: 'doc', name: 'Harbour fair plan.docx', folder: 'Harbour fair', plainHead: t('Version history'), back: 'Document',
    main: `<main class="xs">${when(`${back}.off`, `<div class="ban" style="margin: 14px 14px 0">${ic('restore', 22)}<div class="f1"><b class="t1">${t('You are looking at an earlier version')}</b><div class="sm mut">${t('Nothing changes until you bring it back. The version of now is kept too.')}</div></div>${tapb(`${back}.yes`, t('Bring this version back'), 'p', 'restore')}</div>`)}${when(`${back}.on`, `<div class="ban g" role="status" style="margin: 14px 14px 0">${ic('done', 22)}<div class="f1"><b class="t1">${t('This version is back')}</b><div class="sm">${t('The version from before is in the list, so you can go back.')}</div></div>${tapb(`${back}.no`, t('Undo'), 'x', 'undo')}</div>`)}<div class="xsc"><article class="xp"><h1>${DOC.title}</h1><p class="sub">${DOC.sub}</p><p>${DOC.p[0]}</p><h2>Stalls</h2><p>${when(`${diff}.on`, 'Each stall is <del>four</del> <ins>three</ins> metres wide. Power reaches the first two rows only<ins>, so food stalls stand there</ins>.')}${when(`${diff}.off`, 'Each stall is three metres wide. Power reaches the first two rows only, so food stalls stand there.')}</p><div class="hd gr"><table class="xta"><thead><tr><th scope="col" style="width: 40%">Place</th><th scope="col" style="width: 25%">Stalls</th><th scope="col" style="width: 35%">Kind</th></tr></thead><tbody>${DOC.rows.map((r) => `<tr><th scope="row">${r[0]}</th><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('')}</tbody></table></div><p class="sub">Table added in this version.</p></article></div></main><aside class="xpn r" aria-label="${t('Version history')}"><h2>${t('Version history')}</h2><label class="row sb"><span>${t('Show what changed')}</span>${sw(t('Show what changed'), true, diff)}</label><div class="row g12 wrap sm">${`<span><ins>&nbsp;${t('Added')}&nbsp;</ins></span><span><del>&nbsp;${t('Taken out')}&nbsp;</del></span>`}</div><div class="col" style="gap: 4px">${say}</div><div class="col g8" style="margin-top: auto">${btn(t('Name this version'), 'n', 'tag')}${btn(t('Save it as a copy'), 'n', 'copy')}<span class="sm mut">${t('The storage keeps the last 30 versions. Pinned ones stay.')}</span></div></aside>` });
};
export const DOCUMENT_BOARDS = [
  { id: 'Document', title: 'Write a document', body: make({ cms: true }), page: 'documents', w: 1440, h: 900, note: 'Writing. The tools are grouped by task (Write, Insert, Page, Review, View) and only one task shows at a time. Outline on the left, comments on the right.\n\nTry: click a paragraph, then Bold, Marker, Align or the size. Change the task. Accept the suggested time. Mark a comment as done or add one. Click the table or the picture.\n\nNot built yet.' },
  { id: 'DocumentFind', title: 'Find and replace', body: make({ finder: true, find: 'stall', put: 'stand', outline: true }), page: 'documents', w: 1440, h: 900, note: 'Find and replace floats over the page, so the text stays in view. Every match is marked, the one you are at is stronger.\n\nTry: type another word, go to the next match, replace one or all, switch on Whole words, Same capitals or the regular expression (.*).\n\nNot built yet. In this drawing only the two long paragraphs are searched.' },
  { id: 'DocumentTable', title: 'Table and picture tools', body: make({ sel: 'table', tab: 5, outline: false, scroll: 430 }), page: 'documents', w: 1440, h: 900, note: 'A task for the thing you chose comes up by itself: Table for a table, Picture for a picture. It goes away when you choose text.\n\nTry: add a row, take one out, sort, switch the heading row, stripes and lines. Then click the picture: change its width and write its description.\n\nNot built yet. Join, split and crop only show their place.' },
  { id: 'DocumentHistory', title: 'Version history', body: history, page: 'documents', w: 1440, h: 900, note: 'Every save is a version. Choose one to see it, with what was added and taken out.\n\nTry: switch off Show what changed. Press Bring this version back, then Undo.\n\nNot built yet. The page shows the same text for every version here.' },
];
