// Putting the drive on this computer in one press, or taking it off. The pages are drawn in drive/design (Setup…).
import { on, setup } from './door';
import { nothing, render, type TemplateResult } from 'lit';
import { html } from '../../../ui/src/words';
import { buildLine } from '../../../ui/src/build';
import { btn, icon, iconBtn, info, plain, toggle } from '../../../ui/src/c';
import { tp } from '../../../ui/src/i18n';
import { burst } from '../../../ui/src/motion/drama';
import { openModal } from '../../../ui/src/modal';
import { say as speakAloud } from '../../../ui/src/personal/narrator';
import { settings } from '../../../ui/src/settings';
import { copy, sound, toast } from '../../../ui/src/ui';
import { access, dress, language, languages, lines, look, menus, speak } from './around';
import { own } from './own';
import { loadVocabulary, saveVocabulary } from '../../../ui/src/vocab';
import mine from './setup.css?inline';

const REPO = 'https://github.com/Ding-Ding-Projects/material-storage', visit = (u: string) => void open(u, '_blank', 'noreferrer');
interface About { version: string; update: boolean; build: number; dir?: string; need?: number; language?: string; own?: Record<string, string> | null; leaving?: { here: number; online: number; notUp: number } }
type Step = 'ask' | 'work' | 'offer' | 'windows' | 'done' | 'wrong';
const leaving = location.search.includes('leaving'), want = { start: true, menu: true, desktop: false };
let stopped = false, step: Step = 'ask', share = 0, wrong = '', where = '', said = '', dir = '', about: About = { version: '', update: false, build: 26100 }, passed: { at: Date; name: string }[] = [];
const end = () => { if (step === 'offer') void setup({ op: 'leaveMenu' }); void setup({ op: 'end' }); }, clock = (d: Date) => d.toLocaleTimeString('en-GB');

const steps = (): [number, string][] => (leaving
  ? [[0, tp('Ending the drive', '停低磁碟')], [.2, tp('Letting the files that are here stay as ordinary files', '喺度嘅檔案變返普通檔案')], [.7, tp('Taking away the menu and the shortcuts', '移除選單同捷徑')]]
  : [[0, tp('Making room', '騰緊位')], [.2, tp('Copying the program', '複製緊程式')], [.5, tp('Adding it to Start and to your commands', '加入開始功能表同指令')], [.7, tp('Asking Windows for a place in the right-click menu', '問 Windows 攞右鍵選單嘅位')]]);
const at = () => steps().reduce((n, [from], i) => (share >= from ? i : n), 0);

async function go(): Promise<void> {
  step = 'work'; stopped = false; share = 0; wrong = ''; passed = []; note(); draw();
  try {
    const r = await setup(leaving ? { op: 'leave' } : { op: 'go', ...want, dir, language: language(), look: settings.get().look, open: true });
    where = r?.where ?? ''; step = r?.offer ? 'offer' : 'done'; draw(); sound('tada'); aloud(); if (step === 'done') { cheer(); if (!leaving) finished(); }
  } catch (e) { if (stopped) { step = 'ask'; draw(); return; } wrong = own((e as Error).message); step = 'wrong'; draw(); sound('error'); aloud(); }
}
/** The folder opens. When there is nothing left to read, this window goes away by itself. */
function finished(): void { void setup({ op: 'open' }); if (where !== 'more') setTimeout(end, 4000); }
/** The one question of Windows. Whatever comes of it, everything else is in place already. */
async function askWindows(): Promise<void> {
  step = 'windows'; said = ''; draw(); aloud();
  try { const r = await setup({ op: 'ask' }); where = r?.where ?? where; said = r?.answer === 'yes' ? '' : r?.answer === 'no' ? tp('Windows was told no, or nobody answered. Nothing changed.', 'Windows 收到「唔好」，或者冇人答。乜都冇變。') : `${tp('Windows did not let it in. Nothing changed.', 'Windows 冇畀入。乜都冇變。')} ${own(r?.why ?? '')}`.trim(); }
  catch (e) { said = own((e as Error).message); }
  step = 'done'; draw(); sound(where === 'first' ? 'tada' : 'toggle'); aloud(); if (where === 'first') cheer(); finished();
}
const aloud = () => { const h = document.querySelector('h1')?.textContent; if (h) speakAloud(h, step === 'wrong' ? 'error' : 'info'); };
function note(): void { const now = at(); while (passed.length <= now) passed.push({ at: new Date(), name: steps()[passed.length][1] }); }
/** A short shower of pieces over the whole window. It keeps still for anyone who wants less movement. */
function cheer(): void { if (plain() || settings.effective().adhd.lowStimulation) return; for (const [i, [x, y]] of [[.18, .3], [.5, .22], [.82, .32], [.3, .7], [.72, .68]].entries()) setTimeout(() => burst(innerWidth * x, innerHeight * y, 22, 1.7), i * 160); }
on('setup', (v) => { share = v.share; if (step === 'work') note(); draw(); });

