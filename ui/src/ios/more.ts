// The last tab: every page that has no place of its own in the bar, every part of the settings, and the open pages.
import { tp, t } from '../i18n';
import { redraw } from '../load';
import { filterBy } from '../regex/search-box';
import { PAGES, PAGE_GROUPS } from '../pages';
import { destinations } from '../catalog';
import { notifications } from '../notifications';
import { openPalette } from '../palette';
import { openAccess } from '../a11y';
import { openLayouts, openTabSearch, resetLayout } from '../dock';
import { closeTab, openEveryTab, reopenTab } from '../tabs';
import { SECTIONS, SECTION_ICONS, sectionTitle } from '../views/settings-items';
import { me } from '../files/state';
import type { Line, Page } from './describe';
import { field, searchOf } from './files';
import { topTools } from './top';
import { colours } from './settings';

const go = (hash: string) => () => { location.hash = hash; };
/** Each page in a few words, so that nobody has to open it to know what it is for. */
const SAYS: Record<string, () => string> = {
  drives: () => (me().drives ? tp('Each with its own files and places', '每隻有自己嘅檔案同地方') : tp('Your files as a disk of the computer', '將檔案變做電腦嘅一隻碟')), recent: () => tp('Newest first', '最新行先'), starred: () => tp('What you want close at hand', '你想就手攞到嘅嘢'), bin: () => tp('Waits until you empty it', '等到你清空為止'), search: () => tp('Names, tags, notes and folders', '檔名、標籤、備註同資料夾'),
  places: () => tp('Where the locked copies go', '鎖好嘅副本擺去邊'), downloads: () => tp('Files from a web address', '由網址攞檔案'), vpn: () => tp('Send everything through a VPN', '全部經 VPN 送'), host: () => tp('Keep accounts on a computer of your own', '喺自己部機擺戶口'),
  account: () => tp('Password, devices, lock and sign out', '密碼、裝置、上鎖同登出'), activity: () => tp('What runs and what waits', '做緊同等緊嘅嘢'), resets: () => tp('When Codex may start afresh', 'Codex 幾時可能重設'), appearance: () => tp('Colours, rainbow and shapes', '顏色、彩虹同形狀'), locks: () => tp('PIN and what it covers', 'PIN 同佢鎖啲乜'),
};
export function moreScreen(): Page {
  const q = searchOf('more'), unread = notifications.unread();
  const line = (p: (typeof PAGES)[number]): Line => ({ id: p.id, title: p.emojiOnly ?? t(p.key), sub: p.emojiOnly ? undefined : SAYS[p.id]?.(), icon: p.emojiOnly ? undefined : p.icon, badge: p.id === 'notifications' && unread ? String(unread) : undefined, after: 'next', run: go(`#/${p.id}`) });
  const base = { id: 'more', title: t('shell.more'), tools: topTools(), search: field(q, t('catalog.search'), redraw) };
  if (q.text) {
    const f = filterBy(q, destinations(), (d) => `${d.label} ${d.detail} ${d.words}`, redraw);
    return { ...base, search: field(q, t('catalog.search'), redraw, f.error), parts: [f.items.length ? { id: 'found', style: 'lines', items: f.items.map((d) => ({ id: d.href, title: d.label, sub: d.detail, icon: d.icon, after: 'next', run: go(d.href) })) } : { id: 'none', style: 'empty', items: [{ id: 'none', title: t('command.none'), icon: 'search_off', tone: 'sc' }] }] };
  }
  const shown = PAGES.filter((p) => !['home', 'files', 'photos', 'shared'].includes(p.id) && (p.id !== 'drives' || me().can.drive || me().drives));
  return { ...base, parts: [
    { id: 'first', style: 'tiles', items: [{ id: 'tools', title: t('nav.tools'), icon: 'handyman', tone: 'p', run: go('#/tools') }, { id: 'colours', title: tp('Colours', '顏色'), icon: 'palette', tone: 'tc', run: colours }, { id: 'duck', title: '🐤', tone: 'sc', run: go('#/confusion') }] },
    ...PAGE_GROUPS.map((g) => ({ id: g, style: 'lines' as const, title: t(`catalog.group.${g}`), items: shown.filter((p) => p.group === g && p.id !== 'confusion').map(line) })),
    { id: 'settings', style: 'lines', title: t('nav.settings'), items: [...SECTIONS.map((id) => ({ id: `s ${id}`, title: sectionTitle(id), icon: SECTION_ICONS[id], after: 'next', run: go(`#/settings/${id}`) })), { id: 'motion', title: t('motion.title'), icon: 'animation', after: 'next', run: go('#/settings/motion') }, { id: 'access', title: t('a11y.button'), icon: 'accessibility_new', after: 'next', run: openAccess }] },
    { id: 'open', style: 'lines', title: tp('Open pages', '開咗嘅頁'), items: [{ id: 'tabs', title: t('dock.find'), icon: 'tab', after: 'next', run: openTabSearch }, { id: 'every', title: t('action.openEveryTab'), icon: 'tab_group', run: openEveryTab }, { id: 'back', title: t('tabs.reopen'), icon: 'restore_page', run: reopenTab }, { id: 'layouts', title: t('dock.layouts'), icon: 'dashboard', after: 'next', run: openLayouts }, { id: 'reset', title: t('dock.reset'), icon: 'restart_alt', run: resetLayout }, { id: 'any', title: t('palette.placeholder'), icon: 'tune', after: 'next', run: openPalette }, { id: 'again', title: t('command.reload'), icon: 'refresh', run: () => location.reload() }] },
  ] };
}
export { closeTab };
