// Links that last: one public page in the person's own GitHub account. This file guides through the sign-in and the one
// form at GitHub, and shows the links. The app does the rest: it puts the page there and keeps it up to date.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, iconBtn, plain } from '../c';
import { tp } from '../i18n';
import { zh } from '../cantonese';
import { openModal, Modal } from '../modal';
import { copy, dialog, toast } from '../ui';
import { call } from './client';
import { act, again, keep } from './state';

export type LastLink = { name: string; link: string; share?: string; shows?: string; moved?: number; run?: string; where?: string; until?: number; watch?: boolean };
export type Lasting = { can: boolean; signed: null | { login?: string; full: boolean }; signing: null | { code?: string; page?: string; step?: string; wrong?: string }; owner?: string; repo: string; page?: string; links: LastLink[]; watch: boolean };
type Look = { step: 'sign' | 'repo' | 'hand' | 'wait' | 'ready'; repo?: string; form?: string; page?: string };
const web = (url: string) => { window.open(url, '_blank', 'noopener'); }, words = (e: unknown) => zh((e as Error).message) ?? String(e);
export const lasting = () => keep('lasting', () => call<Lasting>('lasting'));

const step = (n: number, done: boolean, on: boolean, title: string, text: string, more: unknown = nothing) => html`<li class="f-last ${on ? 'on' : ''}"><span class="f-num">${done ? (plain() ? 'OK' : icon('check')) : n}</span><div><strong>${title}</strong><p>${text}</p>${more}</div></li>`;
const head = (m: Modal, t: string) => html`<div class="sheet-head"><h2>${t}</h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${() => m.close()}>×</button></div>`;