const details = () => [`Material Storage Drive ${about.version}, Windows ${about.build}`, ...passed.map((p, i) => `${clock(p.at)}  ${p.name}${i === passed.length - 1 ? `: ${wrong}` : ''}`)].join('\n');
const title = (text: string): TemplateResult => { const [a, b] = lines(text); return html`<h1 tabindex="-1">${a}${b ? html`<span class="s-second">${b}</span>` : nothing}</h1>`; };
const words = (text: string, c = ''): TemplateResult => html`<p class=${c}>${lines(text).map((l, i) => html`${i ? html`<br>` : nothing}${l}`)}</p>`;
const pic = (name = '', c = '') => (plain() ? nothing : name ? html`<span class="s-medal ${c}">${icon(name)}</span>` : html`<img src="./icon.svg" alt="" class=${step === 'work' ? 'busy' : ''}>`);
const line = (name: string, c: string, head: string, more = '') => html`<div class="s-step ${c}">${plain() ? nothing : icon(name)}<span><b>${head}</b>${more ? html`<small>${more}</small>` : nothing}</span></div>`;
const opt = (name: string, label: string, help: string, why: string, key: keyof typeof want) => html`<div class="s-opt">${plain() ? nothing : icon(name)}${toggle(label, want[key], (v) => { want[key] = v; sound('toggle'); draw(); }, help)}${info(why)}</div>`;

const choose = async () => { const p = await (globalThis as any).materialStorage.storage.pickFolder(); if (typeof p === 'string' && p) { dir = /[\\/]Material Storage Drive$/i.test(p) ? p : `${p.replace(/[\\/]+$/, '')}\\Material Storage Drive`; if (step === 'wrong') step = 'ask'; draw(); } };
const asking = (): [TemplateResult, TemplateResult] => [
  html`${pic()}${title(tp(['Your files, in a folder of this computer.', 'Your files, in a folder of this computer.', 'One folder. All your files. No drama.', 'All your files in one folder, like they were always there.', 'All your files in one folder. They have moved in, and they are very tidy.'], ['你啲檔案，就喺呢部電腦一個資料夾。', '你啲檔案，就喺呢部電腦一個資料夾。', '一個資料夾，全部檔案，搞掂。', '全部檔案喺一個資料夾，好似一直都喺度噉。', '全部檔案喺一個資料夾。佢哋搬晒入嚟，仲好企理㗎。']))}
    ${words(tp('Every file shows. It comes down when you open it, and is locked before it leaves.', '每個檔案都見到，打開嗰陣先落嚟，離開之前已經上鎖。'), 's-lead')}
    ${words(tp('For you only, without an administrator. It is unsigned, so Windows may have asked.', '淨係為你裝，唔使系統管理員。冇簽署，所以 Windows 可能問過。'), 's-fine')}`,
  html`<div class="s-place">${plain() ? nothing : icon('folder')}<span><small>${tp('The drive goes here', '磁碟會擺喺呢度')}</small><b data-user-text>${(dir || about.dir || '').split('\\').map((x, i) => html`${i ? '\\' : ''}<wbr>${x}`)}</b></span>${about.update ? nothing : iconBtn('folder_open', tp('Choose another place', '揀第二個位'), () => void choose())}</div>
    ${opt('play_arrow', tp('Start with Windows', '開機就開'), tp('Your folder is ready when you are', '你一開機就用得'), tp('It opens beside the clock, without a window. The settings of the drive can change this later.', '佢喺時鐘隔籬打開，唔會彈視窗。之後可以喺磁碟設定改。'), 'start')}
    ${opt('menu', tp('Upload choices in the right-click menu', '右鍵選單有上載選項'), tp('Upload later, how much for now, a locked link', '遲啲上載、而家上幾多、上鎖連結'), tp('Windows wants an administrator once for its first menu. Setup offers that at the end, and you can leave it out.', '要入第一層選單，Windows 要管理員答應一次。裝完會問你想唔想，唔要都得。'), 'menu')}
    ${opt('desktop_windows', tp('An icon on the desktop', '桌面圖示'), tp('The folder is in File Explorer either way', '點都好，檔案總管都有個資料夾'), tp('Only an icon. Taking it away later changes nothing.', '淨係一個圖示，之後刪咗都冇影響。'), 'desktop')}
    ${btn(about.update ? tp('Update', '更新') : tp('Install', '安裝'), () => void go(), { important: true, icon: 'download' })}`];
