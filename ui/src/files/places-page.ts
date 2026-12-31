// Storage places: what is connected, how full it is, how many copies are kept, and connecting another one
// in as few steps as each place allows.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, iconBtn, plain, select, textField } from '../c';
import { tp } from '../i18n';
import { zh } from '../cantonese';
import { redraw } from '../load';
import { openModal, Modal } from '../modal';
import { confirm, contextMenu, copy, formatTime } from '../ui';
import { bytes } from '../kit/format';
import { call, Place } from './client';
import { act, me, places } from './state';
import { placeIcon, placeName } from './details';

const web = (url: string) => () => { window.open(url, '_blank', 'noopener'); };
const LIMITS: Record<Place['kind'], [string, string]> = {
  github: ['Free. No limit on the total, and GitHub may slow down or stop heavy use.', '免費。總量冇上限，但用得太勁 GitHub 可以減慢或者停咗你。'],
  dockerhub: ['Free. 200 downloads in 6 hours, and very heavy use can be slowed down or charged.', '免費。6 個鐘 200 次下載，用得太勁可能會減慢或者收錢。'],
  radicle: ['Free, for a few small files. Nothing can ever be deleted there.', '免費，啱幾個細檔案。上面嘅嘢永遠刪唔到。'],
  host: ['As much as your own disk holds.', '你隻碟有幾大就有幾大。'], folder: ['As much as that disk holds. Good for a USB disk.', '嗰隻碟有幾大就有幾大，啱 USB 碟。'],
};
const about = (p: Place) => (p.kind === 'github' ? `${p.owner}/${p.repo}` : p.kind === 'dockerhub' ? `${p.user}/${p.repo}` : p.kind === 'host' ? p.base : p.kind === 'folder' ? p.dir : tp('Starred files', '加星嘅檔案'));
function card(p: Place): TemplateResult {
  const menu = (e: Event) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); contextMenu(r.left, r.bottom, [
    ...(p.web ? [{ label: tp('See it on its website', '去佢個網站睇'), icon: 'open_in_new', run: web(p.web) }] : []), { label: p.off ? tp('Use it again', '再用返') : tp('Rest it for now', '暫時唔用'), icon: p.off ? 'play_arrow' : 'pause', run: () => void act('place.off', { id: p.id, off: !p.off }) },
    ...(p.trouble?.signIn ? [{ label: tp('Connect again', '再接駁'), icon: 'login', run: () => connect(p.kind) }] : []), { label: tp('Remove it', '移除'), icon: 'link_off', run: () => void remove(p) }]); };
  return html`<li class="f-place ${p.trouble ? 'bad' : ''} ${p.off ? 'off' : ''}"><span class="f-mk" data-kind=${p.kind}>${plain() ? nothing : icon(placeIcon(p.kind))}</span><div class="f-place-text"><strong>${placeName(p)}</strong><small data-user-text>${about(p)}</small><p class="muted">${p.away ? tp('Another device looks after this one.', '呢個由另一部機睇住。') : p.trouble ? zh(p.trouble.message) : p.off ? tp('Resting. Nothing is sent there.', '休息緊，唔會送嘢去。') : tp(...LIMITS[p.kind])}</p></div><div class="f-place-size"><strong>${bytes(p.bytes)}</strong><small>${tp(p.parts === 1 ? '1 part' : `${p.parts} parts`, `${p.parts} 份`)}</small></div>${iconBtn('more_vert', `${tp('More for', '更多')} ${placeName(p)}`, menu)}</li>`;
}
async function remove(p: Place): Promise<void> {
  if (!(await confirm(tp(`Remove ${placeName(p)}?`, `移除 ${placeName(p)}？`), tp('Its files are first copied to your other places. What is there stays there, locked, until you delete it on its website.', '會先將啲檔案抄去其他地方。嗰度嘅嘢會鎖住咁留低，直到你喺佢個網站刪除。'), tp('Remove', '移除')))) return;
  try { await call('place.remove', { id: p.id }); } catch (e) { const why = (e as Error).message; if (await confirm(tp('Not everything is copied yet', '仲未抄晒'), html`${why}` as any, tp('Remove it anyway', '照移除'))) await act('place.remove', { id: p.id, now: true }); }
}

