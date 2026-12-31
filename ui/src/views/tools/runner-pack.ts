// Quick pack on a runner of GitHub: sign in, look at what it takes, agree to the public repository, then watch it.
import { TemplateResult, nothing } from 'lit';
import { html } from '../../words';
import { tp } from '../../i18n';
import { btn, icon, iconBtn } from '../../c';
import { superConfirm, toast } from '../../ui';
import { load, redraw, refresh } from '../../load';
import { note, panel } from './parts';

interface Status { installed: boolean; signedIn: boolean; login?: string; missing?: string[]; code?: string }
interface Look { folder: string; target: string; count: number; bytes: number; left: { name: string }[]; leftCount: number; need: number; room: number; mine: number; parts: number; hours: number; why?: string; whyZh?: string }
interface Job { kinds?: string[]; id: string; folder: string; count: number; at: string; step: string; share?: number; state: 'running' | 'done' | 'broken'; error?: string; errorZh?: string; target?: string; repo?: string; made?: boolean; run?: number }
type Ask = <T>(request: object) => Promise<T>;

const STEPS: [string, string, [string, string]][] = [
  ['lock', 'lock', ['Lock the files here', '喺度鎖好檔案']], ['repository', 'folder', ['Make the temporary repository', '整臨時 repository']], ['upload', 'upload', ['Send the locked parts', '寄出鎖咗嘅部分']],
  ['pack', 'dns', ['The runner makes the disk', 'Runner 整磁碟']], ['fetch', 'download', ['Fetch it back', '攞返嚟']], ['open', 'lock_open', ['Unlock and check it', '解鎖同檢查']], ['place', 'hard_drive', ['Put it beside the folder', '放喺資料夾隔籬']], ['clean', 'delete', ['Delete the repository', '刪除 repository']]];
const gb = (n: number) => (n >= 1024 ** 3 ? `${+(n / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.ceil(n / 1024 ** 2))} MB`);
let code = '', watching = 0;
const wrong = (e: unknown) => toast((e as Error).message, { tone: 'error' });

