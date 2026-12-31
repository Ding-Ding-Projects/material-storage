// Putting the drive on this computer in one press, or taking it off.
import { setup } from './door';
import { nothing, render } from 'lit';
import '@fontsource-variable/google-sans-flex/full.css';
import 'material-symbols/rounded.css';
import '../../../ui/src/md';
import app from '../../../ui/src/styles/app.css?inline';
import modern from '../../../ui/src/styles/modern.css?inline';
import google from '../../../ui/src/styles/google.css?inline';
import css from './drive.css?inline';
import mine from './setup.css?inline';
import { html } from '../../../ui/src/words';
import { btn, icon, iconBtn, plain, toggle } from '../../../ui/src/c';
import { settings } from '../../../ui/src/settings';
import { applyTheme } from '../../../ui/src/theme';
import { shapeVars } from '../../../ui/src/shapes';
import { tp } from '../../../ui/src/i18n';
import { on } from './door';
const s = document.createElement('style'); s.id = 'modern-look'; s.textContent = [app, modern, google, css, mine].join('\n'); document.head.append(s); for (const [k, v] of Object.entries(shapeVars())) document.documentElement.style.setProperty(k, v);
const leaving = location.search.includes('leaving'), want = { start: true, menu: true, desktop: false }; let step = 'ask', share = 0, text = '', wrong = '', where = '', about: { version: string; update: boolean; build: number; language?: string } = { version: '', update: false, build: 26100 };
const speak = () => settings.get().language === 'yue', go = async (): Promise<void> => { step = 'work'; draw(); try { const r = await setup(leaving ? { op: 'leave' } : { op: 'go', ...want, language: speak() ? 'yue' : 'en', look: settings.get().look, open: true }); where = r?.where ?? ''; step = 'done'; draw(); if (!leaving && where !== 'more') setTimeout(() => void setup({ op: 'end' }), 1500); } catch (e) { wrong = (e as Error).message; step = 'ask'; draw(); } };
on('setup', (v) => { share = v.share; text = v.text; draw(); });
function draw(): void {
  applyTheme(); const head = leaving ? (step === 'done' ? tp('The drive is gone. Your files are here.', '磁碟走咗，你啲檔案仲喺度。') : tp('Take the drive off this computer', '喺呢部電腦移除磁碟')) : step === 'done' ? tp('Ready', '搞掂') : tp('Your files, in a folder of this computer', '你啲檔案，就喺呢部電腦一個資料夾');
  render(html`<main class="setup"><div class="s-bar"><span>Material Storage Drive ${about.version}</span><button class="s-lang" @click=${() => { settings.set({ language: speak() ? 'en' : 'yue' }); draw(); }} aria-label=${tp('Change the language', '轉語言')}>${speak() ? 'English' : '廣東話'}</button><button class="s-lang" aria-pressed=${String(plain())} @click=${() => { settings.set({ look: plain() ? 'modern' : 'plain' } as any); draw(); }}>${tp('Plain look', '簡樸外觀')}</button>${step === 'work' ? nothing : iconBtn('close', tp('Close', '閂'), () => void setup({ op: 'end' }))}</div>
    ${plain() ? nothing : html`<img src="./icon.svg" alt="" class=${step === 'work' ? 'busy' : ''}>`}<h1>${head}</h1>
    ${step === 'work' ? html`<p>${text || tp('One moment', '等陣')}</p>${plain() ? html`<progress max="100" value=${share * 100}></progress>` : html`<md-linear-progress .value=${share} aria-label=${text}></md-linear-progress>`}` : step === 'done' ? html`<p>${leaving ? tp('What was only online left the folder and stays in your storage. Everything else is an ordinary file now.', '淨係喺網上嘅離開咗資料夾，仲喺你個儲存。其他嘢而家係普通檔案。') : where === 'more' ? tp('It opens now. The upload choices are behind Show more options in the right-click menu, not in the first menu: Windows lets this program in there only with an administrator. Shift and right-click opens them at once.', '而家打開。上載選項喺右鍵選單「顯示更多選項」入面，唔喺第一層：Windows 要管理員先畀呢個程式入去。撳住 Shift 再撳右鍵就直接開到。') : tp('It opens now.', '而家打開。')}</p>${leaving || where === 'more' ? btn(tp('Close', '閂'), () => void setup({ op: 'end' }), { important: true }) : nothing}`
      : leaving ? html`<p>${tp('Every file that is here stays. Files that are online only leave this computer and stay in your storage. The sign-in and the lists of the drive go.', '喺度嘅檔案全部留低。淨係喺網上嘅會離開呢部電腦，仲喺你個儲存。登入同清單會清走。')}</p>${wrong ? html`<p class="s-bad" role="alert">${wrong}</p>` : nothing}<div class="row wrap">${btn(tp('Take it off', '移除'), () => void go(), { important: true })}${btn(tp('Keep it', '留低'), () => void setup({ op: 'end' }), { kind: 'outlined' })}</div>`
        : html`<p>${tp('Every file shows. It comes down when you open it, and is locked before it leaves.', '每個檔案都見到，打開嗰陣先落嚟，離開之前已經上鎖。')}</p><div class="s-opts">${toggle(tp('Start with Windows', '開機就開'), want.start, (v) => { want.start = v; draw(); })}${toggle(tp('Upload choices in the right-click menu', '右鍵選單有上載選項'), want.menu, (v) => { want.menu = v; draw(); })}${toggle(tp('An icon on the desktop', '桌面圖示'), want.desktop, (v) => { want.desktop = v; draw(); })}</div>${wrong ? html`<p class="s-bad" role="alert">${wrong}</p>` : nothing}${btn(about.update ? tp('Update', '更新') : tp('Install', '安裝'), () => void go(), { important: true, icon: 'download' })}<small>${tp('For you only, without an administrator. It is unsigned, so Windows may have asked.', '淨係為你裝，唔使系統管理員。冇簽署，所以 Windows 可能問過。')}</small>`}</main>`, document.getElementById('app')!); void icon;
}
draw(); void setup({ op: 'about' }).then((a) => { if (!a) return; about = a; if (a.language === 'yue' && !localStorage.getItem('setup-seen')) settings.set({ language: 'yue' }); localStorage.setItem('setup-seen', '1'); draw(); });
