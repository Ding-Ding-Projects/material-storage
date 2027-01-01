// Transfers through a VPN: the connection files a person added, which one is used, and how it goes.
// The files and their passwords go straight to the part that locks them. This page never gets them back.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, iconBtn, plain, textField, toggle } from '../c';
import { tp } from '../i18n';
import { zh } from '../cantonese';
import { openModal, Modal } from '../modal';
import { confirm, contextMenu, formatTime, toast } from '../ui';
import { bytes } from '../kit/format';
import { filterBy, newSearch, searchBox } from '../regex/search-box';
import { redraw } from '../load';
import { call, on, Vpn, VpnFile, VpnNow } from './client';
import { whenOpen } from './face';
import { act, me } from './state';

const none: Vpn = { can: false, use: null, up: true, down: true, list: [], now: { state: 'off', why: '', code: '', server: '', since: 0, sent: 0, got: 0 } };
const it = (): Vpn => me().vpn ?? none;
let counts: VpnNow | undefined; on('vpn', (v) => { counts = v; if (location.hash.startsWith('#/vpn')) redraw(); });
const kindName = (f: { kind: string; proto: string }) => (f.kind === 'wireguard' ? 'WireGuard' : `OpenVPN, ${f.proto}`);
const span = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)), p = (n: number) => String(n).padStart(2, '0'); return `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`; };
const find = newSearch();

/** What the status line says, in a word and a sentence. */
export function vpnWords(v: Vpn = it()): { word: string; line: string; tone: 'on' | 'wait' | 'bad' | 'off' } {
  const f = v.list.find((x) => x.id === v.use), n = v.now, via = f ? tp(`${f.name}, over ${f.kind === 'wireguard' ? 'WireGuard' : 'OpenVPN'}`, `${f.name}，經 ${f.kind === 'wireguard' ? 'WireGuard' : 'OpenVPN'}`) : '';
  if (!f) return { word: tp('Not in use', '未用緊'), line: v.list.length ? tp('Choose a file below. Until then transfers go out the usual way.', '喺下面揀個檔案。未揀之前照平時咁傳。') : tp('Transfers go out the usual way.', '照平時咁傳。'), tone: 'off' };
  if (!v.up && !v.down) return { word: tp('Resting', '休息緊'), line: tp('Both switches are off, so transfers go out the usual way.', '兩個掣都熄咗，照平時咁傳。'), tone: 'off' };
  if (n.state === 'connected') { const c = counts?.state === 'connected' ? counts : n; return { word: tp('Connected', '接通咗'), line: tp(`${via}, for ${span(Date.now() - n.since)}. Sent ${bytes(c.sent)}, fetched ${bytes(c.got)}.`, `${via}，${span(Date.now() - n.since)}。送咗 ${bytes(c.sent)}，攞咗 ${bytes(c.got)}。`), tone: 'on' }; }
  if (n.state === 'failed') return { word: tp('Not connected', '接唔通'), line: `${zh(n.why)} ${tp('Nothing goes out beside it.', '唔會偷偷哋喺旁邊送出去。')}`, tone: 'bad' };
  if (n.state === 'reconnecting') return { word: tp('Connecting again', '再接緊'), line: tp('The VPN stopped answering. Transfers wait and go on by themselves.', 'VPN 冇反應。傳送會等住，之後自己繼續。'), tone: 'wait' };
  return { word: tp('Connecting', '接緊'), line: `${via}. ${tp('Transfers wait until it is open.', '傳送會等到接通。')}`, tone: 'wait' };
}

