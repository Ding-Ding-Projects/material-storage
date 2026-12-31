// Slides: the list, the stage, the properties and the notes, and the show itself; used again on the phone.
import { t, ic, ib, btn, link, tapb, dd, seg, sw, field, range, tools, when, flag, pick, num, typed, hill } from './kit.mjs';
import { shell, status, step } from './shell.mjs';

const card = (icon, b, s) => `<span class="cd2">${ic(icon, 40)}<b>${b}</b><span>${s}</span></span>`;
const pic = (alt = '') => hill('#101a3c', '#1d356b', '#ffdb98', '#081028', alt);
export const DECK = ['Harbour fair', 'Three things to see', 'How to get here', 'The lantern walk', 'What we need', 'Thank you'];
const TEXT = ['12 and 13 September, by the ferry pier', '', 'The ferry leaves every 20 minutes. From the pier it is a four minute walk.', 'Starts at 20:00 on both evenings. Bring a lamp or borrow one at the gate.', 'Twelve volunteers for Saturday morning and six for the lantern walk.', 'See you by the water.'];
const T0 = (i, live) => (live ? `{{s.t${i}}}` : DECK[i]);
/** One slide. With live, its title comes from the state, so the list and the stage show what was typed. */
export function slide(i, { live = true, style = '' } = {}) {
  const h = `<span class="h" style="${live ? '{{s.ts}}' : ''}">${T0(i, live)}</span>`, b = `<span class="b">${TEXT[i]}</span>`;
  const inner = [
    `<span class="pic" style="inset: 0">${pic()}</span><span class="in2" style="color: #fff; justify-content: flex-start; padding-top: 9cqw"><span style="font-size: 1.35em; display: block">${h}</span>${b}</span>`,
    `<span class="in2">${h}<span class="g3">${card('boat', 'Boats', 'A ride around the bay, every 20 minutes')}${card('bag', 'Stalls', '45 stalls with food, crafts and games')}${card('star', 'Lanterns', '640 lamps along the water after dark')}</span></span>`,
    `<span class="in2" style="width: 46%">${h}${b}</span><span class="pic" style="right: 0; top: 0; bottom: 0; width: 46%; background: #cfe0ff"><svg viewBox="0 0 200 224" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path d="M0 150c40-20 80 20 120 0s60-10 80 0v74H0z" fill="#8fb7ff"></path><path d="M20 40h90v60h60v50" fill="none" stroke="#2155cd" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="2 18"></path><circle cx="20" cy="40" r="14" fill="#2155cd"></circle><circle cx="170" cy="150" r="18" fill="#ffdb98" stroke="#0c1c46" stroke-width="6"></circle></svg></span>`,
    `<span class="pic" style="left: 0; top: 0; bottom: 0; width: {{s.px}}">${pic()}</span><span class="in2" style="left: {{s.px}}; justify-content: center">${h}${b}</span>`.replace(/\{\{s\.px\}\}/g, live ? '{{s.px}}' : '48%'),
    `<span class="in2" style="justify-content: center">${h}${b}</span>`,
    `<span class="in2" style="justify-content: center; align-items: center; text-align: center">${h}${b}</span>`,
  ][i];
  return `<span class="sl" style="--sb: ${live ? '{{s.sb}}' : '#eaf0ff'}${style}">${inner}</span>`;
}
const BOX = [['left: 6%; top: 14%; width: 62%; height: 16%', 'left: 6%; top: 34%; width: 62%; height: 10%'], ['left: 5%; top: 9%; width: 70%; height: 16%', 'left: 5%; top: 28%; width: 90%; height: 48%'], ['left: 5%; top: 9%; width: 40%; height: 16%', 'left: 5%; top: 27%; width: 40%; height: 28%'], ['', ''], ['left: 5%; top: 32%; width: 88%; height: 15%', 'left: 5%; top: 48%; width: 88%; height: 14%'], ['left: 20%; top: 34%; width: 60%; height: 15%', 'left: 20%; top: 50%; width: 60%; height: 12%']];

