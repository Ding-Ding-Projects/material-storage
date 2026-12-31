// The files' own part of the Settings page.
import type { SettingItem } from '../views/settings-items';
import { btn } from '../c';
import { tp } from '../i18n';
import { bytes } from '../kit/format';
import { act, me, places } from './state';
import { changePassword } from './auth';

const go = (hash: string) => () => { location.hash = hash; };
export const FILE_ITEMS: SettingItem[] = [
  { id: 'files-account', section: 'connection', label: 'files.set.account', help: 'files.set.account.help', from: () => (me().email ? tp(`Signed in as ${me().email}`, `登入咗做 ${me().email}`) : tp('Nobody is signed in', '冇人登入')), control: () => btn(tp('Open', '打開'), go('#/account'), { kind: 'tonal' }) },
  { id: 'files-places', section: 'connection', label: 'files.set.places', help: 'files.set.places.help', from: () => tp(`${places().length} places connected`, `接駁咗 ${places().length} 個地方`), control: () => btn(tp('Open', '打開'), go('#/places'), { kind: 'tonal' }) },
  { id: 'files-password', section: 'connection', label: 'files.set.password', help: 'files.set.password.help', from: () => tp('Known only to you', '淨係你知'), control: () => btn(tp('Change', '改'), changePassword, { kind: 'text' }) },
  { id: 'files-room', section: 'data', label: 'files.set.room', help: 'files.set.room.help', from: () => tp(`${bytes(me().here?.bytes ?? 0)} on this device`, `呢部機有 ${bytes(me().here?.bytes ?? 0)}`), control: () => btn(tp('Make room', '騰位'), () => void act('makeRoom', {}, tp('Done', '搞掂')), { kind: 'text' }) },
];