const working = (): [TemplateResult, TemplateResult] => [
  html`${pic()}${title(leaving ? tp('Taking it off', '移除緊') : tp(['Putting it in its place', 'Putting it in its place', 'Putting it in its place, gently', 'Moving in. Mind the furniture.', 'Putting it in its place. Tea is on.'], ['擺緊去佢個位', '擺緊去佢個位', '輕手輕腳擺緊', '搬緊入伙，小心啲傢俬。', '擺緊去佢個位，茶已經沖好。']))}${words(tp('You can carry on with your work. This window tells you when it is ready.', '你可以繼續做嘢，搞掂呢個視窗會話你知。'), 's-lead')}`,
  html`<div class="s-card tint"><div class="s-now"><b>${steps()[at()][1]}</b><b>${Math.round(share * 100)}%</b></div>${plain() ? html`<progress max="100" value=${share * 100}></progress>` : html`<md-linear-progress .value=${share} aria-label=${steps()[at()][1]}></md-linear-progress>`}${steps().map(([, name], i) => line(i < at() ? 'check_circle' : i === at() ? 'sync' : 'schedule', i < at() ? 'good' : i === at() ? 'now' : 'wait', name))}</div>
    ${leaving || share >= .5 ? nothing : btn(tp('Stop', '停低'), () => { stopped = true; void setup({ op: 'stop' }); }, { kind: 'outlined', icon: 'close' })}`];
const demo = (first: boolean) => html`<div class="s-demo" role="img" aria-label=${first ? tp('With a yes, the first menu gets an entry named Material Storage, with Upload later, How much for now and Copy a locked link in it.', '答應咗之後，第一層選單會有「Material Storage」，入面有「遲啲上載」、「而家上幾多」同「複製上鎖連結」。') : tp('The first menu keeps Always keep on this device and Free up space, which Windows adds itself. Upload later, How much for now and Copy a locked link come after Show more options.', '第一層選單有「永遠留喺呢部裝置」同「釋放空間」，係 Windows 自己加嘅。「遲啲上載」、「而家上幾多」同「複製上鎖連結」喺「顯示更多選項」之後。')}>
    <div aria-hidden="true">${[['open_in_new', tp('Open', '打開')], ['download_done', tp('Always keep on this device', '永遠留喺呢部裝置')], ['cloud', tp('Free up space', '釋放空間')], first ? ['lock', 'Material Storage'] : ['more_vert', tp('Show more options', '顯示更多選項')]].map(([i, t], n) => html`<span class=${n === 3 ? 'on' : ''}>${plain() ? nothing : icon(i)}${t}</span>`)}</div>
    <div aria-hidden="true">${[['schedule', tp('Upload later', '遲啲上載')], ['tune', tp('How much for now', '而家上幾多')], ['link', tp('Copy a locked link', '複製上鎖連結')]].map(([i, t]) => html`<span>${plain() ? nothing : icon(i)}${t}</span>`)}</div></div>`;