export const slideKeys = (o = {}) => ({ at: pick(6, o.at ?? 1), tab: pick(o.tabs ?? 5, o.tab ?? 0), obj: pick(3, 0), side: pick(2, o.side ?? 0), bg: pick(4, 0), size: num(56, 32, 80, 2), px: num(48, 30, 60, 2), b: flag(true), i: flag(), al: pick(3), grid: flag(), notes: flag(true), panel: flag(o.panel ?? true), trans: flag(true), zoom: num(100, 50, 150, 10), title: null });
export function slideTools(k) {
  return [
    ['Write', 'edit', [
      [{ l: t('Paste'), i: 'paste' }, { l: t('Cut'), i: 'cut' }, { l: t('Copy'), i: 'copy' }, { l: t('Copy the look'), i: 'brush' }],
      [{ l: t('Font'), dd: [[['Google Sans Flex', 'Sans'], ['Noto Serif', 'Serif'], ['Noto Sans HK', '中文']], 'Google Sans Flex', '178px'] }, { l: t('Text size'), html: step(k.size, t('Smaller text'), t('Larger text')) }],
      [{ l: t('Bold'), i: 'bold', k: k.b }, { l: t('Italic'), i: 'italic', k: k.i }, { l: t('Text colour'), i: 'ink' }, { l: t('Bullets'), i: 'ul' }],
      [{ l: t('Align'), seg: [[t('Left'), 'left'], [t('Centre'), 'center'], [t('Right'), 'right']], key: k.al }],
    ]],
    ['Insert', 'plus', [
      [{ l: t('Slide'), i: 'slides', wide: 1 }, { l: t('Text'), i: 'text', wide: 1 }, { l: t('Picture'), i: 'image', wide: 1 }, { l: t('Shape'), i: 'shape', wide: 1 }],
      [{ l: t('Table'), i: 'table', wide: 1 }, { l: t('Chart'), i: 'chart', wide: 1 }, { l: t('Link'), i: 'link', wide: 1 }, { l: t('Sound or video'), i: 'speak', wide: 1 }],
      [{ l: t('Comment'), i: 'addcomment' }, { l: t('Slide number'), i: 'number' }],
    ]],
    ['Arrange', 'front', [
      [{ l: t('Bring to the front'), i: 'front', wide: 1 }, { l: t('Send to the back'), i: 'layers', wide: 1 }, { l: t('Keep together'), i: 'group', wide: 1 }],
      [{ l: t('Turn'), i: 'rotate' }, { l: t('Crop'), i: 'crop' }, { l: t('Show the grid'), i: 'grid', k: k.grid, wide: 1 }],
    ]],
    ['Design', 'palette', [
      [{ l: t('Layout'), i: 'layout', wide: 1 }, { l: t('Theme'), i: 'palette', wide: 1 }, { l: t('Page colour'), i: 'fill', wide: 1, act: `${k.side}.i0.tap` }],
      [{ l: t('Slide size'), dd: [[['16:9', t('Sideways')], ['4:3', t('Sideways')], ['9:16', t('Upright')]], '16:9', '110px'] }],
    ]],
    ['Show', 'play', [
      [{ l: t('Change to the next slide'), i: 'trans', dd: [[t('Slide in'), t('Fade'), t('None')], t('Slide in'), '160px'] }, { l: t('Movement of the chosen thing'), i: 'anim', dd: [[t('None'), t('Rise'), t('Grow')], t('None'), '150px'] }],
      [{ l: t('Notes'), i: 'notes', k: k.notes, wide: 1 }, { l: t('Try the timing'), i: 'clock', wide: 1 }],
      [{ l: t('Print'), i: 'print', wide: 1 }, { l: t('Export as PDF'), i: 'down', wide: 1 }],
    ]],
  ];
}
const NOTES = ['Welcome everybody. Say the dates twice.', 'Start with the boats. Point to the pier on the map.', 'The walk is flat. There is a ramp at the gate.', 'Dim the room for this one.', 'Ask for a show of hands.', 'Leave this up while people ask questions.'];
export const slideRun = (k) => ({
  first: `{ titles: ${JSON.stringify(DECK)}, notes: ${JSON.stringify(NOTES)} }`,
  more: `const at = [0, 1, 2, 3, 4, 5].find((i) => ${k.at}['i' + i].on), go = (d) => () => this.put('${k.at.slice(2)}', Math.max(0, Math.min(5, at + d)));
return { ...Object.fromEntries(S.titles.map((x, i) => ['t' + i, x])), sb: ['#eaf0ff', '#fff3df', '#e6f6ea', '#ffffff'][S.v['${k.bg.slice(2)}']], ts: 'font-size: ' + (${k.size}.val / 10) + 'cqw; font-weight: ' + (${k.b}.on ? 620 : 430) + '; font-style: ' + (${k.i}.on ? 'italic' : 'normal') + '; text-align: ' + ['left', 'center', 'right'][S.v['${k.al.slice(2)}']], px: ${k.px}.val + '%', title: S.titles[at], setTitle: (e) => { const v = e.target.value; this.setState((s) => ({ titles: s.titles.map((x, i) => (i === at ? v : x)) })); }, note: S.notes[at], setNote: (e) => { const v = e.target.value; this.setState((s) => ({ notes: s.notes.map((x, i) => (i === at ? v : x)) })); }, n: at + 1, next: go(1), prev: go(-1), pic: at === 3, noPic: at !== 3 };`,
});
export const list = (k) => DECK.map((n, i) => `<button class="{{${k.at}.i${i}.th}}" aria-pressed="{{${k.at}.i${i}.on}}" aria-label="${t('Slide')} ${i + 1}: ${n}" onClick="{{${k.at}.i${i}.tap}}"><span class="n">${i + 1}</span>${slide(i)}</button>`).join('');
export const stage = (k, w = '') => DECK.map((_, i) => when(`${k.at}.i${i}.on`, `<div class="sin" style="position: relative${w}">${slide(i)}${BOX[i].map((b, j) => `<button class="{{${k.obj}.i${j}.box}}" style="${b || (j ? 'left: calc({{s.px}} + 3%); top: 52%; width: 44%; height: 23%' : 'left: calc({{s.px}} + 3%); top: 25%; width: 44%; height: 26%')}" aria-pressed="{{${k.obj}.i${j}.on}}" aria-label="${j ? t('Choose the text') : t('Choose the title')}" onClick="{{${k.obj}.i${j}.tap}}"></button>`).join('')}${i === 3 ? `<button class="{{${k.obj}.i2.box}}" style="left: 0; top: 0; bottom: 0; width: {{s.px}}" aria-pressed="{{${k.obj}.i2.on}}" aria-label="${t('Choose the picture')}" onClick="{{${k.obj}.i2.tap}}"></button>` : ''}${when(`${k.grid}.on`, '<span aria-hidden="true" style="position: absolute; inset: 0; pointer-events: none; background: repeating-linear-gradient(90deg, rgba(33,85,205,.28) 0 1px, transparent 1px 8.333%), repeating-linear-gradient(0deg, rgba(33,85,205,.28) 0 1px, transparent 1px 12.5%)"></span>')}</div>`)).join('');
const dots = (k) => `<div class="xdots" role="group" aria-label="${t('Page colour')}">${[['#eaf0ff', 'Blue'], ['#fff3df', 'Sand'], ['#e6f6ea', 'Green'], ['#ffffff', 'White']].map(([c, n], i) => `<button class="{{${k.bg}.i${i}.dot}}" style="background: ${c}; color: #0c1c46" aria-pressed="{{${k.bg}.i${i}.on}}" aria-label="${t(n)}" title="${t(n)}" onClick="{{${k.bg}.i${i}.tap}}">${when(`${k.bg}.i${i}.on`, ic('check', 18))}</button>`).join('')}</div>`;
export const props = (k) => `${seg(t('Properties of'), [t('Slide'), t('Chosen thing')], 0, k.side)}${when(`${k.side}.i0.on`, `<div class="col g16"><div class="fld"><label class="lb" for="ttl">${t('Title')}</label><div class="in"><input id="ttl" type="text" value="{{s.title}}" onChange="{{s.setTitle}}"></div></div><div class="col g8"><span class="lb">${t('Page colour')}</span>${dots(k)}</div><div class="col g8"><span class="lb">${t('Layout')}</span>${dd(t('Layout'), [t('Title and three cards'), t('Title and text'), t('Text beside a picture'), t('Picture over the whole slide')], t('Title and three cards'))}</div><label class="row sb" style="min-height: 44px"><span>${t('Leave out of the show')}</span>${sw(t('Leave out of the show'), false)}</label></div>`)}${when(`${k.side}.i1.on`, `<div class="col g16">${range(t('Size of the title'), k.size)}${when('s.pic', range(t('Width of the picture'), k.px, '%'))}<div class="col g8"><span class="lb">${t('Movement')}</span>${dd(t('Movement'), [t('None'), t('Rise'), t('Grow')], t('Rise'))}</div>${field(t('Describe it for people who cannot see it'), 'Title of the slide', { area: 2 })}<div class="row g8">${btn(t('To the front'), 'n', 'front')}${btn(t('Remove it'), 'x', 'trash')}</div></div>`)}`;
export const notes = (k, rows = 2) => `<div class="fld"><label class="xhide" for="nts">${t('Notes for the speaker')}</label><div class="in" style="background: none"><textarea id="nts" rows="${rows}" value="{{s.note}}" onChange="{{s.setNote}}"></textarea></div></div>`;