// ---- Connecting ----
type Step = { m: Modal; busy: boolean; wrong: string; v: Record<string, string> };
const run = async (s: Step, f: () => Promise<unknown>) => { s.busy = true; s.wrong = ''; s.m.redraw(); try { await f(); s.m.close(); } catch (e) { s.wrong = zh((e as Error).message) ?? String(e); s.busy = false; s.m.redraw(); } };
const field = (s: Step, id: string, label: string, o: Parameters<typeof textField>[3] = {}) => textField(label, s.v[id] ?? '', (v) => { s.v[id] = v; }, o);
/** Which repository the parts go to. Left alone, it is the usual one; either way it is made when it is not there. */
const repoField = (s: Step, org = false) => field(s, 'repo', tp('Repository', '倉庫'), { placeholder: 'material-storage-files', supporting: org ? tp('Leave it empty for the usual one, or type a name of your own. It is made for you if it does not exist. For an organization, type its name, a slash and the repository.', '留空就用平時嗰個，或者自己改個名。未有就幫你整。如果係機構，就打機構名、斜線同倉庫名。') : tp('Leave it empty for the usual one, or type a name of your own. It is made for you if it does not exist.', '留空就用平時嗰個，或者自己改個名。未有就幫你整。') });
const FORMS: Record<Place['kind'], { title: () => string; view: (s: Step) => TemplateResult; go?: (s: Step) => Promise<unknown> }> = {
  github: { title: () => tp('Connect GitHub', '接駁 GitHub'),
    view: (s) => { const c = me().code, r = me().ready.github; return r && !s.v.token2 ? html`${c ? html`<ol class="f-steps"><li>${tp('Copy this code', '複製呢個碼')}<div class="f-code-big"><b>${c.code}</b>${iconBtn('content_copy', tp('Copy', '複製'), () => void copy(c.code, tp('The code', '個碼')))}</div></li><li>${tp('Paste it on GitHub and say yes there', '去 GitHub 貼上，喺嗰度撳同意')}<div>${btn(tp('Copy and open GitHub', '複製同打開 GitHub'), async () => { await copy(c.code, tp('The code', '個碼')); web(c.page)(); }, { important: true, icon: 'open_in_new' })}</div></li><li>${tp('Come back. The rest happens by itself.', '返嚟，其餘自動搞掂。')}</li></ol><p class="muted" role="status">${tp(`Waiting for your yes. The code works for ${c.minutes} minutes.`, `等緊你同意。個碼有效 ${c.minutes} 分鐘。`)}</p>` : html`<p>${tp('The app makes one public repository in your account and keeps locked parts there. Nobody can read them without your key.', '程式會喺你個戶口整一個公開倉庫，擺上咗鎖嘅部分。冇你條鎖匙冇人睇到。')}</p>${repoField(s, true)}`}` : html`<ol class="f-steps"><li>${tp('Open the page and press Generate token. Everything needed is filled in.', '打開個頁面撳 Generate token，要填嘅已經填好。')}<div>${btn(tp('Open GitHub', '打開 GitHub'), web('https://github.com/settings/tokens/new?scopes=public_repo&description=Material%20Storage'), { kind: 'tonal', icon: 'open_in_new' })}</div></li><li>${tp('Paste the token here', '將個 token 貼喺度')}${field(s, 'token', 'Token', { type: 'password' })}</li></ol>${repoField(s, true)}<p class="muted">${tp('It may only change your public repositories. It is kept locked in your account.', '佢淨係改到你嘅公開倉庫，會鎖住咁放喺你個戶口。')}</p>`; },
    go: (s) => (me().ready.github && !s.v.token2 ? call('place.code', { repo: s.v.repo }) : call('place.github', { token: s.v.token ?? '', repo: s.v.repo })) },
  dockerhub: { title: () => tp('Connect Docker Hub', '接駁 Docker Hub'), view: (s) => html`<ol class="f-steps"><li>${tp('Open the page, choose Read, Write, Delete, and press Generate', '打開個頁面，揀 Read, Write, Delete，再撳 Generate')}<div>${btn(tp('Open Docker Hub', '打開 Docker Hub'), web('https://app.docker.com/settings/personal-access-tokens/create'), { kind: 'tonal', icon: 'open_in_new' })}</div></li><li>${tp('Paste both here', '兩樣都貼喺度')}${field(s, 'user', tp('Docker Hub name', 'Docker Hub 個名'))}${field(s, 'token', 'Token', { type: 'password' })}</li></ol>${repoField(s)}`, go: (s) => call('place.docker', { user: s.v.user ?? '', token: s.v.token ?? '', repo: s.v.repo }) },
  radicle: { title: () => tp('Use Radicle', '用 Radicle'), view: () => html`<p>${tp('Radicle is a network of computers that pass repositories on to each other. The app brings what it needs and uses the usual public servers. You need no account.', 'Radicle 係一個互相傳倉庫嘅電腦網絡。程式會自己帶齊嘢，用常用嘅公開伺服器，你唔使開戶口。')}</p><ul class="f-plain"><li>${tp('It takes your starred files only, up to 400 MB.', '淨係收你加咗星嘅檔案，最多 400 MB。')}</li><li>${tp('Nothing there can ever be deleted. It stays locked.', '上面嘅嘢永遠刪唔到，但會一直鎖住。')}</li><li>${tp('It sends while this computer is on. Your other devices can only read there.', '呢部電腦開住先會送。你其他裝置淨係睇到。')}</li></ul>`, go: () => call('place.radicle') },
  host: { title: () => tp('Connect your own host', '接駁你自己部機'), view: (s) => html`<p>${tp('The web version of this app, running on a computer of yours.', '呢個程式嘅網頁版，喺你自己部電腦行。')}</p>${field(s, 'base', tp('Its address', '佢個地址'), { placeholder: 'https://storage.example.com' })}${field(s, 'email', tp('Email there', '嗰度嘅電郵'))}${field(s, 'password', tp('Password there', '嗰度嘅密碼'), { type: 'password' })}`, go: (s) => call('place.host', { base: s.v.base ?? '', email: s.v.email ?? '', password: s.v.password ?? '' }) },
  folder: { title: () => tp('Use a folder', '用個資料夾'), view: () => html`<p>${tp('A USB disk, a network drive, or a folder that another app keeps in the cloud. Only locked parts go in.', 'USB 碟、網絡碟，或者其他程式會放上雲端嘅資料夾。淨係放上咗鎖嘅部分。')}</p>`, go: async () => { const dir = await (globalThis as any).materialStorage?.storage?.pickFolder?.(); if (dir) await call('place.folder', { dir }); } },
};
export function connect(kind: Place['kind'], then?: () => void): void {
  const f = FORMS[kind], s: Step = { m: null as any, busy: false, wrong: '', v: {} }, had = places().length;
  s.m = openModal((m) => { s.m = m; const waiting = kind === 'github' && !!me().code && !s.v.token2; if (kind === 'github' && places().length > had) queueMicrotask(() => m.close());
    return html`<div class="sheet-head"><h2>${f.title()}</h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${() => m.close()}>×</button></div><div class="f-form">${f.view(s)}${s.wrong ? html`<p class="f-wrong" role="alert">${s.wrong}</p>` : nothing}<div class="actions row">${kind === 'github' && me().ready.github ? btn(s.v.token2 ? tp('Use a code', '用個碼') : tp('Use a token', '用 token'), () => { s.v.token2 = s.v.token2 ? '' : '1'; if (s.v.token2) void call('place.stop'); m.redraw(); }, { kind: 'text' }) : nothing}<span class="f-gap"></span>${btn(tp('Cancel', '取消'), () => m.close(), { kind: 'text' })}${waiting ? nothing : btn(s.busy ? tp('Checking', '檢查緊') : kind === 'folder' ? tp('Choose the folder', '揀資料夾') : tp('Connect', '接駁'), () => void (kind === 'github' && me().ready.github && !s.v.token2 ? (async () => { s.busy = true; m.redraw(); try { await f.go!(s); } catch (e) { s.wrong = zh((e as Error).message) ?? ''; } s.busy = false; m.redraw(); })() : run(s, () => f.go!(s))), { important: true, disabled: s.busy })}</div></div>`; },
  { label: f.title(), className: 'sheet f-small', onClose: () => { if (me().code) void call('place.stop'); then?.(); } });
}
const KINDS: { kind: Place['kind']; en: string; yue: string; ok?: () => boolean; why?: [string, string] }[] = [
  { kind: 'github', en: 'The main place for most people', yue: '大部分人嘅主要地方' }, { kind: 'dockerhub', en: 'A good second copy', yue: '好好嘅第二份副本' },
  { kind: 'radicle', en: 'For a few starred files', yue: '俾幾個加星檔案', ok: () => !!me().can.radicle, why: ['Only the Linux app can send there, because Radicle has no programs for Windows or phones. What it sent opens here too.', '淨係 Linux 版送到去，因為 Radicle 冇 Windows 同電話嘅程式。佢送咗嘅喺度都開到。'] },
  { kind: 'host', en: 'The web version on your own machine', yue: '你自己部機行嘅網頁版' }, { kind: 'folder', en: 'A USB disk or another drive', yue: 'USB 碟或者另一隻碟', ok: () => !!me().can.folder, why: ['This works in the Windows and Linux apps.', 'Windows 同 Linux 版先用到。'] },
];
/** Connects a place from wherever its lack was noticed, so nobody has to go to another page and come back. */
export function connectHere(at: Element, then?: () => void): void {
  const r = at.getBoundingClientRect(), l = places();
  contextMenu(r.left, r.bottom, KINDS.filter((k) => (!k.ok || k.ok()) && (k.kind === 'folder' || !l.some((p) => p.kind === k.kind))).map((k) => ({ label: placeName({ kind: k.kind }), icon: placeIcon(k.kind), run: () => connect(k.kind, then) })));
}
export function placesPage(): TemplateResult {
  const l = places(), s = me(), y = s.sync, left = KINDS.filter((k) => k.kind === 'folder' || !l.some((p) => p.kind === k.kind));
  return html`<div class="f-page"><section class="f-sheet"><header class="f-head"><div><h1>${tp('Storage places', '儲存地方')}</h1><p class="muted">${tp('Your own accounts. Each place gets locked parts with random names and nothing else.', '全部係你自己嘅戶口。每個地方淨係收到改咗亂名、上咗鎖嘅部分。')}</p></div><div class="f-tools">${l.length ? btn(y?.state === 'working' ? tp('Working', '做緊') : tp('Send now', '即刻送'), () => void act('sync'), { kind: 'tonal', icon: 'sync', disabled: y?.state === 'working' }) : nothing}${l.length ? iconBtn('more_vert', tp('More', '更多'), (e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); contextMenu(r.left, r.bottom, [{ label: tp('Check every part', '檢查每一份'), icon: 'verified', run: () => void act('check', { deep: true }) }, { label: tp('Check quickly', '快速檢查'), icon: 'bolt', run: () => void act('check', { deep: false }) }]); }) : nothing}</div></header>
    ${l.length ? html`<ul class="f-places">${l.map(card)}</ul><p class="muted" role="status">${y?.state === 'working' ? (y.total ? tp(`Sending part ${Math.min(y.done + 1, y.total)} of ${y.total}`, `送緊第 ${Math.min(y.done + 1, y.total)} 份，總共 ${y.total}`) : tp('Looking for changes', '睇緊有冇改動')) : y?.at ? tp(`Up to date at ${formatTime(y.at)}`, `${formatTime(y.at)} 更新好`) : ''}</p>
      <div class="f-set">${select(tp('Copies of every file', '每個檔案幾多份副本'), String(s.copies ?? 2), [['1', tp('One. Uses the least room.', '一份，最慳位')], ['2', tp('Two. One place can fail.', '兩份，壞一個地方都得')], ['3', tp('Three. Two places can fail.', '三份，壞兩個地方都得')]], (v) => void act('copies', { n: Number(v) }))}
        <div><strong>${tp('On this device', '喺呢部機')}</strong><small>${bytes(s.here?.bytes)}</small>${btn(tp('Make room', '騰位'), async () => { const r = await act('makeRoom'); if (r) void import('../ui').then((u) => u.toast(r.freed ? tp(`${bytes(r.freed)} free again. Those files are fetched when you open them.`, `騰返 ${bytes(r.freed)}。打開嗰陣先再攞返嚟。`) : tp('Nothing to free yet. Files leave only once enough copies exist.', '暫時冇位可以騰。有夠副本先會放手。'))); }, { kind: 'text' })}</div></div>` : html`<div class="f-first"><span class="f-ic big" data-tone="blue">${icon('cloud_upload')}</span><h2>${tp('Your files are only on this device', '你啲檔案淨係喺呢部機')}</h2><p>${tp('Connect one free place and they are safe when this device is lost. Two are better.', '接駁一個免費地方，冇咗部機都唔怕。兩個就更好。')}</p></div>`}
    <h2>${l.length ? tp('Add another', '加多個') : tp('Choose one', '揀一個')}</h2><ul class="f-adds">${left.map((k) => { const ok = !k.ok || k.ok(); return html`<li><button ?disabled=${!ok} @click=${() => connect(k.kind)}><span class="f-mk" data-kind=${k.kind}>${plain() ? nothing : icon(placeIcon(k.kind))}</span><span><strong>${placeName({ kind: k.kind })}</strong><small>${ok ? tp(k.en, k.yue) : tp(...k.why!)}</small></span>${plain() || !ok ? nothing : icon('chevron_right')}</button></li>`; })}</ul></section></div>`;
}
export { redraw };