/** The steps of the sign-in, the same wherever GitHub is needed. `here`: a sign-in the person has in GitHub's program already. */
function signSteps(l: Lasting, s: { here: string | null; cli: boolean; wrong: string }, m: Modal): TemplateResult {
  const g = l.signing, start = (use: boolean) => void call('github.sign', { use }).catch((e) => { s.wrong = words(e); m.redraw(); });
  return html`${g?.code ? html`<div class="f-code-big"><b>${g.code}</b>${iconBtn('content_copy', tp('Copy', '複製'), () => void copy(g.code!, tp('The code', '個碼')))}</div><p>${tp('Type this code at GitHub and say yes there. This app notices it by itself.', '喺 GitHub 打呢個碼，再撳同意。程式會自己知道。')}</p><div class="row wrap">${btn(tp('Copy the code and open GitHub', '複製個碼同打開 GitHub'), async () => { await copy(g.code!, tp('The code', '個碼')); web(g.page!); }, { important: true, icon: 'open_in_new' })}</div>`
    : g && !g.wrong ? html`<p role="status">${g.step === 'fetch' ? tp('Fetching GitHub’s own program and checking it', '攞緊 GitHub 自己嘅程式，再檢查') : tp('Asking GitHub for a code', '問緊 GitHub 攞個碼')}</p>`
    : s.cli ? html`<div class="row wrap">${s.here ? btn(tp(`Go on as ${s.here}`, `用 ${s.here} 繼續`), () => start(true), { important: true, icon: 'person' }) : nothing}${btn(tp('Sign in with a code', '用個碼登入'), () => start(false), { kind: s.here ? 'text' : 'filled', important: !s.here, icon: 'login' })}</div>` : html`<p>${tp('Sign in once in the app for Windows or Linux. This device has it then too.', '喺 Windows 或者 Linux 程式登入一次，呢部機都會有。')}</p>`}
    ${g?.wrong || s.wrong ? html`<p class="f-wrong" role="alert">${g?.wrong ? zh(g.wrong) : s.wrong}</p>` : nothing}<p class="muted">${tp('GitHub’s own program does it. This sign-in reaches all your repositories, so it stays locked in your account here and never goes to another computer.', '由 GitHub 自己嘅程式做。呢個登入去到你所有倉庫，所以會鎖住留喺你嘅戶口，永遠唔會去第二部電腦。')}</p>`;
}
/** Runs `look` every few seconds while the window is open, and goes on by itself. */
function guide(title: string, view: (m: Modal, x: { l: Lasting | null; at: Look | null; s: { here: string | null; cli: boolean; wrong: string; repo: string } }) => TemplateResult, look: (s: { repo: string }) => Promise<Look | null>, then?: () => void, not?: () => void): void {
  const x = { l: null as Lasting | null, at: null as Look | null, s: { here: null as string | null, cli: false, wrong: '', repo: '' } }; let on = true, done = false;
  const m = openModal((mm) => view(mm, x), { label: title, className: 'sheet f-mid', onClose: () => { on = false; if (x.l?.signing) void call('github.stop').catch(() => {}); if (done) then?.(); else not?.(); } });
  void call<{ login: string | null; can: boolean }>('github.here').then((r) => { x.s.here = r.login; x.s.cli = r.can; m.redraw(); }).catch(() => {});
  void (async () => { while (on) { try { x.l = await call<Lasting>('lasting'); x.s.repo ||= x.l.repo; if (x.l.signed) { x.at = await look(x.s); x.s.wrong = ''; } } catch (e) { x.s.wrong = words(e); } if (!on) return; if (x.at?.step === 'ready') { done = true; again(); toast(tp('It is ready', '搞掂咗'), { tone: 'success' } as any); m.close(); return; } m.redraw(); await new Promise((ok) => setTimeout(ok, x.l?.signed ? 4000 : 1000)); } })();
}
const open4 = (form: string, text: string) => html`<div class="row wrap">${btn(text, () => web(form), { important: true, icon: 'open_in_new' })}</div>`;
export function setupPage(then?: () => void): void {
  const t = tp('Your own page for links', '你自己嘅連結頁面');
  guide(t, (m, { l, at, s }) => html`${head(m, t)}<p>${tp('One public page in your own GitHub account, for all your shares. You do this once.', '喺你自己 GitHub 戶口嘅一個公開頁面，所有分享都用佢。做一次就得。')}</p>
    <ol class="f-steps">${step(1, !!l?.signed, !l?.signed, tp('Sign in at GitHub', '登入 GitHub'), l?.signed ? (l.signed.login ? tp(`Signed in as ${l.signed.login}`, `用緊 ${l.signed.login}`) : tp('Signed in', '登入咗')) : '', l && !l.signed ? signSteps(l, s, m) : nothing)}
      ${step(2, !!at && !['repo', 'sign'].includes(at.step), at?.step === 'repo', tp('Make a public repository', '開個公開倉庫'), at && !['repo', 'sign'].includes(at.step) ? `${l?.owner ?? l?.signed?.login ?? ''}/${at.repo ?? ''}` : tp('The form at GitHub is filled in already. Press Create there, and this app notices it by itself.', 'GitHub 張表已經填好。喺嗰度撳 Create，程式會自己知道。'), at?.step === 'repo' ? html`<label class="plain-field"><span>${tp('Its name', '佢個名')}</span><input data-no-draft autocapitalize="off" spellcheck="false" .value=${s.repo} @change=${(e: Event) => { s.repo = (e.target as HTMLInputElement).value.trim(); }}></label>${open4(at.form!, tp('Open the form', '打開張表'))}` : nothing)}
      ${step(3, false, at?.step === 'hand' || at?.step === 'wait', tp('The app puts your page there', '程式將你個頁面放上去'), at?.step === 'hand' ? tp('The page is there. At GitHub, choose the branch main and press Save, so that it shows.', '頁面已經喺度。喺 GitHub 揀 main 分支再撳 Save，就會見到。') : at?.step === 'wait' ? tp('It is there. GitHub needs a minute or so until it shows.', '放好咗。GitHub 要大約一分鐘先見到。') : tp('One small page, and nothing of your files', '一個細細嘅頁面，冇你啲檔案'), at?.step === 'hand' ? open4(at.form!, tp('Open the settings', '打開設定')) : at?.step === 'wait' ? html`<progress aria-label=${tp('Waiting for GitHub', '等緊 GitHub')}></progress>` : nothing)}</ol>
    <p class="f-public">${plain() ? nothing : icon('visibility')}<span>${tp('This page is public. Anyone can see it, the names of your links and when they change. What you share, its key and where it runs stay locked.', '呢個頁面係公開嘅。任何人都睇到佢、你啲連結個名同幾時改過。你分享咩、條鎖匙同喺邊度行，全部鎖住。')}</span></p>${l?.signed && s.wrong ? html`<p class="f-wrong" role="alert">${s.wrong}</p>` : nothing}<div class="actions row">${btn(tp('Not now', '而家唔要'), () => m.close(), { kind: 'text' })}</div>`, (s) => call<Look>('lasting.look', { repo: s.repo || undefined }), then);
}
export function setupWatch(then?: () => void): void {
  const t = tp('A watcher for your links', '幫你睇住啲連結');
  guide(t, (m, { l, at, s }) => html`${head(m, t)}<p>${tp('When a tunnel gets a new address while this computer is off, somebody has to tell your page. A second small container does that, beside the share.', '呢部電腦熄咗嗰陣，如果隧道換咗地址，就要有人話俾你個頁面知。分享旁邊會多個細容器做呢樣嘢。')}</p>
    ${l && !l.signed?.full ? html`<ol class="f-steps">${step(1, false, true, tp('Sign in at GitHub', '登入 GitHub'), tp('The watcher needs the sign-in of GitHub’s own program.', '要用 GitHub 自己嘅程式登入先得。'), signSteps(l, s, m))}</ol>` : html`<ol class="f-steps">${step(1, false, at?.step === 'repo', tp('Make a second public repository', '開第二個公開倉庫'), tp('The watcher gets a key for this one only. It can never touch your page, your files or anything else at GitHub.', '佢淨係得呢個倉庫嘅鎖匙，掂唔到你個頁面、檔案或者 GitHub 上面其他嘢。'), at?.form ? open4(at.form, tp('Open the form', '打開張表')) : nothing)}</ol>`}
    <p class="muted">${tp('It never gets the key of your link or your sign-in. Your page follows it only when its word is signed, and its key is taken away when the share ends.', '佢永遠攞唔到你條連結嘅鎖匙同你嘅登入。你個頁面淨係信簽咗名嘅嘢，分享完就會收返佢條鎖匙。')}</p>${l?.signed && s.wrong ? html`<p class="f-wrong" role="alert">${s.wrong}</p>` : nothing}<div class="actions row">${btn(tp('Not now', '而家唔要'), () => m.close(), { kind: 'text' })}</div>`, async () => { const l = await call<Lasting>('lasting'); return l.signed?.full ? call<Look>('lasting.watch') : null; }, then);
}
/** For a storage place at GitHub: the same sign-in, then the place. */
export function signAtGithub(then: () => void, not?: () => void): void {
  const t = tp('Sign in at GitHub', '登入 GitHub'); guide(t, (m, { l, s }) => html`${head(m, t)}${l && !l.signed?.full ? signSteps(l, s, m) : html`<p>${tp('Signed in', '登入咗')}</p>`}<div class="actions row">${btn(tp('Cancel', '取消'), () => m.close(), { kind: 'text' })}</div>`, async () => { const l = await call<Lasting>('lasting'); return l.signed?.full ? { step: 'ready' } : null; }, then, not);
}
export async function newLastLink(): Promise<string | undefined> { const r = await act<{ name: string }>('lasting.add', {}, tp('You have a new link', '有條新連結')); again(); return r?.name; }

