// The files' own part of the Settings page.
import type { SettingItem } from '../views/settings-items';
import { btn, select } from '../c';
import { idleAfter, setIdle } from './idle';
import { tp } from '../i18n';
import { docOpen, outsideOpener, setDocOpen } from '../docs/opening';
import { bytes } from '../kit/format';
import { act, me, places } from './state';
import { changePassword } from './auth';
import { vpnWords } from './vpn';

const go = (hash: string) => () => { location.hash = hash; };
export const FILE_ITEMS: SettingItem[] = [
  { id: 'files-account', section: 'connection', label: 'files.set.account', help: 'files.set.account.help', from: () => (me().email ? tp(`Signed in as ${me().email}`, `登入咗做 ${me().email}`) : tp('Nobody is signed in', '冇人登入')), control: () => btn(tp('Open', '打開'), go('#/account'), { kind: 'tonal' }) },
  { id: 'files-places', section: 'connection', label: 'files.set.places', help: 'files.set.places.help', from: () => tp(places().length === 1 ? '1 place connected' : `${places().length} places connected`, `接駁咗 ${places().length} 個地方`), control: () => btn(tp('Open', '打開'), go('#/places'), { kind: 'tonal' }) },
  { id: 'files-web', section: 'connection', label: 'files.set.web', help: 'files.set.web.help', control: () => btn(tp('Open', '打開'), go('#/downloads'), { kind: 'tonal' }) },
  { id: 'files-vpn', section: 'connection', label: 'files.set.vpn', help: 'files.set.vpn.help', from: () => vpnWords().line, control: () => btn(tp('Open', '打開'), go('#/vpn'), { kind: 'tonal' }) },
  { id: 'files-password', section: 'connection', label: 'files.set.password', help: 'files.set.password.help', from: () => tp('Known only to you', '淨係你知'), control: () => btn(tp('Change', '改'), changePassword, { kind: 'text' }) },
  { id: 'files-idle', section: 'connection', label: 'files.set.idle', help: 'files.set.idle.help', from: () => tp('This device only', '淨係呢部機'), control: () => select(tp('Lock by itself', '自己鎖'), String(idleAfter()), [['0', tp('Never', '唔會')], ['-1', tp('When the app is left', '離開個程式就鎖')], ['1', tp('After 1 minute', '1 分鐘後')], ['5', tp('After 5 minutes', '5 分鐘後')], ['15', tp('After 15 minutes', '15 分鐘後')], ['60', tp('After 1 hour', '1 個鐘後')]], (v) => setIdle(Number(v))) },
  { id: 'files-office', section: 'data', label: 'files.set.office', help: 'files.set.office.help', from: () => tp('This device only', '淨係呢部機'), control: (_, update) => select(tp('A double click on a document or a sheet', '喺文件或者試算表上面撳兩下'), docOpen(), [['here', tp('Opens it in Material Docs', '用 Material Docs 打開')], ...(outsideOpener() ? [['other', tp('Opens it in another program', '用第二個程式打開')] as [string, string]] : []), ['show', tp('Shows it, without editing', '淨係睇，唔改')]], (v) => { setDocOpen(v); update(); }) },
  { id: 'files-room', section: 'data', label: 'files.set.room', help: 'files.set.room.help', from: () => tp(`${bytes(me().here?.bytes ?? 0)} on this device`, `呢部機有 ${bytes(me().here?.bytes ?? 0)}`), control: () => btn(tp('Make room', '騰位'), () => void act('makeRoom', {}, tp('Done', '搞掂')), { kind: 'text' }) },
];
