// The small window beside the clock: how things stand, what happened lately, and the few buttons one needs.
import './door';
import { nothing, render, type TemplateResult } from 'lit';
import mine from './small.css?inline';
import { html } from '../../../ui/src/words';
import { btn, icon, iconBtn, plain } from '../../../ui/src/c';
import { applyTheme } from '../../../ui/src/theme';
import { tp } from '../../../ui/src/i18n';
import { shapePath, type Shape } from '../../../ui/src/shapes';
import { bytes } from '../../../ui/src/kit/format';
import { contextMenu } from '../../../ui/src/ui';
import { on } from './door';
import { dress, language, menus } from './around';
import { act, drive, look, watch, type Now } from './data';
import { speakAsHere } from './own';
import { bar, driveWait, pauseMenu, progressOf, standing, STATE, uploadMenu, vpnLane, when } from './pages';

dress(mine); addEventListener('storage', () => location.reload());
const go = (hash: string) => void act('drive.show', { hash }), name = (p: string) => p.split('/').at(-1)!; let shown = 'now';
/** The most urgent question, with the answer that loses nothing. The other answers are in the large window. */
function question(d: Now): TemplateResult {
  const q = d.questions[0], two = q.kind === 'two', rest = d.questions.length - 1;
  return html`<div class="s-ask" role="group">${plain() ? nothing : icon('contact_support')}<div><b data-user-text>${two ? q.more.name : ''}</b> <b>${two ? tp('changed on two devices', '喺兩部機都改咗') : tp(`${q.more.count} files vanished from your folder`, `資料夾有 ${q.more.count} 個檔案唔見咗`)}</b><small>${two ? tp('Both are kept.', '兩份都有。') : tp('They are still in your storage.', '你個儲存仲有。')}${rest ? ` ${tp(`${rest} more after this.`, `之後仲有 ${rest} 條。`)}` : ''}</small>
    <div class="row wrap">${btn(two ? tp('Keep both names', '兩個名都留') : tp('Put them back', '放返佢哋'), () => void act('drive.answer', { id: two ? q.id : 'vanished', what: two ? 'both' : 'back' }))}${btn(tp('Look', '睇吓'), () => go('#/asks'), { kind: 'text' })}</div></div></div>`;
}
/** The VPN the transfers go through. A press opens the page about it, and what is wrong has its button right here. */
function lane(d: Now): TemplateResult | typeof nothing {
  const l = vpnLane(d.vpn); if (!l) return nothing; const body = html`${plain() ? nothing : html`<span class="s-mark">${icon(l.icon)}</span>`}<div><b>${l.head}</b><small>${l.line}</small></div>`;
  return l.wrong ? html`<div class="s-vpn" data-tone=${l.tone} role="alert">${body}</div><div class="row wrap">${d.vpn!.now.code === 'auth' ? btn(tp('Type them again', '再打過'), () => go('#/vpn'), { important: true }) : btn(tp('Choose another', '揀過個'), () => go('#/vpn'), { important: true })}${btn(tp('Try again now', '而家再試'), () => void act('vpn.again'), { kind: 'tonal', icon: 'refresh' })}</div>` : html`<button class="s-vpn" data-tone=${l.tone} @click=${() => go('#/vpn')}>${body}${plain() ? nothing : icon('arrow_forward')}</button>`;
}
// The same colours, pictures and shapes as in the app, so that a drive is known at a glance.
const PICTURES: Record<string, string> = { book: 'menu_book', game: 'sports_esports', food: 'restaurant', money: 'payments', heart: 'favorite', rocket: 'rocket_launch', globe: 'public', box: 'inventory_2' }, SHAPES: Shape[] = ['cookie', 'gem', 'flower', 'clover', 'sunny', 'puffy', 'burst', 'squircle'];
type One = NonNullable<Now['drives']>[number];
const emblem = (x: One) => (plain() ? nothing : html`<span class="s-em" data-c=${x.color || 'app'} aria-hidden="true"><svg viewBox="0 0 100 100"><path d=${shapePath(SHAPES[[...x.id].reduce((n, c) => (n * 7 + c.charCodeAt(0)) % 997, 3) % SHAPES.length])}></path></svg>${icon(PICTURES[x.icon] ?? (x.icon || 'folder'))}</span>`);
const called = (x: One) => x.name || tp('My drive', '我隻碟'), stands = (x: One): string => (x.trouble ? tp('A place needs a look', '有個地方要睇下') : !x.places?.length ? (x.waiting ? tp('Only on this device', '淨係喺呢部機') : tp('No storage place yet', '未有儲存地方')) : x.waiting ? tp(`${x.waiting} ${x.waiting === 1 ? 'part' : 'parts'} to send`, `仲有 ${x.waiting} 份要送`) : tp('Everything is copied', '全部都抄好'));
/** Which drive this is about, when the account has more than one. A press shows the others, and one of them takes its place. */
let open = false;
function drives(d: Now): TemplateResult | typeof nothing {
  const l = d.drives ?? [], on = l.find((x) => x.id === d.drive); if (l.length < 2 || !on) return nothing; const others = l.filter((x) => x !== on), bad = others.filter((x) => x.trouble), busy = others.filter((x) => x.waiting);
  const line = bad.length ? tp(`${bad.length} ${bad.length === 1 ? 'other drive needs' : 'other drives need'} a look`, `另外有 ${bad.length} 隻碟要睇下`) : busy.length ? tp(`${busy.length} ${busy.length === 1 ? 'other drive is' : 'other drives are'} sending`, `另外有 ${busy.length} 隻碟送緊`) : tp(`1 of ${l.length} drives`, `${l.length} 隻碟之一`);
  return html`<button class="s-drive" data-tone=${bad.length ? 'warn' : ''} aria-expanded=${String(open)} @click=${() => { open = !open; draw(); }}>${emblem(on)}<span><b data-user-text>${called(on)}</b><small>${line}</small></span>${plain() ? tp('Change', '轉') : icon(open ? 'expand_less' : 'expand_more')}</button>
    ${open ? html`<div class="s-drives" role="group" aria-label=${tp('Your drives', '你啲碟')}>${l.map((x) => html`<button class=${x === on ? 'on' : ''} aria-pressed=${String(x === on)} @click=${async () => { open = false; if (x !== on) await act('drives.show', { id: x.id }); draw(); }}>${emblem(x)}<span><b data-user-text>${called(x)}</b><small>${x === on && !x.waiting ? standing(d).head : stands(x)}</small></span>${x === on ? (plain() ? tp('Shown', '睇緊') : icon('check')) : nothing}</button>`)}</div>` : nothing}`;
}
const rows = (u: any) => uploadMenu([u]).filter((m) => !/slider|How much/.test(m.label) && m.icon !== 'tune');
// With both languages the two names fill the line, so this one is only its picture then.
const whole = (): void => void go(shown === 'now' ? '#/uploads' : '#/drive');
function draw(): void {
  const d = drive(), root = document.getElementById('app')!;
  if (!d) { render(html`<main class="small">${driveWait()}</main>`, root); return; }
  if (!d.signedIn || d.locked) { render(html`<main class="small"><div class="f-none">${plain() ? nothing : icon('cloud')}<h1>Material Storage</h1><p>${d.locked ? tp('It is locked.', '上咗鎖。') : tp('Sign in, or get your files back on this computer.', '登入，或者喺呢部電腦攞返啲檔案。')}</p>${btn(d.locked ? tp('Unlock', '解鎖') : tp('Begin', '開始'), () => go('#/'), { important: true })}</div></main>`, root); return; }
  const st = standing(d), up = (d.uploads ?? []).slice(0, 5);
  render(html`<main class="small"><header>${plain() ? nothing : html`<span class="d-ic" data-tone=${st.tone}>${icon(st.icon)}</span>`}<div><h1>${st.head}</h1><small>${st.line}</small></div>${iconBtn('settings', tp('Drive settings', '磁碟設定'), () => go('#/drive-settings'))}</header>${st.busy ? bar(d.bringing ? 1 - d.bringing.left / Math.max(1, d.bringing.total) : progressOf(d), st.head) : nothing}
    ${drives(d)}${lane(d)}${d.questions.length ? question(d) : nothing}
    <div class="d-seg" role="group" aria-label=${tp('Show', '顯示')}>${[['now', tp('Going up', '上緊')], ['lately', tp('Lately', '最近')]].map(([id, t]) => html`<button class=${shown === id ? 'on' : ''} aria-pressed=${String(shown === id)} @click=${() => { shown = id; draw(); }}>${t}</button>`)}</div>
    <section>${shown === 'now' ? (up.length ? up.map((u) => html`<div class="d-row" .own=${() => rows(u)}><div class="d-text"><strong data-user-text>${name(u.path)}</strong><small>${tp(...STATE[u.state])}, ${bytes(Math.min(u.got, u.size))} / ${bytes(u.size)}</small>${u.got && u.got < u.size ? bar(u.got / u.size, name(u.path)) : nothing}</div>${iconBtn('menu', `${tp('Menu for', '選單')} ${name(u.path)}`, (e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); contextMenu(r.left, r.bottom + 4, rows(u)); })}</div>`) : html`<p class="muted">${st.current ? tp('Nothing is waiting.', '冇嘢等緊。') : tp('No individual uploads listed yet.', '暫時未有個別上載項目。')}</p>`) : d.lately.length ? d.lately.slice(0, 6).map((l) => html`<button class="d-row" @click=${() => void act('drive.open', { path: l.path, select: true })}><div class="d-text"><strong data-user-text>${name(l.path)}</strong><small>${when(l.at)}</small></div></button>`) : html`<p class="muted">${tp('Nothing yet.', '仲未有。')}</p>`}</section>
    <footer>${btn(tp('Folder', '資料夾'), () => void act('drive.open', {}), { icon: 'folder_open', important: true })}${language() === 'both' ? iconBtn('open_in_full', tp('Open', '打開'), whole) : btn(tp('Open', '打開'), whole, { kind: 'tonal', icon: 'open_in_full' })}${d.paused?.why === 'you' ? iconBtn('play_arrow', tp('Go on', '繼續'), () => void act('drive.resume')) : iconBtn('pause', tp('Pause', '暫停'), pauseMenu)}${iconBtn('delete', tp('Bin', '垃圾桶'), () => go('#/bin'))}${iconBtn('power_settings_new', tp('Close the drive', '關閉磁碟'), () => void act('drive.quit'))}</footer></main>`, root);
}
speakAsHere(); watch(draw); on('shown', () => { applyTheme(); void look(); }); draw(); addEventListener('keydown', (e) => { if (e.key === 'Escape') (globalThis as any).materialStorage.window.close(); });
menus(() => [{ label: tp('Drive settings', '磁碟設定'), icon: 'settings', run: () => go('#/drive-settings') }, { label: tp('Close the drive', '關閉磁碟'), icon: 'power_settings_new', run: () => void act('drive.quit') }], draw);
