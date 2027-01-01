// The drives of the account, and each of them as a letter on Windows or a folder on Linux.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, plain, select, toggle } from '../c';
import { tp } from '../i18n';
import { load, refresh } from '../load';
import { zh } from '../cantonese';
import { act, me } from './state';
import { call, DriveRow } from './client';
import { drivePage, drivesList, drivesNow } from './my-drives';

interface Drive { on: boolean; at?: string; letter?: string; letters?: string[]; auto: boolean; can: boolean; why?: string; limit?: number; kind: 'windows' | 'linux' }
let busy = false, letter = '';
export function drivesPage(id?: string): TemplateResult {
  const l = drivesNow(), letters = (d?: DriveRow) => (me().can.drive ? html`<h2>${tp('On this computer', '喺呢部電腦')}</h2><p class="muted">${tp('Every program on this computer can open and save these files, as on any disk. They stay locked everywhere else.', '呢部電腦每個程式都可以開同存呢啲檔案，好似隻碟咁。喺其他地方就一直鎖住。')}</p>${letterCard(d)}` : nothing);
  return id ? drivePage(id, letters) : drivesList(l.length < 2 ? letters(l[0]) : me().can.drive ? html`<p class="muted">${tp('Each drive can also be a letter in Explorer, or a folder on Linux. Press the three dots, then About this drive.', '每隻碟都可以喺 Explorer 做個字母，喺 Linux 就係個資料夾。撳三點，再撳「關於呢隻碟」。')}</p>` : nothing);
}
function letterCard(x?: DriveRow): TemplateResult {
  const key = `drive:${x?.id ?? ''}`, at = x ? { in: x.id } : {};
  return load(key, () => call<Drive>('drive.state', at), (d) => {
    const go = async (on: boolean) => { busy = true; refresh(key, true); await act(on ? 'drive.on' : 'drive.off', { ...at, ...(on ? { letter: letter || d.letter } : {}) }); busy = false; refresh(key, true); };
    return html`<div class="f-drive ${d.on ? 'on' : ''}">${plain() ? nothing : html`<span class="f-ic big" data-tone=${d.on ? 'green' : 'grey'}>${icon('hard_drive')}</span>`}<div><h2>${d.on ? tp(`Your files are at ${d.at}`, `你啲檔案喺 ${d.at}`) : tp('The drive is off', '隻碟熄咗')}</h2><p class="muted">${d.on ? tp('It is there while this app runs and you are signed in.', '呢個程式開住同登入咗就會喺度。') : d.can ? tp('One press and it is there. Nothing to install.', '撳一下就有，唔使裝嘢。') : zh(d.why)}</p></div>
      ${d.on ? html`${btn(tp('Open it', '打開佢'), () => void act('drive.open', at), { icon: 'folder_open', important: true })}${btn(busy ? tp('Working', '做緊') : tp('Turn off', '熄咗佢'), () => void go(false), { kind: 'outlined', disabled: busy })}` : btn(busy ? tp('Making it', '整緊') : tp('Turn on', '開佢'), () => void go(true), { important: true, icon: 'power_settings_new', disabled: busy || !d.can })}</div>
      ${d.kind === 'windows' && !d.on && d.letters ? select(tp('Letter', '字母'), letter || d.letter || 'S:', d.letters.map((l): [string, string] => [l, l]), (v) => { letter = v; refresh(key, true); }) : nothing}
      ${toggle(tp('Turn it on when the app starts', '開程式就開埋隻碟'), d.auto, async (v) => { await act('drive.auto', { ...at, on: v }); refresh(key, true); })}
      ${d.kind === 'windows' ? html`<div class="f-tip">${plain() ? nothing : icon('info')}<div><strong>${(d.limit ?? 0) >= 4e9 ? tp('Files up to 4 GB can be opened from the drive', '隻碟開到最大 4 GB 嘅檔案') : tp('Windows opens files up to 50 MB from a drive like this', 'Windows 喺呢種碟淨係開到最大 50 MB')}</strong><p>${(d.limit ?? 0) >= 4e9 ? tp('That is the most Windows allows. In this app there is no such limit.', '呢個係 Windows 嘅上限。喺呢個程式入面就冇上限。') : tp('One setting of Windows raises that to 4 GB. It needs your yes as the administrator of this computer. In this app there is no such limit.', '改一個 Windows 設定就升到 4 GB，要你以管理員身分同意。喺呢個程式入面就冇上限。')}</p></div>${(d.limit ?? 0) >= 4e9 ? nothing : btn(tp('Raise it', '升佢'), async () => { await act('drive.raise'); refresh(key, true); }, { kind: 'tonal' })}</div>` : nothing}`;
  });
}
