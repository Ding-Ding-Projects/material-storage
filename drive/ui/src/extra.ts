// What the drive adds to the frame of every page: its work in the bar at the foot, and where a visit begins.
import { provide } from '../../../ui/src/workbar';
import { tp } from '../../../ui/src/i18n';
import { bytes } from '../../../ui/src/kit/format';
import { act, drive, watch } from './data';
import { settings } from '../../../ui/src/settings';
import { storage } from './door';
import { redraw } from '../../../ui/src/load';
import { workChanged } from '../../../ui/src/work-news';
provide('drive', () => { const d = drive(); if (!d?.signedIn) return []; const up = (d.uploads ?? []).filter((u) => ['going', 'waiting'].includes(u.state)); return [...up.slice(0, 5).map((u) => ({ id: `d:${u.backup ?? ''}${u.path}`, icon: 'cloud_upload', title: u.path.split('/').at(-1)!, waiting: u.state === 'waiting' && !u.got, share: u.size ? Math.min(1, u.got / u.size) : undefined, detail: `${bytes(Math.min(u.got, u.size))} / ${bytes(u.size)}`, href: '#/uploads', pause: () => void act('drive.pause', { paths: [u.backup ? `backup:${u.backup}/${u.path}` : u.path] }) })), ...(d.bringing ? [{ id: 'd:down', icon: 'cloud_download', title: tp('Coming down', '落緊嚟'), share: 1 - d.bringing.left / Math.max(1, d.bringing.total), detail: tp(`${d.bringing.left} files, ${bytes(d.bringing.bytes)}`, `${d.bringing.left} 個檔案，${bytes(d.bringing.bytes)}`), href: '#/drive' }] : [])]; });
// The page about what the app is doing is only drawn again when asked to.
watch(() => { workChanged(); if (location.hash === '#/confusion') redraw(); }); if (!location.hash || location.hash === '#/home') location.replace('#/drive');
// The icon beside the clock, the messages of Windows and the menu of Explorer speak as these pages do.
let told = ''; const words = () => { const s = settings.effective(), w = { language: s.language === 'yue' ? 'yue' : 'en', autoUpdate: s.autoUpdate !== false }, k = JSON.stringify(w); if (k !== told) { told = k; void storage('drive.words', w); } }; words(); settings.subscribe(words);