const ways = () => html`<div class="s-card"><h2>${tp('Two ways to reach them', '兩個方法搵到佢哋')}</h2><div class="s-way"><kbd>Shift</kbd><span>+</span><i class="s-mouse" aria-hidden="true"></i><span>${tp('Hold Shift and right-click: that menu opens at once', '撳住 Shift 再撳右鍵：即刻開到嗰個選單')}</span></div><div class="s-way">${plain() ? nothing : icon('more_vert')}<span>${tp('Right-click, then Show more options', '撳右鍵，再揀「顯示更多選項」')}</span></div></div>${demo(false)}`;
const offer = (): [TemplateResult, TemplateResult] => [
  html`${pic('check', 'good')}${title(tp('Ready. One more thing, if you like', '搞掂。仲有一樣，想要先要'))}${words(tp('Everything works already. The upload choices are behind Show more options. They can move into the first right-click menu.', '樣樣都用得。上載選項喺「顯示更多選項」入面，可以搬去第一層右鍵選單。'), 's-lead')}
    <div class="s-row">${btn(tp('Put them in the first menu', '擺去第一層選單'), () => void askWindows(), { important: true, icon: 'shield' })}${btn(tp('Leave them there', '留喺嗰度'), () => { void setup({ op: 'leaveMenu' }); step = 'done'; draw(); aloud(); finished(); }, { kind: 'outlined' })}</div>
    ${words(tp('Later versions keep the place without asking again. Drive settings can undo it, or do it another day.', '之後嘅版本唔使再問。磁碟設定可以還原，或者第日先做。'), 's-fine')}`,
  html`<div class="s-card"><h2>${tp('What happens then', '之後會點')}</h2>${line('shield', 'now', tp('Windows asks once', 'Windows 問一次'), tp('It says “Unknown publisher”, because this program is unsigned.', '佢會寫「未知的發行者」，因為呢個程式冇簽署。'))}${line('schedule', 'now', tp('A moment as administrator', '做一陣管理員'), tp('This program hands Windows the small menu that travels inside it, and stops. The drive itself never runs that way.', '呢個程式將入面嗰個細選單交畀 Windows 就停。磁碟本身唔會咁樣行。'))}${line('check', 'now', tp('No is a fine answer', '答「唔好」都得'), tp('Nothing changes then.', '噉就乜都唔變。'))}</div>${demo(true)}`];
const waiting = (): [TemplateResult, TemplateResult] => [
  html`${pic('shield', 'wait')}${title(tp('Windows is asking you', 'Windows 問緊你'))}${words(tp('Its window may be behind this one, or blink in the taskbar.', '佢個視窗可能喺呢個後面，或者喺工作列閃緊。'), 's-lead')}${words(tp('This page goes on by itself once you have answered. Without an answer, Windows takes it as a no after a while.', '你答咗，呢版會自己繼續。冇人答，過一陣 Windows 就當係「唔好」。'), 's-fine')}`,
  html`<div class="s-card"><h2>${tp('What its window says', '佢個視窗寫咩')}</h2>${line('draft', 'now', 'Material Storage Drive', tp('The name of the program', '程式嘅名'))}${line('info', 'warn', tp('Unknown publisher', '未知的發行者'), tp('It is unsigned, so Windows cannot tell who made it', '冇簽署，所以 Windows 講唔到邊個整'))}${line('group', 'now', tp('Yes, or the password of an administrator', '「是」，或者管理員密碼'), tp('If this account is no administrator, Windows wants the password of one', '如果呢個帳戶唔係管理員，Windows 要管理員嘅密碼'))}</div>
    <div class="s-card">${line('warning', 'warn', tp('If it names another program, say no', '如果佢寫另一個程式，就答「唔好」'))}</div>`];
