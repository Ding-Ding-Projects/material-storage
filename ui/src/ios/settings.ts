// The first page of the settings, and the sheet with the colours, as the iPhone draws them.
import { tp, t, tr } from '../i18n';
import { redraw } from '../load';
import { settings } from '../settings';
import { filterBy } from '../regex/search-box';
import { ITEMS, SECTIONS, SECTION_ICONS, sectionTitle, set } from '../views/settings-items';
import { SEEDS } from '../roles';
import { accentPicker, accentRainbow, keptColours, openPicker, rainbowStore } from '../personal/picker';
import type { Line, Page, Part } from './describe';
import { field, searchOf } from './files';
import { drawSheets, sheet, sifted } from './menus';
import { choices as lockScreen, here as hasLockScreen } from './live';

const go = (hash: string) => () => { location.hash = hash; };
const SAYS = (): Partial<Record<(typeof SECTIONS)[number], string>> => ({ appearance: tp('Colours, rainbow, light and dark', '顏色、彩虹、光暗'), wording: tp('Your own words in the app', '用你自己嘅字眼'), access: tp('Larger text, calmer movement', '大啲字，郁得慢啲'), data: tp('Take the settings out or bring them in', '匯出或者匯入設定') });
export function settingsScreen(): Page {
  const q = searchOf('settings'), base = { id: 'settings', title: t('nav.settings'), sub: tp('Every choice applies at once', '揀咗即刻生效') };
  const textOf = (i: (typeof ITEMS)[number]) => [i.label, i.help, `settings.section.${i.section}`].filter(Boolean).map((k) => `${tr(k!, 'en')} ${tr(k!, 'yue')}`).join(' ');
  const f = q.text ? filterBy(q, ITEMS, textOf, redraw) : undefined;
  return { ...base, search: field(q, tp('Find a setting', '搵設定'), redraw, f?.error), parts: f ? [
    f.items.length ? { id: 'found', style: 'lines', items: f.items.map((i): Line => ({ id: i.id, title: t(i.label), sub: sectionTitle(i.section), icon: SECTION_ICONS[i.section], after: i.flip ? (i.flip.get(settings.get()) ? 'on' : 'off') : 'next', run: i.flip ? () => { i.flip!.set(!i.flip!.get(settings.get())); redraw(); } : go(`#/settings/${i.section}/${i.id}`) })) } : { id: 'none', style: 'empty', items: [{ id: 'none', title: t('command.none'), icon: 'search_off', tone: 'sc' }] },
  ] : [
    { id: 'colours', style: 'tiles', items: [{ id: 'colours', title: tp('Colours', '顏色'), icon: 'palette', tone: 'p', run: colours }, { id: 'look', title: t('nav.appearance'), icon: 'format_paint', tone: 'tc', run: go('#/appearance') }, { id: 'locks', title: t('nav.locks'), icon: 'lock', tone: 'sc', run: go('#/locks') }] },
    { id: 'sections', style: 'lines', items: [...SECTIONS.map((id) => ({ id, title: sectionTitle(id), sub: SAYS()[id], icon: SECTION_ICONS[id], after: 'next', run: go(`#/settings/${id}`) })), { id: 'motion', title: t('motion.title'), icon: 'animation', after: 'next', run: go('#/settings/motion') }, hasLockScreen() && { id: 'lock screen', title: tp('On the lock screen', '喺鎖機畫面'), sub: tp('Live activities and widgets', '即時動態同小工具'), icon: 'mobile_lock_portrait', after: 'next', run: () => void lockScreen() }] },
  ] };
}
/** The colour of the app, the rainbow, light or dark and the glass, each one tap away. */
export function colours(): void {
  const again = () => { redraw(); drawSheets(); };
  sheet('colours', (s) => {
    const now = settings.get(), moving = accentRainbow.on(), dye = (hex: string, id = hex): Line => ({ id, title: `${t('set.colour')} ${hex}`, colour: hex, picked: (!moving && now.seedColor.toLowerCase() === hex.toLowerCase()) || undefined, also: undefined, run: () => { if (accentRainbow.on()) accentRainbow.set(false); set({ seedColor: hex }, 'theme colour'); again(); } });
    const one = (id: string, title: string, icon: string, on: boolean, run: () => void): Line => ({ id, title, icon, picked: on || undefined, run: () => { run(); again(); } });
    const kept = keptColours.get().filter((c) => c.length === 7).slice(0, 10);
    return { id: 'colours', title: tp('Colours', '顏色'), sub: tp('The whole app is made from one colour', '成個程式由一隻色整出嚟'), ...sifted('colours', s, tp('Search here', '喺呢度搵'), [
      { id: 'dyes', style: 'colours', items: [...SEEDS.map((x) => dye(x.hex)), { id: 'rainbow', title: t('set.rainbow'), colour: 'rainbow', picked: moving || undefined, run: () => { accentRainbow.set(!moving); again(); } }, { id: 'any', title: tp('Any other colour', '其他顏色'), icon: 'colorize', run: () => openPicker(accentPicker(again)) }] },
      kept.length > 0 && { id: 'kept', style: 'colours', title: tp('Kept colours', '留低嘅顏色'), items: kept.map((c) => dye(c, `kept ${c}`)) },
      moving && { id: 'speed', style: 'chips', title: t('set.rainbow.speed'), items: [1, 2, 3, 4].map((n) => one(`speed ${n}`, [tp('Calm', '慢'), tp('Easy', '普通'), tp('Quick', '快'), tp('Wild', '好快')][n - 1], 'speed', rainbowStore.get().level === n, () => rainbowStore.set({ ...rainbowStore.get(), level: n }))) },
      { id: 'theme', style: 'chips', title: t('set.theme'), items: [one('system', t('set.system'), 'contrast', now.theme === 'system', () => set({ theme: 'system' }, 'theme')), one('light', t('set.theme.light'), 'light_mode', now.theme === 'light', () => set({ theme: 'light' }, 'theme')), one('dark', t('set.theme.dark'), 'dark_mode', now.theme === 'dark', () => set({ theme: 'dark' }, 'theme'))] },
      { id: 'glass', style: 'chips', title: t('set.glass'), items: ([['auto', 'auto_awesome'], ['little', 'blur_on'], ['solid', 'square']] as const).map(([g, i]) => one(`glass ${g}`, g === 'auto' ? tp('As this iPhone allows', '睇呢部 iPhone 夾唔夾') : t(`set.glass.${g}`), i, now.glass === g, () => set({ glass: g }, 'glass'))) },
      { id: 'look', style: 'lines', items: [{ id: 'plain', title: t('set.look.plain'), sub: tp('Light on memory, with the system\'s own type', '慳記憶體，用系統字款'), icon: 'format_shapes', after: now.look === 'plain' ? 'on' : 'off', also: () => { set({ look: now.look === 'plain' ? 'modern' : 'plain' }, 'look'); again(); } }, { id: 'parts', title: tp('Colour, shape and text of each part', '每樣嘢嘅顏色、形狀同字'), icon: 'format_paint', after: 'next', run: go('#/appearance') }] },
    ] as (Part | false)[]) };
  }, {});
}
