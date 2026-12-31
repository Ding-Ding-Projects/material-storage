// The small window beside the clock: how things stand, what happened lately, and the few buttons one needs.
import './door';
import { nothing, render } from 'lit';
import '@fontsource-variable/google-sans-flex/full.css';
import 'material-symbols/rounded.css';
import '../../../ui/src/md';
import app from '../../../ui/src/styles/app.css?inline';
import modern from '../../../ui/src/styles/modern.css?inline';
import google from '../../../ui/src/styles/google.css?inline';
import css from './drive.css?inline';
import mine from './small.css?inline';
import { html } from '../../../ui/src/words';
import { btn, icon, iconBtn, plain } from '../../../ui/src/c';
import { settings } from '../../../ui/src/settings';
import { applyTheme } from '../../../ui/src/theme';
import { shapeVars } from '../../../ui/src/shapes';
import { tp } from '../../../ui/src/i18n';
import { bytes } from '../../../ui/src/kit/format';
import { contextMenu } from '../../../ui/src/ui';
import { on } from './door';
import { act, drive, watch } from './data';
import { bar, pauseMenu, progressOf, standing, STATE, uploadMenu, when } from './pages';

const s = document.createElement('style'); s.id = 'modern-look'; s.textContent = [app, modern, google, css, mine].join('\n'); document.head.append(s); for (const [k, v] of Object.entries(shapeVars())) document.documentElement.style.setProperty(k, v); applyTheme(); settings.subscribe(() => { applyTheme(); draw(); }); addEventListener('storage', () => location.reload());
const go = (hash: string) => void act('drive.show', { hash }), name = (p: string) => p.split('/').at(-1)!; let shown = 'now';
function draw(): void {
  const d = drive(), root = document.getElementById('app')!; if (!d) return;
  if (!d.signedIn || d.locked) { render(html`<main class="small"><div class="f-none">${plain() ? nothing : icon('cloud')}<h1>Material Storage</h1><p>${d.locked ? tp('It is locked.', '上咗鎖。') : tp('Sign in, or get your files back on this computer.', '登入，或者喺呢部電腦攞返啲檔案。')}</p>${btn(d.locked ? tp('Unlock', '解鎖') : tp('Begin', '開始'), () => go('#/'), { important: true })}</div></main>`, root); return; }
  const st = standing(d), up = (d.uploads ?? []).slice(0, 5);
  render(html`<main class="small"><header>${plain() ? nothing : html`<span class="d-ic" data-tone=${st.tone}>${icon(st.icon)}</span>`}<div><h1>${st.head}</h1><small>${st.line}</small></div>${iconBtn('settings', tp('Drive settings', '磁碟設定'), () => go('#/drive-settings'))}</header>${st.busy ? bar(d.bringing ? 1 - d.bringing.left / Math.max(1, d.bringing.total) : progressOf(d), st.head) : nothing}
    ${d.questions.length ? html`<button class="s-ask" @click=${() => go('#/asks')}>${plain() ? nothing : icon('contact_support')}<span>${tp(`${d.questions.length} waiting for your answer`, `有 ${d.questions.length} 條等你答`)}</span></button>` : nothing}
    <div class="d-seg" role="group" aria-label=${tp('Show', '顯示')}>${[['now', tp('Going up', '上緊')], ['lately', tp('Lately', '最近')]].map(([id, t]) => html`<button class=${shown === id ? 'on' : ''} aria-pressed=${String(shown === id)} @click=${() => { shown = id; draw(); }}>${t}</button>`)}</div>
    <section>${shown === 'now' ? (up.length ? up.map((u) => html`<div class="d-row"><div class="d-text"><strong data-user-text>${name(u.path)}</strong><small>${tp(...STATE[u.state])}, ${bytes(Math.min(u.got, u.size))} / ${bytes(u.size)}</small>${u.got && u.got < u.size ? bar(u.got / u.size, name(u.path)) : nothing}</div>${iconBtn('menu', `${tp('Menu for', '選單')} ${name(u.path)}`, (e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); contextMenu(r.left, r.bottom + 4, uploadMenu([u]).filter((m) => !/slider|How much/.test(m.label) && m.icon !== 'tune')); })}</div>`) : html`<p class="muted">${tp('Nothing is waiting.', '冇嘢等緊。')}</p>`) : d.lately.length ? d.lately.slice(0, 6).map((l) => html`<button class="d-row" @click=${() => void act('drive.open', { path: l.path, select: true })}><div class="d-text"><strong data-user-text>${name(l.path)}</strong><small>${when(l.at)}</small></div></button>`) : html`<p class="muted">${tp('Nothing yet.', '仲未有。')}</p>`}</section>
    <footer>${btn(tp('Folder', '資料夾'), () => void act('drive.open', {}), { icon: 'folder_open', important: true })}${btn(tp('Open', '打開'), () => go(shown === 'now' ? '#/uploads' : '#/drive'), { kind: 'tonal', icon: 'open_in_full' })}${d.paused?.why === 'you' ? iconBtn('play_arrow', tp('Go on', '繼續'), () => void act('drive.resume')) : iconBtn('pause', tp('Pause', '暫停'), pauseMenu)}${iconBtn('delete', tp('Bin', '垃圾桶'), () => go('#/bin'))}${iconBtn('power_settings_new', tp('Close the drive', '關閉磁碟'), () => void act('drive.quit'))}</footer></main>`, root);
}
watch(draw); on('shown', () => { applyTheme(); draw(); }); draw(); addEventListener('keydown', (e) => { if (e.key === 'Escape') (globalThis as any).materialStorage.window.close(); });