const done = (): [TemplateResult, TemplateResult | null] => (leaving
  ? [html`${pic('check', 'good')}${title(tp('The drive is gone. Your files are here.', '磁碟走咗，你啲檔案仲喺度。'))}${words(tp('What was only online left the folder and stays in your storage. Everything else is an ordinary file now.', '淨係喺網上嘅離開咗資料夾，仲喺你個儲存。其他嘢而家係普通檔案。'), 's-lead')}${btn(tp('Close', '閂'), end, { important: true })}`, null]
  : where === 'more'
    ? [html`${pic('check', 'good')}${title(tp('Ready, with one thing to know', '搞掂，有一樣嘢要知'))}${words(tp('The upload choices are behind Show more options, not in the first right-click menu.', '上載選項喺「顯示更多選項」入面，唔喺第一層右鍵選單。'), 's-lead')}${said ? html`<p class="s-said" role="status">${said}</p>` : nothing}${words(tp('Nothing else is missing. Drive settings can move them another day.', '其他嘢一樣都冇少。第日可以喺磁碟設定搬。'), 's-fine')}<div class="s-row">${btn(tp('Close', '閂'), end, { important: true })}${about.build >= 22000 ? btn(tp('Ask Windows after all', '都係問下 Windows'), () => void askWindows(), { kind: 'text', icon: 'shield' }) : nothing}</div>`, ways()]
    : [html`${pic('check', 'good')}${title(tp(['Ready', 'Ready', 'Ready. That was quick.', 'Ready. Look at you go.', 'Ready! Confetti was not optional.'], ['搞掂', '搞掂', '搞掂，幾快手。', '搞掂，好嘢。', '搞掂！彩紙係一定要有嘅。']))}${words(where === 'first' ? tp('Your folder opens now. The upload choices are in the first right-click menu.', '而家打開個資料夾。上載選項喺第一層右鍵選單。') : tp('Your folder opens now.', '而家打開個資料夾。'), 's-lead')}${btn(tp('Close', '閂'), end, { important: true })}`, null]);
const failed = (): [TemplateResult, TemplateResult] => [
  html`${pic('warning', 'bad')}${title(leaving ? tp('It could not be taken off', '移除唔到') : tp('It could not be put here', '擺唔到喺度'))}<p class="s-lead" role="alert">${wrong}</p>${words(leaving ? tp('Your files are where they were.', '你啲檔案仲喺原位。') : tp('Nothing was changed: what was copied is taken away again.', '乜都冇變：複製咗嘅已經清返走。'), 's-fine')}
    <div class="s-row">${btn(tp('Try again', '再試'), () => void go(), { important: true, icon: 'refresh' })}${leaving || about.update ? nothing : btn(tp('Choose another place', '揀第二個位'), () => void choose(), { kind: 'tonal', icon: 'folder_open' })}</div>`,
  html`<div class="s-card"><h2>${tp('What happened', '發生咩事')}</h2>${passed.map((p, i) => (i < passed.length - 1 ? line('check_circle', 'good', p.name, clock(p.at)) : line('error', 'bad', p.name, `${clock(p.at)}, ${wrong}`)))}<div class="s-row">${btn(tp('Copy the details', '複製詳情'), () => void copy(details(), tp('Details', '詳情')), { kind: 'tonal', icon: 'content_copy' })}${btn(tp('Report it', '回報'), () => { void copy(details(), tp('Details', '詳情')); toast(tp('The details are copied. Paste them into the page that opens.', '詳情複製咗，貼入打開嗰版就得。')); visit(`${REPO}/issues/new`); }, { kind: 'text', icon: 'bug_report' })}</div></div>`];
