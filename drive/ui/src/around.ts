// What Setup and the small window share with the large one: the look, the languages, the accessibility tools, a menu on
// every part, and sounds. The large window has all of it from ui/ already.
import '@fontsource-variable/google-sans-flex/full.css';
import 'material-symbols/rounded.css';
import '../../../ui/src/md';
import app from '../../../ui/src/styles/app.css?inline';
import modern from '../../../ui/src/styles/modern.css?inline';
import shell from '../../../ui/src/styles/shell.css?inline';
import personal from '../../../ui/src/styles/personal.css?inline';
import files from '../../../ui/src/styles/files.css?inline';
import glass from '../../../ui/src/styles/glass.css?inline';
import google from '../../../ui/src/styles/google.css?inline';
import css from './drive.css?inline';
import { html, type TemplateResult } from 'lit';
import { openAccess } from '../../../ui/src/a11y';
import { iconBtn, plain } from '../../../ui/src/c';
import { installEditMenu } from '../../../ui/src/edit-menu';
import { tp } from '../../../ui/src/i18n';
import { redrawModals } from '../../../ui/src/modal';
import { elementMenu, installPersonal } from '../../../ui/src/personal/install';
import { settings } from '../../../ui/src/settings';
import { shapeVars } from '../../../ui/src/shapes';
import '../../../ui/src/select-box';
import { startOwnWords } from '../../../ui/src/own-words';
import { applyTheme } from '../../../ui/src/theme';
import { contextMenu, copy, type MenuItem } from '../../../ui/src/ui';

export type Language = 'en' | 'yue' | 'both';
export const language = (): Language => settings.get().language as Language;
export const speak = (to: Language): void => settings.set({ language: to });
/** Both languages stand under each other where there is room, instead of behind one another. */
export const lines = (text: string): string[] => (language() === 'both' ? text.split(' · ') : [text]);

export function dress(own: string): void {
  const s = document.createElement('style'); s.id = 'modern-look'; s.textContent = [app, shell, personal, modern, files, glass, google].join('\n'); document.head.append(s);
  // The plain look leaves out the sheets above, never the ones that say where things stand.
  const place = document.createElement('style'); place.textContent = [css, own].join('\n'); document.head.append(place);
  for (const [k, v] of Object.entries(shapeVars())) document.documentElement.style.setProperty(k, v);
  applyTheme(); startOwnWords();
}
export const languages = (): TemplateResult => html`<mr-select hide-label label=${tp('Language', '語言')} ?plain=${plain()} .options=${[['en', 'English'], ['yue', '廣東話'], ['both', 'English · 廣東話']]} .value=${language()} @change=${(e: Event) => speak((e.target as any).value as Language)}></mr-select>`;
export const access = (): TemplateResult => iconBtn('accessibility_new', tp('Accessibility', '無障礙'), openAccess);
export const look = (): void => settings.set({ look: plain() ? 'modern' : 'plain' } as any);

/** Every part has a menu: what it can do itself, how it looks, its text, and what holds for the whole window. */
export function menus(own: () => MenuItem[], draw: () => void): void {
  const LANG: [Language, string][] = [['en', tp('English', '英文')], ['yue', '廣東話'], ['both', tp('Both languages', '兩種語言')]];
  const rest = (): MenuItem[] => {
    const s = settings.get();
    return [
      ...LANG.filter(([l]) => l !== language()).map(([l, label]) => ({ label, icon: 'translate', run: () => speak(l) })),
      { label: plain() ? tp('Modern look', '新式外觀') : tp('Plain look', '簡樸外觀'), icon: 'palette', run: look },
      { label: s.sounds ? tp('Sounds off', '閂聲') : tp('Sounds on', '開聲'), icon: s.sounds ? 'volume_off' : 'volume_up', run: () => settings.set({ sounds: !s.sounds }) },
      { label: tp('Accessibility', '無障礙'), icon: 'accessibility_new', shortcut: 'Alt+Shift+A', run: openAccess },
      ...own(),
    ];
  };
  addEventListener('contextmenu', (e) => {
    const el = e.target as HTMLElement, inner = e.composedPath()[0] as HTMLElement | undefined;
    if (el.closest('input, textarea') || inner?.matches?.('input, textarea')) return;
    e.preventDefault(); if (el.closest('.context-menu')) return;
    const box = el.getBoundingClientRect(), [x, y] = e.clientX || e.clientY ? [e.clientX, e.clientY] : [box.left, box.bottom];
    const press = el.closest<HTMLElement>('button, a, md-switch, md-filled-button, md-filled-tonal-button, md-outlined-button, md-text-button, md-icon-button');
    const text = getSelection()?.toString() || (press ?? el.closest<HTMLElement>('h1, h2, p, small, .s-opt, .d-row, .s-step') ?? el).innerText?.trim() || press?.getAttribute('aria-label') || '';
    contextMenu(x, y, [
      ...((el.closest('.d-row') as any)?.own?.() ?? []),
      ...(press && !(press as any).disabled ? [{ label: press.getAttribute('aria-label') || press.innerText.trim(), icon: 'touch_app', run: () => press.click() }] : []),
      ...(text ? [{ label: tp('Copy the text', '複製文字'), icon: 'content_copy', run: () => void copy(text, tp('Text', '文字')) }] : []),
      ...elementMenu(el).map((m, i) => ({ icon: ['palette', 'lock'][i], ...m })), ...rest(),
    ]);
  });
  addEventListener('keydown', (e) => { if (e.altKey && e.shiftKey && e.key.toLowerCase() === 'a') { e.preventDefault(); openAccess(); } });
  const again = () => { applyTheme(); draw(); redrawModals(); };
  installEditMenu(rest); installPersonal(again); settings.subscribe(again);
}
