// The files' own part of the Settings page.
import type { SettingItem } from '../views/settings-items';
import { screenOn, setScreenOn } from './away';
import { redraw } from '../load';
import { btn, select, toggle } from '../c';
import { idleAfter, setIdle } from './idle';
import { tp } from '../i18n';
import { docOpen, outsideOpener, setDocOpen } from '../docs/opening';
import { bytes } from '../kit/format';
import { act, me, places } from './state';
import { changePassword } from './auth';
import { isPhone, named, openWith, phoneNow } from './face';
import { faceAbout, faceSwitch, hideSwitch } from './face-pages';
import { vpnWords } from './vpn';

const go = (hash: string) => () => { location.hash = hash; };
export const FILE_ITEMS: SettingItem[] = [
  { id: 'files-account', section: 'connection', label: 'files.set.account', help: 'files.set.account.help', from: () => (me().email ? tp(`Signed in as ${me().email}`, `登入咗做 ${me().email}`) : tp('Nobody is signed in', '冇人登入')), control: () => btn(tp('Open', '打開'), go('#/account'), { kind: 'tonal' }) },
  { id: 'files-places', section: 'connection', label: 'files.set.places', help: 'files.set.places.help', from: () => tp(places().length === 1 ? '1 place connected' : `${places().length} places connected`, `接駁咗 ${places().length} 個地方`), control: () => btn(tp('Open', '打開'), go('#/places'), { kind: 'tonal' }) },
  { id: 'files-web', section: 'connection', label: 'files.set.web', help: 'files.set.web.help', control: () => btn(tp('Open', '打開'), go('#/downloads'), { kind: 'tonal' }) },
  { id: 'files-vpn', section: 'connection', label: 'files.set.vpn', help: 'files.set.vpn.help', from: () => vpnWords().line, control: () => btn(tp('Open', '打開'), go('#/vpn'), { kind: 'tonal' }) },
  { id: 'files-screen', section: 'connection', label: 'files.set.screen', help: 'files.set.screen.help', when: isPhone, words: 'display awake transfer upload screen', from: () => tp('This device only', '淨係呢部機'), control: () => toggle(tp('Keep screen on during transfers', '傳送期間保持螢幕亮著'), screenOn(), enabled => { setScreenOn(enabled); redraw(); }) },
  { id: 'files-password', section: 'connection', label: 'files.set.password', help: 'files.set.password.help', from: () => tp('Known only to you', '淨係你知'), control: () => btn(tp('Change', '改'), changePassword, { kind: 'text' }) },
  { id: 'files-face', section: 'connection', label: 'files.set.face', help: 'files.set.face.help', named: openWith, when: isPhone, words: 'face finger fingerprint Face ID Touch ID lock code biometric 樣 面容 指紋 手指 鎖 密碼', from: () => tp('This device only', '淨係呢部機'), control: () => faceSwitch(), wide: () => faceAbout() },
  { id: 'files-idle', section: 'connection', label: 'files.set.idle', help: 'files.set.idle.help', explain: () => (isPhone() ? named('Your files stay open until you lock them or sign out, also when the app is closed and opened again. With a time here, they lock after that long without a touch, or when you leave the app. Then the button for {name} opens them, and your password always does.', '你啲檔案會一直開住，直到你鎖或者登出，閂咗個程式再打開都係。揀咗時間，咁耐冇掂過或者離開個程式就會鎖。用 {name} 都開到，用密碼就一定開到。') : undefined), from: () => tp('This device only', '淨係呢部機'), control: () => select(tp('Lock by itself', '自己鎖'), String(idleAfter()), [['0', tp('Never', '唔會')], ['-1', tp('When the app is left', '離開個程式就鎖')], ['1', tp('After 1 minute', '1 分鐘後')], ['5', tp('After 5 minutes', '5 分鐘後')], ['15', tp('After 15 minutes', '15 分鐘後')], ['60', tp('After 1 hour', '1 個鐘後')]], (v) => setIdle(Number(v))) },
  { id: 'files-cover', section: 'connection', label: 'files.set.cover', help: 'files.set.cover.help', when: isPhone, words: 'cover hide list open apps recent screenshot 遮住 程式', explain: () => (phoneNow()?.shots ? tp('This device can only do it by making no screenshots of the app at all while this is on.', '呢部機要做到，開住嗰陣就完全影唔到個程式嘅畫面。') : undefined), from: () => tp('This device only', '淨係呢部機'), control: () => hideSwitch() },
  { id: 'files-leave', section: 'data', label: 'files.set.leave', help: 'files.set.leave.help', words: 'delete remove uninstall app phone safe uploaded recovery key 刪 移除 app 上載 鎖匙', control: () => btn(tp('Look', '睇吓'), () => void import('./leave').then((m) => m.openLeave()), { kind: 'tonal' }) },
  { id: 'files-office', section: 'data', label: 'files.set.office', help: 'files.set.office.help', from: () => tp('This device only', '淨係呢部機'), control: (_, update) => select(tp('A double click on a document, sheet or slides', '喺文件、試算表或者簡報上面撳兩下'), docOpen(), [['here', tp('Opens it in Material Docs', '用 Material Docs 打開')], ...(outsideOpener() ? [['other', tp('Opens it in another program', '用第二個程式打開')] as [string, string]] : []), ['show', tp('Shows it, without editing', '淨係睇，唔改')]], (v) => { setDocOpen(v); update(); }) },
  { id: 'files-room', section: 'data', label: 'files.set.room', help: 'files.set.room.help', from: () => tp(`${bytes(me().here?.bytes ?? 0)} on this device`, `呢部機有 ${bytes(me().here?.bytes ?? 0)}`), control: () => btn(tp('Make room', '騰位'), () => void act('makeRoom', {}, tp('Done', '搞掂')), { kind: 'text' }) },
];
