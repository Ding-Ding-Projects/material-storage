// Takes over what a person has from OpenSSH or PuTTY. What cannot come along is said.
import { onGone } from '../gone';
import { nothing, TemplateResult } from 'lit';
import { html } from '../../../words';
import { btn, icon, textField } from '../../../c';
import { redraw } from '../../../load';
import { tp } from '../../../i18n';
import { askFiles } from '../../../files/picker';
import { note, panel } from '../parts';
import { title, user } from '../proxmox/frame';
import { fresh, tell } from './client';

interface Found { files: number; hosts: { name: string; host: string; port: number; user: string; have: boolean }[]; left: string[]; keys: { name: string; locked: boolean; type?: string; have: boolean; bad?: string; certificate: boolean }[]; known: number; hidden: number }
const o = { at: 0, f: undefined as Found | undefined, hosts: new Set<string>(), keys: new Set<string>(), known: true, pass: {} as Record<string, string>, me: '', error: '', busy: false, did: undefined as { hosts: number; keys: number; known: number; not: { name: string; why: string }[] } | undefined };
export const forgetBring = (): void => { Object.assign(o, { at: 0, f: undefined, pass: {}, error: '', busy: false, did: undefined }); o.hosts.clear(); o.keys.clear(); };
onGone(forgetBring);
async function find(files?: { name: string; text: string }[]): Promise<void> { o.at = Date.now(); o.did = undefined; o.error = ''; try { const f = (o.f = await tell<Found>('find', { files })); o.hosts = new Set(f.hosts.filter((h) => !h.have).map((h) => h.name)); o.keys = new Set(f.keys.filter((k) => !k.have && !k.bad && !k.locked).map((k) => k.name)); o.known = !!f.known; } catch (e) { o.error = (e as Error).message; } redraw(); }
/** Windows writes its exports two bytes to a letter. */
const words = (b: ArrayBuffer): string => { const [x, y] = new Uint8Array(b, 0, Math.min(2, b.byteLength)); return new TextDecoder(x === 0xff && y === 0xfe ? 'utf-16le' : 'utf-8').decode(b); };
const other = async (): Promise<void> => { const l = await askFiles({ many: true }); if (l.length) await find(await Promise.all(l.filter((x) => x.size < 4 << 20).map(async (x) => ({ name: x.name, text: words(await x.arrayBuffer()) })))); };
async function take(): Promise<void> { o.busy = true; o.error = ''; redraw(); try { o.did = await tell('take', { hosts: [...o.hosts], keys: [...o.keys], known: o.known, pass: o.pass, me: o.me.trim() || 'root' }); o.pass = {}; await fresh(); } catch (e) { o.error = (e as Error).message; } o.busy = false; redraw(); }
const tick = (on: boolean, set: (x: boolean) => void, name: unknown, sub: unknown, off = false): TemplateResult => html`<label class="ssh-tick"><input type="checkbox" .checked=${on} ?disabled=${off} @change=${(e: Event) => { set((e.target as HTMLInputElement).checked); redraw(); }}> <span><span>${name}</span><small class="muted">${sub}</small></span></label>`;
export function bring(): TemplateResult {
  if (!o.at) { o.at = 1; void Promise.resolve().then(() => find()); } const f = o.f, some = !!f && (f.hosts.length || f.keys.length || f.known), flip = (s: Set<string>, n: string) => (x: boolean) => { if (x) s.add(n); else s.delete(n); };
  return html`<a class="t-back" href="#/tools/ssh">${icon('arrow_back')}${tp('All servers', '所有伺服器')}</a>${title(tp('Take them over', '搬過嚟'), f?.files ? tp('From what SSH and PuTTY keep on this computer. Nothing there is changed.', '由 SSH 同 PuTTY 喺呢部電腦記住嘅嘢。嗰度乜都唔會改。') : tp('Servers, keys and fingerprints from files of yours.', '由你啲檔案攞伺服器、鎖匙同指紋。'), btn(tp('Pick files', '揀檔案'), () => void other(), { kind: 'outlined', icon: 'folder_open' }))}
    ${o.did ? note('ok', html`<strong>${tp(`${o.did.hosts} servers, ${o.did.keys} keys and ${o.did.known} fingerprints are here now.`, `搬咗 ${o.did.hosts} 部伺服器、${o.did.keys} 條鎖匙同 ${o.did.known} 個指紋。`)}</strong>${o.did.not.map((x) => html`<div data-user-text>${x.name}: ${x.why}</div>`)}`, html`<a class="t-back" href="#/tools/ssh">${tp('Look at them', '睇下')}</a>`) : nothing}${o.error ? note('bad', user(o.error)) : nothing}
    ${!f ? (o.error ? nothing : html`<div class="pv-wait" aria-busy="true"><i></i></div>`) : !some ? note('plain', tp('Nothing was found by itself. Pick the files config, known_hosts and your keys, also the .ppk files of PuTTY or an export of its saved servers.', '自己搵唔到嘢。揀 config、known_hosts 同你啲鎖匙，PuTTY 嘅 .ppk 或者匯出嘅伺服器都得。')) : html`<div class="pv-two wide-left"><div class="pv-col">
      ${f.hosts.length ? panel(tp('Servers', '伺服器'), html`${f.hosts.map((h) => tick(o.hosts.has(h.name), flip(o.hosts, h.name), user(h.name), h.have ? tp('Is here already', '已經有') : user(`${h.user ? `${h.user}@` : ''}${h.host}${h.port === 22 ? '' : `:${h.port}`}`), h.have))}${f.hosts.some((h) => !h.user) ? textField(tp('Your name where none is written', '冇寫名嗰啲用咩名'), o.me, (x) => { o.me = x; }, { placeholder: 'root' }) : nothing}`) : nothing}
      ${f.keys.length ? panel(tp('Keys', '鎖匙'), html`${f.keys.map((k) => html`${tick(o.keys.has(k.name), flip(o.keys, k.name), user(k.name), k.have ? tp('Is here already', '已經有') : k.bad ? user(k.bad) : k.locked ? tp('Has a passphrase', '有密語') : user((k.type ?? '').replace('ssh-', '')), k.have || !!k.bad)}${k.locked && o.keys.has(k.name) ? textField(tp(`Passphrase of ${k.name}`, `${k.name} 嘅密語`), o.pass[k.name] ?? '', (x) => { o.pass[k.name] = x; }, { type: 'password' }) : nothing}`)}`) : nothing}
      ${f.known ? panel(tp('Known fingerprints', '識得嘅指紋'), tick(o.known, (x) => { o.known = x; }, tp(`${f.known} servers`, `${f.known} 部伺服器`), tp('So nothing is asked twice', '唔使問兩次'))) : nothing}</div>
    <div class="pv-col">${f.left.length || f.hidden ? note('warn', html`<strong>${tp('These stay behind', '呢啲搬唔到')}</strong>${f.left.map((x) => html`<div data-user-text>${x}</div>`)}${f.hidden ? html`<div>${tp(`${f.hidden} known servers are hidden by their own file.`, `${f.hidden} 部識得嘅伺服器喺佢自己個檔案度遮住咗。`)}</div>` : nothing}`) : nothing}<div class="row end">${btn(o.busy ? tp('Working', '做緊') : tp('Take them over', '搬過嚟'), () => void take(), { id: 'bring-go', disabled: o.busy || !(o.hosts.size || o.keys.size || o.known) })}</div></div></div>`}`;
}