function row(f: VpnFile, v: Vpn): TemplateResult {
  const used = v.use === f.id, menu = (e: Event) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); contextMenu(r.left, r.bottom, [
    { label: tp('Rename', '改名'), icon: 'edit', run: () => change(f, 'name') },
    ...(f.user ? [{ label: tp('User name and password', '用戶名同密碼'), icon: 'key', run: () => change(f, 'user') }] : []),
    { label: tp('Remove it', '移除'), icon: 'delete', run: async () => { if (await confirm(tp(`Remove ${f.name}?`, `移除 ${f.name}？`), tp('The file and its password leave your account. Your VPN gives you a new one any time.', '檔案同密碼會離開你個戶口。VPN 隨時俾返個新嘅你。'), tp('Remove', '移除'))) await act('vpn.remove', { id: f.id }); } }]); };
  return html`<li class=${used ? 'on' : ''}><button class="f-vpn-use" role="radio" aria-checked=${used} ?disabled=${!v.can} @click=${() => void act('vpn.use', { id: used ? null : f.id })}><i aria-hidden="true"></i><span><strong data-user-text>${f.name}</strong><small>${used ? tp('Used now. ', '用緊。') : ''}${tp(`Added ${formatTime(f.added)}`, `${formatTime(f.added)} 加入`)}${f.user ? tp('. User name and password kept locked', '。用戶名同密碼鎖住咗') : ''}</small></span></button><span class="f-vpn-kind">${kindName(f)}</span>${iconBtn('more_vert', tp(`More for ${f.name}`, `${f.name} 更多`), menu)}</li>`;
}
function change(f: VpnFile, what: 'name' | 'user'): void {
  let a = what === 'name' ? f.name : '', b = ''; const save = async (m: Modal) => { if (await act('vpn.change', what === 'name' ? { id: f.id, name: a.trim() || f.name } : { id: f.id, user: a, password: b })) m.close(); };
  openModal((m) => html`<div class="sheet-head"><h2>${what === 'name' ? tp('Rename', '改名') : tp('User name and password', '用戶名同密碼')}</h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${() => m.close()}>×</button></div><form class="f-form" @submit=${(e: Event) => { e.preventDefault(); void save(m); }}>
    ${what === 'name' ? textField(tp('Name', '名'), a, (v) => { a = v; }) : html`${textField(tp('User name for manual setup', '手動設定用嘅用戶名'), a, (v) => { a = v; })}${textField(tp('Password for manual setup', '手動設定用嘅密碼'), b, (v) => { b = v; }, { type: 'password' })}`}<div class="actions row">${btn(tp('Cancel', '取消'), () => m.close(), { kind: 'text' })}${btn(tp('Save', '儲存'), () => void save(m))}</div></form>`, { label: f.name, className: 'sheet f-small' });
}

