// The small window beside the clock: how things stand, what happened lately, and the few buttons one needs.
import './door';
import { nothing, render, type TemplateResult } from 'lit';
import mine from './small.css?inline';
import { html } from '../../../ui/src/words';
import { btn, icon, iconBtn, plain } from '../../../ui/src/c';
import { applyTheme } from '../../../ui/src/theme';
import { tp } from '../../../ui/src/i18n';
import { bytes } from '../../../ui/src/kit/format';
import { contextMenu } from '../../../ui/src/ui';
import { on } from './door';
import { dress, language, menus } from './around';
import { act, drive, watch, type Now } from './data';
import { speakAsHere } from './own';
import { bar, pauseMenu, progressOf, standing, STATE, uploadMenu, vpnLane, when } from './pages';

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
const rows = (u: any) => uploadMenu([u]).filter((m) => !/slider|How much/.test(m.label) && m.icon !== 'tune');
// With both languages the two names fill the line, so this one is only its picture then.
const whole = (): void => void go(shown === 'now' ? '#/uploads' : '#/drive');
function draw(): void {
  const d = drive(), root = document.getElementById('app')!; if (!d) return;
  if (!d.signedIn || d.locked) { render(html`<main class="small"><div class="f-none">${plain() ? nothing : icon('cloud')}<h1>Material Storage</h1><p>${d.locked ? tp('It is locked.', '上咗鎖。') : tp('Sign in, or get your files back on this computer.', '登入，或者喺呢部電腦攞返啲檔案。')}</p>${btn(d.locked ? tp('Unlock', '解鎖') : tp('Begin', '開始'), () => go('#/'), { important: true })}</div></main>`, root); return; }
  const st = standing(d), up = (d.uploads ?? []).slice(0, 5);
  render(html`<main class="small"><header>${plain() ? nothing : html`<span class="d-ic" data-tone=${st.tone}>${icon(st.icon)}</span>`}<div><h1>${st.head}</h1><small>${st.line}</small></div>${iconBtn('settings', tp('Drive settings', '磁碟設定'), () => go('#/drive-settings'))}</header>${st.busy ? bar(d.bringing ? 1 - d.bringing.left / Math.max(1, d.bringing.total) : progressOf(d), st.head) : nothing}
    ${lane(d)}${d.questions.length ? question(d) : nothing}
    <div class="d-seg" role="group" aria-label=${tp('Show', '顯示')}>${[['now', tp('Going up', '上緊')], ['lately', tp('Lately', '最近')]].map(([id, t]) => html`<button class=${shown === id ? 'on' : ''} aria-pressed=${String(shown === id)} @click=${() => { shown = id; draw(); }}>${t}</button>`)}</div>
    <section>${shown === 'now' ? (up.length ? up.map((u) => html`<div class="d-row" .own=${() => rows(u)}><div class="d-text"><strong data-user-text>${name(u.path)}</strong><small>${tp(...STATE[u.state])}, ${bytes(Math.min(u.got, u.size))} / ${bytes(u.size)}</small>${u.got && u.got < u.size ? bar(u.got / u.size, name(u.path)) : nothing}</div>${iconBtn('menu', `${tp('Menu for', '選單')} ${name(u.path)}`, (e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); contextMenu(r.left, r.bottom + 4, rows(u)); })}</div>`) : html`<p class="muted">${tp('Nothing is waiting.', '冇嘢等緊。')}</p>`) : d.lately.length ? d.lately.slice(0, 6).map((l) => html`<button class="d-row" @click=${() => void act('drive.open', { path: l.path, select: true })}><div class="d-text"><strong data-user-text>${name(l.path)}</strong><small>${when(l.at)}</small></div></button>`) : html`<p class="muted">${tp('Nothing yet.', '仲未有。')}</p>`}</section>
    <footer>${btn(tp('Folder', '資料夾'), () => void act('drive.open', {}), { icon: 'folder_open', important: true })}${language() === 'both' ? iconBtn('open_in_full', tp('Open', '打開'), whole) : btn(tp('Open', '打開'), whole, { kind: 'tonal', icon: 'open_in_full' })}${d.paused?.why === 'you' ? iconBtn('play_arrow', tp('Go on', '繼續'), () => void act('drive.resume')) : iconBtn('pause', tp('Pause', '暫停'), pauseMenu)}${iconBtn('delete', tp('Bin', '垃圾桶'), () => go('#/bin'))}${iconBtn('power_settings_new', tp('Close the drive', '關閉磁碟'), () => void act('drive.quit'))}</footer></main>`, root);
}
speakAsHere(); watch(draw); on('shown', () => { applyTheme(); draw(); }); draw(); addEventListener('keydown', (e) => { if (e.key === 'Escape') (globalThis as any).materialStorage.window.close(); });
menus(() => [{ label: tp('Drive settings', '磁碟設定'), icon: 'settings', run: () => go('#/drive-settings') }, { label: tp('Close the drive', '關閉磁碟'), icon: 'power_settings_new', run: () => void act('drive.quit') }], draw);