/** Reads the list again while something runs, and stops when nothing does or the page is gone. */
function watch(jobs: Job[]): void {
  if (watching || !jobs.some((j) => j.state === 'running')) return;
  watching = window.setTimeout(() => { watching = 0; if (document.querySelector('.m-away')) refresh('machines:runner-list', true); }, 2000);
}
function signIn(s: Status, ask: Ask): TemplateResult {
  const go = (more: boolean) => { code = ''; void ask<{ code?: string }>({ op: 'runner-sign-in', more }).then((r) => { code = r.code ?? ''; look(); }, wrong); };
  // Asked again until GitHub knows about it, only while the code is on the screen.
  const look = () => { redraw(); if (!code) { refresh('machines:runner-status', true); return; } window.setTimeout(() => { if (!code || !document.querySelector('.m-away')) return; void ask<Status>({ op: 'runner-status' }).then((n) => { if (n.signedIn && !n.missing?.length) code = ''; look(); }, wrong); }, 3000); };
  if (code) return html`<p>${tp('Open the page of GitHub, sign in there and type this code. Your password goes to GitHub only.', '打開 GitHub 嗰頁登入，再打呢個碼。密碼淨係俾 GitHub。')}</p>
    <div class="row wrap"><output class="m-code">${code}</output>${btn(tp('Copy', '複製'), () => void navigator.clipboard.writeText(code), { kind: 'text', icon: 'content_copy' })}
      <a class="h-out" href="https://github.com/login/device" target="_blank" rel="noopener">${tp('Open github.com/login/device', '打開 github.com/login/device')}${icon('open_in_new')}</a></div>
    <div class="row"><span role="status">${tp('Waiting for you there…', '等緊你喺嗰邊搞掂…')}</span>${btn(tp('Cancel', '取消'), () => { code = ''; void ask({ op: 'runner-cancel-sign-in' }).then(() => refresh('machines:runner-status', true), wrong); }, { kind: 'text' })}</div>`;
  if (!s.signedIn) return html`${s.installed ? nothing : html`<p class="muted">${tp('The GitHub command line tool (gh) comes along with the same press, from GitHub.', 'GitHub 命令列工具（gh）撳一下會由 GitHub 一齊攞埋。')}</p>`}<p>${tp('Sign in to GitHub. It asks for three rights: to make the repository (repo), to put the job in it (workflow) and to delete it afterwards (delete_repo).', '登入 GitHub。會要三樣權限：整 repository（repo）、放件工入去（workflow）同用完刪除（delete_repo）。')}</p>${btn(tp('Sign in to GitHub', '登入 GitHub'), () => go(false), { kind: 'filled', icon: 'login' })}`;
  return html`<div class="row sb wrap"><span>${tp('Signed in as', '已登入：')} <strong>${s.login}</strong></span>${btn(tp('Sign out', '登出'), () => void ask({ op: 'runner-sign-out' }).then(() => refresh('machines:runner-status', true), wrong), { kind: 'text' })}</div>
    ${s.missing?.length ? html`${note('warn', tp(`This sign-in lacks: ${s.missing.join(', ')}.`, `呢個登入欠咗：${s.missing.join('、')}。`))}${btn(tp('Add what is missing', '補返權限'), () => go(true), { kind: 'tonal' })}` : nothing}`;
}
/** What to make of the folder instead of a disk: installers of these kinds. */
export interface Setup { kinds: string[]; request: object; why?: string }
function planView(p: Look, ready: boolean, ask: Ask, setup?: Setup): TemplateResult {
  const no = p.why ? tp(p.why, p.whyZh ?? p.why) : setup?.why || '';
  const start = async () => {
    if (!(await superConfirm(setup ? tp(`Build with a public repository from ${p.count} files`, `用公開 repository 由 ${p.count} 個檔案整`) : tp(`Pack ${p.count} files with a public repository`, `用公開 repository 打包 ${p.count} 個檔案`), p.folder.split(/[\\/]/).pop()!, setup ? tp('Send and build', '寄出同整') : tp('Send and pack', '寄出同打包')))) return;
    await ask({ op: 'runner-start', folder: p.folder, agreed: true, ...(setup ? { setup: { kinds: setup.kinds, request: setup.request } } : {}) }).then(() => refresh('machines:runner-list', true), wrong);
  };
  return panel(tp('The plan', '打算'), html`<div class="t-pad t-stack">
    <dl class="m-facts"><dt>${tp('From', '來源')}</dt><dd>${p.folder}</dd>${setup ? html`<dt>${tp('Makes', '會整')}</dt><dd>${setup.kinds.join(', ') || '–'}</dd>` : html`<dt>${tp('New disk', '新磁碟')}</dt><dd>${p.target}</dd>`}<dt>${tp('Goes in', '會放入去')}</dt><dd>${tp(`${p.count} files, ${gb(p.bytes)}`, `${p.count} 個檔案，${gb(p.bytes)}`)}</dd>
      <dt>${tp('Sent as', '分開寄')}</dt><dd>${tp(`${p.parts} locked ${p.parts === 1 ? 'part' : 'parts'}`, `${p.parts} 份，鎖住`)}</dd><dt>${tp('Room on the runner', 'Runner 嘅位')}</dt><dd>${tp(`needs about ${gb(p.need)}, has about ${gb(p.room)}`, `大約要 ${gb(p.need)}，佢有 ${gb(p.room)} 左右`)}</dd><dt>${tp('Longest', '最耐')}</dt><dd>${tp(`${p.hours} hours, then GitHub ends the job`, `${p.hours} 個鐘，之後 GitHub 會停`)}</dd></dl>
    ${p.leftCount ? note('warn', tp(`Left out as secret or unreadable (${p.leftCount}): ${p.left.slice(0, 8).map((f) => f.name).join(', ')}`, `${p.leftCount} 個冇放入去，因為似係秘密或者讀唔到：${p.left.slice(0, 8).map((f) => f.name).join('、')}`)) : nothing}
    ${note('plain', tp('Until the end, a public repository in your account holds the locked parts and the log of the runner. Anyone can see that they are there and how large they are. The files, their names and the password are not in it. The folder stays as it is.', '做完之前，你帳戶會有個公開 repository，放住鎖咗嘅部分同 runner 嘅紀錄。人人都見到有嘢同幾大，但見唔到檔案、檔名同密碼。原本個資料夾唔會郁。'))}
    ${p.why ? note('bad', no) : nothing}
    <div class="row">${btn(setup ? tp('Send and build', '寄出同整') : tp('Send and pack', '寄出同打包'), () => void start(), { kind: 'filled', icon: 'cloud_upload', disabled: !ready || !!no, why: no || tp('Sign in to GitHub first.', '登入 GitHub 先。') })}</div></div>`);
}
function jobView(j: Job, ask: Ask): TemplateResult {
  const at = STEPS.findIndex(([s]) => s === j.step), again = () => refresh('machines:runner-list', true), send = (op: string) => void ask({ op, id: j.id }).then(again, (e) => { wrong(e); again(); });
  return html`<li class="t-stack" data-key=${j.id}><div class="row sb wrap"><strong>${j.folder.split(/[\\/]/).pop()}</strong><span class="muted">${j.kinds ? `${j.kinds.join(', ')} · ` : ''}${tp(`${j.count} files`, `${j.count} 個檔案`)}</span></div>
    ${j.state === 'done' ? note('ok', j.kinds ? tp(`Ready: ${j.target}. None of them was run, and the repository is deleted.`, `整好喇：${j.target}。冇行過佢哋，repository 刪除咗。`) : tp(`Ready: ${j.target}. Every file was checked, and the repository is deleted.`, `整好喇：${j.target}。每個檔案都對過，repository 刪除咗。`)) : html`<ol class="m-steps">${STEPS.map(([s, i, [en, zh]], n) => html`<li class=${n < at ? 'done' : n === at ? j.state : ''} aria-current=${n === at ? 'step' : nothing}>${icon(n < at ? 'check' : n === at && j.state === 'broken' ? 'error' : i)}<span>${j.kinds && s === 'pack' ? tp('The runner builds them', 'Runner 整緊') : tp(en, zh)}</span>${n === at && j.state === 'running' ? html`<progress max="1" .value=${j.share ?? 0} aria-label=${tp(en, zh)}></progress>` : nothing}</li>`)}</ol>`}
    ${j.error && j.state === 'broken' ? note('bad', tp(j.error, j.errorZh ?? j.error)) : nothing}
    ${j.target && j.state !== 'done' ? html`<p>${j.kinds ? tp(`Ready so far: ${j.target}`, `整好咗：${j.target}`) : tp(`The disk is ready: ${j.target}`, `磁碟整好喇：${j.target}`)}</p>` : nothing}
    <div class="row wrap">${j.state === 'broken' ? btn(tp('Go on from here', '由呢度繼續'), () => send('runner-resume'), { kind: 'tonal', icon: 'play_arrow' }) : nothing}
      ${j.state === 'done' ? btn(tp('Take it off the list', '喺清單拎走'), () => send('runner-forget'), { kind: 'text' }) : btn(tp('Cancel and delete the repository', '取消兼刪除 repository'), () => send('runner-cancel'), { kind: 'text', icon: 'delete' })}
      ${j.made && j.repo ? html`<a class="h-out" href=${`https://github.com/${j.repo}`} target="_blank" rel="noopener">${tp('See it on GitHub', '去 GitHub 睇')}${icon('open_in_new')}</a>` : nothing}</div></li>`;
}
export function runnerPack(folder: string, ask: Ask, setup?: Setup): TemplateResult {
  return html`<div class="t-col m-away">
    ${load<Job[]>('machines:runner-list', () => ask({ op: 'runner-list' }), (l) => { watch(l); return l.length ? panel(tp('On GitHub now', '而家喺 GitHub'), html`<ul class="t-pad t-stack m-jobs">${l.map((j) => jobView(j, ask))}</ul>`) : html``; }, () => html``)}
    ${load<Status>('machines:runner-status', () => ask({ op: 'runner-status' }), (s) => html`
      ${panel(tp('Your GitHub account', '你嘅 GitHub 帳戶'), html`<div class="t-pad t-stack"><p class="muted">${setup ? tp('A runner of GitHub has Windows, so this works on any computer. What it makes is not signed.', 'GitHub 嘅 runner 有 Windows，所以邊部電腦都用得。整出嚟嘅嘢冇簽名。') : tp('For when this computer cannot make a disk itself. It asks for no administrator rights here, and the disk is the same.', '俾自己整唔到磁碟嘅電腦用。喺度唔使管理員權限，出嚟嘅磁碟一樣。')} ${iconBtn('refresh', tp('Look again', '再睇'), () => refresh('machines:runner-status', true))}</p>${signIn(s, ask)}</div>`)}
      ${folder ? load<Look>(`machines:runner-look:${folder}`, () => ask({ op: 'runner-look', folder }), (p) => planView(p, s.signedIn && !s.missing?.length, ask, setup)) : nothing}`)}
  </div>`;
}