// ---- Adding ----
interface Pending { file: string; name: string; bytes: ArrayBuffer; ok: boolean; why?: string; kind: string; proto: string; server: string; user: boolean; left: string[]; as: string; who: string; word: string }
export function addVpn(first: File[] = []): void {
  let list: Pending[] = [], busy = false, wrong = '', m: Modal;
  const take = async (files: Iterable<File>) => {
    const got = await Promise.all([...files].slice(0, 50).map(async (f) => ({ name: f.name, bytes: f.size > 1 << 20 ? new ArrayBuffer(300_000) : await f.arrayBuffer() }))); if (!got.length) return;
    if (!(await whenOpen())) return;
    try { const r = await call<any[]>('vpn.read', { files: got }); const same = list.find((p) => p.who); list = [...list, ...r.map((x, i) => ({ ...x, bytes: got[i].bytes, as: x.name, who: x.user && same ? same.who : '', word: x.user && same ? same.word : '' }))]; } catch (e) { wrong = zh((e as Error).message); }
    m.redraw();
  };
  const pick = () => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.onchange = () => void take(i.files ?? []); i.click(); };
  const good = () => list.filter((p) => p.ok), save = async () => {
    const missing = good().find((p) => p.user && (!p.who.trim() || !p.word)); if (missing) { wrong = tp(`${missing.as} needs its user name and password.`, `${missing.as} 要埋用戶名同密碼。`); m.redraw(); return; }
    busy = true; wrong = ''; m.redraw(); try { await call('vpn.add', { files: good().map((p) => ({ name: p.file, bytes: p.bytes, as: p.as.trim() || p.name, user: p.who.trim(), password: p.word })) }); toast(tp(good().length === 1 ? 'The file is added' : `${good().length} files are added`, `加咗 ${good().length} 個檔案`)); m.close(); } catch (e) { wrong = zh((e as Error).message); busy = false; m.redraw(); }
  };
  const over = (e: DragEvent) => { e.preventDefault(); (e.currentTarget as HTMLElement).classList.toggle('over', e.type === 'dragover'); };
  m = openModal((x) => { m = x; const needs = list.filter((p) => p.ok && p.user);
    return html`<div class="sheet-head"><h2>${tp('Add connection files', '加連線檔案')}</h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${() => m.close()}>×</button></div><div class="f-form">
    <div class="f-vpn-drop" @dragover=${over} @dragleave=${over} @drop=${(e: DragEvent) => { over(e); e.stopPropagation(); void take(e.dataTransfer?.files ?? []); }}>${plain() ? nothing : icon('upload_file')}<strong>${tp('Drop .conf or .ovpn files here', '將 .conf 或者 .ovpn 檔案拖入嚟')}</strong><small>${tp('From NordVPN or any other VPN. The kind is told by itself.', 'NordVPN 或者其他 VPN 都得，自己認得係邊種。')}</small>${btn(tp('Choose files', '揀檔案'), pick, { kind: 'tonal', icon: 'folder_open' })}</div>
    ${list.map((p) => p.ok ? html`<section class="f-vpn-new"><header>${plain() ? nothing : icon('check_circle')}<div><strong data-user-text>${p.file.replace(/^.*[\\/]/, '')}</strong><small>${kindName(p)}, ${p.server}. ${p.user ? '' : tp('Nothing to type.', '乜都唔使打。')} ${p.left.length ? tp(p.left.length === 1 ? '1 line was left out.' : `${p.left.length} lines were left out.`, `跳過咗 ${p.left.length} 行。`) : ''}</small></div>${iconBtn('close', tp(`Take ${p.as} out`, `拎走 ${p.as}`), () => { list = list.filter((q) => q !== p); m.redraw(); })}</header>
        ${p.left.length ? html`<details><summary>${tp('What was left out', '跳過咗乜')}</summary><p>${tp('These lines would run a program, open another file or are not known. They are never used:', '呢啲行會執行程式、打開其他檔案，或者唔識得，所以永遠唔會用：')} <code data-user-text>${p.left.join(', ')}</code></p></details>` : nothing}
        ${textField(tp('Name', '名'), p.as, (v) => { p.as = v; })}${p.user ? html`<div class="f-two">${textField(tp('User name for manual setup', '手動設定用嘅用戶名'), p.who, (v) => { p.who = v; })}${textField(tp('Password for manual setup', '手動設定用嘅密碼'), p.word, (v) => { p.word = v; }, { type: 'password' })}</div>${needs.length > 1 && needs[0] === p ? btn(tp('Use the same for the others', '其他都用呢個'), () => { for (const q of needs) { q.who = p.who; q.word = p.word; } m.redraw(); }, { kind: 'text' }) : nothing}` : nothing}</section>`
      : html`<section class="f-vpn-new bad"><header>${plain() ? nothing : icon('warning')}<div><strong><span data-user-text>${p.file.replace(/^.*[\\/]/, '')}</span> ${tp("can't be used here", '喺度用唔到')}</strong><small>${zh(p.why)}</small></div>${iconBtn('close', tp('Close', '閂'), () => { list = list.filter((q) => q !== p); m.redraw(); })}</header></section>`)}
    ${needs.length ? html`<p class="muted">${tp('A VPN often gives other words here than for its own app. NordVPN shows them under manual setup in your account.', 'VPN 俾手動設定用嘅名同密碼，好多時同佢自己個程式唔同。NordVPN 喺你戶口嘅手動設定嗰度有。')}</p>` : nothing}
    ${wrong ? html`<p class="f-wrong" role="alert">${wrong}</p>` : nothing}<div class="actions row">${btn(tp('Cancel', '取消'), () => m.close(), { kind: 'text' })}${btn(good().length > 1 ? tp(`Add ${good().length} files`, `加 ${good().length} 個檔案`) : tp('Add the file', '加入檔案'), () => void save(), { disabled: busy || !good().length })}</div></div>`; }, { label: tp('Add connection files', '加連線檔案'), className: 'sheet', stays: true });
  if (first.length) void take(first);
}

