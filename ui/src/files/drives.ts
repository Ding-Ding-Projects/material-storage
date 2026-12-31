// The files as a drive: a letter on Windows, a folder on Linux.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, plain, select, toggle } from '../c';
import { tp } from '../i18n';
import { load, refresh } from '../load';
import { zh } from '../cantonese';
import { act, me } from './state';
import { call } from './client';

interface Drive { on: boolean; at?: string; letter?: string; letters?: string[]; auto: boolean; can: boolean; why?: string; limit?: number; kind: 'windows' | 'linux' }
let busy = false, letter = '';
export function drivesPage(): TemplateResult {
  const top = html`<header class="f-head"><div><h1>${tp('Drives', '磁碟')}</h1><p class="muted">${tp('Every program on this computer can open and save your files, as on any disk. They stay locked everywhere else.', '呢部電腦每個程式都可以開同存你啲檔案，好似隻碟咁。喺其他地方就一直鎖住。')}</p></div></header>`;
  if (!me().can.drive) return html`<div class="f-page"><section class="f-sheet">${top}<div class="f-none"><span class="f-ic big" data-tone="grey">${icon('hard_drive')}</span><h2>${tp('This needs the Windows or Linux app', '要用 Windows 或者 Linux 版')}</h2><p>${tp('A browser and a phone cannot make a drive.', '瀏覽器同手機整唔到隻碟。')}</p></div></section></div>`;
  return load('drive', () => call<Drive>('drive.state'), (d) => {
    const go = async (on: boolean) => { busy = true; refresh('drive', true); await act(on ? 'drive.on' : 'drive.off', on ? { letter: letter || d.letter } : {}); busy = false; refresh('drive', true); };
    return html`<div class="f-page"><section class="f-sheet">${top}<div class="f-drive ${d.on ? 'on' : ''}">${plain() ? nothing : html`<span class="f-ic big" data-tone=${d.on ? 'green' : 'grey'}>${icon('hard_drive')}</span>`}<div><h2>${d.on ? tp(`Your files are at ${d.at}`, `你啲檔案喺 ${d.at}`) : tp('The drive is off', '隻碟熄咗')}</h2><p class="muted">${d.on ? tp('It is there while this app runs and you are signed in.', '呢個程式開住同登入咗就會喺度。') : d.can ? tp('One press and it is there. Nothing to install.', '撳一下就有，唔使裝嘢。') : zh(d.why)}</p></div>
      ${d.on ? html`${btn(tp('Open it', '打開佢'), () => void act('drive.open'), { icon: 'folder_open', important: true })}${btn(busy ? tp('Working', '做緊') : tp('Turn off', '熄咗佢'), () => void go(false), { kind: 'outlined', disabled: busy })}` : btn(busy ? tp('Making it', '整緊') : tp('Turn on', '開佢'), () => void go(true), { important: true, icon: 'power_settings_new', disabled: busy || !d.can })}</div>
      ${d.kind === 'windows' && !d.on && d.letters ? select(tp('Letter', '字母'), letter || d.letter || 'S:', d.letters.map((l): [string, string] => [l, l]), (v) => { letter = v; refresh('drive', true); }) : nothing}
      ${toggle(tp('Turn it on when the app starts', '開程式就開埋隻碟'), d.auto, async (v) => { await act('drive.auto', { on: v }); refresh('drive', true); })}
      ${d.kind === 'windows' ? html`<div class="f-tip">${plain() ? nothing : icon('info')}<div><strong>${(d.limit ?? 0) >= 4e9 ? tp('Files up to 4 GB can be opened from the drive', '隻碟開到最大 4 GB 嘅檔案') : tp('Windows opens files up to 50 MB from a drive like this', 'Windows 喺呢種碟淨係開到最大 50 MB')}</strong><p>${(d.limit ?? 0) >= 4e9 ? tp('That is the most Windows allows. In this app there is no such limit.', '呢個係 Windows 嘅上限。喺呢個程式入面就冇上限。') : tp('One setting of Windows raises that to 4 GB. It needs your yes as the administrator of this computer. In this app there is no such limit.', '改一個 Windows 設定就升到 4 GB，要你以管理員身分同意。喺呢個程式入面就冇上限。')}</p></div>${(d.limit ?? 0) >= 4e9 ? nothing : btn(tp('Raise it', '升佢'), async () => { await act('drive.raise'); refresh('drive', true); }, { kind: 'tonal' })}</div>` : nothing}</section></div>`;
  });
}
