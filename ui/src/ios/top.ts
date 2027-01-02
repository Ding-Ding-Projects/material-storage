// What is at the top of the first pages, and the sheets behind it: the person, what goes on, and everything that can be added.
import { tp, t, tf } from '../i18n';
import { me, places, copyPlaces, folder } from '../files/state';
import { notifications } from '../notifications';
import { bytes } from '../kit/format';
import { placeName } from '../files/view';
import { allWork } from '../workbar';
import { openAccess } from '../a11y';
import { openPalette } from '../palette';
import { hereFolder } from '../commands';
import { newDocument } from '../docs/way-in';
import * as pick from '../files/pick';
import * as a from '../files/actions';
import { act } from '../files/state';
import type { Line, Part } from './describe';
import { sheet, sifted } from './menus';
import { workCards } from './files';

const go = (hash: string) => () => { location.hash = hash; };
/** Lines that other parts put into the sheet of the person, such as a switch between drives. */
const more: (() => Line[])[] = [];
export const alsoForPerson = (f: () => Line[]): void => { more.push(f); };
/** What of everything that goes on is done, from nothing to all. */
export function share(): number | undefined { const l = allWork().filter((w) => !w.waiting); if (!l.length) return undefined; const known = l.filter((w) => w.share !== undefined); return known.length ? known.reduce((n, w) => n + w.share!, 0) / known.length : 0.1; }

export function topTools(): Line[] {
  const unread = notifications.unread(), email = me().email ?? '?';
  return [
    { id: 'bell', title: unread ? `${t('nav.notifications')}, ${tf('notices.unreadCount', { count: unread })}` : t('nav.notifications'), icon: 'notifications', badge: unread ? String(unread) : undefined, run: go('#/notifications') },
    { id: 'me', title: `${t('nav.account')}: ${email}`, icon: '@face', badge: email[0].toUpperCase(), share: share(), run: person },
  ];
}
export function person(): void {
  sheet('person', (s) => {
    const l = workCards(6), on = copyPlaces(), unread = notifications.unread();
    return { id: 'person', title: me().email ?? '', sub: tp(`${bytes(me().here?.bytes ?? 0)} on this iPhone`, `呢部 iPhone 有 ${bytes(me().here?.bytes ?? 0)}`), ...sifted('person', s, tp('Search here', '喺呢度搵'), [
      l.length > 0 && { id: 'work', style: 'cards', title: tp('Going on now', '而家做緊'), more: t('nav.activity'), onMore: go('#/activity'), items: l },
      { id: 'ways', style: 'lines', items: [...more.flatMap((f) => f()),
        { id: 'places', title: t('nav.places'), sub: places().length ? (on.length ? on.map(placeName).join(', ') : tp('Nothing copies right now', '而家冇嘢抄緊')) : tp('Only on this iPhone so far', '暫時淨係喺呢部 iPhone'), icon: 'cloud', after: 'next', run: go('#/places') },
        { id: 'sync', title: tp('Look for changes now', '即刻睇下有冇改動'), icon: 'sync', run: () => void act('sync') },
        { id: 'notices', title: t('nav.notifications'), sub: tf('notices.unreadCount', { count: unread }), icon: 'notifications', after: 'next', run: go('#/notifications') },
        { id: 'account', title: t('nav.account'), sub: tp('Password, devices, lock and sign out', '密碼、裝置、上鎖同登出'), icon: 'account_circle', after: 'next', run: go('#/account') },
      ] },
      { id: 'app', style: 'lines', items: [
        { id: 'find', title: t('palette.placeholder'), icon: 'tune', after: 'next', run: openPalette }, { id: 'access', title: t('a11y.button'), icon: 'accessibility_new', after: 'next', run: openAccess },
        { id: 'look', title: tp('Colours and rainbow', '顏色同彩虹'), icon: 'palette', after: 'next', run: () => void import('./settings').then((m) => m.colours()) }, { id: 'settings', title: t('nav.settings'), icon: 'settings', after: 'next', run: go('#/settings') },
      ] },
    ]) };
  });
}
/** The sheet of the large button. It adds to the folder that is open. */
export function add(): void {
  const at = hereFolder(), name = at === 'root' ? t('nav.files') : folder(at).value?.folder.name ?? t('nav.files');
  const line = (id: string, title: string, icon: string, run: () => unknown, next = false): Line => ({ id, title, icon, after: next ? 'next' : undefined, run });
  sheet('add', (s) => ({ id: 'add', title: tp(`Add to ${name}`, `加去 ${name}`), sub: tp('Locked on this iPhone before anything leaves it', '喺呢部 iPhone 鎖好先會送出去'), ...sifted('add', s, tp('Search what you can add', '搵可以加乜'), [
    { id: 'big', style: 'tiles', items: [{ ...line('photo', tp('Take a photo', '影張相'), 'photo_camera', () => a.choose(at, 'photo')), tone: 'p' }, { ...line('photos', t('nav.photos'), 'photo_library', () => a.choose(at, 'photos')), tone: 'tc' }, { ...line('files', tp('Files', '檔案'), 'upload_file', () => a.choose(at, 'files')), tone: 'sc' }] },
    { id: 'new', style: 'lines', items: [pick.clip.ids.length > 0 && line('paste', tp(`Paste ${pick.clip.ids.length}`, `貼上 ${pick.clip.ids.length} 樣`), 'content_paste', () => a.paste(at)), line('folder', tp('New folder', '新資料夾'), 'create_new_folder', () => a.newFolder(at)), line('whole', tp('Add a folder', '加成個資料夾'), 'drive_folder_upload', () => a.choose(at, 'folder')), line('doc', tp('New document', '新文件'), 'description', () => newDocument(at)), line('text', tp('New text file', '新文字檔'), 'note_add', () => a.newText(at))] },
    { id: 'more', style: 'lines', items: [line('place', tp('Connect a storage place', '接駁儲存地方'), 'cloud', go('#/places'), true), line('tool', tp('Open a tool', '開個工具'), 'handyman', go('#/tools'), true)] },
  ] as Part[]) }));
}