const make = (o) => () => {
  const k = slideKeys(o), T = slideTools(k);
  const html = shell({ k: 'slides', name: 'Harbour fair talk.pptx', folder: 'Harbour fair', history: 'DocumentHistory', tabs: T.map(([n], i) => `<button class="{{${k.tab}.i${i}.tab}}" aria-pressed="{{${k.tab}.i${i}.on}}" onClick="{{${k.tab}.i${i}.tap}}">${t(n)}</button>`).join(''), right: `${ib(t('Properties'), 'tools', 22, `onClick="{{${k.panel}.tap}}"`)}${link(t('Start the show'), 'SlidesPresent', 'p', 'play')}`,
    tool: T.map(([n, , g], i) => when(`${k.tab}.i${i}.on`, tools(t(n), g))).join(''),
    main: `<aside class="xpn" style="padding: 10px; gap: 4px; width: 216px" aria-label="${t('Slides')}">${list(k)}${btn(t('New slide'), 'n', 'plus')}</aside><main class="xs"><div class="f1" style="display: grid; place-items: center; padding: 24px 32px; min-height: 0; overflow: auto"><div style="width: 100%; max-width: 820px; zoom: {{s.zm}}">${stage(k)}</div></div>${when(`${k.notes}.on`, `<div style="padding: 0 20px 16px; flex: none"><div class="row g8" style="margin-bottom: 6px">${ic('notes', 18)}<b class="t1">${t('Notes for the speaker')}</b><span class="sm mut">${t('Only you see them')}</span></div>${notes(k)}</div>`)}</main>${when(`${k.panel}.on`, `<aside class="xpn r" aria-label="${t('Properties')}"><div class="row sb"><h2>${t('Properties')}</h2>${ib(t('Close the panel'), 'close', 20, `onClick="{{${k.panel}.no}}"`)}</div>${props(k)}</aside>`)}`,
    foot: status([`<span>${t('Slide')} {{s.n}} ${t('of')} 6</span>`, `<span>${t('English')}</span>`], step(k.zoom, t('Zoom out'), t('Zoom in'), '%')) });
  const run = slideRun(k); run.more = run.more.replace('return {', () => `return { zm: ${k.zoom}.val / 100,`);
  return { html, ...run };
};
const present = () => {
  const at = pick(6, 1), side = flag(true), laser = flag(false), pen = flag(false), black = flag(false), run = flag(false);
  const cb = (k, l, i) => `<button class="{{${k}.tl}}" style="width: 48px; height: 48px" aria-label="${l}" title="${l}" aria-pressed="{{${k}.on}}" onClick="{{${k}.tap}}">${ic(i, 22)}</button>`;
  const html = `<div class="row f1" style="gap: 0; align-items: stretch; flex-wrap: nowrap; min-height: 0"><main class="xpr" style="min-width: 0" aria-label="${t('The show')}">${when(`${black}.off`, `<div style="width: 100%; position: relative">${DECK.map((_, i) => when(`${at}.i${i}.on`, `<div class="sin">${slide(i, { live: false })}</div>`)).join('')}${when(`${laser}.on`, '<span aria-hidden="true" style="position: absolute; left: 41%; top: 58%; width: 18px; height: 18px; border-radius: 9px; background: #ff3b30; box-shadow: 0 0 0 8px rgba(255,59,48,.28)"></span>')}${when(`${pen}.on`, '<svg aria-hidden="true" viewBox="0 0 160 90" style="position: absolute; inset: 0; width: 100%; height: 100%"><path d="M12 62c-4-22 38-30 40-6s-34 26-40 6z" fill="none" stroke="#d3382c" stroke-width=".9" stroke-linecap="round" pathLength="1" stroke-dasharray="1" style="animation: draw 1s var(--out) backwards"></path></svg>')}<button aria-label="${t('Next slide')}" onClick="{{s.next}}" style="position: absolute; inset: 0; width: 100%; outline-offset: -4px"></button></div>`)}${when(`${black}.on`, `<p style="color: #c6c6d0">${t('The screen is black. Your notes stay here.')}</p>`)}
<div class="xf row" role="toolbar" aria-label="${t('The show')}" style="left: 50%; bottom: 24px; transform: translateX(-50%); gap: 4px; flex-wrap: nowrap; animation-name: fade; border-radius: 28px; padding: 6px">${ib(t('Previous slide'), 'prev', 24, 'onClick="{{s.prev}}" style="width: 48px; height: 48px"')}<b style="min-width: 58px; text-align: center" role="status">{{s.n}} / 6</b>${ib(t('Next slide'), 'next', 24, 'onClick="{{s.next}}" style="width: 48px; height: 48px"')}${cb(laser, t('Light dot'), 'laser')}${cb(pen, t('Draw on the slide'), 'pen')}${cb(black, t('Black screen'), 'moon')}${cb(side, t('Notes and next slide'), 'notes')}${link(t('End the show'), 'Slides', 't', 'stop')}</div></main>
${when(`${side}.on`, `<aside class="xpn r" style="border-radius: 0; width: 380px; padding: 20px; gap: 16px" aria-label="${t('Only you see this')}"><div class="row g8">${ic('eye', 20)}<b class="t1">${t('Only you see this')}</b></div><div class="row sb"><div><div class="stat" role="timer" style="font-variant-numeric: tabular-nums">{{s.time}}</div><span class="sm mut">${t('since the start')}</span></div>${when(`${run}.on`, tapb(`${run}.tap`, t('Pause'), 'n', 'pause'))}${when(`${run}.off`, tapb(`${run}.tap`, t('Go on'), 'n', 'play'))}</div><div class="col g8"><span class="lb">${t('Next')}</span>${DECK.slice(1).map((_, i) => when(`${at}.i${i}.on`, slide(i + 1, { live: false }))).join('')}${when(`${at}.i5.on`, `<div class="card lo"><b>${t('This is the last slide')}</b></div>`)}</div><div class="col g8"><span class="lb">${t('Notes for the speaker')}</span><p style="font-size: 20px; line-height: 1.5">{{s.note}}</p></div><div class="col g8" style="margin-top: auto"><span class="sm mut">${t('Arrow keys turn the slides. B makes the screen black. Esc ends the show.')}</span></div></aside>`)}</div>`;
  return { html, first: '{ sec: 252 }', code: `componentDidMount() { this.tick = setInterval(() => { if (this.state.v['${run.slice(2)}']) this.setState((s) => ({ sec: s.sec + 1 })); }, 1000); }
componentWillUnmount() { clearInterval(this.tick); }`, more: `const at = S.v['${at.slice(2)}'], go = (d) => () => this.put('${at.slice(2)}', Math.max(0, Math.min(5, at + d))), two = (n) => String(n).padStart(2, '0'); return { n: at + 1, next: go(1), prev: go(-1), note: ${JSON.stringify(NOTES)}[at], time: two(Math.floor(S.sec / 60)) + ':' + two(S.sec % 60) };` };
};
export const SLIDE_BOARDS = [
  { id: 'Slides', title: 'Make slides', body: make({}), page: 'slides', w: 1440, h: 900, note: 'The slide list, the stage, the properties and the notes.\n\nTry: choose a slide in the list. Type another title in the properties and watch the list follow. Change the page colour, the text size and Bold. Choose The lantern walk, then Chosen thing, and change the width of the picture. Show the grid is under Arrange.\n\nNot built yet.' },
  { id: 'SlidesPresent', title: 'Show the slides', body: present, page: 'slides', w: 1440, h: 900, note: 'The show, with the side only the speaker sees: time, next slide and notes. On a second screen the audience gets the slide alone.\n\nTry: click the slide or the arrows. Switch on the light dot, the pen and the black screen. Start and pause the time. Hide the notes.\n\nNot built yet. The keys named in the panel do nothing in the drawing.' },
];