/** On the page Shared: every lasting link, whether a share uses it now or not. */
export function lastLinks(show: (link: string, name: string) => void): TemplateResult | typeof nothing {
  const l = lasting().value; if (!l?.can) return nothing;
  if (!l.page) return html`<section class="f-lasting"><div class="row wrap"><div class="f-gap"><h2>${tp('A link that lasts', '長用嘅連結')}</h2><p class="muted">${tp('The link of a share changes each time. With a free public page of your own it stays the same.', '每次分享條連結都唔同。有咗你自己嘅免費公開頁面，就可以一直用同一條。')}</p></div>${btn(tp('Set it up', '設定'), () => setupPage(), { kind: 'tonal', icon: 'add_link' })}</div></section>`;
  const gone = async (x: LastLink) => { if ((await dialog(tp(`Delete the link ${x.name}?`, `刪除連結 ${x.name}？`), tp('Whoever has it sees nothing any more, and it cannot be brought back.', '有呢條連結嘅人會乜都睇唔到，而且攞唔返。'), [{ label: tp('Cancel', '取消'), value: 'cancel' }, { label: tp('Delete', '刪除'), value: 'ok', primary: true }], 'danger')) === 'ok' && await act('lasting.remove', { name: x.name }, tp('Deleted', '刪咗'))) again(); };
  return html`<section class="f-lasting"><div class="row wrap"><div class="f-gap"><h2>${tp('Your lasting links', '你啲長用連結')}</h2><p class="muted"><span data-user-text>${l.page.replace(/^https?:\/\/|\/$/g, '')}</span>, ${tp('a public page in your GitHub account', '喺你 GitHub 戶口嘅公開頁面')}</p></div>${btn(tp('New link', '新連結'), () => void newLastLink(), { kind: 'tonal', icon: 'add' })}</div>
    <ul class="f-links">${l.links.map((x) => html`<li><span class="f-ic" data-tone=${x.share ? 'green' : 'grey'}>${icon('link')}</span><div><strong data-user-text>${x.name}</strong><small>${x.share ? html`<span data-user-text>${x.shows}</span>${x.moved ? tp('. Its address changed, and the link followed.', '。地址換過，條連結已經跟咗。') : nothing}${x.watch ? tp('. Watched while this computer is off.', '。呢部電腦熄咗都有人睇住。') : nothing}` : tp('Nothing is shared with it. Visitors see that the shop is closed.', '而家冇用嚟分享。入嚟嘅人會見到舖頭關咗門。')}</small></div><span class="f-tag">${x.share ? tp('Open', '開緊') : tp('Closed', '關咗')}</span>${iconBtn('qr_code_2', `${tp('Show the code', '睇個碼')}: ${x.name}`, () => show(x.link, x.name))}${iconBtn('content_copy', `${tp('Copy the link', '複製連結')}: ${x.name}`, () => void copy(x.link, tp('The link', '條連結')))}${x.share ? nothing : iconBtn('delete', `${tp('Delete the link', '刪除連結')}: ${x.name}`, () => void gone(x))}</li>`)}</ul>
    ${l.links.length ? html`<p class="muted">${tp('When a tunnel gets a new address, the link follows as soon as this app is open. The watcher, a choice when you share, does it while this computer is off.', '隧道換咗地址，程式一開住條連結就會跟。分享嗰陣揀「睇住佢」，呢部電腦熄咗都會跟。')}</p>` : nothing}</section>`;
}
