// SSH: servers of a person's own, with terminals, files, keys and doors. One sign-in for each server serves them all, and
// the Proxmox pages use the same.
import { TemplateResult } from 'lit';
import { html } from '../../../words';
import { btn } from '../../../c';
import { contextMenu } from '../../../ui';
import { tp } from '../../../i18n';
import { note } from '../parts';
import { tabs, user } from '../proxmox/frame';
import '../proxmox/look';
import './look';
import { bring } from './bring';
import { codeOf, fresh, known, ssh } from './client';
import { doors, newDoor, openOwn } from './doors';
import { files } from './files';
import { keptMenu, many } from './many';
import { keys, knownServers } from './keys';
import { form, go, servers } from './servers';
import { openTerminal, sessions, terminals } from './term';

const G = '#/tools/ssh';
export function view(p: string[]): TemplateResult {
  const all = known(), at = p[0] ?? ''; if (!all) return html`<div class="pv-alone">${ssh.error ? note('bad', html`<strong>${codeOf(ssh.error) === 'ssh-none' ? tp('Not from here', '呢度唔得') : tp('That did not work', '唔得')}</strong><div>${user(ssh.error.message)}</div>`, btn(tp('Try again', '再試'), () => void fresh(), { kind: 'outlined' })) : html`<div class="pv-wait" aria-busy="true"><i></i><i></i></div>`}</div>`;
  if (!all.can) return html`<div class="pv-alone">${note('plain', html`<strong>${tp('Not from here', '呢度唔得')}</strong><div>${tp('A page in a browser cannot open a line of this kind by itself. It works in the app for Windows, Linux, iPhone and Android, and in the web version on a host of your own, signed in with an account there.', '瀏覽器入面嘅網頁自己開唔到呢種線。Windows、Linux、iPhone 同 Android 嘅 app 就得，或者用自己主機嘅網頁版，用嗰度嘅戶口登入。')}</div>`)}</div>`;
  openOwn(all); if (at === 'doors' && p[1] === 'new') { newDoor(p[2]); history.replaceState(null, '', `${G}/doors`); }
  const pick = (): void => { if (all.hosts.length === 1) { openTerminal(all.hosts[0]); return; } const b = document.activeElement?.getBoundingClientRect(); if (!all.hosts.length) { go('add'); return; } contextMenu(b?.left ?? 200, b?.bottom ?? 200, all.hosts.map((h) => ({ label: h.name, icon: 'dns', run: () => void openTerminal(h) }))); };
  const body = at === 'terminal' ? terminals(pick, (h) => go('files', h.id), keptMenu) : at === 'files' ? files(all, p[1], p[2]) : at === 'add' ? form(all) : at === 'edit' ? form(all, p[1]) : at === 'keys' ? keys(all) : at === 'known' ? knownServers(all) : at === 'doors' ? doors(all) : at === 'many' ? many(all) : at === 'bring' ? bring() : servers(all), n = sessions().length;
  return html`<div class="pv-alone ssh">${tabs('SSH', ['', 'terminal', 'keys', 'known', 'doors', 'many'].includes(at) ? at || 'servers' : 'servers', [['servers', G, tp('Servers', '伺服器')], ['terminal', `${G}/terminal`, n ? tp(`Terminals (${n})`, `終端機（${n}）`) : tp('Terminals', '終端機')], ['doors', `${G}/doors`, tp('Doors', '門')], ['many', `${G}/many`, tp('Several at once', '幾部一齊')], ['keys', `${G}/keys`, tp('Keys', '鎖匙')], ['known', `${G}/known`, tp('Known servers', '識得嘅伺服器')]])}${body}</div>`;
}