let trying = false, tried = '', triedAt = '';
export function vpnPage(): TemplateResult {
  const v = it(), w = vpnWords(v), l = filterBy(find, v.list, (f) => `${f.name} ${kindName(f)} ${f.server}`, redraw), told = `${v.use} ${v.now.state} ${v.now.since}`, live = v.can && v.list.some((f) => f.id === v.use) && (v.up || v.down);
  if (told !== triedAt) { triedAt = told; tried = ''; }
  const drop = (e: DragEvent) => { if (!e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); e.stopPropagation(); if (e.type === 'drop') addVpn([...e.dataTransfer.files]); };
  return html`<div class="f-page" @dragover=${drop} @drop=${drop}><section class="f-sheet"><header class="f-head"><div><h1>${tp('Transfers through a VPN', '經 VPN 傳送')}</h1><p class="muted">${tp("Add the connection file your VPN gives you. Only this app's own uploads and downloads go through it. The rest of your computer stays as it is.", '加入你個 VPN 俾你嘅連線檔案。淨係呢個程式自己嘅上載同下載會經佢，你部電腦其他嘢照舊。')}</p></div></header>
    ${v.can ? nothing : html`<p class="f-note" role="note">${tp('Files can be added here, and they travel with your account. Using them works in the Windows and Linux apps for now.', '喺度都加到檔案，會跟住你個戶口走。暫時要 Windows 同 Linux 版先用到。')}</p>`}
    <section class="f-vpn" data-tone=${w.tone}><header><div role="status">${plain() ? nothing : icon(w.tone === 'bad' ? 'gpp_maybe' : w.tone === 'on' ? 'verified_user' : 'shield')}<div><h2>${w.word}</h2><p>${w.line}</p></div></div>
      <div class="f-tools">${live ? html`${v.now.state === 'connected' ? btn(trying ? tp('Trying', '試緊') : tp('Try it', '試下'), async () => { trying = true; tried = ''; redraw(); try { const r = await call<{ ms: number }>('vpn.try'); tried = tp(`GitHub answered through it in ${r.ms} ms.`, `GitHub 經佢 ${r.ms} 毫秒就答咗。`); } catch (e) { tried = zh((e as Error).message); } trying = false; redraw(); }, { kind: 'outlined', icon: 'bolt', disabled: trying }) : btn(tp('Try again now', '而家再試'), () => void act('vpn.again'), { kind: 'outlined', icon: 'refresh' })}${btn(tp('Disconnect', '斷開'), () => void act('vpn.use', { id: null }), { kind: 'text' })}` : nothing}</div></header>
      ${tried ? html`<p role="status">${tried}</p>` : nothing}
      ${toggle(tp('Send uploads through it', '上載經佢'), v.up, (x) => void act('vpn.ways', { up: x }), tp('What goes to GitHub, Docker Hub and your own host', '送去 GitHub、Docker Hub 同你自己主機嘅嘢'))}${toggle(tp('Fetch downloads through it', '下載經佢'), v.down, (x) => void act('vpn.ways', { down: x }), tp('What comes back from there', '由嗰度攞返嚟嘅嘢'))}</section>
    <div class="f-head"><h2>${tp('Connection files', '連線檔案')}</h2><div class="f-tools">${v.list.length > 3 ? searchBox({ label: tp('Search the files', '搵檔案'), state: find, onChange: redraw, small: true }) : nothing}${btn(tp('Add files', '加檔案'), () => addVpn(), { icon: 'add' })}</div></div>
    ${v.list.length ? html`<ul class="f-vpns" role="radiogroup" aria-label=${tp('Which file is used', '用邊個檔案')}>${l.items.map((f) => row(f, v))}</ul>${l.items.length ? nothing : html`<p class="muted">${tp('Nothing matches.', '冇嘢啱。')}</p>`}` : html`<div class="f-first"><span class="f-ic big" data-tone="blue">${icon('vpn_key')}</span><h2>${tp('No file yet', '仲未有檔案')}</h2><p>${tp('NordVPN: sign in to your Nord Account, open the manual setup, and download a WireGuard or OpenVPN file. Then add it here.', 'NordVPN：登入 Nord Account，打開手動設定，下載 WireGuard 或者 OpenVPN 檔案，再喺度加入。')}</p></div>`}
    <ul class="f-vpn-facts"><li>${plain() ? nothing : icon('pause_circle')}<div><strong>${tp('If the VPN drops, transfers wait', 'VPN 斷咗，傳送就等')}</strong><small>${tp('They never go out beside it. They go on by themselves once it is back.', '唔會喺旁邊偷偷送出去，接返就自己繼續。')}</small></div></li><li>${plain() ? nothing : icon('lock')}<div><strong>${tp('Files and passwords are kept locked', '檔案同密碼都鎖住')}</strong><small>${tp('In your own account, like your storage passwords. They are never shown again.', '喺你自己個戶口，同儲存地方嘅密碼一樣，唔會再顯示出嚟。')}</small></div></li><li>${plain() ? nothing : icon('info')}<div><strong>${tp('What does not go through it', '乜嘢唔經佢')}</strong><small>${tp('Signing in to your account, a host at home, Radicle, updates of this app, links shared straight from this computer, and what other programs fetch themselves, such as images that Docker downloads and models for Ollama. Radicle rests while uploads use the VPN.', '登入戶口、屋企部主機、Radicle、呢個程式嘅更新、直接由呢部電腦分享嘅連結，同埋其他程式自己攞嘅嘢，例如 Docker 下載嘅映像同 Ollama 嘅模型。上載用緊 VPN 嗰陣 Radicle 會休息。')}</small></div></li></ul></section></div>`;
}
