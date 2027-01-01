// When something is missing or wrong, and the other looks.
import { t, ic, ib, btn, link, on, when, flag, pick, pop, does, sheet, chips, sw, finder, search, builder } from './kit.mjs';
import { HOLIDAYS, screen, head, allSearch, safety, grp, line, rowsList, nothing, note } from './parts.mjs';
import { home } from './start.mjs';
import { top, folder } from './files.mjs';
import { uploads } from './adding.mjs';
const empty = () => { const html = screen({ at: 'Home', top: head(t('Home')), body: `${allSearch()}<div class="saf two me">${ic('cloud', 26)}<span class="f1"><b>${t('No storage place yet')}</b><small>${t('Files stay only on this phone until you connect one.')}</small></span>${link(t('Connect'), 'Places', '')}</div><div class="emp"><span class="rnd">${ic('folder', 44)}</span><h2>${t('Ready for your files')}</h2><p class="s2">${t('Everything is locked on this phone before it goes anywhere.')}</p>${link(t('Photos and files'), 'Added', 'p w', 'image')}${link(t('Add a folder'), 'Added', 'n w', 'folder')}</div>${grp(line('play', t('A short tour'), { act: does('This is not drawn on a board', { undo: false }) }), line('computer', t('I have files on a computer'), { act: does('This is not drawn on a board', { undo: false }) }))}` }); return html; };
const notices = () => {
  const reach = pop(), N = [['warn', 'GitHub needs you', '14:02', 1], ['check', '12 files are safe', '13:40', 2], ['link', 'Your link was opened', '11:02', 2], ['download', '12 pictures are on the phone', 'yesterday', 2], ['update', 'A new version is there', 'yesterday', 2]], by = pick(3);
  const L = rowsList(N.map(([i, n, s, g]) => [[n], i, t(n), /\d/.test(s) ? s : t(s), g]), { label: 'Search notifications', group: by, acts: [['check', 'Read', 'keep:{n} marked as read'], ['close', 'Dismiss', 'gone:{n} dismissed', 'red']], end: (r, i) => (i ? '' : link(t('See'), 'Places', 't')) });
  return { html: screen({
    at: '', mark: '!', pickable: true, pkh: L.pickHead(), foot: L.pickBar(), top: head(t('Notifications'), { back: 'Main', plain: true }),
    sheets: `${sheet(reach, t('What reaches me'), `${grp([['When a place needs me', 1], ['When everything is safe', 0], ['When someone opens a link', 1], ['News about the app', 0]].map(([n, o]) => `<div class="gl"><span class="f1"><b>${t(n)}</b></span>${sw(t(n), !!o)}</div>`))}<h3>${t('Quiet hours')}</h3>${chips(t('Quiet hours'), [t('never'), '22:00 - 07:00', t('all day')], pick(3, 1))}`, { foot: btn(t('Done'), 'p', '', `${reach}.no`) })}${L.extra()}`,
    body: `${L.search()}${grp(line('tune', t('What reaches me'), { sub: t('and quiet hours'), act: `${reach}.tap` }))}${chips(t('Show'), [t('All'), t('Needs you'), t('For your information')], by)}<section><div class="sech"><h2>${t('Today and yesterday')}</h2>${L.select()}</div><div class="lst">${L.list()}</div>${nothing(L.f.k)}</section>`,
  }), ...L.run };
};
export const TROUBLE = [
  { name: 'Empty', title: 'The first day', body: empty, note: 'Nothing here yet. The line says honestly that files would live only on this phone, and two buttons do the first thing.\n\nTry: Photos and files, Connect.\n\nNot built in this form.' },
  { name: 'Offline', title: 'Without a connection', dark: true, body: () => top({ saf: 'off', mark: '!' }), note: 'Nothing is lost and nothing has to be pressed. Everything that is kept on the phone still opens.\n\nTry: the line.\n\nThe line is being built on another branch.' },
  { name: 'UploadFailed', title: 'A file was not sent', body: () => uploads('sent', 0, true), note: 'What failed comes first, with the reason in words and its own button. One press tries everything again.\n\nTry: Try again, Needs you, Select.\n\nNot built: the reason per file and many at once.' },
  { name: 'Notices', title: 'Notifications', body: notices, note: 'What reaches me stands at the top instead of at the end. Dismissing has an Undo.\n\nTry: What reaches me, Needs you, Select and Dismiss.\n\nNot built: picking many, Undo.' },
  { name: 'LargeText', title: 'Large text, 360 wide', w: 360, h: 780, cls: 'big', body: () => folder({ filters: { not: 1 }, files: HOLIDAYS }), note: 'Text a third larger on a narrow phone. Rows grow, the tool row wraps, nothing scrolls sideways and nothing is cut off.\n\nTry: Filter, the dots, Select.\n\nNot built.' },
  { name: 'Plain', title: 'The plain look, 360 wide', w: 360, h: 780, cls: 'plain0', body: () => home({ count: 5 }), note: 'The plain look keeps the same order and the same places, with words instead of icons and lines instead of glass.\n\nTry: Select, Add, the dots, which are called More here.\n\nNot built. Its menu bar becomes All commands in More.' },
  { name: 'Cantonese', title: 'In Cantonese', cantonese: true, dark: true, body: () => folder({ open: 'menu' }), note: 'Every board can be read in Cantonese with the switch in Tweaks. This one starts that way, with the menu that has the most words.\n\nTry: the groups, the search, then close it.\n\nThe new words still need a Cantonese reader.' },
];