const farewell = (): [TemplateResult, TemplateResult] => { const l = about.leaving, n = (x?: number) => (x ?? 0).toLocaleString('en-CA'); return [
  html`${pic()}${title(tp('Take the drive off this computer', '喺呢部電腦移除磁碟'))}${words(tp('Your storage keeps every file. This only empties the place on this computer.', '你個儲存保留晒所有檔案，淨係清走呢部電腦嗰份。'), 's-lead')}`,
  html`<div class="s-card">${line('check_circle', 'good', l ? tp(`${n(l.here)} files that are here`, `${n(l.here)} 個喺度嘅檔案`) : tp('Files that are here', '喺度嘅檔案'), tp('Stay in the folder, as ordinary files', '留喺資料夾，變返普通檔案'))}${line('cloud', 'now', l ? tp(`${n(l.online)} files that are online only`, `${n(l.online)} 個淨係喺網上嘅檔案`) : tp('Files that are online only', '淨係喺網上嘅檔案'), tp('Leave the folder and stay in your storage', '離開資料夾，仲喺你個儲存'))}${line('key', 'warn', tp('The sign-in and the lists', '登入同清單'), tp('Are cleared from this computer', '喺呢部電腦清走'))}</div>
    ${l?.notUp ? html`<div class="s-card warn">${line('warning', 'warn', tp(`${n(l.notUp)} files have not gone up yet`, `有 ${n(l.notUp)} 個檔案未上載`), tp('They stay in the folder, so nothing is lost.', '佢哋留喺資料夾，乜都唔會冇。'))}</div>` : nothing}
    <div class="s-row">${btn(tp('Take it off', '移除'), () => void go(), { important: true, icon: 'delete' })}${btn(tp('Keep it', '留低'), end, { kind: 'outlined' })}</div>`]; };

const licences = async () => { const text = (await Promise.all(['./notices.txt', './licences.txt'].map((f) => fetch(f).then((r) => (r.ok ? r.text() : '')).catch(() => '')))).filter(Boolean).join('\n\n'); openModal((m) => html`<div class="sheet-head"><h2>${tp('Licences', '授權')}</h2>${iconBtn('close', tp('Close', '閂'), () => m.close())}</div><pre class="s-licence" tabindex="0">${text || tp('They are on the page of the release.', '喺發佈頁有。')}</pre>`, { label: tp('Licences', '授權'), className: 'sheet' }); };
const news = () => visit(`${REPO}/releases?q=${encodeURIComponent(about.version)}&expanded=true`);

function draw(): void {
  const [left, right] = step === 'work' ? working() : step === 'offer' ? offer() : step === 'windows' ? waiting() : step === 'done' ? done() : step === 'wrong' ? failed() : leaving ? farewell() : asking();
  document.title = `Material Storage Drive ${about.version}`;
  render(html`<div class="setup">
    <header class="s-bar">${plain() ? nothing : html`<img src="./icon.svg" alt="">`}<span>${tp('Setup', '安裝')}</span>${languages()}${iconBtn('palette', plain() ? tp('Modern look', '新式外觀') : tp('Plain look', '簡樸外觀'), look)}${access()}${iconBtn('minimize', tp('Minimise', '縮到最細'), () => (globalThis as any).materialStorage.window.minimize())}${iconBtn('close', step === 'work' ? tp('It can be closed when it is done.', '搞掂先閂得。') : step === 'windows' ? tp('Answer Windows first.', '答咗 Windows 先。') : tp('Close', '閂'), end, step === 'work' || step === 'windows')}</header>
    <main id="content" class=${right ? '' : 'alone'} data-step=${step} aria-live="polite"><section class="s-left">${left}</section>${right ? html`<section class="s-right">${right}</section>` : nothing}</main>
    <footer>${buildLine()}<span class="s-gap"></span>${btn(tp('What is new', '有咩新嘢'), news, { kind: 'text', icon: 'article' })}${btn(tp('Licences', '授權'), () => void licences(), { kind: 'text', icon: 'license' })}</footer></div>`, document.getElementById('app')!);
}
dress(mine);
menus(() => [{ label: tp('What is new', '有咩新嘢'), icon: 'article', run: news }, ...(step === 'work' || step === 'windows' ? [] : [{ label: tp('Close Setup', '閂咗安裝'), icon: 'close', shortcut: 'Alt+F4', run: end }])], draw);
draw();
void setup({ op: 'about', leaving }).then((a: About | null) => { if (!a) return; about = a; if (a.own && !loadVocabulary()) saveVocabulary(JSON.stringify({ entries: a.own })); if (a.language === 'yue' && !localStorage.getItem('setup-seen')) speak('yue'); localStorage.setItem('setup-seen', '1'); draw(); });
